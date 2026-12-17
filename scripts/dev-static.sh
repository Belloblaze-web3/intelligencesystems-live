#!/usr/bin/env bash
# Platform preview: builds the web app and serves it together with the API on PORT (default 3000),
# using a local development database when DATABASE_URL is not provided.
set -euo pipefail
cd "$(dirname "$0")/.."
export PORT="${PORT:-3000}"
export NODE_ENV=development
export APP_ORIGIN="${APP_ORIGIN:-http://localhost:${PORT}}"
export APP_SECRET="${APP_SECRET:-local-preview-secret-local-preview-secret-0000}"
export PG_SSL_MODE="${PG_SSL_MODE:-disable}"
export MAIL_DRIVER="${MAIL_DRIVER:-console}"
export DATABASE_URL="${DATABASE_URL:-postgres://isa:isa@localhost:5432/isa_dev}"
npm run build:web
exec npx tsx watch src/server/index.ts
