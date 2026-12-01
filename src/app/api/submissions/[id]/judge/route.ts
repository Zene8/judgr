import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSessionUser, judgeCanAccess, toPublicSubmission } from "@/lib/security";
import { allocateOrganizers } from "@/lib/organizer-assignments";
import { getPrefilterCut, needsPanelDecision, humanCriteriaFor, needsHumanPanel } from "@/lib/challenges";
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

  if (body && typeof body === "object" && "action" in body) {
    const action = body.action;
    const note = "note" in body && typeof body.note === "string" ? body.note.trim() : "";
    if (action !== "recuse" && (action !== "resolve" || role !== "organizer" || !note || note.length > 1000)) {
      return NextResponse.json({ error: "Invalid panel action." }, { status: 400 });
    }
    let accepted = false;
    const updated = await updateSubmission(id, (current, config) => {
      if (config.winnersAnnounced || (action === "recuse" && config.stage === "completed") ||
          (role === "organizer" && !config.organizerIds?.includes(user.id)) ||
          (role === "judge" && !judgeCanAccess(user, config))) return current;
      if (action === "resolve") {
        if (!needsPanelDecision(current) || current.recusedIds?.includes(user.id)) return current;
        accepted = true;
        return { ...current, panelDecision: { note, ballotIds: current.humanScores.map((s) => s.id) } };
      }
      if (current.humanScores.some((ballot) => ballot.organizerJudgeId === user.id)) return current;
      accepted = true;
      return allocateOrganizers([{ ...current, recusedIds: [...new Set([...(current.recusedIds ?? []), user.id])] }], config)[0];
    });
    if (!accepted || !updated) return NextResponse.json({ error: "This panel action is unavailable." }, { status: 409 });
    return NextResponse.json({ submission: toPublicSubmission(updated, role), recused: action === "recuse" });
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
  if (!config || (role === "organizer" && !config.organizerIds?.includes(user.id)) ||
      (role === "judge" && !judgeCanAccess(user, config))) {
    return NextResponse.json(
      { error: "Hackathon not found for this submission." },
      { status: 404 }
    );
  }
  const allowedIds = new Set(humanCriteriaFor(existing, config).map((c) => c.id));
  const submittedIds = new Set(parsed.data.criterionScores.map((criterion) => criterion.criterionId));
  if (submittedIds.size !== parsed.data.criterionScores.length || submittedIds.size !== allowedIds.size ||
      [...allowedIds].some((criterionId) => !submittedIds.has(criterionId))) {
    return NextResponse.json({ error: "Score every criterion in the current rubric." }, { status: 400 });
  }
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
  const updated = await updateSubmission(id, (current, currentConfig, submissions) => {
    if (currentConfig.stage === "completed" || currentConfig.winnersAnnounced ||
        current.recusedIds?.includes(user.id) || !needsHumanPanel(current, currentConfig) ||
        current.humanScores.length >= currentConfig.requiredJudgesPerProject ||
        current.humanScores.some((score) => score.organizerJudgeId === user.id)) return current;
    if (role === "organizer" && (
      !currentConfig.organizerIds?.includes(user.id) ||
      !(current.organizerJudgeIds?.includes(user.id) ||
        (!current.organizerJudgeIds && currentConfig.organizerIds.length === 1))
    )) return current;

    if (currentConfig.judgingMode === "ai_prefilter") {
      const entries = submissions.filter((entry) => entry.hackathonId === currentConfig.id);
      const cut = getPrefilterCut(entries, currentConfig);
      if (cut.filteredOutIds.has(id) || (cut.active && !currentConfig.shortlist && cut.unscoredCount)) return current;
      if (cut.active) currentConfig.shortlist ??= { filteredIds: [...cut.filteredOutIds], cutoff: cut.cutoffScore, percent: cut.percent };
    }
    const scored = {
      ...current,
      humanScores: [
        ...current.humanScores,
        {
          id: scoreId,
          judgeName: parsed.data.judgeName,
          organizerJudgeId: user.id,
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
