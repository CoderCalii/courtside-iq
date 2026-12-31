# Development log
## 2026-12-26
Initialized workspace and Python environment. Added source review, architecture and delivery checklist. Applied first Alembic migration. Added ESPN receipts, score and box projections, incremental CLI, read API, recent refresh worker and reconciliation audit. Corrected Washington and Memphis provider mapping after identity checks. Excluded ESPN All-Star exhibitions mislabeled as regular season. Kept initial findings in the issue ledger. Historical collection in progress.
Added game context, play logs, date and game synchronization, read-only audit and Windows CI definition. Key-only inserts now tolerate repeat seasons.
Recovered 19 rejected summaries with missing player minutes. Added automatic box coverage refresh and per-season counts at /api/v1/system/coverage.
Completed Phase 1 historical box backfill. Added player scoring audit and labeled derived shooting counts for ESPN 401704652. Live homepage coverage now tracks all imported finals.
Enabled scheduled Windows updates, persisted queue, missed-date planning, pregame and live snapshots, roster and injury observations, final reconciliation, retry logging and homepage worker status.
Added Phase 3 team, player, quarter, matchup and game reports, checked substitutions and the scouting page.
Phase 4 dashboard is served at root. Added ten navigable sections, local administrative submissions, schedule and directory queries, mobile layout, frontend CI build and access-control tests. Kept /scouting and /docs.
Completed the five-market retrospective evaluation and published Prediction Lab and Backtesting views locally. All live model gates remain closed.

## Phase 6 - Gino and Rita

Added Gino scouting reports, downloadable evidence, automatic internal forecast capture, revision-preserving grading, historical comparisons and Rita's Results page.

## Phase 7 - Deployment and recovery

Added a Compose stack, PostgreSQL driver and service initialization, gateway limits, deployed authentication, health probes, backup scripts and deployment smoke workflow. See DEPLOYMENT.md.

## Phase 8

Added Today's Games, scheduled JSON summaries, pregame roster and injury panels, player comparisons and game-specific head-to-head results.
