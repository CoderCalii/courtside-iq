import { SavedDetails, Data, fmt, pct, Panel, signed, useDesk } from "./shared";
import { gap } from "./matchup";
import "./playerTrends.css";

const columns = ["recent", "previous", "ten", "stage"];
const labels = ["Last 5", "Prior 5", "Last 10", "Stage"];
const fields = [
  "points",
  "minutes",
  "rebounds",
  "assists",
  "ts",
  "three",
  "sd",
];
const names = [
  "Points",
  "Minutes",
  "Rebounds",
  "Assists",
  "True shooting",
  "3PT",
  "Points SD",
];

function cell(row: Data, key: string) {
  const rate = key === "ts" || key === "three";
  const count = rate
    ? row.shooting.n
    : row[key === "sd" ? "points_n" : key + "_n"];
  return (
    <span>
      {rate ? pct(row.shooting[key]) : fmt(row[key])}
      {count < row.n && <small> n={count}</small>}
    </span>
  );
}

export function PlayerTrends({ trends: t }: { trends: Data }) {
  const d = useDesk();
  const games: Data[] = [...t.games].reverse();
  const max = Math.max(1, ...games.map((g) => g.points ?? 0));
  const delta = (key: string) =>
    t.recent[key + "_n"] === 5 && t.previous[key + "_n"] === 5
      ? gap(t.recent[key], t.previous[key])
      : null;
  const points = delta("points"),
    minutes = delta("minutes");
  const shooting =
    t.recent.shooting.n === 5 &&
    t.previous.shooting.n === 5 &&
    t.recent.shooting.ts != null &&
    t.previous.shooting.ts != null
      ? gap(t.recent.shooting.ts * 100, t.previous.shooting.ts * 100)
      : null;
  const sensitive =
    points !== null &&
    points !== 0 &&
    games.some((g, i) => {
      const a = i < 5 ? t.recent.points : (t.recent.points * 5 - g.points) / 4;
      const b =
        i < 5 ? (t.previous.points * 5 - g.points) / 4 : t.previous.points;
      return Math.sign(gap(a, b) ?? 0) !== Math.sign(points);
    });
  return (
    <Panel
      title="Performance trends"
      action={<small>{t.stage.n} appearances</small>}
    >
      <div className="player-trends">
        <small>
          Appearance windows · Same team, venue and date filters · Independent
          of game log size
        </small>
        {games.length === 0 ? (
          <p>No recorded appearances for these filters.</p>
        ) : (
          <>
            <PerformanceFindings items={t.findings} />
            <div className="trend-summary">
              <strong>
                {points === null
                  ? "Need 10 appearances with recorded points"
                  : points === 0
                    ? "Scoring unchanged"
                    : (points > 0 ? "Scoring up " : "Scoring down ") +
                      fmt(Math.abs(points)) +
                      " PPG"}
              </strong>
              <span>Last 5 vs prior 5</span>
              {minutes !== null && <span>{signed(minutes)} min/game</span>}
              {shooting !== null && (
                <span>{signed(shooting)} pp true shooting</span>
              )}
            </div>
            {sensitive && (
              <p className="trend-sensitive">
                Removing one game can erase or reverse the scoring change.
              </p>
            )}
            <div
              className="trend-bars"
              aria-label="Points by appearance, oldest first"
            >
              {games.map((g, i) => {
                const opponent = d.teams.find((x) => x.id === g.opponent)?.code;
                const name =
                  g.date +
                  " " +
                  (g.venue === "home" ? "vs " : "@ ") +
                  opponent +
                  " · " +
                  (g.points == null
                    ? "Points unavailable"
                    : g.points + " points") +
                  " · " +
                  (g.minutes ?? "—") +
                  " min";
                return (
                  <a
                    key={g.id}
                    href={"#matches/" + g.id}
                    aria-label={name}
                    title={name}
                    className={i >= games.length - 5 ? "recent" : ""}
                  >
                    <b>{g.points ?? "—"}</b>
                    <i>
                      <span
                        style={{ height: ((g.points ?? 0) / max) * 100 + "%" }}
                      />
                    </i>
                    <small>{opponent}</small>
                  </a>
                );
              })}
            </div>
            <small>
              Points by appearance · Latest on right · Select a bar for the game
            </small>
            <div className="trend-table">
              <div>
                <span>Appearances</span>
                {columns.map((key, i) => (
                  <b key={key}>
                    {labels[i]}
                    <small>n={t[key].n}</small>
                  </b>
                ))}
              </div>
              {fields.map((key, i) => (
                <div key={key}>
                  <span>{names[i]}</span>
                  {columns.map((c) => (
                    <b key={c}>{cell(t[c], key)}</b>
                  ))}
                </div>
              ))}
            </div>
            <details>
              <summary>Consistency and role splits</summary>
              <p>
                Points SD is the sample standard deviation in points. Lower
                values mean less variation. Shooting rates pool attempts.
                Changes in true shooting use percentage points (pp).
              </p>
              {["starts", "bench"].map((k, i) => (
                <p key={k}>
                  <strong>
                    {i ? "Bench" : "Starter"} · {t[k].n} games
                  </strong>
                  {t[k].n > 0 && (
                    <>
                      {" "}
                      · {cell(t[k], "points")} PPG · {cell(t[k], "minutes")} min
                      · {cell(t[k], "ts")} TS
                    </>
                  )}
                </p>
              ))}
              <small>
                Stage totals include the selected filters. Unknown roles are
                excluded from role splits. Missing stats are excluded from
                averages.
              </small>
            </details>
          </>
        )}
      </div>
    </Panel>
  );
}

export function PerformanceFindings({ items = [] }: { items?: Data[] }) {
  if (!items.length) return null;
  return (
    <div className="performance-flags">
      {items.map((item) => (
        <SavedDetails
          storage={
            location.hash + item.title + item.games[0].id + item.games[0].value
          }
          key={item.title + item.games[0].id}
        >
          <summary>
            <strong>{item.title}</strong> <span>{item.detail}</span>
          </summary>
          <p>{item.rule}</p>
          {item.games.length === 10 && item.title !== "Scoring streak" && (
            <small>Latest five vs previous five · Newest first</small>
          )}
          <small>{item.unit} · Select a game to open its box score</small>
          {[item.games.slice(0, 5), item.games.slice(5)].map(
            (group: Data[], i) =>
              group.length > 0 && (
                <div className="performance-proof" key={i}>
                  {group.map((g) => (
                    <a key={g.id} href={"#matches/" + g.id}>
                      <small>{g.date.slice(5)}</small>
                      <b>{g.value}</b>
                    </a>
                  ))}
                </div>
              ),
          )}
        </SavedDetails>
      ))}
    </div>
  );
}
