"use client";

import Link from "next/link";
import { eventHref } from "@/components/HackathonPicker";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { MarkdownView } from "@/components/MarkdownView";
import { getEnteredChallenges } from "@/lib/challenges";
import { uploadIdFromRef } from "@/lib/upload-rules";
import type { HackathonConfig, PublicSubmission } from "@/lib/types";

type SubmissionHackathon = Pick<HackathonConfig,
  "stage" | "judgingMode" | "aiCapabilities" | "customFields" | "challenges" | "winnersAnnounced">;

export default function SubmissionDetailPage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse bg-[#fafafa]" />}>
      <SubmissionDetailContent />
    </Suspense>
  );
}

function SubmissionDetailContent() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params.id;
  const view = useSearchParams().get("view");
  const fromGallery = view === "gallery";

  const [hackathon, setHackathon] = useState<SubmissionHackathon | null>(null);
  const [submission, setSubmission] = useState<PublicSubmission | null>(null);
  const [overallWinner, setOverallWinner] = useState(false);
  const [canRunInterview, setCanRunInterview] = useState(false);
  const [canEditPrivacy, setCanEditPrivacy] = useState(false);
  const [canEraseSubmission, setCanEraseSubmission] = useState(false);
  const [erasureError, setErasureError] = useState("");
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [voiceStatus, setVoiceStatus] = useState("");
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [listeningId, setListeningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const generationAttempted = useRef<string | null>(null);
  const currentSpeech = useRef(0);
  const interviewEnabled = hackathon?.judgingMode !== "human_only" &&
    hackathon?.aiCapabilities.qaInterview === true;
  const interviewOpen = interviewEnabled && hackathon?.stage !== "completed";
  const initialReviewPending = !!submission && !!hackathon &&
    hackathon.judgingMode !== "human_only" && hackathon.stage !== "completed" &&
    !submission.interview.aiEvaluation && canRunInterview;

  useEffect(() => {
    let active = true;
    let openingJudging = false;
    fetch(`/api/submissions/${id}${fromGallery ? "?scope=gallery" : ""}`)
      .then((response) => response.json())
      .then((data) => {
        if (!active) return;
        if (view !== "manage" && data.canEraseSubmission && data.submission) {
          openingJudging = true;
          const query = new URLSearchParams({ event: data.submission.hackathonId, project: id });
          router.replace(`/judge?${query}`);
          return;
        }
        setHackathon(data.hackathon ?? null);
        setCanRunInterview(data.canRunInterview === true);
        setOverallWinner(data.overallWinner === true);
        setCanEditPrivacy(data.canEditPrivacy === true);
        setCanEraseSubmission(data.canEraseSubmission === true);
        setSubmission(data.submission ?? null);
        if (data.submission) {
          setAnswers(Object.fromEntries(
            data.submission.interview.questions.map((q: PublicSubmission["interview"]["questions"][number]) =>
              [q.id, q.answer]
            )
          ));
        }
      })
      .catch(() => { if (active) setSubmission(null); })
      .finally(() => { if (active && !openingJudging) setLoading(false); });
    return () => { active = false; };
  }, [fromGallery, id, router, view]);

  const reviewStatus = submission?.interview.status;
  const [expiredReview, setExpiredReview] = useState<string | null>(null);
  const reviewKey = `${id}:${reviewStatus === "completed" ? "interview" : "submission"}`;
  const reviewWaitExpired = expiredReview === reviewKey;
  useEffect(() => {
    if (!initialReviewPending || reviewWaitExpired) return;
    let active = true;
    const poll = async () => {
      try {
        const response = await fetch(`/api/submissions/${id}`);
        const data = await response.json();
        if (active && data.submission?.interview.aiEvaluation &&
            (data.submission.interview.status === "completed") === (reviewStatus === "completed")) {
          setSubmission((current) => current?.interview.aiEvaluation || !current ? current : {
            ...current,
            interview: { ...current.interview, aiEvaluation: data.submission.interview.aiEvaluation },
          });
        }
      } catch {
        // Try again on the next interval.
      }
    };
    const interval = window.setInterval(poll, 4000);
    const timeout = window.setTimeout(() => {
      window.clearInterval(interval);
      setExpiredReview(reviewKey);
    }, 120_000);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.clearTimeout(timeout);
    };
  }, [id, initialReviewPending, reviewKey, reviewStatus, reviewWaitExpired]);

  useEffect(() => () => {
    currentSpeech.current++;
    audioRef.current?.pause();
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    recognitionRef.current?.stop();
  }, []);

  async function eraseSubmission() {
    if (!window.confirm("Permanently delete this team submission, its interview and scores from Judgr?")) return;
    setErasureError("");
    try {
      const response = await fetch(`/api/submissions/${id}`, { method: "DELETE" });
      if (!response.ok) throw new Error();
      router.replace("/organizer");
    } catch {
      setErasureError("Could not delete the submission. Refresh and check whether it still exists before retrying.");
    }
  }

  async function savePrivacy(publicDisplay: boolean, retainAfterEvent: boolean) {
    setError(null);
    const response = await fetch(`/api/submissions/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ publicDisplay, retainAfterEvent }) });
    const data = await response.json();
    if (response.ok) setSubmission(data.submission);
    else setError(data.error || "Could not save privacy choices");
  }

  const handleGenerateQuestions = useCallback(async () => {
    setError(null);
    setGenerating(true);
    try {
      const res = await fetch(`/api/submissions/${id}/interview`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to generate questions");
        return;
      }
      setSubmission((current) => current?.interview.aiEvaluation && data.submission &&
          !data.submission.interview.aiEvaluation
        ? { ...data.submission, interview: { ...data.submission.interview, aiEvaluation: current.interview.aiEvaluation } }
        : data.submission);
    } catch {
      setError("Network error generating questions");
    } finally {
      setGenerating(false);
    }
  }, [id]);

  const questionCount = submission?.interview.questions.length;
  useEffect(() => {
    if (!canRunInterview || !interviewOpen || questionCount !== 0 || generationAttempted.current === id) return;
    generationAttempted.current = id;
    void handleGenerateQuestions();
  }, [canRunInterview, interviewOpen, questionCount, id, handleGenerateQuestions]);

  async function speakQuestion(qId: string, text: string) {
    setError(null);
    const requestId = ++currentSpeech.current;
    setVoiceStatus("Loading question audio");
    setSpeakingId(qId);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    audioUrlRef.current = null;
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }

    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submissionId: id, questionId: qId }),
      });
      if (res.ok) {
        const blob = await res.blob();
        if (requestId !== currentSpeech.current) return;
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audioRef.current = audio;
        audioUrlRef.current = url;
        audio.onended = () => {
          if (requestId === currentSpeech.current) setSpeakingId(null);
          URL.revokeObjectURL(url);
        };
        await audio.play();
        if (requestId === currentSpeech.current) setVoiceStatus("ElevenLabs voice");
        return;
      }
    } catch {
      // Fallback to browser speechSynthesis
    }

    if (requestId !== currentSpeech.current) return;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      const utterance = new SpeechSynthesisUtterance(text);
      const stopSpeaking = () => { if (requestId === currentSpeech.current) setSpeakingId(null); };
      utterance.onend = stopSpeaking;
      utterance.onerror = () => {
        if (requestId !== currentSpeech.current) return;
        stopSpeaking();
        setError("Question audio could not play. Try playing the question again.");
      };
      setVoiceStatus("Browser voice fallback");
      window.speechSynthesis.speak(utterance);
    } else {
      setSpeakingId(null);
      setError("Question audio is unavailable in this browser.");
    }
  }

  function toggleVoiceAnswer(qId: string) {
    if (listeningId === qId) {
      recognitionRef.current?.stop();
      return;
    }
    if (recognitionRef.current) return;
    setError(null);
    currentSpeech.current++;
    audioRef.current?.pause();
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setSpeakingId(null);
    type VoiceRecognition = {
    lang: string;
    continuous: boolean;
    interimResults: boolean;
    onresult: (e: {
      resultIndex: number;
      results: {
        length: number;
        [i: number]: { isFinal: boolean; [j: number]: { transcript: string } };
      };
    }) => void;
    onend: () => void;
    start: () => void;
    stop: () => void;
      onerror: (e: { error: string }) => void;
    };
    const win = window as unknown as {
      SpeechRecognition?: new () => VoiceRecognition;
      webkitSpeechRecognition?: new () => VoiceRecognition;
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      setError("Speech recognition is unavailable in this browser. Type your answer below.");
      return;
    }
    const recognition = new Rec();
    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = false;
    setListeningId(qId);
    recognition.onresult = (event) => {
      if (recognitionRef.current !== recognition) return;
      let added = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          added += `${event.results[i][0].transcript} `;
        }
      }
      if (added.trim()) {
        setAnswers((prev) => ({
          ...prev,
          [qId]: [prev[qId], added.trim()].filter(Boolean).join(" ").slice(0, 4000),
        }));
      }
    };
    const finishRecording = () => {
      recognitionRef.current = null;
      setListeningId(null);
    };
    recognition.onend = finishRecording;
    recognition.onerror = ({ error }) => {
      setError(error === "not-allowed"
        ? "Allow microphone access to record your answer."
        : "Could not transcribe your answer. Try recording again.");
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      finishRecording();
      setError("Could not start recording. Check your microphone and try again.");
    }
  }

  async function handleSubmitAnswers(e?: React.FormEvent) {
    e?.preventDefault();
    if (!submission) return;
    setError(null);
    setEvaluating(true);
    try {
      const payload = {
        answers: submission.interview.questions.map((q) => ({
          id: q.id,
          answer: q.answer || answers[q.id] || "",
        })),
      };
      const res = await fetch(`/api/submissions/${id}/interview`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to evaluate interview");
        return;
      }
      setSubmission(data.submission);
      setExpiredReview(null);
    } catch {
      setError("Network error submitting answers");
    } finally {
      setEvaluating(false);
    }
  }

  if (loading) return <div className="h-64 animate-pulse bg-[#fafafa]" />;
  if (!submission) {
    return (
      <div className="rounded-md border border-[#e5e5e5] bg-white p-8 text-center text-sm text-[#525252]">
        Submission not found.
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      {fromGallery && <Link href={eventHref("/gallery", submission.hackathonId)} className="text-sm font-semibold underline">Back to Gallery</Link>}
      {canEraseSubmission && (
        <section className="rounded-md border p-4 text-sm">
          <button type="button" onClick={eraseSubmission} className="font-semibold text-red-700 underline">Permanently delete submission</button>
          {erasureError && <p role="alert">{erasureError}</p>}
        </section>
      )}
      {canEditPrivacy && <section className="space-y-3 rounded-md border border-[#e5e5e5] bg-white p-6 text-sm">
        <h2 className="font-bold">Team privacy choices</h2>
        <label className="flex gap-2"><input type="checkbox" checked={submission.publicDisplay === true} onChange={(e) => savePrivacy(e.target.checked, submission.retainAfterEvent === true)} /> Display this submission publicly</label>
        <label className="flex gap-2"><input type="checkbox" checked={submission.retainAfterEvent === true} onChange={(e) => savePrivacy(submission.publicDisplay === true, e.target.checked)} /> Keep this submission after the 24-hour deletion period</label>
      </section>}
      {/* 01 Project Details */}
      <section className="rounded-md border border-[#e5e5e5] bg-white p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold text-[#ff5400]">
                01 / SUBMISSION
              </span>
              {submission.platformSelected && (
                <span className="rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-[11px] font-medium text-[#0a0a0a]">
                  {submission.platformSelected}
                </span>
              )}
              {hackathon &&
                getEnteredChallenges(submission, hackathon).map((c) => {
                  const award = hackathon.winnersAnnounced
                    ? submission.challengeAwards?.[c.id]
                    : undefined;
                  return (
                    <span
                      key={c.id}
                      className={`rounded-md px-2 py-0.5 text-[11px] ${
                        award
                          ? "bg-[#ffaa00] font-bold text-[#0a0a0a]"
                          : "bg-[#fff4ed] font-medium text-[#0a0a0a]"
                      }`}
                    >
                      {award ? `${c.name}: ${award}` : c.name}
                    </span>
                  );
                })}
            </div>
            {overallWinner && (
              <span className="inline-block rounded-md bg-[#ffaa00] px-2 py-0.5 text-xs font-semibold text-[#0a0a0a]">
                Overall Winner
              </span>
            )}
            <h1 className="mt-2 text-2xl font-extrabold tracking-[-0.03em] text-[#0a0a0a]">
              {submission.projectTitle}
            </h1>
            <p className="mt-1 text-sm text-[#525252]">{submission.tagline}</p>
            <p className="mt-2 text-xs text-[#525252]">
              {submission.teamName}
              {submission.teamMembers.length > 0 &&
                ` • ${submission.teamMembers.join(", ")}`}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {submission.codeRepoUrl && (
              <a
                href={submission.codeRepoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-md border border-[#e5e5e5] px-3 py-1.5 text-xs font-medium text-[#0a0a0a] hover:border-[#ff5400]"
              >
                {uploadIdFromRef(submission.codeRepoUrl) ? "Code (.zip)" : "Code"}
              </a>
            )}
            {submission.demoVideoUrl && !uploadIdFromRef(submission.demoVideoUrl) && (
              <a
                href={submission.demoVideoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-md border border-[#e5e5e5] px-3 py-1.5 text-xs font-medium text-[#0a0a0a] hover:border-[#ff5400]"
              >
                Video
              </a>
            )}
            {submission.presentationUrl && (
              <a
                href={submission.presentationUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-md border border-[#e5e5e5] px-3 py-1.5 text-xs font-medium text-[#0a0a0a] hover:border-[#ff5400]"
              >
                Slides
              </a>
            )}
          </div>
        </div>

        {uploadIdFromRef(submission.demoVideoUrl) && (
          <video
            src={submission.demoVideoUrl!}
            controls
            preload="metadata"
            className="mt-6 w-full rounded-md border border-[#e5e5e5] bg-black"
          />
        )}

        {submission.photoUrls && submission.photoUrls.length > 0 && (
          <div className="mt-6 grid gap-3 border-t border-[#e5e5e5] pt-5 sm:grid-cols-3">
            {submission.photoUrls.map((url, idx) => (
              <a
                key={idx}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="block overflow-hidden rounded-md border border-[#e5e5e5]"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt={`${submission.projectTitle} ${idx + 1}`}
                  className="h-36 w-full object-cover"
                />
              </a>
            ))}
          </div>
        )}

        {submission.markdownBlurb && (
          <div className="mt-6 border-t border-[#e5e5e5] pt-5">
            <MarkdownView content={submission.markdownBlurb} />
          </div>
        )}

        {(hackathon?.customFields ?? []).length > 0 &&
          submission.customFieldResponses && (
            <div className="mt-6 divide-y divide-[#e5e5e5] border-t border-[#e5e5e5] pt-4 text-xs">
              {(hackathon?.customFields ?? []).map((cf) => {
                const val = submission.customFieldResponses?.[cf.id];
                return (
                  <div
                    key={cf.id}
                    className="flex flex-col justify-between gap-1 py-2.5 sm:flex-row"
                  >
                    <span className="font-medium text-[#525252]">
                      {cf.label}
                    </span>
                    <span className="font-semibold text-[#0a0a0a]">
                      {typeof val === "boolean"
                        ? val
                          ? "Yes"
                          : "No"
                        : val || "—"}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
      </section>

      {initialReviewPending && (
        <div className="text-sm text-neutral-600">
          <p role="status">
            {reviewWaitExpired ? "The AI review is still unavailable." : "AI review starts automatically. Results will appear here when ready."}
          </p>
          {reviewWaitExpired && interviewOpen && reviewStatus === "completed" && (
            <button type="button" className="mt-2 underline" disabled={evaluating} onClick={() => void handleSubmitAnswers()}>
              Retry AI review
            </button>
          )}
        </div>
      )}
      {((interviewOpen && canRunInterview) || submission.interview.aiEvaluation) && (
        <section className="rounded-md border border-[#27272a] bg-[#09090b] p-6 text-white">
          {interviewOpen && canRunInterview && (
            <>
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-[#27272a] pb-4">
                <div>
                  <h2 className="text-lg font-bold tracking-tight text-white">AI Q&A</h2>
                  <p className="mt-1 text-sm text-neutral-300">
                    Play each question and record your answer. ElevenLabs may read questions aloud, and your browser transcribes your answers.
                  </p>
                </div>
              </div>

        {/* Centered #FF5400 Geometric Audio Pulse when speaking */}
        {speakingId && (
          <div className="mb-6 flex flex-col items-center justify-center rounded-md border border-[#27272a] bg-[#121215] py-5">
            <div className="flex items-end gap-1.5">
              {[14, 28, 20, 36, 24, 32, 16].map((h, i) => (
                <span
                  key={i}
                  style={{ height: `${h}px` }}
                  className="w-1.5 animate-pulse bg-[#ff7900]"
                />
              ))}
            </div>
            <span className="mt-2 font-mono text-[11px] uppercase tracking-wider text-[#ff5400]">
              {voiceStatus}
            </span>
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-md border border-[#ff4800] bg-[#121215] p-3 text-xs text-[#ff4800]">
            {error}
          </div>
        )}

        {submission.interview.questions.length === 0 ? (
          <div className="rounded-md border border-[#27272a] bg-[#121215] p-8 text-center">
            <p role="status" className="text-sm text-neutral-300">
              {generating || !error ? "Preparing questions from your submission and rubric?" : "Questions could not be prepared."}
            </p>
            {error && !generating && (
              <button type="button" onClick={handleGenerateQuestions} className="mt-3 text-sm text-[#ff7900] underline">
                Retry
              </button>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmitAnswers} className="space-y-5">
            {submission.interview.questions.map((q, idx) => (
              <div
                key={q.id}
                className="rounded-md border border-[#27272a] bg-[#121215] p-4"
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold uppercase text-[#ff7900]">
                    Q{idx + 1} • {q.criterionFocus}
                  </span>
                    <button
                      type="button"
                      disabled={listeningId !== null || evaluating}
                      onClick={() => void speakQuestion(q.id, q.question)}
                      className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
                        speakingId === q.id
                          ? "bg-[#ff5400] text-white"
                          : "border border-[#27272a] bg-[#09090b] text-neutral-200 hover:border-[#ff5400]"
                      }`}
                    >
                      {speakingId === q.id ? "Speaking..." : "Play Question"}
                    </button>
                </div>

                <p className="mb-3 text-sm font-medium text-white">
                  {q.question}
                </p>

                {submission.interview.status === "completed" ? (
                  <div className="rounded-md border border-[#27272a] bg-[#09090b] p-3 text-sm text-neutral-300">
                    {q.answer}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <label htmlFor={`answer-${q.id}`} className="text-xs text-neutral-300">Your answer</label>
                    <textarea id={`answer-${q.id}`} rows={3} value={answers[q.id] ?? ""}
                      placeholder="Record an answer or type here. You can correct the transcript before submitting."
                      disabled={evaluating || listeningId !== null}
                      className="w-full rounded-md border border-[#404040] bg-[#09090b] p-3 text-sm text-white"
                      onChange={(event) => { const answer = event.target.value; setAnswers((prev) => ({ ...prev, [q.id]: answer })); }} />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={evaluating || (listeningId !== null && listeningId !== q.id)}
                        onClick={() => toggleVoiceAnswer(q.id)}
                        className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                          listeningId === q.id
                            ? "bg-[#ff4800] text-white"
                            : "border border-[#27272a] bg-[#09090b] text-neutral-200 hover:border-[#ff5400]"
                        }`}
                      >
                        {listeningId === q.id
                          ? "Stop Recording"
                          : answers[q.id]
                            ? "Record More"
                            : "Record Voice Answer"}
                      </button>
                      {answers[q.id] && (
                        <button
                          type="button"
                          disabled={listeningId !== null || evaluating}
                          onClick={() =>
                            setAnswers((prev) => ({ ...prev, [q.id]: "" }))
                          }
                          className="text-xs text-neutral-400 hover:text-white"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}

            {submission.interview.status !== "completed" && (
              <button
                type="submit"
                disabled={evaluating || listeningId !== null || submission.interview.questions.some(
                  (q) => (answers[q.id] ?? "").trim().length < 5,
                )}
                className="w-full rounded-md bg-[#ff5400] px-5 py-3 text-xs font-semibold text-white transition hover:bg-[#ff4800] disabled:opacity-50"
              >
                {evaluating ? "Evaluating..." : "Submit Answers"}
              </button>
            )}
          </form>
        )}
            </>
          )}

        {submission.interview.aiEvaluation && (
          <div className="mt-6 border-t border-[#27272a] pt-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold uppercase tracking-wider text-white">
                  {hackathon?.judgingMode === "ai_summary" ? "Project summary" : "AI Weighted Evaluation"}
                </h3>
                {submission.interview.aiEvaluation.modelUsed && (
                  <span className="rounded-md border border-[#27272a] bg-[#121215] px-2 py-0.5 font-mono text-[10px] text-neutral-400">
                    {submission.interview.aiEvaluation.modelUsed}
                  </span>
                )}
              </div>
              <span className="rounded-md bg-[#ffaa00] px-3 py-1 font-mono text-sm font-bold tabular-nums text-[#0a0a0a]">
                {hackathon?.judgingMode === "ai_summary" ? "Human-scored" : `${submission.interview.aiEvaluation.overallScore} / 100`}
              </span>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-neutral-200">
              {submission.interview.aiEvaluation.summary}
            </p>
            {submission.interview.aiEvaluation.codeSummary && (
              <div className="mt-4 rounded-md border border-[#27272a] bg-[#121215] p-4">
                <h4 className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#ff7900]">
                  Code & Architecture Summary
                </h4>
                <p className="mt-1.5 text-xs leading-relaxed text-neutral-300">
                  {submission.interview.aiEvaluation.codeSummary}
                </p>
              </div>
            )}
            {(submission.interview.aiEvaluation.strengths?.length ||
              submission.interview.aiEvaluation.concerns?.length) && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {submission.interview.aiEvaluation.strengths &&
                  submission.interview.aiEvaluation.strengths.length > 0 && (
                    <div className="rounded-md border border-[#27272a] bg-[#121215] p-3.5">
                      <h4 className="font-mono text-[11px] font-bold uppercase tracking-wider text-white">
                        Key Strengths
                      </h4>
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-neutral-300">
                        {submission.interview.aiEvaluation.strengths.map(
                          (item, i) => (
                            <li key={i}>{item}</li>
                          )
                        )}
                      </ul>
                    </div>
                  )}
                {submission.interview.aiEvaluation.concerns &&
                  submission.interview.aiEvaluation.concerns.length > 0 && (
                    <div className="rounded-md border border-[#27272a] bg-[#121215] p-3.5">
                      <h4 className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#ff7900]">
                        Risks & Areas to Verify
                      </h4>
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-neutral-300">
                        {submission.interview.aiEvaluation.concerns.map(
                          (item, i) => (
                            <li key={i}>{item}</li>
                          )
                        )}
                      </ul>
                    </div>
                  )}
              </div>
            )}
            {submission.interview.aiEvaluation.scannedArtifacts?.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {submission.interview.aiEvaluation.scannedArtifacts.map((a) => (
                  <span
                    key={a}
                    className="rounded-md border border-[#27272a] bg-[#121215] px-2 py-0.5 font-mono text-[10px] text-[#ff7900]"
                  >
                    {a}
                  </span>
                ))}
              </div>
            )}
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {submission.interview.aiEvaluation.criterionScores.map((cs) => (
                <div
                  key={cs.criterionId}
                  className="rounded-md border border-[#27272a] bg-[#121215] p-3"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">
                      {hackathon?.challenges?.find((c) =>
                        c.criteria.some((x) => x.id === cs.criterionId)
                      )?.name.concat(": ")}
                      {cs.criterionName} ({cs.weight}%)
                    </span>
                    <span className="font-mono font-bold tabular-nums text-[#ffaa00]">
                      {cs.score}/10
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-neutral-400">{cs.rationale}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
      )}
    </div>
  );
}
