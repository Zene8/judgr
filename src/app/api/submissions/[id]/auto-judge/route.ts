import { NextResponse } from "next/server";
import { recordReviewFailure, usesAiJudging } from "@/lib/automatic-review";
import { evaluateSubmissionWithInterview } from "@/lib/ai";
import { canOrganizeEvent, getCurrentRole, toPublicSubmission } from "@/lib/security";
import {
  getHackathonById,
  getSubmissionById,
  updateSubmission,
} from "@/lib/store";

/**
 * POST /api/submissions/[id]/auto-judge
 * Organizer-triggered fully automatic AI judging across all enabled artifacts
 * (code scan, markdown, video, presentation, photos, Q&A).
 */
export const maxDuration = 120;

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const role = await getCurrentRole();
  if (role !== "organizer") {
    return NextResponse.json(
      { error: "Organizer authentication required" },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const existing = await getSubmissionById(id);
  if (!existing || (role === "organizer" && !(await canOrganizeEvent(existing.hackathonId)))) {
    return NextResponse.json(
      { error: "Submission not found" },
      { status: 404 }
    );
  }

  const config = await getHackathonById(existing.hackathonId);
  if (!config) {
    return NextResponse.json(
      { error: "Hackathon not found for this submission." },
      { status: 404 }
    );
  }
  if (!usesAiJudging(config)) {
    return NextResponse.json({ error: "AI judging is disabled or closed for this event." }, { status: 409 });
  }
  const aiEvaluation = await evaluateSubmissionWithInterview(existing, config);

  if (!aiEvaluation) {
    await recordReviewFailure(id);
    return NextResponse.json({ error: "AI judging is temporarily unavailable. Try again later." }, { status: 503 });
  }
  const updated = await updateSubmission(id, (current, latestConfig) => (
    !usesAiJudging(latestConfig) || latestConfig.judgingMode !== config.judgingMode || current.interview.status === "completed" && existing.interview.status !== "completed"
      ? current : ({
    ...current,
    interview: {
      ...current.interview,
      aiEvaluation,
    },
  })));

  return NextResponse.json({
    submission: updated ? toPublicSubmission(updated, role) : null,
  });
}
