import { NextResponse } from "next/server";
import { v1, jsonBody } from "@/lib/api/handle";
import { authenticate, CreateSession, createSession, limit } from "@/lib/api/v1";

export const runtime = "nodejs";

export const POST = v1(async (req: Request) => {
  const key = await authenticate(req);
  await limit(key, "create", 30);
  const input = await jsonBody(req, CreateSession);
  const { replay, session } = await createSession(key, input, req.headers.get("idempotency-key"), new URL(req.url).origin);
  return NextResponse.json(session, { status: replay ? 200 : 201, headers: replay ? { "Idempotent-Replayed": "true" } : undefined });
});
