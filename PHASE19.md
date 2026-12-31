# Phase 19 | Historical situations

Open Matchup Analysis, choose a pairing and select Similar games. Season, stage and home/away order matter. The five-game scoring history is fixed independently of the main sample selector.

The matching rules in PHASE18.md still apply. The matchup API and exports now include all games within the five-point distance threshold in factors.similar.examples, ordered by unrounded distance. The browser initially shows five examples and expands ten at a time. Summary counts use the complete filtered set. Filters persist by pairing, season and stage for the browser session.

- Profile gap narrows the maximum root mean square scoring distance. It is independent of the final winning margin.
- Days off compares rest before tip using NBA dates. The scheduled matchup shortcut selects the same direction of rest advantage, keeping any other filters. Unknown rest is excluded when the requested comparison requires it.
- Back-to-back selects zero days off for the specified side, including games where both teams played the previous day. Neither requires known positive rest on both sides.
- Within five counts final margins of five or fewer, including overtime. Median home margin is signed. Quarter and halftime summaries require all four regulation scores. Tied halves are excluded from the halftime denominator.

The small-sample reminder appears below ten results. It is a display convention. Results describe archived games with potentially overlapping histories, schedule gaps and corrections. They do not establish an independent estimate of win probability.
