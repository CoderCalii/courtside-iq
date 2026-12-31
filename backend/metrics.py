"""Descriptive metrics. All rates are fractions, all windows game-weighted unless pooled."""

from statistics import mean, median, stdev


def ratio(a, b):
    return a / b if b else None


def avg(values):
    data = [v for v in values if v is not None]
    return mean(data) if data else None


def spread(values):
    return stdev(values) if len(values) > 1 else None


def record(pairs):
    n = len(pairs)
    if not n:
        return {"n": 0}
    margins = [a - b for a, b in pairs]
    wins = sum(m > 0 for m in margins)
    ties = margins.count(0)
    return {
        "n": n,
        "wins": wins,
        "ties": ties,
        "losses": n - wins - ties,
        "win_rate": wins / n,
        "tie_rate": ties / n,
        "win_rate_decided": ratio(wins, n - ties),
        "scored": mean(a for a, b in pairs),
        "allowed": mean(b for a, b in pairs),
        "margin": mean(margins),
        "median_margin": median(margins),
        "margin_sd": spread(margins),
        "scoring_sd": spread([a for a, b in pairs]),
    }


def number(v):
    try:
        return int(v)
    except (ValueError, TypeError):
        return None


def attempts(raw):
    result = []
    for k in ("fieldGoals", "threePointFieldGoals", "freeThrows"):
        pair = str(raw.get(k + "Made-" + k + "Attempted")).split("-")
        if len(pair) != 2 or None in map(number, pair):
            return None
        result.extend(map(int, pair))
    return result


def shooting(data):
    valid = [
        (a, p) for raw, p in data if (a := attempts(raw)) is not None and p is not None
    ]
    if not valid:
        return {"n": 0}
    fg, fga, three, tpa, ft, fta = map(sum, zip(*(a for a, _ in valid), strict=True))
    return {
        "n": len(valid),
        "fg": ratio(fg, fga),
        "three": ratio(three, tpa),
        "ft": ratio(ft, fta),
        "efg": ratio(fg + 0.5 * three, fga),
        "ts": ratio(sum(p for _, p in valid), 2 * (fga + 0.44 * fta)),
        "three_attempt_rate": ratio(tpa, fga),
        "free_throw_rate": ratio(fta, fga),
    }


def team_counts(raw):
    shots = attempts(raw)
    vals = [
        number(raw.get(k))
        for k in ("offensiveRebounds", "defensiveRebounds", "totalTurnovers", "assists")
    ]
    if not shots or None in vals:
        return None
    fg, fga, _, _, _, fta = shots
    orb, drb, tov, ast = vals
    used = fga + 0.44 * fta + tov
    return (used - orb, orb, drb, tov, ast, fg, used)


def efficiency(sample, lookup):
    shots = []
    against = []
    complete = []
    for g in sample:
        a = lookup.get((g["id"], g["team"]), {})
        b = lookup.get((g["id"], g["opponent"]), {})
        shots.append((a, g["score"]))
        against.append((b, g["against"]))
        ca, cb = team_counts(a), team_counts(b)
        if ca and cb:
            complete.append((g, ca, cb))
    out = {
        "n": len(complete),
        "shooting": shooting(shots),
        "opponent_shooting": shooting(against),
    }
    if not complete:
        return out
    totals = [sum(row[i] for _, row, _ in complete) for i in range(7)]
    poss, orb, drb, tov, ast, fg, used = totals
    poss = (poss + sum(b[0] for _, _, b in complete)) / 2
    if poss <= 0:
        return out
    off = 100 * sum(g["score"] for g, _, _ in complete) / poss
    defense = 100 * sum(g["against"] for g, _, _ in complete) / poss
    out.update(
        offensive_rating=off,
        defensive_rating=defense,
        net_rating=off - defense,
        possessions_per_game=poss / len(complete),
        pace=48 * poss / sum(g["duration"] for g, _, _ in complete),
        turnover_rate=ratio(tov, used),
        assist_rate=ratio(ast, fg),
        offensive_rebound_rate=ratio(orb, orb + sum(b[2] for _, _, b in complete)),
        defensive_rebound_rate=ratio(drb, drb + sum(b[1] for _, _, b in complete)),
    )
    return out
