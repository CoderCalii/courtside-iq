"""Season-specific views over committed results. No predictive features."""

import itertools
from collections import Counter, defaultdict
from datetime import datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import select

from .db import boxes, games, lines, periods, players, teams
from .metrics import avg, efficiency, number, record


def day(key):
    return datetime.strptime(key, "%Y%m%d").date()


def schedule(previous, when):
    recent = [g for g in previous if when - timedelta(days=7) <= g["date"] < when]
    if not previous:
        return {
            "rest": None,
            "back_to_back": None,
            "previous_venue": None,
            "games_in_seven_days": len(recent),
        }
    last = previous[-1]
    rest = max(0, (when - last["date"]).days - 1)
    return {
        "rest": rest,
        "back_to_back": rest == 0,
        "previous_venue": last["venue"],
        "previous_home_team": last["home"],
        "games_in_seven_days": len(recent),
    }


class Season:
    def __init__(self, c, season, stage, cutoff=None):
        self.c = c
        self.season = season
        self.stage = stage
        self.teams = {r.id: dict(r._mapping) for r in c.execute(select(teams))}
        self.log = defaultdict(list)
        self.calendar = defaultdict(list)
        q = select(games).where(games.c.season == season, games.c.hp.is_not(None))
        if cutoff:
            q = q.where(games.c.tip < cutoff)
        period_map = defaultdict(dict)
        for p in c.execute(
            select(periods)
            .join(games)
            .where(games.c.season == season, games.c.stage == stage)
        ):
            period_map[p.game][p.period] = (p.home, p.away)
        for g in c.execute(q.order_by(games.c.tip, games.c.id)):
            for tid, opp, venue, a, b in [
                (g.home, g.away, "home", g.hp, g.ap),
                (g.away, g.home, "away", g.ap, g.hp),
            ]:
                when = day(g.day)
                prior = self.calendar[tid]
                item = {
                    "id": g.id,
                    "date": when,
                    "tip": g.tip,
                    "home": g.home,
                    "team": tid,
                    "opponent": opp,
                    "venue": venue,
                    "score": a,
                    "against": b,
                    "source": g.source,
                }
                if g.stage == stage:
                    scores = period_map[g.id]
                    item.update(schedule(prior, when))
                    item["quarters"] = {
                        i: (pair if venue == "home" else pair[::-1])
                        for i, pair in scores.items()
                        if i <= 4
                    }
                    item["duration"] = 48 + 5 * max(0, len(scores) - 4)
                    self.log[tid].append(item)
                prior.append(item)
        self.results = {
            t: record([(g["score"], g["against"]) for g in gs])
            for t, gs in self.log.items()
        }
        self.qmargin = {
            (t, i): [
                a - b for g in gs if i in g["quarters"] for a, b in [g["quarters"][i]]
            ]
            for t, gs in self.log.items()
            for i in range(1, 5)
        }

    def sample(
        self,
        tid,
        window=10,
        venue="all",
        opponent=None,
        conference=None,
        rest=None,
        b2b=None,
        start=None,
        end=None,
        player=None,
        played=True,
        before_tip=None,
    ):
        if tid not in self.teams:
            raise HTTPException(404, "Unknown team")
        selected = None
        if player:
            selected = set(
                self.c.scalars(
                    select(lines.c.game).where(
                        lines.c.player == player,
                        lines.c.team == tid,
                        lines.c.dnp.is_(not played),
                    )
                )
            )
        return [
            g
            for g in reversed(self.log[tid])
            if (before_tip is None or g["tip"] < before_tip)
            and (venue == "all" or g["venue"] == venue)
            and (not opponent or g["opponent"] == opponent)
            and (
                not conference or self.teams[g["opponent"]]["conference"] == conference
            )
            and (rest is None or g["rest"] == rest)
            and (b2b is None or g["back_to_back"] == b2b)
            and (not start or g["date"] >= start)
            and (not end or g["date"] <= end)
            and (selected is None or g["id"] in selected)
        ][:window]

    def quarters(self, sample):
        result = []
        for i in range(1, 5):
            eligible = [g for g in sample if i in g["quarters"]]
            adjusted = []
            for g in eligible:
                a, b = g["quarters"][i]
                opp = self.qmargin[g["opponent"], i]
                if len(opp) > 1:
                    adjusted.append(a - b + (sum(opp) + a - b) / (len(opp) - 1))
            result.append(
                {
                    "period": i,
                    **record([g["quarters"][i] for g in eligible]),
                    "adjusted_margin": avg(adjusted),
                    "adjusted_n": len(adjusted),
                    **{
                        v: record(
                            [g["quarters"][i] for g in eligible if g["venue"] == v]
                        )
                        for v in ("home", "away")
                    },
                }
            )
        return result

    def report(self, tid, sample):
        t = self.teams[tid]
        ids = [g["id"] for g in sample]
        lookup = {}
        derived = []
        for r in self.c.execute(select(boxes).where(boxes.c.game.in_(ids))):
            lookup[r.game, r.team] = {s["name"]: s["displayValue"] for s in r.stats}
            if any(s.get("origin") for s in r.stats):
                derived.append(r.game)
        rec = self.results.get(tid, {})
        ranks = {}
        for scope in ("division", "conference"):
            ranks[scope] = (
                1
                + sum(
                    v["win_rate"] > rec["win_rate"]
                    for k, v in self.results.items()
                    if self.teams[k][scope] == t[scope]
                )
                if rec
                else None
            )

        def split(group):
            return record([(g["score"], g["against"]) for g in group])

        margins = {
            v: split([g for g in sample if g["venue"] == v]) for v in ("home", "away")
        }
        advantage = (
            margins["home"]["margin"] - margins["away"]["margin"]
            if all(m["n"] for m in margins.values())
            else None
        )
        return {
            "team": t,
            "season": self.season,
            "stage": self.stage,
            "record": split(sample),
            "season_record": rec or {"n": 0},
            "season_ranks": ranks,
            "splits": margins,
            "home_margin_difference": advantage,
            "windows": {n: split(self.sample(tid, n)) for n in (5, 10, 20, 30)},
            "opponent_win_rate": avg(
                self.results[g["opponent"]]["win_rate"] for g in sample
            ),
            "efficiency": efficiency(sample, lookup),
            "derived_shooting_games": sorted(set(derived)),
            "quarters": self.quarters(sample),
            "rotation": rotation(self.c, tid, ids),
            "games": sample,
        }


def rotation(c, tid, ids):
    groups = defaultdict(list)
    for r in c.execute(
        select(lines, players.c.name)
        .join(players)
        .where(lines.c.game.in_(ids), lines.c.team == tid, lines.c.dnp.is_(False))
    ):
        groups[r.game].append(r)
    units = Counter()
    continuity = []
    for left, right in itertools.pairwise(ids):
        a, b = ({r.player for r in groups[k]} for k in (left, right))
        if a and b:
            continuity.append(len(a & b) / len(a | b))
    leaders = defaultdict(list)
    starters = []
    bench = []
    for group in groups.values():
        for r in group:
            leaders[r.player, r.name].append(r)
        five = tuple(sorted((r.player, r.name) for r in group if r.starter))
        if len(five) != 5 or any(r.starter is None for r in group):
            continue
        units[five] += 1
        starters.append(sum(int(r.stats["points"]) for r in group if r.starter))
        bench.append(sum(int(r.stats["points"]) for r in group if not r.starter))
    people = [
        {
            "id": pid,
            "name": name,
            "n": len(rows),
            "starts": sum(r.starter is True for r in rows),
            "minutes": avg(number(r.stats.get("minutes")) for r in rows),
            "points": avg(int(r.stats["points"]) for r in rows),
        }
        for (pid, name), rows in leaders.items()
    ]
    return {
        "n": len(bench),
        "appearance_overlap": avg(continuity),
        "overlap_pairs": len(continuity),
        "starter_points": avg(starters),
        "bench_points": avg(bench),
        "starting_fives": [
            {
                "names": [name for _, name in unit],
                "ids": [pid for pid, _ in unit],
                "n": n,
            }
            for unit, n in units.most_common()
        ],
        "players": sorted(people, key=lambda p: p["points"], reverse=True),
    }
