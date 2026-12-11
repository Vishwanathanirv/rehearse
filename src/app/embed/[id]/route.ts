import { NextResponse } from "next/server";
import { getSession, startSession } from "@/lib/auth/session";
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
  // Opening a candidate link must not sign out someone who is already signed in. A link in an image or a redirect could do that.
  const current = await getSession();
  if (current && !current.guest) return new NextResponse("You are signed in to Rehearse. Open this link in a private window, or sign out first.", { status: 409, headers: { "Referrer-Policy": "no-referrer" } });
  await startSession({ sub: claim.candidateId, name: "Candidate", guest: true });
  const res = NextResponse.redirect(new URL(`/interview/${id}`, url.origin), 303);
  res.headers.set("Referrer-Policy", "no-referrer"); // the link carries its token in the address
  return res;
}
