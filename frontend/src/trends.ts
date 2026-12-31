type Row = Record<string, any>;
export function metric(g: Row, key: string, player: boolean) {
  const raw = player
    ? g.stats?.[key]
    : key === "margin"
      ? g.score == null || g.against == null
        ? null
        : g.score - g.against
      : g[key];
  if (raw == null || String(raw).trim() === "" || !Number.isFinite(Number(raw)))
    return null;
  return Number(raw);
}
export function rolling(
  games: Row[],
  key: string,
  span: number,
  player: boolean,
) {
  const sorted = [...games].sort(
    (a, b) =>
      String(a.tip ?? a.date).localeCompare(String(b.tip ?? b.date)) ||
      String(a.id).localeCompare(String(b.id)),
  );
  const values = sorted.map((g) => metric(g, key, player));
  return sorted.map((game, i) => {
    const slice = values.slice(Math.max(0, i - span + 1), i + 1);
    const value =
      slice.length === span && slice.every((x) => x !== null)
        ? slice.reduce((sum, n) => sum + n, 0) / span
        : null;
    return { game, value };
  });
}
export function ranked(
  rows: Row[],
  key: string,
  min: number,
  conference: string,
) {
  const dir = ["allowed", "defensive_rating", "margin_sd"].includes(key)
    ? 1
    : -1;
  const list = rows
    .filter(
      (r) =>
        r.n >= min &&
        Number.isFinite(r[key]) &&
        (conference === "All" || conference === r.team.conference),
    )
    .sort(
      (a, b) =>
        dir * (a[key] - b[key]) || a.team.code.localeCompare(b.team.code),
    );
  let rank = 0;
  return list.map((r, i) => {
    if (!i || r[key] !== list[i - 1][key]) rank = i + 1;
    return { ...r, rank } as Row;
  });
}
