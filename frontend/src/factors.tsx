import { Personnel } from "./personnel";
import {
  Data,
  TeamMark,
  Panel,
  Tabs,
  pct,
  signed,
  fmt,
  useView,
  useDesk,
  date,
} from "./shared";
import { SimilarGames } from "./similar-games";
import { gap } from "./matchup";

function Shooting({
  team,
  other,
  league,
}: {
  team: Data;
  other: Data;
  league: Data;
}) {
  const attack = team.efficiency.shooting,
    allowed = other.efficiency.opponent_shooting;
  const enough = Math.min(attack.n, allowed.n) >= 5 && league.n >= 30;
  const stats = [
    ["three", "3PT %"],
    ["efg", "Effective FG %"],
    ["three_attempt_rate", "3PT share"],
    ["free_throw_rate", "FTA / FGA"],
  ];
  const code = team.team.code,
    opp = other.team.code;
  const options = [
    ["three", "from three"],
    ["efg", "in effective field goal percentage"],
  ];
  const focus = options
    .flatMap(([key, label]) => {
      const x = attack[key],
        y = allowed[key],
        ref = league[key];
      if (!enough || ![x, y, ref].every(Number.isFinite)) return [];
      const offense = gap(x * 100, ref * 100)!,
        defense = gap(y * 100, ref * 100)!;
      return [
        {
          label,
          x,
          y,
          ref,
          weight: Math.min(Math.abs(offense), Math.abs(defense)),
        },
      ];
    })
    .sort((a, b) => b.weight - a.weight)[0];
  let line = "Limited shooting data. Compare the sample counts below.";
  if (focus) {
    const { label, x, y, ref } = focus;
    line =
      code +
      " posted " +
      pct(x) +
      " " +
      label +
      ". " +
      opp +
      " allowed " +
      pct(y) +
      " against a stage average of " +
      pct(ref) +
      ".";
  }
  return (
    <div>
      <div className="factor-direction">
        <TeamMark id={team.team.id} /> offense <span>vs</span>{" "}
        <TeamMark id={other.team.id} /> defense
      </div>
      <p>{line}</p>
      <div className="shot-row">
        <small>Measure</small>
        <small>{code}</small>
        <small>{opp} allows</small>
        <small>Stage</small>
      </div>
      {stats.map(([key, label]) => (
        <div className="shot-row" key={key}>
          <span>{label}</span>
          <b>{pct(attack[key])}</b>
          <b>{pct(allowed[key])}</b>
          <small>{pct(league[key])}</small>
        </div>
      ))}
      <small>
        {attack.n} games on offense · {allowed.n} on defense
      </small>
    </div>
  );
}

export function Factors({ r }: { r: Data }) {
  const f = r.factors,
    d = useDesk(),
    w = f.workload,
    sim = f.similar;
  const [tab, change] = useView("matchup.context", "Shooting");
  const sides = ["home", "away"];
  const pair = sides.map((k) => r[k]);
  const metrics = (label: string, fn: (k: string) => React.ReactNode) => (
    <div className="factor-line">
      <span>{label}</span>
      {sides.map((k) => (
        <b key={k}>{fn(k)}</b>
      ))}
    </div>
  );
  const heading = metrics("Measure", (k) => <TeamMark id={r[k].team.id} />);
  return (
    <div className="match-factors">
      <Panel
        title="Matchup factors"
        action={
          <Tabs
            items={["Shooting", "Form", "Schedule", "Players", "Similar games"]}
            value={tab}
            change={change}
          />
        }
      >
        {tab === "Shooting" ? (
          <>
            <div className="factor-pair">
              {pair.map((t, i) => (
                <Shooting
                  key={t.team.id}
                  team={t}
                  other={pair[1 - i]}
                  league={f.league}
                />
              ))}
            </div>
            <small>
              Stage average pools attempts across {f.league.n} team box scores.
              3PT share is the fraction of shots taken from three.{" "}
              {pair.some((t) => t.derived_shooting_games.length > 0)
                ? "Includes reconstructed team shooting."
                : ""}
            </small>
          </>
        ) : tab === "Form" ? (
          <>
            {heading}
            {metrics("Games sampled", (k) => r[k].record.n)}
            {metrics("Previous five · margin", (k) =>
              signed(f[k].form.previous),
            )}
            {metrics("Latest five · margin", (k) => signed(f[k].form.last))}
            {metrics("Change in margin", (k) =>
              signed(gap(f[k].form.last, f[k].form.previous) ?? undefined),
            )}
            {metrics("Median margin", (k) => signed(r[k].record.median_margin))}
            {metrics("Margin variability (SD)", (k) =>
              fmt(r[k].record.margin_sd),
            )}
            {metrics("First half · margin", (k) => signed(f[k].form.first))}
            {metrics("Second half · margin", (k) => signed(f[k].form.second))}
            {metrics("Complete regulation games", (k) => f[k].form.complete)}
            <p>
              Lower variability means more consistent margins. Half splits
              exclude overtime.{" "}
              {pair.some((t) => t.record.n < 10)
                ? "Ten results are needed to compare two groups of five."
                : ""}
            </p>
          </>
        ) : tab === "Schedule" ? (
          <>
            {heading}
            {metrics("Opponents’ win rate", (k) => pct(r[k].opponent_win_rate))}
            {metrics("Games sampled", (k) => r[k].record.n)}
            {metrics("Played on consecutive days", (k) => {
              const known = r[k].games.filter(
                (g: Data) => g.back_to_back != null,
              );
              return known.length
                ? known.filter((g: Data) => g.back_to_back).length +
                    " / " +
                    known.length
                : "—";
            })}
            <small>
              Each meeting counts once using the opponent’s current stage
              record.
            </small>
            {w ? (
              <>
                <h3>
                  <a href={"#matches/" + w.id}>
                    Scheduled workload ·{" "}
                    {date(w.tip, d.tz, {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}{" "}
                    ↗
                  </a>
                </h3>
                {metrics("Days off before tip", (k) =>
                  w[k].rest === 0 ? "Back-to-back" : (w[k].rest ?? "—"),
                )}
                {metrics("Games in four days", (k) => w[k].four)}
                {metrics("Games in seven days", (k) => w[k].seven)}
                <p>
                  Includes this matchup and intervening fixtures across stages,
                  using NBA dates. Missing fixtures can overstate rest.
                </p>
              </>
            ) : (
              <p>
                No upcoming fixture in this home and away order. Rest before tip
                is unknown.
              </p>
            )}
          </>
        ) : tab === "Players" ? (
          <Personnel r={r} />
        ) : !sim.available ? (
          <p>
            Each team needs five completed games to compare scoring profiles.
          </p>
        ) : (
          <SimilarGames
            r={r}
            key={[r.season, r.stage, r.home.team.id, r.away.team.id].join("-")}
          />
        )}
      </Panel>
    </div>
  );
}
