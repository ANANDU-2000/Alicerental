import { db, IS_DEMO, SCHEMA } from "@/lib/db";
import { route, HttpError } from "@/lib/api";
import { seedDemo } from "@/lib/demo";

/**
 * Wipes and refills the demo copy. Works only on a deployment set up as a demo
 * (DEMO_MODE=1 and a DB_SCHEMA other than "public"), so it can never touch real records.
 */
export const POST = route(async () => {
  if (!IS_DEMO || SCHEMA === "public") throw new HttpError(404, "Not available");
  const sql = db();
  const [{ schema }] = await sql<{ schema: string }[]>`select current_schema() as schema`;
  if (schema !== SCHEMA || schema === "public") throw new HttpError(500, "Refusing to reset: unexpected schema");
  await seedDemo(sql);
  return { ok: true };
}, { role: "owner" });
