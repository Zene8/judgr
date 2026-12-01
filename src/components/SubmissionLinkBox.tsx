"use client";

import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Link2 } from "lucide-react";
import type { HackathonStage } from "@/lib/types";

interface SubmissionLinkBoxProps {
  hackathonId: string;
  stage: HackathonStage;
  endsAt?: string | null;
  compact?: boolean;
}

export function getSubmissionReadiness(
  stage: HackathonStage,
  endsAt?: string | null,
  nowMs?: number | null
): {
  status: "open" | "needs_end_time" | "closed";
  label: string;
  detail: string;
} {
  if (stage === "completed") {
    return {
      status: "closed",
      label: "Submissions closed",
      detail: "Hackathon is in Results stage.",
    };
  }
  const endsAtMs = endsAt ? Date.parse(endsAt) : NaN;
  if (!endsAt || !Number.isFinite(endsAtMs)) {
    return {
      status: "needs_end_time",
      label: "Set end time to open",
      detail: "Add an end date & time in Edit Settings before sharing.",
    };
  }
  if (typeof nowMs === "number" && nowMs >= endsAtMs) {
    return {
      status: "closed",
      label: "Deadline passed",
      detail: "Extend the end time to reopen submissions.",
    };
  }
  return {
    status: "open",
    label: "Ready to share",
    detail: "Participants can open this link and submit directly to this hackathon.",
  };
}

export function SubmissionLinkBox({
  hackathonId,
  stage,
  endsAt,
  compact = false,
}: SubmissionLinkBoxProps) {
  const [origin, setOrigin] = useState("");
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    queueMicrotask(() => {
      setOrigin(window.location.origin);
      setNowMs(Date.now());
    });
  }, []);

  const relativePath = `/submit?event=${encodeURIComponent(hackathonId)}`;
  const fullUrl = origin ? `${origin}${relativePath}` : relativePath;
  const readiness = getSubmissionReadiness(stage, endsAt, nowMs);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  }

  const badgeCls =
    readiness.status === "open"
      ? "bg-brand-tint text-brand"
      : readiness.status === "needs_end_time"
        ? "bg-warm/20 text-ink"
        : "bg-subtle text-muted";

  if (compact) {
    return (
      <div className="rounded-md border border-line bg-subtle p-3">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted">
            <Link2 className="h-3.5 w-3.5 text-brand" />
            Submission Link
          </span>
          <span className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${badgeCls}`}>
            {readiness.label}
          </span>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <code className="min-w-0 flex-1 truncate rounded border border-line bg-white px-2.5 py-1.5 font-mono text-xs text-ink">
            {fullUrl}
          </code>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-md bg-ink px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-brand"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Link
                </>
              )}
            </button>
            <a
              href={relativePath}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-line bg-white px-2.5 py-1.5 text-xs font-semibold text-ink hover:border-ink"
            >
              Open
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-md border border-line bg-subtle p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
              <Link2 className="h-3.5 w-3.5 text-brand" />
              Direct Submission Link
            </span>
            <span className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold uppercase ${badgeCls}`}>
              {readiness.label}
            </span>
          </div>
          <p className="text-xs text-muted">{readiness.detail}</p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center lg:min-w-[420px]">
          <code className="min-w-0 flex-1 truncate rounded-md border border-line bg-white px-3 py-2 font-mono text-xs text-ink">
            {fullUrl}
          </code>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-brand-hover"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Copied!
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Link
                </>
              )}
            </button>
            <a
              href={relativePath}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-line bg-white px-3 py-2 text-xs font-semibold text-ink hover:border-ink"
            >
              Open Form
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
