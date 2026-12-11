import { NextResponse } from "next/server";
import { v1 } from "@/lib/api/handle";
import { authenticate, limit, reportFor } from "@/lib/api/v1";

export const runtime = "nodejs";
export const maxDuration = 30;
type Ctx = { params: Promise<{ id: string }> };

export const GET = v1(async (req: Request, { params }: Ctx) => {
  const key = await authenticate(req);
  await limit(key, "read", 120);
  return NextResponse.json(await reportFor(key, (await params).id));
});
