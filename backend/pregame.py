"""Current availability and player form for scheduled fixtures only."""

import json
from collections import defaultdict
from datetime import UTC, datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from sqlalchemy import select

from .db import games, lines, observations, players, sources
from .metrics import avg, number, record
from .profiles import team_injuries
from .scouting import Season


def latest(c, kind, item, now):
    return c.execute(
        select(observations, sources.c.retrieved)
        .join(sources)
        .where(
            observations.c.kind == kind,
            observations.c.item == str(item),
            sources.c.retrieved <= now.isoformat(),
        )
        .order_by(sources.c.retrieved.desc())
        .limit(1)
    ).first()


def form(rows, n):
    sample = [v for v in rows if not v.dnp][:n]
    result = {"n": len(sample), "games": [v.game for v in sample]}
    for key in ("minutes", "points", "rebounds", "assists"):
        values = [number(v.stats.get(key)) for v in sample]
        result[key] = avg(values)
        result[key + "_n"] = sum(x is not None for x in values)
    return result


def side(s, tid, preview, now):
    team = s.teams[tid]
    roster = latest(s.c, "roster", team["espn"], now)
    injury = team_injuries(s.c, team)
    entries = injury["entries"] or []
    listed = {str(e["player"]): e["status"] for e in entries if e["player"]}
    schedule = s.sample(tid, 1000)
    margins = {g["id"]: g["score"] - g["against"] for g in schedule}
    recent = list(margins)[:5]
    grouped = defaultdict(list)
    names = {}
    for row in s.c.execute(
        select(lines, players.c.name)
        .join(players)
        .join(games, lines.c.game == games.c.id)
        .where(lines.c.team == tid, lines.c.game.in_(margins.keys()))
        .order_by(games.c.tip.desc())
    ):
        grouped[row.player].append(row)
        names[row.player] = row.name
    squad = {str(p["id"]): p for p in roster.payload} if roster else {}
    starters = (
        next(
            (
                [str(i) for i in v["players"]]
                for v in (preview.payload.get("starters") or [])
                if str(v["team"]) == str(team["espn"])
            ),
            [],
        )
        if preview
        else []
    )
    ids = (
        set(squad)
        if roster
        else {
            pid for pid, rows in grouped.items() if any(r.game in recent for r in rows)
        }
    )
    ids.update(starters)
    result = []
    for pid in sorted(ids):
        info = squad.get(pid, {})
        rows = grouped[pid]
        result.append(
            {
                "id": pid,
                "name": info.get("displayName") or names.get(pid) or f"Player {pid}",
                "position": (info.get("position") or {}).get("abbreviation"),
                "status": listed.get(pid),
                "starts": sum(
                    bool(r.starter and not r.dnp) for r in rows if r.game in recent
                ),
                "last5": form(rows, 5),
                "last10": form(rows, 10),
            }
        )
    result.sort(key=lambda p: (-p["starts"], -(p["last10"]["minutes"] or 0), p["name"]))
    impacts = []
    for entry in entries:
        rows = grouped.get(str(entry["player"]), [])
        item = dict(entry, last10=form(rows, 10))
        for key, dnp in (("played", False), ("dnp", True)):
            sample = [margins[r.game] for r in rows if r.dnp == dnp]
            item[key] = {"n": len(sample), "margin": avg(sample)}
        impacts.append(item)
    return {
        "team": team,
        "players": result,
        "reported": starters,
        "injuries": impacts,
        "injury_report": injury["report"],
        "roster_at": roster.retrieved if roster else None,
        "roster_source": roster.source if roster else None,
        "recent": len(recent),
        "games": recent,
    }


def pregame(c, g, now):
    s = Season(c, g.season, g.stage, now.isoformat())
    preview = latest(c, "preview", g.id, now)
    return {
        "game": g.id,
        "at": now.isoformat(),
        "preview_at": preview.retrieved if preview else None,
        "away": side(s, g.away, preview, now),
        "home": side(s, g.home, preview, now),
    }


EAST = ZoneInfo("America/New_York")


def save_daily(c, now, folder=Path("data/reports")):
    day = now.astimezone(EAST).date()
    path = folder / f"{day}.json"
    if path.exists() and now.timestamp() - path.stat().st_mtime < 1800:
        return
    report = daily(c, day)
    folder.mkdir(exist_ok=True, parents=True)
    pending = path.with_suffix(".tmp")
    pending.write_text(json.dumps(report, allow_nan=False), encoding="utf8")
    pending.replace(path)


def daily(c, day):
    midnight = datetime.combine(day, time.min, EAST)
    start, end = (
        midnight.astimezone(UTC),
        (midnight + timedelta(days=1)).astimezone(UTC),
    )
    rows = list(
        c.execute(
            select(games)
            .where(games.c.tip >= start.isoformat(), games.c.tip < end.isoformat())
            .order_by(games.c.tip)
        )
    )
    items = []
    scopes = {}
    for g in rows:
        key = (g.season, g.stage)
        if key not in scopes:
            scopes[key] = Season(c, g.season, g.stage, end.isoformat())
        s = scopes[key]
        item = {
            "game": g.id,
            "tip": g.tip,
            "status": g.status,
            "stage": g.stage,
            "hp": g.hp,
            "ap": g.ap,
        }
        for k in ("home", "away"):
            tid = getattr(g, k)
            sample = s.sample(tid, 10, before_tip=g.tip)
            item[k] = {
                "team": s.teams[tid],
                "form": record([(v["score"], v["against"]) for v in sample]),
                "quarters": [
                    avg(
                        game["quarters"][q][0] - game["quarters"][q][1]
                        for game in sample
                        if q in game["quarters"]
                    )
                    for q in range(1, 5)
                ],
            }
        meetings = s.sample(g.home, 10, opponent=g.away, before_tip=g.tip)
        item["meetings"] = record([(v["score"], v["against"]) for v in meetings])
        items.append(item)
    return {
        "day": day.isoformat(),
        "created": datetime.now(UTC).isoformat(),
        "games": items,
    }
