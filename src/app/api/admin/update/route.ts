import { db } from "@/lib/db";
import { route, HttpError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { EXPECTED_MIGRATIONS } from "@/lib/migrations";
import { ADDITIVE_UPDATES } from "@/lib/app-updates";

async function pending() {
  const sql = db();
  const applied = (await sql`select name from schema_migrations`.catch(() => [])).map((r) => r.name as string);
  return EXPECTED_MIGRATIONS.filter((m) => !applied.includes(m));
}

/** Which database updates this version of the app is waiting for. Owner only. */
export const GET = route(async () => ({ pending: await pending() }), { role: "owner" });

/**
 * Applies the waiting updates, oldest first, each in its own transaction. Refuses anything that
 * isn't on the small additive list; those still go through scripts/migrate.mjs after a backup.
 */
export const POST = route(async (_req, { user }) => {
  const sql = db();
  const todo = await pending();
  if (!todo.length) return { applied: [] };
  const manual = todo.filter((m) => !ADDITIVE_UPDATES[m]);
  if (manual.length) throw new HttpError(409, `These updates must be applied with the migration script: ${manual.join(", ")}`, "manual");
  for (const name of todo) {
    await sql.begin(async (tx) => {
      await tx.unsafe(ADDITIVE_UPDATES[name]);
      await tx`insert into schema_migrations (name) values (${name})`;
    });
    await audit(sql, user, { action: "database.updated", entity: "database", entityId: name, detail: `Database update applied: ${name}` });
  }
  return { applied: todo };
}, { role: "owner" });
