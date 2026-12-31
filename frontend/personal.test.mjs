import { test } from "node:test";
import assert from "node:assert/strict";
import { recordVisit, frequent, newItems, savedPath } from "./src/personal.ts";
test("matchups retain sides, frequency, scope and most recent window", () => {
  let rows = [];
  for (const [home, away, scope, size] of [
    ["1", "2", "a", 5],
    ["1", "2", "a", 10],
    ["2", "1", "a", 20],
    ["1", "2", "b", 5],
  ]) {
    rows = recordVisit(rows, home, away, scope, size, rows.length + 1);
  }
  const ranked = frequent(rows);
  assert.equal(ranked.length, 3);
  assert.equal(ranked[0].count, 2);
  assert.equal(ranked[0].size, 10);
  assert.equal(ranked[1].scope, "b");
});
test("new alerts use identities, not game tip times", () => {
  const items = [{ id: "one" }, { id: "two" }];
  assert.deepEqual(newItems(items, null), []);
  assert.deepEqual(newItems(items, ["one"]), [items[1]]);
});
test("saved question preserves scope and punctuation", () => {
  const text = "Top 5? + & #";
  const path = savedPath({ text, scope: "season=2025&stage=regular" });
  const p = new URLSearchParams(path.split("?")[1]);
  assert.equal(p.get("q"), text);
  assert.equal(p.get("season"), "2025");
});
