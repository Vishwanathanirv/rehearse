import "server-only";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { HttpError } from "@/lib/http";
import { isUuid } from "@/lib/request-guard";
import { FOCUSES, LEVELS, ROLES } from "@/lib/interview/types";
import { createInternalKey, createSession } from "./v1";

export const CreateInvite = z.object({
  name: z.string().trim().min(1, "Give the invite a name.").max(80),
  role: z.enum(ROLES),
  level: z.enum(LEVELS).default("mid"),
  focus: z.enum(FOCUSES).default("technical"),
  totalQuestions: z.number().int().min(3).max(10).default(6),
  strictness: z.enum(["standard", "bar_raiser"]).default("standard"),
});

const MAX_ACTIVE = 20;

export async function createInvite(ownerId: string, input: z.infer<typeof CreateInvite>) {
  const db = await getDb();
  const open = await db.select({ id: schema.invites.id }).from(schema.invites).where(and(eq(schema.invites.ownerId, ownerId), isNull(schema.invites.closedAt)));
  if (open.length >= MAX_ACTIVE) throw new HttpError(409, `You can have ${MAX_ACTIVE} open invites. Close one first.`);
  const key = await createInternalKey(ownerId, `Invite: ${input.name}`);
  const { name, ...config } = input;
  const [row] = await db.insert(schema.invites).values({ ownerId, keyId: key.id, name, config }).returning();
  return row;
}

async function find(id: string) {
  if (!isUuid(id)) throw new HttpError(404, "This invite link is not valid.");
  const db = await getDb();
  const [row] = await db.select().from(schema.invites).where(eq(schema.invites.id, id));
  if (!row) throw new HttpError(404, "This invite link is not valid.");
  return row;
}

/** What a visitor may see before starting: what it is for, and whether it still takes people. */
export async function inviteView(id: string) {
  const row = await find(id);
  const db = await getDb();
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.apiSessions).where(eq(schema.apiSessions.inviteId, row.id));
  return { id: row.id, name: row.name, config: row.config, open: !row.closedAt && n < row.cap };
}

const cleanLabel = (s: string | undefined) => (s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);

/** A visitor starts. They get their own session, run through the same code as POST /v1/sessions. */
export async function join(id: string, label: string | undefined, origin: string) {
  const row = await find(id);
  const view = await inviteView(id);
  if (row.closedAt) throw new HttpError(410, "This invite has been closed.");
  if (!view.open) throw new HttpError(409, "This invite has reached its limit.");
  const c = row.config;
  const out = await createSession({ id: row.keyId, userId: row.ownerId }, { role: c.role as never, level: c.level as never, focus: c.focus as never, totalQuestions: c.totalQuestions, strictness: c.strictness }, null, origin);
  const db = await getDb();
  await db.update(schema.apiSessions).set({ inviteId: row.id, label: cleanLabel(label) || null }).where(eq(schema.apiSessions.interviewId, out.session.id));
  if (!out.session.candidateUrl) throw new HttpError(500, "Could not start the interview.");
  return { candidateUrl: out.session.candidateUrl };
}

async function owned(ownerId: string, id: string) {
  const row = await find(id);
  if (row.ownerId !== ownerId) throw new HttpError(404, "This invite link is not valid.");
  return row;
}

export type RosterRow = { id: string; label: string | null; startedAt: Date; status: string; answered: number; total: number; overall: number | null; call: string | null };

export async function roster(ownerId: string, id: string): Promise<{ invite: Awaited<ReturnType<typeof owned>>; rows: RosterRow[] }> {
  const invite = await owned(ownerId, id);
  const db = await getDb();
  const rows = await db
    .select({ id: schema.apiSessions.interviewId, label: schema.apiSessions.label, startedAt: schema.apiSessions.createdAt, status: schema.interviews.status, total: schema.interviews.totalQuestions, overall: schema.interviews.overallScore, report: schema.interviews.report })
    .from(schema.apiSessions)
    .innerJoin(schema.interviews, eq(schema.apiSessions.interviewId, schema.interviews.id))
    .where(eq(schema.apiSessions.inviteId, id))
    .orderBy(desc(schema.apiSessions.createdAt));
  const counts = rows.length ? await db.select({ id: schema.turns.interviewId, n: sql<number>`count(*)::int` }).from(schema.turns).where(inArray(schema.turns.interviewId, rows.map((r) => r.id))).groupBy(schema.turns.interviewId) : [];
  const answered = new Map(counts.map((c) => [c.id, c.n]));
  return {
    invite,
    rows: rows.map((r) => ({ id: r.id, label: r.label, startedAt: r.startedAt, status: r.status, answered: answered.get(r.id) ?? 0, total: r.total, overall: r.overall ?? r.report?.overall ?? null, call: r.status === "completed" ? (r.report?.decision?.call ?? r.report?.verdict ?? null) : null })),
  };
}

export async function listInvites(ownerId: string) {
  const db = await getDb();
  const rows = await db.select().from(schema.invites).where(eq(schema.invites.ownerId, ownerId)).orderBy(desc(schema.invites.createdAt));
  const counts = rows.length
    ? await db
        .select({ id: schema.apiSessions.inviteId, started: sql<number>`count(*)::int`, done: sql<number>`count(*) filter (where ${schema.interviews.status} = 'completed')::int` })
        .from(schema.apiSessions)
        .innerJoin(schema.interviews, eq(schema.apiSessions.interviewId, schema.interviews.id))
        .where(inArray(schema.apiSessions.inviteId, rows.map((r) => r.id)))
        .groupBy(schema.apiSessions.inviteId)
    : [];
  const by = new Map(counts.map((c) => [c.id, c]));
  return rows.map((r) => ({ ...r, started: by.get(r.id)?.started ?? 0, done: by.get(r.id)?.done ?? 0 }));
}

export async function closeInvite(ownerId: string, id: string) {
  await owned(ownerId, id);
  const db = await getDb();
  await db.update(schema.invites).set({ closedAt: new Date() }).where(and(eq(schema.invites.id, id), isNull(schema.invites.closedAt)));
}

/** A spreadsheet will run a cell that starts with one of these as a formula. Names come from strangers. */
const safeCell = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);
const q = (s: string) => `"${safeCell(s).replace(/"/g, '""')}"`;

export async function rosterCsv(ownerId: string, id: string) {
  const { rows } = await roster(ownerId, id);
  const head = "Candidate,Started (UTC),Status,Answered,Questions,Overall,Call";
  const lines = rows.map((r, i) => [q(r.label ?? `Candidate ${rows.length - i}`), q(r.startedAt.toISOString()), q(r.status), r.answered, r.total, r.overall === null ? "" : Math.round(r.overall), q(r.call ?? "")].join(","));
  return [head, ...lines].join("\r\n") + "\r\n";
}
