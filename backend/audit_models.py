"""Read-only verification of a persisted Ada run without retraining."""

import json
from collections import defaultdict
from math import exp, isclose, log

from sqlalchemy import select

from .db import engine, evaluations, features, forecasts, models, runs
from .modeling.history import MARKETS, vector


def require(ok, detail):
    if not ok:
        raise ValueError(detail)


def probabilities(params, values, temperature):
    z = [
        (v - m) / s
        for v, m, s in zip(values, params["mean"], params["scale"], strict=True)
    ]
    scores = [
        (b + sum(a * x for a, x in zip(w, z, strict=True))) / temperature
        for w, b in zip(params["weights"], params["intercept"], strict=True)
    ]
    if len(scores) == 1:
        scores.insert(0, 0.0)
    weights = [exp(v - max(scores)) for v in scores]
    return [v / sum(weights) for v in weights]


def audit(c, run=None):
    run = run or c.scalar(select(runs.c.id).order_by(runs.c.created.desc()).limit(1))
    require(run, "No trained models")
    snapshots = {
        r.game: r for r in c.execute(select(features).where(features.c.run == run))
    }
    for r in snapshots.values():
        last = r.provenance["latest"]
        require(not last or last < r.cutoff, "Invalid history horizon")
        for group in r.provenance["recent"].values():
            for key in group:
                prior = snapshots[key]
                require(
                    key != r.game and prior.available and prior.available < r.cutoff,
                    "Invalid feature dependency",
                )
    versions = {r.id: r for r in c.execute(select(models).where(models.c.run == run))}
    results = defaultdict(list)
    total = 0
    for f in c.execute(select(forecasts).join(models).where(models.c.run == run)):
        v = versions[f.version]
        a = v.artifact
        snap = snapshots[f.game]
        require(snap.cutoff == f.cutoff, "Mismatched cutoff")
        inputs = vector(snap.inputs, v.market)
        values = [inputs[k] for k in a["features"]]
        expected = probabilities(a["logistic"], values, a["temperature"])
        actual = f.distribution["calibrated"]
        require(
            all(
                isclose(p, q, abs_tol=1e-10)
                for p, q in zip(expected, actual, strict=True)
            ),
            "Mismatch on " + f.game,
        )
        scores = snap.provenance["outcome"]["scores"]
        index = MARKETS.index(v.market)
        margin = sum(h - b for i, h, b in scores if index == 0 or i == index)
        outcome = "home" if margin > 0 else "away" if margin < 0 else "tie"
        require(f.actual == outcome, "Incorrect outcome")
        loss = -log(max(1e-15, expected[a["classes"].index(f.actual)]))
        results[v.market, v.fold].append(loss)
        if v.fold != "holdout":
            results[v.market, "walk_forward"].append(loss)
        total += 1
    require(
        {k for k, split in results if split == "holdout"} == set(MARKETS),
        "Missing market",
    )
    for ev in c.execute(select(evaluations).where(evaluations.c.run == run)):
        data = results.pop((ev.market, ev.split))
        saved = ev.metrics["scores"]["calibrated"]
        require(
            len(data) == saved["n"]
            and isclose(sum(data) / len(data), saved["log_loss"], abs_tol=1e-10),
            "Metric discrepancy",
        )
    require(not results, "Missing evaluations")
    return {
        "run": run,
        "snapshots": len(snapshots),
        "versions": len(versions),
        "reproduced": total,
    }


if __name__ == "__main__":
    with engine.connect() as connection:
        print(json.dumps(audit(connection)))
