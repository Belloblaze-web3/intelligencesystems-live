#!/usr/bin/env bash
# Creates a local PostgreSQL role and databases for development and tests.
# Requires a running PostgreSQL (e.g. `sudo service postgresql start`).
set -euo pipefail
DB_USER="${DB_USER:-isa}"
DB_PASSWORD="${DB_PASSWORD:-isa}"
psql_admin() { sudo -u postgres psql -v ON_ERROR_STOP=1 -tAc "$1" 2>/dev/null; }
if ! psql_admin "SELECT 1" >/dev/null; then
  echo "PostgreSQL is not running. Start it first (sudo service postgresql start)." >&2
  exit 1
fi
psql_admin "DO \$\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${DB_USER}') THEN CREATE ROLE ${DB_USER} LOGIN PASSWORD '${DB_PASSWORD}' CREATEDB; END IF; END \$\$;" >/dev/null
for db in isa_dev isa_test; do
  if [ "$(psql_admin "SELECT 1 FROM pg_database WHERE datname = '${db}'")" != "1" ]; then
    sudo -u postgres createdb -O "${DB_USER}" "${db}"
    echo "Created database ${db}"
  else
    echo "Database ${db} already exists"
  fi
done
echo "Local database ready: postgres://${DB_USER}:${DB_PASSWORD}@localhost:5432/isa_dev"
