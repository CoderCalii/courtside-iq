from datetime import date
from zoneinfo import ZoneInfo

import sqlalchemy as sa

from backend import db
from backend.briefing import daily_brief, summarize


def test_local_day_cutoff_stage_and_player_coverage():
    engine = sa.create_engine("sqlite://")
    db.meta.create_all(engine)
    with engine.begin() as c:
        c.execute(
            db.players.insert(),
            [{"id": "p", "name": "Player"}, {"id": "q", "name": "Other"}],
        )
        for i in range(1, 13):
            gid = str(i)
            c.execute(
                db.games.insert().values(
                    id=gid,
                    season=2027,
                    stage="playoffs" if i == 11 else "regular",
                    day=f"202612{i:02d}",
                    tip=f"2026-12-{i:02d}T18:00:00+00:00",
                    home=1,
                    away=2,
                    hp=100 + i,
                    ap=100,
                    status="STATUS_FINAL",
                    source="fixture",
                )
            )
            for player in ("p", "q"):
                c.execute(
                    db.lines.insert().values(
                        game=gid,
                        team=1,
                        player=player,
                        dnp=False,
                        stats={"points": i}
                        if player == "p"
                        else ({"points": 60} if i != 9 else {}),
                        source="fixture",
                    )
                )

        def read(zone):
            return daily_brief(c, 2027, "regular", date(2026, 12, 11), ZoneInfo(zone))

        result = read("Asia/Manila")
        assert result["positive"]["margin"] == 8
        assert result["negative"]["wins"] == 0
        assert result["shift"]["change"] == 5
        assert result["shift"]["tied"]
        assert result["scorer"]["points"] == 8
        assert result["players"] == 1
        assert read("UTC")["total"] == 0
        c.execute(
            db.games.update().where(db.games.c.id == "10").values(hp=None, ap=None)
        )
        result = read("Asia/Manila")
        assert result["positive"]["margin"] == 7
        assert result["shift"] is None
        assert result["scorer"]["points"] == 7


def test_no_invented_story_for_missing_or_flat_history():
    assert summarize({}, {}, 2)["positive"] is None
    result = summarize({1: [{"value": 4}] * 10}, {}, 1)
    assert result["negative"] is None
    assert result["shift"] is None
    assert result["scorer"] is None


def test_watchlist_orders_by_significance_and_requires_complete_samples():
    from backend.briefing import watchlist

    rows = [
        {
            "id": i,
            "scored": 110 if i < 5 else 102,
            "allowed": 100,
            "value": 10 if i < 5 else 2,
        }
        for i in range(20)
    ]
    flat = [{"id": i, "scored": 100, "allowed": 99, "value": 1} for i in range(20)]
    players = {
        (3, "p", "Player"): list(reversed(rows)),
        (3, "q", "Incomplete"): rows[:-1],
        (3, "r", "Flat"): flat,
    }
    games = [{"id": "a", "away": 1, "home": 2}, {"id": "b", "away": 3, "home": 4}]
    report = watchlist(games, {1: rows, 3: flat}, players)
    assert report["tested"] == 2
    first, second = report["watch"]
    assert first["id"] == "b"
    (signal,) = first["signals"]
    assert signal["adjusted"] == 2 / 15504
    assert signal["recent"] == 10
    assert signal["previous"] == 2
    assert [s["stat"] for s in second["signals"]] == ["value", "scored"]
    assert watchlist(games, {1: rows[:9]}, {})["watch"] == []
    assert watchlist(games, {1: flat}, {})["watch"] == []


def test_scoring_tails_match_all_index_combinations():
    from itertools import combinations
    from math import comb

    from backend.briefing import scoring_test

    for values in (
        [0] * 20,
        [1, 2, 3, 4, 5] * 4,
        [1] * 5 + [2] * 15,
        [0, 11, 0, 0, 12, 2, 17, 19, 18, 14, 10, 11, 18, 10, 2, 0, 23, 20, 22, 1],
    ):
        total = sum(values)
        gap = abs(4 * sum(values[:5]) - total)
        expected = sum(
            abs(4 * sum(group) - total) >= gap for group in combinations(values, 5)
        ) / comb(20, 5)
        assert scoring_test(values) == expected
