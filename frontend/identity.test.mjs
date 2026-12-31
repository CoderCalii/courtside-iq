import { test } from "node:test";
import assert from "node:assert/strict";
import { identity, styleMatch } from "./src/identity.ts";
const league = Array.from({ length: 30 }, (_, i) => ({
  boxes: 10,
  shots: 10,
  opponent: 10,
  ranks: { pace: i + 1, three_rate: 30 - i },
}));
test("identities respect boundaries and rank direction", () => {
  assert.deepEqual(
    identity(league[5], league).map((t) => t.label),
    ["Fast tempo", "Inside the arc"],
  );
  assert.deepEqual(identity(league[6], league), []);
  assert.deepEqual(
    identity(league[29], league).map((t) => t.label),
    ["Slow tempo", "Three-heavy"],
  );
});
test("insufficient coverage, missing ranks and ties crossing cutoff stay unclassified", () => {
  assert.deepEqual(identity({ ...league[0], boxes: 4, shots: 0 }, league), []);
  assert.deepEqual(identity(league[0], league.slice(0, 9)), []);
  const tied = league.map((r) => ({ ...r, ranks: { pace: 1 } }));
  assert.deepEqual(identity(tied[0], tied), []);
});
test("style contrast names both sides and reverses with the matchup", () => {
  assert.match(
    styleMatch(league[0], league[29], league, "A", "B")[0],
    /A ranks #30 and B #1/,
  );
  assert.match(
    styleMatch(league[29], league[0], league, "B", "A")[0],
    /B ranks #1 and A #30/,
  );
  assert.deepEqual(styleMatch(league[10], league[15], league, "A", "B"), []);
});

test("second chances compare the two styles even without extreme defensive ranks", () => {
  const rows = league.map((r, i) => ({
    ...r,
    ranks: { offensive_rebound_rate: i + 1 },
  }));
  assert.match(
    styleMatch(rows[27], rows[1], rows, "DEN", "MIN")[0],
    /Second chances.*DEN ranks #28 and MIN #2/,
  );
});
