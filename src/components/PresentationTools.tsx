"use client";
import { useEffect, useState } from "react";

export function PresentationTools() {
  const [deadline, setDeadline] = useState(0);
  const [now, setNow] = useState(0);
  const [phase, setPhase] = useState("");
  const [practice, setPractice] = useState("");
  const [reveal, setReveal] = useState(false);
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  useEffect(() => {
    if (!deadline || !seconds) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [deadline, seconds]);
  function start(label: string, minutes: number) {
    const time = Date.now();
    setNow(time);
    setPhase(label);
    setDeadline(time + minutes * 60000);
  }
  return <details className="rounded-md border bg-white p-3 text-sm">
    <summary className="cursor-pointer font-semibold">Presentation timer and judge calibration</summary>
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <button type="button" className="underline" onClick={() => start("Demo", 5)}>Start 5-minute demo</button>
      <button type="button" className="underline" onClick={() => start("Q&A", 3)}>Start 3-minute Q&amp;A</button>
      {deadline > 0 && <><span className="font-mono" role="timer">{phase} {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>
        <button type="button" className="underline" onClick={() => setDeadline(0)}>Clear timer</button></>}
      <span role="status">{deadline > 0 && !seconds ? phase + " time is up." : ""}</span>
    </div>
    <details className="mt-3"><summary className="cursor-pointer">Practice scoring working execution</summary>
      <p className="my-2">A team demonstrates a complete user journey with sample data. Its promised external integration appears only on a slide. How strong is the evidence for execution?</p>
      <select aria-label="Practice score band" value={practice} onChange={(e) => { setPractice(e.target.value); setReveal(false); }}>
        <option value="">Choose a band</option><option>0-2</option><option>3-5</option><option>6-8</option><option>9-10</option>
      </select>
      <button type="button" className="ml-3 underline" disabled={!practice} onClick={() => setReveal(true)}>Compare reasoning</button>
      {reveal && <p className="mt-2">You chose {practice}. Suggested band: 6-8. Credit the demonstrated journey. Ask for evidence of the integration before awarding full marks. Compare your reasoning with the panel and use the event brief for actual ballots.</p>}
    </details>
  </details>;
}
