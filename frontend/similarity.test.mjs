import { test } from "node:test";
import assert from "node:assert/strict";
import {
  selectExamples,
  describeExamples,
  restGroup,
} from "./src/similarity.ts";
const rows = [
  {
    distance: 2,
    hp: 100,
    ap: 96,
    rest: { home: 1, away: 0 },
    quarter_margins: [-5, 1, 4, 4],
  },
  {
    distance: 3,
    hp: 112,
    ap: 120,
    rest: { home: 0, away: 0 },
    quarter_margins: [0, 0, -8, 0],
  },
  {
    distance: 4,
    hp: 100,
    ap: 95,
    rest: { home: null, away: 3 },
    quarter_margins: null,
  },
  {
    distance: 5,
    hp: 110,
    ap: 112,
    rest: { home: 1, away: 2 },
    quarter_margins: [0, -3, 1, 0],
  },
];
test("rest filters respect missing data, simultaneous back-to-backs and exact cutoffs", () => {
  assert.equal(restGroup(rows[2].rest), "unknown");
  assert.deepEqual(selectExamples(rows, 2, "home", "away"), [rows[0]]);
  assert.deepEqual(selectExamples(rows, 5, "equal", "home"), [rows[1]]);
  assert.deepEqual(selectExamples(rows, 5, "all", "neither"), [rows[3]]);
  assert.deepEqual(selectExamples(rows, 5, "home", "home"), []);
});
test("summary counts every final but only complete quarters and untied half leads", () => {
  const s = describeExamples(rows);
  assert.equal(s.close, 3);
  assert.equal(s.home, 2);
  assert.equal(s.away, 2);
  assert.equal(s.median, 1);
  assert.equal(s.led, 2);
  assert.equal(s.held, 1);
  assert.equal(s.complete, 3);
  assert.equal(s.quarters[2], -1);
  assert.equal(describeExamples([]), null);
  assert.equal(describeExamples([rows[2]]).quarters[0], null);
  assert.equal(describeExamples([...rows, ...rows]).close, 6);
});
