import { NextResponse } from "next/server";
import { handle, HttpError, requireUser } from "@/lib/http";
import { rotateKey } from "@/lib/api/v1";
import { rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export const POST = handle(async (_req: Request, { params }: Ctx) => {
  const s = await requireUser();
  if (s.guest) throw new HttpError(403, "Create an account to manage API keys.");
  if (!rateLimit(`rotate:${s.sub}`, 10, 60_000)) throw new HttpError(429, "Slow down a little and try again.");
  return NextResponse.json(await rotateKey(s.sub, (await params).id));
});
