import test from "node:test";
import assert from "node:assert/strict";
import {
  previewLine,
  finalLine,
  runLine,
  periodLine,
} from "./src/cardInsights.ts";
const codes = ["BOS", "ATL"];
test("preview uses only earlier results and NBA calendar days", () => {
  const g = { day: "20270101", tip: "2027-01-01", away: 1, home: 2 };
  const prior = {
    ...g,
    home: 3,
    day: "20261231",
    tip: "2026-12-31",
    hp: 80,
    ap: 90,
  };
  assert.equal(previewLine(g, [prior], codes), "BOS on a back-to-back");
  assert.equal(previewLine(g, [{ ...prior, hp: null }], codes), null);
  const rows = Array.from({ length: 5 }, (_, i) => ({
    ...g,
    day: "2026122" + i,
    tip: "2026-12-2" + i,
    hp: 80,
    ap: 90,
  }));
  assert.equal(
    previewLine(g, [...rows, { ...g, hp: 101, ap: 90 }], codes),
    "Last 5 · 5–0 vs 0–5",
  );
});
test("quarter evidence requires reconciled totals, OT needs tied regulation", () => {
  const splits = [
    [1, 20, 25],
    [2, 20, 25],
    [3, 25, 25],
    [4, 40, 25],
  ];
  const g = { splits, ap: 105, hp: 100 };
  assert.equal(finalLine(g, codes), "BOS down 10 entering Q4");
  assert.equal(finalLine({ ...g, hp: 99 }, codes), null);
  assert.equal(
    finalLine({ ...g, ap: 115, splits: [...splits, [5, 10, 0]] }, codes),
    null,
  );
  assert.equal(
    finalLine(
      {
        ...g,
        ap: 115,
        hp: 105,
        splits: [...splits.slice(0, 3), [4, 35, 25], [5, 15, 5]],
      },
      codes,
    ),
    "OT · BOS +10",
  );
});
test("runs stop at opponent scores and do not cross periods or corrections", () => {
  const shot = (away, home, period = 3) => ({ at: "8:10", period, away, home });
  const run = (rows) => runLine(rows, 3, 65, 60, codes, (t) => t);
  assert.equal(
    run([shot(63, 60), shot(57, 60), shot(55, 58)]),
    "BOS 8–0 since 8:10",
  );
  for (const row of [
    shot(57, 60, 2),
    shot(65, 61),
    shot(null, 60),
    shot(64, 59),
  ])
    assert.equal(run([row]), null);
  assert.equal(
    periodLine(4, 22, 20, codes, -2, true, false),
    "One-possession game",
  );
  assert.equal(periodLine(2, 22, 29, codes, 2, false, true), "ATL +7 in Q2");
});
