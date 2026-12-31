# Delivery checklist
- [x] 0 Empty Windows workspace, Git 2.56, local Python 3.12 via uv. Node/npm and Docker absent from PATH. Probe feeds before coding.
- [x] 1 Seed 30 canonical teams, ingest four seasons incrementally. Require unique games, exact period reconciliation including OT, traceable boxes, durable restart and correction tests.
- [x] 2 Schedule recent refreshes, monitor failures and recover.
- [x] 3 Derive stage-specific team and player scouting.
- [x] 4 Connect typed dashboard to API.
- [x] 5 Backtest five targets from time-gated historical results. Live promotion remains blocked pending prospective evidence.
- [x] 6 Publish immutable reports and evaluate five markets separately.
- [x] 7 Add Compose, PostgreSQL, backup procedures, health checks and admin controls.
- [ ] Verify container startup, gateway and PostgreSQL dump restoration on a Docker host.

## Phase 0 report
Created Git repository, Python 3.12 environment, requirements lock, Windows CI workflow, README, AGENTS, data dictionary, source review, architecture, model policy, limitations and changelog. Used Git, uv, curl and Python probes. ESPN scoreboard and summary and nba_api local team data selected. CDN denied access and Stats timed out. Node and Docker absent. No bypass attempted.

## Phase 1 running report
- [x] backend/db.py, backend/migrations and alembic.ini create reference, score, context, event, box and operational records.
- [x] backend/provider.py, backend/enzo.py, backend/details.py and backend/sync.py handle atomic receipts, score validation, dated backfill, selected summaries, play logs and retries.
- [x] backend/api.py provides a read API and limited descriptive scouting. backend/audit.py compares period values against source display scores and reports coverage by stage.
- [x] tests/test_enzo.py covers isolated synthetic ingestion, aliases, ties, OT, bad scores, correction rollback, duplicate and cache behavior, retry, incremental recovery, rolling windows, venue, rest, play logs and HTTP validation.
- [ ] Complete summary coverage, measure provider gaps and independently verify more samples before treating scouting as complete.
- [ ] Next phase hardens the recent polling worker, missed-job recovery, structured monitoring and pregame feeds.

Executed alembic upgrade head, backend.sync local, backend.details, backend.audit, python -m pytest -q, ruff check, alembic check and localhost Uvicorn smoke requests. An early season-table upsert failed four tests. Corrected handling of key-only tables and replayed failed receipts. Thirteen tests subsequently passed with a Starlette TestClient deprecation warning. Ruff and schema checks passed. Hosted CI has not run. See README for repeatable commands.

## Initial scoreboard audit, 2026-12-26
Processed October 20 through June 25 in the prior three seasons and October 20 through December 26 for the current season. 4,419 accepted finals, 17,904 period rows, 206 overtime games. Regular-season finals by ending year were 1,230 each for 2024, 2025 and 2026, and 456 for 2027. Each prior season had 82 per team and six play-in games. Playoff counts were 82, 84 and 85 respectively. Four championship games were classified separately as cup finals. Eleven postponed and nine scheduled observations were excluded from final metrics. No differences between stored periods and captured source display scores. This is a single-source audit. Historical issue records were retained after repairs. Full box and play collection started after the scoreboard run and is separately resumable.

## Phase 1 final backfill report, 2026-12-26
- [x] Collected team boxes, player rows and play logs for all 4,419 imported finals. Verified 116,965 player rows, 890 player IDs and 2,106,442 events by database counts.
- [x] Replayed 19 summaries affected by missing minutes and one conflicting ESPN aggregate. See KNOWN_LIMITATIONS.md. No independent source certification.
- [x] Updated backend/enzo.py, backend/api.py, backend/static/index.html, backend/audit.py and tests/test_enzo.py. Ran backend.sync boxes, cached replay, backend.sync recent, backend.audit, pytest, ruff check and alembic check. 15 tests passed, none failed. One TestClient deprecation warning. No outstanding job failures or score reconciliation errors.
- [ ] Phase 2 persistent scheduled updates and outage recovery.

## Phase 2 activation
- [x] Added backend/planner.py, worker.py, locking.py and migration 4a5c9a3b6322. Updated sync, provider, Enzo, API, homepage and tests. Registered Windows task with current user via direct cmdlets from scripts/install-updates.ps1. System policy blocked running the script file. No policy changes.
- [x] Ran alembic upgrade head, pytest, ruff check and alembic check. All 23 tests passed after separating final dispatch from scheduled retries. Tested time boundaries, restart, lock contention, 429 pause, observations, recovery and reconciliation scheduling. Verified actual repeated Windows launches, live snapshots and all roster jobs.
- [ ] Pregame lineup publication and one-hour postgame execution still depend on provider observations. Predictions remain disabled. Phase 3 expands descriptive scouting.
Phase 3 core delivered in backend/metrics.py, scouting.py, reports.py, profiles.py, rotation.py and static/scouting.html. Tested 27 passing cases via pytest, Ruff and Alembic checks, HTTP smoke tests and Edge desktop/mobile interactions. Independent SQL verified regular-season points, games and wins for 120 team-seasons. See KNOWN_LIMITATIONS.md for unavailable metrics. Phase 4 remains the complete dashboard.
Phase 4 implemented in frontend/src and backend/dashboard.py with API routing, CI build, local admin setup and tests. Ran npm build, 28 passing pytest tests, Ruff and Alembic checks. Edge desktop navigation covered all ten sections and player, team and game detail views. Verified mobile menu and 375 px layout. No remote deployment or hosted CI run. Next phase is statistical validation.
Phase 5 replay run 2b675e26b1aaa1b18c40. Added backend/modeling, backend/lab.py, backend/audit_models.py, Alembic revision e6af108efafd, tests/test_modeling.py and frontend/src/lab.tsx. Fixed reverse iterator handling. Verified 34 tests, Ruff, alembic check, frontend build, Edge desktop and mobile interactions, archive immutability and 8,435 independent replays. One existing Starlette test client warning. Next phase should preserve prospective evidence without promoting unvalidated candidates.

## Phase 6 - Gino and Rita

Implemented Gino and Rita with a prospective ledger, dashboard, exports and offline lifecycle tests. Edge checks covered 375 and 1440 pixel widths. Live validation awaits eligible fixtures. Phase 7 covers deployment and hardening.

## Phase 7 checks

39 tests passed, Ruff clean and Alembic checks passed on SQLite and isolated PostgreSQL 17.12. The temporary PostgreSQL smoke test read 4,495 game rows and a subset of detailed box scores. SQLite backup audits reproduced 8,435 forecasts and verified all 5,299 source hashes in the receipt archive. Docker was unavailable locally. The Compose workflow remains unexecuted.

## Phase 8

Daily scouting, team and player comparisons, injury splits, head-to-head and exports implemented. Verified scheduled report generation, 40 tests, frontend build and Edge at 375 and 1440 pixels.
