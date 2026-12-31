"""Development-only experiments. Never writes to the model or forecast ledger."""

from collections import defaultdict
from datetime import datetime
from statistics import mean

import numpy as np
from sqlalchemy import select
from threadpoolctl import threadpool_limits

from .db import boxes, engine
from .metrics import team_counts
from .modeling.ada import estimate, replay
from .modeling.history import MARKETS, build, extract, labels, outcome, splits, vector
from .modeling.rocco import metrics, verify


def context(g, lookup, possessions):
    sides = []
    for side in ("home", "away"):
        prior = [lookup[key] for key in g["prior"][side]]
        if any(
            p["id"] == g["id"] or not p["available"] or p["available"] >= g["cutoff"]
            for p in prior
        ):
            raise ValueError("Unsafe game history")
        day = datetime.strptime(g["day"], "%Y%m%d")
        gap = min(
            ((day - datetime.strptime(p["day"], "%Y%m%d")).days for p in prior),
            default=3,
        )
        venue = []
        scored = conceded = poss = 0
        for p in prior:
            home = p["home"] == g[side]
            if p[side] == g[side]:
                venue.append(p["margins"][0] * (1 if home else -1))
            if p["id"] in possessions:
                poss += possessions[p["id"]]
                scored += sum(q[1 if home else 2] for q in p["scores"])
                conceded += sum(q[2 if home else 1] for q in p["scores"])
        sides.append(
            [
                min(gap, 5),
                int(gap == 1),
                mean(venue) if venue else 0,
                100 * scored / poss if poss else None,
                100 * conceded / poss if poss else None,
            ]
        )
    return [a - b if a is not None and b is not None else 0 for a, b in zip(*sides)] + [
        int(any(s[-1] is None for s in sides))
    ]


def experiment(rows, possessions):
    if any(g["season"] >= 2027 for g in rows):
        raise ValueError("Holdout forbidden")
    lookup = {g["id"]: g for g in rows}
    extra = [context(g, lookup, possessions) for g in rows]
    # Stop the existing split generator before its mandatory final holdout.
    from itertools import islice

    months = {g["day"][:6] for g in rows if g["season"] == 2026}
    folds = list(islice(splits(rows), len(months)))
    for j, m in enumerate(MARKETS):
        names = labels(m)
        y = np.array([outcome(g["margins"][j]) for g in rows])
        base = np.array([list(vector(g["inputs"], m).values()) for g in rows])
        full = np.column_stack((base, extra))
        predictions = defaultdict(list)
        actual = []
        for _, fit, cal, test in folds:
            if max(rows[i]["available"] for i in fit) >= min(
                rows[i]["cutoff"] for i in cal
            ) or max(rows[i]["available"] for i in cal) >= min(
                rows[i]["cutoff"] for i in test
            ):
                raise ValueError("Chronology violation")
            actual.extend(y[test])
            old, _ = estimate(base, y, fit, cal, test, len(names), False)
            new, params = estimate(full, y, fit, cal, test, len(names), False)
            damped = replay(
                params["logistic"], full[test], params["temperature"] ** 0.5
            )
            for key, p in {
                "Ada": old["calibrated"],
                "Elo": old["elo"],
                "Context": new["calibrated"],
                "Blended": (damped + old["elo"]) / 2,
            }.items():
                verify(p, len(names))
                predictions[key].append(p)
        for key, parts in predictions.items():
            s = metrics(np.array(actual), np.vstack(parts), names)
            print(
                f"| {m} | {key} | {s['n']} | {s['log_loss']:.5f} | {s['brier']:.5f} | {s['max_ece']:.2%} |"
            )


def main():
    with engine.connect() as c:
        if c.dialect.name == "sqlite":
            c.exec_driver_sql("BEGIN")
        else:
            c.execution_options(isolation_level="REPEATABLE READ")
        rows = list(build(g for g in extract(c) if g["season"] < 2027))
        ids = {g["id"] for g in rows}
        counts = {
            (b.game, b.team): team_counts(
                {s["name"]: s["displayValue"] for s in b.stats}
            )
            for b in c.execute(select(boxes))
            if b.game in ids
        }
    possessions = {}
    for g in rows:
        h, a = [counts.get((g["id"], g[k])) for k in ("home", "away")]
        if h and a and min(h[0], a[0]) > 0:
            possessions[g["id"]] = (h[0] + a[0]) / 2
    print(
        f"Matched possession estimates for {len(possessions)} of {len(rows)} development games."
    )
    print(
        "\n| Market | Model | Games | Log loss | Brier | Max ECE |\n|---|---|---:|---:|---:|---:|"
    )
    with threadpool_limits(limits=1):
        experiment(rows, possessions)


if __name__ == "__main__":
    main()
