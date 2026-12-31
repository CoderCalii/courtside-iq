import hashlib
import sqlite3
from datetime import UTC, datetime, timedelta

import pytest
import sqlalchemy as sa
from fastapi.testclient import TestClient

from backend import api, db, monitor
from backend.backup import snapshot
from backend.planner import mark


@pytest.fixture
def store(tmp_path, monkeypatch):
    engine = sa.create_engine("sqlite:///" + str(tmp_path / "fixture.db"))
    db.meta.create_all(engine)
    monkeypatch.setattr(api, "engine", engine)
    yield engine
    engine.dispose()


def test_health_and_backup(store, tmp_path):
    client = TestClient(api.app)
    assert client.get("/api/v1/capture-status").json() == {"available": False}
    assert client.get("/livez").status_code == 200
    assert client.get("/readyz").status_code == 503
    assert client.get("/workerz").status_code == 503
    with store.begin() as c:
        c.exec_driver_sql("create table alembic_version(version_num text)")
        c.exec_driver_sql("insert into alembic_version values ('b46040a23cdd')")
        now = datetime.now(UTC)
        mark(c, "heartbeat", "active", now)
        db.seed(c)
        assert not monitor.status(c, now + timedelta(minutes=4))["healthy"]
    assert client.get("/readyz").status_code == 200
    assert client.get("/workerz").status_code == 200
    copy = snapshot(store, tmp_path / "copy.db")
    assert (
        copy.with_suffix(".sha256").read_text().split()[0]
        == hashlib.sha256(copy.read_bytes()).hexdigest()
    )
    with sqlite3.connect(copy) as restored:
        assert restored.execute("select count(*) from teams").fetchone() == (30,)
    restored.close()
    with pytest.raises(FileExistsError):
        snapshot(store, copy)


def test_deployed_admin(store, monkeypatch):
    monkeypatch.setenv("NBA_DEPLOYED", "1")
    monkeypatch.delenv("NBA_ADMIN_TOKEN", raising=False)
    client = TestClient(api.app)

    def submit(token):
        return client.post(
            "/api/v1/admin/sync",
            json={"action": "retry"},
            headers={"Authorization": "Bearer " + token},
        ).status_code

    assert submit("wrong") == 403
    monkeypatch.setenv("NBA_ADMIN_TOKEN", "short")
    assert submit("short") == 403
    monkeypatch.setenv("NBA_ADMIN_TOKEN", "x" * 40)
    assert submit("wrong") == 403
    assert submit("x" * 40) == 202


def test_verified_player_photos(store, tmp_path, monkeypatch):
    import json

    monkeypatch.chdir(tmp_path)
    root = tmp_path / "data" / "raw"
    root.mkdir(parents=True)
    url = "https://a.espncdn.com/i/headshots/nba/players/full/123.png"
    roster = [
        {"id": "123", "headshot": {"href": url}},
        {"id": "7", "headshot": {"href": url}},
        {"id": "8", "headshot": {"href": "https://example.invalid/photo"}},
        {"id": "9", "headshot": None},
    ]
    path = root / "sample.json"
    raw = json.dumps({"payload": {"athletes": roster}}).encode()
    path.write_bytes(raw)
    key = hashlib.sha256(raw).hexdigest()
    client = TestClient(api.app)
    with store.begin() as c:
        for day, source, data in [(1, key, [{"id": "123"}]), (2, "second", roster)]:
            c.execute(
                db.sources.insert().values(
                    id=source,
                    path=str(path),
                    retrieved=f"2026-01-0{day}",
                    inserted="2026-01-03",
                    url="test",
                )
            )
            c.execute(
                db.observations.insert().values(
                    item=str(day), kind="roster", source=source, payload=data
                )
            )
    assert client.get("/api/v1/player-photos").json() == {"123": url}
    assert api.archived_roster(str(path), "bad") == []
    with store.begin() as c:
        c.execute(
            db.sources.insert().values(
                id="latest",
                path=str(path),
                retrieved="2026-01-04",
                inserted="2026-01-04",
                url="test",
            )
        )
        for item in ["1", "2"]:
            c.execute(
                db.observations.insert().values(
                    item=item,
                    kind="roster",
                    source="latest",
                    payload=[{"id": "123", "headshot": None}],
                )
            )
    assert client.get("/api/v1/player-photos").json() == {}
