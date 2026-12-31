type Row = Record<string, any>;
const styles: [string, string, string][] = [
  ["pace", "Fast tempo", "Slow tempo"],
  ["three_rate", "Three-heavy", "Inside the arc"],
  ["offensive_rebound_rate", "Attacks the glass", "Few second chances"],
  ["defensive_rebound_rate", "Clears the glass", "Allows second chances"],
  ["defensive_rating", "Defensive anchor", "Leaky defense"],
  ["offensive_rating", "Efficient offense", "Low scoring efficiency"],
  ["assist_rate", "High assist share", "Low assist share"],
  ["turnover_rate", "Protects the ball", "Turnover prone"],
  ["ft_rate", "High free-throw rate", "Low free-throw rate"],
  ["efg", "Efficient shooting", "Shooting struggles"],
  ["opp_efg", "Limits shot efficiency", "Allows efficient shots"],
];

export function identity(row: Row, league: Row[]) {
  return styles
    .flatMap(([key, high, low]) => {
      const n =
        key === "opp_efg"
          ? row.opponent
          : ["efg", "three_rate", "ft_rate"].includes(key)
            ? row.shots
            : row.boxes;
      const rank = row.ranks[key];
      if (!rank || !(n >= 5)) return [];
      const ranks = league.map((t) => t.ranks[key]).filter(Number.isFinite);
      const total = ranks.length;
      if (total < 10) return [];
      // Include only ties that fit entirely within the outer fifth.
      const end = ranks.filter((v) => v <= rank).length;
      const top = end <= Math.floor(total / 5);
      if (!top && rank <= total - Math.floor(total / 5)) return [];
      return [
        {
          key,
          label: top ? high : low,
          rank,
          n,
          total,
          top,
          edge: (top ? end : total - rank + 1) / total,
        },
      ];
    })
    .sort((a, b) => a.edge - b.edge);
}

export function styleMatch(
  a: Row,
  b: Row,
  league: Row[],
  home: string,
  away: string,
) {
  const left = identity(a, league),
    right = identity(b, league);
  const notes: string[] = [];
  for (const [attack, defense, x, y] of [
    [left, right, home, away],
    [right, left, away, home],
  ] as const) {
    for (const [k, opp] of [
      ["offensive_rebound_rate", "defensive_rebound_rate"],
      ["efg", "opp_efg"],
      ["offensive_rating", "defensive_rating"],
    ]) {
      const one = attack.find((t) => t.key === k),
        two = defense.find((t) => t.key === opp);
      if (!one || !two) continue;
      const topic =
        k === "efg"
          ? "shot efficiency"
          : k === "offensive_rating"
            ? "points per 100 possessions"
            : "offensive rebounding";
      const counter =
        k === "efg"
          ? "opponent eFG%"
          : k === "offensive_rating"
            ? "points allowed per 100"
            : "defensive rebounding";
      notes.push(
        x +
          " ranks #" +
          one.rank +
          " in " +
          topic +
          ". " +
          y +
          " ranks #" +
          two.rank +
          " in " +
          counter +
          ".",
      );
      break;
    }
  }
  for (const [k, label] of [
    ["three_rate", "Three-point attempt share"],
    ["pace", "Tempo"],
    ["assist_rate", "Assist share"],
    ["offensive_rebound_rate", "Second chances from offensive rebounds"],
    ["defensive_rebound_rate", "Defensive rebounding"],
    ["turnover_rate", "Ball security"],
    ["ft_rate", "Free throws per shot attempt"],
  ]) {
    const one = left.find((t) => t.key === k),
      two = right.find((t) => t.key === k);
    if (one && two && one.top !== two.top) {
      notes.push(
        label +
          " · " +
          home +
          " ranks #" +
          one.rank +
          " and " +
          away +
          " #" +
          two.rank +
          ".",
      );
    }
  }
  return notes.slice(0, 2);
}
