export type Rest = { home: number | null; away: number | null };
export type Example = {
  id: string;
  home: number;
  away: number;
  hp: number;
  ap: number;
  date: string;
  distance: number;
  profiles: Record<string, number[]>;
  rest: Rest;
  quarter_margins: number[] | null;
};
export function restGroup(rest: Rest) {
  const { home, away } = rest;
  if (home == null || away == null) return "unknown";
  return home === away ? "equal" : home > away ? "home" : "away";
}
export function selectExamples(
  rows: Example[],
  limit: number,
  rest: string,
  turnaround: string,
) {
  return rows.filter((g) => {
    if (g.distance > limit || (rest !== "all" && restGroup(g.rest) !== rest))
      return false;
    const { home, away } = g.rest;
    switch (turnaround) {
      case "home":
        return home === 0;
      case "away":
        return away === 0;
      case "neither":
        return home != null && away != null && home > 0 && away > 0;
      default:
        return true;
    }
  });
}

export function describeExamples(rows: Example[]) {
  if (!rows.length) return null;
  const margins = rows.map((g) => g.hp - g.ap).sort((a, b) => a - b);
  const n = rows.length;
  const complete = rows.filter((g) => g.quarter_margins?.length === 4);
  const quarters = [0, 1, 2, 3].map((i) =>
    complete.length
      ? complete.reduce((sum, g) => sum + g.quarter_margins![i], 0) /
        complete.length
      : null,
  );
  let led = 0,
    held = 0;
  for (const g of complete) {
    const [one, two] = g.quarter_margins!;
    if (one + two === 0) continue;
    led++;
    if (Math.sign(one + two) === Math.sign(g.hp - g.ap)) held++;
  }
  return {
    home: margins.filter((v) => v > 0).length,
    away: margins.filter((v) => v < 0).length,
    close: margins.filter((v) => Math.abs(v) <= 5).length,
    median: (margins[Math.floor(n / 2)] + margins[Math.floor((n - 1) / 2)]) / 2,
    quarters,
    complete: complete.length,
    led,
    held,
  };
}
