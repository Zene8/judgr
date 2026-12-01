"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { HackathonCard, HackathonCardGrid, type HackathonSummary } from "@/components/HackathonCards";
import { fetchJson } from "@/lib/fetch-json";
import { DemoRecorder } from "@/components/DemoRecorder";
import { PresentationTools } from "@/components/PresentationTools";
import { MarkdownView } from "@/components/MarkdownView";
import { RoleGate } from "@/components/RoleGate";
import {
  humanCriteriaFor,
  needsHumanPanel,
  getEnteredChallenges,
  getPrefilterCut,
} from "@/lib/challenges";
import { uploadIdFromRef } from "@/lib/upload-rules";
import type { HackathonConfig, PublicSubmission } from "@/lib/types";

type ArtifactTab = "blurb" | "links" | "slides" | "interview";

export default function JudgePage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse bg-[#fafafa]" />}>
      <JudgeContent />
    </Suspense>
  );
}

function JudgeContent() {
  const params = useSearchParams();
  const projectId = params.get("project") ?? "";
  const eventId = params.get("event");
  const eventQuery = eventId ? `?event=${encodeURIComponent(eventId)}` : "";
  return <JudgingCockpit key={`${eventId}:${projectId}`} projectId={projectId} eventQuery={eventQuery} />;
}

function JudgingCockpit({ projectId, eventQuery }: { projectId: string; eventQuery: string }) {
  const [role, setRole] = useState<string>("loading");
  const [loadError, setLoadError] = useState(false);
  const [viewerId, setViewerId] = useState<string>();
  const [events, setEvents] = useState<HackathonSummary[]>([]);
  const [config, setConfig] = useState<HackathonConfig | null>(null);
  const [submissions, setSubmissions] = useState<PublicSubmission[]>([]);
  const [selectedId, setSelectedId] = useState(projectId);
  const [artifactTab, setArtifactTab] = useState<ArtifactTab>("blurb");
  const [onlyNeedsJudging, setOnlyNeedsJudging] = useState(true);
  const [judgeName, setJudgeName] = useState("");
  const [comments, setComments] = useState("");
  const [scores, setScores] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [loadedDraft, setLoadedDraft] = useState("");
  const draftKey = viewerId && selectedId ? `judgr-ballot:${viewerId}:${eventQuery}:${selectedId}` : "";

  function restoreBallot(key: string) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
      setScores(saved?.scores ?? {});
      setComments(saved?.comments ?? "");
    } catch {
      setScores({});
      setComments("");
    }
    setLoadedDraft(key);
  }

  useEffect(() => {
    if (!draftKey || loadedDraft !== draftKey) return;
    try {
      if (Object.keys(scores).length || comments) sessionStorage.setItem(draftKey, JSON.stringify({ scores, comments }));
      else sessionStorage.removeItem(draftKey);
    } catch {
      // Storage may be unavailable in a private browser session.
    }
  }, [comments, draftKey, loadedDraft, scores]);

  const loadData = useCallback(async (authRes: { role?: string; user?: { id: string; name: string } }, signal?: AbortSignal) => {
    if (authRes.role === "judge" || authRes.role === "organizer") {
      const hRes = await fetchJson(`/api/hackathon${eventQuery}`, signal);
      if (signal?.aborted) return;
      const available: HackathonSummary[] = hRes.hackathons ?? [];
      setEvents(available);
      const event = hRes.hackathon;
      if (eventQuery && event && available.some((choice) => choice.id === event.id)) {
        const sRes = await fetchJson(`/api/submissions${eventQuery}`, signal);
        if (signal?.aborted) return;
        setConfig(event);
        setSubmissions(sRes.submissions ?? []);
        setViewerId(authRes.user?.id);
        if (authRes.user?.id && projectId) restoreBallot(`judgr-ballot:${authRes.user.id}:${eventQuery}:${projectId}`);
        setJudgeName(authRes.user?.name ?? "");
      }
    }
    if (!signal?.aborted) setRole(authRes.role ?? "public");
  }, [eventQuery, projectId]);

  useEffect(() => {
    const controller = new AbortController();
    fetchJson("/api/auth", controller.signal)
      .then((auth) => loadData(auth, controller.signal))
      .catch(() => {
        if (!controller.signal.aborted) setLoadError(true);
      });
    return () => controller.abort();
  }, [loadData]);

  const hasPendingReviews = config?.judgingMode !== "human_only" &&
    config?.stage !== "completed" &&
    submissions.some((submission) => !submission.interview.aiEvaluation);

  useEffect(() => {
    if (!hasPendingReviews) return;
    const controller = new AbortController();
    const interval = window.setInterval(async () => {
      try {
        const response = await fetch(`/api/submissions${eventQuery}`, { signal: controller.signal });
        if (!response.ok) return;
        const data: { submissions: PublicSubmission[] } = await response.json();
        if (controller.signal.aborted) return;
        const refreshed = new Map(data.submissions.map((submission) => [submission.id, submission]));
        setSubmissions((current) => current.map((submission) => {
          const review = refreshed.get(submission.id)?.interview;
          if (!review?.aiEvaluation || (submission.interview.status === "completed" && review.status !== "completed") || submission.interview.aiEvaluation) {
            return submission;
          }
          return { ...submission, interview: review };
        }));
      } catch {
        // Retry on the next poll.
      }
    }, 5000);
    const timeout = window.setTimeout(() => window.clearInterval(interval), 120_000);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.clearTimeout(timeout);
    };
  }, [eventQuery, hasPendingReviews]);

  async function handleScoreSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!config || !activeSub || !canScoreActiveProject) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      const targetId = activeSub.id;
      const res = await fetch(`/api/submissions/${targetId}/judge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          judgeName,
          comments,
          criterionScores: humanCriteriaFor(activeSub, config).map((c) => ({
            criterionId: c.id,
            score: scores[c.id],
          })),
        }),
      });
      const data = await res.json();
      if (res.ok && data.submission) {
        setSubmissions((prev) =>
          prev.map((s) => (s.id === targetId ? data.submission : s))
        );
        setComments("");
        setScores({});
        setFeedback("Score recorded.");
      } else {
        setFeedback(data.error ?? "Could not submit the scorecard.");
      }
    } catch {
      setFeedback("Could not submit the scorecard.");
    } finally {
      setSubmitting(false);
    }
  }

  async function reallocateProjects(target?: PublicSubmission) {
    if (!config) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/hackathon/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId: config.id, projectId: target?.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      const projects: PublicSubmission[] = data.submissions;
      const changed = projects.some((project) => {
        const previous = submissions.find((submission) => submission.id === project.id)?.organizerJudgeIds ?? [];
        const assigned = project.organizerJudgeIds ?? [];
        return assigned.length !== previous.length || assigned.some((id) => !previous.includes(id));
      });
      setSubmissions(projects);
      setFeedback(changed ? "Organizer assignments updated." : "The same organizers still cover these projects.");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Could not reallocate projects.");
    } finally {
      setSubmitting(false);
    }
  }

  function loadAiDraftIntoScorecard() {
    if (!activeSub?.interview.aiEvaluation) return;
    const next: Record<string, number> = {};
    for (const cs of activeSub.interview.aiEvaluation.criterionScores) {
      next[cs.criterionId] = cs.score;
    }
    setScores(next);
  }

  if (loadError || (eventQuery && !config && (role === "judge" || role === "organizer"))) {
    return (
      <div className="space-y-3">
        <p role="alert">Could not open this judging page.</p>
        <Link href="/judge" className="text-sm underline">All Judging Hackathons</Link>
      </div>
    );
  }
  if (role === "loading") return <div className="h-64 animate-pulse bg-[#fafafa]" />;
  if (role !== "judge" && role !== "organizer") {
    return <RoleGate requiredRole="judge" onAuthenticated={(eventId) => { if (eventId) window.location.href = `/judge?event=${encodeURIComponent(eventId)}`; else window.location.reload(); }} />;
  }

  if (!eventQuery) return (
    <section className="space-y-4">
      <h1 className="text-2xl font-extrabold tracking-tight">Judge</h1>
      {events.length ? (
        <HackathonCardGrid>
          {events.map((event) => <HackathonCard key={event.id} event={event} path="/judge" />)}
        </HackathonCardGrid>
      ) : <p className="text-sm text-neutral-600">No hackathons available to judge.</p>}
    </section>
  );

  const requiredCount = config?.requiredJudgesPerProject ?? 1;
  const prefilter = getPrefilterCut(submissions, config);
  const needsJudging = submissions.filter((submission) => !submission.recusedIds?.includes(viewerId ?? "")).filter((submission) =>
    config && !needsHumanPanel(submission, config)
      ? !submission.interview.aiEvaluation
      : !prefilter.filteredOutIds.has(submission.id) && submission.humanScores.length < requiredCount && (role === "organizer"
          ? !!viewerId && submission.organizerJudgeIds?.includes(viewerId)
          : !prefilter.filteredOutIds.has(submission.id)),
  );
  const visibleSubs = onlyNeedsJudging ? needsJudging : submissions;
  const activeSub = submissions.find((submission) => submission.id === selectedId);
  const activeProjectAssigned = !!viewerId && !!activeSub?.organizerJudgeIds?.includes(viewerId);
  const canScoreActiveProject = !!activeSub && !activeSub.recusedIds?.includes(viewerId ?? "") && !!config && config.stage !== "completed" && !config.winnersAnnounced && needsHumanPanel(activeSub, config) && activeSub.humanScores.length < requiredCount && (!prefilter.active || !!config.shortlist || !prefilter.unscoredCount) && !prefilter.filteredOutIds.has(activeSub.id) && (role !== "organizer" || activeProjectAssigned);
  const canReallocate = role === "organizer" && (config?.organizerIds?.length ?? 0) > 1 &&
    config?.stage !== "completed" && config?.judgingMode !== "ai_only";

  function openProject(id: string) {
    setSelectedId(id);
    setArtifactTab("blurb");
    restoreBallot(id && viewerId ? `judgr-ballot:${viewerId}:${eventQuery}:${id}` : "");
    setFeedback(null);
  }

  const enteredChallenges =
    activeSub && config ? getEnteredChallenges(activeSub, config) : [];
  const scoreGroups = [
    { id: "main", label: "", criteria: config?.judgingMode === "ai_only" && !enteredChallenges.some((track) => track.aiJudgingEnabled === false && !track.criteria.length) ? [] : config?.criteria ?? [] },
    ...enteredChallenges
      .filter((c) => c.criteria.length > 0 && (config?.judgingMode !== "ai_only" || c.aiJudgingEnabled === false))
      .map((c) => ({ id: c.id, label: c.name, criteria: c.criteria })),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[#e5e5e5] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-[-0.03em] text-[#0a0a0a]">
            Judging Cockpit
          </h1>
          {config && <p className="mb-1 text-sm font-medium text-[#525252]">{config.title}</p>}
          <p className="text-xs text-[#525252]">
            {requiredCount} judge(s) required per project • PII masked
          </p>
        </div>

        <Link href="/judge" className="text-sm font-semibold underline">All Judging Hackathons</Link>
        {canReallocate && !activeSub && submissions.some((submission) => submission.organizerJudgeIds?.length) && (
          <button type="button" onClick={() => void reallocateProjects()} disabled={submitting}
            className="self-start rounded-md border border-[#e5e5e5] bg-white px-3 py-2 text-xs font-semibold disabled:opacity-50">
            Reallocate Pending Projects
          </button>
        )}
        {activeSub && (
          <button type="button" onClick={() => openProject("")} disabled={submitting}
            className="self-start rounded-md border border-[#e5e5e5] bg-white px-3 py-2 text-xs font-semibold">
            Back to Projects
          </button>
        )}
      </div>

      {config?.demoSessionInstructions && <details className="rounded-md border p-3">
        <summary className="cursor-pointer font-semibold">Live demo and Q&amp;A details</summary>
        <p className="whitespace-pre-wrap text-sm">{config.demoSessionInstructions}</p>
      </details>}
      {prefilter.active && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#ff5400]/30 bg-[#fff4ed] px-4 py-2.5 text-xs text-[#0a0a0a]">
          <span>
            <strong className="text-[#ff5400]">AI Pre-Filter Active:</strong>{" "}
            {config?.shortlist ? "Shortlist locked" : "Shortlist preview; locks with the first human ballot"} ({prefilter.percent}% screening target,
            {prefilter.cutCount} filtered out, {prefilter.advancingCount}{" "}
            advancing
            {prefilter.cutoffScore !== null
              ? `, cutoff ${prefilter.cutoffScore}/100`
              : ""}
            ).
          </span>
          {prefilter.unscoredCount > 0 && (
            <span className="font-mono text-[11px] text-[#525252]">
              {prefilter.unscoredCount} awaiting AI scan
            </span>
          )}
        </div>
      )}

      {!activeSub || !config ? (
        <section className="space-y-4">
          <div className="flex flex-wrap gap-2" aria-label="Project filter">
            {([
              { pending: true, label: role === "organizer" && config?.judgingMode !== "ai_only" ? "My Projects to Judge" : "Needs Judging", count: needsJudging.length },
              { pending: false, label: "All Projects", count: submissions.length },
            ]).map(({ pending, label, count }) => (
              <button key={label} type="button" aria-pressed={onlyNeedsJudging === pending}
                onClick={() => setOnlyNeedsJudging(pending)}
                className={`rounded-md border px-3 py-2 text-xs font-semibold ${
                  onlyNeedsJudging === pending ? "border-[#ff5400] bg-[#ff5400] text-white" : "border-[#e5e5e5] bg-white text-[#525252]"
                }`}>
                {label} ({count})
              </button>
            ))}
          </div>
          {(feedback || selectedId) && (
            <p role="status" className="text-sm text-[#525252]">{feedback ?? "Project is unavailable for judging."}</p>
          )}
          {visibleSubs.length ? (
            <ul className="divide-y divide-[#e5e5e5] rounded-md border border-[#e5e5e5] bg-white">
              {visibleSubs.map((submission) => (
                <li key={submission.id}>
                  <button type="button" onClick={() => openProject(submission.id)}
                    className="flex w-full flex-wrap items-center justify-between gap-2 p-4 text-left hover:bg-[#fafafa]">
                    <span>
                      <span className="block text-sm font-semibold text-[#0a0a0a]">{submission.projectTitle}</span>
                      <span className="block text-xs text-[#525252]">{submission.teamName}</span>
                    </span>
                    <span className="text-xs text-[#525252]">
                      {prefilter.filteredOutIds.has(submission.id) ? "AI pre-filtered" :
                        config?.judgingMode === "ai_only" ? (submission.interview.aiEvaluation ? "AI review complete" : "Awaiting AI review") :
                        `${submission.humanScores.length}/${requiredCount} scores`}
                      {viewerId && submission.organizerJudgeIds?.includes(viewerId) && " ? Assigned to you"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-md border border-dashed border-[#e5e5e5] bg-[#fafafa] p-12 text-center text-sm text-[#525252]">
              {onlyNeedsJudging ? "No projects awaiting judging." : "No projects have been submitted."}
            </p>
          )}
        </section>
      ) : (
        <div className="grid gap-8 lg:grid-cols-12">
          {/* Left: Tabbed Artifact Viewer */}
          <div className="space-y-4 lg:col-span-7">
            <div className="rounded-md border border-[#e5e5e5] bg-white p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-xl font-bold tracking-tight text-[#0a0a0a]">
                  {activeSub.projectTitle}
                </h2>
                <span className="font-mono text-xs tabular-nums text-[#525252]">
                  {activeSub.teamName}
                </span>
              </div>
              <p className="mt-1 text-sm text-[#525252]">{activeSub.tagline}</p>
              {canReallocate && !!activeSub.organizerJudgeIds?.length && (
                <button type="button" onClick={() => void reallocateProjects(activeSub)} disabled={submitting}
                  className="mt-2 mr-4 text-xs font-semibold underline disabled:opacity-50">
                  Reassign Project
                </button>
              )}
              {enteredChallenges.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {enteredChallenges.map((c) => (
                    <span
                      key={c.id}
                      title={c.description}
                      className="rounded-md border border-[#e5e5e5] px-2 py-0.5 text-[11px] text-[#525252]"
                    >
                      {c.name}
                      {c.aiJudgingEnabled === false && " (Human-only)"}
                    </span>
                  ))}
                </div>
              )}

              {/* Artifact Tabs */}
              <div className="mt-5 flex flex-wrap gap-1 border-b border-[#e5e5e5] pb-3">
                {(
                  [
                    ["blurb", "Blurb"],
                    ["links", "Repo & Demo"],
                    ["slides", "Slides & Photos"],
                    ["interview", "AI Q&A"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setArtifactTab(key)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                      artifactTab === key
                        ? "bg-[#ff5400] text-white"
                        : "text-[#525252] hover:bg-[#fafafa]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="pt-5">
                {artifactTab === "blurb" && (
                  <div>
                    {activeSub.markdownBlurb ? (
                      <MarkdownView content={activeSub.markdownBlurb} />
                    ) : (
                      <p className="text-xs text-[#525252]">
                        No markdown blurb provided.
                      </p>
                    )}
                  </div>
                )}

                {artifactTab === "links" && (
                  <div className="space-y-3 text-sm">
                    <div className="flex items-center justify-between border-b border-[#e5e5e5] py-2">
                      <span className="text-[#525252]">Code Repository</span>
                      {activeSub.codeRepoUrl ? (
                        <a
                          href={activeSub.codeRepoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono text-xs text-[#ff5400] underline"
                        >
                          {uploadIdFromRef(activeSub.codeRepoUrl)
                            ? "Download code (.zip)"
                            : activeSub.codeRepoUrl}
                        </a>
                      ) : (
                        <span className="text-xs text-[#525252]">—</span>
                      )}
                    </div>
                    <div className="flex items-center justify-between border-b border-[#e5e5e5] py-2">
                      <span className="text-[#525252]">Demo Video</span>
                      {activeSub.demoVideoUrl ? (
                        <a
                          href={activeSub.demoVideoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono text-xs text-[#ff5400] underline"
                        >
                          {uploadIdFromRef(activeSub.demoVideoUrl)
                            ? "Open video"
                            : activeSub.demoVideoUrl}
                        </a>
                      ) : (
                        <span className="text-xs text-[#525252]">—</span>
                      )}
                    </div>
                    {uploadIdFromRef(activeSub.demoVideoUrl) && (
                      <video
                        key={activeSub.demoVideoUrl}
                        src={activeSub.demoVideoUrl!}
                        controls
                        preload="metadata"
                        className="w-full rounded-md border border-[#e5e5e5] bg-black"
                      />
                    )}
                  </div>
                )}

                {artifactTab === "slides" && (
                  <div className="space-y-4">
                    <div>
                      <span className="text-xs font-semibold text-[#525252]">
                        Presentation Deck:{" "}
                      </span>
                      {activeSub.presentationUrl ? (
                        <a
                          href={activeSub.presentationUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono text-xs text-[#ff5400] underline"
                        >
                          {uploadIdFromRef(activeSub.presentationUrl)
                            ? "Open presentation"
                            : activeSub.presentationUrl}
                        </a>
                      ) : (
                        <span className="text-xs text-[#525252]">None</span>
                      )}
                    </div>
                    {activeSub.photoUrls && activeSub.photoUrls.length > 0 && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        {activeSub.photoUrls.map((url, idx) => (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            key={idx}
                            src={url}
                            alt={`Screenshot ${idx + 1}`}
                            className="h-40 w-full rounded-md border border-[#e5e5e5] object-cover"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {artifactTab === "interview" && (
                  <div className="space-y-4">

                    {activeSub.interview.questions.length > 0 ? (
                      <div className="space-y-3">
                        {activeSub.interview.questions.map((q, i) => (
                          <div
                            key={q.id}
                            className="rounded-md border border-[#e5e5e5] bg-[#fafafa] p-3.5 text-xs"
                          >
                            <p className="font-semibold text-[#0a0a0a]">
                              Q{i + 1}: {q.question}
                            </p>
                            <p className="mt-1.5 text-[#525252]">
                              {q.answer || "Not answered."}
                            </p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-[#525252]">
                        No interview recorded yet.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right: Pinned Weighted Scorecard with Numeric Steppers */}
          <div className="lg:col-span-5">
            <div className="sticky top-20 space-y-5 rounded-md border border-[#e5e5e5] bg-[#fafafa] p-6">
              {activeSub.interview.aiEvaluation && (
                <div className="space-y-3 border-b border-[#e5e5e5] pb-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#0a0a0a]">
                      {config.judgingMode === "ai_co_judge"
                        ? "AI Co-Judge Draft"
                        : "AI Overview"}
                    </h3>
                    <div className="flex items-center gap-1.5">
                      {prefilter.active &&
                        prefilter.filteredOutIds.has(activeSub.id) && (
                          <span className="rounded bg-[#0a0a0a] px-2 py-0.5 font-mono text-[10px] font-semibold text-white">
                            Filtered Out
                          </span>
                        )}
                      <span className="rounded-md bg-[#ffaa00] px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-[#0a0a0a]">
                        {config.judgingMode === "ai_summary" ? "Summary only" : `${activeSub.interview.aiEvaluation.overallScore}/100`}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed text-[#525252]">
                    {activeSub.interview.aiEvaluation.summary}
                  </p>
                  {activeSub.interview.aiEvaluation.codeSummary && (
                    <div className="rounded-md border border-[#e5e5e5] bg-white p-3">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#0a0a0a]">
                        Code & Architecture Summary
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#525252]">
                        {activeSub.interview.aiEvaluation.codeSummary}
                      </p>
                    </div>
                  )}
                  {(activeSub.interview.aiEvaluation.strengths?.length ||
                    activeSub.interview.aiEvaluation.concerns?.length) && (
                    <div className="grid gap-2 text-[11px]">
                      {activeSub.interview.aiEvaluation.strengths &&
                        activeSub.interview.aiEvaluation.strengths.length > 0 && (
                          <div className="rounded-md border border-[#e5e5e5] bg-white p-2.5">
                            <div className="font-bold uppercase tracking-wider text-[#0a0a0a]">
                              Strengths
                            </div>
                            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[#525252]">
                              {activeSub.interview.aiEvaluation.strengths.map(
                                (item, i) => (
                                  <li key={i}>{item}</li>
                                )
                              )}
                            </ul>
                          </div>
                        )}
                      {activeSub.interview.aiEvaluation.concerns &&
                        activeSub.interview.aiEvaluation.concerns.length > 0 && (
                          <div className="rounded-md border border-[#e5e5e5] bg-white p-2.5">
                            <div className="font-bold uppercase tracking-wider text-[#ff5400]">
                              Risks & Things to Verify
                            </div>
                            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[#525252]">
                              {activeSub.interview.aiEvaluation.concerns.map(
                                (item, i) => (
                                  <li key={i}>{item}</li>
                                )
                              )}
                            </ul>
                          </div>
                        )}
                    </div>
                  )}
                  {config.judgingMode !== "ai_summary" && <details className="rounded-md border border-[#e5e5e5] bg-white p-3 text-xs">
                    <summary className="cursor-pointer font-semibold">AI scoring by criterion</summary>
                    <dl className="mt-2 space-y-3">
                      {activeSub.interview.aiEvaluation.criterionScores.map((criterion) => (
                        <div key={criterion.criterionId}>
                          <dt className="font-semibold">{criterion.criterionName} ? {criterion.score}/10</dt>
                          <dd className="mt-1 leading-relaxed text-[#525252]">{criterion.rationale}</dd>
                        </div>
                      ))}
                    </dl>
                  </details>}
                  {config.judgingMode === "ai_co_judge" && (
                    <button
                      type="button"
                      onClick={loadAiDraftIntoScorecard}
                      className="rounded-md border border-[#ff5400] bg-white px-3 py-1.5 text-xs font-semibold text-[#ff5400] hover:bg-[#fff4ed]"
                    >
                      Load AI Scores to Approve / Adjust
                    </button>
                  )}
                </div>
              )}

              <PresentationTools key={activeSub.id} />
              {needsHumanPanel(activeSub, config) && !activeSub.recusedIds?.includes(viewerId ?? "") && <DemoRecorder key={activeSub.id} projectId={activeSub.id} open={config.stage !== "completed" && !config.winnersAnnounced} />}
              {canScoreActiveProject && <button type="button" disabled={submitting} className="text-sm underline"
                onClick={async () => {
                  if (!window.confirm("Recuse yourself from this project? You will no longer be able to score it.")) return;
                  setSubmitting(true);
                  try {
                    const res = await fetch(`/api/submissions/${activeSub.id}/judge`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "recuse" }) });
                    if (!res.ok) throw new Error();
                    const data = await res.json();
                    setSubmissions((prev) => prev.map((sub) => sub.id === activeSub.id ? { ...data.submission, recusedIds: [viewerId] } : sub));
                    openProject("");
                    setFeedback("Recusal recorded.");
                  } catch { setFeedback("Could not record recusal."); }
                  finally { setSubmitting(false); }
                }}>Declare a conflict and recuse</button>}
              {needsHumanPanel(activeSub, config) && <form onSubmit={handleScoreSubmit} className="space-y-4">
                {config.briefUrl && <a href={config.briefUrl} target="_blank" rel="noreferrer" className="block text-sm text-[#c43d00] underline">Read main challenge brief</a>}
                {getEnteredChallenges(activeSub, config).map((challenge) => challenge.briefUrl && <a key={challenge.id} href={challenge.briefUrl} target="_blank" rel="noreferrer" className="block text-sm text-[#c43d00] underline">Read {challenge.name} brief</a>)}
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#0a0a0a]">
                  Weighted Scorecard
                </h3>

                <input
                  type="text"
                  required
                  value={judgeName}
                  onChange={(e) => setJudgeName(e.target.value)}
                  placeholder="Judge Name *"
                  className="w-full rounded-md border border-[#e5e5e5] bg-white px-3 py-2 text-sm text-[#0a0a0a] focus:border-[#ff5400] focus:outline-none"
                />

                <div className="space-y-2.5">
                  {scoreGroups.map((group) => (
                    <div key={group.id} className="space-y-2.5">
                      {group.label && (
                        <h4 className="pt-2 text-[11px] font-bold uppercase tracking-wider text-[#ff5400]">
                          {group.label} challenge
                        </h4>
                      )}
                      {group.criteria.map((c) => (
                        <div
                          key={c.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#e5e5e5] bg-white px-3 py-2.5"
                        >
                          <div>
                            <div className="text-xs font-semibold text-[#0a0a0a]">
                              {c.name}
                            </div>
                            <div className="font-mono text-[11px] tabular-nums text-[#525252]">
                              {c.weight}% weight - {c.description}
                            </div>
                          </div>

                          <input type="number" min={0} max={10} step="any" required
                            aria-label={`${c.name} score out of 10`} placeholder="0-10"
                            className="w-20 rounded border p-2" value={scores[c.id] ?? ""}
                            onChange={(event) => {
                              const value = event.target.valueAsNumber;
                              setScores((previous) => {
                                const next = { ...previous };
                                if (Number.isFinite(value)) next[c.id] = value;
                                else delete next[c.id];
                                return next;
                              });
                            }} />
                        </div>
                      ))}
                    </div>
                  ))}
                </div>

                <p className="text-xs text-neutral-600" role="status">
                  {humanCriteriaFor(activeSub, config).filter((criterion) => scores[criterion.id] !== undefined).length} of {humanCriteriaFor(activeSub, config).length} criteria scored
                </p>
                <textarea aria-label="Feedback for the team"
                  rows={2}
                  value={comments}
                  onChange={(e) => setComments(e.target.value)}
                  placeholder="Notes for team..."
                  className="w-full rounded-md border border-[#e5e5e5] bg-white p-3 text-sm text-[#0a0a0a] focus:border-[#ff5400] focus:outline-none"
                />

                {feedback && (
                  <div className="rounded-md bg-[#ffaa00] px-3 py-2 text-xs font-semibold text-[#0a0a0a]">
                    {feedback}
                  </div>
                )}

                {!canScoreActiveProject && (
                  <p className="text-xs text-[#525252]">
                    {activeSub.humanScores.some((score) => score.organizerJudgeId === viewerId && viewerId)
                      ? "You have already scored this project."
                      : "You have no open judging assignment for this project."}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={submitting || !canScoreActiveProject}
                  className="w-full rounded-md bg-[#ff5400] py-2.5 text-xs font-semibold text-white transition hover:bg-[#ff4800] disabled:opacity-50"
                >
                  {submitting
                    ? "Submitting..."
                    : config.judgingMode === "ai_co_judge"
                      ? "Approve & Submit Co-Judge Score"
                      : "Submit Scorecard"}
                </button>
              </form>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
