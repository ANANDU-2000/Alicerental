import { z } from "zod";
import { db } from "@/lib/db";
import { route, readJson, HttpError } from "@/lib/api";
import { hashPassword, passwordProblem } from "@/lib/auth";

const schema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  role: z.enum(["owner", "staff"]).optional(),
  active: z.boolean().optional(),
  password: z.string().max(128).optional(),
});

/** Owner edits a staff account: rename, change role, disable, or reset the password. */
export const PATCH = route<{ id: string }>(async (req, { user, params }) => {
  const id = Number(params.id);
  const input = await readJson(req, schema);
  const sql = db();
  return sql.begin(async (tx) => {
    const [target] = await tx<{ id: number; name: string; role: string; active: boolean }[]>`select id, name, role, active from users where id = ${id} for update`;
    if (!target) throw new HttpError(404, "User not found");
    if (id === user.id && (input.active === false || input.role === "staff")) {
      throw new HttpError(400, "You cannot disable or demote your own account");
    }
    if ((input.active === false || input.role === "staff") && target.role === "owner") {
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from users where role = 'owner' and active and id <> ${id}`;
      if (n === 0) throw new HttpError(400, "There must be at least one active owner");
    }
    let hash: string | null = null;
    if (input.password !== undefined) {
      const problem = passwordProblem(input.password);
      if (problem) throw new HttpError(400, problem);
      hash = await hashPassword(input.password);
    }
    await tx`update users set name = coalesce(${input.name ?? null}, name), role = coalesce(${input.role ?? null}, role),
             active = coalesce(${input.active ?? null}, active), password_hash = coalesce(${hash}, password_hash), updated_at = now()
             where id = ${id}`;
    if (input.active === false || hash) await tx`delete from sessions where user_id = ${id}`;
    const what = [input.active === false ? "disabled" : input.active === true ? "enabled" : "", hash ? "password reset" : "", input.role ? `role ${input.role}` : ""].filter(Boolean).join(", ");
    await tx`insert into activity (user_id, action, detail) values (${user.id}, 'user.updated', ${`Updated ${target.name}${what ? ": " + what : ""}`})`;
    return { ok: true };
  });
}, { role: "owner" });

