import "server-only";
import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import { ConflictError, NotFoundError } from "@/lib/interview/service";
import { isJson } from "@/lib/request-guard";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public headers?: Record<string, string>,
  ) {
    super(message);
  }
}

const fail = (status: number, code: string, message: string, headers?: Record<string, string>) => NextResponse.json({ error: { code, message } }, { status, headers });

/**
 * Error shape for the public API: { error: { code, message } }. No cookies and no same-origin rule,
 * because callers are servers holding a key. Browsers get no CORS headers, so a key typed into a
 * web page cannot be used from it.
 */
export function v1<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (err) {
      if (err instanceof ApiError) return fail(err.status, err.code, err.message, err.headers);
      if (err instanceof ZodError) return fail(400, "invalid_request", err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).slice(0, 3).join("; "));
      if (err instanceof NotFoundError) return fail(404, "not_found", err.message);
      if (err instanceof ConflictError) return fail(409, "conflict", err.message);
      console.error("[v1]", (err as Error)?.name ?? "Error", (err as Error)?.message ?? String(err));
      return fail(500, "server_error", "Something went wrong. Please try again.");
    }
  };
}

export async function jsonBody<T>(req: Request, schema: ZodType<T>): Promise<T> {
  if (!isJson(req)) throw new ApiError(415, "unsupported_media_type", "Send the request body as application/json.");
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ApiError(400, "invalid_json", "The body is not valid JSON.");
  }
  return schema.parse(raw);
}
