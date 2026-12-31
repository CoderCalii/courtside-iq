import argparse
import json
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy import select

from .db import boxes, engine, games, jobs, put, seed
from .enzo import now, project
from .provider import ESPN, capture, dates


def run(feed, keys, refresh=False, resolve_game=False):
    failed = 0
    for key in keys:
        try:
            path = capture(feed, key, refresh)
            if resolve_game:
                header = json.loads(path.read_bytes())["payload"]["header"]
                tip = datetime.fromisoformat(header["competitions"][0]["date"])
                if tip.tzinfo is None or header["id"] != key[1:]:
                    raise ValueError("invalid game header")
                day = tip.astimezone(ZoneInfo("America/New_York")).strftime("%Y%m%d")
                failed += run(feed, [day], True)
            with engine.begin() as c:
                project(c, path)
                error = c.scalar(select(jobs.c.error).where(jobs.c.key == key))
                if error:
                    failed += 1
                    print(json.dumps({"key": key, "error": error}), flush=True)
        except Exception as exc:
            failed += 1
            print(json.dumps({"key": key, "error": str(exc)}), flush=True)
            with engine.begin() as c:
                put(c, jobs, key=key, status="failed", updated=now(), error=str(exc))
            if isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code in (
                401,
                403,
                429,
            ):
                raise
    return failed


def missing(start, end, team=None):
    q = (
        select(games.c.id)
        .where(
            games.c.hp.is_not(None),
            games.c.day.between(start, end),
            ~games.c.id.in_(select(boxes.c.game)),
        )
        .order_by(games.c.day.desc())
    )
    if team:
        q = q.where((games.c.home == team) | (games.c.away == team))
    with engine.connect() as c:
        return ["g" + gid for gid in c.scalars(q)]


def recent(feed):
    today = datetime.now(ZoneInfo("America/New_York")).date()
    keys = list(dates(today - timedelta(days=2), today + timedelta(days=1)))
    return run(feed, keys, True) + run(feed, missing(keys[0], keys[-1]), True)


def main():
    p = argparse.ArgumentParser()
    p.add_argument(
        "mode",
        choices=[
            "backfill",
            "local",
            "range",
            "boxes",
            "game",
            "recent",
            "retry",
            "watch",
        ],
    )
    p.add_argument("--start", type=date.fromisoformat, default=date(2023, 10, 20))
    p.add_argument("--end", type=date.fromisoformat, default=date.today())
    p.add_argument("--team", type=int)
    p.add_argument("--game", type=int)
    p.add_argument("--refresh", action="store_true")
    args = p.parse_args()
    if args.end < args.start:
        p.error("end precedes start")
    with engine.begin() as c:
        seed(c)
    feed = ESPN()
    if args.mode == "backfill":
        keys = (
            k
            for year in range(args.start.year - 1, args.end.year + 1)
            for k in dates(
                max(args.start, date(year, 10, 15)),
                min(args.end, date(year + 1, 6, 30)),
            )
        )
    elif args.mode == "local":
        keys = sorted(
            x.name for x in Path("data/raw").glob("*") if list(x.glob("*.json"))
        )
    elif args.mode == "range":
        keys = dates(args.start, args.end)
    elif args.mode == "boxes":
        keys = missing(
            args.start.strftime("%Y%m%d"), args.end.strftime("%Y%m%d"), args.team
        )
    elif args.mode == "game":
        if not args.game:
            p.error("--game required")
        return run(feed, ["g" + str(args.game)], True, resolve_game=True)
    elif args.mode == "retry":
        with engine.connect() as c:
            keys = list(
                c.scalars(
                    select(jobs.c.key)
                    .where(jobs.c.status == "failed")
                    .order_by(jobs.c.key)
                )
            )
    elif args.mode == "recent":
        return recent(feed)
    else:
        from .worker import watch

        return watch()
    return run(feed, keys, args.refresh or args.mode in ("retry", "boxes"))


if __name__ == "__main__":
    import sys

    from .locking import writer

    if sys.argv[1:2] == ["watch"]:
        from .worker import watch

        watch()
    else:
        with writer(engine):
            raise SystemExit(bool(main()))
