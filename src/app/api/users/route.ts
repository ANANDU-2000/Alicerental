import { z } from "zod";
import { db } from "@/lib/db";
import { route, readJson, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { hashPassword, passwordProblem } from "@/lib/auth";
import { cleanPermissions } from "@/lib/permissions";

export const GET = route(async () => {
  const users = await db()`
    select u.id, u.staff_id, u.username, u.name, u.phone, u.role, u.permissions, u.active, u.version, u.created_at,
           (select max(a.at) from activity a where a.user_id = u.id) as last_active
    from users u order by u.role desc, u.staff_id`;
  return { users };
}, { perm: ["staff", "view"] });

const schema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(80),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,32}$/, "Username: 3–32 letters, numbers, dot, dash or underscore"),
  phone: z.string().trim().max(20).optional().nullable().transform((v) => v || null),
  password: z.string().max(128),
  role: z.enum(["owner", "staff"]),
  permissions: z.unknown().optional(),
});

export const POST = route(async (req, { user }) => {
  const input = await readJson(req, schema);
  if (input.role === "owner" && user.role !== "owner") throw new HttpError(403, "Only an owner can add another owner");
  const problem = passwordProblem(input.password);
  if (problem) throw new HttpError(400, problem);
  const permissions = input.role === "owner" ? {} : cleanPermissions(input.permissions);
  const sql = db();
  const [exists] = await sql`select 1 from users where username = ${input.username}`;
  if (exists) throw new HttpError(409, "That username is taken");
  const hash = await hashPassword(input.password);
  return sql.begin(async (tx) => {
    const [u] = await tx<{ id: number; staff_id: string }[]>`
      insert into users (username, name, phone, password_hash, role, permissions)
      values (${input.username}, ${input.name}, ${input.phone}, ${hash}, ${input.role}, ${tx.json(permissions as never)}) returning id, staff_id`;
    await audit(tx, user, { action: "user.created", entity: "user", entityId: u.id, detail: `Added ${input.role} ${input.name} (${u.staff_id}, ${input.username})`, after: { role: input.role, permissions } });
    return { id: u.id, staffId: u.staff_id };
  });
}, { perm: ["staff", "manage"] });
