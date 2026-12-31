"""Current alerts from local receipts. No polling of providers or outbound messaging."""

import re
from collections import OrderedDict
from datetime import UTC, datetime, timedelta
from threading import Lock

from fastapi import APIRouter
from sqlalchemy import select

from .db import games, lines, observations, players, sources, teams
from .metrics import number
from .profiles import injury_entries
from .reports import database

router = APIRouter(prefix="/api/v1", tags=["Alerts"])


def clutch(p):
    clock = re.fullmatch(
        r"(?:(\d+):)?(\d{1,2}(?:\.\d+)?)", str(p.get("clock", "")).strip()
    )
    period = number(p.get("period"))
    if not clock or not period or period < 4 or float(clock[2]) >= 60:
        return None
    seconds = int(clock[1] or 0) * 60 + float(clock[2])
    a, h = [number((p.get(k) or {}).get("score")) for k in ("away", "home")]
    if (
        a is None
        or h is None
        or min(a, h) < 0
        or not 0 < seconds <= 300
        or abs(a - h) > 5
    ):
        return None
    label = "Q4" if period == 4 else "OT" + str(period - 4)
    return f"{a}–{h} · {label} · {p['clock']}"


def performance(stats):
    stats = stats or {}
    marks = []
    for k, label, limit in [
        ("points", "PTS", 40),
        ("rebounds", "REB", 20),
        ("assists", "AST", 15),
        ("blocks", "BLK", 5),
        ("steals", "STL", 5),
    ]:
        value = number(stats.get(k))
        if value is not None:
            marks.append((value, label, limit))
    triple = sum(v >= 10 for v, _, _ in marks) >= 3
    if not triple and not any(v >= limit for v, _, limit in marks):
        return None
    return ("Triple-double · " if triple else "") + " · ".join(
        f"{v} {k}" for v, k, limit in marks if v >= limit or (triple and v >= 10)
    )


# Source IDs are digests of immutable receipts. Keep only the projected entries,
# never live availability, the clock, or the result of a feed request.
_injuries = OrderedDict()
_injury_lock = Lock()


def projected_injuries(c, history):
    with _injury_lock:
        snapshots = {
            row.id: _injuries[row.id] for row in history if row.id in _injuries
        }
    missing = [row.id for row in history if row.id not in snapshots]
    if missing:
        query = select(observations.c.source, observations.c.payload).where(
            observations.c.kind == "injuries",
            observations.c.item == "league",
            observations.c.source.in_(missing),
        )
        for source, payload in c.execute(query):
            entries = injury_entries(payload)
            snapshots[source] = entries
            if re.fullmatch(r"[a-f0-9]{64}", source):
                with _injury_lock:
                    _injuries[source] = entries
                    if len(_injuries) > 64:
                        _injuries.popitem(last=False)
    return [snapshots[row.id] for row in history]


def changes(c, now, clubs):
    history = c.execute(
        select(sources.c.retrieved, sources.c.id)
        .select_from(observations)
        .join(sources)
        .where(
            observations.c.kind == "injuries",
            observations.c.item == "league",
            sources.c.retrieved <= now.isoformat(),
        )
        .order_by(sources.c.retrieved.desc(), sources.c.id.desc())
        .limit(48)
    ).all()
    if not history or datetime.fromisoformat(history[0].retrieved) < now - timedelta(
        hours=6
    ):
        return "stale" if history else "missing", []
    if len(history) < 2 or datetime.fromisoformat(
        history[1].retrieved
    ) < now - timedelta(hours=24):
        return "baseline", []
    # A change can only be reported within six hours. Keep one older
    # observation as a baseline, even if it falls outside that window.
    for index, row in enumerate(history):
        if datetime.fromisoformat(row.retrieved) < now - timedelta(hours=6):
            history = history[: index + 1]
            break
    current, *older = projected_injuries(c, history)
    statuses = [
        {
            (team, str(item["player"])): item["status"]
            for team, entries in snapshot.items()
            for item in entries
            if item["player"]
        }
        for snapshot in older
    ]
    items = []
    for club in clubs.values():
        key = str(club.espn)
        for x in current.get(key, []):
            pid = str(x["player"])
            if not x["player"] or not x["status"] or not x["name"]:
                continue
            # Keep the same event across repeated unchanged reports.
            change = next(
                (
                    i
                    for i, snapshot in enumerate(statuses)
                    if snapshot.get((key, pid)) != x["status"]
                ),
                None,
            )
            if (
                change is None
                or datetime.fromisoformat(history[change].retrieved)
                < now - timedelta(hours=6)
                or datetime.fromisoformat(history[change + 1].retrieved)
                < now - timedelta(hours=24)
            ):
                continue
            old = statuses[change].get((key, pid))
            if not old and x["status"].lower() not in {
                "out",
                "doubtful",
                "questionable",
                "day-to-day",
            }:
                continue
            before = old or "New listing"
            items.append(
                {
                    "id": f"injury-{club.id}-{pid}-{history[change].id}",
                    "kind": "injury",
                    "at": history[change].retrieved,
                    "teams": [club.id],
                    "player_team": club.id,
                    "player": pid,
                    "title": x["name"] + " · " + club.code,
                    "detail": before + " → " + x["status"],
                    "link": "teams/" + str(club.id),
                }
            )
    return "fresh", items


def feed(c, now):
    clubs = {t.id: t for t in c.execute(select(teams))}
    injuries, items = changes(c, now, clubs)
    stale = 0
    recent = {}
    for g in c.execute(
        select(games).where(
            games.c.tip.between(
                (now - timedelta(hours=24)).isoformat(),
                (now + timedelta(hours=1)).isoformat(),
            )
        )
    ):
        title = clubs[g.away].code + " @ " + clubs[g.home].code
        base = {
            "teams": [g.away, g.home],
            "game": g.id,
            "title": title,
            "link": "matches/" + g.id,
            "at": g.tip,
        }
        if g.status == "STATUS_SCHEDULED" and g.tip > now.isoformat():
            items.append(
                {
                    **base,
                    "kind": "tip",
                    "id": "tip-" + g.id + "-" + g.tip,
                    "detail": "Scheduled tipoff",
                }
            )
        elif g.status == "STATUS_IN_PROGRESS":
            receipt = c.execute(
                select(observations.c.payload, sources.c.retrieved)
                .join(sources)
                .where(observations.c.kind == "live", observations.c.item == g.id)
                .order_by(sources.c.retrieved.desc())
                .limit(1)
            ).first()
            if (
                not receipt
                or not now - timedelta(minutes=6)
                <= datetime.fromisoformat(receipt.retrieved)
                <= now
            ):
                stale += 1
                continue
            detail = clutch(receipt.payload)
            if detail:
                items.append(
                    {
                        **base,
                        "at": receipt.retrieved,
                        "id": f"clutch-{g.id}-{receipt.payload['period']}",
                        "detail": detail,
                        "kind": "clutch",
                    }
                )
        elif g.status == "STATUS_FINAL" and g.hp is not None and g.ap is not None:
            recent[g.id] = base
            items.append(
                {
                    **base,
                    "id": f"final-{g.id}-{g.ap}-{g.hp}",
                    "kind": "final",
                    "detail": f"{g.ap}–{g.hp} · Final",
                }
            )
    if recent:
        for r in c.execute(
            select(lines, players.c.name)
            .join(players)
            .where(lines.c.game.in_(recent), lines.c.dnp.is_(False))
        ):
            detail = performance(r.stats)
            if detail:
                base = recent[r.game]
                items.append(
                    {
                        **base,
                        "id": f"stat-{r.game}-{r.player}-{detail}",
                        "player": r.player,
                        "player_team": r.team,
                        "kind": "stat",
                        "title": r.name + " · " + base["title"],
                        "detail": detail,
                    }
                )
    return {
        "as_of": now.isoformat(),
        "injuries": injuries,
        "stale": stale,
        "items": items,
    }


@router.get("/alerts")
def alerts():
    with database() as c:
        return feed(c, datetime.now(UTC))
