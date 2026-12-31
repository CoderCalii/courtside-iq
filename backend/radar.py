"""Latest stage-wide findings, independent of the selected calendar day."""

from collections import defaultdict
from statistics import mean

from sqlalchemy import func, select

from .db import games, lines, players
from .metrics import attempts, number
from .performance import performance
from .scouting import day


def radar(c, season, stage):
    scope = (
        games.c.season == season,
        games.c.stage == stage,
        games.c.hp.is_not(None),
        games.c.ap.is_not(None),
    )
    order = (games.c.tip.desc(), games.c.id.desc())
    logs = defaultdict(list)
    dates = {}
    for g in c.execute(
        select(
            games.c.id,
            games.c.home,
            games.c.away,
            games.c.hp,
            games.c.ap,
            games.c.day,
            games.c.tip,
        )
        .where(*scope)
        .order_by(*order)
    ):
        dates[g.id] = (day(g.day), g.tip)
        for team, margin in ((g.home, g.hp - g.ap), (g.away, g.ap - g.hp)):
            if len(logs[team]) < 10:
                logs[team].append({"id": g.id, "date": dates[g.id][0], "value": margin})
    findings = []
    for team, rows in logs.items():
        if len(rows) < 10:
            continue
        latest = mean(r["value"] for r in rows[:5])
        prior = mean(r["value"] for r in rows[5:])
        if round(abs(latest - prior), 1) >= 8:
            findings.append(
                {
                    "team": team,
                    "title": "Margin swing",
                    "detail": f"{prior:+.1f} → {latest:+.1f} points",
                    "unit": "Margin",
                    "rule": "Average final margin moved by at least eight points across consecutive five-game windows.",
                    "games": rows,
                }
            )

    ranked = (
        select(
            lines.c.player,
            lines.c.team,
            lines.c.game,
            func.row_number()
            .over(partition_by=(lines.c.team, lines.c.player), order_by=order)
            .label("appearance"),
        )
        .join(games, games.c.id == lines.c.game)
        .where(lines.c.game.in_(dates), lines.c.dnp.is_(False))
        .subquery()
    )
    query = (
        select(ranked, players.c.name, lines.c.stats)
        .join(players, players.c.id == ranked.c.player)
        .join(
            lines,
            (lines.c.game == ranked.c.game)
            & (lines.c.player == ranked.c.player)
            & (lines.c.team == ranked.c.team),
        )
        .where(ranked.c.appearance <= 10)
        .order_by(ranked.c.appearance, ranked.c.player)
    )
    active = {team: {r["id"] for r in rows[:3]} for team, rows in logs.items()}
    history = defaultdict(list)
    for r in c.execute(query):
        key = r.team, r.player, r.name
        if r.game not in active.get(r.team, ()) and key not in history:
            continue
        stats = r.stats or {}
        history[key].append(
            {
                "id": r.game,
                "date": dates[r.game][0],
                "points": number(stats.get("points")),
                "minutes": number(stats.get("minutes")),
                "shots": attempts(stats),
            }
        )
    for (team, pid, name), rows in history.items():
        for item in performance(rows):
            findings.append({"team": team, "player": pid, "name": name, **item})
    findings.sort(key=lambda f: dates[f["games"][0]["id"]][1], reverse=True)
    return {"teams": len(logs), "players": len(history), "findings": findings}
