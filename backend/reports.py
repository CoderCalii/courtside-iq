"""Read-only scouting endpoints."""

from contextlib import contextmanager
from datetime import date
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import func, select

from .briefing import daily_brief
from .db import boxes, games, periods
from .metrics import efficiency
from .profiles import logs, player_record, situations, team_injuries
from .radar import radar
from .scouting import Season, day, schedule

router = APIRouter(prefix="/api/v1", tags=["Scouting"])
Stage = Literal["regular", "playoffs", "play-in", "cup-final"]
Venue = Literal["all", "home", "away"]


@contextmanager
def database():
    from .api import engine

    with engine.connect() as c:
        if c.dialect.name == "sqlite":
            c.exec_driver_sql("BEGIN")
        else:
            c.execution_options(isolation_level="REPEATABLE READ")
        yield c


def validate_dates(start, end):
    if start and end and end < start:
        raise HTTPException(422, "End date precedes start date")


@router.get("/teams/{tid}/scouting")
def scouting(
    tid: int,
    season: int,
    stage: Stage = "regular",
    window: int = Query(10, ge=1, le=100),
    venue: Venue = "all",
    opponent: int | None = None,
    conference: Literal["East", "West"] | None = None,
    rest: int | None = Query(None, ge=0),
    back_to_back: bool | None = None,
    start: date | None = None,
    end: date | None = None,
    player: str | None = None,
    played: bool = True,
):
    validate_dates(start, end)
    with database() as c:
        s = Season(c, season, stage)
        sample = s.sample(
            tid,
            window,
            venue,
            opponent,
            conference,
            rest,
            back_to_back,
            start,
            end,
            player,
            played,
        )
        report = s.report(tid, sample)
        report["current_injuries"] = team_injuries(c, s.teams[tid])
        report["situations"] = situations(s, sample)
        return report


@router.get("/players/{pid}/scouting")
def player_scouting(
    pid: str,
    season: int,
    stage: Stage = "regular",
    window: int = Query(10, ge=1, le=100),
    venue: Venue = "all",
    team: int | None = None,
    team_window: bool = False,
    start: date | None = None,
    end: date | None = None,
):
    validate_dates(start, end)
    with database() as c:
        return player_record(
            Season(c, season, stage),
            pid,
            window,
            venue,
            team,
            start,
            end,
            team_window and team is not None,
        )


@router.get("/analytics/quarter-rankings")
def rankings(
    season: int,
    period: int = Query(1, ge=0, le=4),
    start: date | None = None,
    end: date | None = None,
    stage: Stage = "regular",
    window: int = Query(10, ge=1, le=100),
    venue: Venue = "all",
    metric: Literal[
        "margin", "win_rate", "scored", "allowed", "adjusted_margin"
    ] = "margin",
):
    validate_dates(start, end)
    with database() as c:
        s = Season(c, season, stage)
        table = []
        for tid, t in s.teams.items():
            sample = s.sample(tid, window, venue, start=start, end=end)
            if period:
                q = s.quarters(sample)[period - 1]
            else:
                report = s.report(tid, sample)
                q = {
                    **report["record"],
                    "offensive_rating": report["efficiency"].get("offensive_rating"),
                    "defensive_rating": report["efficiency"].get("defensive_rating"),
                }
            pairs = [
                g["quarters"].get(period) if period else (g["score"], g["against"])
                for g in sample[:5]
            ]
            q["form"] = [
                "W" if a > b else "L" if a < b else "T"
                for a, b in reversed([p for p in pairs if p])
            ]
            table.append({"team": t, "games": [g["id"] for g in sample], **q})
        available = [r for r in table if r.get(metric) is not None]
        available.sort(key=lambda r: r[metric], reverse=metric != "allowed")
        for i, r in enumerate(available):
            r["rank"] = (
                available[i - 1]["rank"]
                if i and available[i - 1][metric] == r[metric]
                else i + 1
            )
        return available + [dict(r, rank=None) for r in table if r.get(metric) is None]


def compare(s, home, away, window, when=None):
    if home == away:
        raise HTTPException(422, "Select two different teams")
    results = []
    for tid in (home, away):
        sample = s.sample(tid, window)
        report = s.report(tid, sample)
        if when:
            report["schedule"] = schedule(s.calendar[tid], when)
        else:
            report["current_injuries"] = team_injuries(s.c, s.teams[tid])
        results.append(report)
    h, a = results
    differences = {}
    for section, keys in [
        ("record", ["margin", "scored", "allowed"]),
        ("efficiency", ["offensive_rating", "defensive_rating", "pace", "net_rating"]),
        ("rotation", ["bench_points", "starter_points"]),
    ]:
        for k in keys:
            x, y = h[section].get(k), a[section].get(k)
            differences[k] = x - y if x is not None and y is not None else None
    return {
        "home": h,
        "away": a,
        "home_minus_away": differences,
        "head_to_head": s.sample(home, window, opponent=away),
        "method": "Descriptive only. Season and stage are shared. Head-to-head results can span roster changes.",
    }


@router.get("/analytics/matchup")
def matchup(
    home: int,
    away: int,
    season: int,
    window: int = Query(10, ge=1, le=100),
    stage: Stage = "regular",
):
    with database() as c:
        return compare(Season(c, season, stage), home, away, window)


@router.get("/games/{gid}/analysis")
def game_report(gid: str, window: int = Query(10, ge=1, le=100)):
    with database() as c:
        g = c.execute(select(games).where(games.c.id == gid)).first()
        if not g:
            raise HTTPException(404, "Unknown game")
        s = Season(c, g.season, g.stage, g.tip)
        report = compare(s, g.home, g.away, window, day(g.day))
        report["cutoff"] = g.tip
        if g.hp is None:
            for side in ("home", "away"):
                report[side]["current_injuries"] = team_injuries(
                    c, report[side]["team"]
                )
        return report


@router.get("/games/{gid}/rotations")
def rotations(gid: str):
    with database() as c:
        g = c.execute(select(games).where(games.c.id == gid)).first()
        if not g or g.hp is None:
            raise HTTPException(404, "No completed game")
        s = Season(c, g.season, g.stage)
        sample = [next(r for r in s.log[t] if r["id"] == gid) for t in [g.home, g.away]]
        return {
            "game": gid,
            "teams": [
                {"team": r["team"], "log": detail} for r, detail in logs(s, sample)
            ],
            "method": "Lineups require complete substitution sequences, player minutes within one minute, and matching plus-minus. Null indicates insufficient evidence.",
        }


@router.get("/daily-brief")
def daily_report(
    season: int,
    stage: Stage,
    local_date: date,
    tz: Literal["Asia/Manila", "America/New_York", "UTC"],
):
    with database() as c:
        return daily_brief(c, season, stage, local_date, ZoneInfo(tz))


def rank_metrics(rows):
    for key in {key for row in rows for key in row["values"]}:
        eligible = [row for row in rows if row["values"].get(key) is not None]
        lower = key in {"defensive_rating", "opp_efg", "turnover_rate", "allowed"}
        eligible.sort(key=lambda row: row["values"][key], reverse=not lower)
        for i, row in enumerate(eligible):
            if i == 0 or row["values"][key] != eligible[i - 1]["values"][key]:
                rank = i + 1
            row["ranks"][key] = rank
    return rows


def rating_samples(c, season, stage, window):
    """Only load the finals and period counts needed for possession estimates."""
    query = (
        select(games.c.id, games.c.home, games.c.away, games.c.hp, games.c.ap)
        .where(
            games.c.season == season, games.c.stage == stage, games.c.hp.is_not(None)
        )
        .order_by(games.c.tip, games.c.id)
    )
    samples = {}
    for g in c.execute(query):
        for team, opponent, score, against in (
            (g.home, g.away, g.hp, g.ap),
            (g.away, g.home, g.ap, g.hp),
        ):
            samples.setdefault(team, []).append(
                {
                    "id": g.id,
                    "team": team,
                    "opponent": opponent,
                    "score": score,
                    "against": against,
                }
            )
    for team, rows in samples.items():
        samples[team] = rows[-window:][::-1] if window else rows[::-1]
    ids = {g["id"] for rows in samples.values() for g in rows}
    counts = dict(
        c.execute(
            select(periods.c.game, func.count())
            .where(periods.c.game.in_(ids))
            .group_by(periods.c.game)
        ).all()
    )
    for rows in samples.values():
        for g in rows:
            g["duration"] = 48 + 5 * max(0, counts.get(g["id"], 0) - 4)
    return samples, ids


@router.get("/team-ratings")
def team_ratings(
    season: int, stage: Stage = "regular", window: int = Query(0, ge=0, le=100)
):
    with database() as c:
        samples, ids = rating_samples(c, season, stage, window)
        lookup = {
            (r.game, r.team): {stat["name"]: stat["displayValue"] for stat in r.stats}
            for r in c.execute(select(boxes).where(boxes.c.game.in_(ids)))
        }
        rows = []
        for team, sample in samples.items():
            e = efficiency(sample, lookup)
            values = {
                key: e.get(key)
                for key in (
                    "offensive_rating",
                    "defensive_rating",
                    "net_rating",
                    "pace",
                    "possessions_per_game",
                    "turnover_rate",
                    "assist_rate",
                    "offensive_rebound_rate",
                    "defensive_rebound_rate",
                )
            }
            values.update(
                efg=e["shooting"].get("efg"),
                opp_efg=e["opponent_shooting"].get("efg"),
                three_rate=e["shooting"].get("three_attempt_rate"),
                ft_rate=e["shooting"].get("free_throw_rate"),
                scored=sum(g["score"] for g in sample) / len(sample),
                allowed=sum(g["against"] for g in sample) / len(sample),
            )
            rows.append(
                {
                    "team": team,
                    "games": len(sample),
                    "boxes": e["n"],
                    "shots": e["shooting"]["n"],
                    "opponent": e["opponent_shooting"]["n"],
                    "values": values,
                    "ranks": {},
                }
            )
        return rank_metrics(rows)


@router.get("/league-radar")
def league_radar(season: int, stage: Stage = "regular"):
    with database() as c:
        return radar(c, season, stage)
