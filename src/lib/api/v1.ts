import "server-only";
import { after } from "next/server";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { hashKey, keyFrom, newKey } from "@/lib/engine/apikey";
import { backoffSec, eventId, newWebhookSecret, openSecret, sealSecret, sign, webhookSecret } from "@/lib/engine/webhook";
import { lookup as dnsLookup } from "node:dns/promises";
import { createHash } from "node:crypto";
import { pinnedPost, type Sender } from "@/lib/engine/pinnedPost";
import { checkWebhookUrl, resolvesPublic } from "@/lib/engine/webhookUrl";
import { authSecret, signEmbed } from "@/lib/auth/token";
import { getDb, schema } from "@/lib/db";
import { isUuid } from "@/lib/request-guard";
import { allow } from "@/lib/rate-limit";
import { createGuest } from "@/lib/users";
import { targetsFrom } from "@/lib/interview/context";
import { finalizeReport, getInterview, submitAnswer, createInterview, NotFoundError } from "@/lib/interview/service";
import { FOCUSES, LEVELS, ROLES, type FinalReport, type InterviewConfig } from "@/lib/interview/types";
import { ApiError } from "./handle";

export type Key = { id: string; userId: string };

export const CreateSession = z.object({
  role: z.enum(ROLES),
  level: z.enum(LEVELS).default("mid"),
  focus: z.enum(FOCUSES).default("technical"),
  totalQuestions: z.number().int().min(3).max(10).default(6),
  strictness: z.enum(["standard", "bar_raiser"]).default("standard"),
  resumeText: z.string().max(20_000).optional(),
  jdText: z.string().max(20_000).optional(),
  webhookUrl: z.string().max(500).optional(),
});

export const TurnInput = z.object({ answer: z.string().trim().min(1, "Send the candidate's answer.").max(6000), durationSec: z.number().finite().min(0).max(1800).default(0) });

/** The key behind "Authorization: Bearer ...", or a 401 that says nothing about why. */
export async function authenticate(req: Request): Promise<Key> {
  const key = keyFrom(req.headers.get("authorization"));
  if (!key) throw new ApiError(401, "unauthorized", "Send your API key as: Authorization: Bearer rk_live_...", { "WWW-Authenticate": "Bearer" });
  const db = await getDb();
  const [row] = await db.select().from(schema.apiKeys).where(and(eq(schema.apiKeys.hash, await hashKey(key)), isNull(schema.apiKeys.revokedAt)));
  if (!row) throw new ApiError(401, "unauthorized", "That API key is not valid.", { "WWW-Authenticate": "Bearer" });
  void db.update(schema.apiKeys).set({ lastUsedAt: new Date() }).where(eq(schema.apiKeys.id, row.id)).catch(() => {});
  return { id: row.id, userId: row.userId };
}

export async function limit(key: Key, scope: string, max: number) {
  if (!(await allow(`v1:${scope}:${key.id}`, max, 60_000))) throw new ApiError(429, "rate_limited", "Too many requests. Wait a minute and try again.", { "Retry-After": "60" });
}

/* ---- keys (managed by a signed-in person, not by the API) ---- */

/**
 * The secret a key signs webhooks with: its own random one when it has one, otherwise the older secret derived from the
 * server secret (keys made before per-key secrets). Null means a stored secret cannot be opened, for instance after
 * the server secret was changed, and the key must be rotated.
 */
export async function secretFor(row: { id: string; webhookSecretEnc: string | null }): Promise<string | null> {
  if (!row.webhookSecretEnc) return webhookSecret(authSecret(), row.id);
  return openSecret(authSecret(), row.webhookSecretEnc, row.id);
}

export async function createKey(userId: string, name: string) {
  const db = await getDb();
  const { key, prefix } = newKey();
  const id = crypto.randomUUID();
  const secret = newWebhookSecret();
  const [row] = await db.insert(schema.apiKeys).values({ id, userId, name: name.trim().slice(0, 60) || "Key", prefix, hash: await hashKey(key), webhookSecretEnc: await sealSecret(authSecret(), secret, id) }).returning();
  return { id: row.id, name: row.name, prefix, key, webhookSecret: secret };
}

/** A new random secret for one key. Older keys move off the derived secret this way. The old secret stops working at once. */
export async function rotateKey(userId: string, id: string) {
  if (!isUuid(id)) throw new NotFoundError("Key not found");
  const db = await getDb();
  const secret = newWebhookSecret();
  const done = await db
    .update(schema.apiKeys)
    .set({ webhookSecretEnc: await sealSecret(authSecret(), secret, id) })
    .where(and(eq(schema.apiKeys.id, id), eq(schema.apiKeys.userId, userId), eq(schema.apiKeys.internal, false), isNull(schema.apiKeys.revokedAt)))
    .returning();
  if (!done.length) throw new NotFoundError("Key not found");
  return { id, webhookSecret: secret };
}

/** A key for one invite link. Nobody is shown its secret, and none is kept, so it can only be used from inside. */
export async function createInternalKey(userId: string, name: string): Promise<Key> {
  const db = await getDb();
  const { prefix } = newKey();
  const [row] = await db.insert(schema.apiKeys).values({ userId, name: name.trim().slice(0, 60) || "Invite", prefix, hash: await hashKey(newKey().key), internal: true }).returning();
  return { id: row.id, userId };
}

export async function listKeys(userId: string) {
  const db = await getDb();
  const rows = await db.select().from(schema.apiKeys).where(and(eq(schema.apiKeys.userId, userId), eq(schema.apiKeys.internal, false))).orderBy(desc(schema.apiKeys.createdAt));
  return Promise.all(rows.map(async (r) => ({ id: r.id, name: r.name, prefix: r.prefix, createdAt: r.createdAt, lastUsedAt: r.lastUsedAt, revoked: Boolean(r.revokedAt), webhookSecret: (await secretFor(r)) ?? "", older: !r.webhookSecretEnc, unreadable: (await secretFor(r)) === null })));
}

export async function revokeKey(userId: string, id: string) {
  if (!isUuid(id)) throw new NotFoundError("Key not found");
  const db = await getDb();
  const done = await db.update(schema.apiKeys).set({ revokedAt: new Date() }).where(and(eq(schema.apiKeys.id, id), eq(schema.apiKeys.userId, userId), isNull(schema.apiKeys.revokedAt))).returning();
  if (!done.length) throw new NotFoundError("Key not found");
}

/* ---- sessions ---- */

async function load(key: Key, id: string) {
  if (!isUuid(id)) throw new ApiError(404, "not_found", "Session not found.");
  const db = await getDb();
  const [row] = await db
    .select({ s: schema.apiSessions, i: schema.interviews })
    .from(schema.apiSessions)
    .innerJoin(schema.interviews, eq(schema.apiSessions.interviewId, schema.interviews.id))
    .where(and(eq(schema.apiSessions.interviewId, id), eq(schema.apiSessions.keyId, key.id)));
  if (!row) throw new ApiError(404, "not_found", "Session not found.");
  return row;
}

type Row = Awaited<ReturnType<typeof load>>;

async function shape(row: Row, origin: string) {
  const { s, i } = row;
  const done = i.status === "completed";
  const { turns } = await getInterview(s.candidateId, i.id);
  return {
    id: i.id,
    status: done ? "completed" : "active",
    role: i.role,
    level: i.level,
    focus: i.focus,
    strictness: i.strictness ?? "standard",
    questionsAnswered: turns.length,
    totalQuestions: i.totalQuestions,
    currentQuestion: done ? null : (i.currentQuestion?.text ?? null),
    topics: i.targets ?? [],
    createdAt: i.createdAt,
    completedAt: i.completedAt,
    webhook: s.webhookUrl ? { url: s.webhookUrl, delivered: Boolean(s.delivery?.deliveredAt), attempts: s.delivery?.attempts.length ?? 0 } : null,
    ...(done ? {} : { candidateUrl: await candidateUrl(i.id, s.candidateId, origin) }),
  };
}

const candidateUrl = async (interviewId: string, candidateId: string, origin: string) => `${origin}/embed/${interviewId}?t=${await signEmbed(interviewId, candidateId)}`;

export async function createSession(key: Key, input: z.infer<typeof CreateSession>, idem: string | null, origin: string) {
  if (idem !== null && (idem.length < 1 || idem.length > 64)) throw new ApiError(400, "invalid_request", "Idempotency-Key must be 1 to 64 characters.");
  const db = await getDb();
  // The same key must mean the same request. A different body under a used key is a mistake worth refusing, not hiding.
  const requestHash = createHash("sha256").update(JSON.stringify(Object.fromEntries(Object.entries(input).sort(([a], [b]) => a.localeCompare(b))))).digest("hex");
  if (idem) {
    const [prior] = await db.select({ id: schema.apiSessions.interviewId, hash: schema.apiSessions.requestHash }).from(schema.apiSessions).where(and(eq(schema.apiSessions.keyId, key.id), eq(schema.apiSessions.idempotencyKey, idem)));
    if (prior && prior.hash && prior.hash !== requestHash) throw new ApiError(422, "idempotency_mismatch", "That Idempotency-Key was used with a different request. Use a new key for a new session.");
    if (prior) return { replay: true, session: await shape(await load(key, prior.id), origin) };
  }
  let webhookUrl: string | null = null;
  if (input.webhookUrl) {
    const c = checkWebhookUrl(input.webhookUrl);
    if (!c.ok) throw new ApiError(400, "invalid_webhook_url", c.reason);
    webhookUrl = c.url;
  }
  const targets = targetsFrom(input.role, input.resumeText ?? "", input.jdText ?? "");
  const candidate = await createGuest();
  const cfg: InterviewConfig = { role: input.role, level: input.level, focus: input.focus, totalQuestions: input.totalQuestions, strictness: input.strictness, ...(targets.length ? { targets } : {}) };
  const iv = await createInterview(candidate.id, cfg);
  try {
    await db.insert(schema.apiSessions).values({ interviewId: iv.id, keyId: key.id, candidateId: candidate.id, idempotencyKey: idem, webhookUrl, requestHash });
  } catch {
    // Two calls with the same Idempotency-Key raced: return the one that won.
    await db.delete(schema.users).where(eq(schema.users.id, candidate.id));
    const [won] = idem ? await db.select({ id: schema.apiSessions.interviewId }).from(schema.apiSessions).where(and(eq(schema.apiSessions.keyId, key.id), eq(schema.apiSessions.idempotencyKey, idem))) : [];
    if (!won) throw new ApiError(500, "server_error", "Could not create the session.");
    return { replay: true, session: await shape(await load(key, won.id), origin) };
  }
  return { replay: false, session: await shape(await load(key, iv.id), origin) };
}

export async function getSession(key: Key, id: string, origin: string) {
  return shape(await load(key, id), origin);
}

export async function answerTurn(key: Key, id: string, input: z.infer<typeof TurnInput>) {
  const row = await load(key, id);
  const out = await submitAnswer(row.s.candidateId, id, input.answer, input.durationSec);
  if (out.done) await complete(row);
  return {
    sessionId: id,
    status: out.done ? "completed" : "active",
    reaction: out.evaluation.reaction ?? null,
    next: out.next ? { text: out.next.text, kind: out.next.kind, followUp: Boolean(out.next.isFollowUp) } : null,
    evaluation: { score: out.evaluation.score, covered: out.evaluation.covered, missing: out.evaluation.missing, redFlags: out.evaluation.redFlags ?? [], ladder: out.evaluation.ladder ? { claim: out.evaluation.ladder.claim, cleared: out.evaluation.ladder.cleared } : null },
  };
}

export async function finish(key: Key, id: string) {
  const row = await load(key, id);
  if (row.i.status !== "completed") {
    const { turns } = await getInterview(row.s.candidateId, id);
    if (!turns.length) throw new ApiError(409, "conflict", "Answer at least one question first.");
  }
  await complete(row);
  return { sessionId: id, status: "completed" };
}

async function complete(row: Row) {
  const report = await finalizeReport(row.s.candidateId, row.i.id);
  if (row.s.webhookUrl && !row.s.delivery?.deliveredAt) after(() => deliver(row.i.id, report));
}

export async function reportFor(key: Key, id: string) {
  const row = await load(key, id);
  if (row.i.status !== "completed") throw new ApiError(409, "not_ready", "The interview is not finished yet.");
  const report = await finalizeReport(row.s.candidateId, id);
  const { turns } = await getInterview(row.s.candidateId, id);
  return {
    sessionId: id,
    overall: report.overall,
    verdict: report.verdict,
    summary: report.summary,
    decision: report.decision ?? null,
    breakdown: report.breakdown,
    delivery: report.delivery,
    scorecard: report.scorecard ?? null,
    transcript: turns.map((t, i) => ({ n: i + 1, question: t.question, answer: t.answer, durationSec: t.durationSec, score: t.evaluation.score, redFlags: t.evaluation.redFlags ?? [], gate: t.evaluation.gate ?? [] })),
  };
}

/* ---- webhook delivery ---- */

const ATTEMPTS = 3;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function webhookBody(sessionId: string, report: FinalReport, origin: string | null = null) {
  return JSON.stringify({
    id: eventId("session.completed", sessionId),
    type: "session.completed",
    created: new Date().toISOString(),
    data: {
      sessionId,
      overall: report.overall,
      verdict: report.verdict,
      decision: report.decision ? { call: report.decision.call, nextRound: report.decision.nextRound, bar: report.decision.bar } : null,
      topics: (report.scorecard?.topics ?? []).map((t) => ({ topic: t.topic, score: t.score, low: t.low, high: t.high, status: t.status })),
      report: origin ? `${origin}/v1/sessions/${sessionId}/report` : `/v1/sessions/${sessionId}/report`,
    },
  });
}

const publicLookup = async (host: string) => (await dnsLookup(host, { all: true })).map((r) => r.address);

/** Sends session.completed, retrying with a backoff inside this request's time budget, and records every attempt. */
export async function deliver(interviewId: string, report: FinalReport, send: Sender = pinnedPost, wait: (ms: number) => Promise<void> = sleep, lookup: (h: string) => Promise<string[]> = publicLookup) {
  const db = await getDb();
  const [s] = await db.select().from(schema.apiSessions).where(eq(schema.apiSessions.interviewId, interviewId));
  if (!s?.webhookUrl || s.delivery?.deliveredAt) return;
  const id = eventId("session.completed", interviewId);
  const log: NonNullable<typeof s.delivery> = { eventId: id, claimedAt: new Date().toISOString(), attempts: [], deliveredAt: null };
  // Claim the delivery first, in one statement, so two requests finishing together cannot both send it. A claim
  // that has sat for two minutes without a result is treated as abandoned (the function was stopped) and taken over.
  const claimed = await db
    .update(schema.apiSessions)
    .set({ delivery: log })
    .where(and(eq(schema.apiSessions.interviewId, interviewId), sql`(delivery IS NULL OR (delivery->>'deliveredAt' IS NULL AND (delivery->>'claimedAt')::timestamptz < now() - interval '2 minutes'))`))
    .returning();
  if (!claimed.length) return;
  const [keyRow] = await db.select().from(schema.apiKeys).where(eq(schema.apiKeys.id, s.keyId));
  const secret = keyRow ? await secretFor(keyRow) : null;
  if (!secret) {
    // Nothing can be signed, so nothing is sent. The report is still there to fetch.
    log.attempts.push({ at: new Date().toISOString(), status: null, error: "NoSecret" });
    await db.update(schema.apiSessions).set({ delivery: log }).where(eq(schema.apiSessions.interviewId, interviewId));
    return;
  }
  const body = webhookBody(interviewId, report);
  for (let n = 1; n <= ATTEMPTS; n++) {
    if (backoffSec(n)) await wait(backoffSec(n) * 1000);
    const at = new Date().toISOString();
    try {
      // The name is resolved again now, not only when the session was made, because a name can be re-pointed.
      if (!(await resolvesPublic(new URL(s.webhookUrl).hostname, lookup))) {
        log.attempts.push({ at, status: null, error: "NotPublic" });
        break;
      }
      const res = await send(s.webhookUrl, {
        headers: { "Content-Type": "application/json", "User-Agent": "Rehearse-Webhooks/1", "Rehearse-Signature": await sign(secret, body), "Rehearse-Event-Id": id },
        body,
      });
      log.attempts.push({ at, status: res.status });
      if (res.status >= 200 && res.status < 300) {
        log.deliveredAt = at;
        break;
      }
      if (res.status >= 300 && res.status < 500 && res.status !== 408 && res.status !== 429) break; // the receiver said no; retrying will not change it
    } catch (e) {
      log.attempts.push({ at, status: null, error: (e as Error).name });
    }
  }
  await db.update(schema.apiSessions).set({ delivery: log }).where(eq(schema.apiSessions.interviewId, interviewId));
}
