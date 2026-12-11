import { NextResponse } from "next/server";
import { body, handle, HttpError, requireUser } from "@/lib/http";
import { ClosingInput } from "@/lib/validation";
import { closeInterview } from "@/lib/interview/service";
import { allow } from "@/lib/rate-limit";
import { isScreening } from "@/lib/api/candidate";

export const runtime = "nodejs";
export const maxDuration = 30;
type Ctx = { params: Promise<{ id: string }> };

export const POST = handle(async (req: Request, { params }: Ctx) => {
  const s = await requireUser();
  if (!(await allow(`closing:${s.sub}`, 10, 60_000))) throw new HttpError(429, "Slow down a little and try again.");
  const { id } = await params;
  const { question } = await body(req, ClosingInput);
  const closing = await closeInterview(s.sub, id, question ?? "");
  if (await isScreening(s.sub)) return NextResponse.json({ closing: { reply: closing.reply, asked: closing.asked } });
  return NextResponse.json({ closing });
});
