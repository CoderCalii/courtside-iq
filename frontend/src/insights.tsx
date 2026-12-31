import { verifiedPeriods } from "./integrity";
import { useContext } from "react";
import { Favorites, follows } from "./commands";
import { useQueries } from "@tanstack/react-query";
import {
  Data,
  Game,
  TeamMark,
  PlayerName,
  go,
  isLive,
  apiOptions,
  signed,
  Wait,
  useApi,
  useDesk,
} from "./shared";

export function clutch(g: Game, p?: Data) {
  const clock = /^(?:(\d+):)?(\d{1,2}(?:\.\d+)?)$/.exec(
    String(p?.clock ?? "").trim(),
  );
  const seconds = clock ? Number(clock[1] ?? 0) * 60 + Number(clock[2]) : NaN;
  return (
    g.status === "STATUS_IN_PROGRESS" &&
    p &&
    p.period >= 4 &&
    seconds > 0 &&
    seconds <= 300 &&
    p.home?.score != null &&
    p.away?.score != null &&
    p.home.score !== "" &&
    p.away.score !== "" &&
    Math.abs(p.home.score - p.away.score) <= 5
  );
}
export function useFeature(games: Game[]) {
  const stars = useContext(Favorites);
  const live = games.filter(isLive);
  const feeds = useQueries({
    queries: live.map((g) =>
      apiOptions<Data>("games/" + g.id + "/live", 30000),
    ),
  });
  const ranked = live
    .map((game, i) => {
      const q = feeds[i],
        p = q.data?.payload,
        a = p?.away?.score,
        b = p?.home?.score;
      const gap =
        a != null && b != null && a !== "" && b !== ""
          ? Math.abs(Number(a) - Number(b))
          : NaN;
      const fresh = Number.isFinite(gap) && !q.data?.stale && !q.isError;
      return {
        game,
        priority: !fresh
          ? 5
          : clutch(game, p)
            ? 0
            : p.period > 4 || (p.period === 4 && gap <= 5)
              ? 1
              : follows(game, stars)
                ? 2
                : gap <= 5
                  ? 3
                  : 4,
        gap: fresh ? gap : Infinity,
        period: p?.period || 0,
      };
    })
    .sort(
      (a, b) => a.priority - b.priority || a.gap - b.gap || b.period - a.period,
    );
  const other = games
    .filter((g) => !isLive(g))
    .sort(
      (a, b) =>
        Number(follows(b, stars)) - Number(follows(a, stars)) ||
        (a.hp != null && b.hp != null && a.ap != null && b.ap != null
          ? Math.abs(a.hp - a.ap) - Math.abs(b.hp - b.ap)
          : Number(a.hp != null) - Number(b.hp != null)),
    );
  return {
    ordered: [...ranked.map((r) => r.game), ...other],
    clutchCount: ranked.filter((r) => !r.priority).length,
    delayed: ranked.filter((r) => r.priority === 5).length,
    following: games.filter((g) => follows(g, stars)).length,
  };
}

export function Leaders({
  scope,
  players,
  team,
  total,
}: {
  scope?: string;
  players: Data[];
  team: number;
  total?: number | null;
}) {
  const rows = players
    .filter(
      (x) =>
        x.team === team &&
        !x.dnp &&
        x.stats?.points != null &&
        x.stats.points !== "" &&
        Number.isFinite(+x.stats.points),
    )
    .sort((a, b) => +b.stats.points - +a.stats.points);
  return (
    <>
      {rows
        .filter((x) => +x.stats.points === +rows[0].stats.points)
        .map((x) => (
          <button
            className="top-player"
            key={x.player}
            onClick={() =>
              go(
                "players/" + x.player + ":" + team + (scope ? "?" + scope : ""),
              )
            }
          >
            <PlayerName id={x.player} name={x.name} />
            <span>
              <strong>{x.stats.points} PTS</strong> · {x.stats.rebounds ?? "—"}{" "}
              REB · {x.stats.assists ?? "—"} AST
              {total && total >= +x.stats.points
                ? " · " +
                  Math.round((100 * x.stats.points) / total) +
                  "% of team points"
                : ""}
            </span>
          </button>
        ))}
    </>
  );
}

export function Periods({
  game,
  p,
  rows,
}: {
  game: Game;
  p?: Data;
  rows?: Data[];
}) {
  const { teams } = useDesk();
  const code = (id: number) => teams.find((t) => t.id === id)?.code;
  if (p && !verifiedPeriods(p))
    return <span className="verify">Quarter totals pending verification</span>;
  const periods: Data[] = rows?.length
    ? rows
    : (p?.home?.linescores ?? []).map((q: Data) => ({
        period: q.period,
        home: q.value,
        away: p?.away?.linescores?.find((a: Data) => a.period === q.period)
          ?.value,
      }));
  if (!periods.length) return null;
  return (
    <span
      className="period-grid"
      style={{ gridTemplateColumns: "auto repeat(" + periods.length + ",1fr)" }}
    >
      <span>
        <small>PTS</small>
        <span>{code(game.away)}</span>
        <span>{code(game.home)}</span>
      </span>
      {periods.map((q) => {
        const gap = q.away != null && q.home != null ? q.away - q.home : 0;
        return (
          <span key={q.period}>
            <small>
              {q.period > 4 ? "OT" + (q.period - 4) : "Q" + q.period}
            </small>
            {(["away", "home"] as const).map((side) => (
              <span
                key={side}
                aria-label={
                  code(game[side]) + " " + side + " " + (q[side] ?? "pending")
                }
                className={(side === "away" ? gap : -gap) > 0 ? "heat" : ""}
              >
                {q[side] ?? "–"}
              </span>
            ))}
          </span>
        );
      })}
    </span>
  );
}

export function Scouting({ g }: { g: Game }) {
  const report = useApi(
    "reports/daily?day=" + g.day.replace(/^(....)(..)(..)$/, "$1-$2-$3"),
    120000,
  );
  const item = report.data?.games.find((x: Data) => x.game === g.id);
  const sides: Data[] = item ? [item.away, item.home] : [];
  const gaps = item
    ? sides[0].quarters
        .map((a: number | null, i: number) => {
          const b = sides[1].quarters[i];
          return { i, gap: a == null || b == null ? 0 : a - b };
        })
        .sort((a: Data, b: Data) => Math.abs(b.gap) - Math.abs(a.gap))
    : [];
  const best = gaps[0];
  return (
    <section className="scouting">
      <div className="line">
        <h2>Daily scouting</h2>
        <button
          className="more"
          onClick={() => go("matches/" + g.id + "/scouting")}
        >
          Pregame report →
        </button>
      </div>
      {!item ? (
        report.isPending ? (
          <Wait error={false} />
        ) : (
          <p>Pregame samples unavailable.</p>
        )
      ) : (
        <>
          <small>
            Pregame · Up to 10 previous games {report.isError ? "· Cached" : ""}
          </small>
          <div className="form-grid">
            {["Team", "W–L", "Margin", "Q1", "Q2", "Q3", "Q4"].map((h) => (
              <small key={h}>{h}</small>
            ))}
            {sides.map((s) => (
              <div key={s.team.id}>
                <TeamMark id={s.team.id} />
                <b>{s.form.n ? s.form.wins + "–" + s.form.losses : "—"}</b>
                {signed(s.form.margin)}
                {s.quarters.map((v: number | null, i: number) => (
                  <span
                    key={i}
                    className={v == null || !v ? "" : v > 0 ? "heat" : "cold"}
                  >
                    {signed(v ?? undefined)}
                  </span>
                ))}
              </div>
            ))}
          </div>
          <small>Average point margins by game and quarter</small>
          <p>
            {Math.abs(best?.gap ?? 0) >= 0.05 &&
            sides.every((s) => s.form.n >= 5) ? (
              <>
                Largest split in <b>Q{best.i + 1}</b> ·{" "}
                {sides[best.gap > 0 ? 0 : 1].team.code} averaged a{" "}
                {Math.abs(best.gap).toFixed(1)}-point better margin.
              </>
            ) : (
              "Too little separation or fewer than five games per team."
            )}
          </p>
        </>
      )}
    </section>
  );
}
