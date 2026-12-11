import { NextResponse } from "next/server";
import { handle, HttpError, requireUser } from "@/lib/http";
import { closeInvite } from "@/lib/api/invites";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export const DELETE = handle(async (_req: Request, { params }: Ctx) => {
  const s = await requireUser();
  if (s.guest) throw new HttpError(403, "Create an account to manage invite links.");
  await closeInvite(s.sub, (await params).id);
  return NextResponse.json({ ok: true });
});
