import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateScores } from "./src/score-replay.ts";
const games = [
  {
    id: "1",
    home: 1,
    away: 2,
    day: "20251102",
    mean: [
      [100, 96],
      [25, 23],
    ],
    actual: [
      [104, 88],
      [26, 21],
    ],
    low: [
      [96, 89],
      [20, 21],
    ],
    high: [
      [104, 103],
      [30, 25],
    ],
  },
];
const folds = [
  {
    month: "202511",
    baseline: [
      [101, 95],
      [22, 20],
    ],
  },
];
test("full game counts both teams and includes interval endpoints", () => {
  const result = evaluateScores(games, folds, 0, 0);
  assert.equal(result.coverage, 0.5);
  assert.equal(result.mae, 6);
  assert.equal(result.baseline, 5);
  assert.equal(result.width, 11);
});
test("team filter scores only the selected side and quarter", () => {
  const result = evaluateScores(games, folds, 1, 2);
  assert.equal(result.n, 1);
  assert.equal(result.coverage, 1);
  assert.equal(result.mae, 2);
  assert.equal(result.baseline, 1);
  assert.equal(evaluateScores(games, folds, 1, 3), null);
});
