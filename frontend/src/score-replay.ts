export type ReplayGame = {
  id: string;
  day: string;
  home: number;
  away: number;
  mean: number[][];
  actual: number[][];
  low: number[][];
  high: number[][];
};
export type Fold = {
  month: string;
  baseline: number[][];
  fit: number;
  calibration: number;
  test: number;
  overtime: number;
};
export function evaluateScores(
  games: ReplayGame[],
  folds: Fold[],
  period: number,
  team: number,
) {
  const baseline = new Map(folds.map((f) => [f.month, f.baseline[period]]));
  const observations = games.flatMap((game) => {
    const reference = baseline.get(game.day.slice(0, 6));
    if (!reference) throw Error("Missing development fold");
    return [game.home, game.away].flatMap((id, i) => {
      if (team && id !== team) return [];
      const actual = game.actual[period][i],
        center = game.mean[period][i],
        low = game.low[period][i],
        high = game.high[period][i];
      return [
        {
          game,
          id,
          i,
          actual,
          center,
          low,
          high,
          error: Math.abs(center - actual),
          reference: reference[i],
          covered: actual >= low && actual <= high,
        },
      ];
    });
  });
  if (!observations.length) return null;
  const n = observations.length;
  return {
    observations,
    n,
    mae: observations.reduce((s, x) => s + x.error, 0) / n,
    baseline:
      observations.reduce((s, x) => s + Math.abs(x.reference - x.actual), 0) /
      n,
    coverage: observations.filter((x) => x.covered).length / n,
    width: observations.reduce((s, x) => s + x.high - x.low, 0) / n,
  };
}
