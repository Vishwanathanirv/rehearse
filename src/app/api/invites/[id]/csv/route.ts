import { handle, HttpError, requireUser } from "@/lib/http";
import { rosterCsv } from "@/lib/api/invites";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const s = await requireUser();
  if (s.guest) throw new HttpError(403, "Create an account to manage invite links.");
  const csv = await rosterCsv(s.sub, (await params).id);
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="invite-roster.csv"', "Cache-Control": "no-store" } });
});
