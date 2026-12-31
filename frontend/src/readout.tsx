import { verifiedPeriods } from "./integrity";
import { useQuery } from "@tanstack/react-query";
import { flow, momentum, profile } from "./signals";
import { Game, Data, useApi, useDesk, TeamMark, go, isLive } from "./shared";

type Log = Parameters<typeof flow>[0];
async function loadLog(id: string, signal: AbortSignal) {
  const rows: Log = [];
  for (let offset = 0; offset < 5000; offset += 500) {
    const response = await fetch(
      "/api/v1/games/" + id + "/plays?limit=500&offset=" + offset,
      { signal },
    );
    if (!response.ok) throw Error("Game log unavailable");
    const page = await response.json();
    rows.push(...page);
    if (page.length < 500) return rows;
  }
  throw Error("Incomplete game log");
}

export function Readout({ g, detail = false }: { g: Game; detail?: boolean }) {
  const { teams } = useDesk();
  const path = "games/" + g.id;
  const final = g.hp != null && g.ap != null;
  const report = useApi(path + "/report", 300000);
  const feed = useApi(isLive(g) ? path + "/live" : "", 30000);
  const quarters = useApi<Parameters<typeof momentum>[0]>(
    final ? path + "/quarters" : "",
  );
  const log = usePlayLog(g);
  const codes = {
    away: teams.find((t) => t.id === g.away)!.code,
    home: teams.find((t) => t.id === g.home)!.code,
  };
  const p =
    !verifiedPeriods(feed.data?.payload) || feed.isError || feed.data?.stale
      ? undefined
      : feed.data?.payload;
  const rows = final
    ? quarters.data
    : (p?.home?.linescores ?? []).map((q: Data) => ({
        period: q.period,
        home: q.value,
        away: p.away?.linescores?.find((x: Data) => x.period === q.period)
          ?.value,
      }));
  const validScore = (v: unknown) =>
    v != null && String(v).trim() !== "" ? Number(v) : NaN;
  const trend = momentum(
    rows ?? [],
    g.ap ?? validScore(p?.away?.score),
    g.hp ?? validScore(p?.home?.score),
    codes,
  );
  const events = final && log.data ? flow(log.data, g.ap!, g.hp!, codes) : [];
  const summary = [
    ...trend.filter(
      (x) =>
        x.label !== "Lead reversal" ||
        !events.some((y) => y.label === "Comeback"),
    ),
    ...events,
  ];
  const r = report.data;
  const groups = (["away", "home"] as const).map((side) => {
    const sample = r?.[side];
    const signals =
      sample?.games && sample?.quarters && sample?.schedule
        ? profile(sample, g.tip, side === "home" ? g.hp : g.ap)
        : [];
    return { side, signals };
  });
  const headline = groups
    .flatMap(({ side, signals }) => signals.map((x) => ({ ...x, side })))
    .find((x) =>
      [
        "Scoring outlier",
        "Back-to-back",
        "Busy schedule",
        "Form up",
        "Form down",
      ].includes(x.label),
    );
  return (
    <section className="readout">
      <div className="line">
        <h2>Game intelligence</h2>
      </div>
      {summary.map((x) => (
        <p key={x.label}>
          <strong>{x.label}</strong> {x.text}
        </p>
      ))}
      {final && !events.length && (
        <small>
          {log.isPending
            ? "Checking scoring events…"
            : "No reconciled play log. Run analysis unavailable."}
        </small>
      )}
      {isLive(g) && !p && (
        <small>Period analysis awaits consistent, current scores.</small>
      )}
      {!detail && !final && headline && (
        <p>
          <strong>
            {codes[headline.side]} · {headline.label}
          </strong>{" "}
          {headline.text}
        </p>
      )}
      {r ? (
        <details open={(detail && !final) || undefined}>
          <summary>
            Form, rest and quarter trends {report.isError ? "· Cached" : ""}
          </summary>
          <div className="readout-grid">
            {groups.map(({ side, signals }) => {
              return (
                <div key={side}>
                  <TeamMark id={g[side]} full />
                  {signals.length ? (
                    signals.map((x) => (
                      <p key={x.label}>
                        <strong>{x.label}</strong> {x.text}
                      </p>
                    ))
                  ) : (
                    <p>Insufficient pregame history.</p>
                  )}
                </div>
              );
            })}
          </div>
          <small>
            Same stage before tipoff ·{" "}
            {r.frozen_at ? "Frozen" : "Reconstructed"} sample. Form shifts
            require 5 points of change in average margin. Quarter flags require
            ±2 points over at least 5 games. Scoring outliers require both 10
            points and 2 sample standard deviations from the prior 10-game mean.
            Schedule load counts games played. It cannot establish physical
            fatigue.
          </small>
        </details>
      ) : (
        <small>
          {report.isPending ? "Checking form…" : "Pregame history unavailable."}
        </small>
      )}
    </section>
  );
}
export function usePlayLog(g: Game | undefined) {
  const final = g?.hp != null && g.ap != null;
  return useQuery({
    queryKey: ["playLog", g?.id],
    enabled: final,
    queryFn: ({ signal }) => loadLog(g!.id, signal),
    staleTime: 300000,
    refetchInterval: (q) => (q.state.data?.length ? false : 60000),
  });
}
