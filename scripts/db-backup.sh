#!/usr/bin/env bash
# Nightly/manual PostgreSQL backup with 14-day retention.
# Usage: DATABASE_URL=postgres://... BACKUP_DIR=/var/backups/isa bash scripts/db-backup.sh
# On Render, run it from a scheduled job or a machine with network access to the database
# (the free database plan has no backups; upgrade to the paid plan).
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to the database to back up}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$BACKUP_DIR/isa-$STAMP.sql.gz"
pg_dump --no-owner --no-privileges "$DATABASE_URL" | gzip -9 > "$FILE"
sha256sum "$FILE" > "$FILE.sha256"
echo "Wrote $FILE"
# Upload to off-site storage here (S3/R2) — a backup on the same disk is not a backup.
find "$BACKUP_DIR" -name 'isa-*.sql.gz*' -mtime +"$RETENTION_DAYS" -delete
