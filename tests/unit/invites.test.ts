import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("server-only", () => ({}));
process.env.PGLITE_DIR = "memory";
delete process.env.GEMINI_API_KEY;
process.env.AUTH_SECRET = "test-secret-test-secret-test-secret-123";

type Inv = typeof import("@/lib/api/invites");
let inv: Inv;
let owner: string;
let other: string;
const O = "https://rehearse.test";
const cfg = { name: "Spring cohort", role: "backend" as const, level: "junior" as const, focus: "technical" as const, totalQuestions: 4, strictness: "standard" as const };

beforeAll(async () => {
  const { getDb, schema } = await import("@/lib/db");
  const db = await getDb();
  const [a] = await db.insert(schema.users).values({ email: "mentor@example.test", name: "Mentor" }).returning();
  const [b] = await db.insert(schema.users).values({ email: "other@example.test", name: "Other" }).returning();
  owner = a.id;
  other = b.id;
  inv = await import("@/lib/api/invites");
}, 60_000);

describe("an invite link", () => {
  it("makes a key nobody can see or use, and keeps it out of the key list", async () => {
    const row = await inv.createInvite(owner, cfg);
    const { listKeys } = await import("@/lib/api/v1");
    expect(await listKeys(owner)).toEqual([]);
    const { getDb, schema } = await import("@/lib/db");
    const keys = await (await getDb()).select().from(schema.apiKeys);
    const k = keys.find((x) => x.id === row.keyId)!;
    expect(k.internal).toBe(true);
    const { authenticate } = await import("@/lib/api/v1");
    for (const guess of ["rk_live_" + "a".repeat(32), k.prefix]) await expect(authenticate(new Request(O, { headers: { authorization: `Bearer ${guess}` } }))).rejects.toMatchObject({ status: 401 });
  });

  it("gives every visitor their own interview, with the name they chose, and nothing else about them", async () => {
    const row = await inv.createInvite(owner, { ...cfg, name: "Fall cohort" });
    const one = await inv.join(row.id, "Asha", O);
    const two = await inv.join(row.id, "  Ravi\u0000  K  ", O);
    const none = await inv.join(row.id, undefined, O);
    expect(new Set([one.candidateUrl, two.candidateUrl, none.candidateUrl]).size).toBe(3);
    for (const u of [one, two, none]) expect(u.candidateUrl).toMatch(/^https:\/\/rehearse\.test\/embed\/[0-9a-f-]{36}\?t=/);
    const { rows, invite } = await inv.roster(owner, row.id);
    expect(invite.name).toBe("Fall cohort");
    expect(rows.map((r) => r.label ?? "(none)").sort()).toEqual(["(none)", "Asha", "Ravi K"]);
    expect(rows.every((r) => r.status === "active" && r.answered === 0 && r.total === 4 && r.overall === null && r.call === null)).toBe(true);
    const list = await inv.listInvites(owner);
    expect(list.find((l) => l.id === row.id)).toMatchObject({ started: 3, done: 0 });
  }, 60_000);

  it("refuses at its limit, and once closed, and says so before anyone starts", async () => {
    const row = await inv.createInvite(owner, { ...cfg, name: "Small" });
    const { getDb, schema } = await import("@/lib/db");
    const { eq } = await import("drizzle-orm");
    await (await getDb()).update(schema.invites).set({ cap: 2 }).where(eq(schema.invites.id, row.id));
    await inv.join(row.id, "a", O);
    await inv.join(row.id, "b", O);
    expect((await inv.inviteView(row.id)).open).toBe(false);
    await expect(inv.join(row.id, "c", O)).rejects.toMatchObject({ status: 409 });

    const row2 = await inv.createInvite(owner, { ...cfg, name: "Closing" });
    expect((await inv.inviteView(row2.id)).open).toBe(true);
    await inv.closeInvite(owner, row2.id);
    expect((await inv.inviteView(row2.id)).open).toBe(false);
    await expect(inv.join(row2.id, "x", O)).rejects.toMatchObject({ status: 410 });
  }, 60_000);

  it("shows the roster and the closing only to its owner, and treats a bad id as not found", async () => {
    const row = await inv.createInvite(owner, { ...cfg, name: "Private" });
    await expect(inv.roster(other, row.id)).rejects.toMatchObject({ status: 404 });
    await expect(inv.closeInvite(other, row.id)).rejects.toMatchObject({ status: 404 });
    await expect(inv.rosterCsv(other, row.id)).rejects.toMatchObject({ status: 404 });
    await expect(inv.inviteView("not-a-uuid")).rejects.toMatchObject({ status: 404 });
    await expect(inv.join("00000000-0000-4000-8000-000000000000", "x", O)).rejects.toMatchObject({ status: 404 });
  });

  it("caps how many open invites one person holds", async () => {
    const { getDb, schema } = await import("@/lib/db");
    const [u] = await (await getDb()).insert(schema.users).values({ email: "many@example.test", name: "Many" }).returning();
    for (let i = 0; i < 20; i++) await inv.createInvite(u.id, { ...cfg, name: `n${i}` });
    await expect(inv.createInvite(u.id, { ...cfg, name: "one too many" })).rejects.toMatchObject({ status: 409 });
  }, 60_000);

  it("exports a spreadsheet that cannot run a stranger's name as a formula", async () => {
    const row = await inv.createInvite(owner, { ...cfg, name: "Export" });
    await inv.join(row.id, '=HYPERLINK("http://x","click")', O);
    await inv.join(row.id, 'Priya "PK" Nair', O);
    const csv = await inv.rosterCsv(owner, row.id);
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe("Candidate,Started (UTC),Status,Answered,Questions,Overall,Call");
    expect(lines).toHaveLength(3);
    expect(csv).not.toMatch(/(^|,)"=HYPERLINK/m);
    expect(csv).toContain(`"'=HYPERLINK(""http://x"",""click"")"`);
    expect(csv).toContain(`"Priya ""PK"" Nair"`);
  }, 60_000);
});
