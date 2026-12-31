"""Offline, completed-game scoring experiment. No production scoring interface."""

import json
from datetime import UTC, datetime
from itertools import islice
from pathlib import Path

import numpy as np
import sklearn
from sklearn.linear_model import Ridge
from sklearn.preprocessing import StandardScaler
from threadpoolctl import threadpool_limits

from .db import engine
from .modeling.history import build, extract, splits
from .modeling.train import digest

SEED = 20261228
DRAWS = 2000
PROTOCOL = "paired-quarter-v1"


def inputs(row, lookup):
    result = [row["inputs"]["elo_gap"]]
    for role in ("home", "away"):
        prior = [lookup[k] for k in row["prior"][role]]
        if any(
            g["id"] == row["id"]
            or not g["available"]
            or g["available"] >= row["cutoff"]
            for g in prior
        ):
            raise ValueError("Invalid history")
        result.append(len(prior))
        for size in (5, 15):
            # Use a missing-history indicator (count) and a neutral fixed center.
            points = []
            for g in prior[-size:]:
                scored = np.array([p[1:] for p in g["scores"][:4]])
                points.append(scored if g["home"] == row[role] else scored[:, ::-1])
            result.extend(
                (np.mean(points, axis=0) - 28).flatten() if points else [0] * 8
            )
    return result


def simulate(center, residuals, overtime, rng, draws=DRAWS):
    """Sample all eight quarter errors together and resolve regulation ties."""
    if (
        not len(residuals)
        or not len(overtime)
        or np.any(overtime[:, 0] == overtime[:, 1])
    ):
        raise ValueError("Incomplete calibration or overtime pool")
    quarters = (
        np.maximum(
            0, np.rint(center + residuals[rng.integers(len(residuals), size=draws)])
        )
        .astype(int)
        .reshape(draws, 4, 2)
    )
    final = quarters.sum(axis=1)
    ties = final[:, 0] == final[:, 1]
    final[ties] += overtime[rng.integers(len(overtime), size=int(ties.sum()))]
    return np.concatenate((final[:, None, :], quarters), axis=1)


def replay(raw):
    if not raw or any(g["season"] not in (2024, 2025, 2026) for g in raw):
        raise ValueError("Development seasons only")
    rows = list(build(raw))
    lookup = {g["id"]: g for g in rows}
    x = np.asarray([inputs(g, lookup) for g in rows])
    y = np.asarray([[p[1:] for p in g["scores"][:4]] for g in rows]).reshape(
        len(rows), 8
    )
    actual = np.asarray(
        [
            [
                np.sum([p[1:] for p in g["scores"]], axis=0),
                *[p[1:] for p in g["scores"][:4]],
            ]
            for g in rows
        ]
    )
    rng = np.random.default_rng(SEED)
    results = []
    months = {g["day"][:6] for g in rows if g["season"] == 2026}
    if not months:
        raise ValueError("Missing development games")
    folds = []
    for month, fit, cal, test in islice(splits(rows), len(months)):
        if max(rows[i]["available"] for i in fit) >= min(
            rows[i]["cutoff"] for i in cal
        ) or max(rows[i]["available"] for i in cal) >= min(
            rows[i]["cutoff"] for i in test
        ):
            raise ValueError("Chronology violation")
        scale = StandardScaler().fit(x[fit])
        model = Ridge(alpha=100).fit(scale.transform(x[fit]), y[fit])
        residuals = y[cal] - model.predict(scale.transform(x[cal]))
        overtime = np.asarray(
            [
                actual[i, 0] - actual[i, 1:].sum(axis=0)
                for i in fit
                if len(rows[i]["scores"]) > 4
            ]
        )
        baseline = actual[fit].mean(axis=0)
        folds.append(
            {
                "month": month,
                "fit": len(fit),
                "calibration": len(cal),
                "test": len(test),
                "overtime": len(overtime),
                "baseline": baseline.round(4).tolist(),
            }
        )
        for i, center in zip(
            test, model.predict(scale.transform(x[test])), strict=True
        ):
            g = rows[i]
            sims = simulate(center, residuals, overtime, rng)
            bounds = np.quantile(sims, [0.1, 0.9], axis=0, method="nearest")
            results.append(
                {
                    "id": g["id"],
                    "day": g["day"],
                    "home": g["home"],
                    "away": g["away"],
                    "actual": actual[i].tolist(),
                    "mean": sims.mean(axis=0).round(4).tolist(),
                    "low": bounds[0].tolist(),
                    "high": bounds[1].tolist(),
                }
            )
    return {"folds": folds, "games": results}


def main():
    with engine.connect() as c:
        if c.dialect.name == "sqlite":
            c.exec_driver_sql("BEGIN")
        else:
            c.execution_options(isolation_level="REPEATABLE READ")
        raw = [r for r in extract(c) if r["season"] < 2027]
    with threadpool_limits(limits=1):
        report = replay(raw)
    meta = {
        "protocol": PROTOCOL,
        "seed": SEED,
        "draws": DRAWS,
        "dataset": digest(raw),
        "source": digest(Path(__file__).read_text()),
        "numpy": np.__version__,
        "sklearn": sklearn.__version__,
    }
    version = digest([meta, report])[:16]
    path = Path(__file__).parent / "research" / f"score-{version}.json"
    path.parent.mkdir(exist_ok=True)
    if not path.exists():
        with path.open("x", encoding="utf8") as f:
            json.dump(
                {
                    **meta,
                    **report,
                    "version": version,
                    "live": False,
                    "created": datetime.now(UTC).isoformat(),
                },
                f,
                allow_nan=False,
                separators=(",", ":"),
            )
    print(path, len(report["games"]))


if __name__ == "__main__":
    main()
