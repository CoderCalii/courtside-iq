"""Offline replay. Invoke explicitly with python -m backend.modeling.train."""

import hashlib
import json
import platform
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import scipy
import sklearn
from sqlalchemy import select
from threadpoolctl import threadpool_limits

from ..db import engine, evaluations, features, forecasts, models, runs
from ..locking import writer
from .ada import estimate
from .history import END, MARKETS, build, extract, labels, outcome, splits, vector
from .rocco import SEED, evaluate, gate


def digest(data):
    return hashlib.sha256(
        json.dumps(data, sort_keys=True, default=str, allow_nan=False).encode()
    ).hexdigest()


def period(rows, indices):
    return {
        "start": rows[indices[0]]["day"],
        "end": rows[indices[-1]]["day"],
        "n": len(indices),
    }


def calculate(rows, run_id):
    folds = list(splits(rows))
    artifacts = []
    outputs = []
    results = []
    for j, m in enumerate(MARKETS):
        names = labels(m)
        keys = list(vector(rows[0]["inputs"], m))
        x = np.array([list(vector(g["inputs"], m).values()) for g in rows], dtype=float)
        y = np.array([outcome(g["margins"][j]) for g in rows])
        walk = []
        for fold, fit, cal, test in folds:
            hold = fold == "holdout"
            if max(rows[i]["available"] for i in fit) >= min(
                rows[i]["cutoff"] for i in cal
            ) or max(rows[i]["available"] for i in cal) >= min(
                rows[i]["cutoff"] for i in test
            ):
                raise ValueError("Chronology violation")
            probs, params = estimate(x, y, fit, cal, test, len(names), not hold)
            version = run_id + "-" + m + "-" + fold
            artifact = {
                "classes": names,
                "features": keys,
                "fit": period(rows, fit),
                "calibration": period(rows, cal),
                "test": period(rows, test),
                **params,
            }
            artifacts.append(
                {
                    "id": version,
                    "run": run_id,
                    "market": m,
                    "fold": fold,
                    "artifact": artifact,
                }
            )
            for index, i in enumerate(test):
                outputs.append(
                    {
                        "version": version,
                        "game": rows[i]["id"],
                        "cutoff": rows[i]["cutoff"].isoformat(),
                        "distribution": {
                            name: p[index].tolist() for name, p in probs.items()
                        },
                        "actual": names[int(y[i])],
                    }
                )

            def score(idx, distributions, y=y, names=names):
                return evaluate(
                    y[idx],
                    distributions,
                    names,
                    [rows[i]["day"] for i in idx],
                    np.array([[rows[i]["home"], rows[i]["away"]] for i in idx]),
                )

            metrics = score(test, probs)
            if not hold:
                walk.append((test, probs))
            else:
                if not walk:
                    raise ValueError("Missing development folds")
                combined = score(
                    [i for indices, _ in walk for i in indices],
                    {
                        name: np.vstack([p[name] for _, p in walk])
                        for name in walk[0][1]
                    },
                )
                metrics["gate"] = gate(combined, metrics)
                results.append(
                    {
                        "run": run_id,
                        "market": m,
                        "split": "walk_forward",
                        "metrics": combined,
                    }
                )
            results.append(
                {"run": run_id, "market": m, "split": fold, "metrics": metrics}
            )
    return artifacts, outputs, results


def main():
    with engine.connect() as c:
        if c.dialect.name == "sqlite":
            c.exec_driver_sql("BEGIN")
        else:
            c.execution_options(isolation_level="REPEATABLE READ")
        raw = extract(c)
    dataset = digest(raw)
    config = {
        "protocol": "ada-v1",
        "seed": SEED,
        "stage": "regular",
        "end": END,
        "python": platform.python_version(),
        "numpy": np.__version__,
        "scipy": scipy.__version__,
        "sklearn": sklearn.__version__,
        "code": digest(
            {
                p.name: p.read_text(encoding="utf-8-sig").replace("\r\n", "\n")
                for p in Path(__file__).parent.glob("*.py")
            }
        ),
        "C": 0.1,
        "elo_k": 20,
        "calibration_min": 300,
        "boost": {"depth": 2, "iterations": 60, "learning_rate": 0.05},
        "temperature_bounds": [0.5, 3],
        "history_excluded": sum(g["available"] is None for g in raw),
        "mode": "retrospective",
        "cutoff_minutes": 60,
        "embargo_minutes": 60,
    }
    run_id = digest([config, dataset])[:20]
    with engine.connect() as c:
        if c.scalar(select(runs.c.id).where(runs.c.id == run_id)):
            print("Already recorded", run_id)
            return
    rows = list(build(raw))
    snapshots = [
        {
            "game": r["id"],
            "run": run_id,
            "cutoff": r["cutoff"].isoformat(),
            "available": r["available"].isoformat() if r["available"] else None,
            "inputs": r["inputs"],
            "provenance": {
                "recent": r["prior"],
                "latest": r["latest"].isoformat() if r["latest"] else None,
                "outcome": {
                    k: r[k]
                    for k in (
                        "home",
                        "away",
                        "season",
                        "day",
                        "source",
                        "marker",
                        "scores",
                        "margins",
                    )
                },
            },
        }
        for r in rows
    ]
    with threadpool_limits(limits=1):
        versions, predictions, reports = calculate(rows, run_id)
    json.dumps(reports, allow_nan=False)
    with writer(engine), engine.begin() as c:
        c.execute(
            runs.insert().values(
                id=run_id,
                created=datetime.now(UTC).isoformat(),
                dataset=dataset,
                config=config,
            )
        )
        for table, records in [
            (features, snapshots),
            (models, versions),
            (forecasts, predictions),
            (evaluations, reports),
        ]:
            c.execute(table.insert(), records)
    print(
        run_id,
        len(snapshots),
        "snapshots",
        len(predictions),
        "test predictions",
        config["history_excluded"],
        "excluded from histories",
    )
    for r in reports:
        if r["split"] == "holdout":
            print(
                r["market"],
                {
                    key: round(val["log_loss"], 5)
                    for key, val in r["metrics"]["scores"].items()
                },
                r["metrics"]["gate"],
            )


if __name__ == "__main__":
    main()
