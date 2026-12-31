type Rating = {
  n: number;
  offensive_rating?: number | null;
  defensive_rating?: number | null;
};
type Period = { n: number; period: number; margin?: number | null };

// Compare to the precision shown on screen so a displayed tie stays a tie.
export function gap(a?: number | null, b?: number | null) {
  if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b))
    return null;
  return (Math.round(+a.toFixed(1) * 10) - Math.round(+b.toFixed(1) * 10)) / 10;
}
export function ratingStory(home: Rating, away: Rating, h: string, a: string) {
  const offense = gap(home.offensive_rating, away.offensive_rating);
  const defense = gap(away.defensive_rating, home.defensive_rating);
  if (offense == null || defense == null)
    return "Both teams need complete box scores for a possession comparison.";
  if (Math.min(home.n, away.n) < 5)
    return "Fewer than five games for at least one team. Read these ratings as a short sample.";
  if (!offense && !defense)
    return "Both teams matched on scoring and points allowed per 100 possessions.";
  const describe = (v: number, def: boolean) =>
    (v > 0 ? h : a) +
    (def ? " allowed " : " scored ") +
    Math.abs(v).toFixed(1) +
    (def ? " fewer" : " more") +
    " points";
  if (offense * defense < 0)
    return (
      describe(offense, false) +
      " and " +
      describe(defense, true) +
      " per 100 possessions."
    );
  return (
    (Math.abs(defense) > Math.abs(offense)
      ? describe(defense, true)
      : describe(offense, false)) + " per 100 possessions."
  );
}
export function widestQuarter(home: Period[], away: Period[]) {
  return home
    .flatMap((q) => {
      const other = away.find((v) => v.period === q.period);
      if (!other || Math.min(q.n, other.n) < 5) return [];
      const delta = gap(q.margin, other.margin);
      return delta ? [{ period: q.period, delta }] : [];
    })
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0];
}

export function typicalMargin(
  games: { score: number; against: number }[],
  code: string,
) {
  if (games.length < 5) return null;
  const margins = games.map((g) => g.score - g.against);
  const sum = margins.reduce((acc, v) => acc + v, 0);
  const biggest = margins.reduce((a, b) =>
    Math.abs(a) >= Math.abs(b) ? a : b,
  );
  const trimmed = (sum - biggest) / (games.length - 1);
  const shift = Math.abs(sum / games.length - trimmed);
  const mark = (n: number) => (n > 0 ? "+" : "") + n.toFixed(1);
  if (shift < 2 && Math.sign(trimmed) === Math.sign(sum)) return null;
  return {
    shift,
    text:
      code +
      "’s average margin moves from " +
      mark(sum / games.length) +
      " to " +
      mark(trimmed) +
      " without its " +
      Math.abs(biggest) +
      "-point " +
      (biggest > 0 ? "win" : "loss") +
      ".",
  };
}

type Result = {
  id: string;
  date: string;
  opponent: number;
  score: number;
  against: number;
  quarters?: Record<number, [number, number]>;
};

export function scoutingRead(home: Result[], away: Result[]) {
  const samples = [home, away];
  function line(
    label: string,
    measure: (g: Result) => number | null,
    lower = false,
  ) {
    const values = samples.map((gs) =>
      gs
        .map(measure)
        .filter((v): v is number => v !== null && Number.isFinite(v)),
    );
    const means = values.map((xs) =>
      xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null,
    );
    const delta = gap(means[0], means[1]);
    return {
      label,
      measure,
      means,
      counts: values.map((xs) => xs.length),
      edge: delta === null ? null : lower ? -delta : delta,
    };
  }
  const margin = line("Margin", (g) => g.score - g.against);
  const scoring = [
    line("Scored", (g) => g.score),
    line("Allowed", (g) => g.against, true),
  ];
  const quarters = [1, 2, 3, 4].map((q) =>
    line("Q" + q + " margin", (g) => {
      const pair = g.quarters?.[q];
      return pair ? pair[0] - pair[1] : null;
    }),
  );
  const rows = [margin, ...scoring, ...quarters];
  const enough = margin.counts.every((n) => n >= 5);
  const ranked = [
    ...scoring,
    ...quarters.filter((row) =>
      row.counts.every((n, i) => n === samples[i].length),
    ),
  ]
    .filter((row) => row.edge !== null && row.edge !== 0)
    .sort((a, b) => Math.abs(b.edge!) - Math.abs(a.edge!));
  const direction = Math.sign(margin.edge ?? 0);
  const leader = enough && direction ? (direction > 0 ? 0 : 1) : null;
  const strongest = ranked.find(
    (row) => !direction || Math.sign(row.edge!) === direction,
  );
  const counter = ranked.find(
    (row) => direction && Math.sign(row.edge!) !== direction,
  );
  // Remove a shared meeting from both samples together.
  const ids = new Set(samples.flat().map((g) => g.id));
  const sensitive =
    leader !== null &&
    [...ids].some((id) => {
      const adjusted = samples.map((gs) => {
        const kept = gs.filter((g) => g.id !== id);
        return (
          kept.reduce((sum, g) => sum + g.score - g.against, 0) / kept.length
        );
      });
      return Math.sign(gap(adjusted[0], adjusted[1]) ?? 0) !== direction;
    });
  return { rows, enough, leader, strongest, counter, sensitive };
}
