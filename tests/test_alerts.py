from datetime import UTC, datetime, timedelta

import sqlalchemy as sa

from backend import db
from backend.alerts import clutch, feed, performance


def test_clock_thresholds_and_missing_scores():
    game = {
        "clock": "5:00",
        "period": 4,
        "home": {"score": "105"},
        "away": {"score": "100"},
    }
    assert clutch(game)
    for changes in [
        {"clock": "5:01"},
        {"clock": "0:00"},
        {"period": 3},
        {"away": {}},
        {"away": {"score": "99"}},
    ]:
        assert not clutch({**game, **changes})
    assert "OT1" in clutch({**game, "period": 5, "clock": "0.8"})


def test_performance_thresholds():
    assert not performance({"points": "39", "rebounds": 10})
    assert "Triple-double" in performance(
        {"points": "11", "assists": 10, "rebounds": 10}
    )
    assert "40 PTS" in performance({"points": 40})


def test_alert_freshness_and_repeat_receipts(monkeypatch):
    from collections import OrderedDict

    from backend import alerts

    monkeypatch.setattr(alerts, "_injuries", OrderedDict())
    engine = sa.create_engine("sqlite://")
    db.meta.create_all(engine)
    now = datetime(2026, 11, 1, 8, tzinfo=UTC)
    with engine.begin() as c:
        db.seed(c)
        a, b = c.execute(sa.select(db.teams).limit(2)).all()

        def source(key, minutes):
            stamp = (now - timedelta(minutes=minutes)).isoformat()
            c.execute(
                db.sources.insert().values(
                    id=key, url="local", path=key, inserted=stamp, retrieved=stamp
                )
            )

        def injury(key, minutes, status):
            source(key, minutes)
            c.execute(
                db.observations.insert().values(
                    source=key,
                    kind="injuries",
                    item="league",
                    payload=[
                        {
                            "id": a.espn,
                            "injuries": [
                                {
                                    "athlete": {"id": "20", "displayName": "Example"},
                                    "status": status,
                                }
                            ],
                        }
                    ],
                )
            )

        injury("1" * 64, 361, "Questionable")
        assert not feed(c, now)["items"]
        injury("2" * 64, 60, "Out")
        alert = feed(c, now)["items"][0]
        assert "Questionable" in alert["detail"]
        assert len(alerts._injuries) == 2
        original = alerts.injury_entries
        parsed = []

        def count(payload):
            parsed.append(1)
            return original(payload)

        monkeypatch.setattr(alerts, "injury_entries", count)
        assert feed(c, now)["items"] == [alert]
        assert not parsed
        injury("3" * 64, 10, "Out")
        assert feed(c, now)["items"] == [alert]
        assert len(parsed) == 1
        assert not feed(c, now + timedelta(hours=7))["items"]
        source("live", 5)
        c.execute(
            db.games.insert().values(
                id="g",
                season=2027,
                day="20261101",
                tip=(now - timedelta(hours=2)).isoformat(),
                status="STATUS_IN_PROGRESS",
                home=a.id,
                away=b.id,
                stage="regular",
                source="live",
            )
        )
        c.execute(
            db.observations.insert().values(
                source="live",
                kind="live",
                item="g",
                payload={
                    "period": 4,
                    "clock": "2:30",
                    "home": {"score": 110},
                    "away": {"score": 109},
                },
            )
        )
        assert {x["kind"] for x in feed(c, now)["items"]} == {"clutch", "injury"}
        later = feed(c, now + timedelta(minutes=2))
        assert later["stale"] == 1 and later["items"] == [alert]
