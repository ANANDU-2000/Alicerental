#!/bin/sh
# Staging start-up. With DATABASE_URL set (a separate staging database, e.g. its own Neon
# project), data survives restarts and redeploys. Without it, a private Postgres inside the
# container is used and wiped on every restart. Never point this at the production database.
set -e
if [ -n "$DATABASE_URL" ]; then
  echo "[start] using the external staging database (data is kept between restarts)"
  node scripts/staging-guard.mjs
else
  echo "[start] no DATABASE_URL: using a temporary database inside the container (wiped on restart)"
  PGBIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
  PGDATA=/var/lib/alico-pg
  if [ ! -s "$PGDATA/PG_VERSION" ]; then
    mkdir -p "$PGDATA" && chown postgres "$PGDATA"
    su postgres -c "$PGBIN/initdb -D $PGDATA -A trust -U postgres" > /dev/null
  fi
  su postgres -c "$PGBIN/pg_ctl -D $PGDATA -o '-c listen_addresses=127.0.0.1 -k /tmp' -l /tmp/pg.log -w start"
  psql -h 127.0.0.1 -U postgres -tAc "select 1 from pg_database where datname = 'alico'" | grep -q 1 \
    || psql -h 127.0.0.1 -U postgres -qc "create database alico"
  export DATABASE_URL="postgres://postgres@127.0.0.1:5432/alico"
fi
node scripts/migrate.mjs --apply --yes
exec npx next start -H 0.0.0.0 -p "${PORT:-10000}"
