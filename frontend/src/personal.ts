export type MatchVisit = {
  home: string;
  away: string;
  scope: string;
  size: number;
  count: number;
  at: number;
};
export type SavedQuestion = { text: string; scope: string };
export function recordVisit(
  history: MatchVisit[],
  home: string,
  away: string,
  scope: string,
  size: number,
  at: number,
) {
  const same = (v: MatchVisit) =>
    v.home === home && v.away === away && v.scope === scope;
  const old = history.find(same);
  return [
    { home, away, scope, size, at, count: (old?.count ?? 0) + 1 },
    ...history.filter((v) => !same(v)),
  ].slice(0, 40);
}
export function frequent(history: MatchVisit[]) {
  return [...history]
    .sort((a, b) => b.count - a.count || b.at - a.at)
    .slice(0, 5);
}
export function newItems<T extends { id: string }>(
  items: T[],
  previous: string[] | null,
) {
  if (!previous) return [];
  const old = new Set(previous);
  return items.filter((x) => !old.has(x.id));
}
export function savedPath(q: SavedQuestion) {
  return "#research?" + q.scope + "&q=" + encodeURIComponent(q.text);
}
