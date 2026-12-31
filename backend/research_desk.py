"""Small, auditable question grammar over local box scores and team results."""

import operator
import re
from collections import defaultdict
from statistics import mean

from fastapi import APIRouter, Query
from sqlalchemy import select

from .db import lines, players
from .metrics import number
from .reports import Stage, database
from .scouting import Season

router = APIRouter(prefix="/api/v1", tags=["Research"])
LABELS = {
    "margin": "Average margin",
    "scored": "Points scored per game",
    "allowed": "Points allowed per game",
    "rate": "Win rate",
    "wins": "Wins",
    "record": "Record",
    "points": "Points per appearance",
    "rebounds": "Rebounds per appearance",
    "assists": "Assists per appearance",
    "blocks": "Blocks per appearance",
    "steals": "Steals per appearance",
    "turnovers": "Turnovers per appearance",
}
PLAYER = {"points", "rebounds", "assists", "blocks", "steals", "turnovers"}


def parse(question, teams):
    # Preserve comparison semantics before stripping punctuation.
    raw = question.lower()
    for symbol, phrase in (
        (">=", "at least"),
        ("<=", "at most"),
        ("≥", "at least"),
        ("≤", "at most"),
        (">", "over"),
        ("<", "under"),
    ):
        raw = raw.replace(symbol, " " + phrase + " ")
    raw = re.sub(r"\b(\d+)\s*\+(?=\s*days?\b)", r"at least \1 ", raw)
    if re.search(r"[+=]|\d\s*[-–]\s*\d+\s*days?|[-−]\d+\s*days?", raw):
        raise ValueError(
            "Use a single rest comparison, such as 'at least 2 days rest'."
        )
    text = re.sub(r"[^a-z0-9]+", " ", raw).strip()
    if re.search(
        r"\b(predict\w*|forecast\w*|will|tomorrow|odds|bet\w*|tonight|project\w*)\b",
        text,
    ):
        raise ValueError(
            "Only completed games are available. Try ‘Which teams have the best fourth-quarter margins?’"
        )
    if re.search(
        r"\b(19|20)\d\d\b|\b(playoffs?|regular season|play in|cup final|last season)\b",
        text,
    ):
        raise ValueError(
            "Choose the season and stage above, then remove them from the question."
        )
    text = re.sub(
        r"\b(one|two|three|four|five|six|seven|eight|nine|ten)\b",
        lambda m: str(
            [
                "zero",
                "one",
                "two",
                "three",
                "four",
                "five",
                "six",
                "seven",
                "eight",
                "nine",
                "ten",
            ].index(m[0])
        ),
        text,
    )
    text = re.sub(r"\b(off|after) a back to back\b", "after back to back", text)
    comparisons = {
        "over": ">",
        "more than": ">",
        "under": "<",
        "less than": "<",
        "fewer than": "<",
        "at least": ">=",
        "at most": "<=",
        "exactly": "=",
    }
    rule = re.search(
        r"\b(" + "|".join(comparisons) + r") (\d+) days? (?:of )?(?:rest|off)\b", text
    )
    rest_op = "="
    if rule:
        rest_op = comparisons[rule[1]]
        text = text[: rule.start()] + text[rule.start(2) :]
    if re.search(
        r"\b(over|under|more than|less than|at least|at most) \d+ days?\b", text
    ):
        raise ValueError("Choose a single rest comparison.")
    if (
        re.search(r"\bwho\b", text)
        and re.search(r"\bpoints?\b", text)
        and not re.search(r"\b(teams?|players?|scorers?)\b", text)
    ):
        raise ValueError(
            "Choose players or teams. Try 'Top 5 players by points per game' or 'Top 5 teams by points per game'."
        )
    aliases = defaultdict(set)
    for tid, t in teams.items():
        name = t["name"].lower()
        city, _, club = name.rpartition(" ")
        if name.endswith("trail blazers"):
            city, club = "portland", "trail blazers"
            aliases["blazers"].add(tid)
        for alias in (name, city, club, t["code"].lower()):
            if alias:
                aliases[alias].add(tid)
    ids = []

    def identify(match):
        alias = match[0]
        if alias == "was" and not re.search(r"\bWAS\b", question):
            return alias
        if len(aliases[alias]) != 1:
            raise ValueError(
                "Name the team or use its three-letter code to resolve the city."
            )
        ids.append(next(iter(aliases[alias])))
        return " club "

    pattern = (
        r"\b(?:"
        + "|".join(re.escape(k) for k in sorted(aliases, key=len, reverse=True))
        + r")\b"
    )
    text = " ".join(re.sub(pattern, identify, text).split())
    text = re.sub(r"\b(against|versus|vs) the club\b", r"\1 club", text)
    if len(ids) > 2 or len(set(ids)) != len(ids):
        raise ValueError("Choose up to two different teams.")
    opponent = None
    if re.search(r"\b(against|vs|versus) club\b", text) and not re.search(
        r"\bcompare\b", text
    ):
        if len(ids) != 2:
            raise ValueError("Name two teams for a head-to-head question.")
        opponent = ids.pop()
        text = re.sub(r"\b(against|vs|versus) club\b", "", text)

    def take(pattern):
        nonlocal text
        matches = re.findall(r"\b(?:" + pattern + r")\b", text)
        text = re.sub(r"\b(?:" + pattern + r")\b", " ", text)
        if len(matches) > 1:
            raise ValueError("Use one value for each filter.")
        return matches[0] if matches else None

    window = int(take(r"(?:last|past|latest|recent) (\d+)") or 100)
    top = int(take(r"top (\d+)") or 10)
    minimum = take(r"(?:at least|minimum|min) (\d+)")
    quarter = take(r"q[1-4]|(?:first|second|third|fourth|1st|2nd|3rd|4th) quarters?")
    q = 0
    if quarter:
        q = (
            int(quarter[1])
            if quarter.startswith("q")
            else next(
                i
                for i, name in enumerate(["first", "second", "third", "fourth"], 1)
                if quarter.startswith((str(i), name))
            )
        )
    venue = take("home|road|away")
    rest = take("back to backs?|b2b|consecutive (?:days|nights)|no rest|zero days off")
    days = take(r"(\d+) days? (?:of )?(?:rest|off)")
    if days and rest:
        raise ValueError("Choose either consecutive games or a single rest filter.")
    b2b = bool(rest)
    direction = take(
        "worst|lowest|fewest|least|smallest|best|highest|most|strongest|largest"
    )
    player = bool(take("players?|scorers?"))
    defense = take("allows?|allowed|concedes?|conceded|give up|gave up")
    metric = take(
        "points against|points scored|point differentials?|point margins?|margins?|win rates?|win percentage|records?|wins?|points|scoring|ppg|rebounds?|assists?|steals?|blocks?|turnovers?"
    )
    if not metric and player and "scorer" in question.lower():
        metric = "points"
    if not metric:
        raise ValueError(
            "Ask for margin, points scored or allowed, record, win rate, or a player stat such as assists."
        )
    if metric.startswith(("rebound", "assist", "steal", "block", "turnover")):
        metric = metric.rstrip("s") + "s"
        player = True
    elif metric in ("points", "points scored", "ppg", "scoring"):
        metric = "points" if player else "scored"
    elif metric.startswith("points"):
        metric = "allowed"
    elif metric.startswith("win "):
        metric = "rate"
    elif metric.startswith("win"):
        metric = "wins"
    elif metric.startswith("record"):
        metric = "record"
    else:
        metric = "margin"
    if defense:
        if metric != "scored":
            raise ValueError("Use points allowed for team defense.")
        metric = "allowed"
    if player and metric in PLAYER and re.search(r"\bteams?\b", text):
        raise ValueError(
            "Ask for player leaders in that statistic, or use team points, margin or record."
        )
    if player and (metric not in PLAYER or q):
        raise ValueError(
            "Player rankings support full-game points, assists, rebounds, steals, blocks or turnovers."
        )
    minimum = int(minimum or (1 if ids and not player else min(3, window)))
    if not 1 <= window <= 100 or not 1 <= minimum <= window or not 1 <= top <= 30:
        raise ValueError(
            "Use 1–100 games, a minimum within the window, and a top count from 1 to 30."
        )
    allowed = {
        "score",
        "scores",
        "scored",
        "league",
        "nba",
        "club",
        "compare",
        "and",
        "vs",
        "against",
        "versus",
        "between",
        "show",
        "give",
        "me",
        "list",
        "rank",
        "find",
        "tell",
        "which",
        "what",
        "who",
        "where",
        "is",
        "are",
        "does",
        "do",
        "did",
        "was",
        "were",
        "have",
        "has",
        "had",
        "the",
        "a",
        "an",
        "s",
        "team",
        "teams",
        "at",
        "in",
        "on",
        "of",
        "for",
        "with",
        "their",
        "per",
        "game",
        "games",
        "appearances",
        "full",
        "average",
        "avg",
        "when",
        "playing",
        "played",
        "play",
        "during",
        "over",
        "from",
        "this",
        "season",
        "by",
        "leaders",
        "lead",
        "leads",
        "leading",
        "among",
        "how",
        "many",
        "get",
        "please",
        "to",
    }
    unknown = [word for word in text.split() if word not in allowed]
    if unknown:
        raise ValueError(
            "I could not apply “"
            + " ".join(unknown)
            + "”. Try a team, venue, quarter, rest or last-N filter."
        )
    lower = (
        direction in ("lowest", "fewest", "least", "smallest")
        or (direction == "worst" and metric not in ("allowed", "turnovers"))
        or (
            direction not in ("worst", "highest", "largest", "most")
            and metric in ("allowed", "turnovers")
        )
    )
    return {
        "teams": ids,
        "opponent": opponent,
        "metric": metric,
        "label": LABELS[metric],
        "quarter": q,
        "player": player,
        "window": window,
        "minimum": minimum,
        "top": top,
        "venue": "away" if venue == "road" else venue or "all",
        "b2b": b2b,
        "rest": int(days) if days else None,
        "rest_op": rest_op,
        "lower": lower,
    }


def answer(s, plan):
    samples = defaultdict(list)
    metric = plan["metric"]
    for tid in plan["teams"] or s.teams:
        compare = plan.get("rest_op", "=")
        gs = s.sample(
            tid,
            plan["window"] if compare == "=" else None,
            venue=plan["venue"],
            opponent=plan["opponent"],
            rest=plan["rest"] if compare == "=" else None,
            b2b=True if plan["b2b"] else None,
        )
        if compare != "=":
            operation = {
                ">": operator.gt,
                "<": operator.lt,
                ">=": operator.ge,
                "<=": operator.le,
            }[compare]
            gs = [
                g
                for g in gs
                if g["rest"] is not None and operation(g["rest"], plan["rest"])
            ][: plan["window"]]
        for g in gs:
            pair = (
                g["quarters"].get(plan["quarter"])
                if plan["quarter"]
                else (g["score"], g["against"])
            )
            if pair is None:
                continue
            a, b = pair
            samples[tid].append(
                {
                    "game": g["id"],
                    "date": g["date"].isoformat(),
                    "opponent": g["opponent"],
                    "venue": g["venue"],
                    "rest": g["rest"],
                    "score": a,
                    "against": b,
                }
            )
    groups = {}
    if plan["player"]:
        wanted = {(tid, g["game"]): g for tid, gs in samples.items() for g in gs}
        groups = defaultdict(list)
        query = (
            select(lines, players.c.name)
            .join(players)
            .where(lines.c.dnp.is_(False), lines.c.game.in_({k[1] for k in wanted}))
        )
        for p in s.c.execute(query):
            g = wanted.get((p.team, p.game))
            v = number((p.stats or {}).get(metric))
            if g and v is not None:
                groups[p.team, p.player, p.name].append({**g, "value": v})
    else:
        groups = {(tid, None, None): gs for tid, gs in samples.items()}
    rows = []
    for (tid, pid, name), gs in groups.items():
        if len(gs) < plan["minimum"]:
            continue
        wins = sum(g["score"] > g["against"] for g in gs)
        losses = sum(g["score"] < g["against"] for g in gs)
        if not pid:
            for g in gs:
                a, b = g["score"], g["against"]
                g["value"] = {"margin": a - b, "scored": a, "allowed": b}.get(
                    metric, int(a > b)
                )
        value = wins if metric == "wins" else mean(g["value"] for g in gs)
        rows.append(
            {
                "team": tid,
                "player": pid,
                "name": name or s.teams[tid]["name"],
                "value": value,
                "n": len(gs),
                "record": [wins, losses, len(gs) - wins - losses],
                "games": sorted(gs, key=lambda g: g["date"], reverse=True),
            }
        )
    rows.sort(
        key=lambda x: (x["value"] * (1 if plan["lower"] else -1), -x["n"], x["name"])
    )
    for i, row in enumerate(rows):
        row["rank"] = (
            rows[i - 1]["rank"] if i and row["value"] == rows[i - 1]["value"] else i + 1
        )
    return {"plan": plan, "qualified": len(rows), "rows": rows[: plan["top"]]}


@router.get("/research/ask")
def ask(
    season: int, q: str = Query(min_length=1, max_length=200), stage: Stage = "regular"
):
    with database() as c:
        scope = Season(c, season, stage)
        try:
            plan = parse(q, scope.teams)
        except ValueError as exc:
            return {"clarification": str(exc)}
        return answer(scope, plan)
