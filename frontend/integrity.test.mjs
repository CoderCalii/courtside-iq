import test from "node:test";
import assert from "node:assert/strict";
import {
  verifiedPeriods,
  playerChoices,
  playerPath,
  teamMatches,
  nbaDate,
} from "./src/integrity.ts";
const team = (score, ...scores) => ({
  score,
  linescores: scores.map((value, i) => ({ period: i + 1, value })),
});
test("Detroit snapshot stays unverified until both teams reconcile", () => {
  const p = {
    period: 3,
    away: team("88", 36, 27, 23),
    home: team("79", 30, 28, 21),
  };
  assert.equal(verifiedPeriods(p), false);
  assert.equal(p.away.score, "88");
  assert.equal(verifiedPeriods({ ...p, away: team("88", 36, 27, 25) }), true);
});
test("missing periods, duplicates, empty score, overtime and ties", () => {
  const p = {
    period: 5,
    away: team("104", 25, 25, 25, 25, 4),
    home: team(104, 25, 25, 25, 25, 4),
  };
  assert.ok(verifiedPeriods(p));
  assert.ok(!verifiedPeriods({ ...p, period: 6 }));
  assert.ok(!verifiedPeriods({ ...p, away: team("", 0, 0, 0, 0, 0) }));
  p.home.linescores[1].period = 1;
  assert.ok(!verifiedPeriods(p));
  assert.ok(!verifiedPeriods());
});
test("player scopes and legacy all-team selections", () => {
  const choices = playerChoices(
    [
      { id: "3064290", team: 1, name: "Aaron Gordon" },
      { id: "3064290", team: 2, name: "Aaron Gordon" },
    ],
    [
      { id: 1, code: "DEN" },
      { id: 2, code: "LAC" },
    ],
  );
  assert.deepEqual(
    choices.map((x) => x[0]),
    ["3064290", "3064290:1", "3064290:2"],
  );
  assert.equal(
    playerPath(choices[2][0], "window=30"),
    "players/3064290/scouting?window=30&team=2",
  );
  assert.equal(
    playerPath(choices[0][0], "window=30"),
    "players/3064290/scouting?window=30",
  );
});
test("LA disambiguation, code and city matching", () => {
  const clubs = [
    { name: "Atlanta Hawks", code: "ATL" },
    { name: "Los Angeles Lakers", code: "LAL" },
    { name: "LA Clippers", code: "LAC" },
  ];
  assert.deepEqual(
    teamMatches("LA", clubs).map((t) => t.code),
    ["LAL", "LAC"],
  );
  assert.equal(teamMatches("atl", clubs)[0].code, "ATL");
  assert.equal(teamMatches("Clippers", clubs)[0].code, "LAC");
  assert.equal(nbaDate("20261226"), "2026-12-26");
});
