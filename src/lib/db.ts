import postgres from "postgres";

declare global {
  // eslint-disable-next-line no-var
  var __ahSql: postgres.Sql | undefined;
}

function create() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  return postgres(url, {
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
