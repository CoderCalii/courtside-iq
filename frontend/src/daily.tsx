import { useView } from "./shared";
import { useEffect, useState } from "react";
import { Data, TeamMark, fmt, signed, useApi, useDesk } from "./shared";
import "./daily.css";

export function Daily({ day }: { day: string }) {
  const d = useDesk();
  const [selected, pick] = useView("brief." + d.params + day + d.tz, "");
  const path =
    "daily-brief?" +
    d.params +
    "&local_date=" +
    day +
    "&tz=" +
    encodeURIComponent(d.tz);
  const q = useApi(path);
  const r = q.data;
  const code = (id: number) => d.teams.find((t) => t.id === id)?.code;
  if (!r)
    return (
      <small role="status">
        {q.isError
          ? "Daily briefing unavailable. Retrying automatically."
          : "Checking recent results…"}
      </small>
    );
  const items = [
    ["positive", "Best avg margin"],
    ["negative", "Worst avg margin"],
    ["scorer", "Scoring leader"],
    ["shift", "Biggest margin swing"],
  ].filter(([key]) => r[key]);
  const active = r[selected];
  return (
    <section className="daily" aria-label="Daily briefing">
      <div className="daily-title">
        <strong>Daily briefing</strong>
      </div>
      <small>
        {q.isError ? "Refresh failed · Last known figures · " : ""}Full slate ·
        Last 5 finals through {day} · {r.eligible}/{r.total} teams eligible
      </small>
      {!items.length ? (
        <p>
          No qualifying trends yet. Each team needs five completed games in this
          stage.
        </p>
      ) : (
        <div className="daily-grid">
          {items.map(([key, label]) => {
            const row = r[key];
            return (
              <button
                key={key}
                aria-expanded={selected === key}
                onClick={() => pick(selected === key ? "" : key)}
              >
                <small>
                  {row.tied ? "Joint · " : ""}
                  {label}
                </small>
                <TeamMark id={row.team}>{row.name ?? code(row.team)}</TeamMark>
                <span>
                  {key === "scorer" ? (
                    fmt(row.points) + " PPG"
                  ) : key === "shift" ? (
                    <>
                      {signed(row.previous)} → {signed(row.margin)}
                    </>
                  ) : (
                    <>
                      {signed(row.margin)} · {row.wins}–{5 - row.wins}
                    </>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {active && (
        <div className="daily-proof">
          <strong>
            {active.name ?? code(active.team)} ·{" "}
            {selected === "scorer" ? "Points" : "Final margins"}
          </strong>
          <p>
            {selected === "scorer"
              ? "Highest average among " +
                r.players +
                " players with points recorded in all five team games."
              : selected === "shift"
                ? "Largest absolute change in average margin among " +
                  r.windows +
                  " teams with ten finals. Latest five shown first, then the previous five."
                : "Average point differential across the latest five completed games, including overtime."}{" "}
            {active.tied && "One of multiple tied leaders."}
          </p>
          <div>
            {active.games.map((g: Data) => (
              <a key={g.id} href={"#matches/" + g.id}>
                <small>
                  {g.date.slice(5)} · {code(g.opponent)}
                </small>
                <b>{selected === "scorer" ? g.value : signed(g.value)}</b>
              </a>
            ))}
          </div>
        </div>
      )}
      {r.watch && <Watch key={path} report={r} scope={path} code={code} />}
    </section>
  );
}

const metrics: Record<string, string> = {
  value: "Avg margin",
  scored: "Points scored",
  allowed: "Points allowed",
};

function Watch({
  report,
  scope,
  code,
}: {
  report: Data;
  scope: string;
  code: (id: number) => string | undefined;
}) {
  const key = "desk.watch." + scope;
  const [last] = useState<Data | null>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) || "null");
    } catch {
      return null;
    }
  });
  const games: Data[] = report.watch;
  const snapshot = JSON.stringify(
    Object.fromEntries(
      games.map((g) => [
        g.id,
        JSON.stringify(
          g.signals.map((s: Data) => [
            s.team,
            s.player ?? s.stat,
            s.recent,
            s.previous,
            s.adjusted <= 0.05,
          ]),
        ),
      ]),
    ),
  );
  useEffect(() => {
    try {
      localStorage.setItem(key, snapshot);
    } catch {
      /* Private storage can be unavailable. */
    }
  }, [key, snapshot]);
  const current = JSON.parse(snapshot);
  const [all, setAll] = useView("watch.all." + scope, false);
  const removed = last
    ? Object.keys(last).filter((id) => !current[id]).length
    : 0;
  return (
    <div className="watch">
      <div className="daily-title">
        <strong>Games to watch</strong>
        <small>Full slate · {games.length} flagged</small>
      </div>
      {removed > 0 && (
        <small>
          {removed} dropped off since your last visit to this slate.
        </small>
      )}
      {!games.length && (
        <p>
          No qualifying changes across {report.windows} teams with ten finals
          and {report.tested} eligible players.
        </p>
      )}
      {(all ? games : games.slice(0, 3)).map((g, i) => {
        const lead = g.signals[0];
        return (
          <details key={g.id}>
            <summary>
              <span className="watch-pair">
                <small>{i + 1}</small>
                <TeamMark id={g.away}>{code(g.away)}</TeamMark> @
                <TeamMark id={g.home}>{code(g.home)}</TeamMark>
              </span>
              <span>
                {lead.name ?? code(lead.team)} ·{" "}
                {lead.player ? "PPG" : metrics[lead.stat]}{" "}
                <span
                  className={
                    lead.recent > lead.previous !== (lead.stat === "allowed")
                      ? "pos"
                      : "neg"
                  }
                >
                  {lead.recent > lead.previous ? "↑" : "↓"}{" "}
                  {fmt(Math.abs(lead.recent - lead.previous))}
                </span>
                {lead.adjusted <= 0.05 && <small> · Significant</small>}
                {g.signals.length > 1 && (
                  <small> · {g.signals.length - 1} more</small>
                )}
              </span>
              <b>
                {last && last[g.id] !== current[g.id]
                  ? last[g.id]
                    ? "Updated"
                    : "New"
                  : ""}{" "}
                ⌄
              </b>
            </summary>
            <a href={"#matches/" + g.id}>Open matchup ↗</a>
            {g.signals.map((s: Data) => {
              const player = s.player != null;
              const pretty = s.stat === "value" ? signed : fmt;
              return (
                <details
                  key={s.team + "-" + (s.player ?? s.stat)}
                  className="watch-proof"
                >
                  <summary>
                    {code(s.team)} ·{" "}
                    {player ? s.name + " PPG" : metrics[s.stat]} ·{" "}
                    {pretty(s.previous)} → {pretty(s.recent)}
                  </summary>
                  <p>
                    Latest five first, then previous {player ? 15 : 5} team
                    games.{" "}
                    {player &&
                      (s.adjusted <= 0.05
                        ? "Significant scoring change"
                        : "Descriptive change only")}
                    {player && " · adjusted p = " + s.adjusted.toFixed(4)}
                  </p>
                  <div>
                    {s.games.map((row: Data) => (
                      <a key={row.id} href={"#matches/" + row.id}>
                        <small>
                          {row.date.slice(5)} · {code(row.opponent)}
                        </small>
                        <b>{pretty(row[s.stat ?? "value"])}</b>
                      </a>
                    ))}
                  </div>
                </details>
              );
            })}
          </details>
        );
      })}
      {games.length > 3 && (
        <button onClick={() => setAll(!all)}>
          {all ? "Show top 3" : "Show all " + games.length}
        </button>
      )}
      <details className="watch-method">
        <summary>How games rank</summary>
        <p>
          Through the selected day, including finals on that date. Team averages
          must move at least 8 points over five games versus the five before.
          Lower points allowed means fewer conceded.
        </p>
        <p>
          Players need points recorded in all 20 team games. We flag a 5 PPG
          swing or a significant change over the latest five versus the prior
          15. Significant changes rank first, then the number of flags, then
          later tipoff.
        </p>
        <p>
          Two-sided exact permutation test of mean scoring, Holm-adjusted across{" "}
          {report.tested} players on this slate at 0.05. Assumes interchangeable
          games. Minutes, opponents and repeated daily checks can affect
          interpretation.
        </p>
        <p>
          New and updated flags compare with the last time this browser opened
          this slate.
        </p>
      </details>
    </div>
  );
}
