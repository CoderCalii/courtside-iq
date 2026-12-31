"""Synthetic games only. Each test uses its own ephemeral database and raw folder."""

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from tenacity import wait_none

from backend import api, db, sync
from backend.provider import ESPN


def test_home_and_icon():
    client = TestClient(api.app)
    page = client.get("/")
    assert page.status_code == 200
    assert "NBA Intelligence Desk" in page.text and 'href="/docs"' in page.text
    icon = client.get("/favicon.ico")
    assert icon.status_code == 200 and icon.headers["content-type"] == "image/svg+xml"


class Fixture:
    def __init__(self):
        self.home = [25, 24, 26, 25, 12]
        self.away = [25, 25, 25, 25, 10]
        self.status = "STATUS_FINAL"
        self.calls = 0

    def url(self, key):
        return "fixture://" + key

    def fetch(self, key):
        self.calls += 1

        def side(role, i, code, values):
            return {
                "team": {"id": i, "abbreviation": code},
                "homeAway": role,
                "score": str(sum(values)),
                "linescores": [
                    {"period": j, "value": v} for j, v in enumerate(values, 1)
                ],
            }

        return {
            "events": [
                {
                    "id": key,
                    "date": "2025-01-01T00:00Z",
                    "season": {"year": 2025, "type": 2},
                    "status": {"type": {"name": self.status}, "period": len(self.home)},
                    "competitions": [
                        {
                            "competitors": [
                                side("home", 27, "WSH", self.home),
                                side("away", 29, "MEM", self.away),
                            ]
                        }
                    ],
                }
            ]
        }


@pytest.fixture
def feed(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    from sqlalchemy.pool import StaticPool

    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    db.meta.create_all(engine)
    for mod in (api, sync):
        monkeypatch.setattr(mod, "engine", engine)
    with engine.begin() as c:
        db.seed(c)
        db.seed(c)
    return Fixture()


def test_mapping(feed):
    assert len(api.league()) == 30
    assert db.canonical("gs") == "GSW"
    assert {t["espn"]: t["code"] for t in api.league()} == dict(enumerate(db.codes, 1))


def test_resume(feed):
    assert sync.run(feed, ["20250101"]) == 0
    assert sync.run(feed, ["20250101", "20250103"]) == 0
    assert feed.calls == 2 and api.health()["games"] == 2
    assert api.health()["periods"] == 10
    assert api.rest_days("20250103", "20250101") == 1


def test_ot_quarters_api(feed):
    sync.run(feed, ["20250101", "20250103"])
    client = TestClient(api.app)
    tid = api.game("20250101")["home"]
    path = f"/api/v1/teams/{tid}?season=2025"
    report = client.get(path + "&venue=home&window=1").json()
    assert report["n"] == 1 and report["metrics"]["scored"] == 112
    assert report["quarters"][0]["ties"] == 1 and report["quarters"][3]["scored"] == 25
    assert client.get(path + "&venue=away").json()["metrics"] is None
    assert client.get(path + "&window=0").status_code == 422
    assert client.get("/api/v1/games/foo").status_code == 404


def test_postgame_correction(feed):
    key = "20250101"
    feed.status = "STATUS_SCHEDULED"
    sync.run(feed, [key])
    assert api.game(key)["hp"] is None
    feed.status = "STATUS_FINAL"
    sync.run(feed, [key], True)
    assert sync.missing(key, key) == ["g" + key]
    feed.home[-1] = 15
    sync.run(feed, [key], True)
    assert api.game(key)["hp"] == 115 and len(api.quarters(key)) == 5
    feed.home[0] = 30
    assert sync.run(feed, [key], True) == 1
    assert api.game(key)["hp"] == 115
    assert api.status()["failed"]


@pytest.mark.parametrize("points", [[1, 2, 3], [-1, 2, 3, 4, 5], [25, 25, 25, 25, 10]])
def test_invalid(feed, points):
    feed.home = points
    assert sync.run(feed, ["20250101"]) == 1
    assert not api.health()["games"]


def test_retry(monkeypatch):
    responses = iter([503, 503, 200])
    feed = ESPN()
    feed.client = httpx.Client(
        transport=httpx.MockTransport(
            lambda request: httpx.Response(next(responses), json={"events": []})
        )
    )
    monkeypatch.setattr("backend.provider.time.sleep", lambda n: None)
    assert feed.fetch.retry_with(wait=wait_none())(feed, "20250101") == {"events": []}


def test_box_and_rollback(feed):
    key = "20250101"
    feed.home = [25, 25, 25, 25]
    feed.away = [20, 20, 20, 20]
    assert not sync.run(feed, [key])

    def team_box(tid, points):
        stats = [
            {"name": name + "Made-" + name + "Attempted", "displayValue": value}
            for name, value in zip(
                ["fieldGoals", "threePointFieldGoals", "freeThrows"],
                [f"{points // 2}-60", "0-10", "0-0"],
                strict=True,
            )
        ]
        return {"team": {"id": tid}, "statistics": stats}

    def player_box(tid, points):
        athletes = [
            {
                "athlete": {"id": f"{tid}-{i}", "displayName": "Synthetic"},
                "didNotPlay": False,
                "starter": True,
                "stats": ["48", str(points // 5)],
            }
            for i in range(5)
        ]
        return {
            "team": {"id": tid},
            "statistics": [{"keys": ["minutes", "points"], "athletes": athletes}],
        }

    sides = [(27, 100), (29, 80)]
    doc = {
        "header": {
            "id": key,
            "competitions": [
                {
                    "competitors": [
                        {"team": {"id": tid}, "score": score} for tid, score in sides
                    ]
                }
            ],
        },
        "boxscore": {
            "teams": [team_box(*s) for s in sides],
            "players": [player_box(*s) for s in sides],
        },
    }
    feed.fetch = lambda _: doc
    for _ in range(2):
        assert not sync.run(feed, ["g" + key], True)
    assert len(api.box(key)["players"]) == 10 and len(api.box(key)["teams"]) == 2
    assert api.coverage()["seasons"] == [{"season": 2025, "finals": 1, "boxed": 1}]
    stats = doc["boxscore"]["players"][0]["statistics"][0]["athletes"][1]["stats"]
    stats[0] = "--"
    assert sync.run(feed, ["g" + key], True) == 0
    stored = api.player("27-1")["appearances"][0]["stats"]
    assert stored["minutes"] is None and stored["minutes_missing_reason"]
    from backend.audit import check_players

    problems = []
    with sync.engine.connect() as connection:
        assert check_players(connection, problems) == 1
        assert not problems
        connection.execute(
            db.lines.update()
            .where(db.lines.c.player == "27-1")
            .values(stats={"minutes": "48", "points": "21"})
        )
        check_players(connection, problems)
        assert problems == [[key, api.game(key)["home"], "player total"]]
    stats[0] = "10"
    assert sync.run(feed, ["g" + key], True) == 1
    assert api.coverage()["failed"] == 1
    stats[0] = "48"
    assert api.player("27-1")["appearances"][0]["stats"]["points"] == "20"
    doc["boxscore"]["players"][0]["statistics"][0]["athletes"][1]["stats"][1] = "99"
    assert sync.run(feed, ["g" + key], True) == 1
    assert api.player("27-1")["appearances"][0]["stats"]["points"] == "20"


def test_exhibition(feed):
    data = feed.fetch("20250101")
    data["events"][0]["competitions"][0]["notes"] = [
        {"headline": "NBA All-Star - Round Robin"}
    ]
    feed.fetch = lambda _: data
    assert not sync.run(feed, ["20250101"])
    assert api.health()["games"] == 0


def test_refresh_failure_cannot_be_hidden_by_cache(feed):
    key = "20250101"
    assert not sync.run(feed, [key])

    def failed(_):
        raise TimeoutError("Sample timeout")

    feed.fetch = failed
    assert sync.run(feed, [key], True) == 1
    assert sync.run(feed, [key]) == 1
    assert api.status()["failed"][0]["key"] == key


def test_event_details(feed):
    from backend.details import play_log

    gid = "20250101"
    sync.run(feed, [gid])
    doc = {
        "plays": [
            {
                "id": "123",
                "sequenceNumber": "5",
                "period": {"number": 1},
                "clock": {"displayValue": "11:50"},
                "wallclock": "2025-01-01T00:00:10Z",
                "homeScore": 2,
                "awayScore": 0,
            }
        ]
    }
    src = api.game(gid)["source"]
    with sync.engine.begin() as c:
        play_log(c, gid, doc, src)
        play_log(c, gid, doc, src)
    client = TestClient(api.app)
    assert len(client.get(f"/api/v1/games/{gid}/plays?period=1").json()) == 1
    assert client.get(f"/api/v1/games/{gid}/plays?period=2").json() == []
    assert client.get("/api/v1/system/health").json()["plays"] == 1


def test_duplicate_in_feed(feed):
    key = "20250101"
    data = feed.fetch(key)
    data["events"] *= 2
    feed.fetch = lambda _: data
    assert sync.run(feed, [key]) == 1
    assert api.health()["games"] == 1
    assert api.status()["failed"][0]["error"] == "duplicate"


def test_derived_shooting_requires_consistent_player_lines():
    from backend.enzo import ShootingConflict, derive_shooting

    keys = [
        "points",
        "fieldGoalsMade-fieldGoalsAttempted",
        "threePointFieldGoalsMade-threePointFieldGoalsAttempted",
        "freeThrowsMade-freeThrowsAttempted",
    ]
    rows = [
        {"didNotPlay": False, "stats": ["5", "2-3", "1-2", "0-0"]},
        {"didNotPlay": False, "stats": ["3", "1-2", "0-0", "1-2"]},
    ]
    side = {"statistics": [{"keys": keys, "athletes": rows}]}
    result = derive_shooting(side, 8)
    assert [s["displayValue"] for s in result] == ["3-5", "1-2", "1-2"]
    assert all(s["origin"] == "derived_from_player_lines" for s in result)
    with pytest.raises(ShootingConflict):
        derive_shooting(side, 9)
    rows[0]["stats"][0] = "6"
    with pytest.raises(ShootingConflict):
        derive_shooting(side, 9)


def test_missed_midnight_and_restart(feed):
    from datetime import UTC, datetime

    from backend.planner import mark, plan, read

    now = datetime(2026, 12, 25, 16, tzinfo=UTC)
    with sync.engine.begin() as c:
        mark(c, "daily", "2026-12-15", now)
        plan(c, now)
    with sync.engine.begin() as c:
        plan(c, now)
        assert read(c, "daily") == "2026-12-26"
        items = list(c.scalars(db.tasks.select().with_only_columns(db.tasks.c.target)))
        assert items.count("20261215") == 1
        assert items.count("injuries") == 1
        assert sum(k.startswith("roster-") for k in items) == 30


def test_schedule_change_and_live_polling(feed):
    from datetime import UTC, datetime, timedelta

    from backend.planner import plan
    from backend.worker import execute

    tip = datetime(2025, 1, 1, tzinfo=UTC)
    feed.status = "STATUS_SCHEDULED"
    assert not sync.run(feed, ["20250101"])
    with sync.engine.begin() as c:
        for minutes in (60, 15, 15, 0):
            plan(c, tip - timedelta(minutes=minutes))
        scheduled = c.execute(
            db.tasks.select().where(db.tasks.c.target == "preview-20250101")
        ).all()
        assert len(scheduled) == 2
        assert (
            len(c.execute(db.tasks.select().where(db.tasks.c.id.like("live:%"))).all())
            == 1
        )
        c.execute(db.games.update().values(tip=(tip + timedelta(hours=1)).isoformat()))
        plan(c, tip)
        assert (
            len(
                c.execute(
                    db.tasks.select().where(db.tasks.c.target == "preview-20250101")
                ).all()
            )
            == 3
        )
    assert execute(feed, scheduled[0], tip - timedelta(minutes=55)) == "obsolete"


def test_retry_persists_after_worker_restart(feed, monkeypatch):
    from datetime import timedelta

    from backend import worker
    from backend.planner import enqueue

    clock = worker.utc()
    monkeypatch.setattr(worker, "engine", sync.engine)
    monkeypatch.setattr(worker, "utc", lambda: clock)
    monkeypatch.setattr(worker, "plan", lambda c, t: None)
    monkeypatch.setenv("NBA_RETRY_MINUTES", "2")
    with sync.engine.begin() as c:
        enqueue(c, "test", "20250101", clock)

    def timeout(_):
        raise TimeoutError("test")

    feed.fetch = timeout
    worker.tick(feed)
    assert api.updates()["counts"] == {"retry": 1}
    replacement = Fixture()
    replacement.status = "STATUS_SCHEDULED"
    worker.tick(replacement)
    assert replacement.calls == 0
    clock += timedelta(minutes=2)
    worker.tick(replacement)
    assert api.updates()["counts"] == {"done": 1}
    assert replacement.calls == 1


def test_single_writer(tmp_path):
    from backend.locking import Busy, writer

    engine = create_engine("sqlite:///" + str(tmp_path / "writer.db"))
    with writer(engine), pytest.raises(Busy), writer(engine):
        pytest.fail("overlap")
    with writer(engine):
        pass


def test_final_dispatch_and_recheck(feed, monkeypatch):
    from datetime import datetime

    from backend import enzo

    key = "20250101"
    feed.status = "STATUS_SCHEDULED"
    sync.run(feed, [key])
    feed.status = "STATUS_FINAL"
    raw = feed.fetch(key)
    raw["events"][0]["date"] = enzo.now()
    feed.fetch = lambda k: raw
    for _ in range(2):
        assert not sync.run(feed, [key], True)
    with sync.engine.connect() as c:
        due = {
            t.id: datetime.fromisoformat(t.due) for t in c.execute(db.tasks.select())
        }
        assert len(due) == 2
        assert (due["recheck:" + key] - due["final:" + key]).total_seconds() == 3600


def test_provider_pause_survives_restart(feed, monkeypatch):
    from backend import worker
    from backend.planner import enqueue

    monkeypatch.setattr(worker, "engine", sync.engine)
    monkeypatch.setattr(worker, "plan", lambda c, t: None)
    with sync.engine.begin() as c:
        enqueue(c, "a", "20250101", worker.utc())
        enqueue(c, "b", "20250102", worker.utc())

    def restricted(_):
        httpx.Response(
            429, request=httpx.Request("GET", "https://example.invalid")
        ).raise_for_status()

    feed.fetch = restricted
    worker.tick(feed)
    replacement = Fixture()
    worker.tick(replacement)
    assert replacement.calls == 0
    assert api.updates()["counts"] == {"retry": 1, "pending": 1}


def test_context_snapshots(feed):
    sample = {
        "status": "success",
        "athletes": [{"id": "1", "displayName": "Synthetic"}],
        "team": {"id": "2"},
        "injuries": [],
        "header": {"id": "1"},
    }
    feed.fetch = lambda _: sample
    assert not sync.run(feed, ["roster-2", "injuries", "preview-1"])
    assert api.team_roster(1610612738)["payload"][0]["id"] == "1"
    assert api.injuries()["payload"] == []
    assert api.preview("1")["payload"]["starters"] is None
    sample["team"]["id"] = "3"
    assert sync.run(feed, ["roster-2"], True) == 1
    assert api.team_roster(1610612738)["payload"][0]["id"] == "1"


def test_old_final_recovery_queues_missing_box(feed, monkeypatch):
    from backend import worker
    from backend.planner import enqueue

    monkeypatch.setattr(worker, "engine", sync.engine)
    now = worker.utc()
    with sync.engine.begin() as c:
        enqueue(c, "catchup", "20250101", now)
        row = worker.next_task(c, now)
    assert worker.execute(feed, row, now) == "done"
    with sync.engine.connect() as c:
        assert worker.next_task(c, now).target == "g20250101"


def test_scouting_quarters_and_ranking(feed):
    assert sync.run(feed, ["20250101", "20250102"]) == 0
    client = TestClient(api.app)
    tid = api.game("20250101")["home"]
    away = api.game("20250101")["away"]
    url = f"/api/v1/teams/{tid}/scouting?season=2025"
    sample = client.get(url).json()
    assert sample["record"]["n"] == 2 and sample["record"]["scored"] == 112
    assert sample["quarters"][0]["tie_rate"] == 1
    assert sample["quarters"][0]["win_rate_decided"] is None
    assert sample["quarters"][3]["scored"] == 25
    assert sample["efficiency"]["n"] == 0
    assert client.get(url + "&venue=away").json()["record"] == {"n": 0}
    assert client.get(url + "&back_to_back=true").json()["record"]["n"] == 1
    assert client.get(url + "&start=2025-01-03&end=2025-01-01").status_code == 422
    rankings = client.get(
        "/api/v1/analytics/quarter-rankings?season=2025&period=2"
    ).json()
    assert len(rankings) == 30 and rankings[0]["team"]["id"] == away
    assert rankings[2]["rank"] is None
    compared = client.get(
        f"/api/v1/analytics/matchup?season=2025&home={tid}&away={away}"
    ).json()
    assert compared["home_minus_away"]["margin"] == 4
    assert len(compared["head_to_head"]) == 2
    assert (
        client.get(
            f"/api/v1/analytics/matchup?season=2025&home={tid}&away={tid}"
        ).status_code
        == 422
    )
    assert (
        client.get("/api/v1/games/20250101/analysis").json()["home"]["record"]["n"] == 0
    )


def test_dashboard_filters_and_admin_queue(feed, monkeypatch):
    monkeypatch.setenv("NBA_ADMIN_TOKEN", "synthetic-token")
    sync.run(feed, ["20250101"])
    client = TestClient(api.app, client=("127.0.0.1", 50000))
    route = "/api/v1/admin/sync"
    assert client.post(route, json={"action": "all"}).status_code == 403
    auth = {"Authorization": "Bearer synthetic-token"}
    assert (
        TestClient(api.app)
        .post(route, json={"action": "all"}, headers=auth)
        .status_code
        == 403
    )
    assert (
        client.post(
            route,
            json={"action": "range", "start": "2025-01-01", "end": "2025-03-01"},
            headers=auth,
        ).status_code
        == 422
    )
    assert (
        client.post(
            route, json={"action": "game", "game": "unknown"}, headers=auth
        ).status_code
        == 422
    )
    for body, n in [
        ({"action": "all"}, 31),
        ({"action": "team", "team": 1610612738}, 2),
        ({"action": "range", "start": "2025-01-01", "end": "2025-01-02"}, 2),
        ({"action": "game", "game": "20250101"}, 2),
        ({"action": "retry"}, 0),
        ({"action": "reconcile"}, 0),
    ]:
        response = client.post(route, json=body, headers=auth)
        assert response.status_code == 202 and response.json()["queued"] == n
    assert api.updates()["counts"] == {"pending": 37}
    slate = client.get("/api/v1/season?season=2025").json()
    assert len(slate) == 1
    assert slate[0]["splits"][-1] == [5, 10, 12]
    assert client.get("/api/v1/directory?season=2025").json() == []
    assert client.get("/api/v1/system/quality").json()["failed"] == []
    path = "/api/v1/analytics/quarter-rankings?period=0&season=2025"
    assert client.get(path).json()[0]["margin"] == 2
    assert client.get(path + "&start=2025-01-02").json()[0]["n"] == 0
