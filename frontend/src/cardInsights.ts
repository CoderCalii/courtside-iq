type Fixture = {
  home: number;
  away: number;
  hp: number | null;
  ap: number | null;
  tip: string;
  day: string;
  splits?: [number, number, number][] | null;
};
type Snapshot = { at: string; period: number; home: unknown; away: unknown };
const side = (n: number) => (n > 0 ? 0 : 1);
export function previewLine(game: Fixture, games: Fixture[], codes: string[]) {
  const teams = [game.away, game.home];
  const history = teams.map((id) =>
    games
      .filter((g) => g.tip < game.tip && (g.home === id || g.away === id))
      .sort((a, b) => b.tip.localeCompare(a.tip)),
  );
  const day = (g: Fixture) =>
    Date.parse(g.day.replace(/^(....)(..)(..)$/, "$1-$2-$3"));
  const consecutive = history.map((rows) =>
    rows.some(
      (g) => g.hp != null && g.ap != null && day(game) - day(g) === 86400000,
    ),
  );
  if (consecutive.every(Boolean)) return "Both on back-to-backs";
  if (consecutive.some(Boolean))
    return codes[consecutive.indexOf(true)] + " on a back-to-back";
  const last = history.map((rows) =>
    rows.filter((g) => g.hp != null && g.ap != null).slice(0, 5),
  );
  if (last.some((rows) => rows.length < 5)) return null;
  const records = last.map((rows, i) => {
    const wins = rows.filter(
      (g) => (g.home === teams[i]) === g.hp! > g.ap!,
    ).length;
    return wins + "–" + (5 - wins);
  });
  return "Last 5 · " + records.join(" vs ");
}
export function finalLine(game: Fixture, codes: string[]) {
  const rows = game.splits;
  if (game.ap == null || game.hp == null || game.hp === game.ap) return null;
  const gap = game.ap - game.hp;
  const fallback = Math.abs(gap) <= 3 ? "One-possession final" : null;
  if (
    !rows ||
    rows.length < 4 ||
    rows.some(
      ([q, a, h], i) =>
        q !== i + 1 || ![a, h].every((n) => Number.isInteger(n) && n >= 0),
    ) ||
    rows.reduce((s, r) => s + r[1], 0) !== game.ap ||
    rows.reduce((s, r) => s + r[2], 0) !== game.hp
  )
    return fallback;
  const diffs = rows.map(([, a, h]) => a - h);
  const winner = codes[side(gap)];
  const sign = Math.sign(gap);
  if (rows.length > 4) {
    if (
      diffs.slice(0, -1).reduce((s, n) => s + n, 0) !== 0 ||
      diffs.slice(4, -1).some((n) => n !== 0)
    )
      return fallback;
    return (
      (rows.length > 5 ? rows.length - 4 + "OT" : "OT") +
      " · " +
      winner +
      " +" +
      Math.abs(gap)
    );
  }
  const entering = (gap - diffs[3]) * sign;
  if (entering < 0) return winner + " down " + -entering + " entering Q4";
  if (fallback) return fallback;
  const best = Math.max(...diffs.map((n) => n * sign));
  const q = diffs.indexOf(best * sign) + 1;
  if (best >= 8) return winner + " +" + best + " in Q" + q;
  if (diffs.every((n) => n * sign > 0)) return winner + " won all 4 quarters";
  return null;
}
export function runLine(
  recent: Snapshot[],
  period: number,
  away: number,
  home: number,
  codes: string[],
  time: (s: string) => string,
) {
  let a = away,
    h = home,
    answer = null;
  for (const r of recent) {
    if (r.period !== period) break;
    if (
      ![r.away, r.home].every(
        (n) =>
          (typeof n === "number" ||
            (typeof n === "string" && n.trim() !== "")) &&
          Number.isInteger(Number(n)) &&
          Number(n) >= 0,
      )
    )
      return null;
    const x = Number(r.away),
      y = Number(r.home);
    if (x > a || y > h) return null;
    if (x < away && y < home) break;
    a = x;
    h = y;
    const points = away - a + home - h;
    if (points >= 6)
      answer =
        codes[a < away ? 0 : 1] + " " + points + "–0 since " + time(r.at);
  }
  return answer;
}
export function periodLine(
  period: number,
  away: number,
  home: number,
  codes: string[],
  gap: number,
  clutch: boolean,
  halftime: boolean,
) {
  const delta = away - home;
  if (clutch)
    return gap === 0
      ? "Tied in crunch time"
      : Math.abs(gap) <= 3
        ? "One-possession game"
        : codes[side(gap)] + " +" + Math.abs(gap) + " late";
  const label = halftime
    ? "Q2"
    : period > 4
      ? "OT" + (period - 4)
      : "Q" + period;
  if (!away && !home) return null;
  return delta === 0
    ? label + " even · " + away + "–" + home
    : codes[side(delta)] + " +" + Math.abs(delta) + " in " + label;
}
