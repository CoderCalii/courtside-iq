import { useSaved } from "./myDesk";
import { useState } from "react";
import { ArrowUpRight, Search } from "lucide-react";
import {
  useDesk,
  useApi,
  useView,
  TeamMark,
  PlayerName,
  Data,
  fmt,
  pct,
  signed,
  Wait,
} from "./shared";
import "./research.css";
const examples = [
  "Which teams have the strongest fourth-quarter margins when playing on consecutive nights?",
  "Which teams allow the fewest points on the road?",
  "Compare BOS and ATL by win rate in the last 10 games",
  "Top 5 players by assists in the last 10 games",
];
const labels = [
  "Back-to-back Q4 margins",
  "Road defense",
  "Boston vs Atlanta",
  "Assist leaders",
];
function identity(r: Data) {
  return r.player ? (
    <>
      <PlayerName name={r.name} id={r.player} />
      <small>
        <TeamMark id={r.team} />
      </small>
    </>
  ) : (
    <TeamMark full id={r.team} />
  );
}
function Answer({ result }: { result: Data }) {
  const [selected, set] = useView("answer." + JSON.stringify(result.plan), "");
  const [limit, show] = useView(
    "answer.limit." + JSON.stringify(result.plan),
    6,
  );
  const d = useDesk();
  const key = (r: Data) => r.team + "-" + r.player;
  const p = result.plan,
    rows: Data[] = result.rows;
  if (result.clarification)
    return (
      <section role="status">
        <h2>Refine the question</h2>
        <p>{result.clarification}</p>
      </section>
    );
  const current = rows.find((x) => key(x) === selected) ?? rows[0];
  const metric = (r: Data) =>
    p.metric === "record"
      ? r.record.join("–")
      : p.metric === "rate"
        ? pct(r.value)
        : p.metric === "margin"
          ? signed(r.value)
          : p.metric === "wins"
            ? r.value
            : fmt(r.value);
  const code = (id: number) => d.teams.find((t) => t.id === id)?.code;
  const tags = [
    p.quarter ? "Q" + p.quarter : "Full game",
    p.venue === "all" ? "All venues" : p.venue === "away" ? "Road" : "Home",
    p.b2b
      ? "Back-to-back"
      : p.rest != null
        ? (
            {
              ">": "More than ",
              ">=": "At least ",
              "<": "Under ",
              "<=": "At most ",
              "=": "Exactly ",
            } as Record<string, string>
          )[p.rest_op ?? "="] +
          p.rest +
          (p.rest === 1 ? " day off" : " days off")
        : null,
    p.teams.map(code).join(" & "),
    p.opponent ? "vs " + code(p.opponent) : null,
    p.window === 100
      ? "Up to 100 games"
      : "Last " + p.window + " matching games",
    "Min " + p.minimum + (p.player ? " appearances" : " games"),
  ];
  return (
    <>
      <div className="ask-tags">
        {tags.filter(Boolean).map((t) => (
          <span key={t}>{t}</span>
        ))}
      </div>
      {!current ? (
        <section role="status">
          <h2>No qualifying results</h2>
          <p>
            Try another stage, widen the game window or lower the minimum.
            Missing scores are excluded.
          </p>
        </section>
      ) : (
        <>
          <div className="answer-grid">
            <section>
              <small>
                {p.label} · {p.lower ? "Lowest" : "Highest"} first
              </small>
              <h2 className="ask-lead">
                {rows[0].name}{" "}
                {rows[0].player ? "(" + code(rows[0].team) + ") " : ""}
                {rows.length === 1
                  ? "recorded"
                  : rows[1].rank === 1
                    ? "tied for first with"
                    : "ranked first with"}{" "}
                {metric(rows[0])}
                {p.player
                  ? " " + p.metric + " per appearance"
                  : p.metric === "margin"
                    ? " points"
                    : p.metric === "scored"
                      ? " points per game"
                      : p.metric === "allowed"
                        ? " points allowed per game"
                        : p.metric === "wins"
                          ? " wins"
                          : ""}{" "}
                across {rows[0].n} {p.player ? "appearances" : "games"}.
                {p.metric === "scored" &&
                  rows.length === 1 &&
                  " " +
                    rows[0].games.reduce(
                      (sum: number, game: Data) => sum + game.score,
                      0,
                    ) +
                    " total points."}
              </h2>
              <div className="ask-list">
                {rows.map((x) => (
                  <button
                    key={key(x)}
                    aria-pressed={key(current) === key(x)}
                    onClick={() => {
                      set(key(x));
                      show(6);
                      if (window.matchMedia("(max-width:960px)").matches)
                        requestAnimationFrame(() =>
                          document
                            .querySelector(".ask-evidence")
                            ?.scrollIntoView({ block: "start" }),
                        );
                    }}
                  >
                    <small>{x.rank}</small>
                    <span>
                      {identity(x)}
                      <small>
                        {x.n} {p.player ? "played" : "games"}
                        {x.n < 5 ? " · Small sample" : ""}
                      </small>
                    </span>
                    <b>{metric(x)}</b>
                  </button>
                ))}
              </div>
              <small>
                {rows.length} shown · {result.qualified} qualified · Select a
                row to inspect games
              </small>
            </section>
            <section className="ask-evidence">
              <small>Supporting games · Latest first</small>
              <h2>{identity(current)}</h2>
              <div className="ask-tally">
                <div>
                  <small>{p.label}</small>
                  <strong>{metric(current)}</strong>
                </div>
                <div>
                  <small>{p.quarter ? "Quarter" : "Team"} W–L–T</small>
                  <strong>{current.record.join("–")}</strong>
                </div>
              </div>
              {current.n < 5 && (
                <p>Small sample · Only {current.n} results qualify.</p>
              )}
              <div className="ask-game">
                <small>NBA date</small>
                <small>Opponent</small>
                <small>{p.quarter ? "Q" + p.quarter : "Final"}</small>
                <small>{p.player ? p.metric : "Margin"}</small>
              </div>
              {current.games.slice(0, limit).map((g: Data) => (
                <a
                  className="ask-game"
                  key={g.game}
                  href={"#matches/" + g.game}
                >
                  <span>
                    {g.date.slice(5)}
                    <small>
                      {g.rest == null
                        ? "Rest unknown"
                        : g.rest === 0
                          ? "Back-to-back"
                          : g.rest + "d rest"}
                    </small>
                  </span>
                  <span>
                    {g.venue === "home" ? "vs" : "@"}{" "}
                    <TeamMark id={g.opponent} />
                  </span>
                  <span>
                    {g.score}–{g.against}
                  </span>
                  <b>{p.player ? g.value : signed(g.score - g.against)}</b>
                </a>
              ))}
              {current.n > limit && (
                <button className="more" onClick={() => show(limit + 10)}>
                  Show more games
                </button>
              )}
              <small>
                Scores list {code(current.team)} first. Select a game to open
                its report.
              </small>
            </section>
          </div>
          <details>
            <summary>How this answer was calculated</summary>
            <p>
              The top controls set season and stage. Venue, opponent and rest
              filters apply before the last-N window for each team. Rest uses
              NBA calendar dates across stages. Missing results can overstate
              rest.
            </p>
            <p>
              {p.player
                ? "Each row represents one player and team. Averages use recorded appearances with that statistic in the selected team games."
                : "Quarter scores exclude overtime. Win rate includes ties in the denominator. Records are ranked by win rate."}{" "}
              Ties share rank. Larger samples appear first among ties.
            </p>
          </details>
        </>
      )}
    </>
  );
}
export function ResearchDesk() {
  const d = useDesk();
  const linked = d.profileQuery.get("q")?.trim().slice(0, 200);
  const [question, ask] = useView(
    "research.question",
    linked || examples[0],
    !linked,
  );
  const [saved, save] = useSaved();
  const savedIndex = saved.findIndex(
    (x) => x.text === question && x.scope === d.params,
  );

  const [draft, edit] = useState(question);
  const [recent, remember] = useView<string[]>("research.history", []);
  function submit(q: string) {
    if (!q.trim()) return;
    edit(q.trim());
    ask(q.trim());
    if (linked && linked !== q.trim())
      location.replace(
        "#research?" + d.params + "&q=" + encodeURIComponent(q.trim()),
      );
    remember([q.trim(), ...recent.filter((x) => x !== q.trim())].slice(0, 5));
  }
  const query = useApi(
    "research/ask?" + d.params + "&q=" + encodeURIComponent(question),
  );
  return (
    <div className="research-desk">
      <div className="line">
        <h2>Research completed games</h2>
        <small>
          Local database · {d.season - 1}–{d.season} · {d.stage}
        </small>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(draft);
        }}
      >
        <Search size={19} />
        <textarea
          rows={2}
          maxLength={200}
          value={draft}
          aria-label="Research question"
          onChange={(e) => edit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit(draft);
            }
          }}
        />
        <button disabled={!draft.trim()}>
          Ask <ArrowUpRight size={16} />
        </button>
      </form>
      <div className="ask-examples">
        {query.data &&
          !query.data.clarification &&
          draft.trim() === question && (
            <button
              aria-pressed={savedIndex >= 0}
              onClick={() =>
                save(
                  savedIndex >= 0
                    ? saved.filter((_, i) => i !== savedIndex)
                    : [{ text: question, scope: d.params }, ...saved],
                )
              }
            >
              {savedIndex >= 0 ? "★ Saved" : "☆ Save question"}
            </button>
          )}
        {examples.map((x, i) => (
          <button
            key={x}
            aria-pressed={x === question}
            onClick={() => submit(x)}
          >
            {labels[i]}
          </button>
        ))}
      </div>
      <details>
        <summary>
          Supported questions{recent.length ? " and recent searches" : ""}
        </summary>
        <p>
          Ask for team margins, points scored or allowed, wins, records and win
          rates. Rank players by points, assists, rebounds, turnovers, blocks or
          steals. Use team names or codes, Q1–Q4, home or road, days of rest
          (including 2+ days or over 2 days), back-to-backs, last 10 games or at
          least 5 games.
        </p>
        <p>
          Use “Compare BOS and ATL” for separate samples or “BOS against ATL”
          for meetings only. This local parser supports one statistic per
          question.
        </p>
        {recent.map((q) => (
          <button className="more" key={q} onClick={() => submit(q)}>
            {q}
          </button>
        ))}
      </details>
      {draft !== question && (
        <p>Showing the last submitted question · {question}</p>
      )}
      {query.data ? (
        <Answer key={d.params + question} result={query.data} />
      ) : (
        <Wait error={query.isError} />
      )}
    </div>
  );
}
