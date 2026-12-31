import { test } from "node:test";
import assert from "node:assert/strict";
import { visibleAlerts, followed } from "./src/alert-filter.ts";
const now = Date.parse("2026-12-27T22:45Z");
const item = {
  teams: [1, 2],
  game: "g",
  kind: "stat",
  player: "3",
  player_team: 1,
  at: "2026-12-27T22:40Z",
};
test("stars match teams, games and the right player stint", () => {
  for (const key of ["teams/2", "matches/g", "players/3", "players/3:1"])
    assert.ok(followed(item, [key]));
  assert.ok(!followed(item, ["players/3:2"]));
});
test("window, muted categories and stale clock", () => {
  const tip = { ...item, kind: "tip", at: "2026-12-27T23:00Z" },
    live = { ...item, kind: "clutch" };
  assert.deepEqual(
    visibleAlerts([tip, live, item], [], false, ["stat"], now, 15),
    [live, tip],
  );
  assert.deepEqual(
    visibleAlerts([tip, live], [], false, [], now + 16 * 60000, 15),
    [],
  );
  assert.deepEqual(visibleAlerts([tip], [], true, [], now, 30), []);
});
