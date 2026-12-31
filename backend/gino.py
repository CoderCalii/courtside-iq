"""Gino builds descriptive reports. This module has no scoring model."""

from datetime import UTC, datetime

from fastapi.encoders import jsonable_encoder
from sqlalchemy import select

from .db import context, observations, sources, venues
from .profiles import team_injuries
from .reports import compare
from .scouting import Season, day


def describe(s, home, away, window, fixture=None):
    r = compare(s, home, away, window, day(fixture.day) if fixture else None)
    c = s.c
    h, a = r["home"], r["away"]
    warnings = []
    if not fixture:
        warnings.append(
            "Injury reports describe current availability, regardless of the season selected."
        )
    insights = []
    current = not fixture or (
        fixture.status == "STATUS_SCHEDULED"
        and fixture.tip > datetime.now(UTC).isoformat()
    )
    for side in (h, a):
        t = side["team"]
        code = t["code"]
        if fixture and current:
            side["current_injuries"] = team_injuries(c, t)
        if not current:
            side.pop("current_injuries", None)
        if current:
            injury = side["current_injuries"]
            if not injury["report"] or injury["report"]["stale"]:
                warnings.append(f"{code} injury feed is unavailable or stale.")
            if not injury["entries"]:
                warnings.append(
                    f"{code} has no listed injuries. Availability is unconfirmed."
                )
        n = side["record"]["n"]
        if n < window:
            warnings.append(
                f"{code} has {n} eligible games in the requested {window}-game window."
            )
        if side["efficiency"]["n"] < n:
            warnings.append(f"{code} has incomplete efficiency data.")
        if side["rotation"]["n"] < n:
            warnings.append(f"{code} has incomplete starter records.")
        if side["derived_shooting_games"]:
            warnings.append(f"{code} sample includes derived team shooting.")
        if n:
            dates = side["games"]
            side["range"] = [dates[-1]["date"], dates[0]["date"]]
            side["sources"] = [g["source"] for g in dates]
            snapshots = list(
                c.scalars(
                    select(sources.c.retrieved).where(sources.c.id.in_(side["sources"]))
                )
            )
            side["latest_score_receipt"] = max(snapshots, default=None)

    def note(name, x, y, n, m, lower=False):
        if x is None or y is None:
            return
        gap = x - y
        leader = (
            None
            if abs(gap) < 0.05
            else (h if (gap < 0) == lower else a)["team"]["code"]
        )
        insights.append(
            {
                "measure": name,
                "home": x,
                "away": y,
                "difference": gap,
                "higher_performance": leader,
                "home_n": n,
                "away_n": m,
                "lower_is_better": lower,
            }
        )

    for section, key, title, lower in [
        ("record", "margin", "Average margin", False),
        ("efficiency", "offensive_rating", "Offensive rating", False),
        ("efficiency", "defensive_rating", "Defensive rating", True),
        ("rotation", "bench_points", "Bench points", False),
    ]:
        x, y = h[section], a[section]
        note(title, x.get(key), y.get(key), x["n"], y["n"], lower)
    for x, y in zip(h["quarters"], a["quarters"], strict=True):
        note(
            "Q" + str(x["period"]) + " margin",
            x.get("margin"),
            y.get("margin"),
            x["n"],
            y["n"],
        )
    if not insights:
        warnings.append("Insufficient comparable results for this stage.")
    info = None
    if fixture:
        info = {
            "id": fixture.id,
            "tip": fixture.tip,
            "source": fixture.source,
            "venue": c.scalar(
                select(venues.c.name).join(context).where(context.c.game == fixture.id)
            ),
            "retrieved": c.scalar(
                select(sources.c.retrieved).where(sources.c.id == fixture.source)
            ),
        }
        preview = c.execute(
            select(observations, sources.c.retrieved)
            .join(sources)
            .where(
                observations.c.kind == "preview",
                observations.c.item == fixture.id,
                sources.c.retrieved < fixture.tip,
            )
            .order_by(sources.c.retrieved.desc())
            .limit(1)
        ).first()
        if preview and current and preview.payload.get("starters"):
            info["reported_starters"] = {
                "source": preview.source,
                "retrieved": preview.retrieved,
                "teams": preview.payload["starters"],
            }
        if not current:
            warnings.append(
                "Reconstructed from earlier games. Later revisions may be present."
            )
    if not info or "reported_starters" not in info:
        warnings.append("No verified pregame starting fives in this report.")
    r.update(
        season=s.season,
        stage=s.stage,
        fixture=info,
        insights=insights,
        warnings=warnings,
        created=datetime.now(UTC).isoformat(),
        validated_probabilities=None,
        projected_score=None,
        validation="WITHHELD",
        window=window,
        uncertainty="Observed differences can reflect opponent mix and sample size. No market has passed all promotion checks.",
    )
    return jsonable_encoder(r)


def game_report(c, g, window=10):
    return describe(Season(c, g.season, g.stage, g.tip), g.home, g.away, window, g)
