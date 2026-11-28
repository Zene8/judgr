import { HACKATHON_TEMPLATE } from "./seed";
import type {
  Challenge,
  CustomFieldType,
  CustomFormField,
  FieldRequirement,
  HackathonConfig,
  JudgingCriterion,
} from "./types";

export type AutoSetupDraft = Omit<
  HackathonConfig,
  "id" | "updatedAt" | "organizerEmails" | "invites"
>;

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const objects = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

function text(v: unknown, max: number, fallback = "", min = 0): string {
  const raw = Array.isArray(v) ? v.join("\n") : v;
  const s = typeof raw === "string" ? raw.trim().slice(0, max).trim() : "";
  return s.length >= Math.max(min, 1) ? s : fallback;
}

const bool = (v: unknown, fallback: boolean) =>
  typeof v === "boolean" ? v : fallback;

function int(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === "number" || typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) && v !== ""
    ? Math.min(max, Math.max(min, Math.round(n)))
    : fallback;
}

function pick<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(v as T) ? (v as T) : fallback;
}

function strings(v: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(v)) return [];
  const cleaned = v.map((x) => text(x, maxLength)).filter(Boolean);
  return Array.from(new Set(cleaned)).slice(0, maxItems);
}

const newId = (prefix: string) =>
  `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

/** Rescales weights to whole numbers (each at least 1) totalling exactly 100. */
function balanceWeights(weights: number[]): number[] {
  const positive = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const total = positive.reduce((a, b) => a + b, 0);
  const spare = 100 - weights.length;
  const exact = positive.map((w) =>
    total > 0 ? (w / total) * 100 - 1 : spare / weights.length
  );
  const clamped = exact.map((x) => Math.max(0, x));
  const scale = spare / clamped.reduce((a, b) => a + b, 0);
  const shares = clamped.map((x) => x * scale);
  const out = shares.map((x) => Math.floor(x + 1e-9));
  let left = spare - out.reduce((a, b) => a + b, 0);
  const byRemainder = shares
    .map((x, i) => ({ i, rest: x - out[i] }))
    .sort((a, b) => b.rest - a.rest);
  for (let k = 0; left > 0; k++, left--) out[byRemainder[k].i] += 1;
  return out.map((x) => x + 1);
}

function criteriaFrom(v: unknown, prefix: string): JudgingCriterion[] {
  const items = objects(v)
    .filter((c) => text(c.name, 80))
    .slice(0, 10);
  if (!items.length) return [];
  // Keep the author's weights when they already add up; otherwise rescale.
  const given = items.map((c) => Number(c.weight));
  const valid =
    given.every((w) => Number.isInteger(w) && w >= 1) &&
    given.reduce((a, b) => a + b, 0) === 100;
  const weights = valid ? given : balanceWeights(given);
  return items.map((c, i) => {
    const name = text(c.name, 80);
    return {
      id: newId(prefix),
      name,
      description: text(c.description, 400, name),
      weight: weights[i],
      aiPromptGuidance: text(c.aiPromptGuidance, 500),
    };
  });
}

function challengesFrom(v: unknown): Challenge[] {
  return objects(v)
    .filter((c) => text(c.name, 80))
    .slice(0, 10)
    .map((c) => ({
      id: newId("ch"),
      name: text(c.name, 80),
      description: text(c.description, 1000),
      prize: text(c.prize, 200),
      aiJudgingEnabled:
        typeof c.aiJudgingEnabled === "boolean" ? c.aiJudgingEnabled : true,
      criteria: criteriaFrom(c.criteria, "chc"),
    }));
}

const FIELD_TYPES: readonly CustomFieldType[] = [
  "short_text",
  "long_text",
  "number",
  "url",
  "select",
  "checkbox",
];

function fieldsFrom(v: unknown): CustomFormField[] {
  return objects(v)
    .filter((f) => text(f.label, 120))
    .slice(0, 25)
    .map((f) => {
      const options = strings(f.options, 30, 80);
      let type = pick(f.type, FIELD_TYPES, "short_text");
      if (type === "select" && !options.length) type = "short_text";
      const placeholder = text(f.placeholder, 120);
      return {
        id: newId("cf"),
        label: text(f.label, 120),
        type,
        required: bool(f.required, false),
        ...(placeholder ? { placeholder } : {}),
        ...(type === "select" ? { options } : {}),
      };
    });
}

/**
 * Turns untrusted input (model output or parsed brief) into a complete draft
 * that satisfies hackathonUpdateSchema. Missing or invalid values come from
 * `base`.
 */
export function normalizeDraft(raw: unknown, base: AutoSetupDraft): AutoSetupDraft {
  const r = isObj(raw) ? raw : {};
  const section = (key: string): Obj => {
    const v = r[key];
    return isObj(v) ? v : {};
  };
  const req = section("requirements");
  const platform = section("platformConfig");
  const ai = section("aiCapabilities");

  const requirement = (key: keyof AutoSetupDraft["requirements"]) =>
    pick<FieldRequirement>(
      req[key],
      ["required", "optional", "disabled"],
      base.requirements[key]
    );
  const capability = (key: keyof AutoSetupDraft["aiCapabilities"]) =>
    bool(ai[key], Boolean(base.aiCapabilities[key]));

  const options = strings(platform.options, 20, 60);
  const criteria = criteriaFrom(r.criteria, "cr");
  const endsAtMs = typeof r.endsAt === "string" ? Date.parse(r.endsAt) : NaN;

  return {
    title: text(r.title, 120, base.title, 2),
    tagline: text(r.tagline, 200, base.tagline, 2),
    description: text(r.description, 4000, base.description, 10),
    prizesSummary: text(r.prizesSummary, 1000, base.prizesSummary),
    rulesSummary: text(r.rulesSummary, 2000, base.rulesSummary),
    stage: base.stage,
    endsAt: Number.isNaN(endsAtMs)
      ? base.endsAt
      : new Date(endsAtMs).toISOString(),
    judgingMode: pick(
      r.judgingMode,
      [
        "ai_only",
        "ai_summary",
    "ai_co_judge",
        "ai_plus_human",
        "ai_prefilter",
        "human_only",
      ] as const,
      base.judgingMode
    ),
    requiredJudgesPerProject: int(
      r.requiredJudgesPerProject,
      0,
      20,
      base.requiredJudgesPerProject
    ),
    aiWeightPercent: int(r.aiWeightPercent, 0, 100, base.aiWeightPercent),
    aiFilterBottomPercent: int(
      r.aiFilterBottomPercent,
      0,
      95,
      base.aiFilterBottomPercent ?? 50
    ),
    globalAiPrompt: text(r.globalAiPrompt, 2000, base.globalAiPrompt),
    winnersAnnounced: false,
    requirements: {
      codeRepo: requirement("codeRepo"),
      demoVideo: requirement("demoVideo"),
      markdownBlurb: requirement("markdownBlurb"),
      presentation: requirement("presentation"),
      photos: requirement("photos"),
      standardInfo: requirement("standardInfo"),
    },
    platformConfig: {
      enabled: bool(platform.enabled, base.platformConfig.enabled),
      required: bool(platform.required, base.platformConfig.required),
      label: text(platform.label, 60, base.platformConfig.label),
      options: options.length ? options : [...base.platformConfig.options],
    },
    aiCapabilities: {
      codeScanning: capability("codeScanning"),
      markdownScanning: capability("markdownScanning"),
      photoAnalysis: capability("photoAnalysis"),
      videoAnalysis: capability("videoAnalysis"),
      presentationAnalysis: capability("presentationAnalysis"),
      qaInterview: capability("qaInterview"),
    },
    customFields: Array.isArray(r.customFields)
      ? fieldsFrom(r.customFields)
      : base.customFields,
    criteria: criteria.length ? criteria : base.criteria,
    challenges: Array.isArray(r.challenges)
      ? challengesFrom(r.challenges)
      : base.challenges,
  };
}

// ---- Basic brief parsing, used when no AI model is available.

const HEADINGS = {
  challenges: /^(?:sponsor |challenge )?(?:challenges?|tracks?)$/i,
  criteria: /^(?:judging(?: criteria)?|criteria|rubric|scoring)$/i,
  questions: /^(?:custom |extra |submission )?(?:questions|form fields)$/i,
  prizes: /^(?:prizes?|awards?)$/i,
  rules: /^rules$/i,
};
type SectionKey = keyof typeof HEADINGS;

const stripBullet = (line: string) =>
  line.replace(/^\s*(?:#+|[-*•]|\d+[.)])\s*/, "").trim();

/** Groups lines under headings such as "Challenges:" followed by a list. */
function readSections(brief: string) {
  const sections: Record<SectionKey, string[]> = {
    challenges: [],
    criteria: [],
    questions: [],
    prizes: [],
    rules: [],
  };
  const other: string[] = [];
  let current: SectionKey | null = null;
  let inList = false;
  for (const rawLine of brief.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      if (inList) current = null;
      continue;
    }
    const heading = /^(?:#+\s*)?([A-Za-z ]+?)\s*(?::\s*(.*))?$/.exec(line);
    const key = heading
      ? (Object.keys(HEADINGS) as SectionKey[]).find((k) =>
          HEADINGS[k].test(heading[1])
        )
      : undefined;
    if (heading && key) {
      const rest = heading[2]?.trim();
      if (rest) {
        sections[key].push(
          ...(key === "prizes" || key === "rules" ? [rest] : rest.split(/\s*[;,]\s*/))
        );
        current = null;
      } else {
        current = key;
        inList = false;
      }
      continue;
    }
    const bullet = /^(?:[-*•]|\d+[.)])\s/.test(line);
    if (current && (bullet || !inList)) {
      inList = inList || bullet;
      sections[current].push(stripBullet(line));
      continue;
    }
    current = null;
    other.push(line);
  }
  return { sections, other };
}

/** Finds "Name 40%" / "Name (40%)" / "40% name" pairs in a list. */
function weighted(source: string): { name: string; weight: number }[] {
  return source
    .split(/\s*(?:[;,•|]|\band\b(?=[^%]*%))\s*/)
    .flatMap((part) => {
      const after = /^(.*?)[\s(:=–-]+(\d{1,3})\s*%\)?\.?$/.exec(part.trim());
      const before = /^(\d{1,3})\s*%\s*(?:for |on )?(.+?)\.?$/.exec(part.trim());
      const name = (after?.[1] ?? before?.[2] ?? "").trim();
      const weight = Number(after?.[2] ?? before?.[1]);
      return name && name.length <= 80 ? [{ name, weight }] : [];
    });
}

const sumsTo100 = (items: { weight: number }[]) =>
  items.length > 1 && items.reduce((a, c) => a + c.weight, 0) === 100;

function parseChallenge(line: string) {
  let rest = stripBullet(line);
  let criteria: { name: string; weight: number }[] = [];
  const rubric = /\b(?:judged on|criteria|rubric)\s*:?\s*(.+)$/i.exec(rest);
  if (rubric) {
    criteria = weighted(rubric[1].replace(/[)\]]\s*$/, ""));
    rest = rest.slice(0, rubric.index).replace(/[\s([.;,–-]+$/, "");
  }
  let prize = "";
  const prizeMatch =
    /\bprize\s*:\s*([^)\]]+)/i.exec(rest) ??
    /((?:[£$€]\s?\d[\d,.]*k?)[^).;]*)/i.exec(rest);
  if (prizeMatch) {
    prize = prizeMatch[1].trim();
    rest = (rest.slice(0, prizeMatch.index) + rest.slice(prizeMatch.index + prizeMatch[0].length))
      .replace(/\(\s*\)/g, "")
      .replace(/[\s([.;,:–-]+$/, "");
  }
  const split = /^(.+?)(?:\s*:\s+|\s+[–—-]\s+)(.+)$/.exec(rest);
  const name = (split?.[1] ?? rest).trim();
  return {
    name,
    description: split?.[2]?.trim() ?? "",
    prize,
    criteria: sumsTo100(criteria) ? criteria : [],
  };
}

function parseQuestion(line: string) {
  const label = line.replace(/\s*\((?:required|optional)\)\s*$/i, "").trim();
  return {
    label,
    type: /\b(?:url|link)\b/i.test(label) ? "url" : "short_text",
    required: /\(required\)\s*$/i.test(line),
  };
}

function requirementFor(lower: string, noun: string): FieldRequirement | undefined {
  const n = `(?:${noun})`;
  if (new RegExp(`\\bno ${n}|${n}s? (?:is |are )?(?:not (?:needed|accepted)|disabled)`).test(lower))
    return "disabled";
  if (new RegExp(`optional ${n}|${n}s? (?:is |are )?optional`).test(lower)) return "optional";
  if (
    new RegExp(
      `(?:require[sd]?|must (?:include|submit|provide)) (?:a |an |the )?${n}|${n}s? (?:is |are )?(?:required|mandatory)`
    ).test(lower)
  )
    return "required";
  return undefined;
}

export function parseBrief(brief: string): Obj {
  const lower = brief.toLowerCase();
  const { sections, other } = readSections(brief);
  const sentences = other.flatMap((l) => l.split(/(?<=[.!?])\s+/));

  const named = /\b(?:called|named)\s+["“]?([A-Z0-9][^"”.,;\n]{1,80})/.exec(brief);
  const firstLine = stripBullet(other[0] ?? "");
  const firstSentence = firstLine.split(/(?<=[.!?])\s/)[0] ?? "";
  const title = named?.[1] ?? firstSentence.replace(/[.!?]$/, "").slice(0, 80);
  const secondLine = other[1] && other[1].length <= 200 ? other[1] : "";

  const matching = (pattern: RegExp) =>
    sentences.filter((s) => pattern.test(s)).join("\n");

  const challenges = [
    ...sections.challenges,
    ...other.filter((l) => /^(?:challenge|track)(?: \d+)?\s*:/i.test(stripBullet(l)))
      .map((l) => stripBullet(l).replace(/^(?:challenge|track)(?: \d+)?\s*:\s*/i, "")),
  ].map(parseChallenge);

  let criteria = weighted(sections.criteria.join("; "));
  if (!sumsTo100(criteria)) {
    for (const s of sentences) {
      const inline = /\b(?:judged on|judging criteria|criteria|rubric)\s*(?:is|are|:)?\s*(.+)$/i.exec(s);
      if (inline) criteria = weighted(inline[1]);
      if (sumsTo100(criteria)) break;
    }
  }
  if (!sumsTo100(criteria)) {
    // Unweighted list under a criteria heading: split the weight evenly.
    criteria = sections.criteria
      .filter((c) => c.length <= 80)
      .map((name) => ({ name, weight: Number(/(\d+)\s*%/.exec(name)?.[1] ?? 0) }));
  }

  const mode = /\bco-?judg|judges? approves? (?:the )?ai/.test(lower)
    ? "ai_co_judge"
    : /\bai[- ]only\b|fully automat/.test(lower)
      ? "ai_only"
      : /\bhuman[- ]only\b|\bno ai judg/.test(lower)
        ? "human_only"
        : undefined;

  const ends = /\b(?:ends?|deadline|closes?|due)\b[^\n]{0,40}?(\d{4}-\d{2}-\d{2})(?:[ t](\d{2}:\d{2}))?/.exec(lower);
  const platforms = /\bplatforms?\s*:\s*([^.\n]+)/i.exec(brief);
  const requirements = {
    codeRepo: requirementFor(lower, "code repo(?:sitory)?|repo(?:sitory)?|github link"),
    demoVideo: requirementFor(lower, "demo video|video"),
    markdownBlurb: requirementFor(lower, "write-?up|markdown(?: blurb)?|readme"),
    presentation: requirementFor(lower, "presentation|slide ?deck|slides"),
    photos: requirementFor(lower, "photo|screenshot"),
  };

  return {
    title,
    tagline: secondLine || `${title} hackathon`.slice(0, 200),
    description: brief.slice(0, 4000),
    prizesSummary: sections.prizes.join("\n") || matching(/\bprizes?\b|[£$€]\s?\d/i),
    rulesSummary:
      sections.rules.join("\n") ||
      matching(/\brules?\b|\bmust\b|\beligib|\bteams? (?:of|size|may|can)\b|\bnot allowed\b/i),
    judgingMode: mode,
    requiredJudgesPerProject: /(\d+) (?:human )?judges? (?:per|for each|each)/.exec(lower)?.[1],
    aiWeightPercent:
      /\bai (?:score )?(?:weight(?:ed|ing)?|counts?(?: for)?)\D{0,12}(\d{1,3})\s*%/.exec(lower)?.[1],
    globalAiPrompt: `Use the organizer's brief as your primary rubric context:\n${brief}`,
    endsAt: ends ? `${ends[1]}T${ends[2] ?? "23:59"}:00Z` : undefined,
    requirements,
    platformConfig: platforms
      ? { enabled: true, options: platforms[1].split(/\s*(?:,|;|\bor\b|\band\b)\s*/) }
      : {},
    customFields: sections.questions.map(parseQuestion),
    criteria,
    challenges,
  };
}

export function buildHeuristicDraft(brief: string): AutoSetupDraft {
  const template = structuredClone(HACKATHON_TEMPLATE);
  delete template.organizerEmails;
  delete template.invites;
  return normalizeDraft(parseBrief(brief), {
    ...template,
    title: "Custom Hackathon",
    tagline: "Custom hackathon",
    description: "Custom hackathon description.",
    challenges: [],
  });
}

// ---- Applying a draft to an existing hackathon.

const key = (s: string) => s.trim().toLowerCase();

/** Reuses ids of same-named items so existing entries and scores stay linked. */
function keepIds<T extends { id: string }>(
  next: T[],
  current: T[],
  nameOf: (item: T) => string
): T[] {
  const unused = new Map(current.map((c) => [key(nameOf(c)), c.id]));
  return next.map((item) => {
    const id = unused.get(key(nameOf(item)));
    unused.delete(key(nameOf(item)));
    return id ? { ...item, id } : item;
  });
}

export function applyDraft(
  current: HackathonConfig,
  draft: AutoSetupDraft
): HackathonConfig {
  const currentChallenges = current.challenges ?? [];
  const currentFields = current.customFields ?? [];
  return {
    ...current,
    ...draft,
    // Auto-setup never moves an event between stages or retracts results.
    stage: current.stage,
    winnersAnnounced: current.winnersAnnounced,
    endsAt: draft.endsAt ?? current.endsAt,
    criteria: keepIds(draft.criteria, current.criteria, (c) => c.name),
    // A brief that mentions no challenges or questions leaves existing ones.
    challenges: draft.challenges?.length
      ? keepIds(draft.challenges, currentChallenges, (c) => c.name).map((c) => ({
          ...c,
          criteria: keepIds(
            c.criteria,
            currentChallenges.find((x) => x.id === c.id)?.criteria ?? [],
            (x) => x.name
          ),
        }))
      : currentChallenges,
    customFields: draft.customFields?.length
      ? keepIds(draft.customFields, currentFields, (f) => f.label)
      : currentFields,
  };
}
