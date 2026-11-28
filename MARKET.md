# judgr: global market, MRR, hub, partnerships and proof

Prepared 28 Nov 2026. USD unless stated. Planning estimates, not forecasts. No judgr customer has paid yet in anything recorded here.

## Model

- **Core price: $100 per event** for judging.
- **Assumed volume: 1 to 5 paying events a week.**
- **Hub boosts:** a second revenue line, not included in MRR below.

"MRR" here is a monthly revenue run-rate. Per-event fees only recur if events keep arriving or organizers come back.

| Paying events a week | MRR (4-week month) | Calendar month average | A year |
|---|---|---|---|
| 1 | **$400** | $433 | 52 events, $5,200 |
| 3 | $1,200 | $1,300 | 156 events, $15,600 |
| 5 | **$2,000** | $2,167 | 260 events, $26,000 |

## Global market, bottom-up at $100

| | Events a year | Value a year | Basis |
|---|---|---|---|
| TAM | 9,400 | $940K | HackathonRadar 2026 projection × $100 |
| SAM | 4,700 | $470K | **Assumed** 50% could and would pay |
| SOM | 52 to 260 | $5.2K to $26K | The 1 to 5 a week assumption (1.1% to 5.5% of SAM) |

**Stress test:** HackathonRadar shows about 2,800 events for 2025. On that count TAM is $280K, SAM $140K, and 5 a week (260 events) would be 9.3% of all events, or 19% of SAM.

The projection page says its figures are "useful for shape, not for headline figures". The 50% has no data behind it. Free options exist (Devfolio reported free for organizers; Devpost free for student-run student events).

## How much can we charge?

| Comparison | Price | Note |
|---|---|---|
| HackathonHost | $99 per event | Vendor claim from a web search; the fetched comparison article shows no amount |
| hackathon.cafe | $149 per event | Published launch price; checkout not yet open; free for student-run events and up to 8 teams and 3 judges |
| HackHQ | $199 / $599 per event | From its own comparison page; not independently checked |

$100 is at the low end of these paid prices. That does not show anyone will pay it for judgr. Test $100 first, then offer $149 to some new organizers and compare how many say yes. Decide separately whether student-run events are free; if they are, they don't count toward the 1 to 5.

Costs are not modelled (AI, voice, hosting, payment fees, support time), so none of this is profit.

## Global hackathon hub with paid boosts

**Idea:** one public directory of live and upcoming hackathons. Listing is free. Organizers pay to be featured. Events judged on judgr appear automatically, with the organizer's consent.

**This already exists.** HackathonRadar sells featured listings (prices shown in GBP):

| Tier | Price | Includes |
|---|---|---|
| 7 days | £29 | Badge, search priority |
| 30 days | £79 | Adds homepage rotation |
| 90 days | £199 | Adds support, multi-event discounts |

It reports tracking 14,000+ events, 76.2k monthly hackathon page views and 209 countries reached (its own figures, last 28 days). Smaller national directories offer free listings plus featured spots at about €50 or NZ$50. MLH also lists its season's events.

**What follows:** a boost is worth buying only if it brings registrations. A new hub has no traffic, so don't forecast boost revenue yet.

**Launch plan:**
1. Free listings. Add events with organizer submissions or permission. Check each source's terms before importing data.
2. Differentiate on something judgr has: published judging criteria, and results when the organizer chooses to share them.
3. Track views, registration clicks and completed registrations (where the organizer shares them).
4. Give early boosts away free to learn what they deliver.
5. Start charging once you can show an organizer real clicks. Proposed gate: 5,000 monthly visitors and 3 free boosts with measured results.
6. Proposed test price: $29 for 7 days, $79 for 30 days. Label paid spots "Sponsored".

Paid placement must never affect judging or ranking of projects.

**Build status:** this is a plan. The hub is not built.

## MLH and other partnerships

**No partnership or contact with MLH is recorded here. Don't say or imply one.**

What MLH's public pages say:
- Member Event guidelines (updated 22 May 2026; page only partly read word for word): events are free to enter; at least 80% of attendees are students; judging is completed and prizes awarded during the event; hackers must be allowed to use generative AI. AI judging was not addressed.
- From a summary of the later part of that page: platforms need set project fields, custom prizes and opt-in. Check this directly, and check whether judgr has them.
- MLH runs a sponsorship business, working with technology brands across its events. It shows no prices. Contact is through the "Get in Touch" form on sponsor.mlh.com. It states 150,000+ developers and 1,500+ events worldwide (its own figures, a broader count than hackathons alone).

So an MLH deal may be something **judgr pays for**, not a free sales channel. Terms for a judging tool are unknown.

**Route:**
1. Pilot with independent organizers first.
2. Ask one or two MLH member-event organizers what their judging needs. Confirm the rules allow what you plan.
3. With 3 pilots of results, contact MLH with a narrow ask: one supervised shadow pilot, no endorsement or exclusivity.

| Other partner | What to offer | What to ask |
|---|---|---|
| University tech societies | Free shadow pilot | Feedback, case study, referral |
| Hackathons UK and regional organizer groups | Judging guide, pilot results | Introductions |
| Developer-tool sponsors | Consistent sponsor-prize rubric | Cover the event fee |
| Existing directories and submission platforms | Judging add-on | Listing or integration |

Sponsor-covered fees are worth testing: the sponsor pays the $100 and the organizer pays nothing.

## Road to customers

Dates are targets. Each stage needs the previous gate.

| Stage | When | Action | Gate |
|---|---|---|---|
| Pilot-ready | Dec 2026 – Jan 2027 | Fix blockers below | Fixed and tested |
| Warm network | Dec 2026 – Mar 2027 | Organizers you know | 1 shadow pilot |
| Proof | Apr – Sep 2027 | 2 more pilots | 3 pilots; 2 want it again; 1 will pay |
| Global, online first | Oct 2027 onward | Online hackathons, societies, sponsors | 1 paying event a week for 8 weeks |
| Scale | After that | Partners and referrals | Rising toward 5 a week |

Before charging events abroad, check privacy law, AI rules on automated assessment, tax and payment handling for each target country.

**Conversion reality (assumed 1 in 5 conversations pays, no repeat customers):** 1 event a week needs 5 qualified conversations a week (260 a year). 5 a week needs 25 a week (1,300 a year). Repeat customers and referrals are essential for the upper figure.

**Blockers:** fallback can make up interview scores when AI fails (`src/lib/ai.ts`; a missing criterion also defaults to 7); concurrent updates can be lost; judge login shared across events; judges see the AI score before scoring; participant notice, appeals and data handling.

## Proving it's good

It is not proven yet. These are proposed pass marks; agree them before the pilots.

| Question | Test | Pass |
|---|---|---|
| Is the pain real? | 20 organizer interviews outside close friends | 12 name judging as a top-3 problem, unprompted |
| Will they pay? | Ask for a paid booking or refundable deposit at $100 | 5 pay |
| Does it save time? | Judge hours and deadline-to-results vs each organizer's baseline | 30% less judge time |
| Can the scores be trusted? | Judges score blind; compare with AI and with each other | AI shortlist overlaps judges' about as much as judges overlap each other |
| Does it hold up? | Log failures across 3 events | No lost submissions or scores; no made-up scores |
| Do they come back? | Ask after the event | 2 of 3 book or commit again |

Check score differences across team groups only with consent and proper data handling; small pilots can't show that bias is absent.

Money paid is stronger evidence than praise. If the pass marks are missed, change the product or the price before scaling.

## Extra research: what was used and what was left out

Checked 28 Nov 2026 by web search (result summaries, not full page reads).

**Used in the pitch:**
- Devpost reported 1,200+ hackathons and 1.4M new users in 2023 (self-reported).
- Vendor guides: a small in-person internal hackathon is about $15K to $30K. Other guides give from $2K virtual to far higher figures.

**Left out of the pitch:**

| Claim | Why |
|---|---|
| Hackathon software market of $292M to $2.1B+ | Reports disagree widely and use different definitions; far above the bottom-up $940K, which only counts $100 judging fees |
| "$100M-ish wedge" | No calculation supports it |
| AI evaluation market of $2.36B | A different market; judgr is not a model-testing product |
| SAM of £250M to £750M; SOM of £0.45M to £90M ARR | Rest on assumed account numbers and contract values |
| £499 to £150,000 price ladder, £1.125M ARR, 70 to 80% margin | Untested; costs are not modelled |
| Devpost revenue of $3M to $25M | Third-party estimates that disagree; not checked |
| $500M+ prize money "wasted" | Not checked; spending prize money is not waste |
| judgr "verifies working artifacts", checks commit windows, redacts personal data, keeps an audit trail | Don't claim: judgr does not run code, and the others are not confirmed in the code |
| "Existing platforms mostly score descriptions and videos" | Not checked |
| Participant complaints about other platforms | No links supplied; find the original posts before quoting |
| Hiring as an expansion | Higher legal and fairness risk for automated assessment; needs legal review first |
| AwardKit at $1,995 a year | Listings support it, but it is an annual general awards product, so not a per-event comparison |

Research links: https://info.devpost.com/blog/devpost-year-in-review-2023 ; https://angelhack.com/blog/internal-hackathon-organizer/ ; https://angelhack.com/blog/hackathon-cost/ ; https://theinnovationmode.com/the-innovation-blog/how-to-run-a-successful-corporate-hackathon

## Sources

- https://www.hackathonradar.com/state-of-hackathons/2026
- https://www.hackathonradar.com/feature-your-hackathon
- https://hackathon.cafe/pricing.html
- https://hackathonhost.com/articles/hackathon-platform-pricing-comparison
- https://hackhq.io/vs/devpost
- https://github.com/MLH/mlh-policies/blob/main/member-event-guidelines.md
- https://sponsor.mlh.com/
- https://francehackathons.com/en/submit
- https://nzhackathons.com/submit
- https://hackhq.io/vs/devfolio
- https://info.devpost.com/faqs-organizers
