import hashlib
import json
from datetime import UTC, datetime

from sqlalchemy import select

from .db import (
    boxes,
    canonical,
    games,
    history,
    issues,
    jobs,
    lines,
    observations,
    periods,
    players,
    plays,
    put,
    sources,
    teams,
)
from .details import location, play_log


def now():
    return datetime.now(UTC).isoformat()


def check(ok, msg):
    if not ok:
        raise ValueError(msg)


def team(c, obj):
    t = c.execute(select(teams).where(teams.c.espn == int(obj["id"]))).one()
    check(t.code == canonical(obj.get("abbreviation", t.code)), "team conflict")
    return t.id


def scores(t):
    values = t["linescores"]
    check(
        [v["period"] for v in values] == list(range(1, len(values) + 1)),
        "period sequence",
    )
    points = [v["value"] for v in values]
    check(
        all(v >= 0 and int(v) == v for v in points) and sum(points) == int(t["score"]),
        "period totals",
    )
    return list(map(int, points))


def newer(c, t, game, at):
    previous = c.scalar(
        select(sources.c.retrieved)
        .join(t, t.c.source == sources.c.id)
        .where((t.c.id if t is games else t.c.game) == game)
    )
    check(not previous or previous <= at, "older snapshot")


def event(c, e, key, src, at):
    stage = {2: "regular", 3: "playoffs", 5: "play-in"}.get(e["season"]["type"])
    if not stage:
        return
    comp = e["competitions"][0]
    if any("all-star" in n.get("headline", "").lower() for n in comp.get("notes", [])):
        return
    if any(
        any(
            label in n.get("headline", "").lower()
            for label in ("cup", "in-season tournament")
        )
        and "championship" in n.get("headline", "").lower()
        for n in comp.get("notes", [])
    ):
        stage = "cup-final"
    gid = e["id"]
    newer(c, games, gid, at)
    tip = datetime.fromisoformat(e["date"])
    check(tip.tzinfo is not None, "naive tip")
    status = e["status"]["type"]["name"]
    final = status == "STATUS_FINAL"
    check(
        final
        or status
        in (
            "STATUS_SCHEDULED",
            "STATUS_IN_PROGRESS",
            "STATUS_HALFTIME",
            "STATUS_END_PERIOD",
            "STATUS_POSTPONED",
            "STATUS_DELAYED",
            "STATUS_CANCELED",
            "STATUS_SUSPENDED",
        ),
        status,
    )
    sides = {t["homeAway"]: t for t in comp["competitors"]}
    h, a = sides["home"], sides["away"]
    home, away = team(c, h["team"]), team(c, a["team"])
    check(home != away, "same team")
    old = c.execute(select(games).where(games.c.id == gid)).first()
    if old:
        check(
            (home, away) == (old.home, old.away) and (final or old.hp is None),
            "identity/status regression",
        )
    hp = ap = None
    if final:
        x, y = scores(h), scores(a)
        check(
            len(x) == len(y) == e["status"]["period"] and len(x) >= 4, "missing period"
        )
        check(
            all(sum(x[:i]) == sum(y[:i]) for i in range(4, len(x)))
            and sum(x) != sum(y),
            "invalid overtime",
        )
        hp, ap = sum(x), sum(y)
    put(
        c,
        games,
        id=gid,
        home=home,
        away=away,
        tip=tip.astimezone(UTC).isoformat(),
        day=key,
        season=e["season"]["year"],
        stage=stage,
        status=status,
        hp=hp,
        ap=ap,
        source=src,
    )
    location(c, e)
    put(c, history, game=gid, source=src, status=status)
    if e["status"]["type"].get("state") == "in":
        put(
            c,
            observations,
            source=src,
            item=gid,
            kind="live",
            payload={
                "period": e["status"]["period"],
                "clock": e["status"].get("displayClock"),
                **{
                    role: {
                        k: side.get(k) for k in ("score", "linescores", "statistics")
                    }
                    for role, side in sides.items()
                },
            },
        )
    if final:
        observed = datetime.fromisoformat(at)
        if (old and old.hp is None) or (
            not old and abs((observed - tip).total_seconds()) < 172800
        ):
            from .planner import postgame

            postgame(c, gid, observed)
        c.execute(periods.delete().where(periods.c.game == gid))
        for i, (p, q) in enumerate(zip(x, y), 1):
            put(c, periods, game=gid, period=i, home=p, away=q)
        if old and (old.hp, old.ap) != (hp, ap):
            if old.hp is not None:
                put(c, jobs, key="g" + gid, status="pending", updated=now(), error=None)
            for table in (lines, boxes, plays):
                c.execute(table.delete().where(table.c.game == gid))


class ShootingConflict(ValueError):
    pass


def validate_shooting(stats, expected):
    values = {s["name"]: s["displayValue"] for s in stats}
    made = []
    for key in ("fieldGoals", "threePointFieldGoals", "freeThrows"):
        hits, attempts = map(int, values[f"{key}Made-{key}Attempted"].split("-"))
        check(0 <= hits <= attempts, "invalid shooting line")
        pct = values.get(key[:-1] + "Pct")
        if pct is not None and attempts:
            rate = float(pct.strip("%"))
            check(
                0 <= rate <= 100 and abs(rate - 100 * hits / attempts) <= 1,
                "invalid shooting percentage",
            )
        made.append(hits)
    fg, three, ft = made
    check(three <= fg, "more threes than field goals")
    if 2 * fg + three + ft != expected:
        raise ShootingConflict("team points")


def derive_shooting(side, expected):
    """Recover only additive shooting counts when the provider aggregate conflicts."""
    group = side["statistics"][0]
    totals = {
        f"{key}Made-{key}Attempted": [0, 0]
        for key in ("fieldGoals", "threePointFieldGoals", "freeThrows")
    }
    for athlete in group["athletes"]:
        if athlete["didNotPlay"]:
            continue
        row = dict(zip(group["keys"], athlete["stats"], strict=True))
        validate_shooting(
            [{"name": k, "displayValue": row[k]} for k in totals], int(row["points"])
        )
        for key, counts in totals.items():
            made, attempted = map(int, row[key].split("-"))
            counts[0] += made
            counts[1] += attempted
    result = [
        {
            "name": k,
            "displayValue": f"{made}-{attempted}",
            "origin": "derived_from_player_lines",
            "reason": "Provider team shooting conflicts with final score",
        }
        for k, (made, attempted) in totals.items()
    ]
    validate_shooting(result, expected)
    return result


def summary(c, d, gid, src, at):
    newer(c, boxes, gid, at)
    g = c.execute(select(games).where(games.c.id == gid)).one()
    expected = {g.home: g.hp, g.away: g.ap}
    check(d["header"]["id"] == gid and g.hp is not None, "wrong game")
    check(
        {
            team(c, t["team"]): int(t["score"])
            for t in d["header"]["competitions"][0]["competitors"]
        }
        == expected,
        "summary totals",
    )
    length = c.scalar(
        select(periods.c.period)
        .where(periods.c.game == gid)
        .order_by(periods.c.period.desc())
        .limit(1)
    )
    duration = 48 + 5 * (length - 4)
    for table, field in ((boxes, "teams"), (lines, "players")):
        c.execute(table.delete().where(table.c.game == gid))
        seen = set()
        for side in d["boxscore"][field]:
            tid = team(c, side["team"])
            check(tid in expected and tid not in seen, "box team")
            seen.add(tid)
            stats = side["statistics"]
            check(stats, "empty box")
            if table is boxes:
                try:
                    validate_shooting(stats, expected[tid])
                except ShootingConflict:
                    player_side = next(
                        s for s in d["boxscore"]["players"] if team(c, s["team"]) == tid
                    )
                    stats = derive_shooting(player_side, expected[tid])
                    put(
                        c,
                        issues,
                        source=src,
                        item=f"{gid}/{tid}",
                        error="Team shooting conflict. Only derived shooting counts retained.",
                    )
                put(c, boxes, game=gid, team=tid, stats=stats, source=src)
                continue
            points = 0
            minutes = []
            unknown_minutes = 0
            for p in stats[0]["athletes"]:
                athlete = p["athlete"]
                pid = athlete["id"]
                put(c, players, id=pid, name=athlete["displayName"])
                row = None
                if not p["didNotPlay"]:
                    row = dict(zip(stats[0]["keys"], p["stats"], strict=True))
                    points += int(row["points"])
                    check(int(row["points"]) >= 0, "negative player points")
                    if row.get("minutes") in (None, "--", ""):
                        row["minutes"] = None
                        row["minutes_missing_reason"] = "Not reported by provider"
                        unknown_minutes += 1
                    else:
                        minute = int(row["minutes"])
                        check(0 <= minute <= duration, "player minute range")
                        minutes.append(minute)
                c.execute(
                    lines.insert().values(
                        game=gid,
                        team=tid,
                        player=pid,
                        stats=row,
                        dnp=p["didNotPlay"],
                        starter=p.get("starter"),
                        source=src,
                    )
                )
            # Unknown entries can cover at most one game duration each.
            deficit = duration * 5 - sum(minutes)
            check(
                -len(minutes) <= deficit <= unknown_minutes * duration + len(minutes),
                "player minutes",
            )
            check(points == expected[tid], "player points")
        check(seen == set(expected), "missing team")

    events = d.get("plays") or []
    if not events or (events[-1].get("homeScore"), events[-1].get("awayScore")) != (
        g.hp,
        g.ap,
    ):
        check(
            not c.scalar(select(plays.c.event).where(plays.c.game == gid).limit(1)),
            "incomplete play log would replace previous log",
        )
        put(c, issues, source=src, item=gid, error="Play log unavailable or incomplete")
    play_log(c, gid, d, src)


def project(c, path):
    raw = path.read_bytes()
    src = hashlib.sha256(raw).hexdigest()
    check(path.stem.endswith(src), "checksum")
    key = path.parent.name
    doc = json.loads(raw)
    at = doc["at"]
    exists = c.scalar(select(sources.c.id).where(sources.c.id == src))
    if exists:
        state = c.execute(select(jobs).where(jobs.c.key == key)).first()
        if state and state.status == "done":
            return
        if (
            state
            and state.status == "failed"
            and not c.scalar(select(issues.c.item).where(issues.c.source == src))
        ):
            # A failed network refresh must not be cleared by replaying a prior success.
            return
    if not exists:
        put(
            c,
            sources,
            id=src,
            url=doc["url"],
            retrieved=at,
            path=str(path),
            inserted=now(),
        )
    d = doc["payload"]
    if key.startswith(("preview-", "roster-")) or key == "injuries":
        observe(c, key, d, src)
        put(c, jobs, key=key, status="done", updated=now(), error=None)
        return
    failures = []
    seen = set()
    for e in [d] if key.startswith("g") else d["events"]:
        item = key[1:] if key.startswith("g") else e["id"]
        try:
            with c.begin_nested():
                check(item not in seen, "duplicate")
                seen.add(item)
                if key.startswith("g"):
                    summary(c, e, item, src, at)
                else:
                    event(c, e, key, src, at)
        except Exception as exc:  # noqa: BLE001 - isolate and record each rejected event
            msg = str(exc)[:250]
            failures.append(msg)
            put(c, issues, source=src, item=item, error=msg)
    put(
        c,
        jobs,
        key=key,
        status="failed" if failures else "done",
        updated=now(),
        error="; ".join(failures) or None,
    )


def observe(c, key, d, src):
    kind, _, item = key.partition("-")
    if kind == "roster":
        check(
            d.get("status") == "success" and str(d["team"]["id"]) == item,
            "roster identity",
        )
        athletes = d["athletes"]
        check(
            athletes and len({p["id"] for p in athletes}) == len(athletes),
            "empty or duplicate roster",
        )
        payload = [
            {
                k: p.get(k)
                for k in (
                    "id",
                    "displayName",
                    "jersey",
                    "position",
                    "status",
                    "headshot",
                )
            }
            for p in athletes
        ]
    elif kind == "injuries":
        check(
            d.get("status") == "success" and isinstance(d["injuries"], list),
            "injury response",
        )
        item = "league"
        payload = d["injuries"]
    else:
        check(d["header"]["id"] == item, "preview identity")
        payload = {"injuries": d.get("injuries"), "starters": None}
        starters = [
            {
                "team": side["team"]["id"],
                "players": [
                    p["athlete"]["id"]
                    for block in side.get("statistics", [])
                    for p in block.get("athletes", [])
                    if p.get("starter") is True
                ],
            }
            for side in (d.get("boxscore") or {}).get("players", [])
        ]
        if len(starters) == 2 and all(len(set(s["players"])) == 5 for s in starters):
            payload["starters"] = starters
    put(c, observations, source=src, item=item, kind=kind, payload=payload)
