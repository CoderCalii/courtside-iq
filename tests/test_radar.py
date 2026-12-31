import sqlalchemy as sa

from backend import db
from backend.radar import radar


def test_radar_stage_recency_dnp_and_independent_windows():
    engine = sa.create_engine("sqlite://")
    db.meta.create_all(engine)
    with engine.begin() as c:
        c.execute(
            db.players.insert(), [{"id": p, "name": p} for p in ("active", "absent")]
        )
        for i in range(1, 14):
            c.execute(
                db.games.insert().values(
                    id=str(i),
                    season=2027,
                    stage="regular" if i <= 12 else "playoffs",
                    day=f"202612{i:02d}",
                    tip=f"2026-12-{i:02d}T00:00:00+00:00",
                    home=1,
                    away=2,
                    hp=110 if i >= 8 else 101,
                    ap=100,
                    status="STATUS_FINAL",
                    source="fixture",
                )
            )
            for p in ("active", "absent"):
                c.execute(
                    db.lines.insert().values(
                        game=str(i),
                        team=1,
                        player=p,
                        dnp=i in (6, 12) or (p == "absent" and i >= 10),
                        stats={"points": 14 if i >= 7 else 25},
                        source="fixture",
                    )
                )
        r = radar(c, 2027, "regular")
        assert r["teams"] == 2 and r["players"] == 1
        flags = r["findings"]
        assert [f["title"] for f in flags] == [
            "Margin swing",
            "Margin swing",
            "Scoring decline",
        ]
        decline = flags[-1]
        assert decline["player"] == "active"
        assert [g["id"] for g in decline["games"]] == [
            "11",
            "10",
            "9",
            "8",
            "7",
            "5",
            "4",
            "3",
            "2",
            "1",
        ]
        assert radar(c, 2026, "regular") == {"players": 0, "teams": 0, "findings": []}
