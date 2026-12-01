import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { contactEmail, pricePerTeamGbp } from "@/lib/site";

const steps = [
  {
    title: "Set up the event",
    body: "Paste your event brief. Judgr drafts challenges and weighted criteria you can edit before opening submissions.",
  },
  {
    title: "Every team gets heard",
    body: "Teams submit their project, then answer questions about it out loud. Answers are transcribed and saved with the project.",
  },
  {
    title: "Judges score with evidence",
    body: "Judges sign in with an event code, see the demo and the team's answers side by side, and score against your criteria.",
  },
];

const organizerPoints = [
  "Coverage at a glance: which projects still need a ballot",
  "Weighted criteria, recusals, and optional AI-assisted scoring",
  "Per-event judge codes you can rotate in one click",
  "Submission data purged automatically after the event",
];

const pilotIncludes = [
  "Unlimited judges and organizers",
  "Spoken Q&A for every team",
  "Results export",
  "Setup help from the founders",
];

function SampleScorecard() {
  const rows = [
    { label: "Technical depth", weight: 40, score: 8 },
    { label: "Impact", weight: 35, score: 7 },
    { label: "Presentation", weight: 25, score: 9 },
  ];
  return (
    <figure
      aria-label="Example judge scorecard"
      className="relative rounded-xl border border-line bg-white p-5 shadow-[0_1px_0_var(--color-line),0_24px_48px_-24px_rgba(23,21,15,0.18)] sm:p-6"
    >
      <div className="flex items-baseline justify-between gap-4 border-b border-line pb-4">
        <div>
          <p className="text-xs text-muted">Team 14 · Climate track</p>
          <p className="font-display text-2xl">FloodWatch</p>
        </div>
        <p className="font-mono text-3xl tabular-nums text-brand">7.9</p>
      </div>
      <blockquote className="mt-4 rounded-lg bg-subtle p-4 text-sm">
        <p className="text-xs font-medium text-muted">Q&amp;A answer · 0:42</p>
        <p className="mt-1">
          &ldquo;We cache the river-gauge readings at the edge, so alerts still go out when the
          council&rsquo;s API is down.&rdquo;
        </p>
      </blockquote>
      <ul className="mt-4 space-y-3">
        {rows.map((row) => (
          <li key={row.label} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 text-sm">
            <span>
              {row.label} <span className="text-muted">· {row.weight}%</span>
            </span>
            <span className="font-mono tabular-nums">{row.score}/10</span>
            <span className="col-span-2 h-1.5 overflow-hidden rounded-full bg-subtle">
              <span className="block h-full rounded-full bg-ink" style={{ width: `${row.score * 10}%` }} />
            </span>
          </li>
        ))}
      </ul>
      <figcaption className="mt-4 text-xs text-muted">Example scorecard with sample data</figcaption>
    </figure>
  );
}

export default function HomePage() {
  return (
    <div className="space-y-24 pb-8 sm:space-y-32">
      <section className="grid items-center gap-12 pt-4 lg:grid-cols-[1.1fr_1fr] lg:pt-10">
        <div className="space-y-6">
          <p className="text-sm font-medium text-brand">For hackathon organizers</p>
          <h1 className="font-display text-5xl leading-[1.02] tracking-tight sm:text-6xl">
            The last team to present deserves the same hearing as the first.
          </h1>
          <p className="max-w-xl text-lg text-muted">
            Judgr gives every team a recorded Q&amp;A about their project and puts those answers in
            front of your judges, so ballots come in faster and every score has evidence behind it.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/login?organizer=1"
              className="inline-flex items-center gap-2 rounded-lg bg-ink px-5 py-3 text-sm font-semibold text-paper transition hover:bg-brand"
            >
              Set up your event <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
            <Link
              href="/explore"
              className="inline-flex items-center rounded-lg border border-line bg-white px-5 py-3 text-sm font-semibold transition hover:border-ink"
            >
              I&rsquo;m a participant
            </Link>
          </div>
        </div>
        <SampleScorecard />
      </section>

      <section id="how-it-works" className="scroll-mt-20 space-y-10">
        <div className="max-w-2xl space-y-3">
          <h2 className="font-display text-4xl tracking-tight">How it works</h2>
          <p className="text-muted">
            One link for teams, one code for judges, one dashboard for you.
          </p>
        </div>
        <ol className="grid gap-px overflow-hidden rounded-xl border border-line bg-line md:grid-cols-3">
          {steps.map((step, index) => (
            <li key={step.title} className="space-y-3 bg-white p-6 sm:p-8">
              <span className="font-mono text-sm text-brand">0{index + 1}</span>
              <h3 className="text-lg font-semibold">{step.title}</h3>
              <p className="text-sm text-muted">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid gap-10 rounded-2xl bg-dark p-8 text-paper sm:p-12 lg:grid-cols-2">
        <div className="space-y-4">
          <h2 className="font-display text-4xl tracking-tight">
            Run judging from one screen.
          </h2>
          <p className="text-paper/70">
            Stop chasing judges on group chats and rebuilding spreadsheets at midnight. See what is
            scored, what is missing, and who is conflicted.
          </p>
        </div>
        <ul className="space-y-4">
          {organizerPoints.map((point) => (
            <li key={point} className="flex gap-3">
              <Check aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-brand-soft" />
              <span>{point}</span>
            </li>
          ))}
        </ul>
      </section>

      <section id="pricing" className="scroll-mt-20 grid gap-10 lg:grid-cols-[1fr_1.1fr] lg:items-center">
        <div className="space-y-3">
          <h2 className="font-display text-4xl tracking-tight">Simple pilot pricing</h2>
          <p className="max-w-md text-muted">
            Pay per team that submits. Run your first event alongside your usual panel and agree
            on what success looks like before you start.
          </p>
        </div>
        <div className="rounded-xl border border-line bg-white p-6 sm:p-8">
          <p className="text-sm text-muted">Pilot</p>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="font-display text-5xl">£{pricePerTeamGbp}</span>
            <span className="text-muted">per submitting team</span>
          </p>
          <ul className="mt-6 space-y-2 text-sm">
            {pilotIncludes.map((item) => (
              <li key={item} className="flex gap-2">
                <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-brand" /> {item}
              </li>
            ))}
          </ul>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/login?organizer=1"
              className="inline-flex items-center gap-2 rounded-lg bg-brand px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-hover"
            >
              Start a pilot <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
            {contactEmail && (
              <a
                href={`mailto:${contactEmail}?subject=Judgr%20pilot`}
                className="inline-flex items-center rounded-lg border border-line px-5 py-3 text-sm font-semibold transition hover:border-ink"
              >
                Talk to us
              </a>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
