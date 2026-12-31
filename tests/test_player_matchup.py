from backend.player_matchup import leaders, player_line


def test_shot_points_exclude_free_throws_and_keep_missing_values():
    raw = {
        "fieldGoalsMade-fieldGoalsAttempted": "6-14",
        "threePointFieldGoalsMade-threePointFieldGoalsAttempted": "2-5",
        "freeThrowsMade-freeThrowsAttempted": "5-5",
        "points": "19",
    }
    assert player_line(raw)["field_points"] == 14
    assert player_line(raw)["points"] == 19
    assert player_line({})["boards"] is None
    assert player_line({})["field_points"] is None


def test_rotation_cutoff_and_meeting_scope():
    games = [{"id": i, "date": str(i)} for i in range(7)]
    side = {
        "games": games[:5],
        "rotation": {"players": [{"id": i, "name": str(i)} for i in range(3)]},
    }
    records = {
        i: {
            j: {"points": points, "boards": boards, "field_points": None}
            for j in range(n)
        }
        for i, points, boards, n in [(0, 40, 6, 2), (1, 20, 1, 3), (2, 10, 4, 7)]
    }
    result = leaders(side, games[5:], records)
    assert result["points"]["id"] == 1
    assert not result["points"]["meetings"]
    assert result["boards"]["id"] == 2
    assert len(result["boards"]["recent"]) == 5
    assert len(result["boards"]["meetings"]) == 2
    assert "field_points" not in result
    side["games"] = games
    assert leaders(side, [], records)["points"]["id"] == 2
