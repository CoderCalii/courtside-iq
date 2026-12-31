# Security and publication

Push Git commits only. Never upload the working directory as a ZIP. It contains the database, original provider receipts and local audit material. A private repository is a good initial default.

## Before the first push

1. Use Python 3.12 and [Gitleaks](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1). Install the verified executable on PATH. The Windows checkout also supports the verified 8.30.1 x64 executable in `.tools/gitleaks-8301/`.
2. Run these commands from the repository root. Inspect the paths and intended changes locally.

```powershell
git status --short
git diff --cached --stat
python -I scripts/check_secrets.py
python -I scripts/check_secrets.py --history --install-hooks
```

The first check scans the staged diff and checks indexed paths. The second scans reachable Git history, including local branches, and checks template revisions. Local hooks live in this checkout's Git metadata. They do not travel with a clone. Reinstall them on each development machine, after moving the checkout, changing Python environments or updating the checker. The installer preserves unrelated hooks. The GitHub workflow is a second check after upload. Enable [push protection](https://docs.github.com/en/code-security/concepts/secret-security/push-protection) wherever available and require the publication check before merging. Review the configured remote and Git author email before pushing.

## Private material

- Keep `.env.example` as a template with empty password and token fields. Use local `.env` files or a deployment secret manager. Anything bundled into the frontend, including Vite client environment values, is public to visitors.
- Keep the Windows admin token outside this repository. Never paste it into issues, screenshots or workflow logs. Avoid including raw HTTP headers or database dumps in bug reports.
- The dashboard is intended for loopback or a separately authenticated private network. Read endpoints do not require sign-in. The admin token protects the sync operation only. Publishing the source does not deploy a private web service.
- Keep original receipts and historical records locally. The source tree includes team logos and a retrospective research summary. Review usage rights before making a public copy.

## If something leaks

Revoke or rotate the exposed credential first. Check usage logs and stop further pushes. Coordinate any cleanup of history, releases, logs and clones with the repository owner. Removing a current file leaves previous versions accessible. Report potential leaks privately with the affected path and commit ID, omitting the value.
