"""Verify a paired local backup in a disposable directory without starting a worker."""

import argparse
import hashlib
import os
import shutil
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path


def verify(file):
    expected = file.with_suffix(".sha256").read_text(encoding="utf-8-sig").split()[0]
    with file.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != expected.lower():
            raise ValueError(f"Checksum mismatch for {file}")


def check(db):
    raw = db.with_suffix(".raw.tar")
    for item in (db, raw):
        verify(item)
    with tempfile.TemporaryDirectory(prefix="desk-restore-") as directory:
        root = Path(directory)
        copy = root / "desk.db"
        shutil.copyfile(db, copy)
        with tarfile.open(raw) as archive:
            for member in archive:
                if member.isdir():
                    continue
                if not member.isfile() or Path(member.name).parts[:1] != ("raw",):
                    raise ValueError(f"Unexpected archive member {member.name}")
                archive.extract(member, root / "data", filter="data")
        env = {
            **os.environ,
            "NBA_DEPLOYED": "0",
            "DATABASE_URL": "sqlite:///desk.db",
            "PYTHONPATH": str(Path.cwd()),
        }
        connection = sqlite3.connect(copy)
        try:
            if (
                connection.execute("pragma integrity_check").fetchall() != [("ok",)]
                or connection.execute("pragma foreign_key_check").fetchone()
            ):
                raise ValueError("Restored database invalid")
            models = connection.execute(
                "select count(*) from backtest_runs"
            ).fetchone()[0]
        finally:
            connection.close()
        for module in ["backend.audit"] + (["backend.audit_models"] if models else []):
            subprocess.run(
                [sys.executable, "-m", module], cwd=root, env=env, check=True
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("snapshot", type=Path)
    check(parser.parse_args().snapshot)
