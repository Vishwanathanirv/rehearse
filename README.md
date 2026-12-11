# Rehearse

A voice mock interviewer. It asks, waits until you finish, follows up on what you missed, and ends with a hiring-panel verdict against the bar for your level. Thirteen roles, intern to senior.

Live: https://ai-mock-interviews-v2-gules.vercel.app (no sign-up)

## What it does

- An interviewer that speaks, waits until you finish, and digs into what you actually said
- Thirteen roles, from intern to senior, with technical and behavioural questions
- Measures how you sound: pitch variety, pauses and pace from the microphone, eye contact from on-device face tracking
- Ends with a hiring-panel verdict against the bar for your level
- Asks up to three follow-ups on a bare claim, such as an index: its cost, when it fails, what it saves in numbers
- Every topic score shows a range and the exact words behind it, stamped by time, with how a senior answers it
- Ignores instructions hidden in an answer, and blinds names and colleges before grading
- An API and a drop-in button for companies to run it as a screen, at `/developers`
- A practice log that plots every interview against that bar
- Works with no setup. Add a Gemini key for AI grading and follow-ups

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

MIT.
