import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSessionUser, toPublicSubmission } from "@/lib/security";
import { allocateOrganizers } from "@/lib/organizer-assignments";
import { allCriteriaFor } from "@/lib/challenges";
import {
  getHackathonById,
  getSubmissionById,
  updateSubmission,
} from "@/lib/store";
import { judgeScoreSchema } from "@/lib/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user || (user.role !== "judge" && user.role !== "organizer")) {
    return NextResponse.json(
      { error: "Judge or Organizer authentication required" },
      { status: 403 }
    );
  }

  const role = user.role;
  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = judgeScoreSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid score payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const existing = await getSubmissionById(id);
  if (!existing) {
    return NextResponse.json(
      { error: "Submission not found" },
      { status: 404 }
    );
  }
  const config = await getHackathonById(existing.hackathonId);
  if (!config || (role === "organizer" && !config.organizerIds?.includes(user.id))) {
    return NextResponse.json(
      { error: "Hackathon not found for this submission." },
      { status: 404 }
    );
  }
  const allowedIds = new Set(allCriteriaFor(existing, config).map((c) => c.id));
  // Overall score uses the main rubric only; challenge scores are derived later.
  const overallScore =
    Math.round(
      config.criteria.reduce((sum, criterion) => {
        const match = parsed.data.criterionScores.find(
          (c) => c.criterionId === criterion.id
        );
        const raw = match ? match.score : 0;
        return sum + (raw / 10) * criterion.weight;
      }, 0) * 100
    ) / 100;

  const scoreId = `js-${crypto.randomUUID()}`;
  const updated = await updateSubmission(id, (current, currentConfig) => {
    if (role === "organizer" && (
      !currentConfig.organizerIds?.includes(user.id) ||
      currentConfig.stage === "completed" ||
      currentConfig.judgingMode === "ai_only" ||
      !(current.organizerJudgeIds?.includes(user.id) ||
        (!current.organizerJudgeIds && currentConfig.organizerIds.length === 1)) ||
      current.humanScores.length >= currentConfig.requiredJudgesPerProject ||
      current.humanScores.some((score) => score.organizerJudgeId === user.id)
    )) return current;

    const scored = {
      ...current,
      humanScores: [
        ...current.humanScores,
        {
          id: scoreId,
          judgeName: parsed.data.judgeName,
          ...(role === "organizer" ? { organizerJudgeId: user.id } : {}),
          criterionScores: parsed.data.criterionScores.filter((c) => allowedIds.has(c.criterionId)),
          overallScore,
          comments: parsed.data.comments,
          submittedAt: new Date().toISOString(),
        },
      ],
    };
    return allocateOrganizers([scored], currentConfig)[0];
  });

  if (!updated) {
    return NextResponse.json(
      { error: "Submission not found" },
      { status: 404 }
    );
  }

  if (!updated.humanScores.some((score) => score.id === scoreId)) {
    return NextResponse.json({ error: "You no longer have an open assignment for this project." }, { status: 409 });
  }

  return NextResponse.json({
    submission: toPublicSubmission(updated, role),
  });
}
