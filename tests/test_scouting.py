"""Synthetic shooting, overtime and lineup fixtures."""

from types import SimpleNamespace

import pytest

from backend.metrics import efficiency, record
from backend.rotation import reconstruct


def test_decided_fraction_and_ties():
    r = record([(20, 10), (15, 15), (15, 20)])
    assert r["win_rate"] == 1 / 3
    assert r["win_rate_decided"] == 0.5 and r["tie_rate"] == 1 / 3
    assert r["median_margin"] == 0


def test_ratings_pace_and_missing_values():
    raw = {
        "fieldGoalsMade-fieldGoalsAttempted": "40-90",
        "threePointFieldGoalsMade-threePointFieldGoalsAttempted": "10-30",
        "freeThrowsMade-freeThrowsAttempted": "10-20",
        "offensiveRebounds": "10",
        "defensiveRebounds": "35",
        "assists": "20",
        "totalTurnovers": "12",
    }
    sample = [
        {
            "id": "1",
            "team": 1,
            "opponent": 2,
            "score": 100,
            "against": 99,
            "duration": 53,
        }
    ]
    result = efficiency(sample, {("1", 1): raw, ("1", 2): raw})
    assert result["shooting"]["efg"] == 0.5
    assert result["shooting"]["ts"] == pytest.approx(100 / 197.6)
    assert result["pace"] == pytest.approx(100.8 * 48 / 53)
    assert result["net_rating"] == pytest.approx(100 / 100.8)
    assert efficiency(sample, {("1", 1): raw})["n"] == 0


def test_rotations_require_matching_minutes_plus_minus_and_periods():
    rows = {
        str(i): SimpleNamespace(
            starter=i < 5,
            stats={
                "minutes": "24" if i in (0, 5) else "48",
                "plusMinus": "0" if i == 5 else "+2",
                "points": "2" if i == 0 else "0",
            },
        )
        for i in range(6)
    }
    events = [
        (1, "11:50", "Shot", "1", ("0",), 2, 0),
        (2, "0:00", "Substitution", "1", ("5", "0"), 2, 0),
        (4, "0:00", "End Game", "1", (), 2, 0),
    ]
    q = {1: (2, 0), 2: (0, 0), 3: (0, 0), 4: (0, 0)}

    def reconstruct_fixture():
        return reconstruct(events, rows, 1, True, 2, 0, 48, q)

    report = reconstruct_fixture()
    assert report["lineup"]["closing"] == ["1", "2", "3", "4", "5"]
    assert report["player_quarters"]["0"] == [2, 0, 0, 0]
    rows["5"].stats["plusMinus"] = "3"
    assert reconstruct_fixture()["lineup"] is None
    rows["5"].stats["plusMinus"] = "0"
    rows["5"].stats["minutes"] = None
    assert reconstruct_fixture()["lineup"] is None
    q[1] = (1, 0)
    assert reconstruct_fixture() is None
