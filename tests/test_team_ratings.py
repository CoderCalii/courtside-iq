from backend.reports import rank_metrics


def test_team_ratings_lower_defense_faster_pace_ties_and_missing():
    rows = rank_metrics(
        [
            {"values": {"defensive_rating": d, "pace": p, "opp_efg": f}, "ranks": {}}
            for d, p, f in [
                (99, 101, 0.5),
                (99, 100, None),
                (110, 102, 0.4),
                (None, None, None),
            ]
        ]
    )
    assert [row["ranks"].get("defensive_rating") for row in rows] == [1, 1, 3, None]
    assert [row["ranks"].get("pace") for row in rows] == [2, 3, 1, None]
    assert [row["ranks"].get("opp_efg") for row in rows] == [2, None, 1, None]


def test_rating_samples_match_season_windows_and_overtime():
    import sqlalchemy as sa

    from backend import db
    from backend.reports import rating_samples
    from backend.scouting import Season

    engine = sa.create_engine("sqlite://")
    db.meta.create_all(engine)
    with engine.begin() as c:
        db.seed(c)
        home, away = c.scalars(sa.select(db.teams.c.id).limit(2)).all()
        for i, (stage, periods) in enumerate(
            [("regular", 4), ("regular", 6), ("playoffs", 5)], start=1
        ):
            c.execute(
                db.games.insert().values(
                    id=str(i),
                    season=2027,
                    stage=stage,
                    day=f"2026120{i}",
                    tip=f"2026-12-0{i}T18:00:00+00:00",
                    home=home,
                    away=away,
                    hp=121,
                    ap=120,
                    status="STATUS_FINAL",
                    source="fixture",
                )
            )
            for number in range(1, periods + 1):
                c.execute(
                    db.periods.insert().values(
                        game=str(i), period=number, home=20, away=20
                    )
                )
        scope = Season(c, 2027, "regular")
        for window in [1, 0]:
            sample, ids = rating_samples(c, 2027, "regular", window)
            assert ids == ({"2"} if window else {"1", "2"})
            assert sample[away][0]["duration"] == 58
            for team in (home, away):
                reference = scope.sample(team, window or 100)
                assert sample[team] == [
                    {k: g[k] for k in sample[team][0]} for g in reference
                ]
