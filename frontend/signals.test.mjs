import { test } from "node:test";
import assert from "node:assert/strict";
import { flow, profile, momentum } from "./src/signals.ts";
const codes = { away: "A", home: "H" };
const events = [
  [1, 0, 0],
  [1, 0, 3],
  [1, 0, 6],
  [1, 0, 9],
  [1, 0, 10],
  [2, 3, 10],
  [2, 6, 10],
  [3, 9, 10],
  [3, 10, 10],
  [4, 12, 10],
].map(([period, away, home], i) => ({
  period,
  clock: ([4, 6, 8, 9].includes(i) ? 0 : 12 - i) + ":00",
  sequence: i,
  event: String(i),
  away,
  home,
  source: "one",
}));
test("chronological runs, ties and comeback", () => {
  const out = flow([...events].reverse(), 12, 10, codes);
  assert.match(out[0].text, /12 unanswered/);
  assert.match(out[1].text, /10-point/);
  assert.match(out[2].text, /^1 across/);
});
test("incomplete, mixed and duplicate logs", () => {
  assert.deepEqual(flow(events, 13, 10, codes), []);
  assert.deepEqual(flow([...events, events[0]], 12, 10, codes), []);
  assert.deepEqual(
    flow(
      [{ ...events[0], source: "other" }, ...events.slice(1)],
      12,
      10,
      codes,
    ),
    [],
  );
  assert.ok(
    !flow(events.slice(1), 12, 10, codes).some((x) => x.label === "Comeback"),
  );
});
test("corrections reset runs", () => {
  const revised = structuredClone(events);
  revised[6].away = 2;
  const out = flow(revised, 12, 10, codes);
  assert.ok(out.some((x) => x.label === "Limited log"));
  assert.ok(!out.some((x) => x.label === "Longest run"));
});
test("overtime and score reconciliation", () => {
  const rows = [1, 2, 3, 4, 5].map((period) => ({
    period,
    away: period === 5 ? 6 : 20,
    home: period === 5 ? 2 : 20,
  }));
  assert.deepEqual(momentum(rows, 86, 83, codes), []);
  assert.match(momentum(rows, 86, 82, codes)[0].text, /OT1/);
});
test("form uses prior games only, with outlier and quarter minimums", () => {
  const sample = {
    games: Array.from({ length: 11 }, (_, i) => ({
      tip: "2026-01-" + String(i + 1).padStart(2, "0"),
      score: i === 10 ? 160 : 100,
      against: i < 5 ? 105 : 100,
    })),
    quarters: [
      { period: 1, n: 4, margin: 8 },
      { period: 2, n: 5, margin: -2 },
    ],
    schedule: { rest: 0, back_to_back: true, games_in_seven_days: 4 },
  };
  const labels = (score) =>
    profile(sample, "2026-01-11", score).map((x) => x.label);
  assert.deepEqual(labels(110), [
    "Scoring outlier",
    "Back-to-back",
    "Form up",
    "Q2 weakness",
  ]);
  assert.ok(!labels(109).includes("Scoring outlier"));
  sample.games.shift();
  assert.ok(!labels(130).includes("Form up"));
});

import { recap, chronological, analyzeLog } from "./src/signals.ts";
test("report verifies period totals and identifies late reversals", () => {
  const quarters = [1, 2, 3, 4].map((period) => ({
    period,
    away: period === 4 ? 30 : 20,
    home: 22,
  }));
  assert.match(recap(quarters, 90, 88, ["A", "B"]), /trailed by 6.*Q4/);
  assert.equal(recap(quarters, 90, 89, ["A", "B"]), "");
});
test("chart requires a reconciled game ending", () => {
  const sorted = chronological(events);
  assert.ok(analyzeLog(sorted, 12, 10, codes).complete);
  assert.ok(!analyzeLog(sorted, 13, 10, codes).complete);
  assert.ok(!analyzeLog(sorted.slice(1), 12, 10, codes).complete);
});

test("a decisive halftime lead outranks a one-point fourth quarter", () => {
  const rows = [
    [34, 22],
    [34, 25],
    [28, 28],
    [26, 25],
  ].map(([away, home], i) => ({ period: i + 1, away, home }));
  assert.match(
    momentum(rows, 122, 100, codes)[0].text,
    /A led by 21 at halftime and won by 22/,
  );
  assert.deepEqual(momentum(rows, 121, 100, codes), []);
});

import { observations, gameStory } from "./src/signals.ts";
test("observed momentum counts lead switches through ties and links to their scores", () => {
  const rows = [
    [0, 0],
    [0, 7],
    [7, 7],
    [9, 7],
    [9, 9],
    [11, 9],
  ].map(([away, home]) => ({ away, home }));
  const story = gameStory(rows, ["A", "B"], false);
  assert.equal(story.changes, 1);
  assert.equal(story.lastFlip, 3);
  assert.deepEqual(story.at, [3, 1]);
  assert.deepEqual(story.peaks, [2, 7]);
  assert.equal(story.best, 9);
  assert.equal(story.end, 3);
  assert.match(story.text, /after trailing by 7/);
  assert.match(gameStory(rows, ["A", "B"], true).text, /won by 2/);
});
test("both sides scoring breaks a sampled run", () => {
  const story = gameStory(
    [
      [1, 1],
      [4, 1],
      [6, 3],
      [10, 3],
    ].map(([away, home]) => ({ away, home })),
    ["A", "B"],
    false,
  );
  assert.equal(story.best, 4);
});
test("snapshots reconcile clock resets, corrections, duplicate clocks and overtime", () => {
  const row = (clock, away, period = 1) => ({ away, home: 8, period, clock });
  const latest = row("2:00", 9);
  assert.deepEqual(observations([row("3:00", 12), latest], []), [latest]);
  assert.deepEqual(observations([row("2:00", 8), latest], []), [latest]);
  assert.deepEqual(observations([row("1:00", 8), latest], []), [latest]);
  const end = row("0:00", 8, 4),
    ot = row("4:20", 10, 5);
  assert.deepEqual(observations([end, row("7:00", 9, 5), ot], [end]), [
    end,
    ot,
  ]);
});
