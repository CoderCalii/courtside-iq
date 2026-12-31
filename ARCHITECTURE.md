# Architecture
Enzo splits network capture from transactional projection. One writer per database. Immutable JSON receipts on disk feed SQLAlchemy tables. Source records identify retrieval and payload. Games reference home/away teams and latest receipt. Periods keyed by game and number, team/player boxes by game and participant. Jobs checkpoint each date or game and retain errors. SQLite WAL locally, PostgreSQL target. FastAPI reads committed rows.
Future Ada builds as-of features, Rocco gates quality, Gino renders reports, Rita grades frozen predictions. No historical fetch implies historical availability.
The second migration links game context to ESPN, season and venue, and stores ordered play logs with the box receipt. Compound keys prevent duplicate plays. Replacing a corrected final invalidates dependent boxes and plays in the same transaction. Source files retain prior evidence.

## Automatic updates
Windows Task Scheduler starts backend.worker every minute. The foreground APScheduler watch mode is an alternative. Each pass holds an OS file lock for SQLite or a PostgreSQL advisory lock. All sync CLI modes use the same lock. SQL tasks have stable IDs. A pass plans and saves due work before fetching anything. Retrying after interruption is safe because repeated inputs reuse event and participant keys. Old tip times invalidate stale pregame work. Short timeouts, transport retries and task delays separate transient outages from validation failures. The default task retry delays are 2, 4, 8 and 16 minutes. Access restrictions pause the queue for one hour. Set NBA_POLL_MINUTES (1 through 5) and NBA_RETRY_MINUTES (positive integer) in the worker environment to adjust timing.
reports.py reads a consistent snapshot. scouting.py builds schedules, metrics.py calculates rates, profiles.py composes player reports and rotation.py validates play receipts. The scouting page consumes these APIs without a separate server.
The Phase 4 React and TypeScript client uses Vite, Tailwind, TanStack Query and Table, Recharts and Lucide. FastAPI mounts hashed assets and serves the SPA at root. backend/dashboard.py exposes seasonal fixtures, player-team scoring, provider diagnostics and loopback bearer-authenticated manual jobs. Enzo consumes them through its existing durable task queue.
Phase 5 isolates offline feature reconstruction, independent fitting, probability checks and evaluation in backend/modeling. A single transaction appends complete results. The FastAPI lab router reads archived JSON and never loads or trains estimators. backend.audit_models independently replays the coefficients.

## Phase 6 - Gino and Rita

After ingestion, backend.worker runs prospective.capture_due and rita.settle under the existing writer lock in separate transactions. Migration b46040a23cdd guards ledger tables against updates and deletes. backend.intelligence provides GET endpoints under /api/v1 for /reports/matchup, /games/{gid}/report, /games/{gid}/predictions and /results. Results and reports accept format=json or format=csv. Predictions remain redacted until graded. Historical holdout scores are separate.

## Phase 7

The Compose gateway binds to host loopback. PostgreSQL initializes the desk owner and a one-shot service applies migrations before the API and scheduler start. The scheduler owns receipt storage. Liveness, schema readiness and queue health are separate probes. See DEPLOYMENT.md for recovery and operating instructions.
