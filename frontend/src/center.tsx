import { useView } from "./shared";
import { verifiedPeriods } from "./integrity";
import { useMemo, type CSSProperties } from "react";
import {
  Badge,
  TeamMark,
  Tabs,
  Game,
  Team,
  Data,
  useApi,
  useDesk,
  date,
  colors,
  go,
  isLive,
  statuses,
  Panel,
} from "./shared";
import {
  gameStory,
  observations,
  chronological,
  analyzeLog,
  recap,
  seconds,
  type EventRow,
} from "./signals";
import { usePlayLog } from "./readout";
import { Leaders } from "./insights";

type Point = {
  period: number;
  clock: string;
  away: number;
  home: number;
  description?: string | null;
};
const label = (p: number) => (p > 4 ? "OT" + (p - 4) : "Q" + p);
const elapsed = (e: Point) =>
  Math.min(4, e.period) * 720 +
  Math.max(0, e.period - 4) * 300 -
  seconds(e.clock);
const score = (v: unknown) =>
  v != null &&
  String(v).trim() !== "" &&
  Number.isInteger(Number(v)) &&
  Number(v) >= 0
    ? Number(v)
    : null;

function Timeline({
  rows,
  away,
  home,
  final,
}: {
  rows: Point[];
  away: string;
  home: string;
  final: boolean;
}) {
  const [cursor, set] = useView<number | null>(
    "timeline." + location.hash,
    null,
  );
  const i = Math.min(cursor ?? rows.length - 1, rows.length - 1),
    current = rows[i];
  const periods = Math.max(4, rows.at(-1)!.period),
    duration = 2880 + (periods - 4) * 300;
  const gap = (e: Point) => e.away - e.home;
  const peak = Math.max(5, ...rows.map((e) => Math.abs(gap(e))));
  const x = (e: Point) => (elapsed(e) / duration) * 1000,
    y = (e: Point) => 75 - (gap(e) * 68) / peak;
  const path = rows
    .map((e, j) => (j ? "H" + x(e) + "V" + y(e) : "M" + x(e) + " " + y(e)))
    .join(" ");
  const story = gameStory(rows, [away, home], final);
  const ticks = Array.from({ length: periods }, (_, j) => j + 1);
  return (
    <section className="lead-chart">
      <div className="line">
        <h2>{final ? "Lead tracker" : "Score checkpoints"}</h2>
        <small>
          {final ? rows.length + " events" : "Observed scores only"}
        </small>
      </div>
      <div className="momentum-strip">
        <strong>{story.text}</strong>
        <small>
          {final
            ? "Reconciled play log"
            : "Observed · " + rows.length + " checkpoints"}{" "}
          · Select a highlight to jump to its score
        </small>
        <div>
          {[away, home].map((code, j) => (
            <button
              key={code}
              disabled={!story.peaks[j]}
              onClick={() => set(story.at[j])}
            >
              <small>{code} peak lead</small>
              <b>{story.peaks[j] ? "+" + story.peaks[j] : "—"}</b>
            </button>
          ))}
          <button
            disabled={story.lastFlip < 0}
            title="Last lead change"
            onClick={() => set(story.lastFlip)}
          >
            <small>Lead changes</small>
            <b>{story.changes}</b>
          </button>
          <button disabled={!story.best} onClick={() => set(story.end)}>
            <small>{final ? "Longest run" : "Best observed run"}</small>
            <b>
              {story.best
                ? (story.best > 0 ? away : home) +
                  " " +
                  Math.abs(story.best) +
                  "–0"
                : "—"}
            </b>
          </button>
        </div>
      </div>
      <div className="plot">
        <span>
          {away} +{peak}
        </span>
        <span>Tie</span>
        <span>
          {home} +{peak}
        </span>
        <svg
          viewBox="0 0 1000 150"
          preserveAspectRatio="none"
          aria-label="Point differential by game clock"
          role="img"
          onPointerMove={(e) => {
            if (e.pointerType === "touch" && !e.buttons) return;
            const rect = e.currentTarget.getBoundingClientRect(),
              target = ((e.clientX - rect.left) * 1000) / rect.width;
            set(
              rows.reduce(
                (best, r, n) =>
                  Math.abs(x(r) - target) <= Math.abs(x(rows[best]) - target)
                    ? n
                    : best,
                0,
              ),
            );
          }}
          onPointerDown={(e) => {
            const rect = e.currentTarget.getBoundingClientRect(),
              t = ((e.clientX - rect.left) / rect.width) * duration;
            set(
              rows.reduce(
                (best, r, n) =>
                  Math.abs(elapsed(r) - t) <= Math.abs(elapsed(rows[best]) - t)
                    ? n
                    : best,
                0,
              ),
            );
          }}
        >
          {ticks.map((p) => (
            <line
              key={p}
              x1={x({ period: p, clock: "0", away: 0, home: 0 })}
              x2={x({ period: p, clock: "0", away: 0, home: 0 })}
              y2="150"
              stroke="#353c48"
            />
          ))}
          <path d="M0 75H1000" stroke="#707b8b" strokeDasharray="5 4" />
          {final ? (
            <>
              <clipPath id="upper">
                <rect width="1000" height="75" />
              </clipPath>
              <clipPath id="lower">
                <rect y="75" width="1000" height="75" />
              </clipPath>
              {["upper", "lower"].map((id, k) => (
                <g
                  key={id}
                  clipPath={"url(#" + id + ")"}
                  color={k ? "var(--home)" : "var(--away)"}
                >
                  <path d={path + "V75H0Z"} fill="currentColor" opacity=".22" />
                  <path
                    d={path}
                    stroke="currentColor"
                    fill="none"
                    strokeWidth="2"
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              ))}
            </>
          ) : (
            rows.map((r, j) => (
              <line
                key={j}
                x1={x(r)}
                x2={x(r)}
                y1="75"
                y2={y(r)}
                stroke={gap(r) > 0 ? "var(--away)" : "var(--home)"}
                strokeWidth="6"
                strokeLinecap="round"
              />
            ))
          )}
          <path
            d={"M" + x(current) + " 0V150"}
            stroke="white"
            strokeWidth="2"
          />
        </svg>
        <i
          style={{ left: x(current) / 10 + "%", top: y(current) / 1.5 + "%" }}
        />
        <div>
          {ticks.map((p) => (
            <small key={p} style={{ flex: p > 4 ? 300 : 720 }}>
              {label(p)}
            </small>
          ))}
        </div>
      </div>
      <div className="scrub">
        <button
          aria-label="Previous event"
          disabled={i === 0}
          onClick={() => set(i - 1)}
        >
          ‹
        </button>
        <input
          type="range"
          aria-label="Game timeline"
          aria-valuetext={
            label(current.period) +
            " " +
            current.clock +
            " " +
            current.away +
            " to " +
            current.home
          }
          min={0}
          max={rows.length - 1}
          value={i}
          onChange={(e) => set(+e.target.value)}
        />
        <button
          aria-label="Next event"
          disabled={i === rows.length - 1}
          onClick={() => set(i + 1)}
        >
          ›
        </button>
        <button onClick={() => set(null)}>{final ? "End" : "Latest"}</button>
      </div>
      <p>
        <b>
          {label(current.period)} · {current.clock}
        </b>
        <span>
          {away} {current.away} – {current.home} {home}
        </span>{" "}
        <span>{current.description}</span>
      </p>
    </section>
  );
}

function Plays({ rows }: { rows: EventRow[] }) {
  const [period, choose] = useView("play.period." + location.hash, "All"),
    [scoring, filter] = useView("play.scoring." + location.hash, false),
    [limit, more] = useView("play.limit." + location.hash, 20);
  const periods = [...new Set(rows.map((r) => label(r.period)))];
  const list = rows
    .filter((r, i) => {
      const prev = rows[i - 1];
      return (
        (period === "All" || label(r.period) === period) &&
        (!scoring || r.away > (prev?.away ?? 0) || r.home > (prev?.home ?? 0))
      );
    })
    .reverse();
  return (
    <Panel
      title="Play-by-play"
      action={
        <label>
          <input
            type="checkbox"
            checked={scoring}
            onChange={(e) => {
              filter(e.target.checked);
              more(20);
            }}
          />{" "}
          Scoring only
        </label>
      }
    >
      <Tabs
        items={["All", ...periods]}
        value={period}
        change={(v) => {
          choose(v);
          more(20);
        }}
      />
      <small>Latest first · Away – Home</small>
      {list.slice(0, limit).map((r) => (
        <div key={r.event} className="event-row">
          <small>
            {label(r.period)} {r.clock}
          </small>
          <span>{r.description || "Description unavailable"}</span>
          <b>
            {r.away}–{r.home}
          </b>
        </div>
      ))}
      {!list.length && <p>No matching events.</p>}
      {list.length > limit && (
        <button className="more" onClick={() => more(limit + 30)}>
          Show more · {list.length - limit} remaining
        </button>
      )}
    </Panel>
  );
}
const metrics = [
  ["Field goals", "fieldGoalPct"],
  ["Three-pointers", "threePointFieldGoalPct"],
  ["Free throws", "freeThrowPct"],
  ["Rebounds", "totalRebounds"],
  ["Offensive boards", "offensiveRebounds"],
  ["Assists", "assists"],
  ["Turnovers", "totalTurnovers"],
  ["Paint points", "pointsInPaint"],
  ["Fast break", "fastBreakPoints"],
  ["Steals", "steals"],
  ["Blocks", "blocks"],
  ["Fouls", "fouls"],
  ["Largest lead", "largestLead"],
];
function Comparison({ teams, stats }: { teams: Team[]; stats: Data[][] }) {
  const lines = metrics
    .map(([name, key]) => {
      const values = stats.map((items) => {
        const raw = items?.find(
          (s) =>
            s.name === key ||
            (key === "totalRebounds" && s.name === "rebounds"),
        )?.displayValue;
        return raw != null && String(raw).trim() !== ""
          ? Number(String(raw).replace("%", ""))
          : NaN;
      });
      return { name, key, values };
    })
    .filter((r) => r.values.every(Number.isFinite));
  if (!lines.length) return null;
  return (
    <Panel title="Team comparison">
      <div className="line">
        <TeamMark id={teams[0].id} />
        <TeamMark id={teams[1].id} />
      </div>
      {lines.map(({ name, key, values }) => {
        const percent = key.endsWith("Pct"),
          scale = percent ? 100 : Math.max(1, ...values);
        return (
          <div key={key} className="team-bars">
            {values.map((v, i) => (
              <div key={i}>
                <b>
                  {v}
                  {percent ? "%" : ""}
                </b>
                <span>
                  <i
                    style={{ width: Math.min(100, (100 * v) / scale) + "%" }}
                  />
                </span>
              </div>
            ))}
            <small>{name}</small>
          </div>
        );
      })}
    </Panel>
  );
}

export function GameCenter({
  tab,
  change,
  g,
  venue,
  away,
  home,
  box,
  quarters,
}: {
  tab: string;
  change: (v: string) => void;
  g: Game;
  venue?: string;
  away: Team;
  home: Team;
  box?: Data;
  quarters: Data[];
}) {
  const { tz } = useDesk(),
    live = isLive(g),
    final = g.hp != null && g.ap != null;
  const feed = useApi(
    live ? "games/" + g.id + "/live?history=true" : "",
    30000,
  );
  const log = usePlayLog(g);
  const p = feed.data?.payload,
    stale = feed.data?.stale || feed.isError;
  const a = final ? g.ap : score(p?.away?.score),
    h = final ? g.hp : score(p?.home?.score);
  const conflict = live && !!p && !verifiedPeriods(p);
  const rows = useMemo(() => chronological(log.data ?? []), [log.data]);
  const reliable =
    final &&
    analyzeLog(rows, a!, h!, { away: away.code, home: home.code }).complete;

  const clubs = [away, home],
    scores = [a, h],
    stats = clubs.map((t, i) =>
      final
        ? box?.teams?.find((s: Data) => s.team === t.id)?.stats
        : p?.[i ? "home" : "away"]?.statistics,
    );
  const periods = final
    ? quarters
    : (p?.home?.linescores ?? []).map((q: Data) => ({
        period: q.period,
        home: q.value,
        away: p?.away?.linescores?.find((x: Data) => x.period === q.period)
          ?.value,
      }));
  const title = final
    ? "Final"
    : live
      ? p
        ? (stale ? "Delayed · " : "Live · ") +
          (g.status === "STATUS_HALFTIME"
            ? "Halftime"
            : label(p.period) + " " + (p.clock ?? ""))
        : "Awaiting live score"
      : statuses(g);
  const checkpoints: Point[] = [];
  let ap = 0,
    hp = 0;
  for (const q of periods) {
    if (
      !live ||
      conflict ||
      q.period >= p?.period ||
      q.period !== checkpoints.length + 1 ||
      score(q.away) == null ||
      score(q.home) == null
    )
      break;
    ap += Number(q.away);
    hp += Number(q.home);
    checkpoints.push({
      period: q.period,
      clock: "0:00",
      away: ap,
      home: hp,
      description: "End of period",
    });
  }
  const samples: Point[] =
    live && p && !conflict && !stale
      ? [...(feed.data?.history ?? []), p]
          .filter((snapshot) => verifiedPeriods(snapshot))
          .map((snapshot) => ({
            period: snapshot.period,
            clock: snapshot.clock,
            away: Number(snapshot.away.score),
            home: Number(snapshot.home.score),
          }))
      : [];
  const points = observations(samples, checkpoints);
  const newest = points.at(-1);
  const synced =
    newest &&
    newest.away === a &&
    newest.home === h &&
    newest.period === p?.period &&
    newest.clock === p?.clock;
  const available = final && rows.length > 0;
  return (
    <div
      className="center"
      style={
        {
          "--away": "#" + colors[away.code],
          "--home": "#" + colors[home.code],
        } as CSSProperties
      }
    >
      <div className="line">
        <button className="more" onClick={() => go("matches")}>
          ← All games
        </button>
        <button
          className="more"
          onClick={() =>
            document.getElementById("game-report")?.scrollIntoView()
          }
        >
          Pregame comparison ↓
        </button>
      </div>
      <section className="arena" data-delayed={live && stale}>
        <div className="line">
          <small>
            {date(g.tip, tz, { dateStyle: "medium", timeStyle: "short" })}
          </small>
          <strong>{title}</strong>
        </div>
        <div className="arena-score">
          {clubs.map((t, i) => (
            <button
              key={t.id}
              onClick={() =>
                go(
                  "teams/" + t.id + "?season=" + g.season + "&stage=" + g.stage,
                )
              }
            >
              <Badge team={t} />
              <span>
                {t.name}
                <small>{i ? "Home" : "Away"}</small>
              </span>
              <b>{scores[i] ?? "–"}</b>
            </button>
          ))}
        </div>
        {conflict && (
          <p className="verify">
            Quarter totals pending verification · Reported score shown
          </p>
        )}
        {!conflict && !!periods.length && (
          <div className="splits">
            {periods.map((q: Data) => (
              <span key={q.period}>
                <small>{label(q.period)}</small>
                {q.away ?? "–"} : {q.home ?? "–"}
              </span>
            ))}
          </div>
        )}
        <div className="line">
          <small>
            {venue ?? "Venue unavailable"} · {g.id}
          </small>
          {live && feed.data?.retrieved && (
            <small>
              As of{" "}
              {date(feed.data.retrieved, tz, {
                dateStyle: "short",
                timeStyle: "short",
              })}
            </small>
          )}
        </div>
      </section>
      {available && (
        <Tabs items={["Summary", "Play-by-play"]} value={tab} change={change} />
      )}
      {available && tab === "Play-by-play" ? (
        <>
          {!reliable && (
            <p>Unreconciled log. Scores may include corrections.</p>
          )}
          <Plays rows={rows} />
        </>
      ) : (
        <>
          {reliable ? (
            <Timeline
              key="final"
              rows={rows}
              away={away.code}
              home={home.code}
              final
            />
          ) : live && !conflict && !stale && synced ? (
            <Timeline
              key="live"
              rows={points}
              away={away.code}
              home={home.code}
              final={false}
            />
          ) : null}
          {live && (
            <p>
              {stale || conflict || !synced
                ? "Momentum unavailable until a fresh score and clock reconcile."
                : "Saved scores and quarter breaks only. Runs and lead changes between updates may be missed."}{" "}
              Play-by-play and player totals follow the final import.
            </p>
          )}
          {final && a !== null && h !== null && (
            <p className="recap">
              {a === h
                ? "Tied"
                : (a > h ? away.name : home.name) +
                  " won by " +
                  Math.abs(a - h)}
              {periods.length > 4
                ? " after " + (periods.length - 4) + " OT"
                : ""}
              . {recap(periods, a, h, [away.code, home.code])}{" "}
              {reliable
                ? ""
                : log.isPending
                  ? "Checking play-by-play…"
                  : "Lead chart withheld until the log reconciles."}
            </p>
          )}
          {final && box?.players?.length > 0 && (
            <div className="center-stars">
              {clubs.map((t, i) => (
                <div key={t.id}>
                  <TeamMark id={t.id} /> · Scoring leaders
                  <Leaders
                    players={box?.players ?? []}
                    scope={"season=" + g.season + "&stage=" + g.stage}
                    team={t.id}
                    total={scores[i]}
                  />
                </div>
              ))}
            </div>
          )}
          {((live && !conflict && !stale) || final) && (
            <Comparison teams={clubs} stats={stats} />
          )}
        </>
      )}
    </div>
  );
}
