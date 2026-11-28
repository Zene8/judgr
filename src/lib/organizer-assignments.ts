import { needsHumanPanel } from "./challenges";
import { randomInt } from "node:crypto";
import type { HackathonConfig, Submission } from "./types";

type AssignmentConfig = Pick<HackathonConfig, "challenges" | "organizerIds" | "judgingMode" | "requiredJudgesPerProject">;

function eligibleOrganizers(submission: Submission, config: AssignmentConfig): string[] {
  const scored = new Set(submission.humanScores.map((score) => score.organizerJudgeId));
  return [...new Set(config.organizerIds ?? [])].filter((id) => !scored.has(id) && !submission.recusedIds?.includes(id));
}

function slots(submission: Submission, config: AssignmentConfig, eligibleCount: number): number {
  if (!needsHumanPanel(submission, config)) return 0;
  return Math.min(eligibleCount, Math.max(0, config.requiredJudgesPerProject - submission.humanScores.length));
}

export function needsOrganizerAllocation(submission: Submission, config: AssignmentConfig): boolean {
  const eligible = eligibleOrganizers(submission, config);
  const assigned = submission.organizerJudgeIds ?? [];
  return assigned.length !== slots(submission, config, eligible.length) ||
    new Set(assigned).size !== assigned.length || assigned.some((id) => !eligible.includes(id));
}

/** Keep existing assignments unless redistributing, then fill open slots in randomized load order. */
export function allocateOrganizers(
  submissions: Submission[],
  config: AssignmentConfig,
  redistribute?: "all" | ReadonlySet<string>,
): Submission[] {
  const load = new Map<string, number>();
  const plans = submissions.map((submission) => {
    const eligible = eligibleOrganizers(submission, config);
    const count = slots(submission, config, eligible.length);
    const previous = submission.organizerJudgeIds ?? [];
    const reset = redistribute === "all" || redistribute?.has(submission.id);
    const assigned = reset ? [] : [...new Set(previous)].filter((id) => eligible.includes(id)).slice(0, count);
    for (const id of assigned) load.set(id, (load.get(id) ?? 0) + 1);
    return { submission, eligible, count, previous, assigned, reset, order: randomInt(2 ** 31) };
  });

  for (const plan of [...plans].sort((a, b) => a.order - b.order)) {
    while (plan.assigned.length < plan.count) {
      const candidates = plan.eligible.filter((id) => !plan.assigned.includes(id));
      const alternatives = plan.reset ? candidates.filter((id) => !plan.previous.includes(id)) : [];
      const pool = redistribute !== "all" && alternatives.length ? alternatives : candidates;
      const leastBusy = Math.min(...pool.map((id) => load.get(id) ?? 0));
      const tied = pool.filter((id) => (load.get(id) ?? 0) === leastBusy);
      const different = tied.filter((id) => alternatives.includes(id));
      const choices = different.length ? different : tied;
      const id = choices[randomInt(choices.length)];
      plan.assigned.push(id);
      load.set(id, leastBusy + 1);
    }
  }

  return plans.map(({ submission, previous, assigned }) =>
    assigned.length === previous.length && assigned.every((id) => previous.includes(id))
      ? submission
      : { ...submission, organizerJudgeIds: assigned },
  );
}
