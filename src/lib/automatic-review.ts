import { evaluateSubmissionWithInterview } from "./ai";
import { getHackathonById, getSubmissionById, updateSubmission } from "./store";
import type { HackathonConfig } from "./types";

export function usesAiJudging(config: HackathonConfig): boolean {
  return config.judgingMode !== "human_only" && config.stage !== "completed" && !config.winnersAnnounced;
}

export async function recordReviewFailure(id: string) {
  return updateSubmission(id, (current) => current.interview.aiEvaluation ? current : ({
    ...current, interview: { ...current.interview, reviewFailedAt: new Date().toISOString() },
  }));
}

/** Run after creation. A completed interview always takes precedence over an initial review. */
export async function reviewSubmission(id: string): Promise<void> {
  try {
    const submission = await getSubmissionById(id);
    if (!submission || submission.interview.aiEvaluation) return;
    const config = await getHackathonById(submission.hackathonId);
    if (!config || !usesAiJudging(config)) return;
    const aiEvaluation = await evaluateSubmissionWithInterview(submission, config);
    if (!aiEvaluation) {
      await recordReviewFailure(id);
      console.error("No AI provider returned a valid submission review", id);
      return;
    }
    await updateSubmission(id, (current, currentConfig) => {
      if (!usesAiJudging(currentConfig) || current.interview.aiEvaluation ||
          current.interview.status !== submission.interview.status &&
          current.interview.status === "completed") return current;
      return { ...current, interview: { ...current.interview, aiEvaluation } };
    });
  } catch (error) {
    await recordReviewFailure(id);
    console.error("Automatic submission review failed", id, error);
  }
}
