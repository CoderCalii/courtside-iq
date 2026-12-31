"""Dashboard reads and local-only queue submissions."""

import os
import secrets
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
from sqlalchemy import Integer, func, select

from .db import (
    games,
    issues,
    jobs,
    lines,
    observations,
    periods,
    players,
    sources,
    teams,
)
from .locking import Busy, writer
from .planner import enqueue
from .provider import dates
from .reports import Stage, database

router = APIRouter(prefix="/api/v1", tags=["Dashboard"])


@router.get("/season")
def season_games(season: int, stage: Stage = "regular"):
    with database() as c:
        splits = {}
        for row in c.execute(
            select(periods)
            .join(games)
            .where(
                games.c.season == season,
                games.c.stage == stage,
                games.c.hp.is_not(None),
            )
            .order_by(periods.c.game, periods.c.period)
        ):
            splits.setdefault(row.game, []).append((row.period, row.away, row.home))
        return [
            {**r, "splits": splits.get(r["id"])}
            for r in c.execute(
                select(
                    games.c.id,
                    games.c.tip,
                    games.c.day,
                    games.c.home,
                    games.c.away,
                    games.c.hp,
                    games.c.ap,
                    games.c.status,
                )
                .where(games.c.season == season, games.c.stage == stage)
                .order_by(games.c.tip)
            ).mappings()
        ]


@router.get("/directory")
def directory(season: int, stage: Stage = "regular"):
    with database() as c:
        rows = c.execute(
            select(
                players.c.id,
                players.c.name,
                lines.c.team,
                func.count().label("n"),
                func.sum(lines.c.stats["points"].as_string().cast(Integer)).label(
                    "points"
                ),
                func.max(games.c.tip).label("last"),
            )
            .select_from(lines.join(players).join(games))
            .where(
                games.c.season == season, games.c.stage == stage, lines.c.dnp.is_(False)
            )
            .group_by(players.c.id, players.c.name, lines.c.team)
            .order_by(players.c.name)
        ).mappings()
        return [dict(r) for r in rows]


@router.get("/system/quality")
def quality():
    with database() as c:
        failures = c.execute(select(jobs).where(jobs.c.status == "failed")).mappings()
        recent = c.execute(
            select(issues, sources.c.retrieved)
            .join(sources)
            .order_by(sources.c.retrieved.desc())
            .limit(50)
        ).mappings()
        feeds = c.execute(
            select(
                observations.c.kind,
                observations.c.item,
                func.max(sources.c.retrieved).label("retrieved"),
            )
            .join(sources)
            .where(observations.c.kind.in_(["roster", "injuries"]))
            .group_by(observations.c.kind, observations.c.item)
        ).mappings()
        return {
            "failed": [dict(r) for r in failures],
            "history": [dict(r) for r in recent],
            "feeds": [dict(r) for r in feeds],
        }


class Command(BaseModel):
    action: Literal["all", "team", "range", "game", "retry", "reconcile"]
    team: int | None = None
    game: str | None = Field(None, pattern=r"^[0-9]{1,16}$")
    start: date | None = None
    end: date | None = None


def token_path():
    return (
        Path(os.getenv("LOCALAPPDATA", str(Path.home())))
        / "NBAIntelligenceDesk"
        / "admin.token"
    )


bearer = Depends(HTTPBearer(auto_error=False))


def authorize(
    request: Request,
    auth: HTTPAuthorizationCredentials | None = bearer,
):
    if os.getenv("NBA_DEPLOYED") != "1" and (
        not request.client or request.client.host not in ("127.0.0.1", "::1")
    ):
        raise HTTPException(403, "Local access required")
    token = os.getenv("NBA_ADMIN_TOKEN")
    if not token and os.getenv("NBA_DEPLOYED") != "1" and token_path().is_file():
        token = token_path().read_text().strip()
    if (
        not token
        or (os.getenv("NBA_DEPLOYED") == "1" and len(token) < 32)
        or not auth
        or not secrets.compare_digest(auth.credentials.encode(), token.encode())
    ):
        raise HTTPException(403, "Local administrator token required")


def targets(c, cmd, now):
    if cmd.action == "all":
        return [
            "injuries",
            *["roster-" + str(i) for i in c.scalars(select(teams.c.espn))],
        ]
    if cmd.action == "team":
        espn = c.scalar(select(teams.c.espn).where(teams.c.id == cmd.team))
        if not espn:
            raise HTTPException(422, "Unknown team")
        return ["roster-" + str(espn), "injuries"]
    if cmd.action == "range":
        if not cmd.start or not cmd.end or not 0 <= (cmd.end - cmd.start).days <= 30:
            raise HTTPException(422, "Choose 1 to 31 dates")
        return list(dates(cmd.start, cmd.end))
    if cmd.action == "game":
        g = c.execute(select(games).where(games.c.id == cmd.game)).first()
        if not g:
            raise HTTPException(422, "Unknown game ID")
        return [g.day, ("g" if g.hp is not None else "preview-") + g.id]
    if cmd.action == "retry":
        return list(c.scalars(select(jobs.c.key).where(jobs.c.status == "failed")))
    finals = c.execute(
        select(games.c.id, games.c.day).where(
            games.c.hp.is_not(None),
            games.c.tip >= (now - timedelta(days=3)).isoformat(),
        )
    ).all()
    return sorted({g.day for g in finals}) + ["g" + g.id for g in finals]


@router.post("/admin/sync", status_code=202, dependencies=[Depends(authorize)])
def submit(cmd: Command):
    from .api import engine

    now = datetime.now(UTC)
    try:
        with writer(engine), engine.begin() as c:
            prefix = "manual:" + secrets.token_hex(8) + ":"
            keys = targets(c, cmd, now)
            for key in keys:
                enqueue(c, prefix + key, key, now)
            return {"queued": len(keys), "batch": prefix}
    except Busy as exc:
        raise HTTPException(
            409, "Worker busy. Try again after the current update."
        ) from exc


if __name__ == "__main__":
    path = token_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        with path.open("x") as f:
            f.write(secrets.token_urlsafe(32))
    print(path)
