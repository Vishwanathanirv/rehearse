# Rehearse

A voice mock interviewer. It asks, waits until you finish, follows up on what you missed, and ends with a hiring-panel verdict against the bar for your level. Thirteen roles, intern to senior.

Live: https://ai-mock-interviews-v2-gules.vercel.app (no sign-up)

## Run

```
npm install
npm run dev
```

Open http://localhost:3000. No database or API key needed: it starts an embedded Postgres in `./.data`. Copy `.env.example` to `.env.local` to change that.

| Variable | What it does |
| --- | --- |
| `AUTH_SECRET` | Required in production. 32 or more random characters. |
| `DATABASE_URL` | A Postgres connection string. Without it, PGlite is used. |
| `GEMINI_API_KEY` | Turns on AI grading, tailored follow-ups and the written debrief. |

Needs Node 20 or newer.

## Limits

- Voice answers need Chrome or Edge on a computer. Speech recognition is the browser's, not Rehearse's.
- The rules grader checks structure, specifics and delivery. It can't tell whether an answer is factually right.
- Pitch, pause and pace come from the microphone, so a noisy room lowers their accuracy.
- The report is practice feedback, not a prediction of any real hiring decision.
- Rate limits are per server instance.

MIT.
