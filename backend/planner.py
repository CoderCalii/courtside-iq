"""Durable update queue. All instants are UTC except calendar boundaries."""

import os
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select

from .db import batches, boxes, checkpoints, games, put, sources, tasks, teams
from .provider import dates

MANILA = ZoneInfo("Asia/Manila")
EAST = ZoneInfo("America/New_York")


def mark(c, key, value, now):
    put(c, checkpoints, id=key, value=value, updated=now.isoformat())


def read(c, key):
    return c.scalar(select(checkpoints.c.value).where(checkpoints.c.id == key))


def enqueue(c, key, target, due):
    if not c.scalar(select(tasks.c.id).where(tasks.c.id == key)):
        put(
            c,
            tasks,
            id=key,
            target=target,
            due=due.isoformat(),
            state="pending",
            attempts=0,
            updated=due.isoformat(),
            error=None,
        )


def postgame(c, gid, at):
    enqueue(c, "final:" + gid, "g" + gid, at)
    enqueue(c, "recheck:" + gid, "g" + gid, at + timedelta(hours=1))


def plan(c, now):
    day = now.astimezone(MANILA).date()
    today = now.astimezone(EAST).date()
    last = read(c, "daily")
    if last != str(day):
        start = today - timedelta(days=2)
        if last:
            start = min(start, datetime.fromisoformat(last).date() - timedelta(days=1))
        for key in dates(start, today + timedelta(days=7)):
            enqueue(c, f"daily:{day}:{key}", key, now)
        for key in [
            "injuries",
            *["roster-" + str(i) for i in c.scalars(select(teams.c.espn))],
        ]:
            enqueue(c, f"context:{day}:{key}", key, now)
        for gid in c.scalars(
            select(games.c.id).where(
                games.c.hp.is_not(None), ~games.c.id.in_(select(boxes.c.game))
            )
        ):
            enqueue(c, f"repair:{day}:{gid}", "g" + gid, now)
        mark(c, "daily", str(day), now)
    hour = now.astimezone(MANILA).hour
    if hour >= 4:
        previous = c.scalar(
            select(tasks.c.updated)
            .where(tasks.c.target == "injuries")
            .order_by(tasks.c.updated.desc())
            .limit(1)
        )
        if not previous or now - datetime.fromisoformat(previous) >= timedelta(hours=4):
            enqueue(c, f"context:{day}:{hour // 4}:injuries", "injuries", now)
    interval = max(1, min(5, int(os.getenv("NBA_POLL_MINUTES", "3"))))
    slot = int(now.timestamp()) // (60 * interval)
    for g in c.execute(
        select(games).where(
            games.c.hp.is_(None),
            games.c.status.not_in(["STATUS_POSTPONED", "STATUS_CANCELED"]),
        )
    ):
        tip = datetime.fromisoformat(g.tip)
        minutes = (tip - now).total_seconds() / 60
        if 0 < minutes <= 60:
            phase = 15 if minutes <= 15 else 60
            for target in (g.day, "preview-" + g.id, "injuries"):
                enqueue(c, f"pre:{g.id}:{g.tip}:{phase}:{target}", target, now)
            if (
                45 <= minutes <= 50
                and g.stage == "regular"
                and g.status == "STATUS_SCHEDULED"
            ):
                first = f"pre:{g.id}:{g.tip}:60:{g.day}"
                if (
                    c.scalar(select(tasks.c.state).where(tasks.c.id == first)) == "done"
                    and not c.scalar(
                        select(batches.c.id).where(
                            batches.c.game == g.id, batches.c.tip == g.tip
                        )
                    )
                    and c.scalar(
                        select(sources.c.retrieved).where(sources.c.id == g.source)
                    )
                    < (now - timedelta(minutes=10)).isoformat()
                ):
                    enqueue(c, f"pre:{g.id}:{g.tip}:recovery:{g.day}", g.day, now)
        elif -480 < minutes <= 0 or g.status in (
            "STATUS_IN_PROGRESS",
            "STATUS_HALFTIME",
            "STATUS_END_PERIOD",
        ):
            enqueue(c, f"live:{g.day}:{slot}", g.day, now)
    mark(c, "heartbeat", "active", now)
