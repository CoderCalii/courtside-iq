"""Fixed, independent estimators. The scorer never sees the target labels."""

import numpy as np
from scipy.optimize import minimize_scalar
from scipy.special import softmax
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

from .rocco import SEED, losses, verify


def temperature(probs, y):
    logits = np.log(np.clip(probs, 1e-15, 1))
    result = minimize_scalar(
        lambda t: losses(y, softmax(logits / t, axis=1)).mean(),
        bounds=(0.5, 3),
        method="bounded",
    )
    if not result.success:
        raise ValueError("Calibration failed")
    return float(result.x)


def logistic(x, y):
    scale = StandardScaler().fit(x)
    model = LogisticRegression(alpha=10.0, max_iter=1000, random_state=SEED).fit(
        scale.transform(x), y
    )
    if max(model.n_iter_) >= 1000:
        raise ValueError("Nonconvergent fit")
    artifact = {
        "mean": scale.mean_.tolist(),
        "scale": scale.scale_.tolist(),
        "weights": model.coef_.tolist(),
        "intercept": model.intercept_.tolist(),
    }
    return artifact


def replay(model, x, t=1):
    z = (x - model["mean"]) / model["scale"]
    logits = z @ np.array(model["weights"]).T + model["intercept"]
    if logits.shape[1] == 1:
        logits = np.column_stack([np.zeros(len(z)), logits])
    return softmax(logits / t, axis=1)


def estimate(x, y, fit, cal, test, k, boost):
    for a, b in ((fit, cal), (fit, test), (cal, test)):
        if set(a) & set(b):
            raise ValueError("Overlapping partitions")
    if set(y[fit]) != set(range(k)) or set(y[cal]) != set(range(k)):
        raise ValueError("Missing class")
    main = logistic(x[fit], y[fit])
    elo = logistic(x[fit, :1], y[fit])
    t = temperature(replay(main, x[cal]), y[cal])
    freq = (np.bincount(y[fit], minlength=k) + 1) / (len(fit) + k)
    result = {
        "frequency": np.tile(freq, (len(test), 1)),
        "elo": replay(elo, x[test, :1]),
        "logistic": replay(main, x[test]),
        "calibrated": replay(main, x[test], t),
    }
    if boost:
        tree = HistGradientBoostingClassifier(
            max_depth=2,
            max_iter=60,
            learning_rate=0.05,
            early_stopping=False,
            random_state=SEED,
        )
        result["boosting"] = tree.fit(x[fit], y[fit]).predict_proba(x[test])
    for p in result.values():
        verify(p, k)
    return result, {
        "logistic": main,
        "elo": elo,
        "temperature": t,
        "frequency": freq.tolist(),
    }
