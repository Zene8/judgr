# Judgr launch plan

How to get Judgr from a working product to paying hackathon organizers.

**Buyer:** hackathon organizers, starting with university societies (Durham first).
**Wedge:** every team gets a recorded Q&A, and judges score with that evidence in front of them.
**Proposed price:** £4.99 per submitting team (a hypothesis to test in pilots).

## Status

| Area | Status |
|---|---|
| Deploy (Vercel, Postgres, daily purge cron) | Done |
| Per-event judge access codes | Done |
| Landing page at `/`, event directory moved to `/explore` | Done |
| Visual identity (fonts, palette, design tokens) | Done, first pass |
| Organizer launch checklist | Done |
| Customer pilots | **Not started: highest priority** |
| Transactional email, password reset | Not started |
| Payments | Not started |
| Error monitoring and analytics | Not started |
| Terms of Service and data processing agreement | Not started |
| Organizer setup wizard | Not started (checklist is the interim fix) |

## 1. Get customers before more polish (this week, costs nothing)

1. List 15–20 organizers: Durham societies first, then other UK university hackathons and the Major League Hacking (MLH) UK/EU event calendar.
2. Offer a free or discounted pilot. Run Judgr alongside their usual panel, not instead of it.
3. Before the event, agree on one success measure with the organizer:
   - share of projects with a complete Q&A
   - time from the deadline to a complete set of ballots
4. Attend the event in person. Write down every point where an organizer, judge or team gets stuck. That list decides what gets polished next.
5. After the event, ask for three things: a quote, a referral to another organizer, and whether they would pay £4.99 per team next time.

**Goal:** 3–5 pilots booked and at least 1 run within 6 weeks.

## 2. Look like a real product

Done in this pass:
- A landing page that leads with the outcome, explains how it works in three steps, and shows pricing, with a "Set up your event" call to action.
- Display serif (Instrument Serif) plus Geist for body text, with a warm paper and ink palette. Orange is used sparingly.
- All colours come from design tokens in `globals.css` instead of about 700 hard-coded hex values.
- Removed the all-caps micro-labels and the AI sparkle icon. Page titles now have clear hierarchy.
- Friendlier dates ("Closes in 5h"), loading skeletons and error messages.
- Footer with product links. Set `NEXT_PUBLIC_CONTACT_EMAIL` to show the contact links.

Still to do:
- [ ] Pay a designer for 2–3 days: logo, final palette, and one signature visual. This matters more than further AI-generated styling.
- [ ] Replace the sample scorecard on the landing page with a real screenshot or a 30-second video from a pilot.
- [ ] After the first pilot, add a real quote and logo to the landing page. Never invent testimonials.
- [ ] Custom domain (for example judgr.app or getjudgr.com) and a matching support email address.
- [ ] Open Graph image so shared links look good on LinkedIn, Slack and Discord.

## 3. Make the organizer experience self-serve

The organizer dashboard is one 1,900-line page. It works, but a first-time organizer has to hunt for things.

- [x] Launch checklist at the top of each event: tagline, deadline, criteria, judge code, first submission. Each item has a "Go" button that jumps to the setting.
- [ ] Split setup into a step-by-step wizard: basics → challenges → criteria → judges → share link.
- [ ] A demo event filled with sample submissions and scores, so organizers can try judging before their own event.
- [ ] Better empty states on the judge and participant pages that explain the next step.
- [ ] Mobile pass on the judge page. Judges often score on their phones.

## 4. Essential SaaS plumbing

| Need | Suggested tool | Why it matters |
|---|---|---|
| Transactional email | Resend or Postmark | Password reset, email verification, co-organizer invites, "results are out" |
| Password reset | Built on the email service above | Organizers will be locked out without it |
| Error monitoring | Sentry | Know about failures during a live event before the organizer tells you |
| Product analytics | PostHog | See where organizers drop off during setup |
| Payments | Stripe Payment Links, then Stripe Billing | Pilots can be invoiced by hand; automate after 5+ customers |
| Uptime alerts | Better Stack or UptimeRobot on `/api/health` | `/api/health` already returns 503 when the database is down |

## 5. Legal and trust (UK and GDPR)

- [ ] Terms of Service, drafted or reviewed by a lawyer. Don't ship AI-written legal terms.
- [ ] Data processing agreement for organizers. Judgr processes student data on their behalf.
- [ ] List subprocessors on the privacy page: Vercel, the database host, Google Gemini, ElevenLabs.
- [ ] Register with the UK Information Commissioner's Office (ICO) if required. The data protection fee is small.
- [ ] Decide on the company structure (Ltd) before taking payments.

## 6. Technical risks before scaling

- **Single-document storage.** All data lives in one JSONB row and writes happen one at a time. This is fine for pilots but will slow down with several large concurrent events. Move to proper tables before roughly 10 concurrent events.
- **Rate limiting** is kept in memory on each serverless instance. Move it to Upstash Redis or Vercel KV.
- **No Content Security Policy** yet.
- **Region.** The app runs in `iad1` (US East). For UK users, move it to `lhr1` and put the database in the same region.
- **Database SSL.** Use `sslmode=verify-full` in `DATABASE_URL`.
- **Purge timing.** On the Hobby plan the purge runs daily, so data can stay up to about 48 hours after an event. Switch to hourly on Pro.

## 7. Metrics to track from the first pilot

- Organizer activation: an event created and its first submission received
- Share of teams completing the Q&A
- Time from the deadline to all ballots in
- Repeat events and referrals per organizer
- Cost per completed project (AI model, voice, hosting), to check that the £4.99 price leaves a margin

## Next 6 weeks

| Week | Focus |
|---|---|
| 1 | Organizer outreach list, custom domain, email provider, Sentry |
| 2 | Password reset and invite emails, Terms of Service and DPA drafts sent to a lawyer |
| 3 | Demo event and setup wizard, mobile pass on judge page |
| 4–5 | Run the first pilot in person; fix what breaks |
| 6 | Case study on the landing page; Stripe; second and third pilots |
