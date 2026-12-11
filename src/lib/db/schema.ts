import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  real,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import type { AnswerEvaluation, FinalReport } from "@/lib/interview/types";
import type { ScratchPayload } from "@/lib/validation";

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash"),
    isGuest: integer("is_guest").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("users_email_idx").on(t.email)],
);

export const interviews = pgTable(
  "interviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    level: text("level").notNull(),
    focus: text("focus").notNull(),
    totalQuestions: integer("total_questions").notNull(),
    status: text("status").notNull().default("active"),
    provider: text("provider").notNull(),
    currentQuestion: jsonb("current_question").$type<import("@/lib/interview/types").AskedQuestion | null>(),
    overallScore: real("overall_score"),
    report: jsonb("report").$type<FinalReport | null>(),
    targets: jsonb("targets").$type<string[] | null>(),
    strictness: text("strictness"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [index("interviews_user_idx").on(t.userId, t.createdAt)],
);

export const turns = pgTable(
  "turns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    interviewId: uuid("interview_id")
      .notNull()
      .references(() => interviews.id, { onDelete: "cascade" }),
    idx: integer("idx").notNull(),
    questionId: text("question_id").notNull(),
    question: text("question").notNull(),
    kind: text("kind").notNull(),
    isFollowUp: integer("is_follow_up").notNull().default(0),
    answer: text("answer").notNull(),
    durationSec: real("duration_sec").notNull(),
    evaluation: jsonb("evaluation").$type<AnswerEvaluation>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("turns_interview_idx").on(t.interviewId, t.idx)],
);

/** What a candidate chose to keep from the scratchpad: numbers and questions, never their code. */
export const scratchNotes = pgTable("scratch_notes", {
  id: uuid("id").primaryKey().defaultRandom(),
  interviewId: uuid("interview_id")
    .notNull()
    .references(() => interviews.id, { onDelete: "cascade" }),
  payload: jsonb("payload").$type<ScratchPayload>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A tenant's API key. Only the SHA-256 of the key is stored. */
export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    prefix: text("prefix").notNull(),
    hash: text("hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** A key made for an invite link. Its secret is never shown or kept, so nothing outside can use it. */
    internal: boolean("internal").notNull().default(false),
    /** The webhook signing secret, encrypted. Empty on keys made before per-key secrets, which use the derived one until rotated. */
    webhookSecretEnc: text("webhook_secret_enc"),
  },
  (t) => [uniqueIndex("api_keys_hash_idx").on(t.hash)],
);

/**
 * How long his voice took to answer, measured in a visitor's browser. Two numbers and a voice kind, nothing about the
 * person or the interview, so there is nothing to protect and nothing to link back.
 */
export const turnTimings = pgTable("turn_timings", {
  id: uuid("id").primaryKey().defaultRandom(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  ackMs: integer("ack_ms"),
  nextMs: integer("next_ms"),
  voice: text("voice").notNull(),
});

/** An interview made through the API: who made it, who sits it, where the result goes. */
export type InviteConfig = { role: string; level: string; focus: string; totalQuestions: number; strictness: "standard" | "bar_raiser" };

/** A link a mentor or placement cell shares. Each visitor who starts it gets their own session. */
export const invites = pgTable(
  "invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    keyId: uuid("key_id")
      .notNull()
      .references(() => apiKeys.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    config: jsonb("config").$type<InviteConfig>().notNull(),
    cap: integer("cap").notNull().default(100),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("invites_owner_idx").on(t.ownerId, t.createdAt)],
);

export const apiSessions = pgTable(
  "api_sessions",
  {
    interviewId: uuid("interview_id")
      .primaryKey()
      .references(() => interviews.id, { onDelete: "cascade" }),
    keyId: uuid("key_id")
      .notNull()
      .references(() => apiKeys.id, { onDelete: "cascade" }),
    candidateId: uuid("candidate_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    idempotencyKey: text("idempotency_key"),
    webhookUrl: text("webhook_url"),
    requestHash: text("request_hash"),
    inviteId: uuid("invite_id").references(() => invites.id, { onDelete: "set null" }),
    /** What the candidate chose to be called. Free text from them, shown only to whoever made the invite. */
    label: text("label"),
    delivery: jsonb("delivery").$type<{ eventId: string; claimedAt?: string; attempts: { at: string; status: number | null; error?: string }[]; deliveredAt: string | null } | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("api_sessions_idem_idx").on(t.keyId, t.idempotencyKey)],
);

export type User = typeof users.$inferSelect;
export type Interview = typeof interviews.$inferSelect;
export type Turn = typeof turns.$inferSelect;

/** Idempotent DDL kept next to the schema so a fresh database bootstraps itself. */
export const BOOTSTRAP_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  name text NOT NULL,
  password_hash text,
  is_guest integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_idx ON users (email);

CREATE TABLE IF NOT EXISTS interviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL,
  level text NOT NULL,
  focus text NOT NULL,
  total_questions integer NOT NULL,
  status text NOT NULL DEFAULT 'active',
  provider text NOT NULL,
  current_question jsonb,
  overall_score real,
  report jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS interviews_user_idx ON interviews (user_id, created_at);
ALTER TABLE interviews ADD COLUMN IF NOT EXISTS targets jsonb;
ALTER TABLE interviews ADD COLUMN IF NOT EXISTS strictness text;

CREATE TABLE IF NOT EXISTS api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  prefix text NOT NULL,
  hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS api_keys_hash_idx ON api_keys (hash);

ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS internal boolean NOT NULL DEFAULT false;
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS webhook_secret_enc text;

CREATE TABLE IF NOT EXISTS turn_timings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  at timestamptz NOT NULL DEFAULT now(),
  ack_ms integer,
  next_ms integer,
  voice text NOT NULL
);
CREATE INDEX IF NOT EXISTS turn_timings_at_idx ON turn_timings (at);

CREATE TABLE IF NOT EXISTS invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key_id uuid NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
  name text NOT NULL,
  config jsonb NOT NULL,
  cap integer NOT NULL DEFAULT 100,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invites_owner_idx ON invites (owner_id, created_at);

CREATE TABLE IF NOT EXISTS api_sessions (
  interview_id uuid PRIMARY KEY REFERENCES interviews(id) ON DELETE CASCADE,
  key_id uuid NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
  candidate_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idempotency_key text,
  webhook_url text,
  delivery jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE api_sessions ADD COLUMN IF NOT EXISTS request_hash text;
ALTER TABLE api_sessions ADD COLUMN IF NOT EXISTS invite_id uuid REFERENCES invites(id) ON DELETE SET NULL;
ALTER TABLE api_sessions ADD COLUMN IF NOT EXISTS label text;
CREATE UNIQUE INDEX IF NOT EXISTS api_sessions_idem_idx ON api_sessions (key_id, idempotency_key);

CREATE TABLE IF NOT EXISTS scratch_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  interview_id uuid NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS scratch_notes_interview_idx ON scratch_notes (interview_id, created_at);

CREATE TABLE IF NOT EXISTS turns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  interview_id uuid NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  idx integer NOT NULL,
  question_id text NOT NULL,
  question text NOT NULL,
  kind text NOT NULL,
  is_follow_up integer NOT NULL DEFAULT 0,
  answer text NOT NULL,
  duration_sec real NOT NULL,
  evaluation jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS turns_interview_idx ON turns (interview_id, idx);
`;
