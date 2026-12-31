import os

import sqlalchemy as sa
from nba_api.stats.static.teams import get_teams
from sqlalchemy.dialects import postgresql, sqlite


def database_url():
    if os.getenv("NBA_DEPLOYED") == "1":
        return sa.URL.create(
            "postgresql+psycopg",
            username="desk",
            password=os.environ["DESK_PASSWORD"],
            host="db",
            database="desk",
            query={"connect_timeout": "5"},
        )
    return os.getenv("DATABASE_URL", "sqlite:///desk.db")


engine = sa.create_engine(database_url(), pool_pre_ping=True)
if engine.name == "sqlite":

    @sa.event.listens_for(engine, "connect")
    def config(db, _):
        for option in ("foreign_keys=ON", "busy_timeout=15000", "journal_mode=WAL"):
            db.execute("pragma " + option)


meta = sa.MetaData()


def table(label, keys, **fields):
    cols = []
    for k, t in fields.items():
        nullable = k.endswith("_")
        k = k.rstrip("_")
        args = [sa.ForeignKey(t)] if isinstance(t, str) else [t]
        cols.append(
            sa.Column(k, *args, primary_key=k in keys.split(), nullable=nullable)
        )
    return sa.Table(label, meta, *cols)


I, S, J = sa.Integer, sa.String, sa.JSON
teams = table("teams", "id", id=I, espn=I, code=S, name=S, division=S, conference=S)
sa.Index("team_provider", teams.c.espn, unique=True)
sources = table("source_records", "id", id=S, url=S, retrieved=S, path=S, inserted=S)
src = "source_records.id"
games = table(
    "games",
    "id",
    id=S,
    season=I,
    stage=S,
    day=S,
    tip=S,
    home="teams.id",
    away="teams.id",
    status=S,
    hp_=I,
    ap_=I,
    source=src,
)
sa.Index("schedule", games.c.day, games.c.stage)
periods = table(
    "quarter_scores", "game period", game="games.id", period=I, home=I, away=I
)
history = table(
    "game_status_history", "game source", game="games.id", source=src, status=S
)
players = table("players", "id", id=S, name=S)
boxes = table(
    "team_game_stats",
    "game team",
    game="games.id",
    team="teams.id",
    stats=J,
    source=src,
)
lines = table(
    "player_game_stats",
    "game player",
    game="games.id",
    player="players.id",
    team="teams.id",
    starter_=sa.Boolean,
    dnp_=sa.Boolean,
    stats_=J,
    source=src,
)
jobs = table("sync_jobs", "key", key=S, status=S, updated=S, error_=S)
issues = table("data_quality_issues", "source item", source=src, item=S, error=S)
codes = [
    "ATL",
    "BOS",
    "NOP",
    "CHI",
    "CLE",
    "DAL",
    "DEN",
    "DET",
    "GSW",
    "HOU",
    "IND",
    "LAC",
    "LAL",
    "MIA",
    "MIL",
    "MIN",
    "BKN",
    "NYK",
    "ORL",
    "PHI",
    "PHX",
    "POR",
    "SAC",
    "SAS",
    "OKC",
    "UTA",
    "WAS",
    "TOR",
    "MEM",
    "CHA",
]
aliases = dict(
    zip(
        ["NO", "GS", "NY", "SA", "UTAH", "WSH"],
        ["NOP", "GSW", "NYK", "SAS", "UTA", "WAS"],
    )
)
groups = {
    "Atlantic": "BOS BKN NYK PHI TOR",
    "Central": "CHI CLE DET IND MIL",
    "Southeast": "ATL CHA MIA ORL WAS",
    "Northwest": "DEN MIN OKC POR UTA",
    "Pacific": "GSW LAC LAL PHX SAC",
    "Southwest": "DAL HOU MEM NOP SAS",
}


def canonical(code):
    code = code.upper()
    return aliases.get(code, code)


def put(c, t, **row):
    insert = sqlite.insert if c.dialect.name == "sqlite" else postgresql.insert
    stmt = insert(t).values(**row)
    changes = {k: v for k, v in row.items() if k not in t.primary_key.columns}
    if not changes:
        c.execute(stmt.on_conflict_do_nothing())
        return
    c.execute(
        stmt.on_conflict_do_update(index_elements=list(t.primary_key), set_=changes)
    )


def seed(c):
    for team in get_teams():
        a = team["abbreviation"]
        d = next(d for d, v in groups.items() if a in v.split())
        put(
            c,
            teams,
            id=team["id"],
            espn=codes.index(a) + 1,
            code=a,
            name=team["full_name"],
            division=d,
            conference="East" if list(groups).index(d) < 3 else "West",
        )


providers = table("data_providers", "id", id=S, name=S)
seasons = table("seasons", "year", year=I)
venues = table("venues", "id", id=S, name=S)
context = table(
    "game_context",
    "game",
    game="games.id",
    provider="data_providers.id",
    season="seasons.year",
    venue_="venues.id",
)
plays = table(
    "play_by_play_events",
    "game event",
    game="games.id",
    event=S,
    sequence=I,
    period=I,
    clock=S,
    wallclock_=S,
    description_=S,
    home_=I,
    away_=I,
    source=src,
)

tasks = table(
    "update_tasks",
    "id",
    id=S,
    target=S,
    due=S,
    state=S,
    attempts=I,
    updated=S,
    error_=S,
)
sa.Index("task_due", tasks.c.state, tasks.c.due)
checkpoints = table("ingestion_checkpoints", "id", id=S, value=S, updated=S)
observations = table(
    "feed_observations", "source item", source=src, item=S, kind=S, payload=J
)
sa.Index("observed_item", observations.c.kind, observations.c.item)

# Separate retrospective replay from prospective prediction ledgers.
runs = table("backtest_runs", "id", id=S, created=S, dataset=S, config=J)
run_fk = "backtest_runs.id"
models = table("model_versions", "id", id=S, run=run_fk, market=S, fold=S, artifact=J)
features = table(
    "feature_snapshots",
    "run game",
    run=run_fk,
    game="games.id",
    cutoff=S,
    available_=S,
    inputs=J,
    provenance=J,
)
forecasts = table(
    "backtest_predictions",
    "version game",
    version="model_versions.id",
    game="games.id",
    cutoff=S,
    distribution=J,
    actual=S,
)
evaluations = table(
    "model_evaluations", "run market split", run=run_fk, market=S, split=S, metrics=J
)

# Prospective, append-only. Issuance and subsequent results are separate.
batches = table(
    "prediction_batches",
    "id",
    id=S,
    game="games.id",
    tip=S,
    issued=S,
    run=run_fk,
    home="teams.id",
    away="teams.id",
    source=src,
    evidence=J,
    report=J,
)
sa.Index("unique_scheduled_model_batch", batches.c.game, batches.c.tip, unique=True)
predictions = table(
    "predictions",
    "batch market",
    batch="prediction_batches.id",
    market=S,
    version="model_versions.id",
    distribution=J,
)
outcomes = table(
    "prediction_outcomes",
    "batch revision",
    batch="prediction_batches.id",
    revision=I,
    graded=S,
    source=src,
    scores=J,
    actual=J,
)
