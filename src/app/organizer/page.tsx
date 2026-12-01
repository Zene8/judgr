"use client";
import { BriefUpload } from "@/components/BriefUpload";

import Link from "next/link";
import { fetchJson } from "@/lib/fetch-json";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  Plus,
  Sparkles,
} from "lucide-react";
import { HackathonCard, HackathonCardGrid, type HackathonSummary } from "@/components/HackathonCards";
import { AutoSetupPreview } from "@/components/AutoSetupPreview";
import { ChallengeEditor, isChallengeValid } from "@/components/ChallengeEditor";
import { SubmissionLinkBox } from "@/components/SubmissionLinkBox";
import { applyDraft, type AutoSetupDraft } from "@/lib/autosetup";
import {
  disputedCriteria, needsPanelDecision, allCriteriaFor,
  challengeScore,
  getEnteredChallenges,
  needsHumanPanel, getPrefilterCut,
  getOverallWinners,
} from "@/lib/challenges";
import type {
  CustomFieldType,
  FieldRequirement,
  HackathonConfig,
  HackathonStage,
  JudgingMode,
  PublicSubmission,
} from "@/lib/types";

type OrganizerView = "dashboard" | "create" | "edit";
type OrganizerTab = "setup" | "queue";
type QueueFilter = "all" | "needs_judging" | "judged" | "filtered_out";

const STAGE_LABELS: Record<HackathonStage, string> = {
  submissions: "01 Submissions",
  ai_interview: "02 AI Q&A",
  judging: "03 Human Judging",
  completed: "04 Results",
};

function defaultEndDateTimeUtc(): string {
  const dt = new Date(Date.now() + 48 * 60 * 60 * 1000);
  dt.setMinutes(0, 0, 0);
  return dt.toISOString().slice(0, 16);
}

function isSubmissionJudged(
  sub: PublicSubmission,
  config: HackathonConfig
): boolean {
  const hasAi = Boolean(sub.interview.aiEvaluation);
  const hasHumans = sub.humanScores.length >= config.requiredJudgesPerProject;
  if (config.judgingMode === "ai_only") return hasAi && (!needsHumanPanel(sub, config) || hasHumans);
  if (config.judgingMode === "human_only" || config.judgingMode === "ai_summary") return hasHumans;
  return hasAi && hasHumans;
}

// Draft keys combine the submission and challenge IDs.
function awardDrafts(subs: PublicSubmission[]): Record<string, string> {
  const drafts: Record<string, string> = {};
  for (const s of subs) {
    for (const [challengeId, award] of Object.entries(s.challengeAwards ?? {})) {
      drafts[`${s.id}:${challengeId}`] = award;
    }
  }
  return drafts;
}

export default function OrganizerPage() {
  const [role, setRole] = useState<string>("loading");
  const [view, setView] = useState<OrganizerView>("dashboard");
  const [tab, setTab] = useState<OrganizerTab>("setup");
  const [queueFilter, setQueueFilter] = useState<QueueFilter>("all");
  const [config, setConfig] = useState<HackathonConfig | null>(null);
  const [hackathons, setHackathons] = useState<HackathonSummary[]>([]);
  const [submissions, setSubmissions] = useState<PublicSubmission[]>([]);
  const [optionsText, setOptionsText] = useState("");
  const [showDevpostImport, setShowDevpostImport] = useState(false);
  const [importingDevpost, setImportingDevpost] = useState(false);
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [autoJudgingId, setAutoJudgingId] = useState<string | null>(null);
  const [winnerDrafts, setWinnerDrafts] = useState<Record<string, string>>({});
  const [newTitle, setNewTitle] = useState("");
  const [newTagline, setNewTagline] = useState("");
  const [newEndsAt, setNewEndsAt] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newPrizes, setNewPrizes] = useState("");
  const [newRules, setNewRules] = useState("");
  const [newPromoted, setNewPromoted] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [lastInviteLink, setLastInviteLink] = useState<string | null>(null);
  const [autoPrompt, setAutoPrompt] = useState("");
  const [autoLoading, setAutoLoading] = useState(false);
  const [autoDraft, setAutoDraft] = useState<AutoSetupDraft | null>(null);
  const [autoProvider, setAutoProvider] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async (signal?: AbortSignal, eventId?: string, includeSelected = true) => {
    try {
      const auth = await fetchJson("/api/auth", signal);
      if (auth.role === "organizer") {
        const url = eventId ? `/api/hackathon?event=${encodeURIComponent(eventId)}` : "/api/hackathon";
        const data = await fetchJson(url, signal);
        const selected = includeSelected ? data.hackathon as HackathonConfig | null : null;
        const projects = selected
          ? await fetchJson(`/api/submissions?event=${encodeURIComponent(selected.id)}`, signal)
          : { submissions: [] };
        if (signal?.aborted) return;
        setConfig(selected);
        setOptionsText(selected?.platformConfig.options.join(", ") ?? "");
        setHackathons(data.hackathons ?? []);
        const subs: PublicSubmission[] = projects.submissions ?? [];
        setSubmissions(subs);
        setWinnerDrafts(awardDrafts(subs));
      }
      if (signal?.aborted) return;
      setRole(auth.role ?? "public");
      setLoadError(false);
    } catch {
      if (!signal?.aborted) setLoadError(true);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) void loadData(controller.signal, undefined, false);
    });
    return () => controller.abort();
  }, [loadData]);

  async function saveConfig(
    nextConfig: HackathonConfig,
    platformOptions = optionsText
  ): Promise<boolean> {
    setError(null);
    setMessage(null);
    setSaving(true);
    const parsedOptions = platformOptions
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      const res = await fetch(`/api/hackathon?event=${encodeURIComponent(nextConfig.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: nextConfig.title,
          tagline: nextConfig.tagline,
          description: nextConfig.description,
          prizesSummary: nextConfig.prizesSummary,
          briefUrl: nextConfig.briefUrl ?? "",
          rulesSummary: nextConfig.rulesSummary,
          stage: nextConfig.stage,
          demoSessionInstructions: nextConfig.demoSessionInstructions ?? "",
          endsAt: nextConfig.endsAt ?? null,
          judgingMode: nextConfig.judgingMode,
          requiredJudgesPerProject: Number(nextConfig.requiredJudgesPerProject),
          aiWeightPercent: Number(nextConfig.aiWeightPercent),
          aiFilterBottomPercent: Number(nextConfig.aiFilterBottomPercent ?? 50),
          globalAiPrompt: nextConfig.globalAiPrompt,
          winnersAnnounced: nextConfig.winnersAnnounced,
          promoted: Boolean(nextConfig.promoted),
          requirements: nextConfig.requirements,
          platformConfig: {
            ...nextConfig.platformConfig,
            options: parsedOptions,
          },
          aiCapabilities: nextConfig.aiCapabilities,
          customFields: (nextConfig.customFields ?? []).map((f) => ({
            ...f,
            options: f.options?.filter((o) => o.trim().length > 0),
          })),
          criteria: nextConfig.criteria.map((c) => ({
            ...c,
            weight: Number(c.weight),
          })),
          challenges: nextConfig.challenges ?? [],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(
          data.details?.formErrors?.join(", ") ||
            data.error ||
            "Failed to save configuration"
        );
        return false;
      }
      setConfig(data.hackathon);
      setHackathons((prev) =>
        prev.map((h) =>
          h.id === data.hackathon.id
            ? {
                ...h,
                title: data.hackathon.title,
                tagline: data.hackathon.tagline,
                stage: data.hackathon.stage,
                endsAt: data.hackathon.endsAt ?? null,
                judgingMode: data.hackathon.judgingMode,
                winnersAnnounced: data.hackathon.winnersAnnounced,
                promoted: Boolean(data.hackathon.promoted),
                challengeCount: (data.hackathon.challenges ?? []).length,
                updatedAt: data.hackathon.updatedAt,
              }
            : h
        )
      );
      setMessage("Configuration saved.");
      return true;
    } catch {
      setError("Network error saving configuration");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateHackathon(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setCreating(true);
    try {
      const res = await fetch("/api/hackathon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle,
          tagline: newTagline,
          description: newDescription,
          prizesSummary: newPrizes,
          rulesSummary: newRules,
          endsAt: newEndsAt ? `${newEndsAt}:00.000Z` : null,
          promoted: newPromoted,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to create hackathon");
        return;
      }
      setNewTitle("");
      setNewTagline("");
      setNewDescription("");
      setNewPrizes("");
      setNewRules("");
      setNewPromoted(false);
      setNewEndsAt(defaultEndDateTimeUtc());
      setAutoDraft(null);
      setAutoPrompt("");
      await loadData();
      setTab("setup");
      setView("edit");
      setMessage(
        "Hackathon created! Edit your rubric weights, submission requirements, custom questions, and challenges below."
      );
      setTimeout(() => {
        document
          .getElementById("rubric-and-requirements")
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 100);
    } finally {
      setCreating(false);
    }
  }

  async function handleSelectHackathon(
    hackathonId: string,
    targetTab?: OrganizerTab
  ) {
    setError(null);
    setMessage(null);
    setSwitchingId(hackathonId);
    try {
      const response = await fetch("/api/hackathon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "select", hackathonId }),
      });
      if (!response.ok) throw new Error("Could not open this hackathon.");
      await loadData(undefined, hackathonId);
      setTab(targetTab ?? "setup");
      setView("edit");
    } catch {
      setError("Could not open this hackathon.");
    } finally {
      setSwitchingId(null);
    }
  }

  async function handleAutoJudge(subId: string): Promise<boolean> {
    setAutoJudgingId(subId);
    setError(null);
    try {
      const res = await fetch(`/api/submissions/${subId}/auto-judge`, { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.submission?.interview.aiEvaluation) {
        setError(data.error || "AI review is still pending.");
        return false;
      }
      setSubmissions((prev) => prev.map((s) => s.id === subId ? data.submission : s));
      return true;
    } catch {
      setError("Could not reach AI judging. Try again.");
      return false;
    } finally {
      setAutoJudgingId(null);
    }
  }

  async function handleAutoJudgeAllPending() {
    const pending = submissions.filter((s) => !s.interview.aiEvaluation);
    let reviewed = 0;
    for (const s of pending) {
      if (await handleAutoJudge(s.id)) reviewed++;
    }
    setMessage(`AI reviewed ${reviewed} of ${pending.length} pending projects.`);
  }

  async function handleAssignWinner(subId: string, challengeId: string) {
    const draftKey = `${subId}:${challengeId}`;
    const award = winnerDrafts[draftKey]?.trim() || null;
    const res = await fetch(`/api/submissions/${subId}/winner`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ winnerAward: award, challengeId }),
    });
    const data = await res.json();
    if (res.ok && data.submission) {
      setSubmissions((prev) =>
        prev.map((s) => (s.id === subId ? data.submission : s))
      );
      setMessage(
        award
          ? `Assigned "${award}" to ${data.submission.projectTitle}`
          : `Cleared award for ${data.submission.projectTitle}`
      );
    }
  }

  async function handleRotateJudgeCode() {
    if (!config) return;
    if (config.judgeCode && !window.confirm("Generate a new judge code? Judges using the current code will be signed out.")) return;
    setError(null);
    setMessage(null);
    const res = await fetch(`/api/hackathon/judge-code?event=${encodeURIComponent(config.id)}`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || "Could not create a judge code");
      return;
    }
    setConfig({ ...config, judgeCode: data.judgeCode });
    setMessage("New judge access code created");
  }

  async function handleInviteOrganizer(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    if (!config) return;
    const res = await fetch(`/api/hackathon/invite?event=${encodeURIComponent(config.id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: inviteEmail }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to create invite");
      return;
    }
    setConfig(data.hackathon);
    setInviteEmail("");
    const link = `${window.location.origin}/login?invite=${data.invite.code}`;
    setLastInviteLink(link);
    setMessage(`Invite created for ${data.invite.email}`);
  }

  async function handleGenerateAutoSetup() {
    setError(null);
    setMessage(null);
    setAutoLoading(true);
    try {
      const res = await fetch("/api/hackathon/auto-setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ promptText: autoPrompt }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Auto-setup failed");
        return;
      }
      setAutoDraft(data.draft);
      setAutoProvider(data.provider);
    } finally {
      setAutoLoading(false);
    }
  }

  async function handleApproveAutoSetup(createNew: boolean) {
    if (!autoDraft) return;
    let target = createNew ? null : config;
    if (!target) {
      const createRes = await fetch("/api/hackathon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: autoDraft.title,
          tagline: autoDraft.tagline,
          description: autoDraft.description,
          prizesSummary: autoDraft.prizesSummary,
          rulesSummary: autoDraft.rulesSummary,
          endsAt: newEndsAt ? `${newEndsAt}:00.000Z` : null,
        }),
      });
      const created = await createRes.json();
      if (!createRes.ok || !created.hackathon) {
        setError(created.error || "Failed to create hackathon");
        return;
      }
      // A new event takes the whole draft, not the template's placeholders.
      target = {
        ...(created.hackathon as HackathonConfig),
        criteria: [],
        challenges: [],
        customFields: [],
      };
    }
    const next = applyDraft(target, autoDraft);
    // Options are edited as comma-separated text, so a comma would split one.
    const optionsInput = next.platformConfig.options
      .map((o) => o.replace(/,/g, " /"))
      .join(", ");
    const saved = await saveConfig(next, optionsInput);
    if (createNew) {
      await loadData();
    }
    if (!saved) return;
    setOptionsText(optionsInput);
    setAutoDraft(null);
    setAutoPrompt("");
    if (createNew) {
      setTab("setup");
      setView("edit");
      setMessage(
        "Hackathon created with AI Auto-Setup! Review rubric weights, submission requirements, custom questions, and challenges below."
      );
      setTimeout(() => {
        document
          .getElementById("rubric-and-requirements")
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 100);
    } else {
      setMessage("AI Auto-Setup approved and applied!");
    }
  }

  async function handleImportDevpostCsvFile(file: File) {
    setError(null);
    setMessage(null);
    setImportingDevpost(true);
    try {
      const csvText = await file.text();
      const res = await fetch("/api/submissions/import-devpost", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "csv",
          csvText,
          hackathonId: config?.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Devpost CSV import failed");
        return;
      }
      await loadData();
      setShowDevpostImport(false);
      setMessage(
        `Imported ${data.importedCount} project(s) from ${file.name}${
          data.skippedCount > 0 ? ` (${data.skippedCount} duplicate skipped)` : ""
        }.`
      );
    } catch {
      setError("Network error importing CSV");
    } finally {
      setImportingDevpost(false);
    }
  }

  if (loadError) {
    return (
      <div className="space-y-3 rounded-md border border-[#e5e5e5] p-6">
        <p role="alert" className="text-sm">Could not load the organizer dashboard.</p>
        <button type="button" onClick={() => void loadData()} className="text-sm font-semibold underline">Try again</button>
      </div>
    );
  }
  if (role === "loading") return <div className="h-64 animate-pulse bg-[#fafafa]" />;
  if (role !== "organizer") {
    return (
      <div className="mx-auto max-w-md space-y-4 rounded-md border border-[#e5e5e5] bg-white p-8 text-center">
        <h1 className="text-xl font-extrabold tracking-[-0.03em] text-[#0a0a0a]">
          Organizer Dashboard
        </h1>
        <p className="text-sm text-[#525252]">
          Sign in with an organizer account to create hackathons, edit settings,
          and share submission links.
        </p>
        <Link
          href="/login?organizer=1&next=/organizer"
          className="inline-block rounded-md bg-[#ff5400] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#ff4800]"
        >
          Sign in or Create Organizer Account
        </Link>
      </div>
    );
  }

  const inputCls =
    "w-full rounded-md border border-[#e5e5e5] bg-white px-3 py-2 text-sm text-[#0a0a0a] focus:border-[#ff5400] focus:outline-none";

  // ─────────────────────────────────────────────────────────────
  // VIEW 1: CREATE NEW HACKATHON
  // ─────────────────────────────────────────────────────────────
  if (view === "create") {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 border-b border-[#e5e5e5] pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <button
              type="button"
              onClick={() => {
                setView("dashboard");
                setError(null);
                setMessage(null);
              }}
              className="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[#525252] hover:text-[#0a0a0a]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Dashboard
            </button>
            <h1 className="text-2xl font-extrabold tracking-[-0.03em] text-[#0a0a0a]">
              Create New Hackathon
            </h1>
            <p className="mt-1 text-sm text-[#525252]">
              Set up the basics manually or generate the full rubric and
              challenges from a brief.
            </p>
          </div>
        </div>

        {error && (
          <div className="rounded-md border border-[#ff4800] bg-[#fff4ed] p-3 text-xs text-[#ff4800]">
            {error}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Manual Create */}
          <form
            onSubmit={handleCreateHackathon}
            className="space-y-4 rounded-md border border-[#e5e5e5] bg-white p-6 lg:col-span-7"
          >
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#0a0a0a]">
                Quick Setup
              </h2>
              <p className="mt-1 text-xs text-[#525252]">
                You can edit rubric weights, submission requirements, custom
                questions, and challenges right after creating.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#0a0a0a]">
                Hackathon Name <span className="text-[#ff4800]">*</span>
              </label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Durham Build Day 2026"
                className={inputCls}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#0a0a0a]">
                Tagline <span className="text-[#ff4800]">*</span>
              </label>
              <input
                type="text"
                required
                value={newTagline}
                onChange={(e) => setNewTagline(e.target.value)}
                placeholder="e.g. 48 hours to build and submit"
                className={inputCls}
              />
            </div>

            <div>
              <label
                htmlFor="new-ends-at"
                className="mb-1 block text-xs font-medium text-[#0a0a0a]"
              >
                Submission Deadline / End Time (UTC)
              </label>
              <input
                id="new-ends-at"
                type="datetime-local"
                value={newEndsAt}
                onChange={(e) => setNewEndsAt(e.target.value)}
                className={inputCls}
              />
              <p className="mt-1 text-xs text-[#525252]">
                Setting an end time now opens your submission link immediately.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#0a0a0a]">
                  Prizes (optional)
                </label>
                <textarea
                  rows={2}
                  value={newPrizes}
                  onChange={(e) => setNewPrizes(e.target.value)}
                  placeholder="e.g. $5,000 Grand Prize + Sponsor Tracks"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#0a0a0a]">
                  Rules (optional)
                </label>
                <textarea
                  rows={2}
                  value={newRules}
                  onChange={(e) => setNewRules(e.target.value)}
                  placeholder="e.g. Teams up to 4, all code written during event"
                  className={inputCls}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#0a0a0a]">
                Description (optional)
              </label>
              <textarea
                rows={2}
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="Brief overview shown on the hackathon hub..."
                className={inputCls}
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-[#e5e5e5] bg-[#fafafa] px-3.5 py-2.5 text-xs font-semibold text-[#0a0a0a]">
              <input
                type="checkbox"
                checked={newPromoted}
                onChange={(e) => setNewPromoted(e.target.checked)}
                className="h-4 w-4 accent-[#ff5400]"
              />
              <span>
                Feature / Promote at the top of the Hackathon Hub
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="submit"
                disabled={creating}
                className="rounded-md bg-[#ff5400] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#ff4800] disabled:opacity-50"
              >
                {creating ? "Creating..." : "Create Hackathon & Get Link"}
              </button>
              <button
                type="button"
                onClick={() => setView("dashboard")}
                className="rounded-md border border-[#e5e5e5] bg-white px-4 py-2.5 text-xs font-semibold text-[#525252] hover:border-[#0a0a0a] hover:text-[#0a0a0a]"
              >
                Cancel
              </button>
            </div>
          </form>

          {/* AI Auto-Setup Create */}
          <div className="space-y-4 rounded-md border border-[#e5e5e5] bg-[#fafafa] p-6 lg:col-span-5">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#ff5400]">
              <Sparkles className="h-3.5 w-3.5" />
              Or Generate with AI Auto-Setup
            </div>
            <p className="text-xs text-[#525252]">
              Paste your event brief, sponsor challenges, prizes, and judging
              criteria. Judgr will configure the entire hackathon for you.
            </p>
            <textarea
              rows={6}
              value={autoPrompt}
              onChange={(e) => setAutoPrompt(e.target.value)}
              placeholder="Paste a paragraph describing your hackathon, prizes, rules, judging criteria, challenges, and any custom questions..."
              className={inputCls}
            />
            <button
              type="button"
              disabled={autoLoading || autoPrompt.trim().length < 10}
              onClick={handleGenerateAutoSetup}
              className="w-full rounded-md bg-[#0a0a0a] py-2.5 text-xs font-semibold text-white transition hover:bg-[#ff5400] disabled:opacity-40"
            >
              {autoLoading ? "Generating Setup..." : "Generate Setup with AI"}
            </button>

            {autoDraft && (
              <div className="space-y-3 rounded-md border border-[#ff5400] bg-white p-4 text-xs">
                <div className="font-bold text-[#0a0a0a]">
                  Draft: {autoDraft.title}
                </div>
                <AutoSetupPreview draft={autoDraft} provider={autoProvider} />
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleApproveAutoSetup(true)}
                    className="rounded-md bg-[#ff5400] px-4 py-2 text-xs font-semibold text-white hover:bg-[#ff4800] disabled:opacity-50"
                  >
                    {saving ? "Creating..." : "Approve & Create"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAutoDraft(null)}
                    className="rounded-md border border-[#e5e5e5] bg-white px-3 py-2 text-xs text-[#525252]"
                  >
                    Discard
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────
  // VIEW 2: ORGANIZER DASHBOARD (DEFAULT)
  // ─────────────────────────────────────────────────────────────
  if (view === "dashboard" || !config) {
    return (
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-2xl font-extrabold tracking-tight">Organizer Dashboard</h1>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setMessage(null);
              setAutoDraft(null);
              setNewEndsAt(defaultEndDateTimeUtc());
              setView("create");
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#ff5400] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#ff4800]"
          >
            <Plus className="h-4 w-4" />
            Create New Hackathon
          </button>
        </div>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {hackathons.length ? (
          <HackathonCardGrid>
            {hackathons.map((event) => (
              <HackathonCard key={event.id} event={event} disabled={!!switchingId}
                onOpen={() => void handleSelectHackathon(event.id)} />
            ))}
          </HackathonCardGrid>
        ) : <p className="text-sm text-neutral-600">You haven?t created any hackathons yet.</p>}
      </section>
    );
  }

  // ─────────────────────────────────────────────────────────────
  // VIEW 3: EDIT HACKATHON & SUBMISSIONS QUEUE
  // ─────────────────────────────────────────────────────────────
  const totalWeight = config.criteria.reduce(
    (sum, c) => sum + Number(c.weight || 0),
    0
  );
  const challengesValid = (config.challenges ?? []).every(isChallengeValid);
  const prefilter = getPrefilterCut(submissions, config);
  const overallWinnerIds = new Set(getOverallWinners(submissions, config).map((submission) => submission.id));
  const judgedCount = submissions.filter(
    (s) => prefilter.filteredOutIds.has(s.id) || isSubmissionJudged(s, config)
  ).length;
  const needsJudgingCount = submissions.length - judgedCount;

  const filteredSubs = submissions.filter((s) => {
    const isFilteredOut = prefilter.filteredOutIds.has(s.id);
    if (queueFilter === "filtered_out") return isFilteredOut;
    if (queueFilter === "needs_judging")
      return !isFilteredOut && !isSubmissionJudged(s, config);
    if (queueFilter === "judged")
      return isFilteredOut || isSubmissionJudged(s, config);
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col gap-4 border-b border-[#e5e5e5] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <button
            type="button"
            onClick={() => {
              setView("dashboard");
              setError(null);
              setMessage(null);
              void loadData(undefined, undefined, false);
            }}
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[#525252] hover:text-[#0a0a0a]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Hackathons
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-[-0.03em] text-[#0a0a0a]">
              {config.title}
            </h1>
            <span className="rounded bg-[#fafafa] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#525252]">
              {STAGE_LABELS[config.stage]}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {hackathons.length > 1 && (
              <select
                aria-label="Switch hackathon"
                value={config.id}
                onChange={(e) => handleSelectHackathon(e.target.value, tab)}
                className="rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2.5 py-1 text-xs font-medium text-[#0a0a0a]"
              >
                {hackathons.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.title}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => {
                setError(null);
                setMessage(null);
                setAutoDraft(null);
                setNewEndsAt(defaultEndDateTimeUtc());
                setView("create");
              }}
              className="inline-flex items-center gap-1 rounded-md border border-[#e5e5e5] px-2.5 py-1 text-xs font-semibold text-[#ff5400] hover:border-[#ff5400]"
            >
              <Plus className="h-3.5 w-3.5" />
              New Hackathon
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              const res = await fetch(`/api/submissions/export?event=${encodeURIComponent(config.id)}`);
              if (!res.ok) return;
              const blob = await res.blob();
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `${config.id}-submissions.csv`;
              a.click();
              URL.revokeObjectURL(url);
            }}
            className="rounded-md border border-[#e5e5e5] bg-white px-3 py-1.5 text-xs font-semibold text-[#0a0a0a] hover:border-[#ff5400]"
          >
            Export Excel (.CSV)
          </button>
          <button
            type="button"
            onClick={() => setTab("setup")}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold ${
              tab === "setup"
                ? "bg-[#ff5400] text-white"
                : "border border-[#e5e5e5] text-[#525252]"
            }`}
          >
            Edit Settings & Rubric
          </button>
          <button
            type="button"
            onClick={() => setTab("queue")}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold ${
              tab === "queue"
                ? "bg-[#ff5400] text-white"
                : "border border-[#e5e5e5] text-[#525252]"
            }`}
          >
            Submissions ({needsJudgingCount} pending)
          </button>
        </div>
      </div>

      {/* Always-visible Direct Submission Link Banner */}
      <SubmissionLinkBox
        hackathonId={config.id}
        stage={config.stage}
        endsAt={config.endsAt}
      />

      {error && (
        <div className="rounded-md border border-[#ff4800] bg-[#fff4ed] p-3 text-xs text-[#ff4800]">
          {error}
        </div>
      )}
      {message && (
        <div className="rounded-md border border-[#e5e5e5] bg-[#fff4ed] p-3 text-xs font-medium text-[#0a0a0a]">
          {message}
        </div>
      )}

      {/* SPLIT-PANE SETUP & RUBRIC (65% / 35%) */}
      {tab === "setup" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveConfig(config);
          }}
          className="grid gap-8 lg:grid-cols-12"
        >
          {/* Left 65% (8 cols) */}
          <div className="space-y-6 lg:col-span-8">
            <section className="space-y-3 rounded-md border border-[#e5e5e5] bg-[#fafafa] p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#ff5400]">
                  AI Auto-Setup from Prompt / Brief
                </h2>
              </div>
              <textarea
                rows={3}
                value={autoPrompt}
                onChange={(e) => setAutoPrompt(e.target.value)}
                placeholder="Describe your hackathon, judging style, required artifacts, and custom questions to auto-configure everything..."
                className={inputCls}
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={autoLoading || autoPrompt.trim().length < 10}
                  onClick={handleGenerateAutoSetup}
                  className="rounded-md bg-[#0a0a0a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#ff5400] disabled:opacity-40"
                >
                  {autoLoading ? "Generating..." : "Auto-Setup Everything"}
                </button>
              </div>
              {autoDraft && (
                <div className="space-y-2 rounded-md border border-[#ff5400] bg-white p-4 text-xs">
                  <div className="font-bold text-[#0a0a0a]">
                    Preview: {autoDraft.title}
                  </div>
                  <AutoSetupPreview draft={autoDraft} provider={autoProvider} />
                  <p className="text-[#525252]">
                    Applying replaces the settings above. The current stage and
                    winner announcement stay as they are, as do existing
                    challenges and questions if this draft has none.
                  </p>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleApproveAutoSetup(false)}
                      className="rounded-md bg-[#ff5400] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#ff4800]"
                    >
                      Approve & Apply
                    </button>
                    <button
                      type="button"
                      onClick={() => setAutoDraft(null)}
                      className="rounded-md border border-[#e5e5e5] px-3 py-1.5 text-xs text-[#525252]"
                    >
                      Discard
                    </button>
                  </div>
                </div>
              )}
            </section>

            <section className="space-y-4 rounded-md border border-[#e5e5e5] bg-white p-6">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#525252]">
                Stages & Judging Mode
              </h2>
              <details open={config.demoSessionInstructions ? true : undefined}>
                <summary className="cursor-pointer text-sm font-semibold">Live demo or panel Q&amp;A</summary>
                <label className="mt-3 block text-sm" htmlFor="demo-instructions">Session details for teams and judges</label>
                <textarea id="demo-instructions" className={inputCls} maxLength={2000}
                  placeholder="Include the room or meeting location, time zone, demo length and Q&A format."
                  value={config.demoSessionInstructions ?? ""}
                  onChange={(e) => setConfig({ ...config, demoSessionInstructions: e.target.value })} />
              </details>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#0a0a0a]" htmlFor="ends-at">Hackathon end date and time (UTC)</label>
                  <input id="ends-at" type="datetime-local" value={config.endsAt ? config.endsAt.slice(0, 16) : ""} onChange={(e) => setConfig({ ...config, endsAt: e.target.value ? `${e.target.value}:00.000Z` : null })} className={inputCls} />
                  <p className="mt-1 text-xs text-[#525252]">Enter the event end time in UTC.</p>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#0a0a0a]">
                    Title
                  </label>
                  <input
                    type="text"
                    value={config.title}
                    onChange={(e) =>
                      setConfig({ ...config, title: e.target.value })
                    }
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#0a0a0a]">
                    Active Stage
                  </label>
                  <select
                    value={config.stage}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        stage: e.target.value as HackathonStage,
                      })
                    }
                    className={inputCls}
                  >
                    <option value="submissions">01 Submissions</option>
                    <option value="ai_interview">02 AI Q&A</option>
                    <option value="judging">03 Human Judging</option>
                    <option value="completed">04 Results</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#0a0a0a]">
                    Judging Mode
                  </label>
                  <select
                    value={config.judgingMode}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        judgingMode: e.target.value as JudgingMode,
                      })
                    }
                    className={inputCls}
                  >
                    <option value="ai_summary">AI summaries only (humans score)</option>
                    <option value="ai_only">Fully Automatic (AI Only)</option>
                    <option value="ai_prefilter">
                      AI Pre-Filter (Eliminate bottom X% before human judging)
                    </option>
                    <option value="ai_co_judge">
                      AI + Human Co-Judge (AI drafts → Human approves)
                    </option>
                    <option value="ai_plus_human">
                      Parallel AI + Human (Blended Average)
                    </option>
                    <option value="human_only">Human Only</option>
                  </select>
                </div>
                {config.judgingMode === "ai_prefilter" && (
                  <div className="sm:col-span-2 rounded-md border border-[#ff5400]/30 bg-[#fff4ed] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="ai-filter-percent"
                        className="text-xs font-bold text-[#0a0a0a]"
                      >
                        AI Pre-Filter: Eliminate Bottom{" "}
                        <span className="font-mono text-[#ff5400]">
                          {config.aiFilterBottomPercent ?? 50}%
                        </span>{" "}
                        of Participants
                      </label>
                      <span className="font-mono text-xs tabular-nums text-[#525252]">
                        Top {100 - (config.aiFilterBottomPercent ?? 50)}% advance
                        to human judges
                      </span>
                    </div>
                    <div className="mt-2.5 flex items-center gap-3">
                      <input
                        id="ai-filter-percent"
                        type="range"
                        min={5}
                        max={90}
                        step={5}
                        value={config.aiFilterBottomPercent ?? 50}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            aiFilterBottomPercent: Number(e.target.value),
                          })
                        }
                        className="flex-1 accent-[#ff5400]"
                      />
                      <input
                        type="number"
                        min={0}
                        max={95}
                        value={config.aiFilterBottomPercent ?? 50}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            aiFilterBottomPercent: Math.max(
                              0,
                              Math.min(95, Number(e.target.value))
                            ),
                          })
                        }
                        className="w-20 rounded-md border border-[#e5e5e5] bg-white px-2.5 py-1 text-right font-mono text-xs font-bold tabular-nums text-[#0a0a0a]"
                      />
                    </div>
                    <p className="mt-1.5 text-[11px] text-[#525252]">
                      AI evaluates all submissions first, then filters out the
                      lowest-scoring {config.aiFilterBottomPercent ?? 50}% from
                      the human judging queue.
                    </p>
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#0a0a0a]">
                    Required Judges / Project
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={config.requiredJudgesPerProject}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        requiredJudgesPerProject: Number(e.target.value),
                      })
                    }
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </div>
              </div>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-[#e5e5e5] bg-[#fafafa] px-3.5 py-2.5 text-xs font-semibold text-[#0a0a0a]">
                <input
                  type="checkbox"
                  checked={Boolean(config.promoted)}
                  onChange={(e) =>
                    setConfig({ ...config, promoted: e.target.checked })
                  }
                  className="h-4 w-4 accent-[#ff5400]"
                />
                <span>
                  Featured / Promoted Hackathon (pin front and center at the top
                  of the Hackathon Hub)
                </span>
              </label>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#0a0a0a]">
                  Tagline
                </label>
                <input
                  type="text"
                  value={config.tagline}
                  onChange={(e) =>
                    setConfig({ ...config, tagline: e.target.value })
                  }
                  className={inputCls}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#0a0a0a]">
                    Prizes
                  </label>
                  <textarea
                    rows={2}
                    value={config.prizesSummary}
                    onChange={(e) =>
                      setConfig({ ...config, prizesSummary: e.target.value })
                    }
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#0a0a0a]">
                    Rules
                  </label>
                  <textarea
                    rows={2}
                    value={config.rulesSummary}
                    onChange={(e) =>
                      setConfig({ ...config, rulesSummary: e.target.value })
                    }
                    className={inputCls}
                  />
                </div>
              </div>
            </section>

            {/* Submission Field Toggles */}
            <section
              id="rubric-and-requirements"
              className="space-y-4 rounded-md border border-[#e5e5e5] bg-white p-6"
            >
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#525252]">
                Submission Field Toggles
              </h2>
              <div className="grid gap-4 sm:grid-cols-3">
                {(
                  [
                    ["codeRepo", "Code Repo"],
                    ["demoVideo", "Demo Video"],
                    ["markdownBlurb", "Markdown Blurb"],
                    ["presentation", "Slides"],
                    ["photos", "Photos"],
                    ["standardInfo", "Team Info"],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key}>
                    <label className="mb-1 block text-xs font-medium text-[#0a0a0a]">
                      {label}
                    </label>
                    <select
                      value={config.requirements[key]}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          requirements: {
                            ...config.requirements,
                            [key]: e.target.value as FieldRequirement,
                          },
                        })
                      }
                      className={inputCls}
                    >
                      <option value="required">Required</option>
                      <option value="optional">Optional</option>
                      <option value="disabled">Off</option>
                    </select>
                  </div>
                ))}
              </div>

              <div className="space-y-4 border-t border-[#e5e5e5] pt-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-[#0a0a0a]">
                    <input
                      type="checkbox"
                      checked={config.platformConfig.enabled}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          platformConfig: {
                            ...config.platformConfig,
                            enabled: e.target.checked,
                          },
                        })
                      }
                      className="h-4 w-4 accent-[#ff5400]"
                    />
                    Platform Selector
                  </label>
                  <input
                    type="text"
                    value={optionsText}
                    onChange={(e) => setOptionsText(e.target.value)}
                    placeholder="Platform options (comma-separated)"
                    className={inputCls}
                  />
                </div>

              </div>

              {/* Microsoft Forms-style Custom Submission Fields */}
              <div className="space-y-3 border-t border-[#e5e5e5] pt-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#525252]">
                    Custom Form Fields
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setConfig({
                        ...config,
                        customFields: [
                          ...(config.customFields ?? []),
                          {
                            id: `cf-${Date.now()}`,
                            label: "New Question",
                            type: "short_text",
                            required: false,
                            placeholder: "",
                            options: [],
                          },
                        ],
                      })
                    }
                    className="rounded-md border border-[#e5e5e5] px-2.5 py-1 text-xs font-semibold text-[#ff5400] hover:border-[#ff5400]"
                  >
                    + Add Custom Field
                  </button>
                </div>

                {(config.customFields ?? []).map((cf, idx) => (
                  <div
                    key={cf.id}
                    className="grid gap-2 rounded-md border border-[#e5e5e5] bg-[#fafafa] p-3 sm:grid-cols-12"
                  >
                    <input
                      type="text"
                      value={cf.label}
                      onChange={(e) => {
                        const next = [...(config.customFields ?? [])];
                        next[idx] = { ...cf, label: e.target.value };
                        setConfig({ ...config, customFields: next });
                      }}
                      placeholder="Question / Field label"
                      className={`${inputCls} sm:col-span-5`}
                    />
                    <select
                      value={cf.type}
                      onChange={(e) => {
                        const next = [...(config.customFields ?? [])];
                        next[idx] = {
                          ...cf,
                          type: e.target.value as CustomFieldType,
                        };
                        setConfig({ ...config, customFields: next });
                      }}
                      className={`${inputCls} sm:col-span-4`}
                    >
                      <option value="short_text">Short Text</option>
                      <option value="long_text">Long Text</option>
                      <option value="number">Number</option>
                      <option value="url">URL</option>
                      <option value="select">Dropdown Choice</option>
                      <option value="checkbox">Checkbox</option>
                    </select>
                    <label className="flex items-center justify-center gap-1.5 text-xs font-medium text-[#0a0a0a] sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={cf.required}
                        onChange={(e) => {
                          const next = [...(config.customFields ?? [])];
                          next[idx] = { ...cf, required: e.target.checked };
                          setConfig({ ...config, customFields: next });
                        }}
                        className="h-4 w-4 accent-[#ff5400]"
                      />
                      Req
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setConfig({
                          ...config,
                          customFields: (config.customFields ?? []).filter(
                            (_, i) => i !== idx
                          ),
                        })
                      }
                      className="rounded-md border border-[#e5e5e5] bg-white text-xs text-[#525252] hover:border-[#ff4800] hover:text-[#ff4800] sm:col-span-1"
                    >
                      ×
                    </button>

                    {cf.type === "select" && (
                      <input
                        type="text"
                        value={(cf.options ?? []).join(", ")}
                        onChange={(e) => {
                          const next = [...(config.customFields ?? [])];
                          next[idx] = {
                            ...cf,
                            options: e.target.value
                              .split(",")
                              .map((s) => s.trim()),
                          };
                          setConfig({ ...config, customFields: next });
                        }}
                        placeholder="Dropdown options (comma-separated)"
                        className={`${inputCls} sm:col-span-12`}
                      />
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* AI Scan Switches */}
            <section className="space-y-4 rounded-md border border-[#e5e5e5] bg-white p-6">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#525252]">
                AI Scan Switches & Global Prompt
              </h2>
              <div className="grid gap-2 sm:grid-cols-3">
                {(
                  [
                    ["codeScanning", "Code Repo Scan"],
                    ["markdownScanning", "Markdown Scan"],
                    ["photoAnalysis", "Photo Analysis"],
                    ["videoAnalysis", "Video Analysis"],
                    ["presentationAnalysis", "Slides Analysis"],
                    ["qaInterview", "AI Q&A"],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center gap-2 rounded-md border border-[#e5e5e5] bg-[#fafafa] px-3 py-2 text-xs font-medium text-[#0a0a0a]"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(config.aiCapabilities[key])}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          aiCapabilities: {
                            ...config.aiCapabilities,
                            [key]: e.target.checked,
                          },
                        })
                      }
                      className="h-4 w-4 accent-[#ff5400]"
                    />
                    {label}
                  </label>
                ))}
              </div>
              <textarea
                rows={2}
                value={config.globalAiPrompt}
                onChange={(e) =>
                  setConfig({ ...config, globalAiPrompt: e.target.value })
                }
                placeholder="Global AI prompt..."
                className={inputCls}
              />
            </section>

            {/* Judge access */}
            <section className="space-y-3 rounded-md border border-[#e5e5e5] bg-white p-6">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#525252]">
                Judge Access
              </h2>
              <p className="text-xs text-[#525252]">
                Share this link and code with your judges. The code only opens this hackathon.
              </p>
              {config.judgeCode ? (
                <div className="space-y-2 rounded-md border border-[#e5e5e5] bg-[#fff4ed] p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <code className="truncate font-mono text-[#0a0a0a]">
                      {typeof window !== "undefined" ? window.location.origin : ""}/judge?event={config.id}
                    </code>
                    <button
                      type="button"
                      onClick={() => navigator.clipboard.writeText(`${window.location.origin}/judge?event=${encodeURIComponent(config.id)}`)}
                      className="shrink-0 font-semibold text-[#ff5400] hover:underline"
                    >
                      Copy link
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <code className="font-mono text-sm font-bold tracking-wider text-[#0a0a0a]">{config.judgeCode}</code>
                    <button
                      type="button"
                      onClick={() => navigator.clipboard.writeText(config.judgeCode ?? "")}
                      className="shrink-0 font-semibold text-[#ff5400] hover:underline"
                    >
                      Copy code
                    </button>
                  </div>
                </div>
              ) : null}
              <button
                type="button"
                onClick={handleRotateJudgeCode}
                className="rounded-md border border-[#e5e5e5] px-4 py-2 text-xs font-semibold text-[#0a0a0a] hover:border-[#ff5400]"
              >
                {config.judgeCode ? "Generate new code" : "Create judge code"}
              </button>
            </section>

            {/* Co-Organizers & Invites */}
            <section className="space-y-4 rounded-md border border-[#e5e5e5] bg-white p-6">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#525252]">
                Co-Organizers & Invites
              </h2>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="co-organizer@example.com"
                  className={inputCls}
                />
                <button
                  type="button"
                  onClick={handleInviteOrganizer}
                  disabled={!inviteEmail.trim()}
                  className="shrink-0 rounded-md bg-[#0a0a0a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#ff5400] disabled:opacity-40"
                >
                  Generate Invite Link
                </button>
              </div>
              {lastInviteLink && (
                <div className="flex items-center justify-between gap-2 rounded-md border border-[#e5e5e5] bg-[#fff4ed] p-3 text-xs">
                  <code className="truncate font-mono text-[#0a0a0a]">
                    {lastInviteLink}
                  </code>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard.writeText(lastInviteLink)}
                    className="shrink-0 font-semibold text-[#ff5400] hover:underline"
                  >
                    Copy
                  </button>
                </div>
              )}
              {(config.invites ?? []).length > 0 && (
                <div className="divide-y divide-[#e5e5e5] border-t border-[#e5e5e5] pt-2 text-xs">
                  {(config.invites ?? []).map((inv) => (
                    <div
                      key={inv.code}
                      className="flex items-center justify-between py-2"
                    >
                      <span className="text-[#0a0a0a]">{inv.email}</span>
                      <span
                        className={`font-mono text-[11px] font-semibold uppercase ${
                          inv.status === "accepted"
                            ? "text-[#ff5400]"
                            : "text-[#525252]"
                        }`}
                      >
                        {inv.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <BriefUpload eventId={config.id} value={config.briefUrl} onChange={(briefUrl) => setConfig({ ...config, briefUrl })} />
            <ChallengeEditor
              eventId={config.id}
              challenges={config.challenges ?? []}
              onChange={(challenges) => setConfig({ ...config, challenges })}
              inputCls={inputCls}
            />
          </div>

          {/* Right 35% (4 cols) Sticky Rubric Weight Calculator */}
          <div className="lg:col-span-4">
            <div className="sticky top-20 space-y-4 rounded-md border border-[#e5e5e5] bg-[#fafafa] p-6">
              <div className="flex items-center justify-between border-b border-[#e5e5e5] pb-3">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#0a0a0a]">
                  Rubric Weights
                </h2>
                <span
                  className={`font-mono text-base font-bold tabular-nums ${
                    totalWeight === 100 ? "text-[#ff5400]" : "text-[#ff4800]"
                  }`}
                >
                  {totalWeight}%
                </span>
              </div>

              <div className="space-y-3">
                {config.criteria.map((c, idx) => (
                  <div
                    key={c.id}
                    className="space-y-2 rounded-md border border-[#e5e5e5] bg-white p-3"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={c.name}
                        onChange={(e) => {
                          const next = [...config.criteria];
                          next[idx] = { ...c, name: e.target.value };
                          setConfig({ ...config, criteria: next });
                        }}
                        className="flex-1 border-b border-[#e5e5e5] pb-1 text-xs font-semibold text-[#0a0a0a] focus:border-[#ff5400] focus:outline-none"
                      />
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={c.weight}
                        onChange={(e) => {
                          const next = [...config.criteria];
                          next[idx] = { ...c, weight: Number(e.target.value) };
                          setConfig({ ...config, criteria: next });
                        }}
                        className="w-14 rounded-md border border-[#e5e5e5] px-2 py-1 text-right font-mono text-xs font-bold tabular-nums text-[#ff5400]"
                      />
                      <button
                        type="button"
                        disabled={config.criteria.length <= 1}
                        onClick={() =>
                          setConfig({
                            ...config,
                            criteria: config.criteria.filter((_, i) => i !== idx),
                          })
                        }
                        className="text-xs text-[#525252] hover:text-[#ff4800] disabled:opacity-30"
                      >
                        ×
                      </button>
                    </div>
                    <input
                      type="text"
                      value={c.aiPromptGuidance}
                      onChange={(e) => {
                        const next = [...config.criteria];
                        next[idx] = { ...c, aiPromptGuidance: e.target.value };
                        setConfig({ ...config, criteria: next });
                      }}
                      placeholder="AI prompt guidance..."
                      className="w-full text-[11px] text-[#525252] focus:outline-none"
                    />
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  setConfig({
                    ...config,
                    criteria: [
                      ...config.criteria,
                      {
                        id: `crit-${Date.now()}`,
                        name: "New Criterion",
                        description: "Criterion description",
                        weight: 0,
                        aiPromptGuidance: "",
                      },
                    ],
                  })
                }
                className="w-full rounded-md border border-[#e5e5e5] bg-white py-2 text-xs font-medium text-[#0a0a0a] hover:border-[#ff5400]"
              >
                + Add Criterion
              </button>

              {config.judgingMode === "ai_plus_human" && (
                <div className="border-t border-[#e5e5e5] pt-3">
                  <label className="mb-1 flex justify-between text-xs text-[#525252]">
                    <span>AI Blend</span>
                    <span className="font-mono font-semibold tabular-nums text-[#0a0a0a]">
                      {config.aiWeightPercent}% / {100 - config.aiWeightPercent}%
                    </span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={config.aiWeightPercent}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        aiWeightPercent: Number(e.target.value),
                      })
                    }
                    className="w-full accent-[#ff5400]"
                  />
                </div>
              )}

              {!challengesValid && (
                <p className="text-xs text-[#ff4800]">
                  Each challenge needs a name, and any challenge rubric must
                  total 100%.
                </p>
              )}

              <button
                type="submit"
                disabled={saving || totalWeight !== 100 || !challengesValid}
                className="w-full rounded-md bg-[#ff5400] py-2.5 text-xs font-semibold text-white transition hover:bg-[#ff4800] disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save Configuration"}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* QUEUE & WINNERS TAB */}
      {tab === "queue" && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["all", `All (${submissions.length})`],
                  ["needs_judging", `Needs Judging (${needsJudgingCount})`],
                  ["judged", `Judged (${judgedCount})`],
                  ...(prefilter.active
                    ? ([["filtered_out", `AI Filtered Out (${prefilter.cutCount})`]] as const)
                    : []),
                ] as const
              ).map(([f, label]) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setQueueFilter(f)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                    queueFilter === f
                      ? "bg-[#0a0a0a] text-white"
                      : "border border-[#e5e5e5] bg-white text-[#525252]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowDevpostImport((v) => !v)}
                className="rounded-md border border-[#e5e5e5] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0a0a0a] hover:border-[#ff5400]"
              >
                {showDevpostImport ? "Close Import" : "Import from Devpost"}
              </button>
              <button
                type="button"
                onClick={() =>
                  saveConfig({
                    ...config,
                    winnersAnnounced: !config.winnersAnnounced,
                  })
                }
                className={`rounded-md px-3.5 py-1.5 text-xs font-semibold ${
                  config.winnersAnnounced
                    ? "bg-[#ffaa00] text-[#0a0a0a]"
                    : "border border-[#e5e5e5] bg-white text-[#0a0a0a]"
                }`}
              >
                {config.winnersAnnounced
                  ? "Winners Announced"
                  : "Announce Winners"}
              </button>
              {config.judgingMode !== "human_only" && config.stage !== "completed" &&
                submissions.some((sub) => !sub.interview.aiEvaluation) && (
                <button
                  type="button"
                  onClick={handleAutoJudgeAllPending}
                  disabled={autoJudgingId !== null}
                  className="rounded-md bg-[#ff5400] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#ff4800] disabled:opacity-50"
                >
                  Review Pending with AI
                </button>
              )}
            </div>
          </div>

          {showDevpostImport && (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-[#e5e5e5] bg-[#fafafa] p-5">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#0a0a0a]">
                  Import Devpost CSV
                </h3>
                <p className="mt-1 text-xs text-[#525252]">
                  Upload your Devpost projects export (.csv) to import all
                  submissions into this hackathon.
                </p>
              </div>

              <label className="cursor-pointer rounded-md bg-[#ff5400] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#ff4800]">
                {importingDevpost ? "Importing..." : "Choose .CSV File"}
                <input
                  type="file"
                  accept=".csv,text/csv"
                  disabled={importingDevpost}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      await handleImportDevpostCsvFile(file);
                      e.target.value = "";
                    }
                  }}
                  className="hidden"
                />
              </label>
            </div>
          )}

          {filteredSubs.length === 0 ? (
            <div className="rounded-md border border-dashed border-[#e5e5e5] bg-[#fafafa] p-12 text-center text-sm text-[#525252]">
              No submissions in this queue.
            </div>
          ) : (
            <div className="divide-y divide-[#e5e5e5] rounded-md border border-[#e5e5e5] bg-white">
              {filteredSubs.map((s) => {
                const judged = isSubmissionJudged(s, config);
                const isFilteredOut = prefilter.filteredOutIds.has(s.id);
                return (
                  <div
                    key={s.id}
                    className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/judge?${new URLSearchParams({ event: s.hackathonId, project: s.id })}`}
                          className="font-semibold text-[#0a0a0a] hover:text-[#ff5400]"
                        >
                          {s.projectTitle}
                        </Link>
                        {overallWinnerIds.has(s.id) && (
                          <span className="rounded-md bg-[#ffaa00] px-2 py-0.5 text-xs font-semibold text-[#0a0a0a]">
                            {config.winnersAnnounced ? "Overall Winner" : "Top Score"}
                          </span>
                        )}
                        {isFilteredOut ? (
                          <span className="rounded-md bg-[#0a0a0a] px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
                            Filtered Out (Bottom {prefilter.percent}%)
                          </span>
                        ) : (
                          <span
                            className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ${
                              judged
                                ? "bg-[#fff4ed] text-[#ff5400]"
                                : "bg-[#fafafa] text-[#525252]"
                            }`}
                          >
                            {judged ? "Judged" : "Needs Judging"}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 font-mono text-xs tabular-nums text-[#525252]">
                        {s.teamName} • AI:{" "}
                        {s.interview.aiEvaluation?.overallScore ?? "—"} • Judges:{" "}
                        {s.humanScores.length}/{config.requiredJudgesPerProject} •
                        {judged ? "Final" : "Provisional"}: {s.finalBlendedScore ?? "—"}
                      </p>
                      {!s.interview.aiEvaluation && s.interview.reviewFailedAt && config.judgingMode !== "human_only" && <p role="status" className="text-sm text-red-700">AI review failed. Retry using Run AI Review.</p>}
                      {getEnteredChallenges(s, config).map((challenge) => {
                        const key = `${s.id}:${challenge.id}`;
                        return (
                          <div
                            key={challenge.id}
                            className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[#525252]"
                          >
                            <span className="font-semibold text-[#0a0a0a]">
                              {challenge.name}
                            </span>
                            <span className="font-mono tabular-nums">
                              Score: {challengeScore(s, challenge, config) ?? "—"}
                            </span>
                            {s.challengeAwards?.[challenge.id] && (
                              <span className="rounded-md bg-[#ffaa00] px-2 py-0.5 text-[11px] font-bold text-[#0a0a0a]">
                                {s.challengeAwards[challenge.id]}
                              </span>
                            )}
                            <input
                              type="text"
                              maxLength={80}
                              value={winnerDrafts[key] ?? ""}
                              onChange={(e) =>
                                setWinnerDrafts((prev) => ({
                                  ...prev,
                                  [key]: e.target.value,
                                }))
                              }
                              placeholder="Challenge award..."
                              aria-label={`${challenge.name} award for ${s.projectTitle}`}
                              className="w-36 rounded-md border border-[#e5e5e5] px-2.5 py-1 text-xs text-[#0a0a0a]"
                            />
                            <button
                              type="button"
                              onClick={() => handleAssignWinner(s.id, challenge.id)}
                              className="rounded-md bg-[#0a0a0a] px-2.5 py-1 text-xs font-semibold text-white"
                            >
                              Set
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {s.recusedIds?.length ? <span className="text-xs">{s.recusedIds.length} recused</span> : null}
                      {needsPanelDecision(s) ? <form className="w-full space-y-2 rounded border p-3" onSubmit={async (e) => {
                        e.preventDefault();
                        const note = new FormData(e.currentTarget).get("note");
                        try {
                          const response = await fetch(`/api/submissions/${s.id}/judge`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "resolve", note }) });
                          const data = await response.json();
                          if (!response.ok) throw new Error(data.error);
                          setSubmissions((prev) => prev.map((entry) => entry.id === s.id ? data.submission : entry));
                        } catch (err) { setError(err instanceof Error ? err.message : "Could not record panel decision."); }
                      }}>
                        <strong>Panel discussion required</strong>
                        {disputedCriteria(s).map((id) => <p key={id} className="text-sm">{allCriteriaFor(s, config).find((c) => c.id === id)?.name ?? id} &mdash; {s.humanScores.flatMap((b) => b.criterionScores.filter((c) => c.criterionId === id).map((c) => `${b.judgeName}: ${c.score}/10`)).join(", ")}</p>)}
                        <textarea name="note" required maxLength={1000} aria-label="Panel decision" placeholder="After discussion, why does the panel accept the combined score?" className="block w-full rounded border p-2" />
                        <button className="text-sm underline">Record decision and keep ballots</button>
                      </form> : s.panelDecision && <p className="text-sm">Panel decision: {s.panelDecision.note}</p>}
                      <Link className="text-xs font-semibold underline" href={`/submissions/${s.id}?view=manage`}>Manage project</Link>
                      {config.judgingMode !== "human_only" && config.stage !== "completed" && (
                      <button
                        type="button"
                        disabled={autoJudgingId !== null}
                        onClick={() => handleAutoJudge(s.id)}
                        className="rounded-md border border-[#e5e5e5] px-3 py-1.5 text-xs font-semibold text-[#0a0a0a] hover:border-[#ff5400]"
                      >
                        {autoJudgingId === s.id ? "Reviewing?" : s.interview.aiEvaluation ? "Refresh AI Review" : "Run AI Review"}
                      </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
