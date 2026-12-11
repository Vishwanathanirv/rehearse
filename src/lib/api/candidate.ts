import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { HttpError } from "@/lib/http";

/**
 * True when this account exists only to sit one API interview. Its results belong to the company
 * that created the session, so the candidate is never shown a score, a verdict or the report.
 */
export async function isScreening(userId: string): Promise<boolean> {
  const db = await getDb();
  const [row] = await db.select({ id: schema.apiSessions.interviewId }).from(schema.apiSessions).where(eq(schema.apiSessions.candidateId, userId)).limit(1);
  return Boolean(row);
}

export async function denyScreening(userId: string) {
  if (await isScreening(userId)) throw new HttpError(403, "These results are shared with the team that invited you.");
}
