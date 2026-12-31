import { PerformanceFindings } from "./playerTrends";
import { identity, styleMatch } from "./identity";
import { useLayoutEffect, useRef } from "react";
import {
  Data,
  Panel,
  PlayerName,
  TeamMark,
  useApi,
  useDesk,
  useView,
  SavedDetails,
  fmt,
} from "./shared";
import "./ratings.css";

const metrics: Record<string, string> = {
  net_rating: "Net rating",
  offensive_rating: "Offense",
  defensive_rating: "Defense",
  pace: "Pace",
  possessions_per_game: "Possessions / game",
  scored: "Points / game",
  allowed: "Allowed / game",
  efg: "Effective FG%",
  opp_efg: "Opponent eFG%",
  three_rate: "3PA / FGA",
  ft_rate: "FTA / FGA",
  offensive_rebound_rate: "Off. rebound %",
  defensive_rebound_rate: "Def. rebound %",
  assist_rate: "Assist %",
  turnover_rate: "Turnover %",
};
function value(r: Data, k: string) {
  const v = r.values[k];
  return v == null
    ? "—"
    : k.endsWith("_rate") || k.endsWith("efg")
      ? fmt(v * 100) + "%"
      : fmt(v);
}
function count(r: Data, k: string) {
  return k === "opp_efg"
    ? r.opponent
    : ["efg", "three_rate", "ft_rate"].includes(k)
      ? r.shots
      : ["scored", "allowed"].includes(k)
        ? r.games
        : r.boxes;
}
function useRatings(window: number) {
  const d = useDesk();
  return useApi<Data[]>(
    "team-ratings?" + d.params + "&window=" + window,
    300000,
  );
}
function Rank({ row, k }: { row: Data; k: string }) {
  const rank = row.ranks[k];
  return (
    <span className="rank-stat">
      {value(row, k)} {rank && <small>#{rank}</small>}
      {count(row, k) < row.games && <small> · n={count(row, k)}</small>}
    </span>
  );
}
export function Ratings() {
  const d = useDesk();
  const [metric, sort] = useView("ranks.metric." + d.params, "net_rating");
  const [window, set] = useView("ranks.window." + d.params, 0);
  const [all, expand] = useView("ranks.all." + d.params, false);
  const scroller = useRef<HTMLDivElement>(null);
  const scrollKey = "rankScroll." + d.params;
  const q = useRatings(window);
  useLayoutEffect(() => {
    if (!scroller.current) return;
    const [top, left] = history.state?.[scrollKey] ?? [0, 0];
    scroller.current.scrollTo(left, top);
  }, [!!q.data, scrollKey]);
  const rows = [...(q.data ?? [])].sort(
    (a, b) => (a.ranks[metric] ?? Infinity) - (b.ranks[metric] ?? Infinity),
  );
  const cols = [
    ...new Set([
      metric,
      "net_rating",
      "offensive_rating",
      "defensive_rating",
      "pace",
    ]),
  ];
  return (
    <Panel
      title="League rankings"
      action={
        <select
          aria-label="Ranking sample"
          value={window}
          onChange={(e) => set(+e.target.value)}
        >
          {[0, 5, 10, 20].map((n) => (
            <option key={n} value={n}>
              {n ? "Last " + n : "Full stage"}
            </option>
          ))}
        </select>
      }
    >
      <div className="rank-tools">
        <select
          aria-label="Rank teams by"
          value={metric}
          onChange={(e) => {
            sort(e.target.value);
            scroller.current?.scrollTo(0, 0);
          }}
        >
          {Object.entries(metrics).map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
        </select>
        <small>
          {rows.filter((r) => r.ranks[metric]).length} ranked · {d.stage} ·
          Latest finals
        </small>
      </div>
      {q.isError && <p role="status">Rankings unavailable or out of date.</p>}
      {q.isLoading ? (
        <p>Loading rankings…</p>
      ) : rows.length ? (
        <>
          <div
            className="rank-scroll"
            ref={scroller}
            onScroll={(e) =>
              history.replaceState(
                {
                  ...history.state,
                  [scrollKey]: [
                    e.currentTarget.scrollTop,
                    e.currentTarget.scrollLeft,
                  ],
                },
                "",
              )
            }
          >
            <table aria-label="League team rankings">
              <thead>
                <tr>
                  <th>Team</th>
                  {cols.map((k) => (
                    <th key={k}>
                      <button
                        aria-pressed={metric === k}
                        onClick={() => {
                          sort(k);
                          scroller.current?.scrollTo(0, 0);
                        }}
                      >
                        {metrics[k]}
                      </button>
                    </th>
                  ))}
                  <th>GP</th>
                </tr>
              </thead>
              <tbody>
                {(all ? rows : rows.slice(0, 5)).map((r) => (
                  <tr key={r.team}>
                    <th>
                      <a
                        href={
                          "#teams/" +
                          r.team +
                          "?" +
                          d.params +
                          "&window=" +
                          (window || 100) +
                          "&venue=all&from=rankings"
                        }
                      >
                        <TeamMark id={r.team}>
                          {d.teams.find((t) => t.id === r.team)?.code}
                        </TeamMark>
                      </a>
                    </th>
                    {cols.map((k) => (
                      <td key={k}>
                        <Rank row={r} k={k} />
                        {k === metric && (
                          <SavedDetails
                            storage={"rank." + d.params + r.team + metric}
                            className="other-ranks"
                          >
                            <summary>More ranks</summary>
                            {Object.keys(metrics)
                              .filter((x) => x !== metric)
                              .map((x) => (
                                <span key={x}>
                                  {metrics[x]} <Rank row={r} k={x} />
                                </span>
                              ))}
                          </SavedDetails>
                        )}
                      </td>
                    ))}
                    <td>{r.games}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 5 && (
            <button className="more" onClick={() => expand(!all)}>
              {all ? "Show top five" : "Show all " + rows.length + " teams"}
            </button>
          )}
        </>
      ) : (
        !q.isError && <p>No finals in this stage.</p>
      )}
      <details className="rank-note">
        <summary>ESPN box scores · Estimated ratings and pace</summary>
        <p>
          Latest games in the selected season and stage, independent of the
          slate date. Offense and defense are points scored and allowed per 100
          estimated possessions. Net is the difference. Pace is possessions per
          48 minutes, fastest first.
        </p>
        <p>
          Possessions average both teams’ FGA + 0.44 × FTA − offensive rebounds
          + turnovers. Lower defense, points allowed, opponent eFG% and turnover
          rates rank first. Other metrics rank highest first. Ties use unrounded
          values. GP counts finals, n marks partial coverage.
        </p>
      </details>
    </Panel>
  );
}
const cross = [
  ["offensive_rating", "defensive_rating"],
  ["efg", "opp_efg"],
  ["offensive_rebound_rate", "defensive_rebound_rate"],
];
export function DNA({ pair }: { pair: Data[] }) {
  const d = useDesk(),
    q = useRatings(d.window);
  const rows = pair.map((t) => q.data?.find((row) => row.team === t.team.id));
  if (q.isError || !rows[0] || !rows[1])
    return (
      <small role="status">
        {q.isLoading ? "Checking league ranks…" : "Matchup ranks unavailable."}
      </small>
    );
  const [a, b] = rows as Data[];
  return (
    <Panel
      title="Matchup DNA"
      action={
        <small>
          {d.window === 100 ? "Full stage" : "Last " + d.window} ·{" "}
          {q.data?.length} teams
        </small>
      }
    >
      {styleMatch(a, b, q.data!, pair[0].team.code, pair[1].team.code).map(
        (text) => (
          <p key={text} className="style-note">
            {text}
          </p>
        ),
      )}
      <div className="dna-grid">
        {[a, b].map((r, i) => {
          const other = i ? a : b,
            team = pair[i],
            opp = pair[1 - i];
          const valid = cross.filter(([x, y]) => r.ranks[x] && other.ranks[y]);
          const best = valid.sort(
            ([x, y], [u, v]) =>
              Math.abs(other.ranks[v] - r.ranks[u]) -
              Math.abs(other.ranks[y] - r.ranks[x]),
          )[0];
          const code = team.team.code,
            def = opp.team.code;
          return (
            <article key={r.team}>
              <TeamMark id={r.team}>
                {code} attacking {def}
              </TeamMark>

              {best && (
                <p>
                  {best[0] === "offensive_rebound_rate" ? (
                    <>
                      <strong>Second chances.</strong> {code} recovers{" "}
                      {value(r, best[0])} of available offensive rebounds (#
                      {r.ranks[best[0]]}). {def} secures {value(other, best[1])}{" "}
                      on defense (#{other.ranks[best[1]]}).
                    </>
                  ) : best[0] === "efg" ? (
                    <>
                      <strong>Shot efficiency.</strong> {code} shoots{" "}
                      {value(r, best[0])} effective FG (#{r.ranks[best[0]]}).{" "}
                      {def} holds opponents to {value(other, best[1])} (#
                      {other.ranks[best[1]]}).
                    </>
                  ) : (
                    <>
                      <strong>Scoring efficiency.</strong> {code} scores{" "}
                      {value(r, best[0])} per 100 possessions (#
                      {r.ranks[best[0]]}). {def} allows {value(other, best[1])}{" "}
                      (#{other.ranks[best[1]]}).
                    </>
                  )}
                </p>
              )}
              <SavedDetails
                storage={"dna." + r.team + "." + other.team}
                initial={matchMedia("(min-width:761px)").matches}
                className="dna-more"
              >
                <summary>Style &amp; rank details</summary>
                <Traits row={r} league={q.data!} compact />
                {cross.map(([x, y]) => (
                  <div className="dna-pair" key={x}>
                    <span>
                      {metrics[x]}
                      <Rank row={r} k={x} />
                    </span>
                    <span>
                      {metrics[y]}
                      <Rank row={other} k={y} />
                    </span>
                  </div>
                ))}
              </SavedDetails>
              <PlayerWatch
                key={
                  team.team.id +
                  "-" +
                  opp.team.id +
                  "-" +
                  d.params +
                  "-" +
                  d.window
                }
                team={team}
                opponent={other}
                code={def}
                league={q.data!}
              />
            </article>
          );
        })}
      </div>
      <div className="rank-tools">
        <strong>Pace</strong>
        {[a, b].map((r, i) => (
          <span key={i}>
            {pair[i].team.code} <Rank row={r} k="pace" />
          </span>
        ))}
      </div>
      {a.values.pace != null && b.values.pace != null && (
        <p className="rank-note">
          {Math.abs(a.values.pace - b.values.pace) < 1
            ? "Similar tempo, less than one possession apart per 48 minutes."
            : pair[a.values.pace > b.values.pace ? 0 : 1].team.code +
              " plays " +
              fmt(Math.abs(a.values.pace - b.values.pace)) +
              " more possessions per 48 minutes."}
        </p>
      )}
      <small>
        Estimated from ESPN boxes · {pair[0].team.code} {a.games} games /{" "}
        {pair[1].team.code} {b.games} games. Each side highlights its widest
        rank gap. Player leaders need at least three appearances and half the
        team games. Current injury reports apply across seasons. Availability
        can change.
      </small>
    </Panel>
  );
}

function Traits({
  row,
  league,
  compact = false,
}: {
  row: Data;
  league: Data[];
  compact?: boolean;
}) {
  const traits = identity(row, league);
  if (!traits.length)
    return (
      <p className="rank-note">
        {Math.max(row.boxes, row.shots, row.opponent) < 5 || league.length < 10
          ? "Too few games or teams to classify style."
          : "No distinct style in the qualifying metrics."}
      </p>
    );
  return (
    <div className="identity-list">
      {traits.slice(0, compact ? 2 : undefined).map((t) => (
        <div key={t.key}>
          <strong>{t.label}</strong>
          <small>
            {metrics[t.key]} · {value(row, t.key)} · #{t.rank}/{t.total}
            {t.n !== row.games ? " · n=" + t.n : ""}
          </small>
        </div>
      ))}
    </div>
  );
}
export function Identity({
  team,
  filtered,
}: {
  team: number;
  filtered: boolean;
}) {
  const d = useDesk(),
    q = useRatings(d.window);
  const row = q.data?.find((t) => t.team === team);
  return (
    <div className="identity">
      <div className="daily-title">
        <strong>Team identity</strong>
        <small>Last {row?.games ?? d.window} · All venues</small>
      </div>
      {filtered && (
        <p className="rank-note">
          League comparison uses the latest team games across all opponents.
          Your scouting filters apply below.
        </p>
      )}
      {q.isError || !row ? (
        <small>
          {q.isLoading ? "Checking style…" : "Team identity unavailable."}
        </small>
      ) : (
        <Traits row={row} league={q.data!} />
      )}
      <small>
        Top or bottom 20% of at least ten ranked teams · Five recorded games
        required per metric · ESPN box estimates
      </small>
    </div>
  );
}

const lenses = [
  {
    key: "boards",
    label: "Offensive rebounds",
    unit: "OREB",
    metric: "defensive_rebound_rate",
  },
  {
    key: "field_points",
    label: "Points from the field",
    unit: "FG points",
    metric: "opp_efg",
  },
  { key: "points", label: "Scoring", unit: "PTS", metric: "defensive_rating" },
];
function PlayerWatch({
  team,
  opponent,
  code,
  league,
}: {
  team: Data;
  opponent: Data;
  code: string;
  league: Data[];
}) {
  const d = useDesk();
  const [choice, select] = useView(
    "lens." + d.params + "." + team.team.id + "." + code + "." + d.window,
    "",
  );
  const pool = team.player_matchups ?? {};
  const options = lenses.filter((l) => pool[l.key]);
  const weakness = identity(opponent, league).find(
    (t) => !t.top && options.some((l) => l.metric === t.key),
  );
  const lens =
    options.find((l) => l.key === choice) ??
    options.find((l) => l.metric === weakness?.key) ??
    options.find((l) => l.key === "points") ??
    options[0];
  if (!lens)
    return (
      <p className="rank-note">
        Insufficient player appearances for this window.
      </p>
    );
  const { key, unit, metric } = lens;
  const p = pool[key],
    rows: Data[] = p.recent;
  const total = (k: string) => rows.reduce((n, g) => n + g[k], 0);
  const current = team.current_injuries;
  const injury = current?.entries?.find(
    (x: Data) =>
      String(x.player) === String(p.id) || (!x.player && x.name === p.name),
  );
  const games = (list: Data[]) =>
    list.map((g) => (
      <a key={g.id} href={"#matches/" + g.id}>
        <small>{g.date.slice(5)}</small>
        <strong>
          {g[key] ?? "—"} {unit}
        </strong>
        <small>{g.minutes ?? "—"} min</small>
      </a>
    ));
  return (
    <section
      className="player-watch"
      aria-label={team.team.code + " player matchup"}
    >
      <div className="watch-tools">
        <strong>Player to watch</strong>
        <select
          aria-label={team.team.code + " player metric"}
          value={key}
          onChange={(e) => select(e.target.value)}
        >
          {options.map((l) => (
            <option key={l.key} value={l.key}>
              {l.label}
            </option>
          ))}
        </select>
      </div>
      <a
        className="watch-name"
        href={
          "#players/" +
          p.id +
          ":" +
          team.team.id +
          "?" +
          d.params +
          "&venue=all&window=" +
          d.window
        }
      >
        <PlayerName name={p.name} id={p.id} />
        <strong>
          {fmt(p.average)} {unit}/game
        </strong>
      </a>
      <SavedDetails
        storage={"context." + p.id + "." + code}
        initial={matchMedia("(min-width:761px)").matches}
        className="player-context"
      >
        <summary>Role &amp; opposing defense</summary>
        <p>
          {code} · {metrics[metric]} · <Rank row={opponent} k={metric} />{" "}
          {weakness?.key === metric && " · Bottom 20%"}
        </p>
        <small>
          {rows.length}/{team.games.length} games ·{" "}
          {rows.every((g) => g.starter != null)
            ? rows.filter((g) => g.starter).length + " starts"
            : "Starts unknown"}{" "}
          ·{" "}
          {rows.every((g) => g.minutes != null)
            ? fmt(total("minutes") / rows.length) + " MPG"
            : "Minutes incomplete"}
        </small>
        {rows.every((g) => g.tries != null) && (
          <small>
            Threes · {total("threes")}/{total("tries")} across these games
          </small>
        )}
      </SavedDetails>
      <small className={injury ? "injury-watch" : ""}>
        {injury
          ? "Latest listing · " + (injury.status ?? "Unknown")
          : "Availability unconfirmed"}
        {current?.report?.stale ? " · Stale report" : ""}
      </small>
      <SavedDetails
        storage={"recent." + p.id + "." + code}
        className="player-recent"
      >
        <summary>
          Recent games · vs {code} ({p.meetings.length})
        </summary>
        <p>
          Latest {Math.min(5, rows.length)} appearances · Average based on{" "}
          {rows.length} games played.
        </p>
        <div className="player-lines">{games(rows.slice(0, 5))}</div>
        <p>
          {p.meetings.length
            ? "Against " + code + " this stage · May overlap recent games"
            : "No appearances recorded in the sampled meetings with " +
              code +
              "."}
        </p>
        <div className="player-lines">{games(p.meetings)}</div>
      </SavedDetails>
      <PerformanceFindings key={p.id} items={p.findings} />
    </section>
  );
}
