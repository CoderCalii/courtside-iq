"""Descriptive comparisons for the interactive matchup report only."""

from collections import defaultdict
from datetime import timedelta
from math import sqrt
from statistics import mean

from sqlalchemy import select

from .db import boxes, games, lines, players
from .metrics import avg, number, record, shooting
from .scouting import day


def player_splits(c, team, sample):
    return personnel(c, team, sample)["players"]


def personnel(c, team, sample):
    """Separate explicit DNPs, appearances and reconciled five-starter games."""
    games_by_id = {g["id"]: g for g in sample}
    by_game = defaultdict(list)
    appearances = defaultdict(list)
    dnps = defaultdict(list)
    names = {}
    query = (
        select(lines, players.c.name)
        .join(players)
        .where(lines.c.team == team, lines.c.game.in_(games_by_id))
        .order_by(lines.c.game, lines.c.player)
    )
    for r in c.execute(query):
        names[r.player] = r.name
        if r.dnp is True:
            dnps[r.player].append(r.game)
        elif r.dnp is False:
            appearances[r.player].append(r)
            by_game[r.game].append(r)

    def results(ids):
        return record(
            [(games_by_id[i]["score"], games_by_id[i]["against"]) for i in ids]
        )

    splits = []
    scorers = []
    for pid, rows in appearances.items():
        on = [row.game for row in rows]
        off = dnps[pid]
        known = len(on) >= 3 and len(off) >= 3
        points = [number((row.stats or {}).get("points")) for row in rows]
        total = sum(points) if None not in points else None
        player = {"id": pid, "name": names[pid], "played": len(on), "missed": len(off)}
        scorers.append(
            {
                **player,
                "points": total,
                "ppg": total / len(on) if total is not None else None,
                "on": on,
                "off": off,
                "starts": sum(row.starter is True for row in rows),
            }
        )
        if known:
            a, b = results(on), results(off)
            splits.append(
                {
                    **player,
                    "with_margin": a["margin"],
                    "without_margin": b["margin"],
                    "with_record": a,
                    "without_record": b,
                }
            )

    units = defaultdict(list)
    reserves = defaultdict(list)
    bench = []
    for g in sample:
        rows = by_game[g["id"]]
        starters = tuple(r.player for r in rows if r.starter is True)
        if len(starters) != 5 or any(r.starter is None for r in rows):
            continue
        scores = [number((r.stats or {}).get("points")) for r in rows]
        if any(n is None or n < 0 for n in scores) or sum(scores) != g["score"]:
            continue
        units[starters].append(g["id"])
        bench_total = 0
        for row, points in zip(rows, scores, strict=True):
            if not row.starter:
                reserves[row.player].append(points)
                bench_total += points
        bench.append({"id": g["id"], "points": bench_total, "total": g["score"]})

    fives = [
        {
            "ids": unit,
            "names": [names[k] for k in unit],
            "games": ids,
            "n": len(ids),
            "record": results(ids) if len(ids) >= 3 else None,
        }
        for unit, ids in sorted(units.items(), key=lambda item: -len(item[1]))
    ]
    contributors = [
        {
            "id": pid,
            "name": names[pid],
            "games": len(pts),
            "points": sum(pts),
            "ppg": mean(pts),
        }
        for pid, pts in reserves.items()
    ]
    points = sum(g["points"] for g in bench)
    total = sum(g["total"] for g in bench)
    return {
        "players": sorted(
            splits, key=lambda x: (-min(x["played"], x["missed"]), x["name"])
        ),
        "scorers": sorted(
            scorers, key=lambda x: (x["points"] is None, -(x["points"] or 0), x["name"])
        ),
        "units": fives,
        "bench": {
            "n": len(bench),
            "games": bench,
            "share": points / total if total else None,
            "ppg": points / len(bench) if bench else None,
            "starters": (total - points) / len(bench) if bench else None,
            "contributors": sorted(
                contributors, key=lambda x: (-x["points"], x["name"])
            ),
        },
    }


def profile(sample):
    if len(sample) < 5:
        return None
    return (
        mean(g["score"] for g in sample[:5]),
        mean(g["against"] for g in sample[:5]),
    )


def similar(log, home, away):
    target = [profile(list(reversed(log[t]))) for t in (home, away)]
    if None in target:
        return {"eligible": 0, "examples": [], "available": False}
    prior = {}
    rest = {}
    for tid, history in log.items():
        if tid in (home, away):
            continue
        for i, g in enumerate(history):
            if i < 5 or g["opponent"] in (home, away):
                continue
            previous = history[i - 5 : i]
            if previous[-1]["date"] >= g["date"]:
                continue
            prior.setdefault(g["id"], {})[g["venue"]] = profile(previous)
            rest.setdefault(g["id"], {})[g["venue"]] = g.get("rest")
    matches = []
    eligible = 0
    for history in log.values():
        for g in history:
            pair = prior.get(g["id"], {})
            if g["venue"] != "home" or len(pair) != 2:
                continue
            eligible += 1
            differences = [
                x - y
                for role, base in zip(("home", "away"), target, strict=True)
                for x, y in zip(pair[role], base, strict=True)
            ]
            distance = sqrt(mean(v * v for v in differences))
            if distance <= 5:
                matches.append(
                    {
                        "id": g["id"],
                        "home": g["team"],
                        "away": g["opponent"],
                        "date": g["date"].isoformat(),
                        "hp": g["score"],
                        "ap": g["against"],
                        "distance": distance,
                        "profiles": pair,
                        "rest": rest[g["id"]],
                        "quarter_margins": [
                            g["quarters"][q][0] - g["quarters"][q][1]
                            for q in range(1, 5)
                        ]
                        if all(q in g.get("quarters", {}) for q in range(1, 5))
                        else None,
                    }
                )
    matches.sort(key=lambda m: (m["distance"], m["id"]))
    return {
        "eligible": eligible,
        "examples": matches,
        "count": len(matches),
        "available": True,
        "target": target,
    }


def workload(c, season, stage, home, away, now):
    calendar = c.execute(
        select(
            games.c.id,
            games.c.home,
            games.c.away,
            games.c.day,
            games.c.stage,
            games.c.tip,
            games.c.status,
            games.c.hp,
        )
        .where(
            games.c.season == season,
            (games.c.home.in_([home, away]) | games.c.away.in_([home, away])),
        )
        .order_by(games.c.tip)
    ).all()
    target = next(
        (
            g
            for g in calendar
            if g.home == home
            and g.away == away
            and g.stage == stage
            and g.tip > now.isoformat()
            and g.status == "STATUS_SCHEDULED"
        ),
        None,
    )
    if not target:
        return None
    when = day(target.day)
    result = {"id": target.id, "tip": target.tip}
    for role, tid in (("home", home), ("away", away)):
        prior = [
            day(g.day)
            for g in calendar
            if tid in (g.home, g.away)
            and g.tip < target.tip
            and (
                g.hp is not None
                or g.status
                in {
                    "STATUS_SCHEDULED",
                    "STATUS_IN_PROGRESS",
                    "STATUS_HALFTIME",
                    "STATUS_END_PERIOD",
                }
            )
        ]
        result[role] = {
            "rest": max(0, (when - max(prior)).days - 1) if prior else None,
            "four": 1 + sum(d >= when - timedelta(days=3) for d in prior),
            "seven": 1 + sum(d >= when - timedelta(days=6) for d in prior),
        }
    return result


def form(sample):
    halves = []
    for g in sample:
        if all(q in g["quarters"] for q in range(1, 5)):
            margins = [a - b for a, b in (g["quarters"][q] for q in range(1, 5))]
            halves.append((sum(margins[:2]), sum(margins[2:])))

    def margin(group):
        return (
            avg(g["score"] - g["against"] for g in group) if len(group) == 5 else None
        )

    return {
        "last": margin(sample[:5]),
        "previous": margin(sample[5:10]),
        "first": avg(a for a, b in halves),
        "second": avg(b for a, b in halves),
        "complete": len(halves),
    }


def factors(s, home, away, window, now):
    query = (
        select(boxes.c.stats)
        .join(games)
        .where(
            games.c.season == s.season,
            games.c.stage == s.stage,
            games.c.hp.is_not(None),
        )
    )
    # The stage benchmark pools shots, so use actual points for true shooting too.
    query = query.add_columns(boxes.c.team, games.c.home, games.c.hp, games.c.ap)
    league = shooting(
        [
            (
                {v["name"]: v["displayValue"] for v in r.stats},
                r.hp if r.team == r.home else r.ap,
            )
            for r in s.c.execute(query)
        ]
    )
    result = {
        "league": league,
        "workload": workload(s.c, s.season, s.stage, home, away, now),
        "similar": similar(s.log, home, away),
    }
    for role, tid in (("home", home), ("away", away)):
        sample = s.sample(tid, window)
        result[role] = {
            "form": form(sample),
            **personnel(s.c, tid, sample),
        }
    return result
