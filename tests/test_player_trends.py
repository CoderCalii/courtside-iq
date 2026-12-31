from statistics import stdev

import pytest

from backend.profiles import player_trends


def appearance(points, starter=True, attempts=10):
    return {
        "points": points,
        "starter": starter,
        "minutes": 30,
        "rebounds": 3,
        "assists": 4,
        "stats": {
            "fieldGoalsMade-fieldGoalsAttempted": f"1-{attempts}",
            "threePointFieldGoalsMade-threePointFieldGoalsAttempted": "0-0",
            "freeThrowsMade-freeThrowsAttempted": "0-0",
        },
    }


def test_distinct_windows_role_and_consistency():
    rows = [appearance(n, n > 5) for n in range(11, 0, -1)]
    t = player_trends(rows)
    assert t["recent"]["points"] == 9
    assert t["previous"]["points"] == 4
    assert t["ten"]["points"] == 6.5
    assert t["stage"]["points"] == 6
    assert t["stage"]["sd"] == pytest.approx(stdev(range(1, 12)))
    assert t["starts"]["n"] == 6
    assert t["bench"]["n"] == 5
    assert len(t["games"]) == 10


def test_pooled_attempts_missing_values_and_unknown_roles():
    t = player_trends(
        [appearance(8, attempts=4), appearance(12, attempts=16), appearance(None, None)]
    )
    assert t["recent"]["shooting"]["ts"] == pytest.approx(0.5)
    assert t["recent"]["points_n"] == 2
    assert t["recent"]["n"] == 3
    assert t["previous"]["points"] is None
    assert t["bench"]["n"] == 0
    assert t["starts"]["n"] == 2
    assert player_trends([appearance(0)])["recent"]["sd"] is None
    assert player_trends([])["stage"]["points"] is None
