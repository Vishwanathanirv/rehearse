import { NextResponse } from "next/server";
import { startSession } from "@/lib/auth/session";
import { verifyEmbed } from "@/lib/auth/token";
import { clientKey, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** The link a company gives a candidate. It signs them in as that one candidate and nothing else. */
export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;
  const url = new URL(req.url);
  if (!rateLimit(clientKey(req, "embed"), 30, 60_000)) return new NextResponse("Too many attempts. Try again in a minute.", { status: 429 });
  const claim = await verifyEmbed(url.searchParams.get("t"));
  if (!claim || claim.interviewId !== id) return new NextResponse("This interview link is not valid or has expired.", { status: 403 });
  await startSession({ sub: claim.candidateId, name: "Candidate", guest: true });
  return NextResponse.redirect(new URL(`/interview/${id}`, url.origin), 303);
}
