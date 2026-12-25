#!/usr/bin/env bash
# Writes a dump of the database: scripts/backup.sh FOLDER, with DATABASE_URL set
set -euo pipefail

if [[ $# -ne 1 || -z ${DATABASE_URL:-} ]]; then
  echo "Usage: DATABASE_URL=... scripts/backup.sh FOLDER" >&2
  exit 2
fi
mkdir -p "$1"
file="$1/shop-$(date -u +%Y%m%dT%H%M%SZ).dump"
pg_dump --format=custom --file="$file.part" "$DATABASE_URL"
mv "$file.part" "$file"
echo "$file"
