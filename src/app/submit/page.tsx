"use client";

import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Suspense, useRef, useEffect, useState } from "react";
import { deleteProjectDraft, readProjectDraft, saveProjectDraft } from "@/lib/project-drafts";
import { HackathonIndex } from "@/components/HackathonCards";
import { MarkdownView } from "@/components/MarkdownView";
import type { HackathonConfig, SessionUser } from "@/lib/types";
import {
  acceptAttribute,
  checkUploadFile,
  maxMegabytes,
  MAX_PHOTOS,
  UPLOAD_CHUNK_BYTES,
  uploadRef,
  type UploadKind,
} from "@/lib/upload-rules";

class UploadError extends Error {}

/** Sends one file in parts and returns the reference to store on the submission. */
async function uploadFile(
  file: File,
  kind: UploadKind,
  onProgress: (percent: number) => void
): Promise<string> {
  const check = async (res: Response) => {
    if (res.ok) return res;
    const body = await res.json().catch(() => null);
    throw new UploadError(body?.error ?? `Could not upload ${file.name}.`);
  };
  onProgress(0);
  const started = await check(
    await fetch("/api/uploads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, name: file.name, size: file.size }),
    })
  );
  const { id } = await started.json();
  for (let offset = 0, part = 0; offset < file.size; offset += UPLOAD_CHUNK_BYTES, part++) {
    await check(
      await fetch(`${uploadRef(id)}?part=${part}`, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: file.slice(offset, offset + UPLOAD_CHUNK_BYTES),
      })
    );
    onProgress(Math.round((Math.min(file.size, offset + UPLOAD_CHUNK_BYTES) / file.size) * 100));
  }
  return uploadRef(id);
}

function FileInput({
  kind,
  label,
  required,
  multiple,
  files,
  onFiles,
}: {
  kind: UploadKind;
  label: string;
  required: boolean;
  multiple?: boolean;
  files: File[];
  onFiles: (files: File[]) => void;
}) {
  return (
    <>
      <input
        type="file"
        aria-label={label}
        accept={acceptAttribute(kind)}
        required={required && files.length === 0}
        multiple={multiple}
        onChange={(e) => onFiles(Array.from(e.target.files ?? []))}
        className="w-full rounded-md border border-[#e5e5e5] bg-white px-3 py-2 text-xs text-[#525252] file:mr-3 file:rounded-md file:border-0 file:bg-[#fff4ed] file:px-3 file:py-1 file:text-xs file:font-semibold file:text-[#ff4800]"
      />
      {files.length > 0 && (
        <div className="mt-1 flex flex-wrap items-baseline gap-2 text-xs">
          <span>{files.map((file) => file.name).join(", ")}</span>
          <button type="button" className="underline" onClick={(event) => {
            const input = event.currentTarget.parentElement?.previousElementSibling;
            if (input instanceof HTMLInputElement) input.value = "";
            onFiles([]);
          }}>Remove</button>
        </div>
      )}
      <p className="mt-1 text-[11px] text-[#525252]">
        {acceptAttribute(kind).replace(/,/g, ", ")} · max {maxMegabytes(kind)} MB{multiple ? " each" : ""}
      </p>
    </>
  );
}

interface RosterRow {
  name: string;
  email: string;
}

interface ProjectDraft {
  projectTitle: string;
  tagline: string;
  teamName: string;
  roster: RosterRow[];
  builtWithText: string;
  contactEmail: string;
  platformSelected: string;
  challengeIds: string[];
  codeRepoUrl: string;
  codeMode: "zip" | "github";
  codeZip: File | null;
  videoFile: File | null;
  slidesFile: File | null;
  photoFiles: File[];
  markdownBlurb: string;
  customResponses: Record<string, string | boolean>;
  publicDisplay: boolean;
  retainAfterEvent: boolean;
}

export default function SubmitPage() {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse bg-[#fafafa]" />}>
      <SubmitForEvent />
    </Suspense>
  );
}

function SubmitForEvent() {
  const eventParam = useSearchParams().get("event")?.trim() || null;
  return eventParam ? <SubmitContent key={eventParam} eventParam={eventParam} /> : <HackathonIndex mode="submit" />;
}

function SubmitContent({ eventParam }: { eventParam: string | null }) {
  const router = useRouter();

  const [hackathon, setHackathon] = useState<HackathonConfig | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMs] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftMessage, setDraftMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [previewMd, setPreviewMd] = useState(false);

  const [projectTitle, setProjectTitle] = useState("");
  const [tagline, setTagline] = useState("");
  const [teamName, setTeamName] = useState("");
  const [roster, setRoster] = useState<RosterRow[]>([{ name: "", email: "" }]);
  const [builtWithText, setBuiltWithText] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [platformSelected, setPlatformSelected] = useState<string>("");
  const [challengeIds, setChallengeIds] = useState<string[]>([]);
  const [codeRepoUrl, setCodeRepoUrl] = useState("");
  const [codeMode, setCodeMode] = useState<"zip" | "github">("zip");
  const [codeZip, setCodeZip] = useState<File | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [slidesFile, setSlidesFile] = useState<File | null>(null);
  const [photoFiles, setPhotoFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  // Finished uploads, so a rejected submission doesn't send the files again.
  const uploaded = useRef(new Map<File, string>());
  const [markdownBlurb, setMarkdownBlurb] = useState(
    "## Inspiration\n\n## What it does\n\n## How we built it\n"
  );
  const [customResponses, setCustomResponses] = useState<
    Record<string, string | boolean>
  >({});
  const [dataConsentAccepted, setDataConsentAccepted] = useState(false);
  const [publicDisplay, setPublicDisplay] = useState(false);
  const [retainAfterEvent, setRetainAfterEvent] = useState(false);

  useEffect(() => {
    let active = true;
    const hackathonUrl = eventParam
      ? `/api/hackathon?scope=public&event=${encodeURIComponent(eventParam)}`
      : "/api/hackathon?scope=public";
    Promise.all([
      fetch(hackathonUrl).then(async (r) => ({
        ok: r.ok,
        status: r.status,
        data: await r.json(),
      })),
      fetch("/api/auth").then((r) => r.json()),
    ])
      .then(async ([hRes, authRes]) => {
        if (!active) return;
        setUser(authRes.user ?? null);
        if (!hRes.ok && hRes.status === 404) {
          setNotFound(true);
          setHackathon(null);
          return;
        }
        setNotFound(false);
        const h: HackathonConfig | null = hRes.data.hackathon ?? null;
        setHackathon(h);
        if (
          h?.platformConfig?.enabled &&
          h?.platformConfig?.required &&
          h?.platformConfig?.options?.length > 0
        ) {
          setPlatformSelected(h.platformConfig.options[0]);
        }
        const account: SessionUser | null = authRes.user ?? null;
        if (!h || !account || account.id.startsWith("pass-")) return;
        try {
          const draft = await readProjectDraft<ProjectDraft>(JSON.stringify([account.id, h.id]));
          if (!active || !draft) return;
          setProjectTitle(draft.projectTitle);
          setTagline(draft.tagline);
          setTeamName(draft.teamName);
          setRoster(draft.roster);
          setBuiltWithText(draft.builtWithText);
          setContactEmail(draft.contactEmail);
          setPlatformSelected(draft.platformSelected);
          setChallengeIds(draft.challengeIds);
          setCodeRepoUrl(draft.codeRepoUrl);
          setCodeMode(draft.codeMode);
          setCodeZip(draft.codeZip);
          setVideoFile(draft.videoFile);
          setSlidesFile(draft.slidesFile);
          setPhotoFiles(draft.photoFiles);
          setMarkdownBlurb(draft.markdownBlurb);
          setCustomResponses(draft.customResponses);
          setPublicDisplay(draft.publicDisplay);
          setRetainAfterEvent(draft.retainAfterEvent);
          setDraftMessage("Draft restored from this browser.");
        } catch {
          if (active) setDraftMessage("Draft storage is unavailable in this browser.");
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [eventParam]);

  if (loading) {
    return <div className="h-96 animate-pulse bg-[#fafafa]" />;
  }

  if (notFound) {
    return (
      <div className="mx-auto max-w-lg rounded-md border border-[#e5e5e5] bg-white p-8 text-center">
        <h1 className="text-lg font-bold text-[#0a0a0a]">
          Hackathon Not Found
        </h1>
        <p className="mt-2 text-sm text-[#525252]">
          This submission link does not match an active hackathon. Double-check
          the link from your organizer.
        </p>
      </div>
    );
  }

  if (!hackathon) {
    return (
      <div className="mx-auto max-w-lg rounded-md border border-[#e5e5e5] bg-white p-8 text-center">
        <h1 className="text-lg font-bold text-[#0a0a0a]">
          Submissions Not Open Yet
        </h1>
        <p className="mt-2 text-sm text-[#525252]">
          An organizer needs to create an active hackathon first.
        </p>
      </div>
    );
  }

  const req = hackathon.requirements;
  const needsAccount = !user || user.id.startsWith("pass-");
  const draftKey = needsAccount ? null : JSON.stringify([user.id, hackathon.id]);
  const returnPath = `/submit?event=${encodeURIComponent(hackathon.id)}`;
  const loginHref = `/login?next=${encodeURIComponent(returnPath)}`;
  const endsAtMs = hackathon.endsAt ? Date.parse(hackathon.endsAt) : NaN;
  const endTimeMissing = !hackathon.endsAt || !Number.isFinite(endsAtMs);
  const hackathonEnded = !endTimeMissing && nowMs >= endsAtMs;
  const submissionsClosed =
    endTimeMissing || hackathonEnded || hackathon.stage === "completed";

  async function handleSaveDraft() {
    if (!draftKey) return;
    setSavingDraft(true);
    setDraftMessage("");
    try {
      await saveProjectDraft<ProjectDraft>(draftKey, {
        projectTitle,
        tagline,
        teamName,
        roster,
        builtWithText,
        contactEmail,
        platformSelected,
        challengeIds,
        codeRepoUrl,
        codeMode,
        codeZip,
        videoFile,
        slidesFile,
        photoFiles,
        markdownBlurb,
        customResponses,
        publicDisplay,
        retainAfterEvent,
      });
      setDraftMessage("Draft saved in this browser.");
    } catch {
      setDraftMessage("Could not save the draft. Check available browser storage and try again.");
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!hackathon) return;
    setError(null);
    setSubmitting(true);

    const cleanRoster = roster
      .map((r) => ({ name: r.name.trim(), email: r.email.trim() }))
      .filter((r) => r.name.length > 0);

    try {
      const zip = req.codeRepo !== "disabled" && codeMode === "zip" ? codeZip : null;
      const video = req.demoVideo !== "disabled" ? videoFile : null;
      const slides = req.presentation !== "disabled" ? slidesFile : null;
      const photos = req.photos !== "disabled" ? photoFiles : [];
      if (photos.length > MAX_PHOTOS) {
        setError(`Choose at most ${MAX_PHOTOS} photos.`);
        return;
      }
      const queue: [File, UploadKind][] = [];
      if (zip) queue.push([zip, "code"]);
      if (video) queue.push([video, "video"]);
      if (slides) queue.push([slides, "presentation"]);
      for (const photo of photos) queue.push([photo, "photo"]);
      // Check everything before sending anything.
      for (const [file, kind] of queue) {
        const problem = checkUploadFile(kind, file.name, file.size);
        if (problem) {
          setError(problem);
          return;
        }
      }
      for (const [file, kind] of queue) {
        if (!uploaded.current.has(file)) {
          const ref = await uploadFile(file, kind, (percent) =>
            setProgress(`Uploading ${file.name} (${percent}%)`)
          );
          uploaded.current.set(file, ref);
        }
      }
      setProgress(null);
      const refFor = (file: File | null) => (file ? uploaded.current.get(file)! : "");

      const payload = {
        hackathonId: hackathon.id,
        projectTitle,
        tagline,
        teamName,
        teamMembers: cleanRoster.map((r) => r.name),
        teamRoster: cleanRoster,
        builtWith: builtWithText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        contactEmail,
        platformSelected: platformSelected || null,
        codeRepoUrl: codeMode === "zip" ? refFor(zip) : codeRepoUrl,
        demoVideoUrl: refFor(video),
        presentationUrl: refFor(slides),
        photoUrls: photos.map(refFor),
        markdownBlurb,
        customFieldResponses: customResponses,
        challengeIds,
        dataConsentAccepted,
        publicDisplay,
        retainAfterEvent,
      };

      const res = await fetch("/api/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        const fieldErrors = data.details?.fieldErrors
          ? Object.entries(data.details.fieldErrors)
              .map(([k, v]) => `${k}: ${(v as string[]).join(", ")}`)
              .join(" | ")
          : null;
        // The server may have discarded a bad upload, so send files again.
        if (String(data.error).startsWith("An uploaded file")) uploaded.current.clear();
        setError(fieldErrors || data.error || "Submission failed");
        return;
      }

      if (draftKey) await deleteProjectDraft(draftKey).catch(() => undefined);
      router.push(`/submissions/${data.submission.id}?event=${encodeURIComponent(hackathon.id)}`);
    } catch (err) {
      setError(err instanceof UploadError ? err.message : "Network error while submitting project");
    } finally {
      setProgress(null);
      setSubmitting(false);
    }
  }

  const inputCls =
    "w-full rounded-md border border-[#e5e5e5] bg-white px-3.5 py-2 text-sm text-[#0a0a0a] placeholder-neutral-400 focus:border-[#ff5400] focus:outline-none";

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      {/* Distraction-free step indicator */}
      <div className="flex items-center gap-2 font-mono text-xs">
        <span className="rounded-md bg-[#ff5400] px-2.5 py-1 font-semibold text-white">
          01 Details
        </span>
        <span className="text-[#525252]">→</span>
        <span className="rounded-md border border-[#e5e5e5] px-2.5 py-1 text-[#525252]">
          02 AI Review
        </span>
      </div>

      <div className="space-y-2 border-b border-[#e5e5e5] pb-4">
        <Link href="/submit" className="text-sm font-semibold underline">All Hackathons</Link>
        <h1 className="text-2xl font-extrabold tracking-[-0.03em] text-[#0a0a0a]">
          Submit to {hackathon.title}
        </h1>
        <p className="mt-1 text-sm text-[#525252]">{hackathon.tagline}</p>
        {hackathon.endsAt && Number.isFinite(endsAtMs) && (
          <p className="mt-2 font-mono text-xs text-[#525252]">
            Deadline (UTC): {new Date(endsAtMs).toUTCString()}
          </p>
        )}
      </div>

      {submissionsClosed && (
        <div className="rounded-md border border-[#ff4800] bg-[#fff4ed] p-4 text-xs text-[#0a0a0a]">
          <span className="font-semibold text-[#ff4800]">
            Submissions are currently closed.
          </span>{" "}
          {endTimeMissing
            ? "The organizer has not set the hackathon end time yet."
            : hackathonEnded
              ? "The submission deadline for this hackathon has passed."
              : "This hackathon has moved to final results."}
        </div>
      )}

      {needsAccount && !submissionsClosed && (
        <div className="flex flex-col gap-3 rounded-md border border-[#ff5400] bg-[#fff4ed] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-[#0a0a0a]">
            <p className="font-semibold">Sign in to submit your project</p>
            <p className="mt-0.5 text-[#525252]">
              Create a free participant account or sign in—you&apos;ll be
              brought right back to {hackathon.title}.
            </p>
          </div>
          <Link
            href={loginHref}
            className="shrink-0 rounded-md bg-[#ff5400] px-4 py-2 text-center text-xs font-semibold text-white transition hover:bg-[#ff4800]"
          >
            Sign in / Register
          </Link>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-8">
        <section className="space-y-5 rounded-md border border-[#e5e5e5] bg-white p-6">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#0a0a0a]">
            Project & Team
          </h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#0a0a0a]">
                Project Title <span className="text-[#ff4800]">*</span>
              </label>
              <input
                type="text"
                required
                value={projectTitle}
                onChange={(e) => setProjectTitle(e.target.value)}
                placeholder="PulseGrid"
                className={inputCls}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#0a0a0a]">
                Team Name{" "}
                {req.standardInfo === "required" && (
                  <span className="text-[#ff4800]">*</span>
                )}
              </label>
              <input
                type="text"
                required={req.standardInfo === "required"}
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="VoltCraft"
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#0a0a0a]">
              Tagline{" "}
              {req.standardInfo === "required" && (
                <span className="text-[#ff4800]">*</span>
              )}
            </label>
            <input
              type="text"
              required={req.standardInfo === "required"}
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="One-sentence summary"
              className={inputCls}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-[#0a0a0a]">
                Team Members{" "}
                {req.standardInfo === "required" && (
                  <span className="text-[#ff4800]">*</span>
                )}
              </label>
              <button
                type="button"
                onClick={() =>
                  setRoster((prev) => [...prev, { name: "", email: "" }])
                }
                className="text-xs font-semibold text-[#ff5400] hover:underline"
              >
                + Add member
              </button>
            </div>
            {roster.map((member, idx) => (
              <div key={idx} className="grid gap-2 sm:grid-cols-12">
                <input
                  type="text"
                  required={req.standardInfo === "required" && idx === 0}
                  value={member.name}
                  onChange={(e) => {
                    const next = [...roster];
                    next[idx] = { ...member, name: e.target.value };
                    setRoster(next);
                  }}
                  placeholder="Name"
                  className={`${inputCls} sm:col-span-5`}
                />
                <input
                  type="email"
                  value={member.email}
                  onChange={(e) => {
                    const next = [...roster];
                    next[idx] = { ...member, email: e.target.value };
                    setRoster(next);
                  }}
                  placeholder="Email (private)"
                  className={`${inputCls} sm:col-span-6`}
                />
                <button
                  type="button"
                  disabled={roster.length <= 1}
                  onClick={() =>
                    setRoster((prev) => prev.filter((_, i) => i !== idx))
                  }
                  className="rounded-md border border-[#e5e5e5] px-2 py-2 text-xs text-[#525252] hover:border-[#ff4800] hover:text-[#ff4800] disabled:opacity-30 sm:col-span-1"
                >
                  ×
                </button>
              </div>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#0a0a0a]">
                Contact Email <span className="text-[#ff4800]">*</span>
              </label>
              <input
                type="email"
                required
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="lead@example.com"
                className={inputCls}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#0a0a0a]">
                Tech Stack (comma-separated)
              </label>
              <input
                type="text"
                value={builtWithText}
                onChange={(e) => setBuiltWithText(e.target.value)}
                placeholder="Next.js, TypeScript, Postgres"
                className={inputCls}
              />
            </div>
          </div>

          {hackathon.platformConfig.enabled && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#0a0a0a]">
                {hackathon.platformConfig.label}{" "}
                {hackathon.platformConfig.required ? (
                  <span className="text-[#ff4800]">*</span>
                ) : (
                  <span className="text-[#525252]">(Optional)</span>
                )}
              </label>
              <select
                required={hackathon.platformConfig.required}
                value={platformSelected}
                onChange={(e) => setPlatformSelected(e.target.value)}
                className={inputCls}
              >
                {!hackathon.platformConfig.required && (
                  <option value="">None / Not applicable</option>
                )}
                {hackathon.platformConfig.options.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          )}
        </section>

        {hackathon.briefUrl && <a className="block text-sm text-[#c43d00] underline" href={hackathon.briefUrl} target="_blank" rel="noreferrer">Read the main challenge brief</a>}
        {(hackathon.challenges ?? []).length > 0 && (
          <section className="space-y-3 rounded-md border border-[#e5e5e5] bg-white p-6">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#0a0a0a]">
                Challenges
              </h2>
              <p className="mt-1 text-xs text-[#525252]">
                Optional. Select every challenge you want this project judged
                for. All projects also compete overall.
              </p>
            </div>
            {(hackathon.challenges ?? []).map((c) => (
              <label
                key={c.id}
                className="flex cursor-pointer items-start gap-3 rounded-md border border-[#e5e5e5] p-3 hover:border-[#ff5400]"
              >
                <input
                  type="checkbox"
                  checked={challengeIds.includes(c.id)}
                  onChange={(e) =>
                    setChallengeIds((prev) =>
                      e.target.checked
                        ? [...prev, c.id]
                        : prev.filter((x) => x !== c.id)
                    )
                  }
                  className="mt-1 accent-[#ff5400]"
                />
                <span className="space-y-1">
                  <span className="block text-sm font-semibold text-[#0a0a0a]">
                    {c.name}
                  </span>
                  {c.description && (
                    <span className="block text-xs text-[#525252]">
                      {c.description}
                    </span>
                  )}
                  {c.briefUrl && <a className="block text-sm text-[#c43d00] underline" href={c.briefUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>Read challenge brief</a>}
                  {c.prize && (
                    <span className="block text-xs font-medium text-[#ff5400]">
                      Prize: {c.prize}
                    </span>
                  )}
                  {c.criteria.length > 0 && (
                    <span className="block text-[11px] text-[#525252]">
                      Judged on:{" "}
                      {c.criteria
                        .map((x) => `${x.name} ${x.weight}%`)
                        .join(" • ")}
                    </span>
                  )}
                </span>
              </label>
            ))}
          </section>
        )}

        <section className="space-y-5 rounded-md border border-[#e5e5e5] bg-white p-6">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#0a0a0a]">
            Artifacts & Write-Up
          </h2>

          {req.codeRepo !== "disabled" && (
            <fieldset>
              <legend className="mb-1.5 block text-xs font-medium text-[#0a0a0a]">
                Source Code{" "}
                {req.codeRepo === "required" && (
                  <span className="text-[#ff4800]">*</span>
                )}
              </legend>
              <div className="mb-2 flex gap-2">
                {(["zip", "github"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={codeMode === mode}
                    onClick={() => setCodeMode(mode)}
                    className={`rounded-md border px-3 py-1.5 text-xs font-semibold ${
                      codeMode === mode
                        ? "border-[#ff5400] bg-[#fff4ed] text-[#ff4800]"
                        : "border-[#e5e5e5] text-[#525252]"
                    }`}
                  >
                    {mode === "zip" ? "Upload .zip" : "Public GitHub link"}
                  </button>
                ))}
              </div>
              {/* Both stay mounted so switching tabs keeps the chosen file. */}
              <div hidden={codeMode !== "zip"}>
                <FileInput
                  kind="code"
                  label="Code .zip file"
                  files={codeZip ? [codeZip] : []}
                  required={req.codeRepo === "required" && codeMode === "zip"}
                  onFiles={(files) => setCodeZip(files[0] ?? null)}
                />
              </div>
              {codeMode === "github" && (
                <input
                  type="url"
                  aria-label="Public GitHub repository link"
                  required={req.codeRepo === "required"}
                  value={codeRepoUrl}
                  onChange={(e) => setCodeRepoUrl(e.target.value)}
                  placeholder="https://github.com/owner/repo"
                  className={inputCls}
                />
              )}
            </fieldset>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            {req.demoVideo !== "disabled" && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#0a0a0a]">
                  Demo Video{" "}
                  {req.demoVideo === "required" && (
                    <span className="text-[#ff4800]">*</span>
                  )}
                </label>
                <FileInput
                  kind="video"
                  label="Demo video file"
                  files={videoFile ? [videoFile] : []}
                  required={req.demoVideo === "required"}
                  onFiles={(files) => setVideoFile(files[0] ?? null)}
                />
              </div>
            )}
          </div>

          {req.presentation !== "disabled" && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#0a0a0a]">
                Presentation / Slides{" "}
                {req.presentation === "required" && (
                  <span className="text-[#ff4800]">*</span>
                )}
              </label>
              <FileInput
                kind="presentation"
                label="Presentation file"
                  files={slidesFile ? [slidesFile] : []}
                required={req.presentation === "required"}
                onFiles={(files) => setSlidesFile(files[0] ?? null)}
              />
            </div>
          )}

          {req.photos !== "disabled" && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#0a0a0a]">
                Photos (up to {MAX_PHOTOS}){" "}
                {req.photos === "required" && (
                  <span className="text-[#ff4800]">*</span>
                )}
              </label>
              <FileInput
                kind="photo"
                label="Project photos"
                  files={photoFiles}
                multiple
                required={req.photos === "required"}
                onFiles={setPhotoFiles}
              />
            </div>
          )}

          {req.markdownBlurb !== "disabled" && (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-[#0a0a0a]">
                  Markdown Blurb{" "}
                  {req.markdownBlurb === "required" && (
                    <span className="text-[#ff4800]">*</span>
                  )}
                </label>
                <button
                  type="button"
                  onClick={() => setPreviewMd((v) => !v)}
                  className="text-xs font-semibold text-[#ff5400] hover:underline"
                >
                  {previewMd ? "Edit" : "Preview"}
                </button>
              </div>
              {previewMd ? (
                <div className="min-h-40 rounded-md border border-[#e5e5e5] bg-[#fafafa] p-4">
                  <MarkdownView content={markdownBlurb} />
                </div>
              ) : (
                <textarea
                  rows={6}
                  required={req.markdownBlurb === "required"}
                  value={markdownBlurb}
                  onChange={(e) => setMarkdownBlurb(e.target.value)}
                  className={`${inputCls} font-mono text-xs`}
                />
              )}
            </div>
          )}
        </section>

        {(hackathon.customFields ?? []).length > 0 && (
          <section className="space-y-5 rounded-md border border-[#e5e5e5] bg-white p-6">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#0a0a0a]">
              Additional Organizer Questions
            </h2>
            {(hackathon.customFields ?? []).map((cf) => (
              <div key={cf.id}>
                {cf.type === "checkbox" ? (
                  <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-[#0a0a0a]">
                    <input
                      type="checkbox"
                      required={cf.required}
                      checked={customResponses[cf.id] === true}
                      onChange={(e) =>
                        setCustomResponses((prev) => ({
                          ...prev,
                          [cf.id]: e.target.checked,
                        }))
                      }
                      className="h-4 w-4 accent-[#ff5400]"
                    />
                    <span>
                      {cf.label}{" "}
                      {cf.required && <span className="text-[#ff4800]">*</span>}
                    </span>
                  </label>
                ) : (
                  <>
                    <label className="mb-1.5 block text-xs font-medium text-[#0a0a0a]">
                      {cf.label}{" "}
                      {cf.required && <span className="text-[#ff4800]">*</span>}
                    </label>
                    {cf.type === "long_text" ? (
                      <textarea
                        rows={3}
                        required={cf.required}
                        value={String(customResponses[cf.id] ?? "")}
                        onChange={(e) =>
                          setCustomResponses((prev) => ({
                            ...prev,
                            [cf.id]: e.target.value,
                          }))
                        }
                        className={inputCls}
                      />
                    ) : cf.type === "select" ? (
                      <select
                        required={cf.required}
                        value={String(customResponses[cf.id] ?? "")}
                        onChange={(e) =>
                          setCustomResponses((prev) => ({
                            ...prev,
                            [cf.id]: e.target.value,
                          }))
                        }
                        className={inputCls}
                      >
                        <option value="">Select an option...</option>
                        {(cf.options ?? []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={
                          cf.type === "number"
                            ? "number"
                            : cf.type === "url"
                              ? "url"
                              : "text"
                        }
                        required={cf.required}
                        value={String(customResponses[cf.id] ?? "")}
                        onChange={(e) =>
                          setCustomResponses((prev) => ({
                            ...prev,
                            [cf.id]: e.target.value,
                          }))
                        }
                        className={inputCls}
                      />
                    )}
                  </>
                )}
              </div>
            ))}
          </section>
        )}

        <label className="flex items-start gap-3 text-xs"><input type="checkbox" checked={publicDisplay} onChange={(e) => setPublicDisplay(e.target.checked)} /> Show this project in the public gallery.</label>
        <label className="flex items-start gap-3 text-xs"><input type="checkbox" checked={retainAfterEvent} onChange={(e) => setRetainAfterEvent(e.target.checked)} /> Keep this team submission after the 24-hour deletion period. Contact the organizer to change this choice.</label>
        <label className="flex cursor-pointer items-start gap-3 rounded-md border border-[#e5e5e5] bg-[#fafafa] p-4 text-xs text-[#525252]">
          <input
            type="checkbox"
            checked={dataConsentAccepted}
            onChange={(e) => setDataConsentAccepted(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[#ff5400]"
          />
          <span>
            I agree to the processing described in the <Link href="/privacy" className="underline">privacy notice</Link>. AI services may process submission content for judging. Please share the notice with team members before providing their information; do not include sensitive personal information.
          </span>
        </label>

        {error && (
          <div className="rounded-md border border-[#ff4800] bg-[#fff4ed] p-3 text-xs text-[#ff4800]">
            {error}
          </div>
        )}

        {!needsAccount && !submissionsClosed && (
          <div className="space-y-1">
            <button
              type="button"
              disabled={savingDraft || submitting}
              onClick={handleSaveDraft}
              className="rounded-md border border-[#e5e5e5] bg-white px-5 py-3 text-xs font-semibold disabled:opacity-50"
            >
              {savingDraft ? "Saving?" : "Save Draft"}
            </button>
            <p role="status" className="text-xs text-[#525252]">
              {draftMessage || "Drafts stay in this browser until you submit."}
            </p>
          </div>
        )}
        <button
          type="submit"
          disabled={savingDraft || submitting || submissionsClosed || needsAccount}
          className="w-full rounded-md bg-[#ff5400] px-5 py-3 text-xs font-semibold text-white transition hover:bg-[#ff4800] disabled:opacity-50"
        >
          {submitting
            ? (progress ?? "Submitting...")
            : needsAccount
              ? "Sign in above to submit"
              : submissionsClosed
                ? "Submissions Closed"
                : "Submit Project & Continue →"}
        </button>
      </form>
    </div>
  );
}
