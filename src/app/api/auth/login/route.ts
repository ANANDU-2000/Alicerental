import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { assertSameOrigin, errorResponse, readJson, HttpError } from "@/lib/api";
import { createSession, verifyPassword } from "@/lib/auth";
import { can, type Permissions } from "@/lib/permissions";

const schema = z.object({
  username: z.string().trim().toLowerCase().min(1, "Enter your username").max(32),
  password: z.string().min(1, "Enter your password").max(128),
});

// Hash of a random password; used so unknown usernames take as long as known ones.
const DUMMY = "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$" + "A".repeat(86) + "==";

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const { username, password } = await readJson(req, schema);
    const sql = db();
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null;
    const [{ fails }] = await sql<{ fails: number }[]>`
      select count(*)::int as fails from login_attempts
      where username = ${username} and not success and at > now() - interval '15 minutes'`;
    if (fails >= 8) throw new HttpError(429, "Too many wrong attempts. Wait 15 minutes and try again.");
    const [user] = await sql<{ id: number; password_hash: string; active: boolean; role: string; permissions: Permissions | null }[]>`
      select id, password_hash, active, role, permissions from users where username = ${username}`;
    const ok = await verifyPassword(password, user?.password_hash ?? DUMMY).catch(() => false);
    const success = !!user && user.active && ok;
    await sql`insert into login_attempts (username, ip, success) values (${username}, ${ip}, ${success})`;
    if (!success) throw new HttpError(401, "Wrong username or password");
    await createSession(user.id, req.headers.get("user-agent"));
    await sql`delete from login_attempts where at < now() - interval '30 days'`;
    await sql`delete from sessions where expires_at < now()`;
    // The owner starts on the business overview, cleaning staff on the housekeeping board, everyone else on Today.
    const home = user.role === "owner" ? "/owner" : !can(user, "bookings", "view") && can(user, "cleaning", "view") ? "/housekeeping" : "/";
    return NextResponse.json({ ok: true, home });
  } catch (err) {
    return errorResponse(err);
  }
}
