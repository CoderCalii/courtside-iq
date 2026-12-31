type Row = Record<string, any>;
export function verifiedPeriods(p?: Row) {
  const a = p?.away,
    h = p?.home;
  const valid = (x: unknown) =>
    (typeof x === "number" || (typeof x === "string" && x.trim() !== "")) &&
    Number.isInteger(Number(x)) &&
    Number(x) >= 0;
  if (
    !a ||
    !h ||
    !valid(a.score) ||
    !valid(h.score) ||
    !Number.isInteger(p?.period) ||
    p!.period < 1
  )
    return false;
  return [a, h].every(
    (s) =>
      Array.isArray(s.linescores) &&
      s.linescores.length === p!.period &&
      s.linescores.every(
        (q: Row, i: number) => q.period === i + 1 && valid(q.value),
      ) &&
      s.linescores.reduce((n: number, q: Row) => n + Number(q.value), 0) ===
        Number(s.score),
  );
}
export function teamMatches(text: string, teams: Row[]) {
  const key = text.toLowerCase().trim();
  if (!key) return [];
  const alias: Record<string, string[]> = {
    la: ["LAL", "LAC"],
    "los angeles": ["LAL", "LAC"],
    ny: ["NYK", "BKN"],
  };
  if (Object.hasOwn(alias, key))
    return teams.filter((t) => alias[key].includes(t.code));
  const exact = teams.filter(
    (t) => t.code.toLowerCase() === key || t.name.toLowerCase() === key,
  );
  return exact.length
    ? exact
    : teams.filter((t) => (" " + t.name.toLowerCase()).includes(" " + key));
}
export function playerChoices(entries: Row[], teams: Row[]) {
  const result: [string, string][] = [];
  const seen = new Set<string>();
  for (const t of entries) {
    const id = String(t.id);
    if (!seen.has(id)) {
      seen.add(id);
      result.push([id, t.name + " · All teams"]);
    }
    result.push([
      id + ":" + t.team,
      t.name + " · " + (teams.find((x) => x.id === t.team)?.code ?? t.team),
    ]);
  }
  return result;
}
export function playerPath(key: string, params: string) {
  const [id, team] = key.split(":");
  return (
    "players/" +
    encodeURIComponent(id) +
    "/scouting?" +
    params +
    (team ? "&team=" + encodeURIComponent(team) : "")
  );
}
export const nbaDate = (day: string) =>
  day.replace(/^(....)(..)(..)$/, "$1-$2-$3");
