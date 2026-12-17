import { z } from "zod";
import { db } from "@/lib/db";
import { route, readJson, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { hashPassword, passwordProblem } from "@/lib/auth";
import { cleanPermissions } from "@/lib/permissions";

const schema = z.object({
  version: z.number().int().positive(),
  name: z.string().trim().min(1).max(80).optional(),
  phone: z.string().trim().max(20).optional().nullable(),
  role: z.enum(["owner", "staff"]).optional(),
  active: z.boolean().optional(),
  permissions: z.unknown().optional(),
  password: z.string().max(128).optional(),
});

/** Edit a staff account: details, permissions, role, access on/off, password reset. */
export const PATCH = route<{ id: string }>(async (req, { user, params }) => {
  const id = Number(params.id);
  const input = await readJson(req, schema);
  const sql = db();
  let hash: string | null = null;
  if (input.password !== undefined) {
    const problem = passwordProblem(input.password);
    if (problem) throw new HttpError(400, problem);
    hash = await hashPassword(input.password);
  }
  return sql.begin(async (tx) => {
    const [t] = await tx<{ id: number; staff_id: string; name: string; phone: string | null; role: string; active: boolean; permissions: Record<string, string[]>; version: number }[]>`
      select id, staff_id, name, phone, role, active, permissions, version from users where id = ${id} for update`;
    if (!t) throw new HttpError(404, "User not found");
    if (t.version !== input.version) throw new HttpError(409, "Someone else changed this account. Reload and try again.", "stale");
    if (user.role !== "owner" && (t.role === "owner" || input.role === "owner")) throw new HttpError(403, "Only an owner can change an owner account");
    if (id === user.id && (input.active === false || input.role === "staff")) throw new HttpError(400, "You cannot disable or demote your own account");
    if (id === user.id && input.permissions !== undefined && user.role !== "owner") throw new HttpError(400, "You cannot change your own permissions");
    if ((input.active === false || input.role === "staff") && t.role === "owner") {
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from users where role = 'owner' and active and id <> ${id}`;
      if (n === 0) throw new HttpError(400, "There must be at least one active owner");
    }
    const role = input.role ?? t.role;
    const permissions = input.permissions !== undefined ? cleanPermissions(input.permissions) : t.permissions;
    await tx`update users set name = ${input.name ?? t.name}, phone = ${input.phone === undefined ? t.phone : input.phone || null}, role = ${role},
             active = ${input.active ?? t.active}, permissions = ${tx.json((role === "owner" ? {} : permissions) as never)},
             password_hash = coalesce(${hash}, password_hash), version = version + 1, updated_at = now() where id = ${id}`;
    // Signing out everywhere on disable, password reset or permission change makes the change take effect at once.
    if (input.active === false || hash) await tx`delete from sessions where user_id = ${id}`;
    const what: string[] = [];
    if (input.active === false) what.push("access revoked");
    if (input.active === true && !t.active) what.push("access restored");
    if (hash) what.push("password reset");
    if (input.role && input.role !== t.role) what.push(`role ${t.role} → ${input.role}`);
    if (input.permissions !== undefined && JSON.stringify(permissions) !== JSON.stringify(t.permissions)) what.push("permissions changed");
    if (input.name && input.name !== t.name) what.push(`renamed to ${input.name}`);
    await audit(tx, user, {
      action: input.permissions !== undefined ? "user.permissions" : "user.updated",
      entity: "user",
      entityId: id,
      detail: `${t.name} (${t.staff_id})${what.length ? ": " + what.join(", ") : " updated"}`,
      before: { role: t.role, active: t.active, permissions: t.permissions },
      after: { role, active: input.active ?? t.active, permissions: role === "owner" ? {} : permissions },
    });
    return { ok: true };
  });
}, { perm: ["staff", "manage"] });
