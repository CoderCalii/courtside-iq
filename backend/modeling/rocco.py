"""Evaluation on untouched predictions. No fitting here."""

import numpy as np
from sklearn.metrics import roc_auc_score

SEED = 20261226


def verify(p, k):
    if (
        p.ndim != 2
        or not len(p)
        or p.shape[1] != k
        or not np.isfinite(p).all()
        or np.any((p < 0) | (p > 1))
        or not np.allclose(p.sum(axis=1), 1, atol=1e-9, rtol=0)
    ):
        raise ValueError("Invalid probability matrix")


def losses(y, p):
    return -np.log(np.clip(p[np.arange(len(y)), y], 1e-15, 1))


def reliability(actual, estimated):
    bins = []
    slots = np.minimum(9, (estimated * 10).astype(int))
    for i in range(10):
        mask = slots == i
        if mask.any():
            bins.append(
                {
                    "bin": i,
                    "n": int(mask.sum()),
                    "predicted": float(estimated[mask].mean()),
                    "observed": float(actual[mask].mean()),
                }
            )
    return {
        "bins": bins,
        "ece": sum(b["n"] * abs(b["predicted"] - b["observed"]) for b in bins)
        / len(actual),
    }


def metrics(y, p, classes):
    k = len(classes)
    verify(p, k)
    if len(y) != len(p) or not np.isin(y, np.arange(k)).all():
        raise ValueError("Invalid labels")
    truth = np.eye(k)[y]
    pred = np.argmax(p, axis=1)
    cm = np.zeros((k, k), int)
    np.add.at(cm, (y, pred), 1)
    details = {}
    for i, name in enumerate(classes):
        hit = int(cm[i, i])
        n = int(cm[i].sum())
        chosen = int(cm[:, i].sum())
        details[name] = {
            "n": n,
            "precision": hit / chosen if chosen else None,
            "recall": hit / n if n else None,
            "f1": 2 * hit / (n + chosen) if n + chosen else None,
            "auc": float(roc_auc_score(truth[:, i], p[:, i]))
            if 0 < n < len(y)
            else None,
            **reliability(truth[:, i], p[:, i]),
        }
    return {
        "n": len(y),
        "accuracy": float((y == pred).mean()),
        "balanced_accuracy": float(
            np.mean([r["recall"] for r in details.values() if r["n"]])
        ),
        "log_loss": float(losses(y, p).mean()),
        "brier": float(np.square(p - truth).sum(axis=1).mean() / (2 if k == 2 else 1)),
        "classes": details,
        "max_ece": max(r["ece"] for r in details.values()),
        "confusion": cm.tolist(),
        "confidence": reliability(y == pred, p.max(axis=1)),
    }


def paired_interval(y, model, base, dates):
    # Draw whole game dates together to preserve within-day dependence.
    _, groups = np.unique(dates, return_inverse=True)
    n = np.bincount(groups)
    if len(n) < 2:
        return None
    diff = np.bincount(groups, weights=losses(y, model) - losses(y, base))
    draws = np.random.default_rng(SEED).integers(len(n), size=(2000, len(n)))
    return np.quantile(
        diff[draws].sum(axis=1) / n[draws].sum(axis=1), [0.025, 0.975]
    ).tolist()


def evaluate(y, probs, names, dates, teams):
    scores = {m: metrics(y, p, names) for m, p in probs.items()}
    model = probs["calibrated"]
    per_team = {}
    for t in np.unique(teams):
        mask = (teams == t).any(axis=1)
        per_team[str(t)] = {
            "n": int(mask.sum()),
            "accuracy": float((model[mask].argmax(axis=1) == y[mask]).mean()),
            "log_loss": float(losses(y[mask], model[mask]).mean()),
        }
    return {
        "scores": scores,
        "per_team": per_team,
        "delta_ci": paired_interval(y, model, probs["frequency"], dates),
    }


def gate(development, holdout):
    scores = holdout["scores"]
    m = scores["calibrated"]
    dev = development["scores"]
    checks = {
        "holdout_n": m["n"] >= 400,
        "class_support": all(x["n"] >= 25 for x in m["classes"].values()),
        "calibration": m["max_ece"] <= 0.05,
        "beats_baselines": all(
            m[k] < scores[b][k]
            for b in ("frequency", "elo")
            for k in ("log_loss", "brier")
        ),
        "loss_interval": holdout["delta_ci"] is not None and holdout["delta_ci"][1] < 0,
        "walk_forward": dev["calibrated"]["log_loss"] < dev["frequency"]["log_loss"],
        "prospective_evidence": False,
    }
    return {
        "checks": checks,
        "status": "BACKTESTED",
        "live": False,
        "quality": "INSUFFICIENT_DATA"
        if not checks["class_support"] or not checks["holdout_n"]
        else "RECHECK",
    }
