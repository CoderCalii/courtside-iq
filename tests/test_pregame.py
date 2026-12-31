import json
from datetime import UTC, datetime, timedelta

import sqlalchemy as sa
from fastapi.testclient import TestClient

from backend import api, db
from backend.pregame import save_daily


def test_pregame_and_daily(tmp_path, monkeypatch):
    engine = sa.create_engine("sqlite:///" + str(tmp_path / "schedule.db"))
    db.meta.create_all(engine)
    monkeypatch.setattr(api, "engine", engine)
    now = datetime.now(UTC)
    tip = datetime(now.year + 1, 1, 2, 2, tzinfo=UTC)
    with engine.begin() as c:
        db.seed(c)
        home, away = c.execute(sa.select(db.teams).limit(2))
        c.execute(
            db.sources.insert().values(
                id="s",
                retrieved=now.isoformat(),
                inserted=now.isoformat(),
                path="test",
                url="test",
            )
        )
        c.execute(db.players.insert().values(id="p", name="Test"))
        for i in range(13):
            at = tip if i == 0 else now - timedelta(days=i)
            c.execute(
                db.games.insert().values(
                    id=str(i),
                    season=tip.year,
                    stage="regular",
                    home=home.id,
                    away=away.id,
                    tip=at.isoformat(),
                    day=at.strftime("%Y%m%d"),
                    hp=110 if i else None,
                    ap=100 if i else None,
                    status="STATUS_FINAL" if i else "STATUS_SCHEDULED",
                    source="s",
                )
            )
            if i:
                c.execute(
                    db.lines.insert().values(
                        game=str(i),
                        team=home.id,
                        player="p",
                        starter=i != 2,
                        dnp=i == 2,
                        stats={"points": str(i)},
                        source="s",
                    )
                )
        c.execute(
            db.observations.insert().values(
                kind="injuries",
                source="s",
                item="injuries",
                payload=[
                    {
                        "id": home.espn,
                        "injuries": [
                            {
                                "athlete": {"id": "p", "displayName": "Test"},
                                "status": "Out",
                            }
                        ],
                    }
                ],
            )
        )
        save_daily(c, tip, tmp_path)
    day = f"{tip.year}-01-01"
    assert len(json.loads((tmp_path / (day + ".json")).read_text())["games"]) == 1
    client = TestClient(api.app)
    report = client.get("/api/v1/games/0/pregame").json()
    assert report["away"]["players"] == []
    h = report["home"]
    assert not h["reported"] and h["players"][0]["starts"] == 4
    assert h["players"][0]["last5"]["points"] == 3.8
    assert h["players"][0]["last10"]["points"] == 6.4
    assert h["players"][0]["last10"]["minutes"] is None
    assert h["injuries"][0]["dnp"] == {"n": 1, "margin": 10}
    assert client.get("/api/v1/games/1/pregame").status_code == 409
    assert (
        client.get("/api/v1/reports/daily?day=" + day).json()["games"][0]["meetings"][
            "n"
        ]
        == 10
    )
    assert "last10" in client.get("/api/v1/games/0/pregame?format=csv").text
    engine.dispose()


def test_daily_same_day_excludes_later_and_simultaneous_finals():
    from backend.pregame import daily

    engine = sa.create_engine("sqlite://")
    db.meta.create_all(engine)
    with engine.begin() as c:
        db.seed(c)
        home, away = c.execute(sa.select(db.teams).limit(2))
        for i, hour in enumerate((17, 17, 20)):
            tip = datetime(2025, 1, 2, hour, tzinfo=UTC)
            c.execute(
                db.games.insert().values(
                    id=str(i),
                    season=2025,
                    stage="regular",
                    home=home.id,
                    away=away.id,
                    tip=tip.isoformat(),
                    day="20250102",
                    hp=110,
                    ap=100,
                    status="STATUS_FINAL",
                    source="s",
                )
            )
            c.execute(
                db.periods.insert().values(game=str(i), period=1, home=30, away=25)
            )
        rows = daily(c, tip.date())["games"]
        assert [r["meetings"]["n"] for r in rows] == [0, 0, 2]
        assert rows[2]["home"]["quarters"] == [5, None, None, None]
        assert rows[2]["away"]["quarters"] == [-5, None, None, None]
