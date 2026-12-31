import { Matchup } from "./shared";
import { useView } from "./shared";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import {
  useApi,
  useDesk,
  Data,
  Panel,
  Stats,
  Table,
  Select,
  Tabs,
  Wait,
  Empty,
  fmt,
  pct,
  go,
  date,
} from "./shared";
const titles: Record<string, string> = {
  game: "Full game",
  q1: "Q1",
  q2: "Q2",
  q3: "Q3",
  q4: "Q4",
};
const methods: Record<string, string> = {
  frequency: "Class frequency",
  elo: "Elo logistic",
  logistic: "Logistic",
  calibrated: "Calibrated logistic",
  boosting: "Gradient boosting",
};
const criteria: Record<string, string> = {
  holdout_n: "At least 400 test games",
  class_support: "At least 25 results per outcome",
  calibration: "Maximum class ECE ≤ 5%",
  beats_baselines: "Lower Brier and log loss than both baselines",
  loss_interval: "95% loss interval below zero",
  walk_forward: "Walk-forward improvement over frequency",
  prospective_evidence: "Prospective evaluation",
};
function period(s: Data) {
  return s.start + " – " + s.end + " · " + s.n + " games";
}
function label(s: string) {
  return s === "walk_forward"
    ? "Walk-forward · all months"
    : s === "holdout"
      ? "Final holdout"
      : s.slice(0, 4) + "-" + s.slice(4);
}
export function Lab({ test }: { test: boolean }) {
  const [run, R] = useView("lab.run." + test, ""),
    [market, M] = useView("lab.market." + test, "game"),
    [split, S] = useView("lab.split." + test, "holdout"),
    [offset, O] = useView("lab.offset." + test, 0),
    [outcome, C] = useView("lab.outcome." + test, "home");
  const d = useDesk(),
    catalog = useApi("models" + (run ? "?run=" + run : "")),
    data = catalog.data,
    selected = data?.selected;
  const detail = useApi(
    selected ? "models/" + market + "/performance?run=" + selected : "",
  );
  const history = useApi(
    test && selected
      ? "models/" +
          market +
          "/replay?run=" +
          selected +
          "&split=" +
          split +
          "&offset=" +
          offset +
          "&limit=15"
      : "",
  );
  if (!data) return <Wait error={catalog.isError} />;
  if (!selected)
    return <Empty>No archived evaluations. Live predictions disabled.</Empty>;
  const active = data.runs.find((x: Data) => x.id === selected),
    meta = active.config;
  const versions = detail.data?.versions,
    splits = detail.data?.splits,
    hold = splits?.holdout,
    report = splits?.[test ? split : "holdout"],
    scored = report?.scores.calibrated,
    model = versions?.holdout;

  const markets = Object.keys(titles);
  const choose = (m: string) => {
    M(m);
    C("home");
    O(0);
  };
  const bins = scored?.classes[outcome]?.bins ?? [];
  return (
    <>
      <div className="line">
        <div className="inline">
          <span className="pill">Retrospective</span>
          <small>Regular season · Live predictions disabled</small>
        </div>
        <Select
          label="Training run"
          value={selected}
          items={data.runs.map((x: Data) => [
            x.id,
            x.config.protocol +
              " · " +
              date(x.created, d.tz, {
                dateStyle: "medium",
                timeStyle: "short",
              }),
          ])}
          onChange={(v) => {
            R(v);
            S("holdout");
            O(0);
          }}
        />
      </div>
      <p>
        Historical replay only. Original feed timing is unknown. We excluded{" "}
        {meta.history_excluded} games without verified end times from team
        history.
      </p>
      {!test && (
        <Panel
          title="Prediction markets"
          action={
            <button className="more" onClick={() => go("backtesting")}>
              Backtesting →
            </button>
          }
        >
          <Table
            mobile={4}
            heads={[
              "Market",
              "Status",
              "Review",
              "Holdout",
              "Accuracy",
              "Log loss",
              "Brier",
              "Max ECE",
            ]}
            rows={markets.map((k) => {
              const m = data.markets[k];
              return [
                <button className="link" onClick={() => choose(k)}>
                  {titles[k]}
                </button>,
                m.status.toLowerCase(),
                m.quality.replaceAll("_", " ").toLowerCase(),
                m.n,
                pct(m.accuracy),
                fmt(m.log_loss, 4),
                fmt(m.brier, 4),
                pct(m.max_ece),
              ];
            })}
          />
          <p>
            Full game includes overtime. Each quarter uses its own points and
            includes ties. Compare losses within a market only.
          </p>
        </Panel>
      )}
      <div className="tools">
        <Tabs
          items={Object.values(titles)}
          value={titles[market]}
          change={(name) => choose(markets.find((k) => titles[k] === name)!)}
        />
        {test && splits && (
          <Select
            label="Evaluation period"
            items={[
              "holdout",
              "walk_forward",
              ...Object.keys(versions).filter((v) => v !== "holdout"),
            ].map((v) => [v, label(v)])}
            value={split}
            onChange={(v) => {
              S(v);
              O(0);
            }}
          />
        )}
      </div>
      {!report ? (
        <Wait error={detail.isError} />
      ) : test ? (
        <>
          <Panel
            title={titles[market] + " · " + label(split)}
            action={<small>{scored.n} games</small>}
          >
            <Table
              heads={[
                "Estimator",
                "Accuracy",
                "Balanced",
                "Log loss ↓",
                "Brier ↓",
                "Max ECE ↓",
              ]}
              rows={Object.entries(report.scores).map(
                ([k, m]: [string, any]) => [
                  methods[k],
                  pct(m.accuracy),
                  pct(m.balanced_accuracy),
                  fmt(m.log_loss, 4),
                  fmt(m.brier, 4),
                  pct(m.max_ece),
                ],
              )}
            />
            <p>
              Calibrated minus frequency log loss · paired 95% date bootstrap
              interval{" "}
              {report.delta_ci
                ? "[" +
                  report.delta_ci.map((v: number) => fmt(v, 4)).join(", ") +
                  "]"
                : "unavailable"}
              . Negative favors the calibrated model.
            </p>
          </Panel>
          <div className="columns">
            <Panel
              title="Calibration"
              action={
                <Select
                  label="Outcome"
                  value={outcome}
                  items={model.classes}
                  onChange={C}
                />
              }
            >
              <div className="chart">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={bins.map((b: Data) => ({ ...b, ideal: b.predicted }))}
                    margin={{ top: 12, right: 14, left: -15, bottom: 8 }}
                  >
                    <CartesianGrid stroke="#292f39" />
                    <XAxis
                      type="number"
                      dataKey="predicted"
                      domain={[0, 1]}
                      tickFormatter={(v) => Math.round(v * 100) + "%"}
                    />
                    <YAxis
                      domain={[0, 1]}
                      tickFormatter={(v) => Math.round(v * 100) + "%"}
                    />
                    <Tooltip
                      contentStyle={{
                        background: "#15181e",
                        border: "1px solid #343942",
                      }}
                      formatter={(v) => pct(Number(v))}
                      labelFormatter={(v) => "Predicted " + pct(Number(v))}
                    />
                    <Line
                      dataKey="ideal"
                      stroke="#94a0af"
                      strokeDasharray="4 4"
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      dataKey="observed"
                      stroke="#ff8248"
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <p>
                Observed vs predicted rate · 10 equal-width bins. Empty bins
                omitted. Dashed line indicates perfect calibration.
              </p>
            </Panel>
            <Panel title="Confusion matrix">
              <Table
                heads={["Actual ↓ / Pick →", ...model.classes]}
                rows={scored.confusion.map((r: number[], i: number) => [
                  model.classes[i],
                  ...r,
                ])}
              />
              <p>
                Rows count actual outcomes. Columns use the highest calibrated
                probability.
              </p>
            </Panel>
          </div>
          <Panel title="Class performance">
            <Table
              heads={[
                "Outcome",
                "Cases",
                "Precision",
                "Recall",
                "F1",
                "ROC AUC",
                "ECE",
              ]}
              rows={Object.entries(scored.classes).map(
                ([k, v]: [string, any]) => [
                  k,
                  v.n,
                  pct(v.precision),
                  pct(v.recall),
                  fmt(v.f1, 3),
                  fmt(v.auc, 3),
                  pct(v.ece),
                ],
              )}
            />
          </Panel>
          <Panel
            title="Historical replay"
            action={<small>US game dates · Calibrated probabilities</small>}
          >
            {!history.data ? (
              <Wait error={history.isError} />
            ) : (
              <Table
                heads={[
                  "Date",
                  "Away @ Home",
                  "Home",
                  "Away",
                  ...(market === "game" ? [] : ["Tie"]),
                  "Actual",
                ]}
                rows={history.data.items.map((r: Data) => [
                  r.date,
                  <button
                    className="link"
                    onClick={() => go("matches/" + r.game)}
                  >
                    <Matchup away={r.away} home={r.home} />
                  </button>,
                  ...r.probabilities.calibrated.map(pct),
                  r.actual,
                ])}
              />
            )}
            <div className="line">
              <button
                className="more"
                disabled={!offset}
                onClick={() => O(offset - 15)}
              >
                ← Previous
              </button>
              <small>
                {offset + 1}–{Math.min(offset + 15, scored.n)} of {scored.n}
              </small>
              <button
                className="more"
                disabled={offset + 15 >= scored.n}
                onClick={() => O(offset + 15)}
              >
                Next →
              </button>
            </div>
          </Panel>
        </>
      ) : (
        <>
          <div className="columns">
            <Panel title={titles[market] + " · Promotion checks"}>
              <Table
                heads={["Requirement", "Result"]}
                rows={Object.entries(hold.gate.checks).map(([k, v]) => [
                  criteria[k],
                  <span className={v ? "pos" : "neg"}>
                    {v ? "Passed" : "Unmet"}
                  </span>,
                ])}
              />
            </Panel>
            <Panel title="Final model">
              <Stats
                items={[
                  ["Temperature", fmt(model.temperature, 3)],
                  ["Input count", model.features.length],
                ]}
              />
              <p>Fit · {period(model.fit)}</p>
              <p>Calibration · {period(model.calibration)}</p>
              <p>Holdout · {period(model.test)}</p>
              <p>Version · {model.version}</p>
              <small>Dataset · {active.dataset.slice(0, 16)}</small>
            </Panel>
          </div>
          <Panel title="Standardized coefficients">
            <Table
              heads={[
                "Input",
                ...(market === "game" ? ["Away vs home"] : model.classes),
              ]}
              rows={model.features.map((k: string, i: number) => [
                k.replaceAll("_", " "),
                ...model.logistic.weights.map((w: number[]) => fmt(w[i], 4)),
              ])}
            />
            <p>
              Coefficients before temperature scaling. Gaps are home minus away.
              Elo restarts each season. Margin windows use the latest eligible
              games.
            </p>
          </Panel>
          <Panel title="Training history">
            <Table
              heads={["Fold", "Fit", "Calibration", "Evaluation"]}
              rows={Object.entries(versions).map(([k, v]: [string, any]) => [
                label(k),
                period(v.fit),
                period(v.calibration),
                period(v.test),
              ])}
            />
          </Panel>
        </>
      )}
    </>
  );
}
