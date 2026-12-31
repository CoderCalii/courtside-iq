import { TeamMark, Matchup } from "./shared";
import {
  Data,
  Panel,
  Table,
  Wait,
  date,
  fmt,
  pct,
  useApi,
  useDesk,
} from "./shared";
export function Downloads({ path }: { path: string }) {
  const url = "/api/v1/" + path + (path.includes("?") ? "&" : "?") + "format=";
  return (
    <div className="inline">
      <a href={url + "json"}>JSON ↓</a>
      <a href={url + "csv"}>CSV ↓</a>
    </div>
  );
}
export function Brief({ r, path }: { r: Data; path: string }) {
  const d = useDesk();
  return (
    <Panel title="Matchup report" action={<Downloads path={path} />}>
      <p>
        {r.frozen_at ? "Frozen pregame" : "Generated"}{" "}
        {date(r.frozen_at || r.created, d.tz, {
          dateStyle: "medium",
          timeStyle: "short",
        })}{" "}
        · Last {r.window} games · {r.stage}
      </p>
      {r.insights.length > 0 && (
        <div className="duel">
          <div>
            <TeamMark id={r.home.team.id} />
            <small>Home · Away</small>
            <TeamMark id={r.away.team.id} />
          </div>
          {r.insights.map((i: Data) => {
            const lead = i.higher_performance;
            const quarter = /^Q[1-4] margin/.test(i.measure);
            return (
              <div key={i.measure}>
                {["home", "label", "away"].map((side) =>
                  side === "label" ? (
                    <span key={side}>
                      {i.measure}
                      <small>
                        {lead
                          ? lead + " by " + fmt(Math.abs(i.difference))
                          : "Even"}{" "}
                        · {i.home_n}/{i.away_n} games
                      </small>
                    </span>
                  ) : (
                    <b
                      key={side}
                      className={
                        quarter
                          ? i[side] > 0
                            ? "heat"
                            : i[side] < 0
                              ? "cold"
                              : ""
                          : lead === r[side].team.code
                            ? "pos"
                            : ""
                      }
                    >
                      {fmt(i[side])}
                    </b>
                  ),
                )}
              </div>
            );
          })}
        </div>
      )}
      <p>
        Lower defensive rating is better. Projections are withheld pending
        validation.
      </p>
      {r.warnings.length > 0 && (
        <ul>
          {r.warnings.map((x: string) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
const checks: Record<string, string> = {
  holdout_n: "400 games",
  class_support: "25 per outcome",
  calibration: "Calibration",
  beats_baselines: "Baseline scores",
  loss_interval: "Loss interval",
  walk_forward: "Walk-forward",
};
function Monitor({ r }: { r: Data }) {
  const d = useDesk(),
    c = r.coverage;
  const stamp = (s: string) =>
    date(s, d.tz, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  const count = (w?: Data) =>
    !w?.n
      ? "—"
      : w.correct +
        " / " +
        w.n +
        (w.n >= 10 ? " · " + pct(w.correct / w.n) : "");
  return (
    <>
      <Panel title="Capture monitor">
        {c ? (
          <>
            {c.worker && (
              <p role="status" className={c.worker.healthy ? "" : "cold"}>
                {c.worker.paused
                  ? "Provider requests paused"
                  : c.worker.heartbeat_age_seconds == null
                    ? "No worker heartbeat"
                    : c.worker.heartbeat_age_seconds >= 240
                      ? "Worker heartbeat overdue"
                      : c.worker.overdue
                        ? "Update queue overdue"
                        : "Worker active"}
                {c.worker.heartbeat_age_seconds != null &&
                  " · Last heartbeat " +
                    Math.floor(c.worker.heartbeat_age_seconds / 60) +
                    " min ago"}
              </p>
            )}
            <div className="capture-kpis">
              {[
                [c.captured, "Recorded"],
                [c.missing.length, "Uncovered"],
                [c.open, "Open now"],
              ].map(([v, k]) => (
                <div key={k}>
                  <strong>{v}</strong>
                  <small>{k}</small>
                </div>
              ))}
            </div>
            <p>
              {c.next ? (
                <>
                  {c.open ? "Window open" : "Next window"} ·{" "}
                  <Matchup home={c.next.home} away={c.next.away} /> ·{" "}
                  {stamp(c.next.opens)} – {stamp(c.next.closes)} {d.tz}
                </>
              ) : (
                "No upcoming capture window on file."
              )}
            </p>
            <small>
              Regular season · Complete windows since {stamp(c.since)} · Up to
              30 days
            </small>
            {!!c.missing.length && (
              <details>
                <summary>Inspect uncovered games ({c.missing.length})</summary>
                <p>
                  These scheduled windows closed without a matching record.
                  Schedule changes or missing receipts can prevent capture.
                </p>
                <Table
                  heads={[
                    "Matchup",
                    "Tip",
                    "Window closed",
                    "Schedule receipt",
                  ]}
                  rows={c.missing.map((g: Data) => [
                    <a href={"#matches/" + g.id}>
                      <Matchup away={g.away} home={g.home} />
                    </a>,
                    stamp(g.tip),
                    stamp(g.closes),
                    g.receipt_seen ? "Recorded · review" : "No fresh receipt",
                  ])}
                />
              </details>
            )}
          </>
        ) : (
          <p>No eligible capture run reported.</p>
        )}
      </Panel>
      <Panel
        title="Release checks"
        action={<span className="cold">Live predictions disabled</span>}
      >
        <p>
          Historical checks by version. Every market also needs independent
          pregame validation and manual approval.
        </p>
        {r.historical_holdout.length ? (
          <Table
            heads={[
              "Market",
              "Checks",
              "Max ECE",
              "Outstanding historical checks",
            ]}
            rows={r.historical_holdout.map((m: Data) => {
              const missing = Object.keys(checks).filter(
                (k) => m.checks?.[k] !== true,
              );
              return [
                <span>
                  {m.market.toUpperCase()} <small>{m.run.slice(0, 8)}</small>
                </span>,
                6 - missing.length + " / 6",
                pct(m.max_ece),
                missing.map((k) => checks[k]).join(" · ") || "None",
              ];
            })}
          />
        ) : (
          <p>Awaiting historical evaluation.</p>
        )}
      </Panel>
      {r.markets.length > 0 && (
        <Panel title="Rolling accuracy">
          <small>
            Correct / graded by tip time · Percentages from 10 games · All
            seasons
          </small>
          <Table
            heads={["Market", "7 days", "30 days", "90 days", "Loss drift"]}
            rows={r.markets.map((m: Data) => [
              <span>
                {m.market.toUpperCase()} <small>{m.version.slice(0, 8)}</small>
              </span>,
              ...[7, 30, 90].map((n) => count(m.windows?.[n])),
              m.calibrated.drift === "review" ? (
                <strong className="cold">Review</strong>
              ) : m.calibrated.drift === "insufficient" ? (
                "Needs 100 games"
              ) : (
                "No alert"
              ),
            ])}
          />
        </Panel>
      )}
    </>
  );
}
export function Results() {
  const q = useApi("results", 60000),
    r = q.data,
    d = useDesk();
  if (!r) return <Wait error={q.isError} />;

  return (
    <>
      <Panel title="Pregame forecasts" action={<Downloads path="results" />}>
        <p>
          {r.counts.graded} graded {r.counts.graded === 1 ? "game" : "games"} ·{" "}
          {r.counts.pending} pending · {r.counts.excluded} excluded
        </p>
        <p>
          Experimental forecasts stay hidden until final scores are verified.
        </p>
        <details>
          <summary>How grading works</summary>
          <p>
            Forecasts are recorded 45–60 minutes before eligible regular-season
            games. Full games include overtime. Each quarter is scored
            separately and can end tied.
          </p>
        </details>
        <a href="#backtesting">View historical backtests →</a>
      </Panel>
      <Monitor r={r} />
      {r.markets.length > 0 && (
        <Panel title="Graded forecasts by market">
          {r.markets.some((m: Data) => m.calibrated.n < 10) && (
            <p>
              Preliminary · Fewer than 10 games in some markets. Counts shown
              for small samples.
            </p>
          )}
          <Table
            heads={["Market", "Graded", "Accuracy", "Log loss"]}
            rows={r.markets.map((m: Data) => [
              m.market === "game" ? "Full game" : m.market.toUpperCase(),
              m.calibrated.n,
              <span className="accuracy-bar">
                {m.calibrated.n < 10 && m.calibrated.accuracy != null ? (
                  <>
                    {Math.round(m.calibrated.n * m.calibrated.accuracy)} of{" "}
                    {m.calibrated.n} correct
                  </>
                ) : (
                  <>
                    {" "}
                    {m.calibrated.accuracy != null && (
                      <meter
                        min={0}
                        max={1}
                        value={m.calibrated.accuracy}
                        aria-label={m.market + " accuracy"}
                      />
                    )}{" "}
                    {pct(m.calibrated.accuracy)}
                  </>
                )}
              </span>,
              fmt(m.calibrated.log_loss, 3),
            ])}
          />
          {r.markets.some((m: Data) => m.calibrated.n < 100) && (
            <p>
              Drift needs 100 graded games per market and version. Smaller
              samples are preliminary.
            </p>
          )}
          <details>
            <summary>Versions and baseline comparisons</summary>
            <Table
              heads={[
                "Market",
                "Version",
                "Method",
                "Games",
                "Accuracy",
                "Log loss",
                "Brier",
                "Max ECE",
                "Drift",
              ]}
              rows={r.markets.flatMap((m: Data) =>
                ["calibrated", "frequency", "elo"].map((k) => [
                  m.market.toUpperCase(),
                  m.version,
                  k,
                  m[k].n,
                  pct(m[k].accuracy),
                  fmt(m[k].log_loss, 3),
                  fmt(m[k].brier, 3),
                  pct(m[k].max_ece),
                  m[k].drift,
                ]),
              )}
            />
          </details>
          <details>
            <summary>How to read these metrics</summary>
            <p>
              Lower loss, Brier score and calibration error are better. A rise
              of at least 0.05 in average log loss across two consecutive groups
              of 50 games flags a review.
            </p>
          </details>
        </Panel>
      )}

      {r.markets.length > 0 && (
        <Panel title="Calibration · Experimental model">
          <details>
            <summary>Show probability bands</summary>
            <Table
              heads={[
                "Market",
                "Version",
                "Outcome",
                "Probability band",
                "Games",
                "Mean forecast",
                "Observed",
              ]}
              rows={r.markets.flatMap((m: Data) =>
                Object.entries(
                  m.calibrated.reliability as Record<string, Data>,
                ).flatMap(([name, v]) =>
                  v.bins.map((b: Data) => [
                    m.market,
                    m.version,
                    name,
                    b.bin * 10 + "–" + (b.bin + 1) * 10 + "%",
                    b.n,
                    pct(b.expected),
                    pct(b.observed),
                  ]),
                ),
              )}
            />
          </details>
        </Panel>
      )}
      {r.historical_holdout.length > 0 && (
        <Panel title="Historical comparison · Holdout">
          <p>
            Log loss on the same archived games for each market. Accuracy and
            maximum calibration error refer to the calibrated model. These
            replays are excluded from prospective results.
          </p>
          <Table
            heads={[
              "Market",
              "Games",
              "Frequency",
              "Elo",
              "Logistic",
              "Calibrated",
              "Accuracy",
              "Max ECE",
              "Version",
            ]}
            rows={r.historical_holdout.map((x: Data) => [
              x.market.toUpperCase(),
              x.n,
              ...["frequency", "elo", "logistic", "calibrated"].map((k) =>
                fmt(x.loss[k], 4),
              ),
              pct(x.accuracy),
              pct(x.max_ece),
              x.version,
            ])}
          />
        </Panel>
      )}
      {r.history.length > 0 && (
        <Panel title="Forecast history">
          <Table
            heads={[
              "Game",
              "Issued",
              "Market",
              "State",
              "Home",
              "Away",
              "Tie",
              "Actual",
              "Revision",
            ]}
            rows={r.history.map((x: Data) => [
              <a href={"#matches/" + x.game}>
                <Matchup away={x.away} home={x.home} />
              </a>,
              date(x.issued, d.tz, { dateStyle: "short", timeStyle: "short" }),
              x.market,
              x.state,
              ...[0, 1, 2].map((i) => pct(x.distribution?.calibrated[i])),
              x.actual || "—",
              x.revisions.length || "—",
            ])}
          />
        </Panel>
      )}
    </>
  );
}
