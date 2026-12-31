# NBA Intelligence Desk
Run the dashboard on Windows with SQLite or use the [Compose deployment guide](DEPLOYMENT.md) for PostgreSQL. Enzo captures ESPN records. FastAPI serves the React dashboard, analytics and a protected queue endpoint. Live prediction markets remain disabled. See [coverage limits](KNOWN_LIMITATIONS.md) and [provider review](DATA_SOURCES.md).

See [safe publishing and local credentials](SECURITY.md) before sharing a checkout.

## Run the existing workspace
From the repository root in PowerShell, use the existing virtual environment. No activation or script policy changes required.

```powershell
.\.venv\Scripts\python.exe -m backend.audit
.\.venv\Scripts\python.exe -m uvicorn backend.api:app --host 127.0.0.1 --port 8000
```
Open the [dashboard](http://127.0.0.1:8000/). Browse [Swagger](http://127.0.0.1:8000/docs), [health](http://127.0.0.1:8000/api/v1/system/health), [coverage](http://127.0.0.1:8000/api/v1/system/sync-status) or a [team profile](http://127.0.0.1:8000/api/v1/teams/1610612738?season=2026&window=10). Use the season ending year. In VS Code select .venv\Scripts\python.exe. Keep the API on loopback.

## Fresh install
Use Python 3.12 with the Windows py launcher. Alternatively use uv venv --python 3.12 and uv pip install -r requirements.txt. Start in the repository root. The default database is desk.db. Override DATABASE_URL via the process environment before migrating. The example env file is a reference only.

```powershell
py -3.12 -m venv .venv
$python = ".\.venv\Scripts\python.exe"
& $python -m pip install -r requirements.txt
& $python -m alembic upgrade head
& $python -m backend.sync local
& $python -m pytest -q
& $python -m ruff check
```

## Collect and recover
Use one writer at a time. Run these individually, after confirming provider permissions. Unattended historical collection can take hours. Each date and game checkpoint survives restarts. Repeating backfill reuses receipts. A failed command exits nonzero and logs JSON errors. Check sync-status for rejected records. Stop a foreground run with Ctrl+C and repeat the same command. Run local to project cached files without network traffic.

```powershell
$python = ".\.venv\Scripts\python.exe"
& $python -m backend.sync backfill --start 2023-10-20 --end 2026-12-26
& $python -m backend.sync boxes
& $python -m backend.audit
```

Backfill scans October 15 through June 30 within the requested bounds. Range includes every calendar day. Day keys use the ESPN US schedule date. Boxes scans for missing summaries of stored finals. Team filter takes the NBA ID. Game refresh takes an ESPN ID and refreshes the corresponding scoreboard as well. Use refresh for past corrections.

```powershell
& $python -m backend.sync range --start 2024-04-14 --end 2024-04-14 --refresh
& $python -m backend.sync boxes --team 1610612738 --start 2024-04-14 --end 2024-04-14
& $python -m backend.sync game --game 401585814
& $python -m backend.sync retry
& $python -m backend.sync recent
& $python -m backend.sync watch
```

## Automatic updates

This workspace uses the Windows scheduled task named NBA Intelligence Desk - Enzo. It runs the virtual environment's pythonw.exe with -m backend.worker every minute while you are signed in. The API and terminal can be closed. Sleep or sign-out suspends work. The next launch rebuilds missed dates from the persisted Manila day. New installations must migrate first. Run scripts/install-updates.ps1 if local PowerShell policy permits, or register its task using the individual cmdlets from the repository root. Do not run the optional foreground watch command alongside the task.

Open [worker status](http://127.0.0.1:8000/api/v1/system/updates) or the homepage. Last success refers to an individual job. A heartbeat older than four minutes shows offline. Review data/updates.log for attempt history. Use these commands individually. Disabling prevents future launches. Wait for any current run to exit before maintenance.

```powershell
$name = 'NBA Intelligence Desk - Enzo'
Get-ScheduledTaskInfo -TaskName $name
Disable-ScheduledTask -TaskName $name
Enable-ScheduledTask -TaskName $name
Start-ScheduledTask -TaskName $name
```

At midnight Manila time Enzo requests the last two US Eastern dates through seven days ahead, all team rosters, league injuries and missing boxes. It refreshes injuries after four hours and rechecks schedule and preview information at 60 and 15 minutes before tipoff. Live games share a scoreboard request per date every three minutes. An observed final triggers box processing and a second check after one hour. Standings and rolling team metrics are derived on demand from committed finals. Use /api/v1/standings?season=2027 for win rates without official tiebreaks. Manual updates can be submitted locally from Data Center or the CLI.

## Backup and migration
Stop writers. Copy desk.db with SQLite backup and copy data/raw alongside it. Use a new directory for every backup. Restore into an empty working directory with the same relative paths and the matching code revision. Run alembic upgrade head and backend.audit there before switching paths. Keep the original until verified.

```powershell
$backup = "backup-" + (Get-Date -Format yyyyMMdd-HHmmss)
New-Item -ItemType Directory -Path "$backup/data"
& $python -c "import sqlite3,sys; sqlite3.connect('desk.db').backup(sqlite3.connect(sys.argv[1]))" "$backup/desk.db"
Copy-Item -Recurse data/raw "$backup/data/raw"
```

See [plan](IMPLEMENTATION_PLAN.md), [architecture](ARCHITECTURE.md), [fields](DATA_DICTIONARY.md), [methods](MODEL_METHODOLOGY.md) and [change log](CHANGELOG.md).
When upgrading an existing database from the first revision, run python -m backend.details after migrating to populate venue links and available play logs from local receipts.
Visit http://127.0.0.1:8000/ for box coverage refreshed every 15 seconds. Remaining games include failed summaries. The last job time indicates activity and does not guarantee that a worker is running.
Open [Scouting reports](http://127.0.0.1:8000/scouting). Choose a season, competition, window and venue. More filters includes dates, opponent and rest. Click players to inspect recent appearances. Compare two teams or select a team in quarter rankings. See /docs for the six Scouting endpoints.

## Phase 4 dashboard
Use the existing FastAPI address. The root serves frontend/dist. If the build is missing the basic landing page remains available. The workspace has a project-local Node 24.14.0 installation in .tools. For fresh clones install Node 24 and use npm.cmd from PATH. Run the following from the repository root to rebuild after frontend changes.

```powershell
$env:Path = "$PWD\.tools\node-v24.14.0-win-x64;$env:Path"
npm.cmd ci --prefix frontend
npm.cmd run build --prefix frontend
```

The optional npm.cmd run dev --prefix frontend command proxies API requests to localhost port 8000. Browser navigation uses URL hashes. Season and competition filters apply to statistical views. The directory contains one row per player and team for the stage. Individual player views combine team appearances. The overview chart groups completed scores by selected local date. Its headline uses a game-weighted mean and its dashed line averages daily means. Standings use win fraction and wins, without official tiebreaks.

### Local administration
The scheduled worker requires no browser login. Data Center manual updates require the local admin token. On this machine the token is stored in %LOCALAPPDATA%\NBAIntelligenceDesk\admin.token. Open it privately with Notepad only when needed. Never commit or share this file. On a new machine run .\.venv\Scripts\python.exe -m backend.dashboard to create it. An NBA_ADMIN_TOKEN environment value takes precedence. Keep the API on loopback. A queued result means the worker accepted work for later processing. Monitor the queue, failed requests and data/updates.log. Date imports cover up to 31 ESPN schedule dates. Reconciliation checks the last 72 hours.

## Phase 5 model replay
Open [Prediction Lab](http://127.0.0.1:8000/#lab) for the five candidates and [Backtesting](http://127.0.0.1:8000/#backtesting) for monthly development folds, holdout metrics and game history. See [results](BACKTEST_RESULTS.md). These data come from an offline historical replay. Live forecasts remain disabled.

After migrations and the four-season backfill, use the following commands from the root. The first reuses an identical archived run. The second checks archived probabilities and losses without refitting. The scheduled worker never trains models.

```powershell
.\.venv\Scripts\python.exe -m backend.modeling.train
.\.venv\Scripts\python.exe -m backend.audit_models
```

## Phase 6 - Gino and Rita

Open [Matchup Analysis](http://127.0.0.1:8000/#compare) or a game in Match Center for Gino's report. [Results](http://127.0.0.1:8000/#results) shows Rita's experimental history and historical comparisons. JSON downloads include full reports. Results CSV contains one row per forecast and matchup CSV contains field paths and values. Keep Windows awake, signed in and online for the existing Enzo task. For an older installation apply alembic upgrade head with ingestion stopped and rebuild frontend before starting the worker.

## Phase 8 - Pregame scouting

Open [Today's Games](http://127.0.0.1:8000/#today) for the Eastern schedule date and local tip times. Pick Open game for team and quarter gaps, previous meetings, player comparisons, starting information, roster form and injury context. The page refreshes every minute. Enzo refreshes data/reports/YYYY-MM-DD.json every 30 minutes during that Eastern date. Reports are descriptive, not sealed prediction evidence.
