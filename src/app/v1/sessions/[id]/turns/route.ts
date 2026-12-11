import { NextResponse } from "next/server";
import { v1, jsonBody } from "@/lib/api/handle";
import { answerTurn, authenticate, limit, TurnInput } from "@/lib/api/v1";

export const runtime = "nodejs";
export const maxDuration = 30;
type Ctx = { params: Promise<{ id: string }> };

export const POST = v1(async (req: Request, { params }: Ctx) => {
  const key = await authenticate(req);
  await limit(key, "turn", 120);
  return NextResponse.json(await answerTurn(key, (await params).id, await jsonBody(req, TurnInput)));
});
