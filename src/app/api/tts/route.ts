import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { canRunSubmissionInterview } from "@/lib/security";
import { getHackathonById, getSubmissionById } from "@/lib/store";

const ttsSchema = z.object({
  submissionId: z.string().min(1).max(100),
  questionId: z.string().min(1).max(100),
});

export async function POST(request: Request) {
  const rl = checkRateLimit(`tts:${getClientIp(request)}`, 30, 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "Voice rate limit exceeded." }, { status: 429 });

  const parsed = ttsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid question." }, { status: 400 });

  const submission = await getSubmissionById(parsed.data.submissionId);
  if (!submission || !(await canRunSubmissionInterview(submission))) {
    return NextResponse.json({ error: "Question not found." }, { status: 404 });
  }
  const config = await getHackathonById(submission.hackathonId);
  const question = submission.interview.questions.find((q) => q.id === parsed.data.questionId);
  if (!question || !config?.aiCapabilities.qaInterview ||
      config.judgingMode === "human_only" || config.stage === "completed") {
    return NextResponse.json({ error: "Question voice is unavailable." }, { status: 404 });
  }

  const apiKey = process.env.ELEVENLABS_API_KEY;
  const voiceId = process.env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM";
  if (apiKey) {
    try {
      const response = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
        {
          method: "POST",
          signal: AbortSignal.timeout(10_000),
          headers: { "Content-Type": "application/json", "xi-api-key": apiKey, Accept: "audio/mpeg" },
          body: JSON.stringify({
            text: question.question,
            model_id: process.env.ELEVENLABS_MODEL_ID || "eleven_flash_v2_5",
          }),
        }
      );
      if (response.ok) {
        return new NextResponse(response.body, {
          headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" },
        });
      }
    } catch {
      // The client can use browser speech synthesis.
    }
  }
  return NextResponse.json({ fallback: "browser-tts" }, { status: 503 });
}
