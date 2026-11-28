import { after, NextResponse } from "next/server";
import { generateInterviewQuestions } from "@/lib/ai";
import { reviewSubmission, usesAiJudging } from "@/lib/automatic-review";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { canRunSubmissionInterview, getCurrentRole, toPublicSubmission } from "@/lib/security";
import {
  getHackathonById,
  getSubmissionById,
  updateSubmission,
} from "@/lib/store";
import { interviewAnswersSchema } from "@/lib/validation";

export const maxDuration = 120;
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ip = getClientIp(request);
  const rl = checkRateLimit(`ai-gen:${ip}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait before generating questions." },
      { status: 429 }
    );
  }

  const { id } = await context.params;
  const existing = await getSubmissionById(id);
  if (!existing || !(await canRunSubmissionInterview(existing))) {
    return NextResponse.json(
      { error: "Submission not found" },
      { status: 404 }
    );
  }

  const role = await getCurrentRole();
  if (existing.interview.questions.length > 0) {
    return NextResponse.json({
      submission: toPublicSubmission(existing, role),
    });
  }

  const config = await getHackathonById(existing.hackathonId);
  if (!config) {
    return NextResponse.json(
      { error: "Hackathon not found for this submission." },
      { status: 404 }
    );
  }
  if (!usesAiJudging(config) || !config.aiCapabilities.qaInterview) {
    return NextResponse.json({ error: "AI interviews are closed for this event." }, { status: 409 });
  }
  const questions = await generateInterviewQuestions(existing, config);

  const updated = await updateSubmission(id, (current, currentConfig) =>
    current.interview.questions.length || !usesAiJudging(currentConfig) || !currentConfig.aiCapabilities.qaInterview
      ? current : ({
    ...current,
    interview: {
      ...current.interview,
      status: "questions_ready",
      questions,
    },
  }));

  if (!updated) return NextResponse.json({ error: "Submission not found." }, { status: 404 });
  if (!updated.interview.questions.length) {
    return NextResponse.json({ error: "AI interviews are closed for this event." }, { status: 409 });
  }
  return NextResponse.json({ submission: toPublicSubmission(updated, role) });
}

/**
 * PUT /api/submissions/[id]/interview
 * Submits the user's answers and runs weighted AI evaluation.
 */
export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ip = getClientIp(request);
  const rl = checkRateLimit(`ai-eval:${ip}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait before submitting answers." },
      { status: 429 }
    );
  }

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = interviewAnswersSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid answers payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const existing = await getSubmissionById(id);
  if (!existing || !(await canRunSubmissionInterview(existing))) {
    return NextResponse.json(
      { error: "Submission not found" },
      { status: 404 }
    );
  }

  if (!existing.interview.questions.length) {
    return NextResponse.json(
      { error: "Interview questions have not been generated yet" },
      { status: 400 }
    );
  }

  const config = await getHackathonById(existing.hackathonId);
  if (!config || !usesAiJudging(config) || !config.aiCapabilities.qaInterview) {
    return NextResponse.json({ error: "AI interviews are closed for this event." }, { status: 409 });
  }
  const role = await getCurrentRole();
  if (existing.interview.status === "completed") {
    if (!existing.interview.aiEvaluation) after(() => reviewSubmission(id));
    return NextResponse.json({ submission: toPublicSubmission(existing, role) });
  }
  const answers = new Map(parsed.data.answers.map(({ id, answer }) => [id, answer]));
  if (parsed.data.answers.length !== existing.interview.questions.length ||
      !existing.interview.questions.every((q) => answers.has(q.id))) {
    return NextResponse.json({ error: "Answer each interview question once." }, { status: 400 });
  }
  const now = new Date().toISOString();
  const mergedQuestions = existing.interview.questions.map((q) => ({
    ...q,
    answer: answers.get(q.id)!,
    answeredAt: now,
  }));

  const updated = await updateSubmission(id, (current, currentConfig) => {
    if (current.interview.status === "completed" || !usesAiJudging(currentConfig) ||
        !currentConfig.aiCapabilities.qaInterview) return current;
    return {
      ...current,
      interview: { status: "completed", questions: mergedQuestions, aiEvaluation: null },
    };
  });
  if (!updated) return NextResponse.json({ error: "Submission not found." }, { status: 404 });
  if (updated.interview.status !== "completed") {
    return NextResponse.json({ error: "AI interviews are closed for this event." }, { status: 409 });
  }
  if (!updated.interview.aiEvaluation) after(() => reviewSubmission(id));

  return NextResponse.json({ submission: toPublicSubmission(updated, role) });
}
