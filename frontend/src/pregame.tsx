import { useCalendar } from "./shared";
import { PlayerName } from "./shared";
import { TeamMark, Matchup } from "./shared";
import { useView } from "./shared";
import {
  Data,
  Panel,
  Table,
  Select,
  Wait,
  Empty,
  useApi,
  useDesk,
  date,
  fmt,
  signed,
  go,
  localDay,
} from "./shared";
import { Downloads } from "./results";
const stamp = { dateStyle: "medium", timeStyle: "short" } as const;
const rec = (v: Data) => (v.n ? v.wins + "–" + v.losses : "—");
export function Today() {
  const d = useDesk(),
    { nba: chosen, chooseNBA: set } = useCalendar();
  const q = useApi("reports/daily" + (chosen ? "?day=" + chosen : ""), 60000),
    r = q.data;
  const day =
    chosen || r?.day || localDay(new Date().toISOString(), "America/New_York");
  function move(n: number) {
    set(new Date(Date.parse(day) + 86400000 * n).toISOString().slice(0, 10));
  }
  return (
    <>
      <Panel
        title={r ? r.games.length + " games" : "Daily schedule"}
        action={<Downloads path={"reports/daily?day=" + day} />}
      >
        <p className="local-date">
          {d.tz} ·{" "}
          {[
            ...new Set<string>(
              (r?.games ?? []).map((g: Data) => localDay(g.tip, d.tz)),
            ),
          ].join(" / ") || "No local tips listed"}
        </p>
        <div className="tools">
          <button
            className="more"
            disabled={day === "1900-01-01"}
            onClick={() => move(-1)}
          >
            ← Previous
          </button>
          <input
            aria-label="NBA date"
            type="date"
            value={day}
            min="1900-01-01"
            max="2100-12-31"
            onChange={(e) => set(e.target.value)}
          />
          <button className="more" onClick={() => set("")}>
            Today
          </button>
          <button
            className="more"
            disabled={day === "2100-12-31"}
            onClick={() => move(1)}
          >
            Next →
          </button>
        </div>
        <small>
          Schedule selector · NBA date {day} (Eastern) · Last 10 games in this
          stage
        </small>
      </Panel>
      {!r ? (
        <Wait error={q.isError} />
      ) : !r.games.length ? (
        <Empty>
          No games on file.{" "}
          <button className="link" onClick={() => move(1)}>
            Check the next day
          </button>
        </Empty>
      ) : (
        r.games.map((g: Data) => (
          <Panel
            key={g.game}
            title={
              <span className="daily-teams">
                <span>
                  <Matchup full away={g.away.team.id} home={g.home.team.id} />
                </span>
                <span>
                  <Matchup away={g.away.team.id} home={g.home.team.id} />
                </span>
              </span>
            }
            action={
              <button className="more" onClick={() => go("matches/" + g.game)}>
                Open game →
              </button>
            }
          >
            <p>
              {date(g.tip, d.tz, stamp)} · {g.stage} ·{" "}
              {g.hp != null
                ? "Final " + g.ap + "–" + g.hp
                : g.status.slice(7).replaceAll("_", " ").toLowerCase()}{" "}
              ·{" "}
              {g.meetings.n
                ? g.home.team.code + " head-to-head " + rec(g.meetings)
                : "No earlier meetings this stage"}
            </p>
            <details
              className="day-form"
              open={window.matchMedia("(min-width: 761px)").matches}
            >
              <summary>Pregame form and quarters</summary>
              <Table
                heads={["Team", "W–L", "Margin", "Q1", "Q2", "Q3", "Q4"]}
                rows={[g.away, g.home].map((t) => [
                  <TeamMark id={t.team.id} />,
                  rec(t.form),
                  signed(t.form.margin),
                  ...t.quarters.map((x: number) => signed(x)),
                ])}
              />
            </details>
          </Panel>
        ))
      )}
    </>
  );
}
const fields = ["minutes", "points", "rebounds", "assists"];
function stat(v: Data, k: string) {
  return fmt(v[k]) + (v[k + "_n"] < v.n ? " (" + v[k + "_n"] + ")" : "");
}
function TeamForm({
  t,
  windowKey,
  preview,
}: {
  t: Data;
  windowKey: string;
  preview: string;
}) {
  const d = useDesk();
  const names = (list: string[]) =>
    list
      .map((id) => t.players.find((p: Data) => p.id === id)?.name)
      .join(" · ");
  const regulars = t.players
    .filter((p: Data) => p.starts >= 3)
    .map((p: Data) => p.id);
  const report = t.injury_report;
  return (
    <Panel title={<TeamMark full id={t.team.id} />}>
      <p>
        <strong>
          {t.reported.length
            ? "Reported starters"
            : "Starting lineup unconfirmed"}
        </strong>
      </p>
      <p>
        {t.reported.length
          ? names(t.reported) + " · " + date(preview, d.tz, stamp)
          : regulars.length
            ? "Started at least three of the last five team games · " +
              names(regulars)
            : "No reliable recent starting group."}
      </p>
      <p>
        {t.roster_at
          ? "Roster updated " + date(t.roster_at, d.tz, stamp)
          : "Roster unavailable. Showing recent box score participants."}{" "}
        · Starts across {t.recent} recent team games
      </p>
      {t.players.length ? (
        <Table
          heads={[
            "Player",
            "Pos",
            "Starts",
            "Listed status",
            "GP",
            "MIN",
            "PTS",
            "REB",
            "AST",
          ]}
          rows={t.players.map((p: Data) => [
            p.last10.n ? (
              <button onClick={() => go("players/" + p.id)}>
                <PlayerName id={p.id} name={p.name} />
              </button>
            ) : (
              <PlayerName id={p.id} name={p.name} />
            ),
            p.position,
            p.starts,
            p.status || "—",
            p[windowKey].n,
            ...fields.map((k) => stat(p[windowKey], k)),
          ])}
        />
      ) : (
        <Empty>No roster or recent appearances available.</Empty>
      )}
      <h3>Injury report · Team margin by availability</h3>
      <p>
        {report
          ? (report.stale ? "Stale report · " : "Updated ") +
            date(report.retrieved, d.tz, stamp)
          : "Injury feed unavailable."}
      </p>
      {t.injuries.length ? (
        <>
          <Table
            heads={[
              "Player",
              "Status",
              "Last 10 PPG",
              "Played",
              "Margin",
              "DNP",
              "Margin",
            ]}
            rows={t.injuries.map((v: Data) => [
              <PlayerName id={v.player} name={v.name} />,
              v.status,
              fmt(v.last10.points),
              v.played.n,
              signed(v.played.margin),
              v.dnp.n,
              signed(v.dnp.margin),
            ])}
          />
          <p>
            Season-stage margins use explicit appearances and listed DNPs only.
            A DNP may have other causes. These differences do not measure points
            lost to injury.
          </p>
        </>
      ) : (
        <p>No entries available. Player availability is unconfirmed.</p>
      )}
    </Panel>
  );
}
export function Pregame({ id }: { id: string }) {
  const path = "games/" + id + "/pregame",
    q = useApi(path),
    r = q.data;
  const [left, L] = useView(path + ".left", ""),
    [right, R] = useView(path + ".right", ""),
    [w, W] = useView(path + ".sample", "last10");
  if (!r)
    return q.isError ? (
      <Empty>
        Pregame details unavailable. Check the game status and latest update.
      </Empty>
    ) : (
      <Wait error={false} />
    );
  const sides = [r.away, r.home],
    pair = sides.map(
      (t, i) =>
        t.players.find((p: Data) => p.id === [left, right][i]) || t.players[0],
    );
  return (
    <>
      <Panel title="Player matchup" action={<Downloads path={path} />}>
        <div className="tools">
          {sides.map(
            (t, i) =>
              pair[i] && (
                <label key={t.team.id}>
                  <TeamMark id={t.team.id} />{" "}
                  <Select
                    label={t.team.code + " player"}
                    value={pair[i].id}
                    items={t.players.map((p: Data) => [p.id, p.name])}
                    onChange={i ? R : L}
                  />
                </label>
              ),
          )}
          <Select
            label="Appearances"
            items={[
              ["last5", "Last 5"],
              ["last10", "Last 10"],
            ]}
            value={w}
            onChange={W}
          />
        </div>
        {pair.every(Boolean) ? (
          <Table
            heads={["Player", "GP", "MIN", "PTS", "REB", "AST"]}
            rows={pair.map((p, i) => [
              <TeamMark id={sides[i].team.id}>
                <PlayerName id={p.id} name={p.name} />
              </TeamMark>,
              p[w].n,
              ...fields.map((k) => stat(p[w], k)),
            ])}
          />
        ) : (
          <Empty>Both teams need player records for comparison.</Empty>
        )}
        <p>
          Per appearance for this team and stage. DNPs are excluded. Parentheses
          show the sample when a stat is missing. The selection also updates
          both rosters below.
        </p>
      </Panel>
      {sides.map((t) => (
        <TeamForm key={t.team.id} t={t} windowKey={w} preview={r.preview_at} />
      ))}
    </>
  );
}
