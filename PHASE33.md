# Phase 33 release notes

## Application
- Ask the Desk distinguishes exact, strict and inclusive rest filters. Unknown rest is excluded from comparisons. Rest is applied before the requested game count. The question, displayed scope and supporting games must agree.
- Score simulations restore the selected game by ID when returning from Match Center. Deliberately changing filters starts a new selection.
- Changing the comparison sample preserves the matchup visit and updates its shortcut. The verdict reports the average margin gap. Player profiles distinguish appearances from team games.
- Overview prioritizes the featured score. Today's Games uses compact rows on mobile with expandable quarter details.
- Each daily report loads one season history per stage and applies a strict tipoff cutoff before selecting earlier games. No generated reports are cached across requests.

## Operational review
Windows low-power events overlapped seven missed slots covering twelve scheduled games. Six slots were entirely within sleep. The last had about 74 seconds remaining after resume, with no fresh schedule receipt in time. The wake source and power connection during those windows were not established. The current timer requires AC power and an interactive Windows session. No wake policy changes were made. Do not reconstruct missed captures or release predictions from retrospective results.

## Reproduce locally
Use Python 3.12 and Node 24 in a clean checkout. Install requirements.txt and run npm ci --prefix frontend. Run the following from that checkout's root with its Python environment active.

```powershell
npm run build --prefix frontend
node --experimental-strip-types --test frontend/*.test.mjs
python -m pytest -q
ruff check
python -m alembic upgrade head
python -m alembic check
```

Run migrations only on the intended database. The browser check in scripts/check_dashboard.py additionally requires the local archived games, Playwright, Edge and a running loopback API. See [deployment and recovery](DEPLOYMENT.md) for the paired snapshot and restore drill. Keep the SQLite snapshot and raw receipts together outside Git. The Linux Compose stack uses an independent database. A local build does not establish a cloud cutover.
