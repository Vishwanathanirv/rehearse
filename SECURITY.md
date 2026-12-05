# Security

## Report a vulnerability

Use **Report a vulnerability** on the repository's Security tab (GitHub private reporting). Please do not open a public issue for a security problem.

## Scope

The Next.js app in `src/`, including its API routes, session handling and headers in `next.config.ts`. Only the latest commit on `main` is supported.

## Threat model

Rehearse stores accounts, interview transcripts and scores, and handles a microphone and camera in the browser.

| Asset | Who might attack it | How | Defence |
| --- | --- | --- | --- |
| Accounts and passwords | Someone with the database, or a login guesser | Offline cracking, online guessing | scrypt (N = 2^15, r = 8, p = 1) with a per-user salt and constant-time compare; login is limited to 10 a minute per address and 5 a minute per email; signup 5 a minute |
| Sessions | A hostile website | Cross-site requests that use the user's cookie, forced sign-out | Signed, http-only, SameSite=Lax cookies (secure in production); state-changing routes refuse a mismatched `Origin` and any body that is not JSON; `AUTH_SECRET` of 32+ characters is required in production or the app will not start |
| Another user's interviews | A signed-in user | Reading or answering interviews by id | Every interview route checks the session and that the interview belongs to the caller; ids that are not UUIDs return 404 |
| The Gemini key and quota | Anyone who can call the API | Running up AI and voice usage | The key stays on the server; answer, closing, debrief and voice routes are limited per user, interview creation to 10 an hour, voice to 80 an hour; with no key, or on any AI failure, a rules grader answers instead |
| Input handling | A crafted request | Oversized or odd values, injection | Every body is checked with zod and bounded (names, passwords, counts, scores); database access uses parameterised queries |
| The page | Injected script | XSS, clickjacking | Content Security Policy with `default-src 'self'`, `object-src 'none'` and `frame-ancestors 'none'`; HSTS, `nosniff`, no `X-Powered-By`; microphone and camera allowed only for this origin, everything else off in Permissions-Policy |
| Voice and video | A site that records you | Audio or video leaving the device | Pitch, pauses and pace are measured in the browser from the microphone signal, and eye contact with on-device face tracking; Rehearse uploads no audio or video, only the numbers and the transcript |

## What this does not protect against

- Your browser's own speech recognition. Voice answers use the browser's speech service (Chrome and Edge), and that service may send audio to the browser vendor. Rehearse does not control that.
- Transcripts going to Google when `GEMINI_API_KEY` is set. With a key, answers are sent to Gemini for grading and the debrief; with no key they are not.
- Guest accounts being anonymous. They are limited the same way as others but need no email.
- A compromised host, or someone who already has the user's device.

## Known limits

- The rate limiter keeps counts in each server instance's memory. On a host that runs several instances, or restarts them, the limits are looser than they read.
- The limiter takes the client address from `X-Forwarded-For`. That is only trustworthy behind a proxy that sets it, as Vercel does; run elsewhere only behind one.
- Sessions are signed cookies and are not revocable before they expire.
- Without `DATABASE_URL` the app uses an embedded database in `./.data`. On Vercel that lives in `/tmp` and resets on restart.
- The Content Security Policy allows inline scripts and styles because Next.js needs them to start up.

## Dependencies

`npm audit --omit=dev` reports 0 vulnerabilities, and GitHub Dependabot alerts are on with none open. The lockfile is committed.
