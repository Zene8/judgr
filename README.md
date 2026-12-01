# judgr

Hackathon submissions and judging, from submissions to winners in one place.

Judging is the worst part of a hackathon. Every project lands at once and results are due the same day. Organizers chase judges and scores, standards differ between judges, and industry professionals give up their day to judge. judgr fixes that.

- **Pitch deck:** https://claude.ai/artifact/WJzLpvgHdJFwb2vxCkDw2K
- **Pitch script and Q&A notes:** [PITCH.md](PITCH.md)
- **Market sizing and sources:** [MARKET.md](MARKET.md)

## What it does

1. **Collect:** teams submit against the published criteria: write-up, GitHub repo, live link, photos, video and presentation. Organizers can also import a Devpost CSV export.
2. **Question:** an AI interview asks every team follow-up questions about its project.
3. **Score:** AI reads the write-up, the repo and README, the live site, the media and the pitch transcript. It scores each rubric criterion and gives reasons.
4. **Decide:** the organizer picks a judging mode: AI only, human only, AI co-judge, or a weighted AI and human blend. Judges score in the app, and the organizer picks the winners and exports the results to CSV.

## Pages

| Route | Who | Purpose |
|---|---|---|
| `/` | Everyone | Landing page |
| `/submit` | Teams | Submit a project |
| `/candidate` | Teams | AI interview |
| `/organizer` | Organizers | Set up the hackathon, rubric, judging mode and AI weight; import from Devpost; assign judges; pick winners |
| `/judge` | Judges | Score assigned projects |
| `/submissions/[id]` | Organizers, judges | Project detail with AI and human scores |
| `/gallery` | Everyone | Public project gallery and winners |
| `/privacy` | Everyone | Privacy notice, data export and deletion |

## Tech stack

- Next.js 16 (App Router), React 19, Tailwind CSS 4, TypeScript and zod
- PostgreSQL through `pg`. Without `DATABASE_URL`, it falls back to a local JSON store in `.data/`.
- Google Gemini for AI questions and scoring, with OpenAI as an option
- GitHub API for repo scanning
- Browser speech synthesis for voice, with ElevenLabs as an option
- Vercel deployment with a daily data-purge cron job (`vercel.json`)

## Run locally

```bash
npm install
cp .env.example .env.local   # add GEMINI_API_KEY at minimum
npm run dev
```

Open http://localhost:3000. The demo passcodes are set in `.env.local`: `ORGANIZER_PASSCODE` and `JUDGE_PASSCODE`. These work in development only.

### Judge access

Each event has its own judge access code. In the organizer dashboard, open **Judge Access**, click **Create judge code**, and share the `/judge?event=<id>` link and code with your judges. A judge's session only works for that event. Generating a new code signs out every judge using the old one.

## Checks

```bash
npm run lint
npx tsc --noEmit
npm run build
```

## Deploy

Deploy to Vercel. Set the variables from `.env.example` in the project settings. Change `AUTH_SECRET` and `CRON_SECRET`, and fill in the `PRIVACY_*` values. See [DEPLOYMENT-PRIVACY.md](DEPLOYMENT-PRIVACY.md).
