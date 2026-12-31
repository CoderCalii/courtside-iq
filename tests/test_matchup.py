"""Offline regression checks for descriptive matchup factors."""

from datetime import UTC, date, datetime, timedelta

import pytest
import sqlalchemy as sa

from backend import db
from backend.matchup import form, personnel, player_splits, similar, workload


def test_windows_and_regulation_only():
    rows = [
        {
            "score": 110 if i < 5 else 100,
            "against": 99,
            "quarters": {
                1: (25, 24),
                2: (20, 21),
                3: (23, 19),
                4: (27, 29),
                5: (15, 6),
            },
        }
        for i in range(10)
    ]
    rows[0]["quarters"] = {}
    assert form(rows) == {
        "last": 11,
        "previous": 1,
        "complete": 9,
        "first": 0,
        "second": 2,
    }
    assert form(rows[:9])["previous"] is None
    assert form(rows[:1])["first"] is None


def test_similarity_ignores_candidate_result_and_excludes_same_day():
    log = {}
    for team, opp in [(1, 2), (2, 1), (3, 4), (4, 3)]:
        log[team] = [
            {
                "id": f"{min(team, opp)}-{i}",
                "score": 100,
                "against": 100,
                "team": team,
                "opponent": opp,
                "date": date(2026, 1, i + 1),
                "venue": "home" if team < opp else "away",
            }
            for i in range(6)
        ]
    log[3][-1]["rest"] = 2
    log[4][-1]["rest"] = 0
    log[3][-1]["quarters"] = {1: (40, 25), 2: (50, 25), 3: (44, 29), 4: (46, 21)}
    log[3][-1]["score"] = 180
    log[4][-1]["against"] = 180
    result = similar(log, 1, 2)
    assert result["eligible"] == 1 and result["examples"][0]["distance"] == 0
    assert result["examples"][0]["rest"] == {"home": 2, "away": 0}
    assert result["examples"][0]["quarter_margins"] == [15, 25, 15, 25]
    del log[3][-1]["quarters"][3]
    assert similar(log, 1, 2)["examples"][0]["quarter_margins"] is None
    log[4][-2]["date"] = log[4][-1]["date"]
    assert not similar(log, 1, 2)["examples"]
    log[1] = log[1][:4]
    assert not similar(log, 1, 2)["available"]


@pytest.fixture
def schedule():
    engine = sa.create_engine("sqlite://")
    db.meta.create_all(engine)
    now = datetime(2030, 1, 1, tzinfo=UTC)
    with engine.begin() as c:
        db.seed(c)
        ids = list(c.scalars(sa.select(db.teams.c.id).limit(3)))
        c.execute(
            db.sources.insert().values(
                id="s",
                url="local",
                retrieved=now.isoformat(),
                inserted=now.isoformat(),
                path="test",
            )
        )
        for i in range(8):
            at = now + timedelta(days=i)
            c.execute(
                db.games.insert().values(
                    id=str(i),
                    season=2030,
                    stage="regular",
                    day=at.strftime("%Y%m%d"),
                    tip=at.isoformat(),
                    home=ids[0],
                    away=ids[1] if i == 7 else ids[2],
                    source="s",
                    status="STATUS_SCHEDULED",
                )
            )
        yield c, ids, now
    engine.dispose()


def test_workload_counts_intervening_games_and_skips_postponed(schedule):
    c, (h, a, _), now = schedule
    c.execute(
        db.games.update().where(db.games.c.id == "5").values(status="STATUS_POSTPONED")
    )
    out = workload(c, 2030, "regular", h, a, now)
    assert out["home"] == {"rest": 0, "four": 3, "seven": 6}
    assert out["away"]["rest"] is None
    assert workload(c, 2030, "regular", a, h, now) is None


def test_dnp_requires_explicit_rows(schedule):
    c, (h, _, _), _ = schedule
    c.execute(db.players.insert().values(id="p", name="Player"))
    sample = [{"id": str(i), "score": 100 + i, "against": 100} for i in range(8)]
    for i in range(6):
        c.execute(
            db.lines.insert().values(
                player="p", team=h, game=str(i), dnp=i >= 3, source="s"
            )
        )
    result = player_splits(c, h, sample)[0]
    assert result["played"] == result["missed"] == 3
    assert result["with_margin"] == 1 and result["without_margin"] == 4
    assert not player_splits(c, h, sample[:5])

    scorer = personnel(c, h, sample)["scorers"][0]
    assert len(scorer["on"]) == len(scorer["off"]) == 3
    assert scorer["ppg"] is None
    assert result["with_record"]["wins"] == 2
    assert result["without_record"]["wins"] == 3


def test_starting_groups_and_pooled_bench_share(schedule):
    c, (team, _, _), _ = schedule
    sample = []
    for i in range(6):
        c.execute(db.players.insert().values(id=str(i), name=f"Player {i}"))
    for g in range(7):
        sample.append({"id": str(g), "score": 100 + g, "against": 101})
        for i in range(6):
            starter = i < 5 if g != 3 else i > 0
            if g == 4 and i == 5:
                starter = None
            if g == 5 and i == 4:
                starter = False
            points = 18 if starter else 10 + g
            c.execute(
                db.lines.insert().values(
                    team=team,
                    game=str(g),
                    player=str(i),
                    source="s",
                    starter=starter,
                    dnp=False,
                    stats={"points": str(points + (g == 6))},
                )
            )
    report = personnel(c, team, sample)
    common, rare = report["units"]
    assert common["games"] == ["0", "1", "2"]
    assert common["record"]["margin"] == 0
    assert common["record"]["margin_sd"] == 1
    assert rare["record"] is None
    b = report["bench"]
    assert b["n"] == 4
    assert b["share"] == pytest.approx(46 / 406)
    assert b["ppg"] == 11.5 and b["starters"] == 90
    assert b["contributors"][0]["id"] == "5"
    assert b["contributors"][0]["games"] == 3
    assert b["contributors"][0]["ppg"] == 11
