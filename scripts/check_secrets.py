"""Local and CI publication checks. Never print credential values."""

import argparse
import hashlib
import os
import shlex
import shutil
import subprocess
import sys
from fnmatch import fnmatchcase
from pathlib import Path

PRIVATE_DIRS = {
    ".aws",
    ".azure",
    ".codex",
    ".docker",
    ".idea",
    ".kube",
    ".ssh",
    ".tools",
    ".venv",
    ".vscode",
    "backups",
    "credentials",
    "data",
    "dist",
    "node_modules",
    "secrets",
    ".secrets",
    "ui-audit",
}
PRIVATE_FILES = (
    ".env",
    ".env.*",
    "*.env",
    "*.env.*",
    ".envrc*",
    ".npmrc",
    ".netrc*",
    ".pypirc",
    "pip.conf",
    "pip.ini",
    "*.pem",
    "*.key",
    "*.token",
    "*.pfx",
    "*.p12",
    "*.jks",
    "*.ppk",
    "*.kdbx",
    "*.keystore",
    "id_rsa*",
    "id_ecdsa*",
    "id_ed25519*",
    "*credentials*.json",
    "*service-account*.json",
    "*service_account*.json",
    "*firebase-adminsdk*.json",
    "secrets.*",
    "*.db*",
    "*.sqlite*",
    "*.dump",
    "*.log",
    "*.log.*",
    "*.zip",
    "*.7z",
    "*.tar",
    "*.tar.*",
    "*.tgz",
    "*.rar",
    "*.har",
    "*.bundle",
    "*.bak",
    "*.pgpass",
    "*.jsonl",
    "*.ndjson",
    "*.sql.gz",
    "*.code-workspace",
    "*.local",
    "docker-compose.override.*",
    "compose.override.*",
)


def forbidden(path):
    if path == ".env.example":
        return False
    *dirs, name = path.lower().replace(chr(92), "/").split("/")
    return bool(PRIVATE_DIRS.intersection(dirs)) or any(
        fnmatchcase(name, pattern) for pattern in PRIVATE_FILES
    )


def template_safe(content):
    allowed = {
        "DATABASE_URL": "sqlite:///desk.db",
        "NBA_ADMIN_TOKEN": "",
        "DESK_PASSWORD": "",
        "POSTGRES_PASSWORD": "",
    }
    for line in content.splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        key, sep, value = line.partition("=")
        if not sep:
            return False
        if key in {"NBA_POLL_MINUTES", "NBA_RETRY_MINUTES"}:
            if not value.isdecimal() or len(value) > 5:
                return False
        elif allowed.get(key) != value:
            return False
    return True


def git(*args):
    return subprocess.check_output(["git", *args])


def check(history):
    paths = set(git("ls-files", "--cached", "-z").split(bytes([0])))
    if history:
        paths.update(
            git(
                "log",
                "--all",
                "--full-history",
                "-m",
                "--no-renames",
                "--name-only",
                "--format=",
                "-z",
            ).split(bytes([0]))
        )
    blocked = [path for path in paths if path and forbidden(os.fsdecode(path))]
    if blocked:
        for path in sorted(blocked)[:8]:
            print("Private path blocked:", ascii(os.fsdecode(path)), file=sys.stderr)
        return 1
    if b".env.example" in paths:
        refs = [":.env.example"] if git("ls-files", "--", ".env.example") else []
        if history:
            refs.extend(
                rev + ":.env.example"
                for rev in git(
                    "log",
                    "--all",
                    "--full-history",
                    "-m",
                    "--diff-filter=AM",
                    "--format=%H",
                    "--",
                    ".env.example",
                )
                .decode()
                .splitlines()
            )
        for ref in refs:
            if not template_safe(git("show", ref).decode("utf-8-sig")):
                print(
                    "Unsafe .env.example. Keep placeholder credentials empty.",
                    file=sys.stderr,
                )
                return 1
    local = Path(".tools/gitleaks-8301/gitleaks.exe")
    if os.name == "nt" and local.is_file():
        with local.open("rb") as exe:
            if (
                hashlib.file_digest(exe, "sha256").hexdigest()
                != "17157e2ee8b76fc8b1d8bee607a250e34b8a8023c8bc81822d4b5ee4d78fcb7c"
            ):
                print(
                    "Unexpected local Gitleaks binary. Verify its installation.",
                    file=sys.stderr,
                )
                return 2
    scanner = (
        str(local.resolve())
        if os.name == "nt" and local.is_file()
        else shutil.which("gitleaks")
    )
    if not scanner:
        print(
            "Install Gitleaks before committing or pushing. See SECURITY.md.",
            file=sys.stderr,
        )
        return 2
    mode = (
        ["--log-opts=--all --full-history -m"]
        if history
        else ["--pre-commit", "--staged"]
    )
    return subprocess.run(
        [scanner, "git", "--redact=100", "--no-banner", *mode, "."], check=False
    ).returncode


def install_hooks():
    """Keep hooks local, independent of branches and later checkouts."""
    if (
        subprocess.run(
            ["git", "config", "--get", "core.hooksPath"],
            capture_output=True,
            check=False,
        ).returncode
        == 0
    ):
        raise SystemExit(
            "A custom hooks directory is configured. Existing hooks left unchanged."
        )
    folder = Path(os.fsdecode(git("rev-parse", "--git-path", "hooks").strip()))
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / "desk-publication-check.py"
    marker = "# NBA Intelligence Desk publication check"
    hooks = [folder / "pre-commit", folder / "pre-push"]
    for hook in hooks:
        if hook.is_symlink() or (
            hook.exists() and marker.encode() not in hook.read_bytes()
        ):
            raise SystemExit("Refusing to overwrite an existing hook.")
    if target.is_symlink() or (
        target.exists()
        and not target.read_bytes().startswith(b'"""Local and CI publication checks.')
    ):
        raise SystemExit("Existing checker left unchanged.")
    shutil.copyfile(__file__, target)
    command = (
        "exec "
        + shlex.quote(Path(sys.executable).as_posix())
        + " -I "
        + shlex.quote(target.resolve().as_posix())
    )
    for hook in hooks:
        mode = " --history" if hook.name == "pre-push" else ""
        hook.write_text(
            "#!/bin/sh\n" + marker + "\n" + command + mode + "\n",
            encoding="utf-8",
            newline="\n",
        )
        hook.chmod(0o755)
    print("Installed local pre-commit and pre-push checks.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--history",
        action="store_true",
        help="Scan all refs instead of the staged diff",
    )
    parser.add_argument(
        "--install-hooks",
        action="store_true",
        help="Install local Git guards in this checkout",
    )
    args = parser.parse_args()
    status = check(args.history)
    if not status and args.install_hooks:
        install_hooks()
    sys.exit(status)
