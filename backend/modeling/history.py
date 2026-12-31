"""Only scheduled identity and delayed, completed scores are visible to Ada."""

from collections import defaultdict
from datetime import datetime, timedelta
from itertools import groupby
from statistics import mean

from sqlalchemy import select

from ..db import games, periods, plays

MARKETS = ("game", "q1", "q2", "q3", "q4")
END = "20261225"
START = "20231001"
HOUR = timedelta(hours=1)


def labels(m):
    return ["home", "away"] if m == "game" else ["home", "away", "tie"]


def outcome(margin):
    return 0 if margin > 0 else 1 if margin < 0 else 2


def extract(c):
    q = select(games).where(
        games.c.stage == "regular",
        games.c.hp.is_not(None),
        games.c.day.between(START, END),
    )
    scores = defaultdict(list)
    for p in c.execute(select(periods).order_by(periods.c.period)):
        scores[p.game].append((p.period, p.home, p.away))
    markers = {
        p.game: p
        for p in c.execute(
            select(plays)
            .where(plays.c.description == "End of Game")
            .order_by(plays.c.wallclock)
        )
    }
    result = []
    for g in c.execute(q.order_by(games.c.tip, games.c.id)):
        tip = datetime.fromisoformat(g.tip)
        ps = scores[g.id]
        if (
            len(ps) < 4
            or [p[0] for p in ps] != list(range(1, len(ps) + 1))
            or sum(p[1] for p in ps) != g.hp
            or sum(p[2] for p in ps) != g.ap
            or g.hp == g.ap
        ):
            raise ValueError("Unreconciled final " + g.id)
        marker = markers.get(g.id)
        available = None
        if (
            marker
            and marker.wallclock
            and (marker.home, marker.away) == (g.hp, g.ap)
            and marker.period == len(ps)
        ):
            ended = datetime.fromisoformat(marker.wallclock)
            if tip < ended < tip + timedelta(days=1):
                available = ended + HOUR
        result.append(
            {
                "id": g.id,
                "season": g.season,
                "tip": tip,
                "day": g.day,
                "home": g.home,
                "away": g.away,
                "cutoff": tip - HOUR,
                "available": available,
                "source": g.source,
                "marker": marker.source if marker else None,
                "scores": ps,
                "margins": [g.hp - g.ap] + [h - a for _, h, a in ps[:4]],
            }
        )
    return result


def build(rows):
    rows = list(rows)
    if len({g["id"] for g in rows}) != len(rows):
        raise ValueError("Duplicate fixture")
    ordered = sorted(rows, key=lambda g: (g["season"], g["cutoff"], g["id"]))
    for _, group in groupby(ordered, key=lambda g: g["season"]):
        season = list(group)
        queue = iter(
            sorted(
                (r for r in season if r["available"]),
                key=lambda r: (r["available"], r["id"]),
            )
        )
        past = defaultdict(list)
        elo = defaultdict(lambda: 1500.0)
        completed = next(queue, None)
        last = None
        for g in season:
            while completed and completed["available"] < g["cutoff"]:
                h, a = completed["home"], completed["away"]
                if completed["tip"] >= completed["available"]:
                    raise ValueError("Invalid completion timestamp")
                step = 20 * (
                    (completed["margins"][0] > 0)
                    - 1 / (1 + 10 ** ((elo[a] - elo[h]) / 400))
                )
                elo[h] += step
                elo[a] -= step
                past[h].append((completed, 1))
                past[a].append((completed, -1))
                last = completed["available"]
                completed = next(queue, None)
            h, a = g["home"], g["away"]
            inputs = {"elo_gap": elo[h] - elo[a]}
            provenance = {}
            for side, tid in (("home", h), ("away", a)):
                prior = past[tid][-15:]
                if any(
                    r["id"] == g["id"] or r["available"] >= g["cutoff"]
                    for r, _ in prior
                ):
                    raise ValueError("Target or future game in inputs")
                provenance[side] = [r["id"] for r, _ in prior]
                inputs[side + "_n"] = len(prior)
                for i, m in enumerate(MARKETS):
                    for n in (5, 15):
                        inputs[f"{side}_{m}_{n}"] = (
                            mean(sign * r["margins"][i] for r, sign in prior[-n:])
                            if prior
                            else 0.0
                        )
            yield {**g, "inputs": inputs, "prior": provenance, "latest": last}


def vector(inputs, market):
    features = {
        "elo_gap": inputs["elo_gap"],
        "history_gap": inputs["home_n"] - inputs["away_n"],
    }
    for key in dict.fromkeys(("game", market)):
        for n in (5, 15):
            features[f"{key}_margin_gap_{n}"] = (
                inputs[f"home_{key}_{n}"] - inputs[f"away_{key}_{n}"]
            )
    return features


def splits(rows):
    for month in sorted({g["day"][:6] for g in rows if g["season"] == 2026}) + [
        "holdout"
    ]:
        test = [
            i
            for i, g in enumerate(rows)
            if (
                g["season"] == 2027
                if month == "holdout"
                else g["day"].startswith(month)
            )
        ]
        if not test:
            raise ValueError("Missing holdout")
        origin = min(rows[i]["cutoff"] for i in test)
        prior = [
            i
            for i, g in enumerate(rows)
            if g["available"] and g["available"] < origin and i not in test
        ]
        if len(prior) < 800:
            raise ValueError("Insufficient training history")
        cal_day = rows[prior[-300]]["day"]
        calibration = [i for i in prior if rows[i]["day"] >= cal_day]
        cal_start = min(rows[i]["cutoff"] for i in calibration)
        fit = [
            i
            for i in prior
            if rows[i]["available"] < cal_start and rows[i]["day"] < cal_day
        ]
        yield month, fit, calibration, test
