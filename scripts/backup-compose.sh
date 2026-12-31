#!/bin/sh
set -eu
umask 077
out="backups/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p backups
mkdir "$out"
docker compose exec -T db pg_dump -U desk -d desk -Fc > "$out/desk.dump"
docker compose exec -T db pg_restore --list < "$out/desk.dump" > "$out/catalog.txt"
# Receipts are append-only. Copy after the database snapshot to include every referenced file.
docker compose exec -T worker tar -C /app/data --exclude='*.tmp' -cf - raw > "$out/raw.tar"
tar -tf "$out/raw.tar" > /dev/null
(cd "$out" && sha256sum desk.dump raw.tar > SHA256SUMS)
echo "$out"
