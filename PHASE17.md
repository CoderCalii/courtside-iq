# Pregame capture on Windows

The December 27, 2026 Manila sleep interval from 02:34 to 08:40 covered six windows. The ledger preserves these gaps. A late score or a later schedule snapshot cannot replace a pregame receipt.

## Local setup

The existing Enzo task must use the repository root, an interactive user and IgnoreNew. Install the optional AC-only schedule from the repository root using Windows PowerShell.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/capture-wake.ps1 -Install
```

Refresh wake times runs hourly while awake on AC and reads the local database. Pregame AC uses up to 48 distinct one-time triggers over three days. It asks Task Scheduler to run the existing Enzo task when a window opens. The normal minute task continues independently with its existing battery policy. Neither the minute task nor the refresh task requests wake. Windows disallows starting the wake task on battery. Actual wake behavior depends on firmware, the power plan and Windows. Keep the machine plugged in and signed in with the screen locked if desired. Shutdown and sign-out prevent this workflow.

To remove both optional tasks while preserving the ordinary Enzo task, use

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/capture-wake.ps1 -Disable
```

## Troubleshooting

Check Results for heartbeat, provider pauses, open windows and uncovered games. Receipt evidence means a scheduled status record was retrieved and inserted early enough to be at most ten minutes old during the window. It cannot establish that the scheduled tip, teams, model and worker were eligible simultaneously. Never infer sleep from receipt absence alone.

The worker prioritizes the pregame scoreboard, checks for capture immediately after successful refresh, and retains its end-of-tick check. A stale receipt after a completed first refresh can queue a single recovery task in the last five minutes. Retries respect the existing provider pause. No release gates or live probabilities change.
