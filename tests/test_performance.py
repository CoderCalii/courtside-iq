from backend.performance import performance


def sample(points):
    return [
        {
            "points": v,
            "minutes": 30 if i < 5 else 25,
            "id": str(i),
            "date": "2026-12-01",
        }
        for i, v in enumerate(points)
    ]


def titles(rows):
    return [item["title"] for item in performance(rows)]


def test_streak_uses_latest_consecutive_appearances_and_highest_floor():
    rows = sample([42, 40, 45, None, 44, 44])
    (flag,) = performance(rows)
    assert flag["detail"].startswith("40+")
    assert [g["id"] for g in flag["games"]] == ["0", "1", "2"]
    assert not performance(rows[1:])


def test_breakout_and_rotation_thresholds():
    rows = sample([16] * 5 + [10] * 5)
    assert titles(rows) == ["Scoring breakout", "More playing time"]
    assert performance(rows[:-1]) == []
    rows[0]["minutes"] = None
    assert titles(rows) == ["Scoring breakout"]
    assert "Scoring breakout" not in titles(sample([50, 11, 11, 11, 11] + [10] * 5))


def test_pooled_shooting_coverage_and_volume():
    rows = sample([8] * 5 + [12] * 5)
    for i, row in enumerate(rows):
        row["shots"] = (4, 8, 0, 3, 0, 0) if i < 5 else (5, 8, 2, 3, 0, 0)
    assert titles(rows)[-2:] == ["Three-point slump", "True shooting down"]
    rows[0]["shots"] = (4, 7, 0, 2, 0, 0)
    assert titles(rows) == ["More playing time"]
    rows[0]["shots"] = None
    assert titles(rows) == ["More playing time"]


def test_decline_requires_established_scoring_and_repeated_drop():
    assert "Scoring decline" in titles(sample([14] * 5 + [20] * 5))
    assert "Scoring decline" not in titles(sample([0, 29, 29, 29, 29] + [30] * 5))
    assert "Scoring decline" not in titles(sample([10] * 5 + [19] * 5))
