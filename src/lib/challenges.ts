// Pure, client-safe helpers for challenges (opt-in tracks within one hackathon).
import type {
  Challenge,
  HackathonConfig,
  JudgingCriterion,
  JudgingMode,
  Submission,
} from "./types";

type Entry = Pick<Submission, "challengeIds">;
type Scored = Pick<
  Submission,
  "challengeIds" | "interview" | "humanScores" | "finalBlendedScore"
>;

const round2 = (n: number) => Math.round(n * 100) / 100;

const mean = (values: number[]) =>
  values.length > 0
    ? values.reduce((sum, v) => sum + v, 0) / values.length
    : null;

/** Challenges this submission entered. Ids of removed challenges are ignored. */
export function getEnteredChallenges(
  sub: Entry,
  config: Pick<HackathonConfig, "challenges">
): Challenge[] {
  return (config.challenges ?? []).filter((c) =>
    sub.challengeIds?.includes(c.id)
  );
}

/** Whether AI judging is enabled for a challenge (defaults to true). */
export function isChallengeAiEnabled(
  challenge: Pick<Challenge, "aiJudgingEnabled">
): boolean {
  return challenge.aiJudgingEnabled !== false;
}

/** Main rubric plus the rubric of every entered challenge. */
export function allCriteriaFor(
  sub: Entry,
  config: Pick<HackathonConfig, "criteria" | "challenges">
): JudgingCriterion[] {
  return [
    ...config.criteria,
    ...getEnteredChallenges(sub, config).flatMap((c) => c.criteria),
  ];
}

/** Main rubric plus the rubric of every entered challenge with AI judging enabled. */
export function aiCriteriaFor(
  sub: Entry,
  config: Pick<HackathonConfig, "criteria" | "challenges">
): JudgingCriterion[] {
  return [
    ...config.criteria,
    ...getEnteredChallenges(sub, config)
      .filter(isChallengeAiEnabled)
      .flatMap((c) => c.criteria),
  ];
}

function blendScores(
  aiScore: number | null,
  humanAvg: number | null,
  aiWeightPercent: number,
  judgingMode: JudgingMode
): number | null {
  if (judgingMode === "ai_only") {
    return aiScore !== null ? round2(aiScore) : null;
  }
  if (
    judgingMode === "human_only" ||
    judgingMode === "ai_co_judge" ||
    judgingMode === "ai_prefilter"
  ) {
    // In ai_co_judge and ai_prefilter, AI scores/filters first and human review
    // becomes authoritative once submitted.
    if (humanAvg !== null) return round2(humanAvg);
    return (judgingMode === "ai_co_judge" || judgingMode === "ai_prefilter") &&
      aiScore !== null
      ? round2(aiScore)
      : null;
  }

  if (aiScore !== null && humanAvg !== null) {
    const aiRatio = aiWeightPercent / 100;
    return round2(aiScore * aiRatio + humanAvg * (1 - aiRatio));
  }
  if (humanAvg !== null) return round2(humanAvg);
  if (aiScore !== null) return round2(aiScore);
  return null;
}

export interface PrefilterResult {
  active: boolean;
  percent: number;
  filteredOutIds: Set<string>;
  cutoffScore: number | null;
  cutCount: number;
  advancingCount: number;
  unscoredCount: number;
}

/**
 * In "ai_prefilter" mode, eliminates the lowest X% of AI-scored submissions so
 * human judges only evaluate advancing projects. Always keeps at least 1
 * scored project advancing when any project has been AI-scored.
 */
export function getPrefilterCut<
  T extends Pick<Submission, "id" | "interview">,
>(
  submissions: T[],
  config: Pick<HackathonConfig, "judgingMode" | "aiFilterBottomPercent"> | null
): PrefilterResult {
  const percent = Math.max(
    0,
    Math.min(95, Math.round(config?.aiFilterBottomPercent ?? 50))
  );
  if (!config || config.judgingMode !== "ai_prefilter" || percent <= 0) {
    return {
      active: false,
      percent,
      filteredOutIds: new Set<string>(),
      cutoffScore: null,
      cutCount: 0,
      advancingCount: submissions.length,
      unscoredCount: 0,
    };
  }

  const scored = submissions
    .filter((s) => s.interview.aiEvaluation !== null)
    .sort((a, b) => {
      const diff =
        (a.interview.aiEvaluation?.overallScore ?? 0) -
        (b.interview.aiEvaluation?.overallScore ?? 0);
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });

  const unscoredCount = submissions.length - scored.length;
  const maxCut = Math.max(0, scored.length - 1);
  const cutCount = Math.min(
    maxCut,
    Math.floor((scored.length * percent) / 100)
  );
  const filteredOut = scored.slice(0, cutCount);
  const advancing = scored.slice(cutCount);

  return {
    active: true,
    percent,
    filteredOutIds: new Set(filteredOut.map((s) => s.id)),
    cutoffScore:
      advancing.length > 0
        ? (advancing[0].interview.aiEvaluation?.overallScore ?? null)
        : null,
    cutCount,
    advancingCount: advancing.length + unscoredCount,
    unscoredCount,
  };
}

/** Overall score, from the main rubric. */
export function computeBlendedScore(
  sub: Pick<Submission, "interview" | "humanScores">,
  aiWeightPercent: number,
  judgingMode: JudgingMode = "ai_plus_human"
): number | null {
  return blendScores(
    sub.interview.aiEvaluation?.overallScore ?? null,
    mean(sub.humanScores.map((h) => h.overallScore)),
    aiWeightPercent,
    judgingMode
  );
}

/** 0-100 weighted score, or null unless every criterion was scored. */
function rubricScore(
  scores: { criterionId: string; score: number }[],
  criteria: JudgingCriterion[]
): number | null {
  let total = 0;
  for (const criterion of criteria) {
    const match = scores.find((s) => s.criterionId === criterion.id);
    if (!match) return null;
    total += (match.score / 10) * criterion.weight;
  }
  return round2(total);
}

/**
 * Score used to rank a submission within a challenge. A challenge without its
 * own rubric ranks by the overall score.
 */
export function challengeScore(
  sub: Scored,
  challenge: Challenge,
  config: Pick<HackathonConfig, "aiWeightPercent" | "judgingMode">
): number | null {
  const aiEnabled = isChallengeAiEnabled(challenge);
  if (challenge.criteria.length === 0) {
    if (aiEnabled) return sub.finalBlendedScore;
    const humanOverall = mean(sub.humanScores.map((h) => h.overallScore));
    return humanOverall !== null ? round2(humanOverall) : null;
  }
  const ai =
    aiEnabled && sub.interview.aiEvaluation
      ? rubricScore(sub.interview.aiEvaluation.criterionScores, challenge.criteria)
      : null;
  const human = sub.humanScores
    .map((h) => rubricScore(h.criterionScores, challenge.criteria))
    .filter((v): v is number => v !== null);
  return blendScores(
    ai,
    mean(human),
    config.aiWeightPercent,
    aiEnabled ? config.judgingMode : "human_only"
  );
}

export function getOverallWinners<T extends { finalBlendedScore: number | null }>(projects: T[]): T[] {
  let topScore = -Infinity;
  let winners: T[] = [];
  for (const project of projects) {
    const score = project.finalBlendedScore;
    if (score === null || !Number.isFinite(score) || score < topScore) continue;
    if (score > topScore) winners = [];
    topScore = score;
    winners.push(project);
  }
  return winners;
}
