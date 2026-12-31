"""Read-only Gino and Rita reports."""

import csv
import io
import json
from datetime import UTC, date, datetime
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import select

from .db import batches, games
from .gino import describe, game_report
from .matchup import factors
from .player_matchup import attach_players
from .pregame import daily, pregame
from .reports import Stage, database
from .rita import coverage, results
from .scouting import Season

router = APIRouter(prefix="/api/v1", tags=["Match intelligence"])
Format = Literal["csv", "json"]


def export(data, format, name):
    if not format:
        return data
    headers = {"Content-Disposition": f'attachment; filename="{name}.{format}"'}
    if format == "json":
        return Response(
            json.dumps(data, allow_nan=False),
            media_type="application/json",
            headers=headers,
        )
    buf = io.StringIO()
    writer = csv.writer(buf)

    def write(row):
        writer.writerow(
            [
                ("'" + v if v.lstrip().startswith(("=", "+", "-", "@")) else v)
                if isinstance(v, str)
                else json.dumps(v)
                for v in row
            ]
        )

    if "history" in data:
        keys = [
            "game",
            "tip",
            "issued",
            "run",
            "market",
            "version",
            "state",
            "classes",
            "actual",
            "distribution",
            "revisions",
        ]
        write(keys)
        for row in data["history"]:
            write([row[k] for k in keys])
    else:
        write(["field", "value"])

        def walk(path, value):
            if isinstance(value, dict) and value:
                for k, v in value.items():
                    walk(f"{path}.{k}" if path else k, v)
            elif isinstance(value, list) and value:
                for i, v in enumerate(value):
                    walk(f"{path}[{i}]", v)
            else:
                write([path, value])

        walk("", data)
    return Response(buf.getvalue(), media_type="text/csv", headers=headers)


def fixture(c, gid):
    g = c.execute(select(games).where(games.c.id == gid)).first()
    if not g:
        raise HTTPException(404, "Unknown game")
    return g


@router.get("/games/{gid}/pregame")
def scouting_card(gid: str, format: Format | None = None):
    with database() as c:
        g = fixture(c, gid)
        now = datetime.now(UTC)
        if g.status != "STATUS_SCHEDULED" or g.tip <= now.isoformat():
            raise HTTPException(409, "Pregame window closed")
        return export(pregame(c, g, now), format, "pregame")


@router.get("/reports/daily")
def daily_report(day: date | None = None, format: Format | None = None):
    zone = ZoneInfo("America/New_York")
    day = day or datetime.now(zone).date()
    if not 1900 <= day.year <= 2100:
        raise HTTPException(422, "Invalid schedule date")
    with database() as c:
        return export(daily(c, day), format, "daily-" + day.isoformat())


@router.get("/games/{gid}/report")
def report(gid: str, format: Format | None = None):
    with database() as c:
        g = fixture(c, gid)
        b = c.execute(
            select(batches).where(
                batches.c.game == gid,
                batches.c.tip == g.tip,
                batches.c.home == g.home,
                batches.c.away == g.away,
            )
        ).first()
        data = b.report if b else game_report(c, g)
        return export(
            dict(data, frozen_at=b.issued if b else None, run=b.run if b else None),
            format,
            "matchup",
        )


@router.get("/reports/matchup")
def compare(
    home: int,
    away: int,
    season: int,
    stage: Stage = "regular",
    window: int = Query(10, ge=1, le=100),
    format: Format | None = None,
):
    with database() as c:
        scope = Season(c, season, stage)
        report = describe(scope, home, away, window)
        attach_players(c, report)
        report["factors"] = factors(scope, home, away, window, datetime.now(UTC))
        return export(report, format, "comparison")


@router.get("/games/{gid}/predictions")
def ledger(gid: str):
    with database() as c:
        fixture(c, gid)
        return results(c, gid)


@router.get("/results")
def evaluation(format: Format | None = None):
    with database() as c:
        return export(results(c), format, "prospective")


@router.get("/capture-status")
def capture_status():
    with database() as c:
        data = coverage(c, datetime.now(UTC))
        if data is None:
            return {"available": False}
        return {
            "available": True,
            "captured": data["captured"],
            "missing": len(data["missing"]),
            "opens": data["next"]["opens"] if data["next"] else None,
            "since": data["since"],
            "open": data["open"],
        }
