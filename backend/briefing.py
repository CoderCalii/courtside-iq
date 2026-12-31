"""Descriptive highlights for teams playing on one local calendar day."""

from collections import defaultdict
from datetime import datetime
from functools import lru_cache
from math import comb
from statistics import mean

from sqlalchemy import select

from .db import games, lines, players
from .metrics import number


def daily_brief(c, season, stage, day, zone):
    history = defaultdict(list)
    slate = set()
    matchups = []
    query = select(games).where(games.c.season == season, games.c.stage == stage)
    for g in c.execute(query.order_by(games.c.tip.desc(), games.c.id.desc())):
        local = datetime.fromisoformat(g.tip).astimezone(zone).date()
        if local > day:
            continue
        if local == day:
            matchups.append({"id": g.id, "home": g.home, "away": g.away})
            slate.update((g.home, g.away))
        if g.hp is None or g.ap is None:
            continue
        for team, opp, margin in (
            (g.home, g.away, g.hp - g.ap),
            (g.away, g.home, g.ap - g.hp),
        ):
            if len(history[team]) < 20:
                history[team].append(
                    {
                        "id": g.id,
                        "date": local,
                        "opponent": opp,
                        "value": margin,
                        "scored": g.hp if team == g.home else g.ap,
                        "allowed": g.ap if team == g.home else g.hp,
                    }
                )
    samples = {t: history[t] for t in sorted(slate) if len(history[t]) >= 5}
    wanted = {(t, r["id"]): r for t, rows in samples.items() for r in rows}
    scoring = defaultdict(list)
    if wanted:
        query = (
            select(lines, players.c.name)
            .join(players)
            .where(lines.c.dnp.is_(False), lines.c.game.in_({gid for _, gid in wanted}))
        )
        for p in c.execute(query):
            game = wanted.get((p.team, p.game))
            points = number((p.stats or {}).get("points"))
            if game and points is not None:
                scoring[p.team, p.player, p.name].append({**game, "value": points})
    latest = {(team, g["id"]) for team, rows in samples.items() for g in rows[:5]}
    five = {
        k: [g for g in rows if (k[0], g["id"]) in latest] for k, rows in scoring.items()
    }
    result = summarize({t: rows[:10] for t, rows in samples.items()}, five, len(slate))
    result.update(watchlist(matchups, samples, scoring))
    return result


def summarize(samples, scoring, total):
    def average(rows):
        return mean(r["value"] for r in rows)

    def pick(rows, key, lowest=False):
        if not rows:
            return None
        ranked = sorted(rows, key=lambda r: r[key], reverse=not lowest)
        return {**ranked[0], "tied": sum(r[key] == ranked[0][key] for r in ranked) > 1}

    teams = []
    shifts = []
    for team, rows in samples.items():
        recent = average(rows[:5])
        teams.append(
            {
                "team": team,
                "games": rows[:5],
                "margin": recent,
                "wins": sum(r["value"] > 0 for r in rows[:5]),
            }
        )
        if len(rows) == 10:
            previous = average(rows[5:])
            shifts.append(
                {
                    "team": team,
                    "games": rows,
                    "previous": previous,
                    "margin": recent,
                    "change": abs(round(recent - previous, 1)),
                }
            )
    leaders = [
        {
            "team": t,
            "player": pid,
            "name": name,
            "games": sorted(rows, key=lambda r: r["date"], reverse=True),
            "points": average(rows),
        }
        for (t, pid, name), rows in sorted(scoring.items())
        if len(rows) == 5
    ]
    return {
        "total": total,
        "eligible": len(teams),
        "windows": len(shifts),
        "players": len(leaders),
        "positive": pick([t for t in teams if t["margin"] > 0], "margin"),
        "negative": pick([t for t in teams if t["margin"] < 0], "margin", True),
        "shift": pick([t for t in shifts if t["change"] > 0], "change"),
        "scorer": pick(leaders, "points"),
    }


def scoring_test(values):
    return _scoring_test(tuple(values))


@lru_cache(maxsize=2048)
def _scoring_test(values):
    """Exact permutation tails for five of twenty appearances, including ties."""
    total = sum(values)
    gap = abs(4 * sum(values[:5]) - total)
    if not gap:
        return 1.0
    # Count subsets by size and sum. Descending sizes ensure that each
    # appearance is used at most once, including repeated point totals.
    counts = [defaultdict(int) for _ in range(6)]
    counts[0][0] = 1
    for points in values:
        for size in range(5, 0, -1):
            for score, n in counts[size - 1].items():
                counts[size][score + points] += n
    return sum(
        n for score, n in counts[5].items() if abs(4 * score - total) >= gap
    ) / comb(20, 5)


def watchlist(matchups, samples, scoring):
    signals = defaultdict(list)
    candidates = []
    for (team, player, name), rows in sorted(scoring.items()):
        if len(rows) != 20:
            continue
        by_id = {r["id"]: r for r in rows}
        games = [by_id[g["id"]] for g in samples[team]]
        values = [g["value"] for g in games]
        candidates.append(
            {
                "team": team,
                "player": player,
                "name": name,
                "games": games,
                "recent": mean(values[:5]),
                "previous": mean(values[5:]),
                "p": scoring_test(values),
            }
        )
    # Holm correction across all eligible players on this slate.
    adjusted = 0
    for i, row in enumerate(sorted(candidates, key=lambda x: x["p"])):
        adjusted = max(adjusted, min(1, row["p"] * (len(candidates) - i)))
        row["adjusted"] = adjusted
        if adjusted <= 0.05 or abs(row["recent"] - row["previous"]) >= 5:
            signals[row["team"]].append(row)
    for team, rows in samples.items():
        if len(rows) < 10:
            continue
        for stat in ("value", "scored", "allowed"):
            recent = mean(r[stat] for r in rows[:5])
            previous = mean(r[stat] for r in rows[5:10])
            if abs(round(recent - previous, 1)) >= 8:
                signals[team].append(
                    {
                        "team": team,
                        "stat": stat,
                        "games": rows[:10],
                        "recent": recent,
                        "previous": previous,
                    }
                )
    ranked = []
    for game in matchups:
        items = signals[game["away"]] + signals[game["home"]]
        if items:
            items.sort(
                key=lambda x: (
                    x.get("adjusted", 1) <= 0.05,
                    abs(x["recent"] - x["previous"]),
                ),
                reverse=True,
            )
            ranked.append(dict(**game, signals=items))
    ranked.sort(
        key=lambda g: (
            any(s.get("adjusted", 1) <= 0.05 for s in g["signals"]),
            len(g["signals"]),
        ),
        reverse=True,
    )
    return {"watch": ranked, "tested": len(candidates)}
