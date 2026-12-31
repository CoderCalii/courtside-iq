from datetime import date
from types import SimpleNamespace

import pytest

from backend.research_desk import answer, parse

TEAMS = {
    1: {"name": "Boston Celtics", "code": "BOS"},
    2: {"name": "Atlanta Hawks", "code": "ATL"},
    3: {"name": "Los Angeles Lakers", "code": "LAL"},
    4: {"name": "Los Angeles Clippers", "code": "LAC"},
}


def test_back_to_back_question_and_evidence():
    plan = parse(
        "Which teams have the strongest fourth-quarter margins when playing on consecutive nights?",
        TEAMS,
    )
    assert plan["quarter"] == 4 and plan["b2b"] and plan["minimum"] == 3

    def sample(tid, window, **kwargs):
        assert kwargs["b2b"] is True
        return [
            {
                "id": str(i),
                "date": date(2025, 1, i + 1),
                "venue": "home",
                "rest": 0,
                "opponent": 2,
                "quarters": {4: (21 + tid, 23)} if i < 3 else {},
            }
            for i in range(4)
        ]

    rows = answer(SimpleNamespace(teams=TEAMS, sample=sample), plan)["rows"]
    assert rows[0]["team"] == 4 and rows[0]["value"] == 2
    assert rows[1]["n"] == 3 and rows[2]["record"] == [0, 0, 3]
    assert sum(g["value"] for g in rows[0]["games"]) == 6


def test_team_scope_defaults_and_direction():
    plan = parse(
        "Compare Celtics and ATL by win rate in the last ten home games", TEAMS
    )
    assert plan["teams"] == [1, 2] and plan["opponent"] is None
    assert plan["venue"] == "home" and plan["window"] == 10
    plan = parse("Boston points against the Hawks", TEAMS)
    assert plan["metric"] == "scored" and plan["opponent"] == 2
    assert parse("Which teams allow the fewest points on the road?", TEAMS)["lower"]
    assert parse("Top 5 players by assists last 10 games", TEAMS)["player"]


@pytest.mark.parametrize(
    "q",
    [
        "Which team will win tonight?",
        "Boston points without Tatum",
        "Los Angeles win rate",
        "Players Q4 assists",
        "Home and away points",
        "Top 99 teams by margin",
        "Q2 win rate and points",
    ],
)
def test_unsupported_inputs(q):
    with pytest.raises(ValueError):
        parse(q, TEAMS)


def test_research_scope_clarification():
    assert parse("Teams by points with 2 days rest", TEAMS)["rest"] == 2
    with pytest.raises(ValueError, match="players or teams"):
        parse("Who scored the most points in the last 10 games?", TEAMS)
    assert parse("Top 5 players by points per game", TEAMS)["player"]
    assert not parse("Top 5 teams by points per game", TEAMS)["player"]


@pytest.mark.parametrize(
    ("phrase", "expected"),
    [
        ("> 2", [4, 3]),
        ("over 2", [4, 3]),
        ("more than two", [4, 3]),
        ("2+", [4, 2]),
        (">=2", [4, 2]),
        ("≥ 2", [4, 2]),
        ("at least 2", [4, 2]),
        ("<2", [1, 0]),
        ("under two", [1, 0]),
        ("less than 2", [1, 0]),
        ("<= 2", [1, 2]),
        ("≤2", [1, 2]),
        ("at most two", [1, 2]),
    ],
)
def test_rest_comparison_precedes_window(phrase, expected):
    plan = parse(f"Boston points with {phrase} days rest last 2 games", TEAMS)

    def sample(tid, window, **kwargs):
        assert window is None and kwargs["rest"] is None
        return [
            {
                "id": str(i),
                "date": date(2025, 1, 10 - i),
                "venue": "away",
                "opponent": 2,
                "rest": r,
                "score": 100,
                "against": 90,
            }
            for i, r in enumerate([None, 1, 4, 2, 0, 3])
        ]

    result = answer(SimpleNamespace(teams=TEAMS, sample=sample), plan)
    assert [g["rest"] for g in result["rows"][0]["games"]] == expected
