import { expect, test, request as pwRequest, type APIRequestContext } from "@playwright/test";

const BASE = `http://localhost:${process.env.E2E_PORT ?? 3100}`;

type Tenant = { key: string; webhookSecret: string; ctx: APIRequestContext };

/** Sign-up is limited to five a minute per address, so the file makes two accounts and reuses them. */
async function tenant(name: string): Promise<Tenant> {
  const ctx = await pwRequest.newContext({ baseURL: BASE });
  const email = `tenant-${Date.now()}-${Math.random().toString(16).slice(2, 8)}@example.test`;
  const up = await ctx.post("/api/auth/signup", { data: { name, email, password: "correct horse battery" } });
  expect(up.status()).toBe(201);
  const made = await ctx.post("/api/keys", { data: { name: "e2e" } });
  expect(made.status()).toBe(201);
  const k = (await made.json()) as { key: string; webhookSecret: string };
  return { ...k, ctx };
}

test.describe.configure({ mode: "serial" });

let A: Tenant;
let B: Tenant;
test.beforeAll(async () => {
  A = await tenant("Tenant A");
  B = await tenant("Tenant B");
});
test.afterAll(async () => {
  await A.ctx.dispose();
  await B.ctx.dispose();
});

test("a company creates a session by API, the candidate sits it in the widget and sees no results", async ({ browser }) => {
  const { key } = A;
  const api = await pwRequest.newContext({ baseURL: BASE });
  const made = await api.post("/v1/sessions", { headers: { authorization: `Bearer ${key}`, "idempotency-key": "e2e-1" }, data: { role: "backend", level: "mid", totalQuestions: 3 } });
  expect(made.status()).toBe(201);
  const session = await made.json();
  expect(session.candidateUrl).toContain("/embed/");

  // Same key, same Idempotency-Key: the same session.
  const again = await api.post("/v1/sessions", { headers: { authorization: `Bearer ${key}`, "idempotency-key": "e2e-1" }, data: { role: "backend", level: "mid", totalQuestions: 3 } });
  expect(again.status()).toBe(200);
  expect((await again.json()).id).toBe(session.id);

  // The candidate is a different browser with no sign-in of its own.
  const ctx = await browser.newContext();
  const host = await ctx.newPage();
  await host.setContent(`<!doctype html><body><script src="${BASE}/rehearse-widget.js"></script><rehearse-widget id="w" session-url="${session.candidateUrl}" label="Start your interview"></rehearse-widget><p id="out"></p><script>document.getElementById("w").addEventListener("rehearse:completed",()=>{document.getElementById("out").textContent="done"})</script></body>`);
  const button = host.locator("rehearse-widget").getByRole("button", { name: "Start your interview" });
  const [popup] = await Promise.all([host.waitForEvent("popup"), button.click()]);
  await popup.waitForURL(new RegExp(`/interview/${session.id}$`));
  await expect(popup.getByRole("button", { name: "Join interview" })).toBeVisible();

  // The candidate cannot reach scores through the app's own routes.
  expect((await popup.request.get("/api/interviews")).status()).toBe(403);
  expect((await popup.request.get(`/api/interviews/${session.id}`)).status()).toBe(403);
  expect((await popup.request.post("/api/interviews", { data: { role: "backend", level: "mid", focus: "technical", totalQuestions: 3 } })).status()).toBe(403);
  const ans = await popup.request.post(`/api/interviews/${session.id}/answer`, { data: { answer: "I would add an index on user id.", durationSec: 6 } });
  expect(ans.status()).toBe(200);
  const body = await ans.json();
  expect(Object.keys(body.evaluation).sort()).toEqual(["reaction", "redFlags"]);
  expect(JSON.stringify(body)).not.toMatch(/"score"|breakdown|ladder/);

  // Landing on the done page tells the host page, which the widget turns into an event.
  await popup.goto("/embed/done");
  await expect(host.locator("#out")).toHaveText("done");
  await expect(host.locator("rehearse-widget").getByRole("button", { name: "Interview complete" })).toBeDisabled();

  // And the report and the practice log are never shown to the candidate.
  await popup.goto(`/report/${session.id}`);
  await expect(popup).toHaveURL(/\/embed\/done$/);
  await popup.goto("/dashboard");
  await expect(popup).toHaveURL(/\/embed\/done$/);

  // The company, with its key, sees what the candidate cannot: the question after a claim is the next rung.
  const turn = await api.get(`/v1/sessions/${session.id}`, { headers: { authorization: `Bearer ${key}` } });
  expect((await turn.json()).currentQuestion).toBe("What does that index cost you on write-heavy traffic?");
  await ctx.close();
});

test("the public API refuses bad keys, other tenants and cross-site browsers", async ({ page }) => {
  const a = A;
  const api = await pwRequest.newContext({ baseURL: BASE });
  expect((await api.post("/v1/sessions", { data: { role: "backend" } })).status()).toBe(401);
  expect((await api.post("/v1/sessions", { headers: { authorization: "Bearer rk_live_" + "a".repeat(32) }, data: { role: "backend" } })).status()).toBe(401);
  const bad = await api.post("/v1/sessions", { headers: { authorization: `Bearer ${a.key}` }, data: { role: "backend", webhookUrl: "https://169.254.169.254/x" } });
  expect(bad.status()).toBe(400);
  expect((await bad.json()).error.code).toBe("invalid_webhook_url");
  const made = await (await api.post("/v1/sessions", { headers: { authorization: `Bearer ${a.key}` }, data: { role: "backend" } })).json();

  expect((await api.get(`/v1/sessions/${made.id}`, { headers: { authorization: `Bearer ${B.key}` } })).status()).toBe(404);

  // A guessed or altered embed link opens nothing.
  expect((await page.request.get(`/embed/${made.id}?t=nope`, { maxRedirects: 0 })).status()).toBe(403);
  expect((await page.request.get(`/embed/${made.id}`, { maxRedirects: 0 })).status()).toBe(403);
  const spec = await api.get("/v1/openapi.json");
  expect((await spec.json()).openapi).toBe("3.1.0");
});

test("guests cannot make keys, and a revoked key stops working", async ({ page }) => {
  // Its own client address, so the ten-a-minute guest limit that the rest of the suite shares cannot starve it.
  expect((await page.request.post("/api/auth/guest", { headers: { "x-forwarded-for": "198.51.100.7" } })).status()).toBe(201);
  expect((await page.request.post("/api/keys", { data: { name: "x" } })).status()).toBe(403);
  const api = await pwRequest.newContext({ baseURL: BASE });
  const extra = (await (await A.ctx.post("/api/keys", { data: { name: "short-lived" } })).json()) as { id: string; key: string };
  expect((await api.post("/v1/sessions", { headers: { authorization: `Bearer ${extra.key}` }, data: { role: "backend" } })).status()).toBe(201);
  expect((await A.ctx.delete(`/api/keys/${extra.id}`)).status()).toBe(200);
  expect((await api.post("/v1/sessions", { headers: { authorization: `Bearer ${extra.key}` }, data: { role: "backend" } })).status()).toBe(401);
  // Another tenant cannot revoke it either.
  const mine = (await (await A.ctx.get("/api/keys")).json()).keys as { id: string; revoked: boolean }[];
  const live = mine.find((k) => !k.revoked)!;
  expect((await B.ctx.delete(`/api/keys/${live.id}`)).status()).toBe(404);
});

test("the developers page shows docs to anyone and keys to a signed-in person", async ({ page }) => {
  await page.goto("/developers");
  await expect(page.getByRole("heading", { name: "Arjun, from your own product" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in" }).first()).toBeVisible();
  await page.context().addCookies((await B.ctx.storageState()).cookies);
  await page.goto("/developers");
  await page.getByLabel("Key name").fill("Campus drive");
  await page.getByRole("button", { name: "Create key" }).click();
  await expect(page.getByText(/rk_live_[a-z2-7]{32}/)).toBeVisible();
});

test("a mentor makes one invite link, two people start it, and the mentor sees a roster and no one else can", async ({ browser }) => {
  const mentor = await browser.newContext({ baseURL: BASE, storageState: await A.ctx.storageState() });
  const page = await mentor.newPage();
  await page.goto("/invites");
  await page.getByLabel("Name, for your own list").fill("E2E cohort");
  await page.getByRole("button", { name: "Create invite link" }).click();
  const link = page.locator("code").filter({ hasText: "/join/" }).first();
  await expect(link).toBeVisible();
  const url = (await link.textContent())!.trim();
  const id = url.split("/join/")[1];

  // Two people open the same link in clean browsers. The page tells them what it is and asks only for a name.
  for (const [who, name] of [["one", "Asha"], ["two", ""]] as const) {
    const ctx = await browser.newContext({ baseURL: BASE });
    const p = await ctx.newPage();
    await p.goto(`/join/${id}`);
    await expect(p.getByRole("heading", { name: /Backend/ })).toBeVisible();
    await expect(p.getByText("You will not see a score")).toBeVisible();
    if (name) await p.getByLabel(/Your name/).fill(name);
    await p.getByRole("button", { name: "Start the interview" }).click();
    await p.waitForURL(/\/interview\//, { timeout: 30_000 });
    expect(who).toBeTruthy();
    // A candidate is a screening account: the mentor pages are not theirs.
    await p.goto("/invites");
    await expect(p).toHaveURL(/\/login|\/embed\/done/);
    await ctx.close();
  }

  await page.goto(`/invites/${id}`);
  await expect(page.getByRole("heading", { name: "E2E cohort" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Asha" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Candidate 2" })).toBeVisible();
  await expect(page.getByText("2 of 100 places used")).toBeVisible();
  const csv = await A.ctx.get(`/api/invites/${id}/csv`);
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toContain("text/csv");
  expect(await csv.text()).toContain("Asha");

  // Another account sees nothing of it.
  expect((await B.ctx.get(`/api/invites/${id}/csv`)).status()).toBe(404);
  expect((await B.ctx.delete(`/api/invites/${id}`)).status()).toBe(404);
  const stranger = await pwRequest.newContext({ baseURL: BASE });
  expect((await stranger.get(`/api/invites/${id}/csv`)).status()).toBe(401);
  await stranger.dispose();

  // Closing it stops new starts.
  await page.getByRole("button", { name: "Close invite" }).click();
  await expect(page.getByText("Closed")).toBeVisible();
  const late = await browser.newContext({ baseURL: BASE });
  const lp = await late.newPage();
  await lp.goto(`/join/${id}`);
  await expect(lp.getByText("closed or full")).toBeVisible();
  await late.close();
  await mentor.close();
});

test("a webhook secret can be rotated by its owner and by nobody else", async () => {
  const listed = (await (await A.ctx.get("/api/keys")).json()).keys as { id: string; webhookSecret: string; older: boolean }[];
  const mine = listed.find((k) => k.webhookSecret === A.webhookSecret)!;
  expect(mine.older).toBe(false);
  expect((await B.ctx.post(`/api/keys/${mine.id}/rotate`)).status()).toBe(404);
  const stranger = await pwRequest.newContext({ baseURL: BASE });
  expect([401, 403]).toContain((await stranger.post(`/api/keys/${mine.id}/rotate`)).status());
  await stranger.dispose();
  const r = await A.ctx.post(`/api/keys/${mine.id}/rotate`);
  expect(r.status()).toBe(200);
  const next = (await r.json()) as { webhookSecret: string };
  expect(next.webhookSecret).toMatch(/^whsec_[0-9a-f]{64}$/);
  expect(next.webhookSecret).not.toBe(A.webhookSecret);
  const after = ((await (await A.ctx.get("/api/keys")).json()).keys as { id: string; webhookSecret: string }[]).find((k) => k.id === mine.id)!;
  expect(after.webhookSecret).toBe(next.webhookSecret);
  A.webhookSecret = next.webhookSecret; // the webhook tests after this one sign with the new secret
});

test("turn timings: numbers only, in range, and only from someone who is signed in", async () => {
  const timing = { ackMs: 640, nextMs: 2100, voice: "natural" };
  const stranger = await pwRequest.newContext({ baseURL: BASE });
  expect((await stranger.post("/api/telemetry/turn", { data: timing })).status()).toBe(401);
  await stranger.dispose();
  expect((await A.ctx.post("/api/telemetry/turn", { data: timing })).status()).toBe(201);
  expect((await A.ctx.post("/api/telemetry/turn", { data: { nextMs: 900, voice: "browser" } })).status()).toBe(201);
  for (const bad of [{ voice: "natural" }, { ackMs: -1, voice: "natural" }, { ackMs: 999_999, voice: "natural" }, { ackMs: 1.5, voice: "natural" }, { ackMs: 100, voice: "robot" }, { ackMs: "fast", voice: "natural" }]) {
    expect((await A.ctx.post("/api/telemetry/turn", { data: bad })).status(), JSON.stringify(bad)).toBe(400);
  }
  // Anything extra is ignored rather than stored.
  expect((await A.ctx.post("/api/telemetry/turn", { data: { ...timing, transcript: "private words" } })).status()).toBe(201);
});
