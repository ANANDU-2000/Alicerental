import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual, createHash } from "node:crypto";
import { z } from "zod";
import { db, IS_DEMO } from "@/lib/db";
import { seedDemo, demoAccounts } from "@/lib/demo";
import { assertSameOrigin, errorResponse, readJson, HttpError } from "@/lib/api";
import { createSession, hashPassword, passwordProblem } from "@/lib/auth";

const schema = z.object({
  setupToken: z.string().min(1, "Enter the setup code").max(200),
  name: z.string().trim().min(1, "Enter your name").max(80),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,32}$/, "Username: 3–32 letters, numbers, dot, dash or underscore"),
  password: z.string().max(128),
});

const digest = (s: string) => createHash("sha256").update(s).digest();

export async function GET() {
  try {
    const sql = db();
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from users`;
    if (IS_DEMO) {
      // The demo copy fills itself with sample data the first time it is opened.
      if (n === 0) await seedDemo(sql);
      return NextResponse.json({ needsSetup: false, configured: true, demo: true, demoAccounts: demoAccounts().map(({ username, name, role, password }) => ({ username, name, role, password })) });
    }
    return NextResponse.json({ needsSetup: n === 0, configured: !!process.env.SETUP_TOKEN, demo: false });
  } catch (err) {
    return errorResponse(err);
  }
}

/** Creates the first owner account. Works once, and only with SETUP_TOKEN from the server's environment. */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    if (IS_DEMO) throw new HttpError(404, "Not available in the demo");
    const input = await readJson(req, schema);
    const expected = process.env.SETUP_TOKEN;
    if (!expected) throw new HttpError(503, "Setup is not configured on the server (SETUP_TOKEN is missing)");
    if (!timingSafeEqual(digest(input.setupToken), digest(expected))) throw new HttpError(403, "The setup code is not correct");
    const problem = passwordProblem(input.password);
    if (problem) throw new HttpError(400, problem);
    const hash = await hashPassword(input.password);
    const sql = db();
    const id = await sql.begin(async (tx) => {
      await tx`lock table users in exclusive mode`;
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from users`;
      if (n > 0) throw new HttpError(409, "Setup is already complete. Sign in instead.");
      const [u] = await tx<{ id: number }[]>`
        insert into users (username, name, password_hash, role) values (${input.username}, ${input.name}, ${hash}, 'owner') returning id`;
      await tx`insert into activity (user_id, user_name, action, entity, entity_id, detail) values (${u.id}, ${input.name}, 'user.setup', 'user', ${String(u.id)}, ${"Owner account created"})`;
      return u.id;
    });
    await createSession(id, req.headers.get("user-agent"));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
