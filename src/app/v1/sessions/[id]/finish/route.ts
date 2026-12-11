import { NextResponse } from "next/server";
import { v1 } from "@/lib/api/handle";
import { authenticate, finish, limit } from "@/lib/api/v1";

export const runtime = "nodejs";
export const maxDuration = 30;
type Ctx = { params: Promise<{ id: string }> };

export const POST = v1(async (req: Request, { params }: Ctx) => {
  const key = await authenticate(req);
  await limit(key, "finish", 30);
  return NextResponse.json(await finish(key, (await params).id));
});
