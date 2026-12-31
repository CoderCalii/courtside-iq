"""One pregame experiment per scheduled tip, with sealed model outputs."""

from datetime import UTC, datetime, timedelta
from math import isclose, isfinite
from uuid import uuid4

from sqlalchemy import select

from .audit_models import probabilities
from .db import batches, games, models, periods, plays, predictions, runs, sources
from .gino import game_report
from .modeling.history import HOUR, MARKETS, build, labels, vector


def clock():
    return datetime.now(UTC)


def history(c, target, cutoff):
    # Only finals received by the actual capture time, with the same event
    # embargo as the offline protocol. No retrospective receipts are backdated.
    eligible = (
        select(games.c.id)
        .join(sources)
        .where(
            games.c.stage == "regular",
            games.c.season == target.season,
            games.c.id != target.id,
            games.c.hp.is_not(None),
            games.c.tip < cutoff.isoformat(),
            sources.c.retrieved < cutoff.isoformat(),
            sources.c.inserted < cutoff.isoformat(),
        )
    )
    markers = {
        r.game: r
        for r in c.execute(
            select(plays)
            .join(sources)
            .where(
                plays.c.game.in_(eligible),
                plays.c.description == "End of Game",
                sources.c.retrieved < cutoff.isoformat(),
                sources.c.inserted < cutoff.isoformat(),
            )
            .order_by(plays.c.wallclock)
        )
    }
    quarters = {}
    for r in c.execute(
        select(periods).where(periods.c.game.in_(eligible)).order_by(periods.c.period)
    ):
        quarters.setdefault(r.game, []).append(r)
    prior = []
    receipts = {}
    for g in c.execute(select(games).where(games.c.id.in_(eligible))):
        p = markers.get(g.id)
        q = quarters.get(g.id, [])
        if (
            not p
            or not p.wallclock
            or len(q) < 4
            or g.hp == g.ap
            or any(v.period != i for i, v in enumerate(q, 1))
            or p.period != len(q)
            or (p.home, p.away) != (g.hp, g.ap)
        ):
            continue
        end = datetime.fromisoformat(p.wallclock)
        tip = datetime.fromisoformat(g.tip)
        if not tip < end < tip + timedelta(days=1) or end + HOUR >= cutoff:
            continue
        if sum(v.home for v in q) != g.hp or sum(v.away for v in q) != g.ap:
            continue
        prior.append(
            {
                "id": g.id,
                "home": g.home,
                "away": g.away,
                "season": g.season,
                "tip": tip,
                "cutoff": tip - HOUR,
                "available": end + HOUR,
                "margins": [g.hp - g.ap] + [v.home - v.away for v in q[:4]],
            }
        )
        receipts[g.id] = [g.source, p.source]
    prior.append(
        {
            "id": target.id,
            "home": target.home,
            "away": target.away,
            "season": target.season,
            "tip": datetime.fromisoformat(target.tip),
            "cutoff": cutoff,
            "available": None,
        }
    )
    row = next(r for r in build(prior) if r["id"] == target.id)
    return {
        "inputs": row["inputs"],
        "prior": row["prior"],
        "receipts": receipts,
        "cutoff": cutoff.isoformat(),
        "latest": row["latest"].isoformat() if row["latest"] else None,
    }


def score(artifact, market, inputs):
    if artifact["classes"] != labels(market):
        raise ValueError("Invalid output order")
    values = [vector(inputs, market)[k] for k in artifact["features"]]
    result = {
        "calibrated": probabilities(
            artifact["logistic"], values, artifact["temperature"]
        ),
        "elo": probabilities(artifact["elo"], values[:1], 1),
        "frequency": artifact["frequency"],
    }
    for p in result.values():
        if (
            len(p) != len(labels(market))
            or not all(isfinite(x) and 0 <= x <= 1 for x in p)
            or not isclose(sum(p), 1, abs_tol=1e-9)
        ):
            raise ValueError("Invalid prospective probabilities")
    return result


def issue(c, gid, now):
    g = c.execute(select(games).where(games.c.id == gid)).first()
    if (
        not g
        or g.status != "STATUS_SCHEDULED"
        or g.hp is not None
        or g.stage != "regular"
    ):
        return None
    tip = datetime.fromisoformat(g.tip)
    if not timedelta(minutes=45) <= tip - now <= HOUR:
        return None
    if c.scalar(
        select(batches.c.id).where(batches.c.game == gid, batches.c.tip == g.tip)
    ):
        return None
    receipt = c.execute(select(sources).where(sources.c.id == g.source)).one()
    if (
        not now - timedelta(minutes=10)
        <= datetime.fromisoformat(receipt.retrieved)
        <= now
        or receipt.inserted > now.isoformat()
    ):
        return None
    run = c.execute(
        select(runs)
        .where(runs.c.created < now.isoformat())
        .order_by(runs.c.created.desc())
        .limit(1)
    ).first()
    if not run or run.config.get("protocol") != "ada-v1" or run.config["end"] >= g.day:
        return None
    fitted = {
        r.market: r
        for r in c.execute(
            select(models).where(models.c.run == run.id, models.c.fold == "holdout")
        )
    }
    if set(fitted) != set(MARKETS):
        return None
    evidence = history(c, g, now)
    report = game_report(c, g)
    key = uuid4().hex
    rows = [
        {
            "batch": key,
            "market": m,
            "version": v.id,
            "distribution": score(v.artifact, m, evidence["inputs"]),
        }
        for m, v in fitted.items()
    ]
    issued = clock()
    if issued < now or tip - issued < timedelta(minutes=45):
        return None
    c.execute(
        batches.insert().values(
            id=key,
            game=gid,
            tip=g.tip,
            issued=issued.isoformat(),
            run=run.id,
            home=g.home,
            away=g.away,
            source=g.source,
            evidence=evidence,
            report=report,
        )
    )
    c.execute(predictions.insert(), rows)
    return key


def capture_due(c, now):
    ids = list(
        c.scalars(
            select(games.c.id).where(
                games.c.status == "STATUS_SCHEDULED",
                games.c.stage == "regular",
                games.c.tip.between(
                    (now + timedelta(minutes=45)).isoformat(), (now + HOUR).isoformat()
                ),
            )
        )
    )
    return [key for gid in ids if (key := issue(c, gid, now))]
