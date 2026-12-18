import postgres from "postgres";

declare global {
  // eslint-disable-next-line no-var
  var __ahSql: postgres.Sql | undefined;
}

/** Schema holding this deployment's data. "public" for the real app, e.g. "demo" for the demo copy. */
export const SCHEMA = (() => {
  const s = process.env.DB_SCHEMA || "public";
  if (!/^[a-z_][a-z0-9_]{0,30}$/.test(s)) throw new Error("DB_SCHEMA must be a simple lowercase name");
  return s;
})();
export const IS_DEMO = process.env.DEMO_MODE === "1" && SCHEMA !== "public";

function create() {
  const url = (SCHEMA !== "public" && process.env.DATABASE_URL_UNPOOLED) || process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  return postgres(url, {
    connection: { search_path: SCHEMA === "public" ? "public" : `${SCHEMA},public` },
    max: 3,
    idle_timeout: 20,
    connect_timeout: 15,
    prepare: false, // compatible with Neon's pooled (PgBouncer) endpoint
    onnotice: () => {},
    types: {
      // Keep calendar dates as plain YYYY-MM-DD strings (no timezone shifting).
      date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x },
    },
  });
}

export function db(): postgres.Sql {
  if (!globalThis.__ahSql) globalThis.__ahSql = create();
  return globalThis.__ahSql;
}

export type Tx = postgres.TransactionSql;

/**
 * Serialises requests that carry the same client reference (a double-tapped button, a retry after
 * a dropped connection, two devices syncing the same draft). The second request waits for the first
 * to commit, then finds its row and returns it instead of failing on the unique index.
 */
export async function lockClientRef(tx: Tx, ref: string) {
  await tx`select pg_advisory_xact_lock(hashtextextended(${ref}, 0))`;
}
