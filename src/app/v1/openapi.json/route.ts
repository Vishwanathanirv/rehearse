import { NextResponse } from "next/server";
import { OPENAPI } from "@/lib/api/openapi";

export const runtime = "nodejs";

export const GET = () => NextResponse.json(OPENAPI, { headers: { "Cache-Control": "public, max-age=300" } });
