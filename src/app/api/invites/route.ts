import { NextResponse } from "next/server";
import { body, handle, HttpError, requireUser } from "@/lib/http";
import { CreateInvite, createInvite } from "@/lib/api/invites";
import { rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

export const POST = handle(async (req: Request) => {
  const s = await requireUser();
  if (s.guest) throw new HttpError(403, "Create an account to make invite links.");
  if (!rateLimit(`invite:${s.sub}`, 10, 60 * 60_000)) throw new HttpError(429, "Slow down a little and try again.");
  const row = await createInvite(s.sub, await body(req, CreateInvite));
  return NextResponse.json({ id: row.id, url: `${new URL(req.url).origin}/join/${row.id}` }, { status: 201 });
});
