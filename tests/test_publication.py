"""Offline checks for the publication boundary."""

from pathlib import Path

import pytest

from scripts.check_secrets import forbidden, template_safe


@pytest.mark.parametrize(
    "name",
    [
        ".env",
        "frontend/.env.production.local",
        "backend/.env.example",
        "test.ENV",
        "data/raw/game.json",
        "ui-audit/phase40/shot.png",
        "backups/release.bundle",
        "dev/admin.token",
        "certs/client.key",
        "db.sqlite-wal",
        "desk.db-shm",
        "frontend/.npmrc",
        "debug.har",
        "secrets/config.yml",
        "secrets.json",
    ],
)
def test_block_private_files(name):
    assert forbidden(name)


def test_published_template_is_local_and_empty():
    assert not forbidden(".env.example")
    assert template_safe(Path(".env.example").read_text(encoding="utf-8-sig"))
    for key in (
        "DATABASE_URL",
        "NBA_ADMIN_TOKEN",
        "POSTGRES_PASSWORD",
        "DESK_PASSWORD",
        "VITE_TOKEN",
    ):
        assert not template_safe(key + "=dummy")
    assert not forbidden("scripts/check_secrets.py")
