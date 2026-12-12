# Rehearse

A voice mock interviewer. It asks, waits until you finish, follows up on what you missed, and ends with a hiring-panel verdict against the bar for your level. Thirteen roles, intern to senior.

Live: https://ai-mock-interviews-v2-gules.vercel.app (no sign-up)

## What it does

- An interviewer that speaks, waits until you finish, and digs into what you actually said
- Thirteen roles, from intern to senior, with technical and behavioural questions. Paste a resume and a job description and the topics follow them; the text is read once and not kept
- Measures how you sound: pitch variety, pauses and pace from the microphone, eye contact from on-device face tracking
- Ends with a hiring-panel verdict against the bar for your level
- Asks up to three follow-ups on a bare claim, such as an index: its cost, when it fails, what it saves in numbers
- Every topic score shows a range and the exact words behind it, stamped by time, with how a senior answers it
- Strips instructions aimed at the grader out of an answer. It catches the phrasings it knows, about a quarter of new ones (see `/rigor`). Names and colleges are blinded before grading
- Watch a graded session with no sign-in: four scripted candidates, with the voice, the ladder and the ranges moving together, at `/replay`
- An optional scratchpad on technical interviews: JavaScript or Python that runs on your device against hidden tests, with a measured growth class and a note on what was pasted. Python is downloaded only when you pick it
- One invite link for a cohort, at `/invites`: everyone who opens it gets their own interview, and the person who shared it sees a roster and a CSV. Candidates see no score
- An API and a drop-in button for companies to run it as a screen, at `/developers`
- `/rigor`: speed, grade stability under transcript noise, how often an injected instruction is caught, and whether the ranges hold, all re-measured by `npm run rigor`
- A practice log that plots every interview against that bar
- A sixty-second answer on the home page, no sign-up: one design question, one follow-up from the same ladder, then what a staff engineer would say, as a PNG card or text. Fixed rules on the page, nothing sent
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
