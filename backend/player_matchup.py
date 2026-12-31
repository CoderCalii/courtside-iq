"""Rotation and matchup evidence from the two selected teams only."""

from collections import defaultdict
from statistics import mean

from sqlalchemy import select

from .db import lines
from .metrics import attempts, number
from .performance import performance


def player_line(stats):
    shots = attempts(stats)
    return {
        "shots": shots,
        "minutes": number(stats.get("minutes")),
        "points": number(stats.get("points")),
        "boards": number(stats.get("offensiveRebounds")),
        "field_points": 2 * shots[0] + shots[2] if shots else None,
        "threes": shots[2] if shots else None,
        "tries": shots[3] if shots else None,
    }


def leaders(side, meetings, records):
    games = side["games"]
    minimum = max(3, (len(games) + 1) // 2)
    result = {}
    for player in side["rotation"]["players"]:
        rows = records.get(player["id"], {})

        def collect(sample, data=rows):
            return [
                {"id": g["id"], "date": g["date"], **data[g["id"]]}
                for g in sample
                if g["id"] in data
            ]

        recent = collect(games)
        if len(recent) < minimum:
            continue
        for metric in ("points", "boards", "field_points"):
            if any(g[metric] is None for g in recent):
                continue
            value = mean(g[metric] for g in recent)
            if value <= 0 or (metric in result and result[metric]["average"] >= value):
                continue
            result[metric] = {
                "id": player["id"],
                "name": player["name"],
                "average": value,
                "recent": recent,
                "findings": performance(recent),
                "meetings": collect(meetings),
            }
    for player in result.values():
        for game in player["recent"] + player["meetings"]:
            game.pop("shots", None)
    return result


def attach_players(c, report):
    meetings = report["head_to_head"]
    for key in ("home", "away"):
        side = report[key]
        ids = {g["id"] for g in side["games"] + meetings}
        records = defaultdict(dict)
        query = select(lines).where(
            lines.c.game.in_(ids),
            lines.c.team == side["team"]["id"],
            lines.c.dnp.is_(False),
        )
        for row in c.execute(query):
            records[row.player][row.game] = {
                **player_line(row.stats),
                "starter": row.starter,
            }
        side["player_matchups"] = leaders(side, meetings, records)
