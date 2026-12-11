import { NextResponse } from "next/server";
import { z } from "zod";
import { body, handle, HttpError, requireUser } from "@/lib/http";
import { getDb, schema } from "@/lib/db";
import { allow } from "@/lib/rate-limit";

export const runtime = "nodejs";

const Timing = z
  .object({
    ackMs: z.number().int().min(0).max(120_000).optional(),
    nextMs: z.number().int().min(0).max(120_000).optional(),
    voice: z.enum(["natural", "browser"]),
  })
  .refine((t) => t.ackMs !== undefined || t.nextMs !== undefined, { message: "Send at least one timing." });

/** A browser reports how long his voice took to answer. Numbers only; it needs a call in progress, which keeps strangers out. */
export const POST = handle(async (req: Request) => {
  const s = await requireUser();
  if (!(await allow(`timing:${s.sub}`, 60, 60_000))) throw new HttpError(429, "Slow down a little and try again.");
  const t = await body(req, Timing);
  const db = await getDb();
  await db.insert(schema.turnTimings).values({ ackMs: t.ackMs ?? null, nextMs: t.nextMs ?? null, voice: t.voice });
  return NextResponse.json({ ok: true }, { status: 201 });
});
