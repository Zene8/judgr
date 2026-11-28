"use client";

import { useSearchParams } from "next/navigation";
import { eventHref, HackathonPicker, type HackathonChoice } from "@/components/HackathonPicker";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import type { HackathonConfig, PublicSubmission } from "@/lib/types";

export default function CandidateViewPage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse bg-[#fafafa]" />}>
      <ScopedPage />
    </Suspense>
  );
}

function ScopedPage() {
  const eventId = useSearchParams().get("event")?.trim() || "";
  return <CandidateContent key={eventId} eventId={eventId} />;
}

function CandidateContent({ eventId }: { eventId: string }) {
  const [hackathon, setHackathon] = useState<HackathonConfig | null>(null);
  const [events, setEvents] = useState<HackathonChoice[]>([]);
  const [submissions, setSubmissions] = useState<PublicSubmission[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const query = eventId ? `&event=${encodeURIComponent(eventId)}` : "";
    Promise.all([
      fetch(`/api/hackathon?scope=public${query}`).then((r) => r.json()),
      fetch(`/api/submissions?scope=mine${query}`).then((r) => r.json()),
    ])
      .then(([hData, sData]) => {
        setHackathon(hData.hackathon ?? null);
        setSubmissions(sData.submissions ?? []);
        setEvents((hData.hackathons ?? []).filter((event: HackathonChoice) => event.joined || event.id === hData.hackathon?.id));
      })
      .finally(() => setLoading(false));
  }, [eventId]);

  if (loading) {
    return <div className="h-64 animate-pulse bg-[#fafafa]" />;
  }

  if (!hackathon) {
    return (
      <div className="mx-auto max-w-lg rounded-md border border-[#e5e5e5] bg-white p-8 text-center">
        <h1 className="text-lg font-bold text-[#0a0a0a]">
          No Active Hackathon
        </h1>
        <p className="mt-2 text-sm text-[#525252]">
          Once an organizer creates a hackathon, you can submit your project and
          complete the voice-to-voice AI Q&A here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <section className="rounded-md border border-[#e5e5e5] bg-white p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="inline-block rounded-md bg-[#fff4ed] px-2.5 py-1 font-mono text-[11px] font-semibold uppercase text-[#ff5400]">
              Candidate Workspace
            </span>
            <h1 className="mt-2 text-2xl font-extrabold tracking-[-0.03em] text-[#0a0a0a]">
              {hackathon.title}
            </h1>
            <p className="mt-1 text-sm text-[#525252]">{hackathon.tagline}</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <HackathonPicker events={events} selected={hackathon.id} path="/candidate" />
            <Link
            href={eventHref("/submit", hackathon.id)}
            className="rounded-md bg-[#ff5400] px-5 py-2.5 text-center text-xs font-semibold text-white transition hover:bg-[#ff4800]"
          >
            Start or Resume Submission
            </Link>
          </div>
        </div>

        <div className="mt-6 grid gap-3 border-t border-[#e5e5e5] pt-6 sm:grid-cols-2">
          {[
            ["01 Details", "Submit project info, links & write-up"],
            [hackathon.aiCapabilities.qaInterview && hackathon.judgingMode !== "human_only" ? "02 Project Q&A" : "02 Submission status", hackathon.aiCapabilities.qaInterview && hackathon.judgingMode !== "human_only" ? "Answer questions about your project" : "Track your submission"],
          ].map(([title, desc]) => (
            <div
              key={title}
              className="rounded-md border border-[#e5e5e5] bg-[#fafafa] p-3.5"
            >
              <div className="font-mono text-xs font-bold text-[#ff5400]">
                {title}
              </div>
              <div className="mt-1 text-xs text-[#525252]">{desc}</div>
            </div>
          ))}
        </div>
      </section>

      {hackathon.demoSessionInstructions && <section className="rounded-md border p-4">
        <h2 className="font-semibold">Live demo and Q&amp;A</h2>
        <p className="whitespace-pre-wrap text-sm">{hackathon.demoSessionInstructions}</p>
      </section>}
      <section className="space-y-4">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[#0a0a0a]">
          Active Submissions ({submissions.length})
        </h2>

        {submissions.length === 0 ? (
          <div className="rounded-md border border-dashed border-[#e5e5e5] bg-[#fafafa] p-10 text-center text-sm text-[#525252]">
            No submissions yet.
          </div>
        ) : (
          <div className="divide-y divide-[#e5e5e5] rounded-md border border-[#e5e5e5] bg-white">
            {submissions.map((sub) => (
              <Link
                key={sub.id}
                href={eventHref(`/submissions/${sub.id}`, sub.hackathonId)}
                className="flex items-center justify-between p-4 transition hover:bg-[#fafafa]"
              >
                <div>
                  <div className="font-semibold text-[#0a0a0a]">
                    {sub.projectTitle}
                  </div>
                  <div className="text-xs text-[#525252]">{sub.teamName}</div>
                </div>
                <span className="rounded-md bg-[#fff4ed] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#ff5400]">
                  {hackathon.winnersAnnounced ? "View results" :
                    hackathon.stage === "completed" ? "Judging closed" :
                    hackathon.judgingMode === "human_only" || !hackathon.aiCapabilities.qaInterview ? "Submitted" :
                    sub.interview.status === "completed" ? "Q&A complete" :
                    "Open Q&A"}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
