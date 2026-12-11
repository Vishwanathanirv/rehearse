import { NextResponse } from "next/server";
import { v1 } from "@/lib/api/handle";
import { authenticate, getSession, limit } from "@/lib/api/v1";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export const GET = v1(async (req: Request, { params }: Ctx) => {
  const key = await authenticate(req);
  await limit(key, "read", 120);
  return NextResponse.json(await getSession(key, (await params).id, new URL(req.url).origin));
});
