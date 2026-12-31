# Deployment and recovery

Run commands from the repository root. Keep the existing Windows installation on SQLite until cutover. Docker Compose starts an independent PostgreSQL database. It never mounts desk.db. Avoid running two workers for the same feed during cutover.

## Windows and SQLite

Keep Python 3.12, the existing scheduled task and the local server for normal desktop use. Use PowerShell for the following steps. The backup command uses SQLite online backup and checks integrity and foreign keys. Run daily and before upgrades. A backup is complete only after its checksum file appears.

```powershell
$backup = .\.venv\Scripts\python.exe -m backend.backup --with-receipts
if ($LASTEXITCODE -ne 0) { throw 'Backup failed' }
.\.venv\Scripts\python.exe -m backend.restore_check $backup
if ($LASTEXITCODE -ne 0) { throw 'Restore drill failed' }
```

The paired backup contains a database, a .raw.tar receipt archive and two SHA-256 files. The drill reads a trusted local backup into a temporary directory, checks integrity and foreign keys, and runs the source and model audits against the copy. It starts no workers. Keep the four files together. For older archives named with -raw.tar, copy the archive and its checksum to the matching .raw.tar and .raw.sha256 names before running the drill.

Store the archive hash with the backup. Keep both files off the host under access control. Receipts are append-only, so a later copy can contain additional files. For a recovery drill copy the verified database to a new directory, extract the matching raw archive under data in a separate checkout, and set DATABASE_URL in that shell to sqlite:///recovery/desk.db for the copy. Run the audit commands below with the virtual environment activated. Keep scheduled updates off the recovery copy. A shell environment variable does not change the Windows scheduled task. For actual cutover stop the API and disable the scheduled task, wait for the current worker to exit, and configure the server and task to use the same restored path. Keep the old database and any WAL and SHM files together. Resume only after checking the audits.

```powershell
python -m alembic check
python -m backend.audit
python -m backend.audit_models
```

The model audit applies when archived runs exist. For an older schema run python -m alembic upgrade head on the copy first.

## Compose on Linux

Use a Linux Docker host with Compose v2. Copy .env.example to .env only if absent. Restrict its permissions to the operator. Generate two independent values with openssl rand -hex 32 for POSTGRES_PASSWORD and DESK_PASSWORD. Set an independent NBA_ADMIN_TOKEN of at least 32 characters only if manual refresh is needed. Supply the token as an Authorization Bearer header. Never log or commit these values. The local Windows token file is ignored in deployed mode.

```sh
docker compose config -q
docker compose build api
docker compose up -d --no-build
docker compose ps -a
curl -f http://127.0.0.1:8080/readyz
curl -f http://127.0.0.1:8080/workerz
```

Open http://127.0.0.1:8080 on the host. For remote use keep the loopback binding and use an authenticated SSH tunnel. Dashboard reads are unauthenticated. Keep the API and database ports private. Nginx limits requests and body size. Its content policy blocks externally hosted Swagger assets. Use /openapi.json for the API schema. The API and worker use a non-superuser database owner. The administrator password is confined to the database service. Initialization SQL runs on a fresh volume only. Changing a password in .env alone does not rotate an existing database role.

A fresh worker seeds teams and queues current updates. Historical data and model runs are absent on first start. For receipt replay before first startup, start only db, run migrate, then copy data/raw into the worker volume with the restore command below. Run docker compose run --rm --no-deps worker python -m backend.sync local and inspect the audit before starting services. Replay uses the latest receipt per key and does not transfer SQLite model ledgers or complete queue history. Preserve the original SQLite snapshot for those records.

## PostgreSQL backups and recovery

Run sh scripts/backup-compose.sh daily from the project directory on the host once raw receipts exist. Alert on any nonzero exit. Copy the timestamped directory off-host. Retain the application revision and secrets separately. The script creates a custom-format dump, reads its catalog, archives receipts and writes checksums. Test a restore regularly on a separate host with the same application revision and PostgreSQL major version. Use a fresh Compose project and empty volumes, with no worker running. Never restore over a live database.

```sh
set -eu
export COMPOSE_PROJECT_NAME=desk_recovery
backup=backups/REPLACE_WITH_TIMESTAMP
(cd "$backup" && sha256sum -c SHA256SUMS)
docker compose build api
docker compose up -d --wait db
docker compose exec -T db pg_restore --single-transaction --exit-on-error -U desk -d desk < "$backup/desk.dump"
docker compose run --rm -T --no-deps worker tar -C /app/data -xf - < "$backup/raw.tar"
docker compose run --rm --no-deps worker python -m alembic check
docker compose run --rm --no-deps worker python -m backend.audit
```

Verify record counts, recent results and model audit when applicable before switching traffic. For upgrades take and verify backups, stop gateway, API and worker, build the new image, run docker compose run --rm --no-deps migrate and repeat the checks. Start the stack with docker compose up -d --no-build. Recover failed migrations with the previous image and a fresh verified restore. Avoid volume removal commands.

## Monitoring

Poll /livez for HTTP responsiveness, /readyz for database access and migration revision, and /workerz for ingestion every minute. Alert on repeated 503 responses or connection failures. Worker health fails for missing, future or four-minute-old heartbeats, active provider pauses or tasks over 15 minutes overdue. Review failed_24h independently. Inspect /api/v1/system/updates and /api/v1/system/sync-status for failure details. Read docker compose logs --tail=100 and docker compose exec worker tail /app/data/updates.log for diagnostics. Windows uses data/updates.log and Get-ScheduledTaskInfo -TaskName 'NBA Intelligence Desk - Enzo'.

Restart policy covers process exits. An unhealthy container alone does not trigger a restart. Respect provider pauses, inspect disk capacity and database connectivity, then restart only the affected service. The worker resumes its durable queue and skips conflicting writers. Verify a fresh heartbeat and successful updates. Configure host-level disk and backup alerts separately.
