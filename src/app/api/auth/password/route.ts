import { z } from "zod";
import { db } from "@/lib/db";
import { route, readJson, HttpError } from "@/lib/api";
import { hashPassword, verifyPassword, passwordProblem, revokeOtherSessions } from "@/lib/auth";

const schema = z.object({ current: z.string().min(1).max(128), next: z.string().max(128) });

/** Change your own password. Other sessions of this user are signed out. */
export const POST = route(async (req, { user }) => {
  const { current, next } = await readJson(req, schema);
  const problem = passwordProblem(next);
  if (problem) throw new HttpError(400, problem);
  const sql = db();
  const [row] = await sql<{ password_hash: string }[]>`select password_hash from users where id = ${user.id}`;
  if (!row || !(await verifyPassword(current, row.password_hash))) throw new HttpError(400, "Current password is wrong");
  await sql`update users set password_hash = ${await hashPassword(next)}, updated_at = now() where id = ${user.id}`;
  await revokeOtherSessions(user.id);
  return { ok: true };
});
