"""Read-only UTC wake schedule for Windows Task Scheduler."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from .db import batches, engine, games, runs


def wake_times(c, now):
    run = c.execute(
        select(runs)
        .where(runs.c.created < now.isoformat())
        .order_by(runs.c.created.desc())
        .limit(1)
    ).first()
    if not run or run.config.get("protocol") != "ada-v1":
        return []
    query = (
        select(games.c.tip)
        .distinct()
        .where(
            games.c.stage == "regular",
            games.c.status == "STATUS_SCHEDULED",
            games.c.hp.is_(None),
            games.c.day > run.config["end"],
            games.c.tip > now.isoformat(),
            ~select(batches.c.id)
            .where(batches.c.game == games.c.id, batches.c.tip == games.c.tip)
            .exists(),
        )
        .order_by(games.c.tip)
    )
    times = []
    for tip in c.scalars(query):
        start = datetime.fromisoformat(tip) - timedelta(hours=1)
        if now < start <= now + timedelta(days=3):
            times.append(start)
    return times[:48]


if __name__ == "__main__":
    with engine.connect() as conn:
        for instant in wake_times(conn, datetime.now(UTC)):
            print(instant.isoformat())
