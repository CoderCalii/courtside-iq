import { playerChoices, playerPath } from "./integrity";
import { useState } from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
} from "recharts";
import {
  useDesk,
  useView,
  useApi,
  Data,
  Panel,
  Table,
  TeamMark,
  TeamSelect,
  Select,
  PlayerName,
  Tabs,
  Empty,
  Wait,
  fmt,
  pct,
  go,
} from "./shared";
import { rolling, ranked } from "./trends";

const teams = [
  ["margin", "Point margin"],
  ["score", "Points scored"],
  ["against", "Points allowed"],
];
const players = [
  ["points", "Points"],
  ["rebounds", "Rebounds"],
  ["assists", "Assists"],
  ["steals", "Steals"],
  ["blocks", "Blocks"],
  ["turnovers", "Turnovers"],
];
const ranks = [
  ["margin", "Point margin"],
  ["win_rate", "Win rate"],
  ["scored", "Points scored"],
  ["allowed", "Points allowed"],
  ["offensive_rating", "Offensive rating"],
  ["defensive_rating", "Defensive rating"],
  ["margin_sd", "Margin volatility"],
];
const modes = ["Teams", "Players", "Rankings"];
const initial = {
  mode: "Teams",
  left: "",
  right: "",
  one: "",
  two: "",
  metric: "margin",
  span: "5",
  venue: "all",
  start: "",
  end: "",
  limit: "30",
  conference: "All",
  minimum: "1",
  period: "0",
};
type Config = typeof initial;
type Saved = { name: string; config: Config; season: number; stage: string };
const storeKey = "desk.analytics.v1";
function load(): Saved[] {
  try {
    const list = JSON.parse(localStorage.getItem(storeKey) || "[]");
    return Array.isArray(list)
      ? list.filter((x) => x?.config && modes.includes(x.config.mode))
      : [];
  } catch {
    return [];
  }
}
function Trend({
  series,
  names,
  span,
  metric,
}: {
  series: ReturnType<typeof rolling>[];
  names: string[];
  span: number;
  metric: string;
}) {
  const length = Math.max(...series.map((x) => x.length));
  const data = Array.from({ length }, (_, i) => ({
    index: i - length + 1,
    a: series[0].at(i - length)?.value,
    b: series[1].at(i - length)?.value,
  }));
  const colors = ["#ff925c", "#62dacf"];
  if (!data.some((x) => x.a != null || x.b != null))
    return (
      <Empty>
        No complete {span}-game windows. Choose a shorter average or widen the
        date range.
      </Empty>
    );
  return (
    <>
      <div className="trend-key">
        {names.map((name, i) => (
          <b key={i} style={{ color: colors[i] }}>
            {name} · {series[i].length}{" "}
            {series[i].length === 1 ? "game" : "games"}
            {!series[i].some((pt) => pt.value != null) && (
              <small style={{ display: "block" }}>
                No complete {span}-game window. Choose a shorter average.
              </small>
            )}
          </b>
        ))}
      </div>
      {data.filter((x) => x.a != null || x.b != null).length < 2 ? (
        <p>
          One window cannot show a trend. Compare the samples below or increase
          History.
        </p>
      ) : (
        <ResponsiveContainer width="100%" height={245}>
          <LineChart
            data={data}
            margin={{ top: 12, right: 18, left: -10, bottom: 0 }}
          >
            <CartesianGrid vertical={false} stroke="#323945" />
            <XAxis
              dataKey="index"
              stroke="#9da9b9"
              fontSize={11}
              minTickGap={20}
            />
            <YAxis
              domain={["auto", "auto"]}
              stroke="#9da9b9"
              fontSize={11}
              width={56}
              tickFormatter={(v) => String(+v.toFixed(1))}
            />
            {metric === "margin" && (
              <ReferenceLine y={0} stroke="#8894a4" strokeDasharray="4 4" />
            )}
            <Tooltip
              content={({ active, label }) =>
                active ? (
                  <div className="trend-tip">
                    {series.map((s, i) => {
                      const pt = s.at(Number(label) - 1);
                      return (
                        pt && (
                          <div key={i} style={{ color: colors[i] }}>
                            {names[i]} · {pt.game.date} · {fmt(pt.value)}
                          </div>
                        )
                      );
                    })}
                  </div>
                ) : null
              }
            />
            {["a", "b"].map((k, i) => (
              <Line
                key={k}
                type="linear"
                dataKey={k}
                stroke={colors[i]}
                strokeWidth={2.4}
                dot={data.length < 35 ? { r: 3 } : false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      )}
      <small>
        Games before the latest appearance (0). Each point averages {span}{" "}
        consecutive {span === 1 ? "game" : "games"}. Dates can differ between
        sides. Missing values leave gaps.
      </small>
    </>
  );
}

function League({
  c,
  patch,
  query,
}: {
  c: Config;
  patch: (v: Partial<Config>) => void;
  query: string;
}) {
  const q = useApi<Data[]>(
    "analytics/quarter-rankings?" + query + "&period=" + c.period,
  );
  const rows = ranked(q.data ?? [], c.metric, +c.minimum, c.conference);
  const max = Math.max(1, ...rows.map((r) => Math.abs(r[c.metric])));
  const lower = ["allowed", "defensive_rating", "margin_sd"].includes(c.metric);
  const signed = c.metric === "margin";
  const title = ranks.find((r) => r[0] === c.metric)?.[1];
  return (
    <Panel title={title + " rankings"}>
      <small>
        {lower
          ? "Lower is better · Bars show relative rank"
          : signed
            ? "Point differential · Losses left, wins right"
            : "Higher is better"}
      </small>
      <div className="tools">
        <Select
          label="Period"
          value={c.period}
          items={["Full game", "Q1", "Q2", "Q3", "Q4"].map((x, i) => [i, x])}
          onChange={(period) =>
            patch({
              period,
              metric: c.metric.endsWith("rating") ? "margin" : c.metric,
            })
          }
        />
        <Select
          label="Conference"
          value={c.conference}
          items={["All", "East", "West"]}
          onChange={(conference) => patch({ conference })}
        />
        <Select
          label="Minimum games"
          value={c.minimum}
          items={[1, 5, 10, 20].map((n) => [n, "Min " + n + " GP"])}
          onChange={(minimum) => patch({ minimum })}
        />
      </div>
      <small>
        {["defensive_rating", "allowed", "margin_sd"].includes(c.metric)
          ? "Lowest first"
          : "Highest first"}{" "}
        ·{" "}
        {c.metric === "margin_sd"
          ? "Standard deviation of scoring margin"
          : c.metric.endsWith("rating")
            ? "Points per 100 estimated possessions"
            : "Ties share rank"}{" "}
        · GP = games sampled
      </small>
      {!q.data ? (
        <Wait error={q.isError} />
      ) : !rows.length ? (
        <Empty>No teams qualify. Check the minimum games and date range.</Empty>
      ) : (
        rows.map((r) => (
          <button
            className="league-rank"
            key={r.team.id}
            onClick={() => go("teams/" + r.team.id + "?" + query)}
          >
            <small>{r.rank}</small>
            <TeamMark id={r.team.id} />
            <span>
              <i
                style={{
                  width:
                    (lower
                      ? (100 * (rows.length + 1 - r.rank)) / rows.length
                      : ((signed ? 50 : 100) * Math.abs(r[c.metric])) / max) +
                    "%",
                  marginLeft: signed
                    ? 50 + Math.min(0, (50 * r[c.metric]) / max) + "%"
                    : 0,
                  background: r[c.metric] < 0 ? "#ff8989" : "var(--mint)",
                }}
              />
            </span>
            <b>
              {c.metric === "win_rate" ? pct(r[c.metric]) : fmt(r[c.metric])}
            </b>
            <small>{r.n} GP</small>
          </button>
        ))
      )}
    </Panel>
  );
}

function Pair({ c, query, ids }: { c: Config; query: string; ids: string[] }) {
  const desk = useDesk();
  const isPlayer = c.mode === "Players",
    kind = isPlayer ? "players" : "teams";
  const path = (id: string) =>
    id && ids[0] !== ids[1]
      ? isPlayer
        ? playerPath(id, query)
        : kind + "/" + id + "/scouting?" + query
      : "";
  const a = useApi(path(ids[0])),
    b = useApi(path(ids[1]));
  if (!ids[0] || !ids[1] || ids[0] === ids[1])
    return <Empty>Choose two different {kind}.</Empty>;
  if (!a.data || !b.data) return <Wait error={a.isError || b.isError} />;
  const pair = [a.data, b.data],
    names = pair.map((x, i) =>
      isPlayer
        ? x.name +
          " · " +
          (desk.teams.find((t) => String(t.id) === ids[i].split(":")[1])
            ?.code ?? "All teams")
        : x.team.code,
    );
  const metrics = isPlayer ? players : teams;
  const series = pair.map((x) => rolling(x.games, c.metric, +c.span, isPlayer));
  const subject = (x: Data, i: number) => (
    <button
      className="subject"
      onClick={() => go(kind + "/" + ids[i] + "?" + query)}
    >
      {isPlayer ? (
        <PlayerName id={ids[i].split(":")[0]} name={names[i]} />
      ) : (
        <TeamMark id={ids[i]} full />
      )}
      <small>{x.games.length} games</small>
    </button>
  );
  const extra = isPlayer
    ? [
        ["minutes", "Minutes"],
        ["fg", "Field goal %"],
        ["three", "Three-point %"],
        ["ts", "True shooting %"],
      ]
    : [
        ["offensive_rating", "Offensive rating"],
        ["defensive_rating", "Defensive rating"],
        ["pace", "Pace"],
      ];
  const log = pair
    .flatMap((x, i) => x.games.map((g: Data) => ({ g, i })))
    .sort((a, b) => b.g.date.localeCompare(a.g.date));
  return (
    <>
      <Panel
        title={
          metrics.find((m) => m[0] === c.metric)?.[1] +
          " · " +
          c.span +
          "-game average"
        }
        action={
          !isPlayer ? (
            <button
              className="more"
              onClick={() =>
                document.getElementById("filtered-report")?.scrollIntoView()
              }
            >
              Matchup report →
            </button>
          ) : null
        }
      >
        <Trend series={series} names={names} span={+c.span} metric={c.metric} />
      </Panel>
      <div id="filtered-report">
        <Panel
          title={isPlayer ? "Sample comparison" : "Filtered matchup report"}
        >
          <small>
            Last {c.limit} · {c.venue === "all" ? "All venues" : c.venue} ·{" "}
            {c.start || "Stage start"} to {c.end || "latest"} · NBA dates
          </small>
          <div className="side-pair">
            {pair.map((x, i) => (
              <div key={i}>{subject(x, i)}</div>
            ))}
          </div>
          {[...metrics, ...extra].map(([key, name]) => {
            const ratio = ["fg", "three", "ts"].includes(key);
            const vals = pair.map((x) =>
              isPlayer
                ? ratio
                  ? x.overall.shooting?.[key]
                  : x.overall[key]
                : ["margin", "score", "against"].includes(key)
                  ? x.record[
                      key === "score"
                        ? "scored"
                        : key === "against"
                          ? "allowed"
                          : key
                    ]
                  : x.efficiency?.[key],
            );
            const lower = ["against", "turnovers", "defensive_rating"].includes(
              key,
            );
            const show = (i: number) => (
              <b
                className={
                  vals.every(Number.isFinite) &&
                  !["pace", "minutes"].includes(key) &&
                  (lower ? vals[i] < vals[1 - i] : vals[i] > vals[1 - i])
                    ? "pos"
                    : ""
                }
              >
                {ratio ? pct(vals[i]) : fmt(vals[i])}
              </b>
            );
            return (
              <div className="metric-pair" key={key}>
                {show(0)}
                <span>{name}</span>
                {show(1)}
              </div>
            );
          })}
          <small>
            Green marks the better value. Minutes and pace are neutral. Averages
            use available records.
          </small>
        </Panel>
      </div>
      <details className="trend-log">
        <summary>Game history · {log.length} entries</summary>
        <Table
          heads={[
            "Date",
            "Subject",
            "Opponent",
            "Venue",
            ...metrics.map((x) => x[1]),
          ]}
          rows={log.map(({ g, i }) => [
            <a href={"#matches/" + g.id}>{g.date}</a>,
            names[i],
            <TeamMark id={g.opponent} />,
            g.venue,
            ...metrics.map(([key]) =>
              isPlayer
                ? (g.stats?.[key] ?? "—")
                : key === "margin"
                  ? g.score - g.against
                  : g[key],
            ),
          ])}
        />
      </details>
    </>
  );
}

function decodeView(value: string | null): Config | null {
  if (!value) return null;
  try {
    const conf = JSON.parse(value);
    if (
      !Object.keys(initial).every(
        (k) => typeof conf[k] === "string" && /^[a-zA-Z0-9_:-]*$/.test(conf[k]),
      )
    )
      return null;
    if (
      !modes.includes(conf.mode) ||
      !["all", "home", "away"].includes(conf.venue) ||
      ![1, 3, 5, 10, 20].includes(+conf.span) ||
      ![5, 10, 20, 30, 50, 100].includes(+conf.limit)
    )
      return null;
    if (![...teams, ...players, ...ranks].some(([k]) => k === conf.metric))
      return null;
    return Object.fromEntries(
      Object.keys(initial).map((k) => [k, conf[k]]),
    ) as Config;
  } catch {
    return null;
  }
}
export function Explorer({
  scope,
  shared,
}: {
  shared: string | null;
  scope: (season: number, stage: string) => void;
}) {
  const d = useDesk();
  const [c, saveConfig] = useView(
    "analytics.config",
    decodeView(shared) ?? initial,
    !shared,
  );
  function set(next: Config) {
    saveConfig(next);
    if (shared) {
      const params = new URLSearchParams(d.params);
      params.set("view", JSON.stringify(next));
      history.replaceState(history.state, "", "#analytics?" + params);
    }
  }
  const [shareLink, copy] = useState("");

  const [saved, remember] = useState(load),
    [name, rename] = useState(""),
    [message, notify] = useState("");
  const player = c.mode === "Players",
    rank = c.mode === "Rankings";
  const directory = useApi<Data[]>(player ? "directory?" + d.params : "");
  const choices = player
    ? playerChoices(directory.data ?? [], d.teams)
    : d.teams.map((t) => [String(t.id), t.name] as [string, string]);
  const defaults = choices.filter(([id]) => !id.includes(":"));
  const ids = (player ? [c.one, c.two] : [c.left, c.right]).map(
    (id, i) => id || defaults[i]?.[0] || "",
  );
  const valid = ids.every((id) => choices.some((x) => x[0] === id));
  const fields = (a: string, b: string) =>
    player ? { one: a, two: b } : { left: a, right: b };
  const patch = (v: Partial<Config>) => {
    copy("");
    set({ ...c, ...v });
    notify("");
  };
  const options = rank
    ? ranks.filter(([k]) => c.period === "0" || !k.endsWith("rating"))
    : player
      ? players
      : teams;
  const query =
    d.params +
    "&venue=" +
    c.venue +
    "&window=" +
    c.limit +
    (c.start ? "&start=" + c.start : "") +
    (c.end ? "&end=" + c.end : "");
  const invalid = c.start && c.end && c.start > c.end;
  function persist(next: Saved[]) {
    try {
      localStorage.setItem(storeKey, JSON.stringify(next));
      remember(next);
      notify("Saved views updated.");
    } catch {
      notify("Browser storage unavailable.");
    }
  }
  function save() {
    const label = name.trim();
    if (!label || saved.some((s) => s.name === label)) {
      notify("Enter a unique view name.");
      return;
    }
    persist([
      ...saved,
      {
        name: label,
        config: rank ? c : { ...c, ...fields(ids[0], ids[1]) },
        season: d.season,
        stage: d.stage,
      },
    ]);
    rename("");
  }
  const Pick = player ? Select : TeamSelect;
  const [expanded, expand] = useView("analytics.expanded", false);
  const [term, search] = useView("analytics.search", "");
  const normalize = (text: string) =>
    text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const matches = choices.filter(([, name]) =>
    normalize(name).includes(normalize(term.trim())),
  );
  return (
    <div className="explorer">
      <Tabs
        items={modes}
        value={c.mode}
        change={(mode) =>
          mode !== c.mode &&
          patch({ mode, metric: mode === "Players" ? "points" : "margin" })
        }
      />
      {player && (
        <details className="find-player">
          <summary>Find a player</summary>
          <input
            type="search"
            aria-label="Player search"
            placeholder="Name or team code"
            value={term}
            onChange={(e) => search(e.target.value)}
          />
          {term.trim() && (
            <div className="player-hits">
              {matches.slice(0, 20).map(([id, name]) => (
                <div className="line" key={id}>
                  <span>{name}</span>
                  <div className="inline">
                    {["A", "B"].map((side, i) => (
                      <button
                        className="more"
                        key={side}
                        onClick={() => {
                          patch(fields(i ? ids[0] : id, i ? id : ids[1]));
                          search("");
                        }}
                      >
                        Set {side}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {matches.length === 0 && <p>No matching players.</p>}
              {matches.length > 20 && (
                <small>
                  Showing 20 of {matches.length}. Refine your search.
                </small>
              )}
            </div>
          )}
        </details>
      )}
      <div className="tools subject-tools">
        {!rank &&
          [0, 1].map((i) => (
            <label key={i}>
              {i ? "B" : "A"}{" "}
              <Pick
                value={ids[i]}
                label={"Subject " + (i ? "B" : "A")}
                items={
                  choices.some((x) => x[0] === ids[i])
                    ? choices
                    : [["", "Choose…"], ...choices]
                }
                onChange={(id) =>
                  patch(fields(i ? ids[0] : id, i ? id : ids[1]))
                }
              />
            </label>
          ))}
        {!rank && (
          <button
            className="more"
            onClick={() => patch(fields(ids[1], ids[0]))}
          >
            Swap
          </button>
        )}
        <Select
          label="Measure"
          value={c.metric}
          items={options as [string, string][]}
          onChange={(metric) => patch({ metric })}
        />
        {!rank && (
          <Select
            label="Rolling average"
            value={c.span}
            items={[1, 3, 5, 10, 20].map((n) => [n, n + "-game avg"])}
            onChange={(span) => patch({ span })}
          />
        )}
      </div>
      <button
        aria-expanded={expanded}
        className="filter-toggle"
        onClick={() => expand(!expanded)}
      >
        Filters · Last {c.limit} · {c.venue === "all" ? "All venues" : c.venue}
        {c.start || c.end ? " · Date range" : ""} {expanded ? "−" : "+"}
      </button>
      <div className={"tools history-tools" + (expanded ? " revealed" : "")}>
        <Select
          label="History"
          value={c.limit}
          items={[5, 10, 20, 30, 50, 100].map((n) => [n, "Last " + n])}
          onChange={(limit) => patch({ limit })}
        />
        <Select
          label="Venue"
          value={c.venue}
          items={[
            ["all", "All venues"],
            ["home", "Home"],
            ["away", "Away"],
          ]}
          onChange={(venue) => patch({ venue })}
        />
        <label>
          From{" "}
          <input
            type="date"
            value={c.start}
            onChange={(e) => patch({ start: e.target.value })}
          />
        </label>
        <label>
          Through{" "}
          <input
            type="date"
            value={c.end}
            onChange={(e) => patch({ end: e.target.value })}
          />
        </label>
        <button
          className="more"
          onClick={() =>
            patch({
              ...initial,
              mode: c.mode,
              metric: player ? "points" : "margin",
            })
          }
        >
          Reset
        </button>
      </div>
      <details className="views">
        <summary>Saved views · {saved.length}</summary>
        <div className="tools">
          <button
            className="more"
            disabled={!!invalid || (!rank && !valid)}
            onClick={async () => {
              const params = new URLSearchParams(d.params);
              params.set(
                "view",
                JSON.stringify(rank ? c : { ...c, ...fields(ids[0], ids[1]) }),
              );
              const url = location.href.split("#")[0] + "#analytics?" + params;
              copy(url);
              try {
                await navigator.clipboard.writeText(url);
                notify("Link copied.");
              } catch {
                notify("Select the link to copy it.");
              }
            }}
          >
            Copy analysis link
          </button>
          {shareLink && (
            <input
              readOnly
              aria-label="Analysis link"
              value={shareLink}
              onFocus={(e) => e.target.select()}
            />
          )}
          <input
            placeholder="View name"
            aria-label="View name"
            value={name}
            maxLength={50}
            onChange={(e) => rename(e.target.value)}
          />
          <button
            className="primary"
            disabled={!!invalid || (!rank && (!valid || ids[0] === ids[1]))}
            onClick={save}
          >
            Save view
          </button>
        </div>
        {saved.map((x) => (
          <div key={x.name} className="line">
            <button
              className="more"
              onClick={() => {
                copy("");
                scope(x.season, x.stage);
                set(x.config);
                notify("Opened " + x.name);
              }}
            >
              {x.name} · {x.season - 1}–{x.season} · {x.config.mode}
            </button>
            <button
              aria-label={"Remove " + x.name}
              onClick={() => persist(saved.filter((y) => y !== x))}
            >
              Remove
            </button>
          </div>
        ))}
        <small role="status">
          {message || "Stored on this device with season, stage and filters."}
        </small>
      </details>
      {invalid ? (
        <Empty>End date precedes start.</Empty>
      ) : rank ? (
        <League c={c} patch={patch} query={query} />
      ) : player && !directory.data ? (
        <Wait error={directory.isError} />
      ) : !valid ? (
        <Empty>
          Choose two available {player ? "players" : "teams"} for this season
          and stage.
        </Empty>
      ) : (
        <Pair c={c} ids={ids} query={query} />
      )}
    </div>
  );
}

export function ExploreLink({ home, away }: { home?: string; away?: string }) {
  const d = useDesk();
  const [, set] = useView("analytics.config", initial);
  return (
    <button
      className="more explore-link"
      onClick={() => {
        set(
          home && away
            ? { ...initial, left: home, right: away, limit: String(d.window) }
            : { ...initial, mode: "Players", metric: "points" },
        );
        go("analytics");
      }}
    >
      {home ? "Explore matchup trends" : "Compare players"} →
    </button>
  );
}
