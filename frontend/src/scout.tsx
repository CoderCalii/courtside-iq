import { DNA, Identity } from "./ratings";
import { useComparison } from "./myDesk";
import { PlayerTrends } from "./playerTrends";
import { Verdict } from "./verdict";
import type { Game } from "./shared";
import { playerPath } from "./integrity";
import { ExploreLink } from "./explorer";
import { useView } from "./shared";
import { PlayerName } from "./shared";
import { TeamMark, TeamSelect } from "./shared";

import {
  useDesk,
  useApi,
  TeamLink,
  Tabs,
  Panel,
  Sample,
  Select,
  SortGrid,
  Stats,
  Table,
  Empty,
  Wait,
  Data,
  Team,
  go,
  fmt,
  pct,
  signed,
  date,
  localDay,
} from "./shared";
import { Chart, Form, records, GameCard } from "./league";

const rec = (r: Data) => (r.n ? r.wins + "–" + r.losses : "—");
const venueOptions: [string, string][] = [
  ["all", "All venues"],
  ["home", "Home"],
  ["away", "Away"],
];
function useProfileVenue(key: string) {
  const d = useDesk(),
    [stored, save] = useView(key, "all"),
    value = d.profileQuery.get("venue");
  return value && ["home", "away", "all"].includes(value)
    ? ([value, (venue: string) => d.changeProfile({ venue })] as const)
    : ([stored, save] as const);
}
const foldName = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
function Venue({ v, set }: { v: string; set: (s: string) => void }) {
  return <Select label="Venue" items={venueOptions} value={v} onChange={set} />;
}
export function Teams({ id }: { id?: string }) {
  const d = useDesk(),
    [term, set] = useView("scout.teams", ""),
    [conf, C] = useView("scout.conf", "All"),
    [div, D] = useView("scout.div", "All divisions");
  if (id) return <Profile key={id} id={id} />;
  const rows = records(d.teams, d.gameList).filter(
    (t) =>
      (conf === "All" || t.conference === conf) &&
      (div === "All divisions" || t.division === div) &&
      (t.code + " " + t.name).toLowerCase().includes(term.toLowerCase()),
  );
  return (
    <>
      <div className="tools directory-tools">
        <input
          type="search"
          placeholder="Find a team"
          aria-label="Find a team"
          value={term}
          onChange={(e) => set(e.target.value)}
        />
        <Tabs
          items={["All", "East", "West"]}
          value={conf}
          change={(x) => {
            C(x);
            D("All divisions");
          }}
        />
        <Select
          items={[
            "All divisions",
            ...new Set(
              d.teams
                .filter((t) => conf === "All" || t.conference === conf)
                .map((t) => t.division),
            ),
          ]}
          label="Division"
          value={div}
          onChange={D}
        />
      </div>
      <Panel
        title={rows.length + " teams"}
        action={
          !rows.length && (
            <button
              className="link"
              onClick={() => {
                set("");
                C("All");
                D("All divisions");
              }}
            >
              Clear filters
            </button>
          )
        }
      >
        <SortGrid
          sort="rate"
          rows={rows}
          cols={[
            ["name", "Team", (t) => <TeamLink full team={t as Team} />],
            ["division", "Division"],
            ["n", "GP"],
            ["wins", "W"],
            ["losses", "L"],
            ["rate", "Win %", (t) => pct(t.rate)],
            ["margin", "Margin", (t) => signed(t.margin)],
            ["form", "Last 5", (t) => <Form items={t.form} />],
          ]}
        />
      </Panel>
    </>
  );
}
function QuarterTable({ r }: { r: Data }) {
  return (
    <Table
      heads={[
        "Period",
        "W–L–T",
        "Win %",
        "Tie %",
        "For",
        "Against",
        "Margin",
        "SD",
        "Adjusted",
      ]}
      rows={r.quarters
        .filter((q: Data) => q.n)
        .map((q: Data) => [
          "Q" + q.period,
          rec(q) + "–" + q.ties,
          pct(q.win_rate),
          pct(q.tie_rate),
          fmt(q.scored),
          fmt(q.allowed),
          signed(q.margin),
          fmt(q.margin_sd),
          signed(q.adjusted_margin),
        ])}
    />
  );
}
function Injury({ r }: { r: Data }) {
  const i = r.current_injuries;
  return (
    <>
      <p>
        Current ESPN report ·{" "}
        {i.report?.stale
          ? "Stale"
          : (i.report?.retrieved?.slice(0, 10) ?? "Unavailable")}
      </p>
      <Table
        empty="No players listed. Availability is unconfirmed."
        heads={["Player", "Status"]}
        rows={(i.entries || []).map((x: Data) => [
          <PlayerName id={x.player} name={x.name} />,
          x.status,
        ])}
      />
    </>
  );
}
function Log({ games }: { games: Data[] }) {
  return (
    <Table
      heads={[
        "Game date (US)",
        "Opponent",
        "Venue",
        "Score",
        "Margin",
        "Rest days",
      ]}
      rows={games.map((g) => [
        <button className="link" onClick={() => go("matches/" + g.id)}>
          {g.date}
        </button>,
        <TeamMark id={g.opponent} />,
        g.venue,
        g.score + " – " + g.against,
        signed(g.score - g.against),
        g.rest,
      ])}
    />
  );
}
function Profile({ id }: { id: string }) {
  const d = useDesk();
  const clear = {
    opponent: "",
    start: "",
    end: "",
    conference: "",
    back_to_back: "",
    rest: "",
    player: "",
    played: "true",
  };
  const linked = d.profileQuery.has("window");
  const [filters, apply] = useView(
    "profile." +
      d.params +
      id +
      (linked
        ? Array.from(d.profileQuery)
            .filter(([key]) => key !== "window" && key !== "venue")
            .toString()
        : ""),
    {
      ...clear,
      start: d.profileQuery.get("start") || "",
      end: d.profileQuery.get("end") || "",
    },
  );
  const extra = new URLSearchParams(
    Object.entries(filters).filter(
      ([k, v]) => !!v && (k !== "played" || !!filters.player),
    ),
  ).toString();
  const invalid = filters.start && filters.end && filters.start > filters.end;
  const injuryLink = d.profileQuery.get("tab") === "injuries";
  const [tab, set] = useView(
      injuryLink
        ? "scout.injuryLink"
        : d.profileQuery.has("from")
          ? "scout.link." + id + "." + d.profileQuery.get("from")
          : "scout.tab",
      injuryLink ? "Injuries" : "Overview",
      !injuryLink,
    ),
    [v, V] = useProfileVenue("scout.venue"),
    q = useApi(
      "teams/" +
        id +
        "/scouting?" +
        d.params +
        "&venue=" +
        v +
        "&window=" +
        d.window +
        (invalid ? "" : "&" + extra),
    );
  const roster = useApi<Data[]>("directory?" + d.params);
  const r = q.data,
    e = r?.efficiency,
    t = d.teams.find((x) => x.id === +id),
    u = r?.rotation,
    s = tab === "Defense" ? e?.opponent_shooting : e?.shooting,
    a = r?.record,
    h = r?.situations;
  if (!t) return <Empty>Unknown team.</Empty>;
  const tabs = [
    "Overview",
    "Game log",
    "Quarters",
    "Offense",
    "Defense",
    "Players",
    "Starting five",
    "Bench & rotations",
    "Injuries",
    "Schedule",
    "Scouting report",
  ];
  return (
    <>
      <div className="line">
        <TeamLink full team={t} />
        <div className="tools">
          <Sample />
          <Venue v={v} set={V} />
        </div>
      </div>
      <details className="views">
        <summary>
          Advanced scouting filters{" "}
          {extra
            ? "· " +
              Array.from(new URLSearchParams(extra), ([k, v]) =>
                k === "opponent"
                  ? "vs " + (d.teams.find((t) => t.id === +v)?.code ?? v)
                  : k.replaceAll("_", " ") + " " + v,
              ).join(" · ")
            : ""}
        </summary>
        <div className="tools">
          <Select
            label="Opponent"
            value={filters.opponent}
            onChange={(opponent) => apply({ ...filters, opponent })}
            items={[
              ["", "All opponents"],
              ...d.teams
                .filter((x) => x.id !== +id)
                .map((x) => [x.id, x.name] as [number, string]),
            ]}
          />
          <Select
            label="Opponent conference"
            value={filters.conference}
            onChange={(conference) => apply({ ...filters, conference })}
            items={[["", "Both conferences"], "East", "West"]}
          />
          <Select
            label="Back-to-back"
            value={filters.back_to_back}
            onChange={(back_to_back) => apply({ ...filters, back_to_back })}
            items={[
              ["", "Any schedule"],
              ["true", "Back-to-back"],
              ["false", "Rested"],
            ]}
          />
          <label>
            Days off{" "}
            <input
              type="number"
              min="0"
              max="365"
              value={filters.rest}
              onChange={(e) =>
                apply({
                  ...filters,
                  rest: /^\d+$/.test(e.target.value) ? e.target.value : "",
                })
              }
            />
          </label>
          <label>
            From{" "}
            <input
              type="date"
              value={filters.start}
              onChange={(e) => apply({ ...filters, start: e.target.value })}
            />
          </label>
          <label>
            Through{" "}
            <input
              type="date"
              value={filters.end}
              onChange={(e) => apply({ ...filters, end: e.target.value })}
            />
          </label>
          <Select
            label="Player availability"
            value={filters.player}
            onChange={(player) => apply({ ...filters, player })}
            items={[
              ["", "All players"],
              ...(roster.data ?? [])
                .filter((x) => x.team === +id)
                .map((x) => [String(x.id), x.name] as [string, string]),
            ]}
          />
          {filters.player && (
            <Select
              label="Appearance"
              value={filters.played}
              onChange={(played) => apply({ ...filters, played })}
              items={[
                ["true", "Played"],
                ["false", "Did not play"],
              ]}
            />
          )}
          <button className="more" onClick={() => apply(clear)}>
            Clear advanced filters
          </button>
        </div>
        <small>
          NBA dates · Applies to completed games. Schedule and injury lists
          remain unfiltered.
        </small>
      </details>
      {invalid && <Empty>End date precedes start.</Empty>}
      <div className="strip">
        <Tabs items={tabs} value={tab} change={set} />
      </div>
      {!invalid && !r && <Wait error={q.isError} />}
      {!invalid && r && (
        <Panel
          title={tab}
          action={
            <small>
              {tab === "Schedule"
                ? "All fixtures"
                : tab === "Injuries"
                  ? "Latest report"
                  : a.n + " completed games"}
            </small>
          }
        >
          {tab === "Injuries" ? (
            <Injury r={r} />
          ) : tab === "Schedule" ? (
            <Schedule id={id} />
          ) : !a.n ? (
            <Empty />
          ) : tab === "Overview" ? (
            <>
              <Identity team={+id} filtered={v !== "all" || !!extra} />
              <Stats
                items={[
                  ["Record", rec(a)],
                  ["Points", fmt(a.scored)],
                  ["Allowed", fmt(a.allowed)],
                  ["Margin", signed(a.margin)],
                  ["Net rating", signed(e.net_rating)],
                  ["Pace", fmt(e.pace)],
                ]}
              />
              <h3>Point differential</h3>
              <Chart
                label="Margin"
                series={r.games
                  .slice()
                  .reverse()
                  .map((g: Data) => ({
                    x: g.date.slice(5),
                    y: g.score - g.against,
                  }))}
              />
            </>
          ) : tab === "Game log" ? (
            <Log games={r.games} />
          ) : tab === "Quarters" ? (
            <QuarterTable r={r} />
          ) : ["Offense", "Defense"].includes(tab) ? (
            <>
              <Stats
                items={[
                  [
                    tab + " rating",
                    fmt(
                      tab === "Defense"
                        ? e.defensive_rating
                        : e.offensive_rating,
                    ),
                  ],
                  ["FG", pct(s.fg)],
                  ["3PT", pct(s.three)],
                  ["FT", pct(s.ft)],
                  ["eFG", pct(s.efg)],
                  ["TS", pct(s.ts)],
                  [
                    "Rebound rate",
                    pct(
                      tab === "Defense"
                        ? e.defensive_rebound_rate
                        : e.offensive_rebound_rate,
                    ),
                  ],
                ]}
              />
              <p>
                {s.n} shooting samples · {e.n} rating samples. Defense shows
                opponent shooting.
              </p>
            </>
          ) : tab === "Players" ? (
            <Table
              heads={["Player", "GP", "GS", "MIN", "PTS"]}
              rows={u.players.map((x: Data) => [
                <button
                  className="link"
                  onClick={() =>
                    go("players/" + x.id + ":" + id + "?" + d.params)
                  }
                >
                  <PlayerName id={x.id} name={x.name} />
                </button>,
                x.n,
                x.starts,
                fmt(x.minutes),
                fmt(x.points),
              ])}
            />
          ) : tab === "Starting five" ? (
            <Table
              heads={["Unit", "Starts"]}
              rows={u.starting_fives.map((x: Data) => [
                x.names.join(" · "),
                x.n,
              ])}
            />
          ) : tab === "Bench & rotations" ? (
            <>
              <Stats
                items={[
                  ["Starter PPG", fmt(u.starter_points)],
                  ["Bench PPG", fmt(u.bench_points)],
                  ["Player overlap", pct(u.appearance_overlap)],
                  ["First sub (sec)", fmt(h.first_sub_seconds)],
                ]}
              />
              <p>
                {u.n} starter samples · {h.first_sub_n} reconciled first
                substitutions
              </p>
            </>
          ) : (
            <>
              <p>
                {t.name} averaged {fmt(a.scored)} points and conceded{" "}
                {fmt(a.allowed)} from {r.games.at(-1).date} through{" "}
                {r.games[0].date}. Opponents won {pct(r.opponent_win_rate)} of
                their stage games.
              </p>
              <Table
                heads={["All venues", "Games", "Record", "Margin"]}
                rows={Object.entries(r.windows).map(
                  ([key, val]: [string, any]) => [
                    "Last " + key,
                    val.n,
                    rec(val),
                    signed(val.margin),
                  ],
                )}
              />
              <QuarterTable r={r} />
            </>
          )}
        </Panel>
      )}
    </>
  );
}
export function Players({ id }: { id?: string }) {
  const d = useDesk(),
    [term, set] = useView("scout.players", ""),
    [team, T] = useView("scout.team", "0"),
    [limit, L] = useView("scout.limit", 50),
    [v, V] = useProfileVenue("scout.venuePlayer");
  const dates = new URLSearchParams();
  for (const k of ["start", "end", "team_window"])
    if (d.profileQuery.get(k)) dates.set(k, d.profileQuery.get(k)!);
  const q = useApi<Data[]>(id ? "" : "directory?" + d.params),
    p = useApi(
      id
        ? playerPath(
            id,
            d.params + "&window=" + d.window + "&venue=" + v + "&" + dates,
          )
        : "",
    );
  if (id) {
    if (!p.data) return <Wait error={p.isError} />;
    const r = p.data,
      s = r.overall;
    return (
      <>
        <div className="tools">
          <button className="more" onClick={() => go("players")}>
            ← All players
          </button>
          <Sample />
          <Venue v={v} set={V} />
          {(dates.has("start") || dates.has("end")) && (
            <button onClick={() => d.changeProfile({ start: "", end: "" })}>
              {dates.get("start") || "Stage start"} to{" "}
              {dates.get("end") || "latest"} ×
            </button>
          )}
        </div>
        <Panel
          title={
            <PlayerName
              id={id.split(":")[0]}
              name={
                r.name +
                " · " +
                (d.teams.find((t) => String(t.id) === id.split(":")[1])?.code ??
                  "All teams")
              }
            />
          }
          action={
            <small>
              {r.team_games != null
                ? s.n + " of " + r.team_games + " team games"
                : s.n + " appearances"}{" "}
              · {s.starts} starts
            </small>
          }
        >
          <Stats
            items={[
              ["Minutes", fmt(s.minutes)],
              ["Points", fmt(s.points)],
              ["Rebounds", fmt(s.rebounds)],
              ["Assists", fmt(s.assists)],
              ["Steals", fmt(s.steals)],
              ["Blocks", fmt(s.blocks)],
              ["Turnovers", fmt(s.turnovers)],
              ["Plus-minus", signed(s.plusMinus)],
              ["True shooting", pct(s.shooting.ts)],
              ["Est. usage", pct(s.estimated_usage)],
              [
                "On/off per 48 · n=" + s.on_off_per_48_n,
                signed(s.on_off_per_48),
              ],
            ]}
          />
          <p>
            Current injury report · {r.injury?.status ?? "No listed status"}{" "}
            {r.current_report?.stale ? "· Stale" : ""}
          </p>
          <h3>Scoring by quarter · {s.quarter_n} reconciled games</h3>
          <Stats
            items={s.quarter_points.map((x: number, i: number) => [
              "Q" + (i + 1),
              fmt(x),
            ])}
          />
        </Panel>
        {r.trends && <PlayerTrends trends={r.trends} />}
        <Panel title="Game log">
          <Table
            heads={[
              "Date (US)",
              "Team",
              "Opponent",
              "MIN",
              "PTS",
              "REB",
              "AST",
              "+/−",
            ]}
            rows={r.games.map((g: Data) => [
              <button className="link" onClick={() => go("matches/" + g.id)}>
                {g.date}
              </button>,
              <TeamMark id={g.team} />,
              <TeamMark id={g.opponent} />,
              g.stats.minutes,
              g.stats.points,
              g.stats.rebounds,
              g.stats.assists,
              g.stats.plusMinus,
            ])}
          />
        </Panel>
      </>
    );
  }
  if (!q.data) return <Wait error={q.isError} />;
  const rows = q.data
    .filter(
      (p) =>
        foldName(p.name).includes(foldName(term)) &&
        (!+team || p.team === +team),
    )
    .map((p) => ({ ...p, avg: p.points / p.n }))
    .sort((a, b) => b.avg - a.avg);
  return (
    <>
      <div className="tools directory-tools">
        <ExploreLink />
        <input
          type="search"
          placeholder="Search players"
          aria-label="Search players"
          value={term}
          onChange={(e) => set(e.target.value)}
        />
        <TeamSelect
          label="Team"
          value={team}
          items={[
            [0, "All teams"],
            ...d.teams.map((t) => [t.id, t.name] as [number, string]),
          ]}
          onChange={T}
        />
      </div>
      <Panel title={rows.length + " player–team records"}>
        <Table
          mobile={1}
          empty={
            <>
              No players found.{" "}
              <button
                className="link"
                onClick={() => {
                  set("");
                  T("0");
                }}
              >
                Clear filters
              </button>
            </>
          }
          heads={[
            "Player",
            "PPG",
            "GP",
            "Team",
            "Total points",
            "Last appearance",
          ]}
          rows={rows.slice(0, limit).map((r: Data) => [
            <button
              className="link"
              onClick={() =>
                go("players/" + r.id + ":" + r.team + "?" + d.params)
              }
            >
              <PlayerName id={r.id} name={r.name} />
            </button>,
            fmt(r.avg),
            r.n,
            <TeamMark id={r.team} />,
            r.points,
            date(r.last, d.tz, { dateStyle: "medium" }),
          ])}
        />
        {rows.length > limit && (
          <button className="more" onClick={() => L(limit + 50)}>
            Show {Math.min(50, rows.length - limit)} more players
          </button>
        )}
      </Panel>
    </>
  );
}
export function Rankings() {
  const d = useDesk(),
    [period, P] = useView("scout.period", "Q1"),
    [v, V] = useView("scout.venueRank", "all"),
    [start, S] = useView("scout.start" + d.params, ""),
    [end, E] = useView("scout.end" + d.params, "");
  const i = ["Match", "Q1", "Q2", "Q3", "Q4"].indexOf(period);
  const q = useApi<Data[]>(
    start && end && start > end
      ? ""
      : "analytics/quarter-rankings?" +
          d.params +
          "&period=" +
          i +
          "&window=" +
          d.window +
          "&venue=" +
          v +
          (start ? "&start=" + start : "") +
          (end ? "&end=" + end : ""),
  );
  return (
    <>
      <div className="tools">
        <Tabs
          value={period}
          change={P}
          items={["Match", "Q1", "Q2", "Q3", "Q4"]}
        />
        <Sample />
        <Venue v={v} set={V} />
        <label>
          From{" "}
          <input
            type="date"
            aria-label="From"
            value={start}
            onChange={(e) => S(e.target.value)}
          />
        </label>
        <label>
          Through{" "}
          <input
            type="date"
            aria-label="Through"
            value={end}
            onChange={(e) => E(e.target.value)}
          />
        </label>
      </div>
      <Panel title={period + " rankings"}>
        {start && end && start > end ? (
          <Empty>End date precedes start.</Empty>
        ) : !q.data ? (
          <Wait error={q.isError} />
        ) : (
          <SortGrid
            sort="margin"
            rows={q.data.map((r) => ({ ...r, name: r.team.name }))}
            cols={[
              ["name", "Team", (r) => <TeamLink team={r.team} />],
              ["n", "GP"],
              ["win_rate", "Win %", (r) => pct(r.win_rate)],
              ["tie_rate", "Tie %", (r) => pct(r.tie_rate)],
              ["scored", "For", (r) => fmt(r.scored)],
              ["allowed", "Against", (r) => fmt(r.allowed)],
              ["margin", "Margin", (r) => signed(r.margin)],
              ["scoring_sd", "Score SD", (r) => fmt(r.scoring_sd)],
              ["offensive_rating", "ORtg", (r) => fmt(r.offensive_rating)],
              ["defensive_rating", "DRtg", (r) => fmt(r.defensive_rating)],
              ["form", "Last 5", (r) => <Form items={r.form} />],
            ]}
          />
        )}
        <p>
          Win rate includes ties in the denominator. Ratings use estimated
          full-game possessions. Quarter possessions are unavailable.
        </p>
      </Panel>
    </>
  );
}
import { Factors } from "./factors";
import { Downloads } from "./results";
import { ratingStory, widestQuarter, gap, typicalMargin } from "./matchup";
import { ArrowLeftRight, ChevronDown, X } from "lucide-react";
import { useRef } from "react";
import { Badge } from "./shared";

function LogoPicker({
  side,
  value,
  opponent,
  onChange,
}: {
  side: string;
  value: string;
  opponent: string;
  onChange: (id: string) => void;
}) {
  const { teams } = useDesk();
  const dialog = useRef<HTMLDialogElement>(null);
  const current = teams.find((t) => t.id === +value);
  return (
    <div className="logo-picker">
      <span>{side}</span>
      <button
        className="logo-trigger"
        aria-label={side + " team, " + (current?.name ?? "Choose team")}
        aria-haspopup="dialog"
        onClick={() => {
          const el = dialog.current!;
          el.showModal();
          el.querySelector<HTMLButtonElement>(
            "button[aria-pressed=true]",
          )?.focus();
        }}
      >
        {current && (
          <>
            <Badge team={current} />
            {current.code}
          </>
        )}
        <ChevronDown size={15} />
      </button>
      <dialog
        ref={dialog}
        aria-label={"Choose " + side.toLowerCase() + " team"}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <div className="logo-sheet">
          <div className="logo-title">
            Choose {side.toLowerCase()} team
            <button aria-label="Close" onClick={() => dialog.current?.close()}>
              <X size={18} />
            </button>
          </div>
          <div className="logo-grid">
            {[...teams]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((t) => (
                <button
                  key={t.id}
                  title={t.name}
                  aria-label={t.name}
                  aria-pressed={t.id === +value}
                  disabled={t.id === +opponent}
                  onClick={() => {
                    dialog.current?.close();
                    if (t.id !== +value) onChange(String(t.id));
                  }}
                >
                  <Badge team={t} />
                </button>
              ))}
          </div>
        </div>
      </dialog>
    </div>
  );
}

export function Compare({ ids }: { ids: string[] }) {
  const d = useDesk();
  const fixtures = d.gameList
    .filter(
      (g) => g.status === "STATUS_SCHEDULED" && Date.parse(g.tip) > Date.now(),
    )
    .sort((a, b) => a.tip.localeCompare(b.tip));
  const [home, H] = useView(
    "scout.home",
    ids[0] || String(fixtures[0]?.home ?? d.teams[0].id),
    !ids[0],
  );
  const [away, A] = useView(
    "scout.away",
    ids[1] || String(fixtures[0]?.away ?? d.teams[1].id),
    !ids[1],
  );

  const pairFixtures = fixtures.filter(
    (g) => g.home === +home && g.away === +away,
  );
  const next =
    pairFixtures.find((g) => g.id === d.profileQuery.get("fixture")) ??
    pairFixtures[0];
  const path =
    "reports/matchup?" +
    d.params +
    "&home=" +
    home +
    "&away=" +
    away +
    "&window=" +
    d.window;
  const valid = [home, away].every((id) => d.teams.some((t) => t.id === +id));
  const q = useApi(home !== away && valid ? path : "");
  const r = q.data;
  useComparison(home, away, Boolean(r) && valid && home !== away);
  function choose(h: string, a: string, fixture?: string) {
    H(h);
    A(a);
    go(
      "compare/" +
        h +
        "/" +
        a +
        "?" +
        d.params +
        (d.profileQuery.has("window") ? "&window=" + d.window : "") +
        (fixture ? "&fixture=" + encodeURIComponent(fixture) : ""),
    );
  }
  return (
    <div className="matchdesk">
      <div className="match-controls">
        <LogoPicker
          side="Home"
          value={home}
          opponent={away}
          onChange={(v) => choose(v, away)}
        />
        <button
          aria-label="Swap teams"
          title="Swap home and away"
          onClick={() => choose(away, home)}
        >
          <ArrowLeftRight size={18} />
        </button>
        <LogoPicker
          side="Away"
          value={away}
          opponent={home}
          onChange={(v) => choose(home, v)}
        />
        <label>
          Recent games
          <Sample />
        </label>
        {fixtures.length > 0 && (
          <label>
            Upcoming games
            <Select
              label="Upcoming games"
              items={[
                ["", "Choose a fixture"],
                ...fixtures.map(
                  (g) =>
                    [
                      g.id,
                      date(g.tip, d.tz, { month: "short", day: "numeric" }) +
                        " · " +
                        [g.away, g.home]
                          .map((id) => d.teams.find((t) => t.id === id)?.code)
                          .join(" @ "),
                    ] as [string, string],
                ),
              ]}
              value={next?.id ?? ""}
              onChange={(v) => {
                const g = fixtures.find((g) => g.id === v);
                if (g) choose(String(g.home), String(g.away), g.id);
              }}
            />
          </label>
        )}
      </div>
      {home === away || !valid ? (
        <Empty>Choose two different teams.</Empty>
      ) : !r ? (
        <Wait error={q.isError} />
      ) : (
        <MatchReport r={r} path={path} next={next} />
      )}
    </div>
  );
}
function MatchReport({
  r,
  path,
  next,
}: {
  r: Data;
  path: string;
  next?: Game;
}) {
  const d = useDesk(),
    pair: Data[] = [r.home, r.away],
    [h, a] = pair.map((t) => t.team.code);
  const [tab, setTab] = useView("compare.unit", "Per 100");
  const [periodMode, setMode] = useView("compare.quarter", "Margin");
  const best = widestQuarter(r.home.quarters, r.away.quarters);
  const meetings: Data[] = r.head_to_head;
  const wins = meetings.filter((g) => g.score > g.against).length;
  const losses = meetings.length - wins;
  const swing = pair
    .flatMap((t) => typicalMargin(t.games, t.team.code) ?? [])
    .sort((a, b) => b.shift - a.shift)[0];
  const reverse =
    !next &&
    d.gameList.find(
      (g) =>
        g.status === "STATUS_SCHEDULED" &&
        g.away === r.home.team.id &&
        g.home === r.away.team.id &&
        Date.parse(g.tip) > Date.now(),
    );
  const metrics: [string, string, boolean?][] =
    tab === "Per 100"
      ? [
          ["offensive_rating", "Scored"],
          ["defensive_rating", "Allowed", true],
          ["net_rating", "Net rating"],
        ]
      : [
          ["scored", "Scored"],
          ["allowed", "Allowed", true],
          ["margin", "Margin"],
        ];
  const rated = tab === "Per 100";
  const stats = pair.map((t) => (rated ? t.efficiency : t.record));
  const games = (g: Data) => (
    <a
      key={g.id}
      href={"#matches/" + g.id}
      title={
        g.date +
        " · " +
        g.score +
        "–" +
        g.against +
        " vs " +
        d.teams.find((t) => t.id === g.opponent)?.code
      }
      aria-label={
        g.date +
        " vs " +
        d.teams.find((t) => t.id === g.opponent)?.code +
        " " +
        g.score +
        " to " +
        g.against
      }
      className={g.score > g.against ? "win" : "loss"}
    >
      {g.score > g.against ? "W" : "L"}
    </a>
  );
  const hasBoth = pair.every((t) => t.record.n);
  const story = hasBoth && (
    <p className="match-story">
      {rated
        ? ratingStory(stats[0], stats[1], h, a)
        : (swing?.text ??
          "Average point differential · " +
            pair
              .map(
                (t) =>
                  t.team.code +
                  " " +
                  (t.record.margin > 0 ? "+" : "") +
                  fmt(t.record.margin),
              )
              .join("  /  "))}
    </p>
  );
  return (
    <>
      <nav aria-label="Matchup sections" className="match-jumps">
        {[
          "Matchup DNA",
          "Recent form",
          "Scoring comparison",
          "Quarter splits",
          "Head-to-head",
        ].map((name, i) => (
          <button
            key={name}
            onClick={(e) => {
              const el = Array.from(
                e.currentTarget.closest(".matchdesk")!.querySelectorAll("h2"),
              ).find((h) => h.textContent?.trim() === name);
              if (el) {
                el.tabIndex = -1;
                el.focus({ preventScroll: true });
                el.scrollIntoView({ block: "start" });
              }
            }}
          >
            {["DNA", "Form", "Scoring", "Quarters", "History"][i]}
          </button>
        ))}
      </nav>
      {hasBoth && <Verdict key={path} pair={pair} />}
      {hasBoth && <DNA pair={pair} />}
      <div className="match-grid">
        <Panel
          title="Recent form"
          action={
            next ? (
              <a className="link" href={"#matches/" + next.id}>
                {date(next.tip, d.tz, {
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}{" "}
                ↗
              </a>
            ) : reverse ? (
              <a
                className="link"
                href={
                  "#compare/" +
                  reverse.home +
                  "/" +
                  reverse.away +
                  "?" +
                  d.params
                }
              >
                Upcoming at {a} · Swap venues ↗
              </a>
            ) : (
              <small>Custom matchup</small>
            )
          }
        >
          <div className="form-clubs">
            {pair.map((t, i) => {
              const venue = i ? "away" : "home";
              return (
                <div key={t.team.id}>
                  <a
                    href={
                      "#teams/" +
                      t.team.id +
                      "?" +
                      d.params +
                      "&window=" +
                      r.window +
                      "&venue=all"
                    }
                  >
                    <TeamMark full id={t.team.id} />
                  </a>
                  <div className="match-meta">
                    {i ? "Away" : "Home"} · {rec(t.season_record)} this stage
                  </div>
                  <div className="match-record">
                    <strong>{rec(t.record)}</strong>
                    <b>{signed(t.record.margin)}</b>
                  </div>
                  <div className="match-record">
                    <small>{t.record.n} games</small>
                    <small>Avg margin</small>
                  </div>
                  <div className="match-streak">
                    {t.games.slice(0, 5).reverse().map(games)}
                  </div>
                  <small>
                    {rec(t.splits[venue])} {i ? "on the road" : "at home"} in
                    sample
                  </small>
                </div>
              );
            })}
          </div>
          <div className="match-foot">
            <small>Last five · Latest on right</small>
            <ExploreLink
              home={String(r.home.team.id)}
              away={String(r.away.team.id)}
            />
          </div>
        </Panel>
        {hasBoth && (
          <Panel
            title="Scoring comparison"
            action={
              <Tabs
                items={["Per 100", "Per game"]}
                value={tab}
                change={setTab}
              />
            }
          >
            {story}
            <div className="match-metrics">
              <div>
                <TeamMark id={r.home.team.id} />
                <small>
                  {rated ? "Per 100 possessions" : "Points per game"}
                </small>
                <TeamMark id={r.away.team.id} />
              </div>
              {metrics.map(([key, label, lower]) => {
                const v = stats.map((t) => t[key]);
                const delta = (gap(v[0], v[1]) ?? 0) * (lower ? -1 : 1);
                return (
                  <div key={key}>
                    <b className={delta > 0 ? "pos" : ""}>{fmt(v[0])}</b>
                    <span>{label}</span>
                    <b className={delta < 0 ? "pos" : ""}>{fmt(v[1])}</b>
                  </div>
                );
              })}
            </div>
            <small>
              {stats
                .map((s, i) => (i ? a : h) + " " + s.n + " games")
                .join(" · ")}{" "}
              {rated ? "· Estimated possessions" : ""}
            </small>
          </Panel>
        )}
      </div>
      {!hasBoth ? (
        <Empty>
          Insufficient results for{" "}
          {pair
            .filter((t) => !t.record.n)
            .map((t) => t.team.code)
            .join(" and ")}
          . Choose another season or stage.
        </Empty>
      ) : (
        <>
          {r.factors && <Factors r={r} />}
          <div className="match-grid">
            <Panel
              title="Quarter splits"
              action={
                <Tabs
                  items={["Margin", "W–L–T"]}
                  value={periodMode}
                  change={setMode}
                />
              }
            >
              <div className="match-quarters">
                <div>
                  <span />
                  {[1, 2, 3, 4].map((n) => (
                    <small key={n}>Q{n}</small>
                  ))}
                </div>
                {pair.map((t) => (
                  <div key={t.team.id}>
                    <TeamMark id={t.team.id} />
                    {t.quarters.slice(0, 4).map((q: Data) => (
                      <b
                        key={q.period}
                        title={q.n + " games"}
                        className={
                          periodMode === "Margin" && q.n
                            ? q.margin > 0
                              ? "heat"
                              : q.margin < 0
                                ? "cold"
                                : ""
                            : ""
                        }
                      >
                        {!q.n
                          ? "—"
                          : periodMode === "Margin"
                            ? signed(q.margin)
                            : rec(q) + "–" + q.ties}
                      </b>
                    ))}
                  </div>
                ))}
              </div>
              <p>
                {best ? (
                  <>
                    Largest gap · <strong>Q{best.period}</strong> ·{" "}
                    {best.delta > 0 ? h : a} by {fmt(Math.abs(best.delta))}{" "}
                    points in average margin.
                  </>
                ) : (
                  "Quarter comparisons need five games each and a difference in margin."
                )}
              </p>
              <small>
                Against all opponents · Regulation only ·{" "}
                {periodMode === "Margin"
                  ? "Avg points ahead or behind"
                  : "Wins, losses, ties"}
              </small>
            </Panel>
            <Panel
              title="Head-to-head"
              action={
                <small>
                  This stage · {meetings.length}{" "}
                  {meetings.length === 1 ? "game" : "games"}
                </small>
              }
            >
              {meetings.length ? (
                <>
                  <p className="series-result">
                    {wins === losses
                      ? "Tied"
                      : (wins > losses ? h : a) + " leads"}{" "}
                    {Math.max(wins, losses)}–{Math.min(wins, losses)}
                  </p>
                  <div className="match-meetings">
                    {meetings.map((g) => (
                      <a href={"#matches/" + g.id} key={g.id}>
                        <small>
                          {date(g.tip, d.tz, {
                            month: "short",
                            day: "numeric",
                          })}
                        </small>
                        <TeamMark id={g.team} />
                        <b className={g.score > g.against ? "pos" : ""}>
                          {g.score}
                        </b>
                        <b className={g.score < g.against ? "pos" : ""}>
                          {g.against}
                        </b>
                        <TeamMark id={g.opponent} />
                        <small>at {g.home === g.team ? h : a} ↗</small>
                      </a>
                    ))}
                  </div>
                  <small>
                    {meetings.length === r.window
                      ? "Last " + r.window + " meetings · "
                      : ""}
                    Rosters may have changed
                  </small>
                </>
              ) : (
                <p>
                  No completed meetings this stage. Recent form includes games
                  against other teams.
                </p>
              )}
            </Panel>
          </div>
          <details>
            <summary>Venue splits and pace</summary>
            <Table
              heads={["Measure", h, a]}
              rows={[
                ["At home", ...pair.map((t) => rec(t.splits.home))],
                ["On the road", ...pair.map((t) => rec(t.splits.away))],
                ["Pace", ...pair.map((t) => fmt(t.efficiency.pace))],
              ]}
            />
          </details>
        </>
      )}
      <details>
        <summary>Current injuries · All seasons show the latest report</summary>
        <div className="columns">
          {pair.map((t) => (
            <Panel key={t.team.id} title={<TeamMark id={t.team.id} full />}>
              <Injury r={t} />
            </Panel>
          ))}
        </div>
      </details>
      <details>
        <summary>Sample dates, data quality and exports</summary>
        {pair.map((t) => (
          <p key={t.team.id}>
            {t.team.code} · {t.range?.join(" to ") ?? "No games"} · {t.record.n}{" "}
            games
          </p>
        ))}
        {r.warnings.map((w: string) => (
          <p key={w}>{w}</p>
        ))}
        <Downloads path={path} />
      </details>
    </>
  );
}
function Schedule({ id }: { id: string }) {
  const d = useDesk();
  const groups = new Map<string, Game[]>();
  const games = d.gameList.filter((g) => g.home === +id || g.away === +id);
  for (const g of games) {
    const key = localDay(g.tip, d.tz).slice(0, 7);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(g);
  }
  const next = games.find((g) => g.hp == null);
  return (
    <>
      {next && (
        <button
          className="more"
          onClick={() =>
            document.getElementById("fixture-" + next.id)?.scrollIntoView()
          }
        >
          Jump to next game ↓
        </button>
      )}
      {Array.from(groups, ([month, list]) => (
        <div key={month}>
          <h3>
            {date(month + "-01T12:00Z", "UTC", {
              month: "long",
              year: "numeric",
            })}
          </h3>
          <div className="cards wrap">
            {list.map((g) => (
              <div className="fixture" key={g.id} id={"fixture-" + g.id}>
                <GameCard g={g} dated />
              </div>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
