import { NextResponse } from "next/server";
import { z } from "zod";
import { body, handle, HttpError, requireUser } from "@/lib/http";
import { createKey, listKeys } from "@/lib/api/v1";
import { allow } from "@/lib/rate-limit";

export const runtime = "nodejs";

async function person() {
  const s = await requireUser();
  if (s.guest) throw new HttpError(403, "Create an account to get API keys.");
  return s;
}

export const GET = handle(async () => NextResponse.json({ keys: await listKeys((await person()).sub) }));

export const POST = handle(async (req: Request) => {
  const s = await person();
  if (!(await allow(`keys:${s.sub}`, 10, 60_000))) throw new HttpError(429, "Slow down a little and try again.");
  const { name } = await body(req, z.object({ name: z.string().trim().max(60).default("Key") }));
  if ((await listKeys(s.sub)).filter((k) => !k.revoked).length >= 5) throw new HttpError(409, "You can have five active keys. Revoke one first.");
  return NextResponse.json(await createKey(s.sub, name), { status: 201 });
});
