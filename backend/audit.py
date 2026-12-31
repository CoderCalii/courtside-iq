"""Read-only cross-check of relational results against captured ESPN lines."""

import hashlib
import json
from collections import Counter, defaultdict
from pathlib import Path

from sqlalchemy import select

from .db import boxes, engine, games, jobs, lines, periods, sources, teams


def check_players(c, problems):
    totals = defaultdict(int)
    missing = 0
    for row in c.execute(select(lines).where(lines.c.dnp.is_(False))):
        totals[row.game, row.team, row.source] += int(row.stats["points"])
        if row.stats.get("minutes") is None:
            missing += 1
            if not row.stats.get("minutes_missing_reason"):
                problems.append([row.game, row.player, "unexplained missing minutes"])
    for row in c.execute(
        select(
            boxes.c.game,
            boxes.c.team,
            boxes.c.source,
            games.c.home,
            games.c.away,
            games.c.hp,
            games.c.ap,
        ).join(games)
    ):
        points = totals.pop((row.game, row.team, row.source), None)
        expected = {row.home: row.hp, row.away: row.ap}
        if row.team not in expected or points != expected[row.team]:
            problems.append([row.game, row.team, "player total"])
    problems.extend([gid, team, "unmatched player records"] for gid, team, _ in totals)
    return missing


def audit(c):
    problems = []
    coverage = Counter()
    team_games = defaultdict(Counter)
    receipts = {}
    for r in c.execute(select(sources)):
        data = Path(r.path).read_bytes()
        if hashlib.sha256(data).hexdigest() != r.id:
            problems.append([r.id, "checksum"])
            continue
        if "scoreboard?" in r.url:
            for event in json.loads(data)["payload"]["events"]:
                receipts[r.id, event["id"]] = {
                    int(t["team"]["id"]): (
                        t["homeAway"],
                        t.get("score"),
                        t.get("linescores", []),
                    )
                    for t in event["competitions"][0]["competitors"]
                    if t.get("team", {}).get("id", "").isdigit()
                }
    ids = {r.id: r.espn for r in c.execute(select(teams))}
    scores = defaultdict(list)
    for p in c.execute(select(periods).order_by(periods.c.period)):
        scores[p.game].append((p.period, p.home, p.away))
    counts = Counter(c.scalars(select(boxes.c.game)))
    for g in c.execute(select(games).where(games.c.hp.is_not(None))):
        coverage[f"{g.season} {g.stage}"] += 1
        if g.stage == "regular":
            team_games[g.season].update([g.home, g.away])
        event = receipts.get((g.source, g.id))
        if not event:
            problems.append([g.id, "missing source"])
            continue
        for index, team, score, role in [
            (1, g.home, g.hp, "home"),
            (2, g.away, g.ap, "away"),
        ]:
            side_role, total, lines = event[ids[team]]
            actual = [(row[0], row[index]) for row in scores[g.id]]
            expected = [(v["period"], int(v["displayValue"])) for v in lines]
            if (
                side_role != role
                or actual != expected
                or sum(v for _, v in actual) != score
                or int(total) != score
            ):
                problems.append([g.id, role])
        if counts[g.id] not in (0, 2):
            problems.append([g.id, "partial box"])
    return {
        "teams": len(ids),
        "finals": sum(coverage.values()),
        "coverage": coverage,
        "regular_games_per_team": {
            year: {"min": min(counter[t] for t in ids), "max": max(counter.values())}
            for year, counter in team_games.items()
        },
        "periods": sum(map(len, scores.values())),
        "ot_games": sum(len(v) > 4 for v in scores.values()),
        "boxed_games": len(counts),
        "missing_player_minutes": check_players(c, problems),
        "failed_jobs": list(
            c.scalars(select(jobs.c.key).where(jobs.c.status == "failed"))
        ),
        "discrepancies": problems,
    }


if __name__ == "__main__":
    with engine.connect() as c:
        if c.dialect.name == "sqlite":
            c.exec_driver_sql("BEGIN")
        else:
            c.execution_options(isolation_level="REPEATABLE READ")
        result = audit(c)
        print(json.dumps(result, indent=2))
        raise SystemExit(
            int(
                bool(
                    result["discrepancies"]
                    or result["failed_jobs"]
                    or result["teams"] != 30
                )
            )
        )
