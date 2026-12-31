"""Offline synthetic fixtures for the five-market gate."""

from datetime import UTC, datetime, timedelta

import numpy as np
import pytest

from backend.modeling.ada import estimate, replay
from backend.modeling.history import build, labels, outcome
from backend.modeling.rocco import gate, metrics, paired_interval, verify


def fixture(i, margin=2):
    tip = datetime(2025, 1, 1, tzinfo=UTC) + timedelta(days=i)
    return {
        "season": 2025,
        "id": str(i),
        "tip": tip,
        "cutoff": tip - timedelta(hours=1),
        "available": tip + timedelta(hours=4),
        "home": 1,
        "away": 2,
        "margins": [margin, 0, 1, -1, 0],
    }


def test_no_target_future_or_delayed_history():
    rows = [fixture(i) for i in range(6)]
    rows[0]["available"] = None
    rows[1]["available"] = rows[3]["cutoff"]
    original = list(build(rows))
    assert original[3]["prior"]["home"] == ["2"]
    rows[3]["margins"][0] = -99
    rows[4]["margins"][1] = 60
    changed = list(build(reversed(rows)))
    assert original[3]["inputs"] == changed[3]["inputs"]
    assert original[4]["inputs"] != changed[4]["inputs"]
    with pytest.raises(ValueError):
        list(build(rows + [rows[1]]))


def test_game_and_period_class_spaces():
    g = fixture(0)
    assert [outcome(x) for x in g["margins"]] == [0, 2, 0, 1, 2]
    assert labels("game") == ["home", "away"]
    assert labels("q4")[2] == "tie"


@pytest.mark.parametrize("k", [2, 3])
def test_calibration_and_scaling_never_read_test_labels(k):
    rng = np.random.default_rng(123)
    x = rng.normal(size=(150, 3))
    y = np.arange(150) % k
    fit, cal, test = list(range(90)), list(range(90, 120)), list(range(120, 150))
    p, a = estimate(x, y, fit, cal, test, k, False)
    y[test] = 0
    other, b = estimate(x, y, fit, cal, test, k, False)
    np.testing.assert_allclose(p["calibrated"], other["calibrated"])
    np.testing.assert_allclose(
        p["calibrated"], replay(a["logistic"], x[test], a["temperature"])
    )
    x[test] += 500
    _, c = estimate(x, y, fit, cal, test, k, False)
    assert a == b == c
    with pytest.raises(ValueError):
        estimate(x, y, fit, cal, test + [0], k, False)


def test_metrics_gate_and_probability_rejection():
    y = np.array([0, 1, 2])
    p = np.eye(3)
    for invalid in (np.ones((3, 3)), p * np.nan, np.array([[1.1, -0.1, 0]])):
        with pytest.raises(ValueError):
            verify(invalid, 3)
    m = metrics(y, p, labels("q1"))
    assert m["log_loss"] == m["brier"] == m["max_ece"] == 0
    assert m["balanced_accuracy"] == 1
    assert paired_interval(y, p, p, [1, 1, 2]) == [0, 0]
    report = {
        "scores": {k: m for k in ("frequency", "elo", "calibrated")},
        "delta_ci": [0, 0],
    }
    assert gate(report, report)["quality"] == "INSUFFICIENT_DATA"
    assert not gate(report, report)["live"]


def test_archive_is_immutable_and_api_is_read_only(tmp_path, monkeypatch):
    import sqlalchemy as sa
    from alembic import command
    from alembic.config import Config
    from fastapi.testclient import TestClient

    from backend import api, db

    engine = sa.create_engine("sqlite:///" + str(tmp_path / "archive.db"))
    monkeypatch.setattr(db, "engine", engine)
    monkeypatch.setattr(api, "engine", engine)
    command.upgrade(Config("alembic.ini"), "head")
    client = TestClient(api.app)
    assert client.get("/api/v1/models").json()["live"] is False
    assert client.get("/api/v1/models/game/performance").status_code == 404
    with engine.connect() as c:
        triggers = set(
            c.exec_driver_sql(
                "select name from sqlite_master where type='trigger'"
            ).scalars()
        )
        for table in (db.batches, db.predictions, db.outcomes):
            for action in ("UPDATE", "DELETE"):
                assert f"immutable_{table.name}_{action}" in triggers
    with engine.begin() as c:
        c.execute(
            db.runs.insert().values(
                id="fixture", config={}, dataset="fixture", created="2025-01-01"
            )
        )
        c.execute(
            db.models.insert().values(
                id="fixture", market="game", fold="holdout", run="fixture", artifact={}
            )
        )
        c.execute(
            db.forecasts.insert().values(
                version="fixture",
                game="fixture",
                cutoff="2025-01-01",
                distribution={},
                actual="home",
            )
        )
    for stmt in [
        db.forecasts.update().values(actual="away"),
        db.forecasts.delete(),
        db.runs.update().values(dataset="modified"),
    ]:
        with (
            pytest.raises(sa.exc.IntegrityError, match="immutable replay"),
            engine.begin() as c,
        ):
            c.execute(stmt)
    with engine.connect() as c:
        assert c.scalar(sa.select(db.forecasts.c.actual)) == "home"
    engine.dispose()
