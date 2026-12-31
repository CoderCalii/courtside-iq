export const categories = {
  tip: "Tipoffs",
  clutch: "Clutch time",
  injury: "Injury changes",
  stat: "Standout games",
  final: "Final scores",
};
export type AlertItem = {
  id: string;
  kind: keyof typeof categories;
  at: string;
  teams: number[];
  game?: string;
  player?: string;
  player_team?: number;
  title: string;
  detail: string;
  link: string;
};
export function followed(x: AlertItem, stars: string[]) {
  return (
    x.teams.some((t) => stars.includes("teams/" + t)) ||
    !!(x.game && stars.includes("matches/" + x.game)) ||
    !!(
      x.player &&
      (stars.includes("players/" + x.player) ||
        stars.includes("players/" + x.player + ":" + x.player_team))
    )
  );
}
export function visibleAlerts(
  items: AlertItem[],
  stars: string[],
  only: boolean,
  muted: string[],
  now: number,
  minutes: number,
) {
  const order = { clutch: 0, tip: 1, stat: 2, final: 3, injury: 4 };
  return items
    .filter((x) => {
      if (muted.includes(x.kind) || (only && !followed(x, stars))) return false;
      const age = (now - Date.parse(x.at)) / 60000;
      if (x.kind === "tip") return age < 0 && age >= -minutes;
      return (
        age >= 0 &&
        age <= (x.kind === "clutch" ? 6 : x.kind === "injury" ? 360 : 1440)
      );
    })
    .sort(
      (a, b) =>
        order[a.kind] - order[b.kind] ||
        (a.kind === "tip" ? 1 : -1) * a.at.localeCompare(b.at),
    );
}
