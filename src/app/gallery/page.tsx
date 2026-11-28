"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { eventHref } from "@/components/HackathonPicker";
import { HackathonIndex } from "@/components/HackathonCards";
import { MarkdownView } from "@/components/MarkdownView";
import { fetchJson } from "@/lib/fetch-json";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { getEnteredChallenges } from "@/lib/challenges";
import type { HackathonConfig, PublicSubmission } from "@/lib/types";

export default function GalleryPage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse bg-[#fafafa]" />}>
      <ScopedPage />
    </Suspense>
  );
}

function ScopedPage() {
  const eventId = useSearchParams().get("event")?.trim() || "";
  return eventId ? <GalleryContent key={eventId} eventId={eventId} /> : <HackathonIndex mode="gallery" />;
}

function GalleryContent({ eventId }: { eventId: string }) {
  const router = useRouter();
  const [hackathon, setHackathon] = useState<HackathonConfig | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [submissions, setSubmissions] = useState<PublicSubmission[]>([]);
  const [overallWinnerIds, setOverallWinnerIds] = useState<string[]>([]);
  const [joined, setJoined] = useState(false);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState("");
  const [query, setQuery] = useState("");
  const [platformFilter, setPlatformFilter] = useState("all");
  const [challengeFilter, setChallengeFilter] = useState("all");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const query = `&event=${encodeURIComponent(eventId)}`;
    Promise.all([
      fetchJson(`/api/hackathon?scope=public${query}`, controller.signal),
      fetchJson(`/api/submissions?scope=gallery${query}`, controller.signal),
    ])
      .then(([hData, sData]) => {
        if (controller.signal.aborted) return;
        setHackathon(hData.hackathon ?? null);
        setSubmissions(sData.submissions ?? []);
        setJoined(hData.joined === true);
        setOverallWinnerIds(sData.overallWinnerIds ?? []);
      })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [eventId]);

  if (loading) return <div className="h-64 animate-pulse bg-[#fafafa]" />;

  if (loadError || !hackathon) return (
    <div className="space-y-3">
      <p role="alert">Could not open this hackathon gallery.</p>
      <Link href="/gallery" className="text-sm underline">Back to Gallery</Link>
    </div>
  );

  async function joinEvent() {
    if (!hackathon) return;
    setJoining(true);
    setJoinError("");
    try {
      const response = await fetch("/api/hackathon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "join", hackathonId: hackathon.id }),
      });
      if (response.status === 401) {
        router.push(`/login?next=${encodeURIComponent(eventHref("/gallery", hackathon.id))}`);
        return;
      }
      if (!response.ok) throw new Error();
      setJoined(true);
    } catch {
      setJoinError("Could not join this hackathon. Try again.");
    } finally {
      setJoining(false);
    }
  }

  const challenges = hackathon?.challenges ?? [];
  const winners = hackathon?.winnersAnnounced
    ? [
      ...submissions.filter((submission) => overallWinnerIds.includes(submission.id)).map((submission) => ({
        key: submission.id, award: "Overall Winner", sub: submission,
      })),
      ...challenges.flatMap((challenge) => submissions.flatMap((submission) => {
        const award = submission.challengeAwards?.[challenge.id];
        return award && submission.challengeIds?.includes(challenge.id)
          ? [{ key: `${submission.id}:${challenge.id}`, award: `${challenge.name}: ${award}`, sub: submission }]
          : [];
      })),
    ]
    : [];

  const filtered = submissions.filter((s) => {
    const matchesPlatform =
      platformFilter === "all" || s.platformSelected === platformFilter;
    const q = query.trim().toLowerCase();
    const matchesQuery =
      !q ||
      s.projectTitle.toLowerCase().includes(q) ||
      s.tagline.toLowerCase().includes(q) ||
      s.teamName.toLowerCase().includes(q) ||
      s.builtWith.some((t) => t.toLowerCase().includes(q));
    const matchesChallenge =
      challengeFilter === "all" ||
      Boolean(s.challengeIds?.includes(challengeFilter));
    return matchesPlatform && matchesQuery && matchesChallenge;
  });

  return (
    <div className="space-y-8">
      <Link href="/gallery" className="text-sm font-semibold underline">All Galleries</Link>
      <div className="flex flex-col gap-4 border-b border-[#e5e5e5] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-extrabold tracking-[-0.03em] text-[#0a0a0a]">
            {hackathon.title} Gallery
          </h1>
          {hackathon.tagline && <p className="mt-1 text-sm text-neutral-600">{hackathon.tagline}</p>}
          <p className="mt-1 text-xs text-neutral-600">{submissions.length} {submissions.length === 1 ? "project" : "projects"}</p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Link href={eventHref("/submit", hackathon.id)} className="rounded-md border px-3 py-2 text-xs font-semibold">Submit Project</Link>
          {hackathon && (
            joined ? <Link href={eventHref("/candidate", hackathon.id)} className="rounded-md border px-3 py-2 text-xs font-semibold">My Projects</Link>
              : <button type="button" onClick={() => void joinEvent()} disabled={joining}
                  className="rounded-md bg-[#ff5400] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                  {joining ? "Joining?" : "Join Hackathon"}
                </button>
          )}
          {joinError && <p role="status" className="text-xs text-red-700">{joinError}</p>}
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search projects..."
            className="w-full rounded-md border border-[#e5e5e5] bg-white px-3 py-2 text-xs text-[#0a0a0a] focus:border-[#ff5400] focus:outline-none sm:w-56"
          />
          {challenges.length > 0 && (
            <select
              value={challengeFilter}
              onChange={(e) => setChallengeFilter(e.target.value)}
              aria-label="Filter by challenge"
              className="rounded-md border border-[#e5e5e5] bg-white px-3 py-2 text-xs font-medium text-[#0a0a0a]"
            >
              <option value="all">All Challenges</option>
              {challenges.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          {hackathon?.platformConfig.enabled && (
            <select
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value)}
              className="rounded-md border border-[#e5e5e5] bg-white px-3 py-2 text-xs font-medium text-[#0a0a0a]"
            >
              <option value="all">All Platforms</option>
              {hackathon.platformConfig.options.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      <details className="rounded-md border border-[#e5e5e5] bg-white p-4">
        <summary className="cursor-pointer text-sm font-semibold">About this hackathon</summary>
        <div className="mt-4 space-y-4">
          {hackathon.description && <MarkdownView content={hackathon.description} />}
          {hackathon.rulesSummary && <MarkdownView content={hackathon.rulesSummary} />}
          {hackathon.prizesSummary && <MarkdownView content={hackathon.prizesSummary} />}
          {hackathon.criteria.length > 0 && (
            <section>
              <h2 className="text-sm font-semibold">Judging Criteria</h2>
              <ul className="mt-2 space-y-2 text-sm text-neutral-600">
                {hackathon.criteria.map((criterion) => (
                  <li key={criterion.id}>
                    <strong>{criterion.name} ({criterion.weight}%)</strong>
                    {criterion.description && <p>{criterion.description}</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </details>

      {winners.length > 0 && (
        <section className="rounded-md border border-[#e5e5e5] bg-[#fff4ed] p-6">
          <h2 className="mb-4 text-xs font-bold uppercase tracking-wider text-[#ff5400]">
            Official Winners
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {winners.map(({ key, award, sub: w }) => (
              <Link
                key={key}
                href={`${eventHref(`/submissions/${w.id}`, w.hackathonId)}&view=gallery`}
                className="rounded-md border border-[#e5e5e5] bg-white p-4 hover:border-[#ff5400]"
              >
                <span className="inline-block rounded-md bg-[#ffaa00] px-2 py-0.5 text-[10px] font-bold text-[#0a0a0a]">
                  {award}
                </span>
                <h3 className="mt-2 font-bold text-[#0a0a0a]">
                  {w.projectTitle}
                </h3>
                <p className="text-xs text-[#525252]">{w.teamName}</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      {filtered.length === 0 ? (
        <div className="rounded-md border border-dashed border-[#e5e5e5] bg-[#fafafa] p-12 text-center">
          <p className="text-sm text-[#525252]">
            {submissions.length > 0
              ? "No projects match these filters."
              : "No projects submitted yet."}
          </p>
          <Link
            href={hackathon ? eventHref("/submit", hackathon.id) : "/"}
            className="mt-4 inline-block rounded-md bg-[#ff5400] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#ff4800]"
          >
            Submit Project
          </Link>
        </div>
      ) : (
        <div className="divide-y divide-[#e5e5e5] rounded-md border border-[#e5e5e5] bg-white">
          {filtered.map((sub) => (
            <Link
              key={sub.id}
              href={`${eventHref(`/submissions/${sub.id}`, sub.hackathonId)}&view=gallery`}
              className="flex flex-col gap-3 p-5 transition hover:bg-[#fafafa] sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-[#0a0a0a]">
                    {sub.projectTitle}
                  </span>
                  {sub.platformSelected && (
                    <span className="rounded-md border border-[#e5e5e5] px-2 py-0.5 text-[11px] text-[#525252]">
                      {sub.platformSelected}
                    </span>
                  )}
                  {hackathon &&
                    getEnteredChallenges(sub, hackathon).map((c) => (
                      <span
                        key={c.id}
                        className="rounded-md bg-[#fff4ed] px-2 py-0.5 text-[11px] text-[#0a0a0a]"
                      >
                        {c.name}
                      </span>
                    ))}
                </div>
                <p className="mt-1 text-xs text-[#525252]">{sub.tagline}</p>
              </div>
              <div className="font-mono text-xs text-[#525252]">
                {sub.teamName}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
