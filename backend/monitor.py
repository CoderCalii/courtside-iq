"""Process-independent worker health for Compose and HTTP monitors."""

import json
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select

from .db import checkpoints, tasks


def status(c, now):
    marks = {r.id: r for r in c.execute(select(checkpoints))}
    heartbeat = marks.get("heartbeat")
    age = (
        int((now - datetime.fromisoformat(heartbeat.updated)).total_seconds())
        if heartbeat
        else None
    )
    paused = "pause_until" in marks and marks["pause_until"].value > now.isoformat()
    overdue = c.scalar(
        select(func.count())
        .select_from(tasks)
        .where(
            tasks.c.state.in_(["pending", "retry"]),
            tasks.c.due < (now - timedelta(minutes=15)).isoformat(),
        )
    )
    failures = c.scalar(
        select(func.count())
        .select_from(tasks)
        .where(
            tasks.c.state == "failed",
            tasks.c.updated > (now - timedelta(days=1)).isoformat(),
        )
    )
    return {
        "healthy": age is not None and 0 <= age < 240 and not paused and not overdue,
        "heartbeat_age_seconds": age,
        "paused": paused,
        "overdue": overdue,
        "failed_24h": failures,
    }


if __name__ == "__main__":
    from .db import engine

    with engine.connect() as c:
        report = status(c, datetime.now(UTC))
    print(json.dumps(report))
    raise SystemExit(int(not report["healthy"]))
