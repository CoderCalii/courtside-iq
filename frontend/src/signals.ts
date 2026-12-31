type Side = "away" | "home";
export type EventRow = {
  description?: string | null;
  period: number;
  clock: string;
  sequence: number;
  away: number;
  home: number;
  event: string;
  source: string;
};
type Signal = { label: string; text: string };
const sign = (n: number) => (n > 0 ? "+" : "") + n.toFixed(1);
const points = (n: number) => Number.isInteger(n) && n >= 0;
export function seconds(clock: string) {
  const m = /^(?:(\d+):)?(\d{1,2}(?:\.\d+)?)$/.exec(clock);
  return m && +m[2] < 60 ? Number(m[1] ?? 0) * 60 + Number(m[2]) : NaN;
}
export function flow(
  events: EventRow[],
  away: number,
  home: number,
  codes: Record<Side, string>,
) {
  return analyzeLog(chronological(events), away, home, codes).signals;
}
export function analyzeLog(
  rows: ReturnType<typeof chronological>,
  away: number,
  home: number,
  codes: Record<Side, string>,
) {
  const missing = { signals: [] as Signal[], complete: false };
  if (![away, home].every(points)) return missing;
  if (!rows.length) return missing;
  const last = rows.at(-1)!;
  if (last.away !== away || last.home !== home || last.period < 4)
    return missing;
  let a = 0,
    h = 0,
    streak = 0,
    best = 0,
    end = "",
    min = 0,
    max = 0,
    previous = 0,
    changes = 0,
    period = 1;
  let complete =
    last.time === 0 &&
    rows[0].period === 1 &&
    rows[0].time === 720 &&
    rows[0].home === 0 &&
    rows[0].away === 0;
  let previousTime = 720;
  for (const e of rows) {
    if (e.period !== period && previousTime !== 0) {
      complete = false;
      streak = 0;
    }
    previousTime = e.time;
    const da = e.away - a,
      dh = e.home - h;
    a = e.away;
    h = e.home;
    const invalid =
      e.period > period + 1 || da < 0 || dh < 0 || da + dh > 3 || da * dh !== 0;
    period = e.period;
    if (invalid) {
      complete = false;
      streak = 0;
      continue;
    }
    if (!da && !dh) continue;
    const delta = da - dh;
    streak = (streak * delta > 0 ? streak : 0) + delta;
    if (Math.abs(streak) > Math.abs(best)) {
      best = streak;
      end = (period > 4 ? "OT" + (period - 4) : "Q" + period) + " " + e.clock;
    }
    min = Math.min(min, a - h);
    max = Math.max(max, a - h);
    if (previous * (a - h) < 0) changes++;
    if (a !== h) previous = a - h;
  }
  const out: Signal[] = [];
  if (Math.abs(best) >= 6)
    out.push({
      label: complete ? "Longest run" : "Recorded run",
      text:
        (best > 0 ? codes.away : codes.home) +
        " scored " +
        Math.abs(best) +
        " unanswered through " +
        end +
        ".",
    });
  if (complete) {
    const deficit = away > home ? -min : max;
    if (deficit >= 10 && away !== home)
      out.push({
        label: "Comeback",
        text:
          (away > home ? codes.away : codes.home) +
          " erased a " +
          deficit +
          "-point deficit to win.",
      });
    out.push({
      label: "Lead changes",
      text: changes + " across " + rows.length + " events. Ties excluded.",
    });
  } else
    out.push({
      label: "Limited log",
      text:
        "Gaps or corrections in " +
        rows.length +
        " events. Full-game totals withheld.",
    });
  return { signals: out, complete };
}
type RecordSample = {
  games: { score: number; against: number; tip: string }[];
  quarters: { period: number; n: number; margin: number }[];
  schedule: {
    rest: number | null;
    back_to_back: boolean | null;
    games_in_seven_days: number;
  };
};
export function profile(s: RecordSample, tip: string, final?: number | null) {
  const games = s.games
    .filter(
      (g) =>
        Date.parse(g.tip) < Date.parse(tip) &&
        points(g.score) &&
        points(g.against),
    )
    .sort((a, b) => Date.parse(b.tip) - Date.parse(a.tip))
    .slice(0, 10);
  const out: Signal[] = [];
  const sk = s.schedule;
  if (sk.rest != null)
    out.push({
      label: sk.back_to_back
        ? "Back-to-back"
        : sk.games_in_seven_days >= 4
          ? "Busy schedule"
          : "Rest",
      text:
        sk.rest +
        " days off · " +
        sk.games_in_seven_days +
        " games in the prior 7 days.",
    });
  if (games.length === 10) {
    const margins = games.map((g) => g.score - g.against);
    const avg = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    const recent = avg(margins.slice(0, 5)),
      prev = avg(margins.slice(5));
    out.push({
      label:
        recent - prev >= 5
          ? "Form up"
          : prev - recent >= 5
            ? "Form down"
            : "Recent form",
      text:
        sign(recent) +
        " avg margin over the last 5 vs " +
        sign(prev) +
        " in the previous 5.",
    });
    const scores = games.map((g) => g.score),
      mean = avg(scores),
      sd = Math.sqrt(scores.reduce((sum, n) => sum + (n - mean) ** 2, 0) / 9);
    if (
      final != null &&
      points(final) &&
      Math.abs(final - mean) >= Math.max(10, 2 * sd)
    )
      out.unshift({
        label: "Scoring outlier",
        text:
          final +
          " points vs " +
          mean.toFixed(1) +
          " average over 10 games (SD " +
          sd.toFixed(1) +
          ").",
      });
  }
  const q = s.quarters
    .filter(
      (x) =>
        x.period <= 4 &&
        x.n >= 5 &&
        Number.isFinite(x.margin) &&
        Math.abs(x.margin) >= 2,
    )
    .sort((a, b) => Math.abs(b.margin) - Math.abs(a.margin))[0];
  if (q)
    out.push({
      label: "Q" + q.period + (q.margin > 0 ? " strength" : " weakness"),
      text: sign(q.margin) + " average point margin across " + q.n + " games.",
    });
  return out;
}
export function momentum(
  rows: { period: number; away: number; home: number }[],
  away: number,
  home: number,
  codes: Record<Side, string>,
) {
  if (
    !rows.length ||
    rows.some(
      (q, i) => q.period !== i + 1 || !points(q.away) || !points(q.home),
    ) ||
    rows.reduce((n, q) => n + q.away, 0) !== away ||
    rows.reduce((n, q) => n + q.home, 0) !== home
  )
    return [];
  let margin = 0,
    low = 0,
    high = 0;
  for (const q of rows.slice(0, -1)) {
    margin += q.away - q.home;
    low = Math.min(low, margin);
    high = Math.max(high, margin);
  }
  const last = rows.at(-1)!,
    gap = last.away - last.home;
  const out: Signal[] = [];
  const half = rows.slice(0, 2).reduce((n, q) => n + q.away - q.home, 0);
  if (
    rows.length === 4 &&
    Math.abs(half) >= 10 &&
    Math.sign(half) === Math.sign(away - home) &&
    Math.abs(away - home) >= 10
  )
    out.push({
      label: "Halftime lead",
      text:
        (half > 0 ? codes.away : codes.home) +
        " led by " +
        Math.abs(half) +
        " at halftime and won by " +
        Math.abs(away - home) +
        ".",
    });
  else if (gap)
    out.push({
      label: "Period margin",
      text:
        (gap > 0 ? codes.away : codes.home) +
        " +" +
        Math.abs(gap) +
        " in " +
        (last.period > 4 ? "OT" + (last.period - 4) : "Q" + last.period) +
        " (" +
        Math.max(last.away, last.home) +
        "–" +
        Math.min(last.away, last.home) +
        ").",
    });
  const deficit = away > home ? -low : high;
  if (away !== home && deficit >= 10)
    out.push({
      label: "Lead reversal",
      text:
        (away > home ? codes.away : codes.home) +
        " moved ahead after trailing by " +
        deficit +
        " at a period break.",
    });
  return out;
}

export function chronological(events: EventRow[]) {
  if (!events.length) return [];
  const rows = events.map((e) => ({ ...e, time: seconds(e.clock) }));
  if (
    rows.some(
      (e) =>
        !Number.isInteger(e.period) ||
        e.period < 1 ||
        !Number.isFinite(e.time) ||
        e.time > (e.period > 4 ? 300 : 720) ||
        e.source !== rows[0].source ||
        ![e.home, e.away].every(points),
    ) ||
    new Set(rows.map((e) => e.event)).size !== rows.length
  )
    return [];
  rows.sort(
    (a, b) => a.period - b.period || b.time - a.time || a.sequence - b.sequence,
  );
  return rows;
}

export function recap(
  quarters: { period: number; away: number; home: number }[],
  away: number,
  home: number,
  clubs: string[],
) {
  if (
    quarters.length < 4 ||
    quarters.some(
      (q, i) => q.period !== i + 1 || !points(q.away) || !points(q.home),
    ) ||
    quarters.reduce((n, q) => n + q.away, 0) !== away ||
    quarters.reduce((n, q) => n + q.home, 0) !== home ||
    away === home
  )
    return "";
  const won = away > home,
    code = clubs[won ? 0 : 1];
  const margin = (q: (typeof quarters)[number]) =>
    (q.away - q.home) * (won ? 1 : -1);
  const afterThree = quarters.slice(0, 3).reduce((n, q) => n + margin(q), 0);
  const best = quarters.reduce((a, b) => (margin(a) >= margin(b) ? a : b));
  const when = best.period > 4 ? "OT" + (best.period - 4) : "Q" + best.period;
  return (
    code +
    (afterThree === 0
      ? " was tied"
      : afterThree > 0
        ? " led by " + afterThree
        : " trailed by " + Math.abs(afterThree)) +
    " entering the fourth. Its strongest period was " +
    when +
    " (+" +
    margin(best) +
    ")."
  );
}

type Mark = {
  period: number;
  clock: string;
  away: number;
  home: number;
  description?: string | null;
};

// Walk backwards from the latest score. A correction invalidates earlier
// snapshots for run and lead calculations, even when the clock is unchanged.
export function observations(history: Mark[], breaks: Mark[]) {
  const kept: Mark[] = [];
  for (const e of [...history].reverse()) {
    const time = seconds(e.clock);
    if (
      !Number.isInteger(e.period) ||
      e.period < 1 ||
      !Number.isFinite(time) ||
      time > (e.period > 4 ? 300 : 720) ||
      ![e.home, e.away].every(points)
    )
      continue;
    const next = kept.at(-1);
    if (next) {
      if (
        e.period > next.period ||
        (e.period === next.period && time < seconds(next.clock)) ||
        e.away > next.away ||
        e.home > next.home
      )
        break;
      if (e.period === next.period && time === seconds(next.clock)) continue;
    }
    if (
      breaks.some((b) =>
        b.period < e.period
          ? b.away > e.away || b.home > e.home
          : b.away < e.away || b.home < e.home,
      )
    )
      break;
    if (!breaks.some((b) => b.period === e.period && time === 0)) kept.push(e);
  }
  return [...breaks, ...kept].sort(
    (a, b) => a.period - b.period || seconds(b.clock) - seconds(a.clock),
  );
}

export function gameStory(rows: Mark[], codes: string[], final: boolean) {
  const peaks = [0, 0],
    at = [0, 0];
  let changes = 0,
    leader = 0,
    lastFlip = -1,
    run = 0,
    best = 0,
    end = 0;
  rows.forEach((r, i) => {
    const gap = r.away - r.home;
    const side = gap > 0 ? 0 : 1;
    if (Math.abs(gap) > peaks[side]) {
      peaks[side] = Math.abs(gap);
      at[side] = i;
    }
    if (gap * leader < 0) {
      changes++;
      lastFlip = i;
    }
    if (gap) leader = Math.sign(gap);
    const prior = rows[i - 1];
    if (!prior) return;
    const a = r.away - prior.away,
      h = r.home - prior.home;
    if (a && h) {
      run = 0;
      return;
    }
    const diff = a - h;
    if (!diff) return;
    run = (diff * run > 0 ? run : 0) + diff;
    if (Math.abs(run) > Math.abs(best)) {
      best = run;
      end = i;
    }
  });
  const last = rows.at(-1)!;
  const diff = last.away - last.home;
  const side = diff > 0 ? 0 : 1;
  const behind = peaks[1 - side];
  const status =
    diff === 0
      ? "Tied at " + last.away
      : codes[side] + (final ? " won by " : " leads by ") + Math.abs(diff);
  let text = status + ".";
  if (diff && behind >= 5)
    text =
      codes[side] +
      (final ? " won by " : " leads by ") +
      Math.abs(diff) +
      " after trailing by " +
      behind +
      ".";
  else if (!diff && Math.max(...peaks) >= 5)
    text =
      status +
      " after " +
      codes[peaks[0] > peaks[1] ? 0 : 1] +
      " led by " +
      Math.max(...peaks) +
      ".";
  else if (diff && peaks[side] - Math.abs(diff) >= 5)
    text =
      codes[side] +
      "’s lead shrank from " +
      peaks[side] +
      " to " +
      Math.abs(diff) +
      ".";
  return { text, peaks, at, changes, lastFlip, best, end };
}
