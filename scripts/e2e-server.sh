#!/usr/bin/env bash
# Prepares a disposable database and starts the built server for Playwright end-to-end tests.
# Usage: bash scripts/e2e-server.sh   (requires `npm run build` first)
set -euo pipefail
export DATABASE_URL="${E2E_DATABASE_URL:-postgres://isa:isa@localhost:5432/isa_e2e}"
export NODE_ENV=test
export PORT="${E2E_PORT:-3100}"
export APP_ORIGIN="http://localhost:${PORT}"
export APP_SECRET="e2e-only-secret-e2e-only-secret-000000"
export MAIL_DRIVER=memory
export TEST_HOOKS_TOKEN=e2e-token
export RATE_LIMIT_DISABLED=true
export LOG_LEVEL=warn
export CONTENT_BETA_BANNER=true
# USDT credential payments (demo wallet, TRC20) so the credential pages are exercised end to end.
export USDT_WALLET_ADDRESS="${USDT_WALLET_ADDRESS:-TQmZk1a2b3c4d5e6f7g8h9j0kLmNoPqRsT}"
export USDT_NGN_RATE="${USDT_NGN_RATE:-1550}"

node --input-type=module -e '
import pg from "pg";
const url = new URL(process.env.DATABASE_URL);
const dbName = url.pathname.slice(1);
const admin = new URL(process.env.DATABASE_URL); admin.pathname = "/postgres";
const client = new pg.Client({ connectionString: admin.toString() });
await client.connect();
const exists = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
if (!exists.rowCount) await client.query(`CREATE DATABASE "${dbName.replace(/"/g, "")}"`);
await client.end();
'

npx tsx scripts/db-reset.ts >/dev/null
npx tsx scripts/content-seed.ts --published >/dev/null
npx tsx scripts/content-seed.ts --users-only --demo >/dev/null
npx tsx scripts/admin-create.ts --email admin@example.com --password "Admin-Password-2026!" --role owner >/dev/null
exec node dist/server/index.js
