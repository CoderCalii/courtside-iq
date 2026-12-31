"""Additional normalized observations from stored scoreboards and summaries."""

import json
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import select

from .db import (
    boxes,
    context,
    engine,
    games,
    plays,
    providers,
    put,
    seasons,
    sources,
    venues,
)


def location(c, e):
    put(c, providers, id="espn", name="ESPN")
    season = e["season"]["year"]
    put(c, seasons, year=season)
    venue = e["competitions"][0].get("venue") or {}
    vid = None
    if venue.get("id") and venue.get("fullName"):
        vid = venue["id"]
        put(c, venues, id=vid, name=venue["fullName"])
    put(c, context, game=e["id"], provider="espn", season=season, venue=vid)


def play_log(c, gid, d, source):
    rows = []
    for p in d.get("plays") or []:
        wall = p.get("wallclock")
        if wall:
            dt = datetime.fromisoformat(wall)
            if not dt.tzinfo:
                raise ValueError("Missing event timezone")
            wall = dt.astimezone(UTC).isoformat()
        rows.append(
            {
                "game": gid,
                "source": source,
                "event": p["id"],
                "sequence": int(p["sequenceNumber"]),
                "period": p["period"]["number"],
                "clock": p["clock"]["displayValue"],
                "wallclock": wall,
                "description": p.get("text"),
                "home": p.get("homeScore"),
                "away": p.get("awayScore"),
            }
        )
    c.execute(plays.delete().where(plays.c.game == gid))
    if rows:
        c.execute(plays.insert(), rows)


def populate():
    with engine.connect() as c:
        pending = c.execute(
            select(games.c.id, sources.c.path)
            .join(sources)
            .where(~games.c.id.in_(select(context.c.game)))
            .order_by(sources.c.path)
        ).all()
        missing = c.execute(
            select(boxes.c.game, sources.c.path, boxes.c.source)
            .join(sources)
            .where(~boxes.c.game.in_(select(plays.c.game)))
            .distinct()
        ).all()
    previous = None
    for gid, path in pending:
        if path != previous:
            events = {
                e["id"]: e
                for e in json.loads(Path(path).read_bytes())["payload"]["events"]
            }
            previous = path
        with engine.begin() as c:
            location(c, events[gid])
    for gid, path, src in missing:
        with engine.begin() as c:
            play_log(c, gid, json.loads(Path(path).read_bytes())["payload"], src)


if __name__ == "__main__":
    populate()
