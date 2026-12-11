import { NextResponse } from "next/server";
import { body, handle, HttpError, requireUser } from "@/lib/http";
import { NewInterviewInput } from "@/lib/validation";
import { createInterview, listInterviews } from "@/lib/interview/service";
import { targetsFrom } from "@/lib/interview/context";
import { rateLimit } from "@/lib/rate-limit";
import { denyScreening } from "@/lib/api/candidate";

export const runtime = "nodejs";

export const GET = handle(async () => {
  const s = await requireUser();
  await denyScreening(s.sub);
  const rows = await listInterviews(s.sub);
  return NextResponse.json({
    interviews: rows.map((r) => ({ id: r.id, role: r.role, level: r.level, focus: r.focus, status: r.status, overallScore: r.overallScore, createdAt: r.createdAt })),
  });
});

export const POST = handle(async (req: Request) => {
  const s = await requireUser();
  await denyScreening(s.sub);
  if (!rateLimit(`create:${s.sub}`, 10, 60 * 60_000)) throw new HttpError(429, "You've started a lot of interviews this hour. Take a break and try again soon.");
  const { resumeText, jdText, ...cfg } = await body(req, NewInterviewInput);
  // The text is read here to pick topics and then dropped: only the topic names go into the interview.
  const picked = resumeText?.trim() || jdText?.trim() ? targetsFrom(cfg.role, resumeText ?? "", jdText ?? "") : [];
  const row = await createInterview(s.sub, picked.length ? { ...cfg, targets: picked } : cfg);
  return NextResponse.json({ id: row.id, question: row.currentQuestion, provider: row.provider }, { status: 201 });
});
