import { useView } from "./shared";
import { Data, Panel, PlayerName, TeamMark, useApi, useDesk } from "./shared";
import { PerformanceFindings } from "./playerTrends";
import "./radar.css";

const categories = [
  "Scoring breakout",
  "Scoring decline",
  "More playing time",
  "Scoring streak",
  "Three-point slump",
  "True shooting down",
  "Margin swing",
];

export function Radar() {
  const d = useDesk();
  const q = useApi("league-radar?" + d.params, 300000);
  const [team, filter] = useView("radar.team." + d.params, "");
  const [kind, select] = useView("radar.kind." + d.params, "Highlights");
  const [limit, setLimit] = useView("radar.limit." + d.params, 7);
  const r = q.data;
  const rows: Data[] = (r?.findings ?? []).filter(
    (f: Data) => !team || String(f.team) === team,
  );
  const options = ["Highlights", "All findings", ...categories];
  const matching = (cat: string) => rows.filter((f) => f.title === cat);
  const visible =
    kind === "Highlights"
      ? categories.flatMap((c) => matching(c).slice(0, 1))
      : kind === "All findings"
        ? rows
        : matching(kind);
  return (
    <Panel title="League intelligence radar">
      <div className="radar">
        <div className="radar-tools">
          <select
            aria-label="Radar category"
            value={kind}
            onChange={(e) => {
              select(e.target.value);
              setLimit(7);
            }}
          >
            {options.map((c) => (
              <option key={c} value={c}>
                {c}
                {c === "Highlights"
                  ? ""
                  : " (" +
                    (c === "All findings" ? rows.length : matching(c).length) +
                    ")"}
              </option>
            ))}
          </select>
          <select
            aria-label="Radar team"
            value={team}
            onChange={(e) => {
              filter(e.target.value);
              setLimit(7);
            }}
          >
            <option value="">All teams</option>
            {[...d.teams]
              .sort((a, b) => a.code.localeCompare(b.code))
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code}
                </option>
              ))}
          </select>
          {r && (
            <small>
              League scan · {r.teams} teams · {r.players} players
            </small>
          )}
        </div>
        {q.isError && (
          <p role="status">
            Radar refresh failed. Any visible findings may be out of date.
          </p>
        )}
        {q.isLoading ? (
          <p role="status">Checking recent games…</p>
        ) : (
          r && (
            <>
              <small>
                {kind === "Highlights"
                  ? "Latest finding per category"
                  : "Newest first"}{" "}
                · Latest stage results, independent of slate date. Players must
                have appeared in one of their team’s last three games.
              </small>
              {!visible.length && (
                <p>No qualifying findings for this selection.</p>
              )}
              {visible.slice(0, limit).map((f) => {
                const code = d.teams.find((t) => t.id === f.team)?.code;
                return (
                  <div
                    className="radar-row"
                    key={[f.team, f.player, f.title].join("-")}
                  >
                    <a
                      className="radar-link"
                      href={
                        "#" +
                        (f.player
                          ? "players/" + f.player + ":" + f.team
                          : "teams/" + f.team) +
                        "?" +
                        d.params +
                        "&window=10&venue=all&from=radar"
                      }
                    >
                      <TeamMark id={f.team}>{code}</TeamMark>
                      {f.player && <PlayerName id={f.player} name={f.name} />}
                      <small>{f.games[0].date.slice(5)} ↗</small>
                    </a>
                    <PerformanceFindings items={[f]} />
                  </div>
                );
              })}
              {kind === "Highlights" && rows.length > visible.length ? (
                <button className="more" onClick={() => select("All findings")}>
                  Browse all {rows.length} findings
                </button>
              ) : (
                visible.length > limit && (
                  <button className="more" onClick={() => setLimit(limit + 14)}>
                    Show more · {visible.length - limit} remaining
                  </button>
                )
              )}
            </>
          )
        )}
      </div>
    </Panel>
  );
}
