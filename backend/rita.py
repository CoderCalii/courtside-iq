"""Evaluate only prospective experiments against reconciled final scores."""

from collections import defaultdict
from datetime import UTC, datetime, timedelta
from math import log
from statistics import mean

from sqlalchemy import select

from .db import (
    batches,
    evaluations,
    games,
    history,
    models,
    outcomes,
    periods,
    predictions,
    runs,
    sources,
)
from .modeling.history import MARKETS, labels, outcome
from .monitor import status


def eligible(b, g):
    return (
        (b.tip, b.home, b.away) == (g.tip, g.home, g.away)
        and b.issued < g.tip
        and g.stage == "regular"
        and g.status not in {"STATUS_POSTPONED", "STATUS_CANCELED", "STATUS_CANCELLED"}
    )


def settle(c, now):
    count = 0
    for b in c.execute(
        select(batches)
        .join(games, batches.c.game == games.c.id)
        .where(games.c.status == "STATUS_FINAL")
    ):
        g = c.execute(select(games).where(games.c.id == b.game)).one()
        if (
            not eligible(b, g)
            or not b.tip < now.isoformat()
            or None in (g.hp, g.ap)
            or g.hp == g.ap
        ):
            continue
        last = c.execute(
            select(outcomes)
            .where(outcomes.c.batch == b.id)
            .order_by(outcomes.c.revision.desc())
            .limit(1)
        ).first()
        if last and last.source == g.source:
            continue
        receipt = c.execute(select(sources).where(sources.c.id == g.source)).one()
        if (
            not b.tip < receipt.retrieved <= now.isoformat()
            or receipt.inserted > now.isoformat()
        ):
            continue
        q = list(
            c.execute(
                select(periods)
                .where(periods.c.game == b.game)
                .order_by(periods.c.period)
            )
        )
        if len(q) < 4 or any(
            v.period != i or min(v.home, v.away) < 0 for i, v in enumerate(q, 1)
        ):
            continue
        if (sum(v.home for v in q), sum(v.away for v in q)) != (g.hp, g.ap):
            continue
        margins = [v.home - v.away for v in q]
        if any(sum(margins[:i]) != 0 for i in range(4, len(q))):
            continue
        scores = {"final": [g.hp, g.ap], "periods": [[v.home, v.away] for v in q]}
        if last and last.scores == scores:
            continue
        actual = {
            m: labels(m)[outcome(x)]
            for m, x in zip(MARKETS, [g.hp - g.ap, *margins[:4]], strict=True)
        }
        c.execute(
            outcomes.insert().values(
                batch=b.id,
                revision=last.revision + 1 if last else 1,
                source=g.source,
                graded=now.isoformat(),
                scores=scores,
                actual=actual,
            )
        )
        count += 1
    return count


def metrics(sample, market, method):
    names = labels(market)
    losses = []
    hits = []
    brier = []
    bins = {k: defaultdict(list) for k in names}
    for row in sample:
        p = row["distribution"][method]
        y = names.index(row["actual"])
        losses.append(-log(max(p[y], 1e-15)))
        hits.append(p.index(max(p)) == y)
        brier.append(
            sum((x - (i == y)) ** 2 for i, x in enumerate(p))
            / (2 if len(p) == 2 else 1)
        )
        for i, x in enumerate(p):
            bins[names[i]][min(int(x * 10), 9)].append((x, i == y))
    reliability = {}
    for name, groups in bins.items():
        buckets = [
            {
                "bin": i,
                "n": len(v),
                "expected": mean(x for x, _ in v),
                "observed": mean(y for _, y in v),
            }
            for i, v in sorted(groups.items())
        ]
        reliability[name] = {
            "bins": buckets,
            "ece": sum(b["n"] * abs(b["expected"] - b["observed"]) for b in buckets)
            / len(sample),
        }
    delta = mean(losses[-50:]) - mean(losses[-100:-50]) if len(losses) >= 100 else None
    return {
        "n": len(sample),
        "accuracy": mean(hits),
        "log_loss": mean(losses),
        "brier": mean(brier),
        "reliability": reliability,
        "max_ece": max(v["ece"] for v in reliability.values()),
        "loss_change": delta,
        "drift": "insufficient"
        if delta is None
        else "review"
        if delta >= 0.05
        else "no alert",
    }


def benchmarks(c):
    rows = []
    query = (
        select(models.c.run, models.c.market, models.c.id, evaluations.c.metrics)
        .join(
            evaluations,
            (models.c.run == evaluations.c.run)
            & (models.c.market == evaluations.c.market)
            & (models.c.fold == evaluations.c.split),
        )
        .where(models.c.fold == "holdout")
        .order_by(models.c.run, models.c.market)
    )
    for r in c.execute(query):
        scores = r.metrics["scores"]
        rows.append(
            {
                "run": r.run,
                "market": r.market,
                "version": r.id,
                "checks": r.metrics.get("gate", {}).get("checks", {}),
                "n": scores["calibrated"]["n"],
                "loss": {k: v["log_loss"] for k, v in scores.items()},
                "accuracy": scores["calibrated"]["accuracy"],
                "max_ece": scores["calibrated"]["max_ece"],
            }
        )
    return rows


def windows(sample, market, now):
    result = {}
    for days in (7, 30, 90):
        subset = [
            row
            for row in sample
            if now - timedelta(days=days) < datetime.fromisoformat(row["tip"]) <= now
        ]
        if not subset:
            result[str(days)] = {"n": 0, "correct": 0}
            continue
        score = metrics(subset, market, "calibrated")
        result[str(days)] = {
            "n": len(subset),
            "correct": round(len(subset) * score["accuracy"]),
        }
    return result


def coverage(c, now):
    run = c.execute(
        select(runs)
        .where(runs.c.created < now.isoformat())
        .order_by(runs.c.created.desc())
        .limit(1)
    ).first()
    if not run or run.config.get("protocol") != "ada-v1":
        return None
    created = datetime.fromisoformat(run.created)
    start = max(
        now - timedelta(days=30),
        created if created.tzinfo else created.replace(tzinfo=UTC),
    )
    seen = {
        (b.game, b.tip, b.home, b.away)
        for b in c.execute(
            select(batches.c.game, batches.c.tip, batches.c.home, batches.c.away)
        )
    }
    data = {
        "worker": status(c, now),
        "since": start.isoformat(),
        "run": run.id,
        "captured": 0,
        "missing": [],
        "next": None,
        "open": 0,
    }
    query = (
        select(games)
        .where(
            games.c.stage == "regular",
            games.c.day > run.config["end"],
            games.c.tip >= start.isoformat(),
        )
        .order_by(games.c.tip)
    )
    receipts = defaultdict(list)
    for r in c.execute(
        select(history.c.game, sources.c.retrieved, sources.c.inserted)
        .join(sources, history.c.source == sources.c.id)
        .where(
            history.c.status == "STATUS_SCHEDULED",
            sources.c.retrieved >= (start - timedelta(minutes=10)).isoformat(),
        )
    ):
        receipts[r.game].append(
            (datetime.fromisoformat(r.retrieved), datetime.fromisoformat(r.inserted))
        )
    for g in c.execute(query):
        tip = datetime.fromisoformat(g.tip)
        opens = tip - timedelta(hours=1)
        closes = tip - timedelta(minutes=45)
        if opens < start or g.status in {
            "STATUS_CANCELED",
            "STATUS_CANCELLED",
            "STATUS_POSTPONED",
        }:
            continue
        if (g.id, g.tip, g.home, g.away) in seen:
            data["captured"] += 1
            continue
        item = {
            "id": g.id,
            "tip": g.tip,
            "home": g.home,
            "away": g.away,
            "opens": opens.isoformat(),
            "closes": closes.isoformat(),
        }
        if now > closes:
            item["receipt_seen"] = any(
                max(opens, retrieved, inserted)
                <= min(closes, retrieved + timedelta(minutes=10))
                for retrieved, inserted in receipts[g.id]
            )
            data["missing"].append(item)
        elif g.status == "STATUS_SCHEDULED":
            if now >= opens:
                data["open"] += 1
            if not data["next"]:
                data["next"] = item
    return data


def results(c, gid=None):
    now = datetime.now(UTC)
    query = select(
        batches.c.id,
        batches.c.game,
        batches.c.issued,
        batches.c.tip,
        batches.c.run,
        batches.c.home,
        batches.c.away,
    ).order_by(batches.c.tip, batches.c.game)
    if gid:
        query = query.where(batches.c.game == gid)
    rows = []
    groups = defaultdict(list)
    counts = {"graded": 0, "pending": 0, "excluded": 0}
    for b in c.execute(query):
        g = c.execute(select(games).where(games.c.id == b.game)).one()
        revisions = [
            dict(r)
            for r in c.execute(
                select(outcomes)
                .where(outcomes.c.batch == b.id)
                .order_by(outcomes.c.revision)
            ).mappings()
        ]
        grade = revisions[-1] if revisions else None
        state = (
            "excluded"
            if not eligible(b, g)
            else "graded"
            if grade
            and g.status == "STATUS_FINAL"
            and grade["scores"]["final"] == [g.hp, g.ap]
            else "pending"
        )
        counts[state] += 1
        for p in c.execute(select(predictions).where(predictions.c.batch == b.id)):
            row = dict(
                b._mapping,
                market=p.market,
                version=p.version,
                state=state,
                classes=labels(p.market),
                actual=None,
                distribution=None,
                revisions=revisions,
            )
            if state == "graded":
                row.update(
                    actual=grade["actual"][p.market], distribution=p.distribution
                )
                groups[p.market, p.version].append(row)
            rows.append(row)
    summaries = [
        dict(
            market=m,
            version=v,
            windows=windows(sample, m, now),
            **{k: metrics(sample, m, k) for k in ("calibrated", "frequency", "elo")},
        )
        for (m, v), sample in sorted(groups.items())
    ]
    return {
        "counts": counts,
        "coverage": coverage(c, now) if gid is None else None,
        "markets": summaries,
        "historical_holdout": benchmarks(c) if gid is None else [],
        "history": rows[::-1],
        "experimental": True,
    }
