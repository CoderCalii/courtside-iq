"""Read immutable summary receipts for substitution and scoring attribution."""

import hashlib
import json
from collections import Counter
from functools import lru_cache
from pathlib import Path

from .metrics import number


def elapsed(period, clock):
    parts = clock.split(":")
    remaining = float(parts[-1]) + (60 * int(parts[0]) if len(parts) > 1 else 0)
    return 720 * min(period, 4) + 300 * max(0, period - 4) - remaining


@lru_cache(maxsize=160)
def read_events(path, source):
    content = Path(path).read_bytes()
    if hashlib.sha256(content).hexdigest() != source:
        raise ValueError("Receipt checksum")
    d = json.loads(content)["payload"]
    return [
        (
            p["period"]["number"],
            p["clock"]["displayValue"],
            p.get("type", {}).get("text"),
            str((p.get("team") or {}).get("id")),
            tuple(
                str(x["athlete"]["id"])
                for x in p.get("participants") or []
                if x.get("athlete", {}).get("id")
            ),
            p["homeScore"],
            p["awayScore"],
        )
        for p in d.get("plays") or []
    ]


def reconstruct(events, rows, espn, home, score, against, duration, quarters):
    active = {p for p, r in rows.items() if r.starter}
    valid = len(active) == 5
    stints = []
    changes = []
    seconds = Counter()
    pm = Counter()
    points = Counter()
    start = last = pf = pa = 0
    before = (0, 0)
    states = Counter()
    period_points = Counter()
    run = longest = 0

    def close(at):
        nonlocal start, before
        if at > start:
            stints.append(
                {
                    "players": sorted(active),
                    "from": start,
                    "to": at,
                    "scored": pf - before[0],
                    "allowed": pa - before[1],
                }
            )
        start = at
        before = (pf, pa)

    for period, clock, kind, team, people, h, a in events:
        at = elapsed(period, clock)
        if at < last or at > duration * 60:
            return None
        new_f, new_a = (h, a) if home else (a, h)
        df, da = new_f - pf, new_a - pa
        if min(df, da) < 0 or max(df, da) > 4 or (df and da):
            return None
        if df or da:
            run = run + df if df else 0
            longest = max(longest, run)
            period_points[period, "for"] += df
            period_points[period, "against"] += da
            gap = pf - pa
            label = "leading" if gap > 0 else "trailing" if gap < 0 else "tied"
            states[label] += df - da
            if abs(gap) <= 5:
                states["close"] += df - da
            if period == 4 and at >= 2580 and abs(gap) >= 20:
                states["late_blowout"] += df - da
            if (
                period >= 4
                and at >= ((48 + max(0, period - 4) * 5) * 60 - 300)
                and abs(gap) <= 5
            ):
                states["clutch"] += df - da
            if abs(gap) >= 20:
                states["blowout"] += df - da
            if df and people and team == str(espn):
                points[people[0], period] += df
        for pid in active:
            seconds[pid] += at - last
            pm[pid] += df - da
        pf, pa, last = new_f, new_a, at
        if kind == "Substitution" and team == str(espn):
            if (
                len(people) != 2
                or people[1] not in active
                or people[0] in active
                or people[0] not in rows
            ):
                valid = False
                continue
            close(at)
            active.remove(people[1])
            active.add(people[0])
            changes.append(
                {
                    "period": period,
                    "clock": clock,
                    "elapsed": at,
                    "in": people[0],
                    "out": people[1],
                }
            )
    if (pf, pa) != (score, against) or last != duration * 60:
        return None
    for i in range(1, 5):
        if quarters.get(i) != (period_points[i, "for"], period_points[i, "against"]):
            return None
    close(last)
    for pid, r in rows.items():
        minutes = number(r.stats.get("minutes"))
        if (
            minutes is None
            or abs(minutes * 60 - seconds[pid]) > 60
            or pm[pid] != number(r.stats.get("plusMinus"))
        ):
            valid = False
    by_player = {}
    if sum(points.values()) == pf and all(
        sum(n for (p, _), n in points.items() if p == pid) == int(r.stats["points"])
        for pid, r in rows.items()
    ):
        by_player = {pid: [points[pid, i] for i in range(1, 5)] for pid in rows}
    return {
        "longest_run": longest,
        "player_quarters": by_player,
        "states": {
            k: states[k]
            for k in (
                "leading",
                "trailing",
                "tied",
                "close",
                "clutch",
                "blowout",
                "late_blowout",
            )
        },
        "lineup": {
            "stints": stints,
            "changes": changes,
            "closing": stints[-1]["players"],
        }
        if valid
        and stints
        and sum(v["scored"] for v in stints) == pf
        and sum(v["allowed"] for v in stints) == pa
        else None,
    }


def analysis(g, team, rows, source):
    if not rows or not source:
        return None
    try:
        return reconstruct(
            read_events(*source),
            rows,
            team["espn"],
            g["venue"] == "home",
            g["score"],
            g["against"],
            g["duration"],
            g["quarters"],
        )
    except (OSError, KeyError, TypeError, ValueError, IndexError):
        return None
