import hashlib
import json
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError

from .alerts import router as alerts_router
from .dashboard import router as dashboard_router
from .db import (
    boxes,
    context,
    engine,
    games,
    issues,
    jobs,
    lines,
    observations,
    periods,
    players,
    plays,
    sources,
    teams,
    venues,
)
from .intelligence import router as intelligence_router
from .lab import router as lab_router
from .monitor import status as monitor_status
from .reports import router
from .research_desk import router as research_router

app = FastAPI(title="NBA Intelligence Desk")
app.include_router(router)
app.include_router(alerts_router)
app.include_router(research_router)
app.include_router(intelligence_router)
app.include_router(lab_router)
app.include_router(dashboard_router)
base = "/api/v1"


@lru_cache(maxsize=64)
def archived_roster(path, source):
    receipt = Path(path.replace("\\", "/")).resolve()
    if not receipt.is_relative_to(Path("data/raw").resolve()):
        return []
    try:
        raw = receipt.read_bytes()
        if hashlib.sha256(raw).hexdigest() == source:
            return json.loads(raw)["payload"]["athletes"]
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return []


@app.get(base + "/player-photos")
def player_photos():
    latest = (
        select(
            observations.c.item,
            observations.c.payload,
            observations.c.source,
            sources.c.path,
            func.row_number()
            .over(partition_by=observations.c.item, order_by=sources.c.retrieved.desc())
            .label("rank"),
        )
        .join(sources)
        .where(observations.c.kind == "roster")
        .subquery()
    )
    photos = {}
    with engine.connect() as c:
        for row in c.execute(select(latest).where(latest.c.rank == 1)):
            roster = row.payload
            if roster and "headshot" not in roster[0]:
                roster = archived_roster(row.path, row.source)
            for player in roster:
                pid = str(player.get("id", ""))
                photo = player.get("headshot")
                url = f"https://a.espncdn.com/i/headshots/nba/players/full/{pid}.png"
                if (
                    pid.isdecimal()
                    and isinstance(photo, dict)
                    and photo.get("href") == url
                ):
                    photos[pid] = url
    return photos


@app.get("/livez")
def live():
    return {"alive": True}


@app.get("/readyz")
def ready():
    try:
        with engine.connect() as c:
            revision = c.exec_driver_sql(
                "SELECT version_num FROM alembic_version"
            ).scalar_one()
            if revision == "b46040a23cdd":
                return {"ready": True}
    except SQLAlchemyError:
        pass
    return JSONResponse({"ready": False}, status_code=503)


@app.get("/workerz")
def worker_health():
    try:
        with engine.connect() as c:
            report = monitor_status(c, datetime.now(UTC))
        return JSONResponse(report, status_code=200 if report["healthy"] else 503)
    except SQLAlchemyError:
        return JSONResponse({"healthy": False}, status_code=503)


assets = Path(__file__).with_name("static")
app.mount(
    "/api/v1/team-logos", StaticFiles(directory=assets / "logos"), name="team-logos"
)
dist = Path(__file__).resolve().parents[1] / "frontend" / "dist"
app.mount(
    "/assets", StaticFiles(directory=dist / "assets", check_dir=False), name="assets"
)


@app.get("/", include_in_schema=False)
def home():
    if (dist / "index.html").is_file():
        return FileResponse(dist / "index.html", headers={"Cache-Control": "no-cache"})
    return FileResponse(assets / "index.html")


@app.get("/scouting", include_in_schema=False)
def scouting_page():
    return FileResponse(assets / "scouting.html")


@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    return FileResponse(assets / "ball.svg", media_type="image/svg+xml")


def rows(q):
    with engine.connect() as c:
        return [dict(r) for r in c.execute(q).mappings()]


def one(q):
    data = rows(q)
    if not data:
        raise HTTPException(404, "Record unavailable")
    return data[0]


def count(t):
    return one(select(func.count().label("n")).select_from(t))["n"]


@app.get(base + "/teams")
def league():
    return rows(select(teams).order_by(teams.c.name))


@app.get(base + "/games")
def schedule(
    team: int | None = None,
    season: int | None = None,
    stage: str | None = None,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    q = select(games, sources.c.retrieved).join(sources)
    if team:
        q = q.where((games.c.home == team) | (games.c.away == team))
    if season:
        q = q.where(games.c.season == season)
    if stage:
        q = q.where(games.c.stage == stage)
    return rows(q.order_by(games.c.tip.desc(), games.c.id).limit(limit).offset(offset))


@app.get(base + "/games/{gid}")
def game(gid: str):
    return one(
        select(games, sources.c.retrieved, sources.c.url, venues.c.name.label("venue"))
        .select_from(games.join(sources).outerjoin(context).outerjoin(venues))
        .where(games.c.id == gid)
    )


@app.get(base + "/games/{gid}/quarters")
def quarters(gid: str):
    game(gid)
    return rows(select(periods).where(periods.c.game == gid).order_by(periods.c.period))


@app.get(base + "/games/{gid}/boxscore")
def box(gid: str):
    game(gid)
    b = rows(
        select(boxes, sources.c.retrieved).join(sources).where(boxes.c.game == gid)
    )
    return {
        "teams": b or None,
        "players": rows(
            select(lines, players.c.name).join(players).where(lines.c.game == gid)
        )
        or None,
        "reason": None if b else "No verified summary imported",
    }


@app.get(base + "/players")
def roster(limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)):
    return rows(
        select(players)
        .order_by(players.c.name, players.c.id)
        .limit(limit)
        .offset(offset)
    )


@app.get(base + "/players/{pid}")
def player(pid: str):
    return dict(
        one(select(players).where(players.c.id == pid)),
        appearances=rows(
            select(lines, games.c.tip, sources.c.retrieved)
            .select_from(
                lines.join(games).join(sources, lines.c.source == sources.c.id)
            )
            .where(lines.c.player == pid)
            .order_by(games.c.tip.desc())
            .limit(100)
        ),
    )


def rest_days(new, old):
    return max(
        0,
        (datetime.strptime(new, "%Y%m%d") - datetime.strptime(old, "%Y%m%d")).days - 1,
    )


@app.get(base + "/teams/{tid}")
@app.get(base + "/teams/{tid}/stats")
def profile(
    tid: int,
    season: int,
    stage: Literal["regular", "playoffs", "play-in", "cup-final"] = "regular",
    venue: Literal["home", "away", "all"] = "all",
    window: int = Query(10, ge=1, le=100),
):
    team = one(select(teams).where(teams.c.id == tid))
    q = (
        select(games, sources.c.retrieved)
        .join(sources)
        .where(
            games.c.season == season,
            games.c.stage == stage,
            games.c.hp.is_not(None),
            (games.c.home == tid) | (games.c.away == tid),
        )
    )
    if venue != "all":
        q = q.where(games.c[venue] == tid)
    sample = rows(q.order_by(games.c.tip.desc()).limit(window))
    n = len(sample)
    if not n:
        return {
            "team": team,
            "n": 0,
            "metrics": None,
            "reason": "No imported finals for filters",
        }
    home = {g["id"]: g["home"] == tid for g in sample}
    scores = [
        (g["hp"], g["ap"]) if home[g["id"]] else (g["ap"], g["hp"]) for g in sample
    ]
    qs = rows(
        select(periods).where(periods.c.game.in_(list(home)), periods.c.period <= 4)
    )

    def metrics(pairs):
        return {
            "scored": sum(a for a, b in pairs) / len(pairs),
            "allowed": sum(b for a, b in pairs) / len(pairs),
            "wins": sum(a > b for a, b in pairs),
            "ties": sum(a == b for a, b in pairs),
            "losses": sum(a < b for a, b in pairs),
            "win_rate": sum(a > b for a, b in pairs) / len(pairs),
            "margin": sum(a - b for a, b in pairs) / len(pairs),
        }

    quarter = []
    for i in range(1, 5):
        quarter.append(
            metrics(
                [
                    (p["home"], p["away"])
                    if home[p["game"]]
                    else (p["away"], p["home"])
                    for p in qs
                    if p["period"] == i
                ]
            )
        )
    return {
        "team": team,
        "n": n,
        "metrics": metrics(scores),
        "quarters": quarter,
        "sample": sample,
        "observed_days_off": rest_days(sample[0]["day"], sample[1]["day"])
        if venue == "all" and n > 1
        else None,
    }


@app.get(base + "/system/health")
def health():
    return {
        "teams": count(teams),
        "games": count(games),
        "periods": count(periods),
        "players": count(players),
        "boxed_games": count(boxes) // 2,
        "plays": count(plays),
        "historical_issues": count(issues),
        "predictions": "disabled",
    }


@app.get(base + "/system/coverage")
def coverage():
    complete = (
        select(boxes.c.game).group_by(boxes.c.game).having(func.count() == 2).subquery()
    )
    seasons = rows(
        select(
            games.c.season,
            func.count().label("finals"),
            func.count(complete.c.game).label("boxed"),
        )
        .select_from(games.outerjoin(complete, games.c.id == complete.c.game))
        .where(games.c.hp.is_not(None))
        .group_by(games.c.season)
        .order_by(games.c.season.desc())
    )
    activity = one(
        select(
            func.max(jobs.c.updated).label("last_job"),
            func.count().filter(jobs.c.status == "failed").label("failed"),
        ).where(jobs.c.key.like("g%"))
    )
    return {"seasons": seasons, **activity}


@app.get(base + "/system/sync-status")
def status():
    return {
        "recent": rows(select(jobs).order_by(jobs.c.updated.desc()).limit(20)),
        "pending": rows(select(jobs).where(jobs.c.status == "pending")),
        "failed": rows(select(jobs).where(jobs.c.status == "failed")),
        "coverage": rows(
            select(games.c.season, games.c.stage, func.count().label("finals"))
            .where(games.c.hp.is_not(None))
            .group_by(games.c.season, games.c.stage)
        ),
    }


@app.get(base + "/games/{gid}/plays")
def play_by_play(
    gid: str,
    period: int | None = Query(None, ge=1),
    offset: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
):

    game(gid)
    q = select(plays).where(plays.c.game == gid)
    if period:
        q = q.where(plays.c.period == period)
    return rows(q.order_by(plays.c.sequence, plays.c.event).limit(limit).offset(offset))


@app.get(base + "/system/updates")
def updates():
    from datetime import UTC

    from .db import checkpoints, tasks

    now = datetime.now(UTC)
    marks = {v["id"]: v for v in rows(select(checkpoints))}
    heartbeat = marks.get("heartbeat", {}).get("updated")
    pause = marks.get("pause_until", {}).get("value")
    state = "offline"
    if heartbeat and (now - datetime.fromisoformat(heartbeat)).total_seconds() < 240:
        state = "paused" if pause and pause > now.isoformat() else "active"
    return {
        "worker": state,
        "heartbeat": heartbeat,
        "last_success": marks.get("last_success", {}).get("updated"),
        "paused_until": pause if state == "paused" else None,
        "counts": {
            v["state"]: v["n"]
            for v in rows(
                select(tasks.c.state, func.count().label("n")).group_by(tasks.c.state)
            )
        },
        "queue": rows(
            select(tasks)
            .where(tasks.c.state.in_(["pending", "retry", "failed"]))
            .order_by(tasks.c.due)
            .limit(50)
        ),
    }


def latest(kind, item, hours):
    from datetime import UTC

    from .db import observations

    record = one(
        select(observations, sources.c.retrieved, sources.c.url)
        .join(sources)
        .where(observations.c.kind == kind, observations.c.item == item)
        .order_by(sources.c.retrieved.desc())
        .limit(1)
    )
    record["stale"] = (
        datetime.now(UTC) - datetime.fromisoformat(record["retrieved"])
    ).total_seconds() > hours * 3600
    return record


@app.get(base + "/teams/{tid}/roster")
def team_roster(tid: int):
    team = one(select(teams).where(teams.c.id == tid))
    return latest("roster", str(team["espn"]), 26)


@app.get(base + "/injuries")
def injuries():
    return latest("injuries", "league", 6)


@app.get(base + "/games/{gid}/live")
def live_game(gid: str, history: bool = False):
    game_row = game(gid)
    if game_row["hp"] is not None:
        return {"status": "STATUS_FINAL", "quarters": quarters(gid)}
    record = latest("live", gid, 0.1)
    if record["stale"]:
        return record
    end = datetime.fromisoformat(record["retrieved"])
    with engine.connect() as c:
        if history:
            snapshots = c.execute(
                select(observations.c.payload)
                .join(sources)
                .where(
                    observations.c.kind == "live",
                    observations.c.item == gid,
                    sources.c.retrieved < record["retrieved"],
                )
                .order_by(sources.c.retrieved.desc(), observations.c.source.desc())
                .limit(600)
            ).scalars()
            record["history"] = [
                {
                    "period": p.get("period"),
                    "clock": p.get("clock"),
                    **{
                        side: {
                            k: (p.get(side) or {}).get(k)
                            for k in ("score", "linescores")
                        }
                        for side in ("away", "home")
                    },
                }
                for p in snapshots
            ][::-1]
            return record
        rows = c.execute(
            select(sources.c.retrieved, observations.c.payload)
            .join(sources)
            .where(
                observations.c.kind == "live",
                observations.c.item == gid,
                sources.c.retrieved < record["retrieved"],
                sources.c.retrieved >= (end - timedelta(minutes=5)).isoformat(),
            )
            .order_by(sources.c.retrieved.desc())
            .limit(30)
        )
        record["recent"] = [
            {
                "at": r.retrieved,
                "period": r.payload.get("period"),
                "away": (r.payload.get("away") or {}).get("score"),
                "home": (r.payload.get("home") or {}).get("score"),
            }
            for r in rows
        ]
    return record


@app.get(base + "/games/{gid}/preview")
def preview(gid: str):
    return latest("preview", gid, 1)


@app.get(base + "/standings")
def standings(season: int):
    table = {
        t["id"]: {
            "team": t["code"],
            "wins": 0,
            "losses": 0,
            "conference": t["conference"],
        }
        for t in league()
    }
    for g in rows(
        select(games).where(
            games.c.season == season,
            games.c.stage == "regular",
            games.c.hp.is_not(None),
        )
    ):
        home_won = g["hp"] > g["ap"]
        table[g["home"]]["wins" if home_won else "losses"] += 1
        table[g["away"]]["losses" if home_won else "wins"] += 1
    for t in table.values():
        n = t["wins"] + t["losses"]
        t["win_rate"] = t["wins"] / n if n else None
    return sorted(
        table.values(),
        key=lambda t: t["win_rate"] if t["win_rate"] is not None else -1,
        reverse=True,
    )
