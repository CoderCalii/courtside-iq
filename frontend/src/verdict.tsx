import { useState } from "react";
import { scoutingRead } from "./matchup";
import { Badge, colors, Data, fmt, signed, useDesk } from "./shared";
import { ChevronDown } from "lucide-react";

export function Verdict({ pair }: { pair: Data[] }) {
  const d = useDesk();
  const [index, select] = useState(0);
  const { rows, enough, leader, strongest, counter, sensitive } = scoutingRead(
    pair[0].games,
    pair[1].games,
  );
  const codes = pair.map((t) => t.team.code);
  const active = rows[index];
  const scale = Math.max(1, ...rows.map((row) => Math.abs(row.edge ?? 0)));
  const describe = (row: typeof active) => {
    const code = codes[row.edge! > 0 ? 0 : 1];
    const amount = Math.abs(row.edge!).toFixed(1);
    if (row.label === "Allowed")
      return code + " allowed " + amount + " fewer points per game.";
    if (row.label === "Scored")
      return code + " scored " + amount + " more points per game.";
    return code + " had a " + amount + "-point advantage in " + row.label + ".";
  };
  const dates = pair.flatMap((t) => t.games.map((g: Data) => g.date)).sort();
  return (
    <section className="verdict">
      <div className="verdict-top">
        {leader !== null && <Badge team={pair[leader].team} />}
        <div>
          <small>Scouting report · Average scoring margin</small>
          <h2>
            {!enough
              ? "Too few games to call an edge"
              : leader === null
                ? "Even scoring margins"
                : "Average margin gap · " +
                  codes[leader] +
                  " +" +
                  Math.abs(rows[0].edge!).toFixed(1) +
                  " points per game"}
          </h2>
        </div>
      </div>
      <div className="verdict-sample">
        {pair.map((t, i) => (
          <span key={codes[i]}>
            {codes[i]} <b>{signed(t.record.margin)}</b> · {t.record.n} games
          </span>
        ))}
      </div>
      {enough && strongest && (
        <p>
          {describe(strongest)} {counter && describe(counter)}
        </p>
      )}
      {sensitive && (
        <p className="sensitive">
          Removing one game can erase or reverse this edge.
        </p>
      )}
      <small>
        {!enough ? "At least five games per team required. " : ""}
        {dates[0]} – {dates.at(-1)} · Different schedules · No opponent
        adjustment
      </small>
      <details>
        <summary>
          Compare gaps & inspect games <ChevronDown size={15} />
        </summary>
        <div className="gap-header">
          <b>{codes[0]}</b>
          <span>Advantage by category</span>
          <b>{codes[1]}</b>
        </div>
        {rows.map((row, i) => {
          const edge = row.edge ?? 0;
          const color = colors[codes[edge > 0 ? 0 : 1]];
          const width = (Math.abs(edge) / scale) * 50;
          return (
            <button
              key={row.label}
              aria-pressed={i === index}
              onClick={() => select(i)}
            >
              <b>{fmt(row.means[0])}</b>
              <span>{row.label}</span>
              <b>{fmt(row.means[1])}</b>
              <span className="gap-track">
                <i
                  style={{
                    left: (edge > 0 ? 50 - width : 50) + "%",
                    width: width + "%",
                    background: color
                      ? "color-mix(in srgb, #" + color + " 60%, white)"
                      : undefined,
                  }}
                />
              </span>
            </button>
          );
        })}
        <small>
          Bars point toward the better average. Lower is better for points
          allowed. Quarter margins overlap the full game.
        </small>
        <h3>{active.label} · Supporting games</h3>
        <div className="gap-games">
          {pair.map((t, i) => (
            <div key={codes[i]}>
              <b>
                {codes[i]} · {active.counts[i]}/{t.games.length}
              </b>
              {t.games.map((g: Data) => {
                const value = active.measure(
                  g as Parameters<typeof active.measure>[0],
                );
                return (
                  <a key={g.id} href={"#matches/" + g.id}>
                    <span>
                      {g.date.slice(5)} {g.venue === "home" ? "vs" : "@"}{" "}
                      {d.teams.find((x) => x.id === g.opponent)?.code}
                    </span>
                    <b>{value ?? "—"}</b>
                  </a>
                );
              })}
            </div>
          ))}
        </div>
        <small>
          Missing periods (—) are excluded. The headline compares final margins
          including overtime. A sensitivity warning appears if removing any one
          game from both samples changes the leader or creates a tie.
        </small>
      </details>
    </section>
  );
}
