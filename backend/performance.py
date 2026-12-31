"""Descriptive changes in the latest ten recorded appearances, newest first."""

from statistics import mean


def performance(rows):
    rows = rows[:10]
    flags = []

    def add(title, detail, values, unit, rule):
        flags.append(
            {
                "title": title,
                "detail": detail,
                "rule": rule,
                "unit": unit,
                "games": [
                    {"id": r["id"], "date": r["date"], "value": v}
                    for r, v in zip(rows[: len(values)], values, strict=True)
                ],
            }
        )

    points = [r.get("points") for r in rows]
    for floor in (40, 30, 20):
        run = []
        for p in points:
            if p is None or p < floor:
                break
            run.append(p)
        if len(run) >= 3:
            add(
                "Scoring streak",
                f"{floor}+ points in the last {len(run)} appearances",
                run,
                "PTS",
                "Highest of 20, 30 or 40 points reached in at least three consecutive filtered appearances. Checks up to ten.",
            )
            break

    if len(rows) != 10:
        return flags
    if None not in points:
        prior = mean(points[5:])
        latest = mean(points[:5])
        if (
            round(latest - prior, 6) >= 6
            and sum(p > prior for p in points[:5]) >= 4
            and (sum(points[:5]) - max(points[:5])) / 4 >= prior + 3
        ):
            add(
                "Scoring breakout",
                f"{prior:.1f} → {latest:.1f} PPG",
                points,
                "PTS",
                "Up at least 6 PPG, four games above the earlier average and still up 3 PPG without the highest score.",
            )

        if (
            prior >= 20
            and round(prior - latest, 6) >= 6
            and sum(p < prior for p in points[:5]) >= 4
            and (sum(points[:5]) - min(points[:5])) / 4 <= prior - 3
        ):
            add(
                "Scoring decline",
                f"{prior:.1f} → {latest:.1f} PPG",
                points,
                "PTS",
                "Previously at least 20 PPG, down 6 or more, four games below the earlier average and still down 3 PPG without the lowest score.",
            )

    minutes = [r.get("minutes") for r in rows]
    if None not in minutes:
        prior = mean(minutes[5:])
        latest = mean(minutes[:5])
        if round(latest - prior, 6) >= 5 and sum(m > prior for m in minutes[:5]) >= 4:
            add(
                "More playing time",
                f"{prior:.1f} → {latest:.1f} MPG",
                minutes,
                "MIN",
                "At least five more minutes per appearance, with four of five above the earlier average.",
            )

    shots = [r.get("shots") for r in rows]
    if any(s is None for s in shots):
        return flags

    def totals(group):
        return [sum(col) for col in zip(*group, strict=True)]

    recent, old = totals(shots[:5]), totals(shots[5:])
    if (
        min(recent[3], old[3]) >= 15
        and round(old[2] / old[3] - recent[2] / recent[3], 6) >= 0.1
    ):
        add(
            "Three-point slump",
            f"{old[2]}/{old[3]} → {recent[2]}/{recent[3]} from three",
            [f"{s[2]}/{s[3]}" for s in shots],
            "3PT",
            "Three-point accuracy fell at least 10 percentage points on at least 15 attempts in each window.",
        )
    if None not in points and min(recent[1], old[1]) >= 40:
        before = sum(points[5:]) / (2 * (old[1] + 0.44 * old[5]))
        after = sum(points[:5]) / (2 * (recent[1] + 0.44 * recent[5]))
        if round(before - after, 6) >= 0.08:
            add(
                "True shooting down",
                f"{before:.1%} → {after:.1%}",
                [f"{p} · {s[1]} · {s[5]}" for p, s in zip(points, shots, strict=True)],
                "PTS · FGA · FTA",
                "True shooting fell at least 8 percentage points with 40 or more field-goal attempts in each window. Pooled points divided by twice (FGA + 0.44 × FTA).",
            )
    return flags
