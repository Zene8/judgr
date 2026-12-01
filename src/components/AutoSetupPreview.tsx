import type { AutoSetupDraft } from "@/lib/autosetup";
import type { JudgingCriterion } from "@/lib/types";

const words = (s: string) =>
  s.replace(/([A-Z])/g, " $1").replace(/_/g, " ").toLowerCase();

const rubric = (criteria: JudgingCriterion[]) =>
  criteria.map((c) => `${c.name} (${c.weight}%)`).join(" • ");

export function AutoSetupPreview({
  draft,
  provider,
}: {
  draft: AutoSetupDraft;
  provider: string;
}) {
  const platform = draft.platformConfig;
  const rows: [string, string][] = [
    ["Description", draft.description],
    [
      "Judging",
      `${words(draft.judgingMode)}, ${draft.requiredJudgesPerProject} judge(s) per project, AI weight ${draft.aiWeightPercent}%`,
    ],
    ["Ends", draft.endsAt ? new Date(draft.endsAt).toUTCString() : "Not set"],
    ["Overall rubric", rubric(draft.criteria)],
    ["Prizes", draft.prizesSummary || "None"],
    ["Rules", draft.rulesSummary || "None"],
    [
      "Submission requirements",
      Object.entries(draft.requirements)
        .map(([name, value]) => `${words(name)}: ${value}`)
        .join(" • "),
    ],
    [
      platform.label,
      platform.enabled
        ? `${platform.options.join(", ")} (${platform.required ? "required" : "optional"})`
        : "Disabled",
    ],
    [
      "AI features",
      Object.entries(draft.aiCapabilities)
        .filter(([, on]) => on)
        .map(([name]) => words(name))
        .join(", ") || "None",
    ],
    ["AI instructions", draft.globalAiPrompt],
    [
      "Custom questions",
      (draft.customFields ?? [])
        .map(
          (f) =>
            `${f.label} (${words(f.type)}${f.required ? ", required" : ""}${f.options ? `: ${f.options.join(" / ")}` : ""})`
        )
        .join("\n") || "None",
    ],
  ];

  return (
    <div className="max-h-96 space-y-3 overflow-y-auto">
      {provider === "heuristic" && (
        <p className="rounded-md bg-brand-tint p-2 text-ink">
          The AI model was unavailable, so this draft comes from basic text
          matching. Check it carefully.
        </p>
      )}
      <p className="text-muted">{draft.tagline}</p>
      <dl className="space-y-2">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="font-semibold text-ink">{label}</dt>
            <dd className="whitespace-pre-line text-muted">{value}</dd>
          </div>
        ))}
        <div>
          <dt className="font-semibold text-ink">Challenges</dt>
          {(draft.challenges ?? []).length === 0 && (
            <dd className="text-muted">None</dd>
          )}
          {(draft.challenges ?? []).map((c) => (
            <dd key={c.id} className="mt-1 border-l-2 border-brand pl-2 text-muted">
              <span className="font-medium text-ink">{c.name}</span>
              {c.prize && <span> • Prize: {c.prize}</span>}
              {c.description && <p>{c.description}</p>}
              <p>{c.criteria.length ? rubric(c.criteria) : "Ranked by overall score"}</p>
            </dd>
          ))}
        </div>
      </dl>
    </div>
  );
}
