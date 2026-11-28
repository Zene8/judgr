import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { privacyConfigurationReady } from "@/lib/privacy-config";
import { checkRateLimit } from "@/lib/rate-limit";
import { canOrganizeEvent, getSessionUser } from "@/lib/security";
import { getHackathonConfig } from "@/lib/store";
import { checkUploadFile, fileExtension, UPLOAD_RULES } from "@/lib/upload-rules";
import { createUpload, pendingUploadBytes } from "@/lib/uploads";

const MAX_PENDING_BYTES = 300 * 1024 * 1024;

const startSchema = z.object({
  kind: z.enum(["code", "video", "presentation", "photo"]),
  eventId: z.string().optional(),
  name: z.string().trim().min(1).max(200),
  size: z.number().int().positive(),
});

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Starts an upload. The file itself follows in parts via PUT /api/uploads/[id]. */
export async function POST(request: Request) {
  if (!privacyConfigurationReady()) {
    return fail("Uploads are unavailable until the organizer completes privacy configuration.", 503);
  }
  const user = await getSessionUser();
  if (!user || user.id.startsWith("pass-")) {
    return fail("Please sign in with an account to upload files.", 401);
  }
  if (!checkRateLimit(`upload:${user.id}`, 60, 10 * 60_000).allowed) {
    return fail("Too many uploads. Please wait a few minutes.", 429);
  }
  const parsed = startSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Invalid upload request.", 400);
  if (parsed.data.eventId) {
    if (parsed.data.kind !== "presentation" || !(await canOrganizeEvent(parsed.data.eventId))) return fail("Organizer authentication required.", 403);
  } else {
    const config = await getHackathonConfig();
    if (!config || !(Date.now() < Date.parse(config.endsAt ?? "")) || config.stage === "completed") return fail("Submissions are not open.", 400);
  }
  const { kind, size } = parsed.data;
  const name = parsed.data.name.replace(/[\u0000-\u001f\u007f"\\/]/g, "_");
  const problem = checkUploadFile(kind, name, size);
  if (problem) return fail(problem, 400);
  if ((await pendingUploadBytes(user.id)) + size > MAX_PENDING_BYTES) {
    return fail("You have too many unfinished uploads. They clear after 24 hours.", 429);
  }

  const id = `up-${crypto.randomUUID().replace(/-/g, "")}`;
  await createUpload({
    id,
    ownerId: user.id,
    submissionId: null,
    kind,
    name,
    // Taken from the allowed extension, never from the client.
    mime: UPLOAD_RULES[kind].types[fileExtension(name)],
    size,
    createdAt: new Date().toISOString(),
  });
  return NextResponse.json({ id }, { status: 201 });
}
