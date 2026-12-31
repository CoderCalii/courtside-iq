import {
  Data,
  TeamMark,
  PlayerName,
  Select,
  Tabs,
  fmt,
  pct,
  signed,
  useDesk,
  useView,
} from "./shared";

function Profile({
  player,
  t,
  windowSize,
}: {
  player: Data;
  t: Data;
  windowSize: number;
}) {
  const d = useDesk();
  return (
    <a
      href={
        "#players/" +
        player.id +
        ":" +
        t.team.id +
        "?" +
        d.params +
        "&window=" +
        windowSize +
        "&venue=all&team_window=true"
      }
    >
      <PlayerName name={player.name} id={player.id} />
    </a>
  );
}
function Evidence({
  games,
  ids,
  bench,
}: {
  games: Data[];
  ids: string[];
  bench?: Data[];
}) {
  const d = useDesk();
  return (
    <details className="unit-log">
      <summary>Game results ({ids.length})</summary>
      {games
        .filter((g) => ids.includes(g.id))
        .map((g) => {
          const row = bench?.find((x) => x.id === g.id);
          return (
            <a key={g.id} href={"#matches/" + g.id}>
              <small>
                {g.date.slice(5)} {g.venue === "home" ? "vs" : "@"}{" "}
                {d.teams.find((t) => t.id === g.opponent)?.code}
              </small>
              <span>
                {g.score}–{g.against}
              </span>
              {row ? (
                <span>{row.points} bench pts</span>
              ) : (
                signed(g.score - g.against)
              )}
            </a>
          );
        })}
    </details>
  );
}
function Scorers({ t, data, n }: { t: Data; data: Data; n: number }) {
  const [id, pick] = useView(
    "personnel.player." + t.team.id + "." + location.hash,
    "",
  );
  const p =
    data.scorers.find((x: Data) => x.id === id) ??
    data.scorers.find((x: Data) =>
      data.players.some((y: Data) => y.id === x.id),
    ) ??
    data.scorers[0];
  if (!p) return <p>No recorded appearances.</p>;
  const split = data.players.find((x: Data) => x.id === p.id);
  const missing = t.record.n - p.played - p.missed;
  return (
    <>
      <Select
        label={t.team.code + " player"}
        value={p.id}
        items={data.scorers.map((x: Data) => [
          x.id,
          x.name + " · " + (x.points ?? "—") + " pts",
        ])}
        onChange={pick}
      />
      <div className="unit-person">
        <Profile player={p} t={t} windowSize={n} />
        <b>{fmt(p.ppg)} PPG</b>
      </div>
      <small>
        {p.played} appearances · {p.missed} DNP · {missing} unreported
      </small>
      {split ? (
        <>
          <div className="unit-stat">
            <small>Team results</small>
            <small>Played</small>
            <small>DNP</small>
          </div>
          {["Record", "Avg margin", "Scored", "Allowed"].map((field, i) => (
            <div key={field} className="unit-stat">
              <span>{field}</span>
              {[split.with_record, split.without_record].map((m, j) => (
                <b key={j}>
                  {
                    [
                      m.wins + "–" + m.losses,
                      signed(m.margin),
                      fmt(m.scored),
                      fmt(m.allowed),
                    ][i]
                  }
                </b>
              ))}
            </div>
          ))}
          <div className="unit-evidence">
            <div>
              <small>Played</small>
              <Evidence games={t.games} ids={p.on} />
            </div>
            <div>
              <small>DNP</small>
              <Evidence games={t.games} ids={p.off} />
            </div>
          </div>
        </>
      ) : (
        <p className="unit-note">
          Need three appearances and three recorded DNPs to compare margins.{" "}
          {data.players.length
            ? "Choose an eligible player below."
            : n < 100
              ? "Try a longer sample."
              : ""}
        </p>
      )}
      {data.players.length > 0 && (
        <div className="unit-options">
          <small>Eligible comparisons · played / DNP</small>
          {data.players.map((x: Data) => (
            <button
              key={x.id}
              aria-pressed={p.id === x.id}
              onClick={() => pick(x.id)}
            >
              {x.name} · {x.played} / {x.missed}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function Starters({ t, data, n }: { t: Data; data: Data; n: number }) {
  const [expanded, toggle] = useView(
    "personnel.expand." + t.team.id + "." + location.hash,
    false,
  );
  if (!data.units.length)
    return <p>No verified starting groups in this sample.</p>;
  return (
    <>
      <div className="unit-person">
        <strong>
          {data.units.length} starting{" "}
          {data.units.length === 1 ? "group" : "groups"}
        </strong>
        <small>
          {data.bench.n} of {t.record.n} games
        </small>
      </div>
      {data.units
        .slice(0, expanded ? undefined : 2)
        .map((u: Data, i: number) => (
          <div key={u.ids.join("/")} className="unit-five">
            <div className="unit-person">
              <b>
                {u.n} {u.n === 1 ? "start" : "starts"}
              </b>
              {u.record ? (
                <span>
                  {u.record.wins}–{u.record.losses} · {signed(u.record.margin)}{" "}
                  avg margin
                </span>
              ) : (
                <small>Fewer than three starts</small>
              )}
            </div>
            {i === 0 ? (
              <div className="starting-row">
                {u.ids.map((id: string, j: number) => (
                  <Profile
                    key={id}
                    player={{ id, name: u.names[j] }}
                    t={t}
                    windowSize={n}
                  />
                ))}
              </div>
            ) : (
              <p>{u.names.join(" · ")}</p>
            )}
            {u.record && (
              <small>
                Median margin {signed(u.record.median_margin)} · Margin SD{" "}
                {fmt(u.record.margin_sd)}
              </small>
            )}
            <Evidence games={t.games} ids={u.games} />
          </div>
        ))}
      {data.units.length > 2 && (
        <button
          className="more"
          aria-expanded={expanded}
          onClick={() => toggle(!expanded)}
        >
          {expanded
            ? "Show fewer groups"
            : "All " + data.units.length + " groups"}
        </button>
      )}
    </>
  );
}

function Bench({ t, data, n }: { t: Data; data: Data; n: number }) {
  const b = data.bench;
  if (!b.n) return <p>Bench scoring unavailable for this sample.</p>;
  return (
    <>
      <div className="bench-share">
        <strong>{pct(b.share)}</strong> of team points
      </div>
      <div className="bench-track">
        <div style={{ width: pct(b.share) }} />
      </div>
      <div className="unit-person">
        <b>Bench {fmt(b.ppg)} PPG</b>
        <span>Starters {fmt(b.starters)}</span>
      </div>
      <small>
        Verified scoring in {b.n} of {t.record.n} games
      </small>
      <div className="unit-stat">
        <small>As a reserve</small>
        <small>Games</small>
        <small>PPG</small>
      </div>
      {b.contributors.slice(0, 5).map((x: Data) => (
        <div key={x.id} className="unit-stat">
          <Profile player={x} t={t} windowSize={n} />
          <b>{x.games}</b>
          <b>{fmt(x.ppg)}</b>
        </div>
      ))}
      <Evidence
        games={t.games}
        ids={b.games.map((x: Data) => x.id)}
        bench={b.games}
      />
    </>
  );
}
export function Personnel({ r }: { r: Data }) {
  const [tab, set] = useView("compare.personnel", "Scorers");
  const View =
    tab === "Scorers" ? Scorers : tab === "Starting fives" ? Starters : Bench;
  return (
    <div className="personnel">
      <Tabs
        items={["Scorers", "Starting fives", "Bench"]}
        value={tab}
        change={set}
      />
      <p>
        {tab === "Scorers"
          ? "Players ranked by total points in the sample. Team margins reflect whole games, including other lineup and opponent changes."
          : tab === "Starting fives"
            ? "Groups are ordered by starts. Results include the entire game. Lower margin SD means less variation between games."
            : "Bench share uses total points across verified games. The top five reserves are ranked by total bench points. Their PPG counts only reserve appearances."}
      </p>
      <div className="factor-pair">
        {["home", "away"].map((k) => (
          <div key={r[k].team.id}>
            <div className="unit-person">
              <TeamMark id={r[k].team.id} full />
              <small>{r[k].record.n} games</small>
            </div>
            <View t={r[k]} data={r.factors[k]} n={r.window} />
          </div>
        ))}
      </div>
      <small>
        {tab === "Scorers"
          ? "Missing records are excluded. DNP means did not play and does not establish injury status."
          : "Requires five identified starters and player points matching the final. Historical lineups only."}
      </small>
    </div>
  );
}
