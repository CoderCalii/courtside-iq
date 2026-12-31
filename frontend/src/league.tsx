import { Radar } from "./radar";
import { Ratings } from "./ratings";
import { MyDesk } from "./myDesk";
import { previewLine, finalLine, runLine, periodLine } from "./cardInsights";
import { Daily } from "./daily";
import { useCalendar } from "./shared";
import { usePlayLog } from "./readout";

import { nbaDate, verifiedPeriods } from "./integrity";
import { Readout } from "./readout";
import { clutch } from "./insights";
import { colors } from "./shared";
import {
  useState,
  useRef,
  useEffect,
  useContext,
  type CSSProperties,
} from "react";
import { Favorites, follows } from "./commands";
import { Scouting, Periods, Leaders, useFeature } from "./insights";
import { useView } from "./shared";
import { PlayerName } from "./shared";
import { GameCenter } from "./center";
import { TeamMark } from "./shared";
import { Brief } from "./results";

import { Pregame } from "./pregame";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
} from "recharts";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Activity,
  Database,
  Users,
  Layers3,
} from "lucide-react";
import {
  useDesk,
  Game,
  Badge,
  TeamLink,
  Panel,
  Table,
  Tabs,
  go,
  fmt,
  signed,
  date,
  localDay,
  isLive,
  Empty,
  Select,
  count,
  nickname,
  statuses,
  useApi,
  Wait,
  Data,
  Team,
} from "./shared";

export function records(teams: Team[], games: Game[]) {
  return teams
    .map((t) => {
      const list = games.filter(
        (g) => g.hp != null && (g.home === t.id || g.away === t.id),
      );
      const n = list.length,
        m = list.map((g) => (g.hp! - g.ap!) * (g.home === t.id ? 1 : -1)),
        wins = m.filter((v) => v > 0).length;
      return {
        ...t,
        n,
        wins,
        losses: n - wins,
        rate: n ? wins / n : null,
        margin: n ? m.reduce((a, b) => a + b, 0) / n : null,
        form: m.slice(-5).map((x) => (x > 0 ? "W" : "L")),
      };
    })
    .sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1) || b.wins - a.wins);
}
export function Form({ items }: { items: string[] }) {
  return (
    <span className="form" title={items.join(" ")}>
      {items.length
        ? items.map((x, i) => (
            <i key={i} className={"mark " + x}>
              {x}
            </i>
          ))
        : "—"}
    </span>
  );
}
function Standings() {
  const d = useDesk(),
    [conf, set] = useView("league.conference", "East");
  const list = records(d.teams, d.gameList)
    .filter((t) => t.conference === conf && t.n)
    .slice(0, 6);
  return (
    <Panel
      title="Standings · Latest"
      action={<Tabs items={["East", "West"]} value={conf} change={set} />}
    >
      <Table
        heads={["Team", "W", "L", "PCT", "Last 5"]}
        rows={list.map((t, i) => [
          <div className="inline">
            <small>{i + 1}</small>
            <TeamLink team={t} />
          </div>,
          t.wins,
          t.losses,
          fmt(t.rate, 3).replace(/^0/, ""),
          <Form items={t.form} />,
        ])}
      />
      <button className="more" onClick={() => go("teams")}>
        All teams <ArrowRight size={14} />
      </button>
    </Panel>
  );
}
export function Chart({
  series,
  label,
}: {
  series: { x: string; y: number }[];
  label: string;
}) {
  if (!series.length) return <Empty>No completed games in this period.</Empty>;
  if (series.length === 1)
    return (
      <p>
        {series[0].x} · {label} {fmt(series[0].y)} · One observation
      </p>
    );
  const avg = series.reduce((s, r) => s + r.y, 0) / series.length;
  return (
    <div className="chart">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={series}
          margin={{ top: 12, right: 16, bottom: 0, left: -13 }}
        >
          <CartesianGrid stroke="#292f39" vertical={false} />
          <XAxis
            dataKey="x"
            minTickGap={20}
            tickMargin={10}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            width={52}
            tickLine={false}
            axisLine={false}
            domain={["auto", "auto"]}
          />
          <Tooltip
            contentStyle={{
              background: "#161e28",
              border: "1px solid #4a515a",
              borderRadius: 8,
              color: "white",
            }}
          />
          <ReferenceLine y={avg} stroke="#77828e" strokeDasharray="4 5" />
          <Area
            name={label}
            type="linear"
            dataKey="y"
            strokeWidth={2.5}
            stroke="#ff8745"
            fill="none"
            dot={
              series.length <= 15
                ? { fill: "#ff8745", r: 3, stroke: "#171a20", strokeWidth: 1 }
                : false
            }
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
function Scoring() {
  const d = useDesk(),
    [length, set] = useView("league.length", "14");
  const days = new Map<string, number[]>();
  d.gameList
    .filter((g) => g.hp != null)
    .forEach((g) => {
      const key = localDay(g.tip, d.tz);
      days.set(key, [...(days.get(key) || []), g.hp!, g.ap!]);
    });
  const data = [...days].slice(-Number(length)),
    all = data.flatMap((v) => v[1]),
    mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  return (
    <Panel
      title="League scoring · Latest"
      action={
        <Select
          label="Scoring window"
          items={["7", "14", "30"].map((x) => [x, x + " game days"])}
          value={length}
          onChange={set}
        />
      }
    >
      {all.length > 0 && (
        <div className="scoring">
          <b>{fmt(mean(all))}</b> points per team <span>·</span>{" "}
          {all.length / 2} games
        </div>
      )}
      <Chart
        label="Points per team"
        series={data.map(([k, v]) => ({
          x: date(k + "T12:00Z", "UTC"),
          y: +mean(v).toFixed(1),
        }))}
      />
      <div className="legend">
        <span />
        Daily average <span />
        Mean of daily averages
      </div>
    </Panel>
  );
}
function gameState(g: Game) {
  if (g.hp != null && g.ap != null) return "Final";
  if (isLive(g)) return "Live";
  if (g.status === "STATUS_SCHEDULED") return "Upcoming";
  return "Other";
}
function priorRecord(g: Game, id: number, games: Game[]) {
  let wins = 0,
    losses = 0;
  for (const v of games) {
    if (
      v.hp == null ||
      v.ap == null ||
      v.tip >= g.tip ||
      (v.home !== id && v.away !== id)
    )
      continue;
    const homeWon = v.hp > v.ap;
    if ((v.home === id) === homeWon) wins++;
    else losses++;
  }
  return wins + losses ? wins + "–" + losses : "—";
}
export function GameCard({
  g,
  featured = false,
  dated = false,
}: {
  g: Game;
  featured?: boolean;
  dated?: boolean;
}) {
  const { tz, teams, gameList } = useDesk();
  const state = gameState(g),
    live = state === "Live",
    final = state === "Final",
    scheduled = state === "Upcoming";
  const feed = useApi(live ? "games/" + g.id + "/live" : "", 30000);
  const quarters = useApi<Data[]>(
    featured && final ? "games/" + g.id + "/quarters" : "",
  );
  const p = feed.data?.payload;
  const stale = live && p && (feed.data?.stale || feed.isError);
  const sides = [g.away, g.home].map((id) => teams.find((t) => t.id === id)!);
  const scores = final ? [g.ap, g.hp] : [p?.away?.score, p?.home?.score];
  const known = scores.every(
    (n) => n != null && n !== "" && Number.isFinite(Number(n)),
  );
  const gap = known ? Number(scores[0]) - Number(scores[1]) : null;
  const margin =
    gap == null
      ? "Score pending"
      : gap === 0
        ? "Tied"
        : sides[gap > 0 ? 0 : 1].code +
          (final ? " won by " : " leads by ") +
          Math.abs(gap);
  const period =
    p?.period > 4 ? "OT" + (p.period - 4) : p?.period ? "Q" + p.period : "";
  const time = date(g.tip, tz, { hour: "numeric", minute: "2-digit" });
  const rawClock = String(p?.clock ?? "").trim();
  const clockParts = /^(?:(\d+):)?(\d{1,2}(?:\.\d+)?)$/.exec(rawClock);
  const closeFinish = !stale && Boolean(clutch(g, p));
  const saved = follows(g, useContext(Favorites));
  const checked = feed.data?.retrieved;
  const clock =
    g.status === "STATUS_HALFTIME"
      ? "Halftime"
      : g.status === "STATUS_END_PERIOD"
        ? "End " + period
        : [period, clockParts && !clockParts[1] ? rawClock + "s" : rawClock]
            .filter(Boolean)
            .join(" ");
  const codes = sides.map((t) => t.code);
  let insight = scheduled
    ? previewLine(g, gameList, codes)
    : final
      ? finalLine(g, codes)
      : null;
  if (live && !stale && gap !== null && p && verifiedPeriods(p)) {
    const q = p.period;
    const half = g.status === "STATUS_HALFTIME";
    if (!half || q === 2) {
      const run = half
        ? null
        : runLine(
            feed.data?.recent ?? [],
            q,
            Number(scores[0]),
            Number(scores[1]),
            codes,
            (s) => date(s, tz, { hour: "numeric", minute: "2-digit" }),
          );
      insight =
        run ??
        periodLine(
          q,
          Number(p.away.linescores[q - 1].value),
          Number(p.home.linescores[q - 1].value),
          codes,
          gap,
          closeFinish,
          half,
        );
    }
  }
  return (
    <button
      className={featured ? "game spotlight" : "game"}
      style={
        {
          "--away": "#" + colors[sides[0].code],
          "--home": "#" + colors[sides[1].code],
        } as CSSProperties
      }
      data-state={stale ? "Stale" : live && !known ? "Pending" : state}
      onClick={() => go("matches/" + g.id)}
    >
      {dated && (
        <strong>
          {date(g.tip, tz, {
            weekday: "short",
            month: "short",
            day: "numeric",
          })}
        </strong>
      )}
      <span className="gamehead">
        <span>
          {saved && "★ "}
          {featured && (closeFinish ? "Clutch · " : "Featured · ")}
          {stale
            ? "Last score"
            : live && !known
              ? "Score pending"
              : state === "Other"
                ? statuses(g)
                : state}
        </span>
        <time>{live ? clock || "Awaiting feed" : time}</time>
      </span>
      {sides.map((team, i) => {
        const ahead = gap != null && (i ? gap < 0 : gap > 0);
        return (
          <span
            key={team.id}
            className={"club" + (ahead ? (final ? " won" : " leading") : "")}
          >
            <Badge team={team} />
            <span className="club-label">
              <span className="club-name">{nickname(team)}</span>
              <span className="club-code">{team.code}</span>
              <span className="sr-only">{i ? " home" : " away"}</span>
            </span>
            {scheduled ? (
              <span className="wl" title="Stage record">
                {priorRecord(g, team.id, gameList)}
              </span>
            ) : live || final ? (
              <b>{scores[i] ?? "—"}</b>
            ) : (
              <small>{i ? "Home" : "Away"}</small>
            )}
          </span>
        );
      })}
      {live && p && !verifiedPeriods(p) && !featured && (
        <small className="verify">Quarter totals pending verification</small>
      )}
      {featured && <Periods game={g} p={p} rows={quarters.data} />}
      {live && (
        <small className="freshness">
          {feed.isError ? "Refresh failed · " : stale ? "Delayed · " : ""}
          {checked
            ? "Updated " +
              date(checked, tz, {
                hour: "numeric",
                minute: "2-digit",
                second: "2-digit",
              })
            : "Update time unavailable"}
        </small>
      )}
      <span className="card-foot" data-insight={insight ? true : undefined}>
        <span>
          {insight ??
            (stale
              ? "Last reported score"
              : scheduled
                ? "Stage W–L"
                : live || final
                  ? margin
                  : "Check schedule")}
        </span>
        <span>
          {final
            ? "Box score"
            : live
              ? closeFinish
                ? "Close finish"
                : "Game details"
              : scheduled
                ? "Preview"
                : "Details"}{" "}
          <ChevronRight size={13} />
        </span>
      </span>
    </button>
  );
}
function Ticker({ g }: { g: Game }) {
  const feed = useApi("games/" + g.id + "/live", 30000),
    p = feed.data?.payload;
  return (
    <button
      data-delayed={!!feed.data?.stale || feed.isError}
      onClick={() => go("matches/" + g.id)}
    >
      <TeamMark id={g.away} />
      <b>{p?.away?.score ?? "–"}</b>
      <TeamMark id={g.home} />
      <b>{p?.home?.score ?? "–"}</b>
      <small>
        {feed.isError || feed.data?.stale
          ? "Delayed"
          : !p
            ? "Pending"
            : g.status === "STATUS_HALFTIME"
              ? "Half"
              : (p.period > 4 ? "OT" + (p.period - 4) : "Q" + p.period) +
                " " +
                (p.clock ?? "")}
      </small>
    </button>
  );
}
function Slate() {
  const d = useDesk(),
    today = localDay(new Date().toISOString(), d.tz);
  const grouped = new Map<string, Game[]>();
  for (const g of d.gameList) {
    const key = localDay(g.tip, d.tz);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(g);
  }
  const days = [...grouped.keys()].sort();
  const { local: choice, chooseLocal: set, chooseNBA } = useCalendar(),
    [selected, select] = useView("league.state" + d.params, "All"),
    [expanded, expand] = useView("league.expanded", false);
  const active = d.gameList.find(isLive);
  if (choice && !days.includes(choice)) {
    days.push(choice);
    days.sort();
  }
  const day = days.includes(choice)
    ? choice
    : active
      ? localDay(active.tip, d.tz)
      : (days.find((x) => x >= today) ?? days.at(-1));
  const i = days.indexOf(day!),
    list = grouped.get(day!) ?? [];
  const order = ["Live", "Upcoming", "Final", "Other"];
  const close = (g: Game) =>
    gameState(g) === "Final" &&
    g.hp != null &&
    g.ap != null &&
    Math.abs(g.hp - g.ap) <= 5;
  const matches = (g: Game, f: string) =>
    f === "All" || (f === "Close" ? close(g) : gameState(g) === f);
  const filters = [
    "All",
    ...(list.some(close) ? ["Close"] : []),
    ...order.filter((x) => list.some((g) => gameState(g) === x)),
  ];
  const filter = filters.includes(selected) ? selected : "All";
  const visible = list
    .filter((g) => matches(g, filter))
    .sort(
      (a, b) =>
        order.indexOf(gameState(a)) - order.indexOf(gameState(b)) ||
        (gameState(a) === "Final"
          ? b.tip.localeCompare(a.tip)
          : a.tip.localeCompare(b.tip)),
    );
  function change(key: string) {
    set(key);
    select("All");
    expand(false);
  }
  const { ordered, clutchCount, delayed, following } = useFeature(visible);
  const [focus, ...rest] = ordered;
  const liveCount = visible.filter(isLive).length;
  const tight = list.filter(close).length;
  const [brief, setBrief] = useView("mobile.scouting", false);
  const [compact, setCompact] = useState(
    () => matchMedia("(max-width:760px)").matches,
  );
  useEffect(() => {
    const screen = matchMedia("(max-width:760px)");
    const sync = () => setCompact(screen.matches);
    sync();
    screen.addEventListener("change", sync);
    return () => screen.removeEventListener("change", sync);
  }, []);
  const leaders = useApi(
    focus?.hp != null ? "games/" + focus.id + "/boxscore" : "",
  );

  const limit = Math.max(4, rest.filter(isLive).length);
  return (
    <div className="slate">
      <div className="line slate-title">
        <h2>Game slate</h2>
        {day && (
          <div className="date inline">
            <button
              aria-label="Previous game day"
              disabled={i <= 0}
              onClick={() => change(days[i - 1])}
            >
              <ChevronLeft />
            </button>
            <CalendarDays size={15} />
            {day === today ? "Today, " : ""}
            {date(day + "T12:00Z", "UTC", {
              month: "short",
              day: "numeric",
              ...(day.slice(0, 4) !== today.slice(0, 4)
                ? { year: "numeric" }
                : {}),
            })}
            <button
              aria-label="Next game day"
              disabled={i >= days.length - 1}
              onClick={() => change(days[i + 1])}
            >
              <ChevronRight />
            </button>
            {choice && (
              <button className="reset-day" onClick={() => change("")}>
                Reset
              </button>
            )}
          </div>
        )}
        <button className="more" onClick={() => go("matches")}>
          <span>Match Center</span> <ArrowRight size={14} />
        </button>
      </div>
      {list.length ? (
        <>
          <div className="slate-filters">
            {(filters.length === 2 ? filters.slice(1) : filters).map((f) => (
              <button
                key={f}
                aria-pressed={filters.length === 2 || f === filter}
                onClick={() => {
                  select(f);
                  expand(false);
                }}
              >
                {f}{" "}
                <span>
                  {f === "All"
                    ? list.length
                    : list.filter((g) => matches(g, f)).length}
                </span>
              </button>
            ))}
          </div>
          {liveCount > 0 && (
            <div className="live-strip" aria-label="Live scores">
              {ordered.filter(isLive).map((g) => (
                <Ticker key={g.id} g={g} />
              ))}
            </div>
          )}
          <div className="pulse">
            <small>
              <span>{d.tz} · </span>NBA date{" "}
              {Array.from(new Set(list.map((g) => nbaDate(g.day)))).map(
                (nba) => (
                  <button
                    key={nba}
                    className="calendar-day"
                    onClick={() => {
                      chooseNBA(nba);
                      go("today");
                    }}
                  >
                    {nba} ↗
                  </button>
                ),
              )}
            </small>
            {!!clutchCount && <strong>{clutchCount} in clutch time</strong>}
            {!!delayed && <span>{delayed} awaiting fresh scores</span>}
            {!!tight && filter !== "Close" && (
              <button onClick={() => select("Close")}>
                {tight} close {tight === 1 ? "final" : "finals"} (≤5 pts)
              </button>
            )}
            {!!following && <span>★ {following} followed</span>}
          </div>

          {focus && (
            <div className={brief ? "desk-pair reveal" : "desk-pair"}>
              <GameCard g={focus} featured />
              <button
                className="brief-toggle"
                aria-expanded={brief}
                onClick={() => setBrief(!brief)}
              >
                {brief ? "Hide" : "Show"} scouting & game insights{" "}
                {brief ? "−" : "+"}
              </button>
              {(!compact || brief) && (
                <>
                  <Scouting g={focus} />
                  <Readout g={focus} key={focus.id} />
                </>
              )}
              {leaders.data?.players?.length > 0 && (
                <div className="featured-leaders">
                  {[focus.away, focus.home].map((id) => (
                    <div key={id}>
                      <TeamMark id={id} /> <small>Scoring leaders</small>
                      <Leaders
                        team={id}
                        total={id === focus.home ? focus.hp : focus.ap}
                        players={leaders.data?.players ?? []}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <Daily key={day} day={day!} />
          {!!rest.length && (
            <div className="cards wrap featured">
              {(expanded ? rest : rest.slice(0, limit)).map((g) => (
                <GameCard key={g.id} g={g} />
              ))}
            </div>
          )}
          {rest.length > limit && (
            <button
              className="more expand-games"
              aria-expanded={expanded}
              onClick={() => expand(!expanded)}
            >
              {expanded
                ? "Show fewer games"
                : "Show all " + visible.length + " games"}
            </button>
          )}
        </>
      ) : (
        <Empty>
          No games on this date. Choose another game day or reset the date.
        </Empty>
      )}
    </div>
  );
}
function CaptureStatus() {
  const d = useDesk(),
    q = useApi("capture-status", 60000);
  const r = q.data;
  const time = (stamp: string) =>
    date(stamp, d.tz, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  return (
    <a href="#results" className="capture-link">
      {q.isError ? (
        "Capture status unavailable"
      ) : !r ? (
        "Checking captures…"
      ) : !r.available ? (
        "No capture run"
      ) : (
        <>
          <span>
            Pregame · {r.captured} recorded ·{" "}
            <b className={r.missing ? "capture-missed" : ""}>
              {r.missing} missed
            </b>
          </span>
          <small>
            Since {time(r.since)} ·{" "}
            {r.open
              ? r.open + " open now"
              : r.opens
                ? "Next " + time(r.opens)
                : "No upcoming window"}{" "}
            · {d.tz} ↗
          </small>
        </>
      )}
    </a>
  );
}
export function Overview() {
  const d = useDesk(),
    h = d.health,
    complete = d.coverage.seasons?.reduce(
      (v: number, r: Data) => v + r.finals,
      0,
    );
  const [show, toggle] = useView(
    "overview.panels",
    { radar: true, scoring: true, standings: true, coverage: true },
    true,
    true,
  );
  const ranks = useRef<HTMLDivElement>(null),
    radar = useRef<HTMLDivElement>(null);
  const [ready, load] = useState(Boolean(history.state?.deskY));
  useEffect(() => {
    if (ready) return;
    const id = requestAnimationFrame(() => load(true));
    return () => cancelAnimationFrame(id);
  }, [ready]);
  function jump(target: HTMLDivElement | null) {
    load(true);
    requestAnimationFrame(() => {
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "start" });
      if (!target) return;
      // During a cold jump the briefing and table can still move the target.
      const observer = new ResizeObserver(() =>
        target.scrollIntoView({ block: "start" }),
      );
      const stop = () => {
        observer.disconnect();
        clearTimeout(timer);
        for (const event of events) window.removeEventListener(event, stop);
      };
      const events = [
        "wheel",
        "touchstart",
        "keydown",
        "pointerdown",
        "hashchange",
      ];
      const timer = setTimeout(stop, 6000);
      for (const event of events)
        window.addEventListener(event, stop, { once: true });
      if (target.parentElement) observer.observe(target.parentElement);
    });
  }
  if (!d.gameList.length)
    return (
      <Panel title="Game slate">
        <Empty>
          No games available for this stage. Choose another stage or season.
        </Empty>
      </Panel>
    );
  return (
    <>
      <div className="overview-tools">
        <div className="overview-jumps">
          <button onClick={() => jump(ranks.current)}>Rankings ↓</button>
          {show.radar !== false && (
            <button onClick={() => jump(radar.current)}>Radar ↓</button>
          )}
        </div>
        <CaptureStatus />
      </div>
      <MyDesk />
      <Slate />
      <div className="stage-boundary">
        Latest league results · Independent of slate date
      </div>
      <div ref={ranks} className="desk-target" tabIndex={-1}>
        {ready ? <Ratings /> : <small>Loading league rankings…</small>}
      </div>
      {show.radar !== false && (
        <div ref={radar} className="desk-target" tabIndex={-1}>
          {ready ? <Radar key={d.params} /> : <small>Loading radar…</small>}
        </div>
      )}
      <details className="layout-editor">
        <summary>Customize overview</summary>
        <div className="tools">
          {(["radar", "scoring", "standings", "coverage"] as const).map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={show[k] !== false}
                onChange={() => toggle({ ...show, [k]: show[k] === false })}
              />{" "}
              {k === "radar"
                ? "League intelligence radar"
                : k === "coverage"
                  ? "Database coverage"
                  : k === "scoring"
                    ? "League scoring"
                    : "Standings"}
            </label>
          ))}
        </div>
      </details>
      <div className={show.scoring && show.standings ? "columns" : ""}>
        {show.scoring && <Scoring />}
        {show.standings && <Standings />}
      </div>
      {show.coverage && (
        <Panel
          title="Database coverage"
          action={
            <button className="more" onClick={() => go("data")}>
              Data Center <ArrowRight size={14} />
            </button>
          }
        >
          <div className="coverage">
            {[
              [Layers3, "Teams", count(h.teams)],
              [Users, "Players", count(h.players)],
              [
                Database,
                "Box scores",
                count(h.boxed_games) + " / " + count(complete),
              ],
              [Activity, "Play-by-play events", count(h.plays)],
            ].map(([Icon, name, value]: any) => (
              <div key={name}>
                <Icon />
                <div>
                  <small>{name}</small>
                  <b>{value}</b>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}
    </>
  );
}
export function Matches({ id }: { id?: string }) {
  const d = useDesk(),
    [filter, set] = useView("league.filter" + d.params, "All"),
    { local: day, chooseLocal: setDay } = useCalendar(),
    [limit, show] = useView("league.limit", 7);
  if (id) return <GameDetail id={id} />;
  const filtered = d.gameList.filter(
    (g) =>
      (filter === "All" ||
        (filter === "Live" && isLive(g)) ||
        (filter === "Upcoming" && g.status === "STATUS_SCHEDULED") ||
        (filter === "Final" && g.hp != null)) &&
      (!day || localDay(g.tip, d.tz) === day),
  );
  const grouped = new Map<string, Game[]>();
  for (const game of filtered) {
    const key = localDay(game.tip, d.tz);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(game);
  }
  const order = [...grouped.keys()],
    today = localDay(new Date().toISOString(), d.tz);
  const dates = [
    ...order.filter((x) => x >= today),
    ...order.filter((x) => x < today).reverse(),
  ];
  return (
    <>
      <div className="tools">
        <Tabs
          items={["All", "Live", "Upcoming", "Final"]}
          value={filter}
          change={(v) => {
            set(v);
            show(7);
          }}
        />
        <input
          aria-label="Game date"
          type="date"
          value={day}
          onChange={(e) => setDay(e.target.value)}
        />
        {day && (
          <button className="link" onClick={() => setDay("")}>
            Clear date
          </button>
        )}
      </div>
      {dates.length ? (
        dates.slice(0, limit).map((x, index) => (
          <details className="slate schedule-day" key={x} open={index === 0}>
            <summary>
              <h2>
                {date(x + "T12:00Z", "UTC", {
                  weekday: "short",
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                })}
              </h2>
              <small>
                {d.tz} · NBA date{" "}
                {Array.from(
                  new Set(grouped.get(x)!.map((g) => nbaDate(g.day))),
                ).join(" / ")}
              </small>
              <small> · {grouped.get(x)!.length} games</small>
            </summary>
            <div className="cards wrap">
              {grouped.get(x)!.map((g) => (
                <GameCard key={g.id} g={g} />
              ))}
            </div>
          </details>
        ))
      ) : (
        <Empty>
          {filter === "Live"
            ? "No games live right now."
            : "No games match these filters."}{" "}
          <button
            className="link"
            onClick={() => {
              set("All");
              setDay("");
              show(7);
            }}
          >
            All dates and statuses
          </button>
        </Empty>
      )}
      {dates.length > limit && (
        <button className="more" onClick={() => show(limit + 7)}>
          Show next {Math.min(7, dates.length - limit)} game days ·{" "}
          {dates.length - limit} left
        </button>
      )}
    </>
  );
}
function GameDetail({ id }: { id: string }) {
  const [tab, change] = useView("detail.tab." + id, "Summary");
  const d = useDesk(),
    { data: g, isError } = useApi("games/" + id, 30000),
    periods = useApi<Data[]>("games/" + id + "/quarters"),
    box = useApi(g?.hp != null ? "games/" + id + "/boxscore" : ""),
    report = useApi("games/" + id + "/report");
  const log = usePlayLog(g as Game | undefined);
  const ready = !!g && !!report.data;
  useEffect(() => {
    if (ready && location.hash.endsWith("/scouting")) {
      const handle = requestAnimationFrame(() =>
        document.getElementById("game-report")?.scrollIntoView(),
      );
      return () => cancelAnimationFrame(handle);
    }
  }, [ready]);
  if (!g) return <Wait error={isError} />;
  const a = d.teams.find((t) => t.id === g.away)!,
    b = d.teams.find((t) => t.id === g.home)!,
    q = periods.data ?? [];
  return (
    <>
      <div className="game-jump" role="group" aria-label="Game sections">
        {[
          ["score", "Score"],
          ["plays", "Plays"],
          ["box", "Players"],
          ["report", "Scouting"],
        ].map(([key, title]) => (
          <button
            key={key}
            disabled={key === "plays" && !log.data?.length}
            title={
              key === "plays" && !log.data?.length
                ? "Available after play-by-play import"
                : undefined
            }
            onClick={() => {
              if (key === "plays") {
                change("Play-by-play");
                document
                  .querySelector(".center .tabs")
                  ?.scrollIntoView({ block: "center" });
                return;
              }
              if (key === "score") change("Summary");
              document.getElementById("game-" + key)?.scrollIntoView();
            }}
          >
            {title}
          </button>
        ))}
      </div>
      <div id="game-score">
        <GameCenter
          tab={tab}
          change={change}
          key={id}
          g={g as Game}
          venue={g.venue}
          away={a}
          home={b}
          box={box.data}
          quarters={q}
        />
      </div>

      <div id="game-report">
        <strong>
          {g.season - 1}–{g.season} · {g.stage} ·{" "}
          {g.hp != null
            ? "Game recap"
            : isLive(g as Game)
              ? "Live matchup"
              : "Pregame matchup"}
        </strong>
        <Readout g={g as Game} detail key={id} />
        {report.data && (
          <Panel title="Pregame context · Before tipoff">
            <Table
              heads={[
                "Before tipoff",
                "Record",
                "Rest days",
                "Games in 7 days",
                "Margin",
              ]}
              rows={["away", "home"].map((k) => {
                const r = report.data![k];
                return [
                  <TeamMark id={r.team.id} />,
                  r.record.n ? r.record.wins + "–" + r.record.losses : "—",
                  r.schedule.rest,
                  r.schedule.games_in_seven_days,
                  signed(r.record.margin),
                ];
              })}
            />
          </Panel>
        )}
        {report.data ? (
          <Brief r={report.data} path={"games/" + id + "/report"} />
        ) : (
          <Wait error={report.isError} />
        )}
        {report.data && (
          <Panel title="Head-to-head · Earlier meetings this stage">
            {report.data.head_to_head.length ? (
              <Table
                heads={[
                  "Game",
                  <TeamMark id={b.id} />,
                  <TeamMark id={a.id} />,
                  "Venue",
                ]}
                rows={report.data.head_to_head.map((x: Data) => [
                  <button onClick={() => go("matches/" + x.id)}>
                    {x.date}
                  </button>,
                  x.score,
                  x.against,
                  <TeamMark id={x.venue === "home" ? b.id : a.id} />,
                ])}
              />
            ) : (
              <Empty>No previous meetings in this season and stage.</Empty>
            )}
          </Panel>
        )}
      </div>
      <div id="game-box" />
      {g.status === "STATUS_SCHEDULED" && Date.parse(g.tip) > Date.now() ? (
        <Pregame key={id} id={id} />
      ) : g.hp == null ? (
        <Empty>
          Player box scores will appear after the verified final is imported.
        </Empty>
      ) : !box.data ? (
        <Wait error={box.isError} />
      ) : !box.data.players?.length ? (
        <Empty>Final player summary has not been imported yet.</Empty>
      ) : (
        [a, b].map((t) => (
          <Panel key={t.id} title={<TeamMark id={t.id} full />}>
            <Table
              heads={["Player", "MIN", "PTS", "REB", "AST", "+/−"]}
              rows={(box.data?.players || [])
                .filter((x: Data) => x.team === t.id)
                .map((x: Data) => [
                  <button
                    onClick={() =>
                      go(
                        "players/" +
                          x.player +
                          ":" +
                          t.id +
                          "?season=" +
                          g.season +
                          "&stage=" +
                          g.stage,
                      )
                    }
                  >
                    <PlayerName id={x.player} name={x.name} />
                    {x.starter ? " •" : ""}
                  </button>,
                  x.dnp ? "DNP" : x.stats?.minutes,
                  x.stats?.points,
                  x.stats?.rebounds,
                  x.stats?.assists,
                  x.stats?.plusMinus,
                ])}
            />
          </Panel>
        ))
      )}
    </>
  );
}
