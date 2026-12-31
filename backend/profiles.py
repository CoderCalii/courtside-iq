import re
from collections import defaultdict
from datetime import UTC, datetime

from fastapi import HTTPException
from sqlalchemy import select

from .db import boxes, lines, observations, players, sources
from .metrics import attempts, avg, number, ratio, shooting, spread, team_counts
from .performance import performance
from .rotation import analysis


def injury_report(c):
    receipt = c.execute(
        select(observations, sources.c.retrieved)
        .join(sources)
        .where(observations.c.kind == "injuries")
        .order_by(sources.c.retrieved.desc())
        .limit(1)
    ).first()
    if not receipt:
        return None, {}
    return {
        "source": receipt.source,
        "retrieved": receipt.retrieved,
        "stale": (
            datetime.now(UTC) - datetime.fromisoformat(receipt.retrieved)
        ).total_seconds()
        > 21600,
    }, injury_entries(receipt.payload)


def injury_entries(payload):
    by_team = defaultdict(list)
    for group in payload:
        for injury in group.get("injuries", []):
            p = injury.get("athlete") or {}
            link = next(
                (
                    m.group(1)
                    for a in p.get("links", [])
                    if (m := re.search(r"/id/(\d+)", a.get("href", "")))
                ),
                None,
            )
            by_team[str(group["id"])].append(
                {
                    "player": p.get("id") or link,
                    "name": p.get("displayName"),
                    "status": injury.get("status"),
                    "date": injury.get("date"),
                }
            )
    return by_team


def team_injuries(c, team):
    info, data = injury_report(c)
    return {"report": info, "entries": data.get(str(team["espn"]))}


def logs(s, sample):
    grouped = defaultdict(dict)
    paths = {}
    ids = [g["id"] for g in sample]
    for row in s.c.execute(
        select(lines, sources.c.path)
        .join(sources)
        .where(lines.c.game.in_(ids), lines.c.dnp.is_(False))
    ):
        grouped[row.game, row.team][row.player] = row
        paths[row.game, row.team] = (row.path, row.source)
    for g in sample:
        key = (g["id"], g["team"])
        yield g, analysis(g, s.teams[g["team"]], grouped[key], paths.get(key))


def situations(s, sample):
    states = []
    runs = []
    first = []
    rotations = []
    for g, log in logs(s, sample):
        if not log:
            continue
        states.append(log["states"])
        runs.append(log["longest_run"])
        unit = log["lineup"]
        if unit:
            rotations.append(g["id"])
            if unit["changes"]:
                first.append(unit["changes"][0]["elapsed"])
    return {
        "n": len(states),
        "mean_longest_run": avg(runs),
        "average_net_points": {k: avg(r[k] for r in states) for k in states[0]}
        if states
        else None,
        "validated_lineup_games": rotations,
        "first_sub_seconds": avg(first),
        "first_sub_n": len(first),
    }


def player_trends(rows):
    """Newest first, one entry per recorded appearance in the filtered stage."""

    def summarize(group):
        result = {"n": len(group)}
        for key in ("points", "minutes", "rebounds", "assists"):
            values = [r[key] for r in group if r[key] is not None]
            result[key] = avg(values)
            result[key + "_n"] = len(values)
            if key == "points":
                result["sd"] = spread(values)
        result["shooting"] = shooting([(r["stats"], r["points"]) for r in group])
        return result

    return {
        "findings": performance(
            [{**r, "shots": attempts(r["stats"])} for r in rows[:10]]
        ),
        "recent": summarize(rows[:5]),
        "previous": summarize(rows[5:10]),
        "ten": summarize(rows[:10]),
        "stage": summarize(rows),
        "starts": summarize([r for r in rows if r["starter"] is True]),
        "bench": summarize([r for r in rows if r["starter"] is False]),
        "games": [{k: v for k, v in r.items() if k != "stats"} for r in rows[:10]],
    }


def trend_rows(s, lookup, tid, venue, start, end):
    rows = []
    for team in s.log:
        if tid is not None and team != tid:
            continue
        for g in s.sample(team, None, venue, start=start, end=end):
            line = lookup.get((g["id"], team))
            if line is None:
                continue
            stats = line.stats or {}
            rows.append(
                {
                    "id": g["id"],
                    "date": g["date"],
                    "tip": g["tip"],
                    "opponent": g["opponent"],
                    "venue": g["venue"],
                    "starter": line.starter,
                    "stats": stats,
                    **{
                        k: number(stats.get(k))
                        for k in ("minutes", "points", "rebounds", "assists")
                    },
                }
            )
    return sorted(rows, key=lambda r: r["tip"], reverse=True)


def player_record(s, pid, window, venue, tid, start, end, team_window=False):
    c = s.c
    name = c.scalar(select(players.c.name).where(players.c.id == pid))
    if not name:
        raise HTTPException(404, "Unknown player")
    lookup = {
        (r.game, r.team): r
        for r in c.execute(
            select(lines).where(lines.c.player == pid, lines.c.dnp.is_(False))
        )
    }
    rest_days = {}
    previous = None
    for g in sorted(
        (
            g
            for group in s.calendar.values()
            for g in group
            if (g["id"], g["team"]) in lookup
        ),
        key=lambda g: g["tip"],
    ):
        rest_days[g["id"]] = (
            max(0, (g["date"] - previous).days - 1) if previous else None
        )
        previous = g["date"]
    sample = sorted(
        [
            g
            for team in list(s.log)
            if tid is None or tid == team
            for g in s.sample(
                team, window if team_window else None, venue, start=start, end=end
            )
            if (g["id"], team) in lookup
        ],
        key=lambda g: g["tip"],
        reverse=True,
    )[:window]
    team_boxes = {
        (r.game, r.team): {a["name"]: a["displayValue"] for a in r.stats}
        for r in c.execute(
            select(boxes).where(boxes.c.game.in_([g["id"] for g in sample]))
        )
    }
    games = []
    for g, log in logs(s, sample):
        key = g["id"], g["team"]
        line = lookup[key]
        stats = line.stats or {}
        shots = attempts(stats)
        team = team_counts(team_boxes.get(key, {}))
        mins = number(stats.get("minutes"))
        to = number(stats.get("turnovers"))
        usage = (
            ratio((shots[1] + 0.44 * shots[5] + to) * g["duration"], team[-1] * mins)
            if shots and team and mins and to is not None
            else None
        )
        unit = log and log["lineup"]
        on_off = None
        if unit:
            splits = []
            for on in (True, False):
                stints = [v for v in unit["stints"] if (pid in v["players"]) == on]
                splits.append(
                    ratio(
                        48 * 60 * sum(v["scored"] - v["allowed"] for v in stints),
                        sum(v["to"] - v["from"] for v in stints),
                    )
                )
            if None not in splits:
                on_off = splits[0] - splits[1]
        games.append(
            {
                "id": g["id"],
                "date": g["date"],
                "source": line.source,
                "team": g["team"],
                "venue": g["venue"],
                "opponent": g["opponent"],
                "team_rest": g["rest"],
                "appearance_rest": rest_days[g["id"]],
                "starter": line.starter,
                "stats": stats,
                "quarter_points": log and log["player_quarters"].get(pid),
                "estimated_usage": usage,
                "on_off_per_48": on_off,
            }
        )

    def aggregate(rows):
        result = {
            "n": len(rows),
            "starts": sum(r["starter"] is True for r in rows),
            "shooting": shooting(
                [(r["stats"], number(r["stats"].get("points"))) for r in rows]
            ),
        }
        for k in (
            "minutes",
            "points",
            "rebounds",
            "assists",
            "blocks",
            "steals",
            "turnovers",
            "fouls",
            "plusMinus",
            "estimated_usage",
            "on_off_per_48",
        ):
            values = [r[k] if k in r else number(r["stats"].get(k)) for r in rows]
            result[k] = avg(values)
            result[k + "_n"] = sum(v is not None for v in values)
        qs = [r["quarter_points"] for r in rows if r["quarter_points"]]
        result["quarter_n"] = len(qs)
        result["quarter_points"] = [avg(q[i] for q in qs) for i in range(4)]
        return result

    info, data = injury_report(c)
    return {
        "player": pid,
        "name": name,
        "season": s.season,
        "stage": s.stage,
        "team_games": len(s.sample(tid, window, venue, start=start, end=end))
        if team_window and tid is not None
        else None,
        "overall": aggregate(games),
        "trends": player_trends(trend_rows(s, lookup, tid, venue, start, end)),
        "splits": {
            v: aggregate([r for r in games if r["venue"] == v])
            for v in ("home", "away")
        },
        "current_report": info,
        "injury": next(
            (i for group in data.values() for i in group if i["player"] == pid), None
        ),
        "games": games,
    }
