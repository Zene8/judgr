"use client";

import { BriefUpload } from "@/components/BriefUpload";
import type { Challenge, JudgingCriterion } from "@/lib/types";

const newId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

const rubricTotal = (criteria: JudgingCriterion[]) =>
  criteria.reduce((sum, c) => sum + Number(c.weight || 0), 0);

/** True when the challenge would pass server validation on save. */
export function isChallengeValid(challenge: Challenge): boolean {
  return (
    challenge.name.trim().length > 0 &&
    (challenge.criteria.length === 0 ||
      (rubricTotal(challenge.criteria) === 100 &&
        challenge.criteria.every(
          (c) => c.name.trim().length > 0 && c.weight >= 1
        )))
  );
}

export function ChallengeEditor({
  challenges,
  eventId,
  onChange,
  inputCls,
}: {
  challenges: Challenge[];
  eventId: string;
  onChange: (next: Challenge[]) => void;
  inputCls: string;
}) {
  const update = (id: string, patch: Partial<Challenge>) =>
    onChange(challenges.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  return (
    <section className="space-y-4 rounded-md border border-[#e5e5e5] bg-white p-6">
      <div>
        <h2 className="text-xs font-bold uppercase tracking-wider text-[#0a0a0a]">
          Challenges / Tracks
        </h2>
        <p className="mt-1 text-xs text-[#525252]">
          Optional tracks that teams opt into when submitting. Every project
          still competes overall on the main rubric. A challenge with its own
          rubric is ranked on it; otherwise it uses the overall score. Save
          the configuration to apply changes.
        </p>
      </div>

      {challenges.map((challenge) => {
        const total = rubricTotal(challenge.criteria);
        const updateCriterion = (
          id: string,
          patch: Partial<JudgingCriterion>
        ) =>
          update(challenge.id, {
            criteria: challenge.criteria.map((c) =>
              c.id === id ? { ...c, ...patch } : c
            ),
          });
        return (
          <div
            key={challenge.id}
            className="space-y-3 rounded-md border border-[#e5e5e5] bg-[#fafafa] p-4"
          >
            <div className="flex items-center gap-2">
              <input
                type="text"
                maxLength={80}
                value={challenge.name}
                onChange={(e) => update(challenge.id, { name: e.target.value })}
                placeholder="Challenge name"
                aria-label="Challenge name"
                className={inputCls}
              />
              <button
                type="button"
                onClick={() =>
                  onChange(challenges.filter((c) => c.id !== challenge.id))
                }
                className="text-xs text-[#525252] hover:text-[#ff4800]"
              >
                Remove
              </button>
            </div>
            <textarea
              rows={2}
              maxLength={1000}
              value={challenge.description}
              onChange={(e) =>
                update(challenge.id, { description: e.target.value })
              }
              placeholder="What should teams build for this challenge?"
              aria-label="Challenge description"
              className={inputCls}
            />
            <BriefUpload eventId={eventId} value={challenge.briefUrl} onChange={(briefUrl) => update(challenge.id, { briefUrl })} />
            <input
              type="text"
              maxLength={200}
              value={challenge.prize}
              onChange={(e) => update(challenge.id, { prize: e.target.value })}
              placeholder="Prize"
              aria-label="Challenge prize"
              className={inputCls}
            />
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-[#e5e5e5] bg-white px-3 py-2 text-xs">
              <span>
                <span className="font-semibold text-[#0a0a0a]">AI Judge</span>{" "}
                <span className="text-[#525252]">
                  {challenge.aiJudgingEnabled !== false
                    ? "— Opted in (AI scores & ranks this challenge)"
                    : "— Opted out (human-only judging for this challenge)"}
                </span>
              </span>
              <input
                type="checkbox"
                checked={challenge.aiJudgingEnabled !== false}
                onChange={(e) =>
                  update(challenge.id, { aiJudgingEnabled: e.target.checked })
                }
                aria-label={`AI Judge for ${challenge.name || "challenge"}`}
                className="h-4 w-4 accent-[#ff5400]"
              />
            </label>

            {challenge.criteria.length > 0 && (
              <div className="space-y-2">
                <div className="flex justify-between text-xs text-[#525252]">
                  <span>Challenge rubric (must total 100%)</span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      total === 100 ? "text-[#ff5400]" : "text-[#ff4800]"
                    }`}
                  >
                    {total}%
                  </span>
                </div>
                {challenge.criteria.map((c) => (
                  <div
                    key={c.id}
                    className="space-y-2 rounded-md border border-[#e5e5e5] bg-white p-3"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        maxLength={80}
                        value={c.name}
                        onChange={(e) =>
                          updateCriterion(c.id, { name: e.target.value })
                        }
                        aria-label="Criterion name"
                        className="flex-1 border-b border-[#e5e5e5] pb-1 text-xs font-semibold text-[#0a0a0a] focus:border-[#ff5400] focus:outline-none"
                      />
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={c.weight}
                        onChange={(e) =>
                          updateCriterion(c.id, {
                            weight: Number(e.target.value),
                          })
                        }
                        aria-label="Criterion weight"
                        className="w-14 rounded-md border border-[#e5e5e5] px-2 py-1 text-right font-mono text-xs font-bold tabular-nums text-[#ff5400]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          update(challenge.id, {
                            criteria: challenge.criteria.filter(
                              (x) => x.id !== c.id
                            ),
                          })
                        }
                        aria-label="Remove criterion"
                        className="text-xs text-[#525252] hover:text-[#ff4800]"
                      >
                        ×
                      </button>
                    </div>
                    <input
                      type="text"
                      maxLength={500}
                      value={c.aiPromptGuidance}
                      onChange={(e) =>
                        updateCriterion(c.id, {
                          aiPromptGuidance: e.target.value,
                        })
                      }
                      placeholder="AI prompt guidance..."
                      className="w-full text-[11px] text-[#525252] focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={challenge.criteria.length >= 10}
              onClick={() =>
                update(challenge.id, {
                  criteria: [
                    ...challenge.criteria,
                    {
                      id: newId("chc"),
                      name: "New Criterion",
                      description: "Challenge criterion",
                      weight: challenge.criteria.length === 0 ? 100 : 0,
                      aiPromptGuidance: "",
                    },
                  ],
                })
              }
              className="text-xs font-semibold text-[#ff5400] disabled:opacity-40"
            >
              {challenge.criteria.length === 0
                ? "+ Add a challenge-specific rubric"
                : "+ Add Criterion"}
            </button>
          </div>
        );
      })}

      <button
        type="button"
        disabled={challenges.length >= 10}
        onClick={() =>
          onChange([
            ...challenges,
            {
              id: newId("ch"),
              name: "",
              description: "",
              prize: "",
              aiJudgingEnabled: true,
              criteria: [],
            },
          ])
        }
        className="w-full rounded-md border border-[#e5e5e5] bg-white py-2 text-xs font-medium text-[#0a0a0a] hover:border-[#ff5400] disabled:opacity-40"
      >
        + Add Challenge
      </button>
    </section>
  );
}
