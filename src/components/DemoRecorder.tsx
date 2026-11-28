"use client";
import { useEffect, useRef, useState } from "react";
import { UPLOAD_CHUNK_BYTES, uploadRef } from "@/lib/upload-rules";
import type { DemoRecording } from "@/lib/types";

type Recording = Omit<DemoRecording, "recordedBy">;
export function DemoRecorder({ projectId, open }: { projectId: string; open: boolean }) {
  const url = `/api/submissions/${encodeURIComponent(projectId)}/recordings`;
  const [items, setItems] = useState<Recording[]>([]);
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState<"idle" | "starting" | "recording" | "saving" | "transcribing">("idle");
  const [error, setError] = useState("");
  const [unsaved, setUnsaved] = useState<Blob | null>(null);
  const active = useRef<MediaRecorder | null>(null);
  const alive = useRef(false);
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingId = useRef("");
  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    fetch(url, { signal: controller.signal }).then(async (r) => {
      if (!r.ok) throw new Error();
      const data = await r.json();
      if (!controller.signal.aborted) setItems(data.recordings);
    }).catch(() => { if (!controller.signal.aborted) setError("Could not load saved recordings."); });
    return () => {
      alive.current = false;
      controller.abort();
      clearTimeout(timeout.current);
      const recorder = active.current;
      if (recorder?.state === "recording") recorder.stop();
      recorder?.stream.getTracks().forEach((track) => track.stop());
    };
  }, [url]);
  async function post(data: object) {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    const result = await r.json();
    if (!r.ok) throw new Error(result.error ?? "Recording request failed.");
    return result;
  }
  async function transcribe(id: string) {
    setError(""); setPhase("transcribing");
    try {
      const { transcript } = await post({ action: "transcribe", id });
      setItems((prev) => prev.map((item) => item.id === id ? { ...item, transcript } : item));
    } catch (err) { setError(err instanceof Error ? err.message : "Transcription failed."); }
    finally { setPhase("idle"); }
  }
  async function save(blob: Blob) {
    setPhase("saving"); setError("");
    try {
      if (!pendingId.current) {
        const { id } = await post({ action: "start", consent: true, size: blob.size, ext: blob.type.includes("mp4") ? "mp4" : "webm" });
        for (let offset = 0; offset < blob.size; offset += UPLOAD_CHUNK_BYTES) {
          const r = await fetch(`${uploadRef(id)}?part=${offset / UPLOAD_CHUNK_BYTES}`, { method: "PUT", body: blob.slice(offset, offset + UPLOAD_CHUNK_BYTES) });
          if (!r.ok) throw new Error("Audio upload interrupted. Retry before leaving this page.");
        }
        pendingId.current = id;
      }
      const id = pendingId.current;
      await post({ action: "save", consent: true, id });
      pendingId.current = ""; setUnsaved(null); setConsent(false);
      setItems((prev) => [...prev.filter((r) => r.id !== id), { id, consentAt: new Date().toISOString(), transcript: null }]);
      await transcribe(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save recording."); setPhase("idle");
    }
  }
  async function start() {
    setError(""); setPhase("starting");
    let stream: MediaStream | undefined;
    try {
      const mimeType = typeof MediaRecorder !== "undefined" && ["audio/webm;codecs=opus", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType || !navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot record microphone audio here. Use HTTPS or localhost in a supported browser.");
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) { stream.getTracks().forEach((t) => t.stop()); return; }
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 });
      active.current = recorder;
      const parts: Blob[] = [];
      recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      recorder.onstop = () => {
        clearTimeout(timeout.current); recorder.stream.getTracks().forEach((t) => t.stop()); active.current = null;
        if (!alive.current) return;
        const blob = new Blob(parts, { type: recorder.mimeType });
        if (!blob.size) { setError("No audio was captured."); setPhase("idle"); return; }
        setUnsaved(blob); void save(blob);
      };
      recorder.start(1000); setPhase("recording");
      timeout.current = setTimeout(() => { if (recorder.state === "recording") recorder.stop(); }, 30 * 60000);
    } catch (err) {
      stream?.getTracks().forEach((t) => t.stop());
      setError(err instanceof Error ? err.message : "Microphone unavailable."); setPhase("idle");
    }
  }
  return <section className="space-y-2 rounded-md border bg-white p-3 text-sm">
    <h3 className="font-semibold">Demo and Q&amp;A recording</h3>
    {open && phase === "idle" && !unsaved && <><label className="flex gap-2"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
      Everyone present agrees to microphone recording and transcription by ElevenLabs for panel review.</label>
      <button type="button" className="underline disabled:opacity-50" disabled={!consent} onClick={start}>Record demo and Q&amp;A</button></>}
    {phase === "recording" && <button type="button" className="font-semibold text-red-700 underline" onClick={() => active.current?.stop()}>Stop, save and transcribe</button>}
    <p role="status">{({ idle: "", starting: "Waiting for microphone permission...", recording: "Recording microphone audio. Keep this project open. Stops automatically at 30 minutes.", saving: "Saving audio...", transcribing: "Audio saved. Transcribing..." })[phase]}</p>
    {error && <p role="alert">{error}</p>}
    {unsaved && phase === "idle" && <button type="button" className="underline" onClick={() => save(unsaved)}>Retry saving audio</button>}
    {items.map((item) => <details key={item.id} className="rounded border p-2"><summary className="cursor-pointer">Session recorded {new Date(item.consentAt).toLocaleString()}</summary>
      <audio controls preload="none" className="mt-2 w-full" src={uploadRef(item.id)} />
      {item.transcript ? <p className="whitespace-pre-wrap py-2">{item.transcript}</p> : <button type="button" disabled={phase !== "idle"} className="underline" onClick={() => transcribe(item.id)}>Transcribe saved audio</button>}
    </details>)}
  </section>;
}
