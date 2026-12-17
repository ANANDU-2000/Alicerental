import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodTypeAny, type z } from "zod";
import { currentUser, type SessionUser } from "./auth";
import { can, type Module, type Action } from "./permissions";

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

type Ctx<P> = { params: Promise<P> };
type Handler<P> = (req: NextRequest, args: { user: SessionUser; params: P }) => Promise<unknown>;

interface Opts {
  role?: "owner" | "any";
  /** Permission needed, e.g. ["bookings", "create"]. Checked on the server for every request. */
  perm?: [Module, Action];
}

export function requirePerm(user: SessionUser, module: Module, action: Action) {
  if (!can(user, module, action)) throw new HttpError(403, "You don't have permission to do this. Ask the owner.", "forbidden");
}

/** Wraps an API route: auth, same-origin check for writes, uniform error responses. */
export function route<P = Record<string, string>>(handler: Handler<P>, opts: Opts = {}) {
  return async (req: NextRequest, ctx: Ctx<P>) => {
    try {
      if (req.method !== "GET" && req.method !== "HEAD") assertSameOrigin(req);
      const user = await currentUser();
      if (!user) throw new HttpError(401, "Please sign in again", "unauthenticated");
      if (opts.role === "owner" && user.role !== "owner") throw new HttpError(403, "Only the owner can do this", "forbidden");
      if (opts.perm) requirePerm(user, opts.perm[0], opts.perm[1]);
      const params = (await ctx.params) as P;
      const out = await handler(req, { user, params });
      if (out instanceof Response) return out;
      return NextResponse.json(out ?? { ok: true }, { headers: { "Cache-Control": "no-store" } });
    } catch (err) {
      return errorResponse(err);
    }
  };
}

export function assertSameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  let ok = false;
  try {
    ok = !!origin && !!host && new URL(origin).host === host;
  } catch {
    ok = false;
  }
  if (!ok) throw new HttpError(403, "Request blocked");
}

export function errorResponse(err: unknown) {
  if (err instanceof HttpError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
  }
  if (err instanceof ZodError) {
    const first = err.issues[0];
    return NextResponse.json({ error: first?.message ?? "Invalid input", field: first?.path.join("."), code: "invalid" }, { status: 400 });
  }
  const pg = err as { code?: string };
  if (pg?.code === "23P01") {
    return NextResponse.json({ error: "This room is already booked for some of those nights", code: "overlap" }, { status: 409 });
  }
  if (pg?.code === "23514" || pg?.code === "22P02" || pg?.code === "22007" || pg?.code === "22008") {
    return NextResponse.json({ error: "Some details are not valid. Check the form and try again.", code: "invalid" }, { status: 400 });
  }
  console.error("[api] unexpected error", err);
  return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}

export async function readJson<S extends ZodTypeAny>(req: NextRequest, schema: S): Promise<z.infer<S>> {
  let data: unknown;
  try {
    data = await req.json();
  } catch {
    throw new HttpError(400, "Invalid request body");
  }
  return schema.parse(data);
}
