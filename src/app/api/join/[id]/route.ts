import { NextResponse } from "next/server";
import { z } from "zod";
import { body, handle, HttpError } from "@/lib/http";
import { join } from "@/lib/api/invites";
import { clientKey, allow } from "@/lib/rate-limit";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** Public: anyone with the link may start. Each start makes one session, so it is limited by address. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  if (!(await allow(clientKey(req, "join"), 8, 60_000))) throw new HttpError(429, "Too many starts. Try again in a minute.");
  const { label } = await body(req, z.object({ label: z.string().max(120).optional() }));
  const out = await join((await params).id, label, new URL(req.url).origin);
  return NextResponse.json(out, { status: 201 });
});
