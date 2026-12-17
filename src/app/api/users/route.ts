import { z } from "zod";
import { db } from "@/lib/db";
import { route, readJson, HttpError } from "@/lib/api";
import { hashPassword, passwordProblem } from "@/lib/auth";

export const GET = route(async () => {
  const users = await db()`select id, username, name, role, active, created_at from users order by role desc, name`;
  return { users };
}, { role: "owner" });

const schema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(80),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,32}$/, "Username: 3–32 letters, numbers, dot, dash or underscore"),
  password: z.string().max(128),
  role: z.enum(["owner", "staff"]),
});

export const POST = route(async (req, { user }) => {
  const input = await readJson(req, schema);
  const problem = passwordProblem(input.password);
  if (problem) throw new HttpError(400, problem);
  const sql = db();
  const [exists] = await sql`select 1 from users where username = ${input.username}`;
  if (exists) throw new HttpError(409, "That username is taken");
  const [u] = await sql<{ id: number }[]>`
    insert into users (username, name, password_hash, role) values (${input.username}, ${input.name}, ${await hashPassword(input.password)}, ${input.role}) returning id`;
  await sql`insert into activity (user_id, action, detail) values (${user.id}, 'user.created', ${`Added ${input.role} ${input.name} (${input.username})`})`;
  return { id: u.id };
}, { role: "owner" });
