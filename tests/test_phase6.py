from datetime import UTC, datetime, timedelta

import pytest
import sqlalchemy as sa
from fastapi.testclient import TestClient

from backend import api, db, rita
from backend import prospective as pre


@pytest.fixture
def desk(tmp_path, monkeypatch):
    engine = sa.create_engine("sqlite:///" + str(tmp_path / "desk.db"))
    db.meta.create_all(engine)
    monkeypatch.setattr(api, "engine", engine)
    now = datetime(2030, 1, 1, 15, tzinfo=UTC)
    monkeypatch.setattr(pre, "clock", lambda: now)
    with engine.begin() as c:
        db.seed(c)
        h, a = c.scalars(sa.select(db.teams.c.id).limit(2))
        for i, hours in enumerate([0, 4, 5]):
            at = (now + timedelta(hours=hours)).isoformat()
            c.execute(
                db.sources.insert().values(
                    id=str(i), url="test", retrieved=at, inserted=at, path="test"
                )
            )
        c.execute(
            db.games.insert().values(
                id="1",
                day="20300101",
                tip=(now + pre.HOUR).isoformat(),
                season=2030,
                stage="regular",
                home=h,
                away=a,
                status="STATUS_SCHEDULED",
                source="0",
            )
        )
        c.execute(
            db.runs.insert().values(
                id="r",
                created="2029-01-01",
                dataset="test",
                config={"protocol": "ada-v1", "end": "20291231"},
            )
        )
        for m in pre.MARKETS:
            names = pre.labels(m)
            n = len(names)
            weights = {
                "weights": [[0]] * n,
                "mean": [0],
                "scale": [1],
                "intercept": [0] * n,
            }
            artifact = {
                "classes": names,
                "features": ["elo_gap"],
                "frequency": [1 / n] * n,
                "elo": weights,
                "logistic": weights,
                "temperature": 1,
            }
            c.execute(
                db.models.insert().values(
                    id=m, market=m, run="r", fold="holdout", artifact=artifact
                )
            )
    yield engine, now, TestClient(api.app)
    engine.dispose()


def test_gates(desk, monkeypatch):
    engine, now, client = desk
    assert client.get("/api/v1/results").json()["markets"] == []
    with engine.begin() as c:
        for minutes in [-1, 11, 16, 65]:
            t = now + timedelta(minutes=minutes)
            monkeypatch.setattr(pre, "clock", lambda t=t: t)
            assert not pre.issue(c, "1", t)


def test_lifecycle(desk):
    engine, now, client = desk
    path = "/api/v1/games/1/"
    with engine.begin() as c:
        assert len(pre.capture_due(c, now)) == 1
        assert not pre.capture_due(c, now)
    report = client.get(path + "report").json()
    assert report["frozen_at"] == now.isoformat() and report["projected_score"] is None
    assert "validation" in client.get(path + "report?format=csv").text
    rows = client.get(path + "predictions").json()["history"]
    assert len(rows) == 5 and all(x["distribution"] is None for x in rows)
    with engine.begin() as c:
        c.execute(
            db.games.update().values(hp=112, ap=110, status="STATUS_FINAL", source="1")
        )
        end = now + timedelta(hours=4)
        assert not rita.settle(c, end)
        for i, (h, a) in enumerate(
            [(25, 25), (25, 24), (25, 26), (25, 25), (12, 10)], 1
        ):
            c.execute(db.periods.insert().values(game="1", period=i, home=h, away=a))
        assert rita.settle(c, end) == 1
        assert not rita.settle(c, end)
        assert {x["market"]: x["actual"] for x in rita.results(c)["history"]} == {
            "game": "home",
            "q1": "tie",
            "q2": "home",
            "q3": "away",
            "q4": "tie",
        }
        c.execute(db.games.update().values(source="2"))
        c.execute(db.periods.update().where(db.periods.c.period == 2).values(home=24))
        c.execute(db.periods.update().where(db.periods.c.period == 3).values(home=26))
        assert rita.settle(c, end + pre.HOUR) == 1
    data = client.get("/api/v1/results").json()
    status = client.get("/api/v1/capture-status").json()
    coverage = data["coverage"]
    assert status["available"] == bool(coverage)
    if coverage:
        assert status["captured"] == coverage["captured"]
        assert status["missing"] == len(coverage["missing"])
        assert status["open"] == coverage["open"]
        assert status["opens"] == (coverage["next"] or {}).get("opens")
    assert len(data["markets"]) == 5 and data["counts"]["graded"] == 1
    assert data["markets"][0]["calibrated"]["brier"] == 0.25
    assert all(len(x["revisions"]) == 2 for x in data["history"])
    assert next(x for x in data["history"] if x["market"] == "q2")["actual"] == "tie"
    assert report == client.get(path + "report").json()
    assert "revisions" in client.get("/api/v1/results?format=csv").text
    with engine.begin() as c:
        c.execute(db.games.update().values(tip=now.isoformat()))
        assert rita.results(c)["counts"]["excluded"] == 1


def test_drift():
    rows = [
        {"actual": x, "distribution": {"test": [0.9, 0.1]}}
        for x in ["home"] * 50 + ["away"] * 50
    ]
    assert rita.metrics(rows, "game", "test")["drift"] == "review"
    assert rita.metrics(rows[:-1], "game", "test")["drift"] == "insufficient"


def test_monitor_capture_boundaries(desk):
    engine, now, _ = desk
    with engine.begin() as c:
        assert rita.coverage(c, now)["open"] == 1
        assert not rita.coverage(c, now + timedelta(minutes=15))["missing"]
        assert rita.coverage(c, now + timedelta(minutes=16))["missing"][0]["id"] == "1"
        assert pre.capture_due(c, now)
        report = rita.coverage(c, now + timedelta(hours=1))
        assert report["captured"] == 1 and not report["missing"]
        assert all(r["distribution"] is None for r in rita.results(c)["history"])


def test_rolling_accuracy():
    now = datetime(2030, 1, 1, tzinfo=UTC)
    rows = [
        {
            "tip": (now - timedelta(days=n)).isoformat(),
            "actual": "home",
            "distribution": {"calibrated": [0.8, 0.2]},
        }
        for n in [-1, 1, 7, 30, 90]
    ]
    assert rita.windows(rows, "game", now) == {
        str(d): {"correct": i, "n": i} for i, d in enumerate((7, 30, 90), 1)
    }


def test_development_rejects_holdout_and_late_inputs():
    from backend.challenger import context, experiment

    with pytest.raises(ValueError, match="Holdout"):
        experiment([{"season": 2027}], {})
    game = {"cutoff": 5, "id": "target", "prior": {"home": ["prior"]}}
    with pytest.raises(ValueError, match="Unsafe"):
        context(game, {"prior": {"id": "prior", "available": 5}}, {})


def test_wake_schedule_and_receipt_evidence(desk):
    from backend.wake import wake_times

    engine, now, _ = desk
    with engine.begin() as c:
        assert wake_times(c, now - timedelta(minutes=1)) == [now]
        assert not wake_times(c, now)
        assert not wake_times(c, now - timedelta(days=4))
        check = now + timedelta(minutes=16)
        assert not rita.coverage(c, check)["missing"][0]["receipt_seen"]
        c.execute(
            db.history.insert().values(game="1", source="0", status="STATUS_SCHEDULED")
        )
        assert rita.coverage(c, check)["missing"][0]["receipt_seen"]
        c.execute(
            db.sources.update()
            .where(db.sources.c.id == "0")
            .values(inserted=check.isoformat())
        )
        assert not rita.coverage(c, check)["missing"][0]["receipt_seen"]
        c.execute(db.games.update().values(status="STATUS_POSTPONED"))
        assert not wake_times(c, now - timedelta(minutes=1))


def test_recovery_once_after_stale_pregame_refresh(desk):
    from backend.planner import enqueue, plan
    from backend.worker import next_task

    engine, now, _ = desk
    with engine.begin() as c:
        enqueue(c, "final:old", "gold", now)
        plan(c, now)
        row = next_task(c, now)
        assert row.id.startswith("pre:1:") and row.target == "20300101"
        recovery = sa.select(db.tasks).where(db.tasks.c.id.like("%:recovery:%"))
        later = now + timedelta(minutes=11)
        plan(c, later)
        assert not c.execute(recovery).first()
        c.execute(db.tasks.update().where(db.tasks.c.id == row.id).values(state="done"))
        plan(c, later)
        plan(c, later + timedelta(minutes=1))
        assert c.execute(recovery).one().target == "20300101"
        assert next_task(c, later).id.endswith(":recovery:20300101")
