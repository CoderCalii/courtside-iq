import json
import os
import sys
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
from sqlalchemy import case, select

from .db import boxes, engine, games, issues, jobs, seed, tasks
from .locking import Busy, writer
from .planner import enqueue, mark, plan, read
from .pregame import save_daily
from .prospective import capture_due
from .provider import ESPN
from .rita import settle
from .sync import run


def utc():
    return datetime.now(UTC)


def log(**fields):
    Path("data").mkdir(exist_ok=True)
    with Path("data/updates.log").open("a", encoding="utf8") as f:
        print(json.dumps({"time": utc().isoformat(), **fields}), file=f)


def next_task(c, now):
    priority = case(
        (
            tasks.c.id.like("pre:%")
            & tasks.c.target.between("00000000", "99999999")
            & (
                tasks.c.id.like("%:60:________")
                | tasks.c.id.like("%:recovery:________")
            ),
            -1,
        ),
        (tasks.c.id.like("final:%"), 0),
        (tasks.c.id.like("live:%"), 1),
        (tasks.c.id.like("pre:%"), 2),
        (tasks.c.id.like("recheck:%"), 3),
        (tasks.c.id.like("daily:%"), 4),
        else_=5,
    )
    return c.execute(
        select(tasks)
        .where(tasks.c.state.in_(["pending", "retry"]), tasks.c.due <= now.isoformat())
        .order_by(priority, tasks.c.due, tasks.c.id)
        .limit(1)
    ).first()


def execute(feed, row, now):
    target = row.target
    if row.id.startswith("pre:"):
        with engine.connect() as c:
            g = c.execute(
                select(games).where(games.c.id == row.id.split(":")[1])
            ).first()
        if (
            not g
            or g.hp is not None
            or g.tip <= now.isoformat()
            or f":{g.tip}:" not in row.id
            or g.status != "STATUS_SCHEDULED"
        ):
            return "obsolete"
        if ":recovery:" in row.id and datetime.fromisoformat(g.tip) - now < timedelta(
            minutes=45
        ):
            return "obsolete"
    if row.id.startswith("recheck:"):
        with engine.connect() as c:
            day = c.scalar(select(games.c.day).where(games.c.id == target[1:]))
        if run(feed, [day], True):
            raise ValueError("Scoreboard reconciliation failed")
    if run(feed, [target], True):
        with engine.connect() as c:
            raise ValueError(c.scalar(select(jobs.c.error).where(jobs.c.key == target)))
    if target.isdigit():
        with engine.begin() as c:
            for gid in c.scalars(
                select(games.c.id).where(
                    games.c.day == target,
                    games.c.hp.is_not(None),
                    ~games.c.id.in_(select(boxes.c.game)),
                )
            ):
                enqueue(c, "final:" + gid, "g" + gid, now)
    if target.startswith("g"):
        with engine.connect() as c:
            warning = c.scalar(
                select(issues.c.error)
                .join(boxes, issues.c.source == boxes.c.source)
                .where(
                    boxes.c.game == target[1:],
                    issues.c.item == target[1:],
                    issues.c.error.like("Play log%"),
                )
            )
            if warning:
                raise ValueError(warning)
    return "done"


def tick(feed, seconds=48):
    now = utc()
    with engine.begin() as c:
        if not read(c, "heartbeat"):
            seed(c)
        plan(c, now)
        pause = read(c, "pause_until")
        if pause and pause > now.isoformat():
            return
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        now = utc()
        with engine.connect() as c:
            row = next_task(c, now)
        if not row:
            break
        error = None
        restricted = False
        attempts = row.attempts + 1
        try:
            state = execute(feed, row, now)
        except (ValueError, TimeoutError, httpx.HTTPError) as exc:
            error = str(exc)[:500]
            restricted = isinstance(
                exc, httpx.HTTPStatusError
            ) and exc.response.status_code in (401, 403, 429)
            state = "retry" if attempts < 5 else "failed"
        end = utc()
        delay = max(1, int(os.getenv("NBA_RETRY_MINUTES", "2"))) * 2 ** (attempts - 1)
        due = (
            (end + timedelta(minutes=delay)).isoformat()
            if state == "retry"
            else row.due
        )
        with engine.begin() as c:
            c.execute(
                tasks.update()
                .where(tasks.c.id == row.id)
                .values(
                    state=state,
                    attempts=attempts,
                    error=error,
                    due=due,
                    updated=end.isoformat(),
                )
            )
            if state == "done":
                mark(c, "last_success", row.target, end)
            if restricted:
                mark(c, "pause_until", (end + timedelta(hours=1)).isoformat(), end)
        log(task=row.id, state=state, error=error, attempt=attempts)
        if state == "done" and row.target.isdigit() and row.id.startswith("pre:"):
            with engine.begin() as c:
                issued = capture_due(c, utc())
            if issued:
                log(captured=len(issued), graded=0)
        if restricted:
            break


def once():
    try:
        with writer(engine):
            feed = ESPN()
            feed.client.timeout = httpx.Timeout(10, connect=6)
            try:
                tick(feed)
            finally:
                feed.client.close()
            with engine.begin() as c:
                captured = capture_due(c, utc())
            with engine.begin() as c:
                graded = settle(c, utc())
            if captured or graded:
                log(captured=len(captured), graded=graded)
            with engine.connect() as c:
                save_daily(c, utc())
    except Busy:
        return
    except Exception as exc:
        log(fatal=str(exc)[:400])
        raise


def watch():
    import signal

    from apscheduler.schedulers.blocking import BlockingScheduler

    scheduler = BlockingScheduler(timezone="UTC")
    scheduler.add_job(
        once, "interval", minutes=1, next_run_time=utc(), coalesce=True, max_instances=1
    )

    def stop(*_):
        if scheduler.running:
            scheduler.shutdown(wait=True)

    signal.signal(signal.SIGTERM, stop)
    try:
        scheduler.start()
    except KeyboardInterrupt:
        scheduler.shutdown()


if __name__ == "__main__":
    if "--watch" in sys.argv:
        watch()
    else:
        once()
