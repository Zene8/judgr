import { NextResponse } from "next/server";
import { canManageSubmission, getSessionUser } from "@/lib/security";
import { getHackathonById, getSubmissionById } from "@/lib/store";
import { UPLOAD_CHUNK_BYTES, fileExtension } from "@/lib/upload-rules";
import {
  getUpload,
  partCount,
  partLength,
  readUploadPart,
  writeUploadPart,
  type UploadMeta,
} from "@/lib/uploads";

type Context = { params: Promise<{ id: string }> };

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
const notFound = () => fail("File not found", 404);

/** Checks the opening bytes match the file type the name claims. */
function looksLike(extension: string, head: Buffer): boolean {
  const hex = head.subarray(0, 4).toString("hex");
  const text = (from: number, to: number) => head.subarray(from, to).toString("latin1");
  switch (extension) {
    case "zip":
    case "pptx":
    case "odp":
    case "key":
      return hex === "504b0304";
    case "ppt":
      return hex === "d0cf11e0";
    case "pdf":
      return text(0, 4) === "%PDF";
    case "mp4":
    case "mov":
      return ["ftyp", "moov", "mdat", "wide", "free"].includes(text(4, 8));
    case "webm":
      return hex === "1a45dfa3";
    case "png":
      return hex === "89504e47";
    case "jpg":
    case "jpeg":
      return hex.startsWith("ffd8ff");
    case "gif":
      return text(0, 4) === "GIF8";
    case "webp":
      return text(0, 4) === "RIFF" && text(8, 12) === "WEBP";
    default:
      return false;
  }
}

/** Receives one part of a file: PUT /api/uploads/[id]?part=0 with raw bytes. */
export async function PUT(request: Request, context: Context) {
  const { id } = await context.params;
  const user = await getSessionUser();
  const upload = await getUpload(id);
  if (!user || !upload || upload.ownerId !== user.id || upload.submissionId) return notFound();

  const partParam = new URL(request.url).searchParams.get("part") ?? "";
  const part = Number(partParam);
  if (!/^\d+$/.test(partParam) || part >= partCount(upload.size)) {
    return fail("Invalid file part.", 400);
  }
  if (Number(request.headers.get("content-length") ?? 0) > UPLOAD_CHUNK_BYTES) {
    return fail("File part is too large.", 413);
  }
  const data = Buffer.from(await request.arrayBuffer());
  if (data.length !== partLength(upload.size, part)) {
    return fail("File part has the wrong size.", 400);
  }
  if (part === 0 && !looksLike(fileExtension(upload.name), data)) {
    return fail(`${upload.name} does not look like a .${fileExtension(upload.name)} file.`, 400);
  }
  await writeUploadPart(id, part, data);
  return new NextResponse(null, { status: 204 });
}

async function canView(upload: UploadMeta): Promise<boolean> {
  if (!upload.submissionId) return (await getSessionUser())?.id === upload.ownerId;
  if (upload.submissionId.startsWith("event:")) {
    const event = await getHackathonById(upload.submissionId.slice(6));
    const ref = `/api/uploads/${upload.id}`;
    return !!event && (event.briefUrl === ref || (event.challenges ?? []).some((c) => c.briefUrl === ref));
  }
  const submission = await getSubmissionById(upload.submissionId);
  if (upload.kind === "panelAudio") {
    const user = await getSessionUser();
    const event = submission && await getHackathonById(submission.hackathonId);
    return !!user && !!submission && !submission.recusedIds?.includes(user.id) &&
      !!submission.demoRecordings?.some((item) => item.id === upload.id) &&
      (upload.ownerId === user.id || !!event?.organizerIds?.includes(user.id) ||
        !!submission.organizerJudgeIds?.includes(user.id) || submission.humanScores.some((score) => score.organizerJudgeId === user.id));
  }
  return !!submission && (submission.publicDisplay === true || (await canManageSubmission(submission)));
}

/** A single "bytes=" range. null means send the whole file. */
function parseRange(header: string | null, size: number) {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start <= end && start < size ? { start, end } : ("unsatisfiable" as const);
}

export async function GET(request: Request, context: Context) {
  const { id } = await context.params;
  const upload = await getUpload(id);
  if (!upload || !(await canView(upload))) return notFound();

  const range = parseRange(request.headers.get("range"), upload.size);
  if (range === "unsatisfiable") {
    return new NextResponse(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${upload.size}` },
    });
  }
  const start = range?.start ?? 0;
  const end = range?.end ?? upload.size - 1;

  // One stored part is read at a time, so large files are never held whole.
  let position = start;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const part = Math.floor(position / UPLOAD_CHUNK_BYTES);
      const data = await readUploadPart(upload.id, part);
      const partStart = part * UPLOAD_CHUNK_BYTES;
      if (!data || data.length < partLength(upload.size, part)) {
        controller.error(new Error("Stored file is incomplete"));
        return;
      }
      const slice = data.subarray(position - partStart, Math.min(data.length, end + 1 - partStart));
      controller.enqueue(new Uint8Array(slice));
      position += slice.length;
      if (position > end) controller.close();
    },
  });

  const inline = /^(image|audio|video)\//.test(upload.mime) || upload.mime === "application/pdf";
  const filename = encodeURIComponent(upload.name).replace(/'/g, "%27");
  const headers: Record<string, string> = {
    "Content-Type": upload.mime,
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${filename}`,
    "Content-Length": String(end - start + 1),
    "Cache-Control": "private, no-store",
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
  };
  if (range) headers["Content-Range"] = `bytes ${start}-${end}/${upload.size}`;
  return new NextResponse(body, { status: range ? 206 : 200, headers });
}
