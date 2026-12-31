"""Online SQLite backup with integrity check and exclusive destination."""

import argparse
import hashlib
import sqlite3
import tarfile
from datetime import UTC, datetime
from pathlib import Path

from .db import engine


def snapshot(db, destination):
    if db.name != "sqlite":
        raise ValueError("Use pg_dump for PostgreSQL")
    destination = Path(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.touch(exist_ok=False)
    with db.connect() as c:
        target = sqlite3.connect(destination)
        try:
            c.connection.driver_connection.backup(target, pages=512)
            if (
                target.execute("pragma integrity_check").fetchall() != [("ok",)]
                or target.execute("pragma foreign_key_check").fetchone()
            ):
                raise ValueError("Backup failed integrity checks")
            target.execute("select version_num from alembic_version").fetchone()
        finally:
            target.close()
    with destination.open("rb") as f:
        digest = hashlib.file_digest(f, "sha256").hexdigest()
    with destination.with_suffix(".sha256").open("x") as f:
        f.write(f"{digest}  {destination.name}\n")
    return destination


def receipts(destination, folder=Path("data/raw")):
    archive = destination.with_suffix(".raw.tar")
    with tarfile.open(archive, "x") as tar:
        tar.add(
            folder,
            arcname="raw",
            filter=lambda info: (
                info
                if info.isdir() or (info.isfile() and not info.name.endswith(".tmp"))
                else None
            ),
        )
    with archive.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    with archive.with_suffix(".sha256").open("x") as out:
        print(digest + "  " + archive.name, file=out)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--directory", type=Path, default=Path("backups"))
    name = datetime.now(UTC).strftime("desk-%Y%m%dT%H%M%SZ.db")
    parser.add_argument("--with-receipts", action="store_true")
    args = parser.parse_args()
    result = snapshot(engine, args.directory / name)
    if args.with_receipts:
        receipts(result)
    print(result)
