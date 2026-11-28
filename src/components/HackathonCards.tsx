"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { eventHref, type HackathonChoice } from "@/components/HackathonPicker";
import { fetchJson } from "@/lib/fetch-json";
import type { HackathonStage } from "@/lib/types";

export interface HackathonSummary extends HackathonChoice {
  tagline?: string;
  prizesSummary?: string;
  stage: HackathonStage;
  endsAt?: string | null;
  promoted?: boolean;
  organizing?: boolean;
  submissionCount?: number;
  publicSubmissionCount?: number;
}

const stageLabels: Record<HackathonStage, string> = {
  submissions: "Submissions",
  ai_interview: "AI review",
  judging: "Judging",
  completed: "Completed",
};

export function HackathonCardGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>;
}

export function HackathonCard({ event, path, featured = false, onOpen, disabled }: {
  event: HackathonSummary;
  path?: string;
  featured?: boolean;
  onOpen?: () => void;
  disabled?: boolean;
}) {
  const deadline = event.endsAt ? Date.parse(event.endsAt) : NaN;
  const count = event.publicSubmissionCount ?? event.submissionCount;
  const style = `flex h-full w-full flex-col gap-2 rounded-md border p-5 text-left transition hover:border-[#ff5400] focus-visible:outline-2 focus-visible:outline-[#ff5400] disabled:opacity-50 ${
    featured ? "border-[#27272a] bg-[#09090b] text-white sm:p-7" : "border-[#e5e5e5] bg-white"
  }`;
  const content = (
    <>
      <span className="flex w-full items-start justify-between gap-3">
        <span className={featured ? "text-2xl font-bold" : "text-lg font-bold"}>{event.title}</span>
        <ArrowRight aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-[#ff5400]" />
      </span>
      {event.tagline && <span className="text-sm opacity-80">{event.tagline}</span>}
      {featured && event.prizesSummary && <span className="line-clamp-2 text-sm">{event.prizesSummary}</span>}
      <span className="mt-auto flex flex-wrap gap-x-3 gap-y-1 pt-2 text-xs opacity-75">
        <span>{stageLabels[event.stage]}</span>
        {count !== undefined && <span>{count} {count === 1 ? "project" : "projects"}</span>}
        {Number.isFinite(deadline) && <span>Deadline {new Date(deadline).toISOString().slice(0, 10)} UTC</span>}
      </span>
    </>
  );

  return path ? <Link href={eventHref(path, event.id)} className={style}>{content}</Link>
    : <button type="button" onClick={onOpen} disabled={disabled} className={style}>{content}</button>;
}

export function HackathonIndex({ mode }: { mode: "hub" | "gallery" | "submit" }) {
  const [events, setEvents] = useState<HackathonSummary[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetchJson("/api/hackathon?scope=public", controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setEvents(data.hackathons ?? []);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, []);

  if (error) return <p role="alert">Could not load hackathons.</p>;
  if (!events) return <div aria-label="Loading hackathons" className="h-64 animate-pulse bg-[#fafafa]" />;

  const participating = events.filter((event) => event.joined);
  const sections = mode === "hub" ? [
    { title: "Featured Hackathons", events: events.filter((event) => event.promoted), featured: true, empty: "No featured hackathons." },
    { title: "Participating Hackathons", events: participating, empty: "You haven’t joined any hackathons yet." },
    { title: "More Hackathons", events: events.filter((event) => !event.promoted && !event.joined), empty: "No more hackathons to show." },
  ] : [{
    title: mode === "gallery" ? "Gallery" : "Submit",
    events: mode === "gallery" ? events.filter((event) => event.joined || event.organizing) : events,
    empty: mode === "gallery" ? "Join or organize a hackathon to see it here." : "No hackathons are available.",
  }];
  const path = mode === "submit" ? "/submit" : "/gallery";

  return (
    <div className="space-y-10">
      {sections.map((section, index) => {
        const Heading = index === 0 ? "h1" : "h2";
        return (
          <section key={section.title} className="space-y-4">
            <Heading className="text-2xl font-extrabold tracking-tight">{section.title}</Heading>
            {section.events.length > 0 ? (
              <HackathonCardGrid>
                {section.events.map((event) => (
                  <HackathonCard key={event.id} event={event} path={path} featured={section.featured} />
                ))}
              </HackathonCardGrid>
            ) : <p className="text-sm text-neutral-600">{section.empty}</p>}
            {mode === "gallery" && section.events.length === 0 && <Link href="/" className="text-sm font-semibold underline">Browse hackathons</Link>}
          </section>
        );
      })}
    </div>
  );
}
