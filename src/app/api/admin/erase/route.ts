import { z } from "zod";
import { db, IS_DEMO } from "@/lib/db";
import { route, readJson, HttpError } from "@/lib/api";
import { endSession } from "@/lib/auth";

const ERASE_PHRASE = "ERASE EVERYTHING";
const schema = z.object({ confirm: z.string() });

/**
 * Owner only. Removes every row from every table (accounts, rooms, prices, bookings, money,
 * files, history) and keeps the tables themselves, so the app opens on first-time setup again.
 * It cannot be undone, so it needs the phrase typed exactly.
 */
export const POST = route(async (req) => {
  if (IS_DEMO) throw new HttpError(404, "Use Reset demo on the test copy");
  const { confirm } = await readJson(req, schema);
  if (confirm !== ERASE_PHRASE) throw new HttpError(400, `Type ${ERASE_PHRASE} to confirm`);
  const sql = db();
  await sql.begin(async (tx) => {
    const tables = await tx<{ t: string }[]>`
      select tablename as t from pg_tables where schemaname = current_schema() and tablename <> 'schema_migrations'`;
    if (!tables.length) return;
    await tx.unsafe(`truncate table ${tables.map((r) => `"${r.t.replace(/"/g, "")}"`).join(", ")} restart identity cascade`);
  });
  await endSession();
  return { ok: true };
}, { role: "owner" });
