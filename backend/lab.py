"""Read-only access to archived replays. Never generate live probabilities."""

from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse
from sqlalchemy import and_, select

from .db import evaluations, features, forecasts, models, runs
from .reports import database

router = APIRouter(prefix="/api/v1", tags=["Retrospective evaluation"])
Market = Literal["game", "q1", "q2", "q3", "q4"]


def current(c, run):
    if run:
        if not c.scalar(select(runs.c.id).where(runs.c.id == run)):
            raise HTTPException(404, "Unknown replay")
        return run
    return c.scalar(select(runs.c.id).order_by(runs.c.created.desc()).limit(1))


@router.get("/models")
def catalog(run: str | None = None):
    with database() as c:
        key = current(c, run)
        history = [
            dict(r)
            for r in c.execute(select(runs).order_by(runs.c.created.desc())).mappings()
        ]
        markets = {}
        for row in c.execute(
            select(evaluations).where(
                evaluations.c.run == key, evaluations.c.split == "holdout"
            )
        ):
            calibrated = row.metrics["scores"]["calibrated"]
            markets[row.market] = {
                **row.metrics["gate"],
                **{
                    k: calibrated[k]
                    for k in ("n", "accuracy", "log_loss", "brier", "max_ece")
                },
            }
        return {"runs": history, "selected": key, "markets": markets, "live": False}


@router.get("/models/{market}/performance")
def performance(market: Market, run: str | None = None):
    with database() as c:
        key = current(c, run)
        versions = {
            r.fold: {"version": r.id, **r.artifact}
            for r in c.execute(
                select(models)
                .where(models.c.run == key, models.c.market == market)
                .order_by(models.c.fold)
            )
        }
        if not versions:
            raise HTTPException(404, "No backtest for this market")
        splits = {
            r.split: r.metrics
            for r in c.execute(
                select(evaluations)
                .where(evaluations.c.run == key, evaluations.c.market == market)
                .order_by(evaluations.c.split)
            )
        }
        return {
            "run": key,
            "market": market,
            "versions": versions,
            "splits": splits,
            "live": False,
        }


@router.get("/models/{market}/replay")
def replay_history(
    market: Market,
    run: str | None = None,
    split: str = "holdout",
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    game: str | None = None,
):
    with database() as c:
        key = current(c, run)
        q = (
            select(forecasts, features.c.provenance, models.c.fold)
            .select_from(
                forecasts.join(models).join(
                    features,
                    and_(
                        features.c.run == models.c.run,
                        features.c.game == forecasts.c.game,
                    ),
                )
            )
            .where(models.c.run == key, models.c.market == market)
        )
        if game:
            q = q.where(forecasts.c.game == game)
        if split == "walk_forward":
            q = q.where(models.c.fold != "holdout")
        else:
            q = q.where(models.c.fold == split)
        items = []
        for r in c.execute(
            q.order_by(forecasts.c.cutoff.desc(), forecasts.c.game)
            .offset(offset)
            .limit(limit)
        ):
            proof = r.provenance
            info = proof["outcome"]
            items.append(
                {
                    "game": r.game,
                    "home": info["home"],
                    "away": info["away"],
                    "date": info["day"],
                    "cutoff": r.cutoff,
                    "latest_input": proof["latest"],
                    "version": r.version,
                    "actual": r.actual,
                    "probabilities": r.distribution,
                    "fold": r.fold,
                }
            )
        return {"mode": "retrospective", "items": items}


SCORE_ARCHIVE = Path(__file__).parent / "research" / "score-acfcf22b4a1afe37.json"


@router.get("/research/score-replay")
def score_replay():
    """Serve the reviewed, historical development run only."""
    if not SCORE_ARCHIVE.is_file():
        raise HTTPException(404, "Score replay archive unavailable")
    return FileResponse(SCORE_ARCHIVE, media_type="application/json")
