import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from "node:crypto";
import { cookies } from "next/headers";
import { db } from "./db";
import type { Permissions } from "./permissions";

const N = 16384, R = 8, P = 1, LEN = 64;
const MAXMEM = 64 * 1024 * 1024;

function scrypt(pw: string, salt: Buffer, len: number, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(pw, salt, len, { N: n, r, p, maxmem: MAXMEM }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

export const SESSION_COOKIE = "ah_session";
const SESSION_DAYS = 30;

export type Role = "owner" | "staff";
export interface SessionUser { id: number; staff_id: string; username: string; name: string; role: Role; permissions: Permissions }

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(pw, salt, LEN, N, R, P);
  return ["scrypt", N, R, P, salt.toString("base64"), hash.toString("base64")].join("$");
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, saltB64, hashB64] = stored.split("$");
  if (alg !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scrypt(pw, Buffer.from(saltB64, "base64"), expected.length, Number(n), Number(r), Number(p));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export async function createSession(userId: number, userAgent: string | null) {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db()`insert into sessions (id, user_id, expires_at, user_agent) values (${sha(token)}, ${userId}, ${expires}, ${userAgent?.slice(0, 200) ?? null})`;
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db()`delete from sessions where id = ${sha(token)}`;
  jar.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}

export async function currentUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token || token.length > 100) return null;
  const rows = await db()<SessionUser[]>`
    select u.id, u.staff_id, u.username, u.name, u.role, u.permissions
    from sessions s join users u on u.id = s.user_id
    where s.id = ${sha(token)} and s.expires_at > now() and u.active`;
  return rows[0] ?? null;
}

export async function revokeUserSessions(userId: number) {
  await db()`delete from sessions where user_id = ${userId}`;
}

/** Signs a user out everywhere except the device making this request. */
export async function revokeOtherSessions(userId: number) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? "";
  await db()`delete from sessions where user_id = ${userId} and id <> ${sha(token)}`;
}

export function passwordProblem(pw: string): string | null {
  if (pw.length < 8) return "Password must be at least 8 characters";
  if (pw.length > 128) return "Password is too long";
  return null;
}
