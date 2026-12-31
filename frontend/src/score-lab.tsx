import {
  TeamMark,
  fmt,
  pct,
  Panel,
  Select,
  Tabs,
  useApi,
  useDesk,
  Wait,
  Empty,
  useView,
} from "./shared";
import { evaluateScores, type Fold, type ReplayGame } from "./score-replay";
import "./score-lab.css";

type Archive = {
  games: ReplayGame[];
  folds: Fold[];
  draws: number;
  seed: number;
  version: string;
};
const periods = ["Full game", "Q1", "Q2", "Q3", "Q4"];
const monthName = (key: string) =>
  new Date(
    key.slice(0, 4) + "-" + key.slice(4) + "-01T12:00Z",
  ).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const dayName = (s: string) =>
  s.slice(0, 4) + "-" + s.slice(4, 6) + "-" + s.slice(6);
export function ScoreLab() {
  const d = useDesk();
  const q = useApi<Archive>("research/score-replay", 3600000);
  const [filters, save] = useView("score.replay.v1", {
    team: "0",
    month: "all",
    period: periods[0],
    order: "recent",
  });
  const [gameId, pick] = useView("score.replay.game", "");
  function update(v: Partial<typeof filters>) {
    save({ ...filters, ...v });
    pick("");
  }
  if (!q.data)
    return q.isError ? (
      <Empty>Historical score archive unavailable.</Empty>
    ) : (
      <Wait error={false} />
    );
  const { games, folds, draws, seed, version } = q.data;
  const team = +filters.team;
  const period = periods.indexOf(filters.period);
  const scope = games.filter(
    (g) => filters.month === "all" || g.day.startsWith(filters.month),
  );
  const result = evaluateScores(scope, folds, period, team);
  const rows = result?.observations ?? [];
  const errors = new Map<string, number>();
  for (const row of rows)
    errors.set(row.game.id, Math.max(row.error, errors.get(row.game.id) ?? 0));
  const choices = scope.filter((g) => errors.has(g.id)).reverse();
  if (filters.order === "error")
    choices.sort((a, b) => errors.get(b.id)! - errors.get(a.id)!);
  const g = choices.find((x) => x.id === gameId) ?? choices[0];
  const selected = g ? choices.indexOf(g) : 0;
  const fold = g && folds.find((f) => f.month === g.day.slice(0, 6));
  const codes = new Map(d.teams.map((t) => [t.id, t.code]));
  const min = g ? Math.min(...g.low[period], ...g.actual[period]) - 3 : 0;
  const max = g ? Math.max(...g.high[period], ...g.actual[period]) + 3 : 1;
  const left = (n: number) => ((n - min) / (max - min)) * 100 + "%";
  return (
    <div className="score-lab">
      <div className="line">
        <h2>2025–26 scoring replay</h2>
        <small>
          Regular season · Development only · Live predictions disabled
        </small>
      </div>
      <div className="line">
        <Tabs
          items={periods}
          value={filters.period}
          change={(period) => update({ period })}
        />
        <div className="score-filters">
          <Select
            label="Replay team"
            value={filters.team}
            items={[
              [0, "All teams"],
              ...d.teams.map((t) => [t.id, t.name] as [number, string]),
            ]}
            onChange={(team) => update({ team })}
          />
          <Select
            label="Replay month"
            value={filters.month}
            items={[
              ["all", "All months"],
              ...folds.map(
                (f) => [f.month, monthName(f.month)] as [string, string],
              ),
            ]}
            onChange={(month) => update({ month })}
          />
        </div>
      </div>
      {!result || !g || !fold ? (
        <Empty>No completed games match these filters.</Empty>
      ) : (
        <>
          <Panel
            title="How close were the simulations?"
            action={
              <small>
                {choices.length.toLocaleString()} games ·{" "}
                {result.n.toLocaleString()} team scores
              </small>
            }
          >
            <div className="score-cards">
              {[
                [fmt(result.mae, 2), "Avg error · points"],
                [fmt(result.baseline, 2), "Baseline error"],
                [pct(result.coverage), "Inside 80% range"],
                [fmt(result.width), "Avg range width"],
              ].map(([value, name]) => (
                <div key={name}>
                  <small>{name}</small>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>
            <p>
              {result.mae === result.baseline
                ? "The average errors matched."
                : "Simulation error was " +
                  fmt(Math.abs(result.baseline - result.mae), 2) +
                  " points " +
                  (result.mae < result.baseline ? "lower" : "higher") +
                  " than the historical average baseline."}{" "}
              {team
                ? "Only " + codes.get(team) + " scores count here."
                : "Both teams count separately."}
            </p>
          </Panel>
          <Panel
            title="Inspect a completed game"
            action={
              <Select
                label="Order games"
                items={[
                  ["recent", "Newest first"],
                  ["error", "Largest miss first"],
                ]}
                value={filters.order}
                onChange={(order) => update({ order })}
              />
            }
          >
            <div className="replay-picker">
              <button
                aria-label="Previous replay"
                disabled={!selected}
                onClick={() => pick(choices[selected - 1].id)}
              >
                ←
              </button>
              <Select
                label="Replay game"
                value={g.id}
                items={choices.map((x) => [
                  x.id,
                  dayName(x.day) +
                    " · " +
                    codes.get(x.away) +
                    " @ " +
                    codes.get(x.home),
                ])}
                onChange={pick}
              />
              <button
                aria-label="Next replay"
                disabled={selected >= choices.length - 1}
                onClick={() => pick(choices[selected + 1].id)}
              >
                →
              </button>
              <a href={"#matches/" + g.id}>Game report ↗</a>
            </div>
            <div className="score-key">
              <span>Central 80% range</span>
              <span>Simulated mean</span>
              <span>Actual score</span>
            </div>
            {[1, 0].map((i) => {
              const id = i ? g.away : g.home,
                actual = g.actual[period][i],
                avg = g.mean[period][i],
                lo = g.low[period][i],
                hi = g.high[period][i];
              return (
                <div className="score-row" key={id}>
                  <TeamMark id={id} />
                  <div className="score-track" aria-hidden="true">
                    <i style={{ left: left(lo), width: left(min + hi - lo) }} />
                    <b style={{ left: left(avg) }} />
                    <em style={{ left: left(actual) }} />
                  </div>
                  <div className="score-values">
                    <span>
                      Mean <b>{fmt(avg)}</b>
                    </span>
                    <span>
                      Actual <b>{actual}</b>
                    </span>
                    <span>
                      Range{" "}
                      <b>
                        {lo}–{hi}
                      </b>
                    </span>
                    <span>
                      Miss <b>{fmt(Math.abs(actual - avg))}</b>
                    </span>
                  </div>
                </div>
              );
            })}
            <small>
              {draws.toLocaleString()} simulations · {filters.period} ·{" "}
              {period ? "Regulation period only" : "Includes overtime"} · NBA
              dates
            </small>
          </Panel>
          <details>
            <summary>Method, training history and download</summary>
            <p>
              Each month uses earlier games to estimate scoring from team
              strength and recent scoring histories. Each draw adds a previous
              game’s eight quarter errors together as one sample. Tied
              regulation scores use historical overtime totals.
            </p>
            <p>
              Average error is the mean absolute difference between simulated
              means and actual team scores. The baseline uses the training
              sample’s average for the same period and home or away role. The
              range spans the 10th to 90th percentiles. Historical corrections
              may affect these results.
            </p>
            <p>
              {monthName(fold.month)} · {fold.fit} training games ·{" "}
              {fold.calibration} calibration games · {fold.test} replay games ·{" "}
              {fold.overtime} overtime examples
            </p>
            <small>
              Run {version} · Seed {seed} ·{" "}
            </small>
            <a
              href="/api/v1/research/score-replay"
              download="score-replay.json"
            >
              Download full archive ↓
            </a>
          </details>
        </>
      )}
    </div>
  );
}
