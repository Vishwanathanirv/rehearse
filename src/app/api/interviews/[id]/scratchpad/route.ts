import { NextResponse } from "next/server";
import { body, handle, HttpError, requireUser } from "@/lib/http";
import { ScratchInput } from "@/lib/validation";
import { saveScratch } from "@/lib/interview/service";
import { rateLimit } from "@/lib/rate-limit";
import { isScreening } from "@/lib/api/candidate";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** Keeps what the candidate chose to save from the scratchpad. A company's screen has no scratchpad. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const s = await requireUser();
  if (await isScreening(s.sub)) throw new HttpError(403, "Not available in this interview.");
  if (!rateLimit(`scratch:${s.sub}`, 20, 60_000)) throw new HttpError(429, "Slow down a little and try again.");
  const { id } = await params;
  const input = await body(req, ScratchInput);
  if (!input.code && !input.diagram) throw new HttpError(400, "There is nothing to save yet.");
  await saveScratch(s.sub, id, input);
  return NextResponse.json({ saved: true }, { status: 201 });
});
