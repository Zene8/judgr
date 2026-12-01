import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, judgeCanAccess } from "@/lib/security";
import { getSubmissionById, getHackathonById, updateSubmission } from "@/lib/store";
import { createUpload, getUpload, claimUploads, readUpload, pendingUploadBytes } from "@/lib/uploads";
import { uploadRef, UPLOAD_RULES } from "@/lib/upload-rules";
import { checkRateLimit } from "@/lib/rate-limit";
import { privacyConfigurationReady } from "@/lib/privacy-config";

export const maxDuration = 120;
type Context = { params: Promise<{ id: string }> };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
async function panel(context: Context) {
  const { id } = await context.params;
  const user = await getSessionUser();
  const sub = user && await getSubmissionById(id);
  const config = sub && await getHackathonById(sub.hackathonId);
  if (!user || !sub || !config || sub.recusedIds?.includes(user.id)) return null;
  const organizer = user.role === "organizer" && !!config.organizerIds?.includes(user.id);
  if (!organizer && !judgeCanAccess(user, config)) return null;
  const panelist = organizer || sub.organizerJudgeIds?.includes(user.id) ||
    sub.humanScores.some((score) => score.organizerJudgeId === user.id);
  const recordings = (sub.demoRecordings ?? []).filter((item) => panelist || item.recordedBy === user.id);
  return { sub, user, config, recordings };
}

export async function GET(_request: Request, context: Context) {
  const access = await panel(context);
  if (!access) return fail("Panel unavailable.", 404);
  return NextResponse.json({ recordings: access.recordings.map(({ id, consentAt, transcript }) => ({ id, consentAt, transcript })) });
}

const input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), consent: z.literal(true), size: z.number().int().positive().max(UPLOAD_RULES.panelAudio.maxBytes), ext: z.enum(["webm","mp4"]) }),
  z.object({ action: z.literal("save"), id: z.string(), consent: z.literal(true) }),
  z.object({ action: z.literal("transcribe"), id: z.string() }),
]);

export async function POST(request: Request, context: Context) {
  const access = await panel(context);
  if (!access) return fail("Panel unavailable.", 404);
  const { sub, user, config, recordings } = access;
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Invalid recording request.", 400);
  const data = parsed.data;
  if (!privacyConfigurationReady()) return fail("Recording is unavailable until privacy configuration is complete.", 503);
  if (data.action === "start") {
    if (config.winnersAnnounced || config.stage === "completed") return fail("Judging is closed.", 409);
    if (!checkRateLimit("panel-audio:"+user.id, 20, 600000).allowed || await pendingUploadBytes(user.id) > 128 * 1024 * 1024) return fail("Recording upload limit reached.", 429);
    const id = "up-" + crypto.randomUUID().replaceAll("-", "");
    await createUpload({ id, ownerId: user.id, submissionId: null, name: "presentation."+data.ext,
      kind: "panelAudio", mime: UPLOAD_RULES.panelAudio.types[data.ext], size: data.size, createdAt: new Date().toISOString() });
    return NextResponse.json({ id });
  }
  if (!/^up-[a-f0-9]{32}$/.test(data.id)) return fail("Recording unavailable.", 404);
  const meta = await getUpload(data.id);
  if (!meta || meta.kind !== "panelAudio") return fail("Recording unavailable.", 404);
  if (data.action === "save") {
    if (meta.ownerId !== user.id || (meta.submissionId && meta.submissionId !== sub.id)) return fail("Recording unavailable.", 404);
    if (!meta.submissionId) {
      const error = await claimUploads([{ ref: uploadRef(meta.id), kind: "panelAudio" }], user.id, sub.id);
      if (error) return fail(error, 409);
    }
    const item = { id: meta.id, consentAt: meta.createdAt, recordedBy: user.id, transcript: null };
    const result = await updateSubmission(sub.id, (current) => current.recusedIds?.includes(user.id) || current.demoRecordings?.some((r) => r.id === item.id) ? current :
      { ...current, demoRecordings: [...(current.demoRecordings ?? []), item] });
    if (!result?.demoRecordings?.some((r) => r.id === item.id)) return fail("Recording could not be attached.", 409);
    return NextResponse.json({ saved: true });
  }
  const item = recordings.find((recording) => recording.id === meta.id);
  if (!item || meta.submissionId !== sub.id) return fail("Recording unavailable.", 404);
  if (item.transcript) return NextResponse.json({ transcript: item.transcript });
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return fail("Audio saved. Configure ElevenLabs to transcribe it.", 503);
  if (!checkRateLimit("panel-stt:"+user.id, 8, 60000).allowed) return fail("Please retry transcription in a minute.", 429);
  try {
    const bytes = await readUpload(meta);
    if (!bytes) return fail("Recording data unavailable.", 409);
    const form = new FormData();
    form.set("model_id", "scribe_v2");
    form.set("file", new Blob([new Uint8Array(bytes)], { type: meta.mime }), meta.name);
    const response = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
      method: "POST", headers: { "xi-api-key": key }, body: form, signal: AbortSignal.timeout(100000),
    });
    const result = response.ok && await response.json();
    const transcript = typeof result?.text === "string" && result.text.trim();
    if (!transcript) return fail("Audio saved. Transcription returned no text. You can retry.", 502);
    await updateSubmission(sub.id, (current) => ({ ...current, demoRecordings: current.demoRecordings?.map((r) => r.id === meta.id ? { ...r, transcript } : r) }));
    return NextResponse.json({ transcript });
  } catch {
    return fail("Audio saved. Transcription is unavailable. You can retry.", 503);
  }
}
