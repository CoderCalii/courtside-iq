import { Data, TeamMark, Select, fmt, signed, useView } from "./shared";
import {
  restGroup,
  selectExamples,
  describeExamples,
  type Rest,
} from "./similarity";

const sides = ["home", "away"];
const initial = { distance: "5", rest: "all", turnaround: "all" };
const restText = (x: Rest) => [x.home ?? "—", x.away ?? "—"].join(" / ");
export function SimilarGames({ r }: { r: Data }) {
  const sim = r.factors.similar,
    w = r.factors.workload;
  const schedule: Rest | null = w
    ? { home: w.home.rest, away: w.away.rest }
    : null;
  const [filters, save] = useView(
    "similar." + [r.season, r.stage, r.home.team.id, r.away.team.id].join("."),
    initial,
  );
  const [limit, show] = useView("examples." + location.hash, 5);
  function change(patch: Partial<typeof initial>) {
    show(5);
    save({ ...filters, ...patch });
  }
  const group = selectExamples(
    sim.examples,
    +filters.distance,
    filters.rest,
    filters.turnaround,
  );
  const shown = group.slice(0, limit);
  const summary = describeExamples(group);
  const active =
    filters.distance !== "5" ||
    filters.rest !== "all" ||
    filters.turnaround !== "all";
  return (
    <div className="situations">
      <div className="situation-controls">
        <label>
          Profile gap
          <Select
            label="Profile gap"
            value={filters.distance}
            items={[
              ["5", "Within 5 points"],
              ["4", "Within 4 points"],
              ["3", "Within 3 points"],
              ["2", "Within 2 points"],
            ]}
            onChange={(distance) => change({ distance })}
          />
        </label>
        <label>
          Days off
          <Select
            label="Days off"
            value={filters.rest}
            items={[
              ["all", "Any rest"],
              ["home", "Home rested more"],
              ["equal", "Equal rest"],
              ["away", "Away rested more"],
            ]}
            onChange={(rest) => change({ rest })}
          />
        </label>
        <label>
          Back-to-back
          <Select
            label="Back-to-back"
            value={filters.turnaround}
            items={[
              ["all", "Any schedule"],
              ["home", "Home on back-to-back"],
              ["away", "Away on back-to-back"],
              ["neither", "Neither team"],
            ]}
            onChange={(turnaround) => change({ turnaround })}
          />
        </label>
        {schedule && restGroup(schedule) !== "unknown" && (
          <button
            className="more"
            onClick={() => change({ rest: restGroup(schedule) })}
          >
            Match rest advantage ({restText(schedule)})
          </button>
        )}
        {active && (
          <button className="more" onClick={() => change(initial)}>
            Reset filters
          </button>
        )}
      </div>
      <div className="situation-title" role="status">
        <strong>
          {group.length} of {sim.eligible} games
        </strong>{" "}
        fit the selected conditions
        {group.length > 0 && group.length < 10 ? " · Small sample" : ""}
      </div>
      {summary ? (
        <>
          <div className="situation-grid">
            <div>
              <small>Home wins</small>
              <strong>{summary.home}</strong>
            </div>
            <div>
              <small>Away wins</small>
              <strong>{summary.away}</strong>
            </div>
            <div>
              <small>Within 5 at final</small>
              <strong>{summary.close}</strong>
            </div>
            <div>
              <small>Median home margin</small>
              <strong>{signed(summary.median)}</strong>
            </div>
          </div>
          {summary.complete > 0 ? (
            <div className="game-flow">
              <div>
                <small>
                  Average home margin by quarter · {summary.complete} games
                </small>
                <div className="period-flow">
                  {summary.quarters.map((v, i) => (
                    <div key={i}>
                      <small>Q{i + 1}</small>
                      <b>{signed(v ?? undefined)}</b>
                    </div>
                  ))}
                </div>
              </div>
              <p>
                {summary.led ? (
                  <>
                    <strong>
                      {summary.held} of {summary.led}
                    </strong>{" "}
                    halftime leaders won the game.
                  </>
                ) : (
                  "All recorded halftime scores were tied."
                )}{" "}
                <small>
                  Only games with four recorded quarters. Tied halves excluded
                  from the count.
                </small>
              </p>
            </div>
          ) : (
            <p>Complete quarter scores unavailable.</p>
          )}
          <div className="situation-title">
            <strong>Closest games</strong> · Showing {shown.length} of{" "}
            {group.length}
          </div>
          <small>
            Home first · Points for / against over five games · Rest in days off
          </small>
          <div className="similar-line">
            <small>Teams</small>
            <small>Home PF / PA</small>
            <small>Away PF / PA</small>
            <small>Rest</small>
            <small>Gap</small>
            <small>Final</small>
          </div>
          {[
            {
              id: null,
              home: r.home.team.id,
              away: r.away.team.id,
              profiles: { home: sim.target[0], away: sim.target[1] },
            },
            ...shown,
          ].map((x: Data) => {
            const row = (
              <>
                <span>
                  <TeamMark id={x.home} /> <TeamMark id={x.away} />
                  {x.date && <small>{x.date}</small>}
                </span>
                {sides.map((k) => (
                  <span key={k}>
                    {fmt(x.profiles[k][0])}
                    <span className="profile-separator"> / </span>
                    <span className="profile-against">
                      {fmt(x.profiles[k][1])}
                    </span>
                  </span>
                ))}
                <span>
                  {x.id
                    ? restText(x.rest)
                    : schedule
                      ? restText(schedule)
                      : "—"}
                </span>
                <b>{x.id ? fmt(x.distance, 2) : "Now"}</b>
                <span>{x.id ? x.hp + "–" + x.ap : "—"}</span>
              </>
            );
            return x.id ? (
              <a className="similar-line" key={x.id} href={"#matches/" + x.id}>
                {row}
              </a>
            ) : (
              <div key="target" className="similar-line">
                {row}
              </div>
            );
          })}

          {group.length > 5 && (
            <button
              className="more"
              onClick={() => show(limit >= group.length ? 5 : limit + 10)}
            >
              {limit >= group.length
                ? "Show closest five"
                : "Show " + Math.min(10, group.length - limit) + " more games"}
            </button>
          )}
        </>
      ) : (
        <p>
          {active
            ? "Try a wider profile gap or reset the schedule filters."
            : "No comparable results in this stage. Choose another matchup or season."}
        </p>
      )}
      <details>
        <summary>How games are matched</summary>
        <p>
          Each team’s latest five games set the scoring profile, regardless of
          the sample selector. We compare home and away scoring and points
          allowed with each candidate’s preceding five results. Gap is the root
          mean square difference across these four averages.
        </p>
        <p>
          Only other teams in this season and stage qualify. Day-level rest
          comes from recorded schedules. Missing fixtures can overstate rest.
          The shortcut matches which side had more rest, keeping other filters.
          Results and quarter scores never determine inclusion.
        </p>
        <small>
          These counts describe historical outcomes. They do not estimate win
          probability.
        </small>
      </details>
    </div>
  );
}
