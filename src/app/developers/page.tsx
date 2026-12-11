import Link from "next/link";
import { AppHeader } from "@/components/AppHeader";
import { getSession } from "@/lib/auth/session";
import { listKeys } from "@/lib/api/v1";
import { KeyManager } from "./KeyManager";

export const metadata = { title: "API" };
export const dynamic = "force-dynamic";

const CREATE = `curl -X POST $HOST/v1/sessions \\
  -H "Authorization: Bearer $REHEARSE_KEY" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: candidate-4821" \\
  -d '{"role":"backend","level":"mid","strictness":"bar_raiser",
       "jdText":"...","webhookUrl":"https://example.com/hooks/rehearse"}'`;

const TURN = `curl -X POST $HOST/v1/sessions/$ID/turns \\
  -H "Authorization: Bearer $REHEARSE_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"answer":"I would add an index on user id.","durationSec":6}'

# { "next": { "text": "What does that index cost you on write-heavy traffic?" }, ... }`;

const VERIFY = `import { createHmac, timingSafeEqual } from "node:crypto";

export function verify(secret, header, rawBody, toleranceSec = 300) {
  const p = Object.fromEntries(header.split(",").map((x) => x.split("=")));
  if (Math.abs(Date.now() / 1000 - Number(p.t)) > toleranceSec) return false;
  const want = createHmac("sha256", secret).update(p.t + "." + rawBody).digest("hex");
  return want.length === p.v1.length && timingSafeEqual(Buffer.from(want), Buffer.from(p.v1));
}`;

const WIDGET = `<script src="$HOST/rehearse-widget.js"></script>
<rehearse-widget session-url="CANDIDATE_URL" label="Start your interview"></rehearse-widget>
<script>
  document.querySelector("rehearse-widget")
    .addEventListener("rehearse:completed", () => { /* fetch the report from your server */ });
</script>`;

function Code({ children }: { children: string }) {
  return <pre className="mt-3 overflow-x-auto rounded-xl bg-surface-2 p-4 font-mono text-[0.8rem] leading-relaxed">{children}</pre>;
}

export default async function Developers() {
  const s = await getSession();
  const keys = s && !s.guest ? await listKeys(s.sub) : null;
  return (
    <div className="sheet graph-paper min-h-dvh">
      <AppHeader />
      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <p className="eyebrow">API</p>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight">Arjun, from your own product</h1>
        <p className="mt-3 text-muted">Create a session, send answers, read a report. Server to server: keep keys off web pages. The spec is at <a className="underline underline-offset-4" href="/v1/openapi.json">/v1/openapi.json</a>.</p>

        <section className="mt-10" aria-labelledby="keys">
          <h2 id="keys" className="border-b-[1.5px] border-pen/70 pb-2 font-display text-xl font-semibold">Keys</h2>
          <div className="mt-4">
            {keys ? (
              <KeyManager initial={JSON.parse(JSON.stringify(keys))} />
            ) : (
              <p className="text-muted">
                <Link className="underline underline-offset-4" href="/login?next=/developers">Sign in</Link> or <Link className="underline underline-offset-4" href="/signup">create an account</Link> to make a key.
              </p>
            )}
          </div>
        </section>

        <section className="mt-10" aria-labelledby="create">
          <h2 id="create" className="border-b-[1.5px] border-pen/70 pb-2 font-display text-xl font-semibold">Create a session</h2>
          <p className="mt-3 text-muted">Resume and job description are read once to choose topics, and not stored. The reply holds a candidateUrl to send to the candidate.</p>
          <Code>{CREATE}</Code>
        </section>

        <section className="mt-10" aria-labelledby="turns">
          <h2 id="turns" className="border-b-[1.5px] border-pen/70 pb-2 font-display text-xl font-semibold">Drive it yourself</h2>
          <p className="mt-3 text-muted">Or skip the candidate link and post each answer. A claim such as an index earns up to three questions, each one rung deeper. A hosted voice room needs no code at all.</p>
          <Code>{TURN}</Code>
          <p className="mt-3 text-sm text-muted">Then <code className="font-mono">POST /v1/sessions/:id/finish</code> to end early and <code className="font-mono">GET /v1/sessions/:id/report</code> for the scorecard, with the candidate&apos;s own words stamped [mm:ss] behind each score.</p>
        </section>

        <section className="mt-10" aria-labelledby="hooks">
          <h2 id="hooks" className="border-b-[1.5px] border-pen/70 pb-2 font-display text-xl font-semibold">Webhook</h2>
          <p className="mt-3 text-muted">One <code className="font-mono">session.completed</code> when the interview ends. It holds scores and ranges, not the transcript. Three tries, backing off 2 s then 4 s; a refusal such as 404 stops at once. The header is <code className="font-mono">Rehearse-Signature: t=…,v1=…</code>. Each key signs with its own random secret, shown beside the key. Rotate it there; the old one stops working at once, so update your receiver first. Keys made before this change still sign with an older shared secret until rotated.</p>
          <Code>{VERIFY}</Code>
        </section>

        <section className="mt-10" aria-labelledby="embed">
          <h2 id="embed" className="border-b-[1.5px] border-pen/70 pb-2 font-display text-xl font-semibold">Embed</h2>
          <p className="mt-3 text-muted">The button opens the interview in a window, because the room needs the microphone and cannot sit in a frame. The candidate sees Arjun and nothing else: no score, no verdict, no report.</p>
          <Code>{WIDGET}</Code>
        </section>

        <section className="mt-10 border-t-[1.5px] border-pen/70 pt-5 text-sm text-muted" aria-label="Limits">
          <p>Limits: 30 sessions and 120 turns a minute per key. Webhook retries happen inside one request, so a receiver that is down for longer than a few seconds misses the event; read the report instead. Webhook addresses are checked as written and redirects are never followed.</p>
        </section>
      </main>
    </div>
  );
}
