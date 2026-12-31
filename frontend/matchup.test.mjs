import { test } from "node:test";
import assert from "node:assert/strict";
import {
  gap,
  ratingStory,
  widestQuarter,
  typicalMargin,
} from "./src/matchup.ts";

test("possession comparison rewards lower defense and handles split advantages", () => {
  const h = { n: 10, offensive_rating: 118.1, defensive_rating: 103.6 };
  const a = { n: 10, offensive_rating: 112.2, defensive_rating: 111.8 };
  assert.match(ratingStory(h, a, "BOS", "ATL"), /^BOS allowed 8.2 fewer/);
  assert.match(ratingStory(a, h, "ATL", "BOS"), /^BOS allowed 8.2 fewer/);
  assert.match(
    ratingStory(h, { ...a, defensive_rating: 100 }, "BOS", "ATL"),
    /BOS scored 5.9 more points and ATL allowed 3.6 fewer/,
  );
  assert.match(ratingStory({ ...h, n: 4 }, a, "BOS", "ATL"), /Fewer than five/);
  assert.match(ratingStory({ n: 0 }, a, "BOS", "ATL"), /complete box/);
  assert.equal(gap(1.03, 1.01), 0);
});
test("largest period comparison requires paired results", () => {
  const q = (period, margin, n = 10) => ({ period, margin, n });
  assert.deepEqual(
    widestQuarter([q(1, 4), q(2, 1), q(3, 22, 2)], [q(2, 9), q(1, 1), q(3, 1)]),
    { period: 2, delta: -8 },
  );
  assert.equal(widestQuarter([q(1, 2)], []), undefined);
});
test("outlier check uses the largest absolute result and keeps the full sample intact", () => {
  const games = [-40, 3, 3, 3, 1].map((delta) => ({
    score: 100 + delta,
    against: 100,
  }));
  assert.match(
    typicalMargin(games, "ATL").text,
    /-6.0 to \+2.5.*40-point loss/,
  );
  assert.equal(games.length, 5);
  assert.equal(typicalMargin(games.slice(1), "ATL"), null);
});

import { scoutingRead } from "./src/matchup.ts";
const games = (margins, prefix = "h") =>
  margins.map((v, i) => ({
    id: prefix + i,
    score: 100 + v,
    against: 100,
    quarters: { 1: [24, 25] },
  }));
test("scouting edge respects ties, sample minimum and one-game reversals", () => {
  const away = games([2, 2, 2, 2, 2], "a");
  assert.equal(scoutingRead(away, away).leader, null);
  assert.equal(scoutingRead(games([8, 8, 8, 8]), away).enough, false);
  const home = games([1, 1, 1, 1, 20]);
  assert.equal(scoutingRead(home, away).sensitive, true);
  assert.equal(scoutingRead(away, home).leader, 1);
  assert.equal(scoutingRead(games([8, 8, 8, 8, 8]), away).sensitive, false);
});
test("quarter gaps exclude missing periods and favor lower points allowed", () => {
  const home = games([1, 1, 1, 1, 1]);
  const away = games([1, 1, 1, 1, 1], "a");
  home.forEach((g) => {
    g.against = 95;
    g.quarters[1] = [40, 10];
  });
  home[0].quarters = {};
  const read = scoutingRead(home, away);
  assert.deepEqual(read.rows[3].counts, [4, 5]);
  assert.equal(read.strongest.label, "Allowed");
  assert.equal(read.rows[4].edge, null);
});
