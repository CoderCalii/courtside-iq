import { rolling, ranked } from "./src/trends.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
test("rolling margin sorts by tip and uses only complete trailing windows", () => {
  const rows = [3, 2, 1, 4].map((i) => ({
    tip: String(i),
    score: 100 + i,
    against: 100,
  }));
  assert.deepEqual(
    rolling(rows, "margin", 3, false).map((x) => x.value),
    [null, null, 2, 3],
  );
  assert.equal(rows[0].score, 103);
});
test("missing player stats break windows and zero counts", () => {
  const rows = ["0", null, "7", "3"].map((points, i) => ({
    date: String(i),
    stats: { points },
  }));
  assert.deepEqual(
    rolling(rows, "points", 2, true).map((x) => x.value),
    [null, null, null, 5],
  );
  assert.equal(rolling(rows, "points", 1, true)[0].value, 0);
});
test("defense ranks low first, tied ranks skip, filters exclude invalid samples", () => {
  const rows = [92, 98, 92, null, 88, 80].map((allowed, i) => ({
    allowed,
    n: i === 4 ? 1 : 10,
    team: { code: String(i), conference: i === 5 ? "West" : "East" },
  }));
  assert.deepEqual(
    ranked(rows, "allowed", 5, "East").map((x) => [x.rank, x.allowed]),
    [
      [1, 92],
      [1, 92],
      [3, 98],
    ],
  );
});
