# Phase 1 dictionary
All tip, inserted, updated and retrieved timestamps are ISO UTC. Source publication time is unknown. Day is the ESPN scoreboard request date YYYYMMDD, not a Manila calendar date. Season uses the ending year.

| Relation | Keys and semantics |
|---|---|
| teams | id is canonical NBA integer. espn is a unique provider integer. code is NBA tricode. |
| games | id is ESPN event string. home and away reference teams. hp and ap are final totals including OT, null before final. stage isolates regular, play-in, playoffs and recognized cup finals. source points at current receipt. |
| quarter_scores | game and period. Periods 1 through 4 are individual scores. Each higher number is a separate OT. Missing for nonfinal games. |
| game_status_history | game and receipt. Each accepted observation, including repeated statuses. |
| players | id is ESPN athlete string, name is latest imported label. No inferred current roster. |
| player_game_stats | game and player, team, source, starter, did-not-play flag and provider-keyed JSON. DNP has null stats. Unknown starter is null. |
| team_game_stats | game and team, source and list of provider name, label and display value entries. Missing rows indicate unavailable or unprocessed boxes. |
| source_records | SHA-256 of UTF-8 receipt envelope, relative file path, URL, retrieval time and first insertion. Payload is normalized JSON. |
| sync_jobs | date or g-prefixed game ID, latest processing status, UTC update and nullable error. Durable resume also uses atomic files. |
| data_quality_issues | source and item ID plus historical error. Successful reprocessing retains the original finding. Check sync_jobs for active failures. |

All statistics refer to observations from a single provider. Reconciliation verifies internal agreement. Raw provider fields beyond the validated subset remain unverified.

| Additional relation | Meaning |
|---|---|
| data_providers | Provider slug and display name. |
| seasons | Unique ending year. |
| venues | ESPN venue key and latest imported label. |
| game_context | Game to provider, season and nullable venue. Missing venue means no usable ID/name pair was reported. |
| play_by_play_events | Game and provider event ID. Ordered by numeric sequence, with period, provider clock, optional UTC wall clock, reported running totals, description and source. Optional missing fields were omitted by provider. |
When ESPN omits minutes for a participating player, stats.minutes is null and stats.minutes_missing_reason records the omission. Team minutes are checked for feasibility using the game duration as an upper bound per unknown player. This does not estimate minutes.
For a team scoring conflict the only normalized team fields retained are made and attempted field goals, threes and free throws summed from individual rows with matching player points and final totals. Each field has origin derived_from_player_lines and a reason. The original receipt and quality issues remain available.
update_tasks records due UTC instant, provider target, attempt count, state and last error. ingestion_checkpoints stores the planned Manila date, worker heartbeat, last successful target and access pause deadline. feed_observations links each live, injury, roster or preview JSON observation to the original receipt. Roster item keys use ESPN team IDs. Live observations never enter the final score tables.
Scouting includes n for sample size and source digests on game records. Rates are fractions. Missing values are null or omitted in empty samples. See MODEL_METHODOLOGY.md.
Dashboard season rows include event identifiers, UTC tips, US schedule dates, sides and nullable final totals. Directory entries group played rows by player and team. Quarter rankings period 0 uses full finals including OT. Form shows up to five games in chronological order. Quality history retains resolved findings.
backtest_runs identifies a code, dataset and configuration digest. model_versions stores fitted coefficients, scaling, classes and temperature by market and fold. feature_snapshots separates pregame inputs from outcome provenance. available is the delayed historical label time. backtest_predictions records simulated cutoff, probabilities and retrospective outcomes. model_evaluations stores aggregate metrics and class bins by split. These five tables reject updates and deletes through migration triggers.

## Phase 6 - Gino and Rita

prediction_batches stores immutable game identity, scheduled tip, issuance, run, schedule receipt, model inputs, prior games, source references and Gino report. predictions stores market, model version and calibrated, Elo and frequency vectors by batch. prediction_outcomes stores numbered score revisions, receipt, grade time and actual labels. Score pairs are home then away. All ledger times are UTC.

## Pregame reports

GET /api/v1/reports/daily accepts day in YYYY-MM-DD Eastern time. GET /api/v1/games/{gid}/pregame requires a scheduled future game. Both accept format=json or format=csv. Player form uses the last 5 or 10 appearances for this team, season and stage. Missing values are excluded per field. Starts use the last five team games. Played and DNP margins are team points minus opponent points in games with an explicit player row. An omitted player contributes to neither group. Injury matches use provider IDs.
