#!/bin/sh
# Starts the container's private Postgres (localhost only), applies migrations, then the app.
set -e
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
node scripts/migrate.mjs --apply --yes
exec npx next start -H 0.0.0.0 -p "${PORT:-10000}"
