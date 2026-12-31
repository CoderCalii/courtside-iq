# Phase 22 | Ask the Desk

[Open the research page](http://127.0.0.1:8000/#research). The season and stage selectors above the question set the scope. Queries run against the local results database through a limited English grammar. The feature uses no external model, text-to-SQL or provider requests. Recent questions are kept in browser session storage.

## Examples

- Which teams have the strongest fourth-quarter margins when playing on consecutive nights?
- Which teams allow the fewest points on the road?
- Compare Boston and Atlanta by win rate in the last ten games
- BOS record against ATL
- Top 5 players by assists in the last 10 games
- Top 10 players by rebounds with at least 5 games

## Reading the answer

A row is one team or one player on one team. The ledger shows the selected row's games, latest first. Dates use NBA schedule days. Quarters exclude overtime. Team records show wins, losses and ties, ranked by wins divided by all eligible results. Win counts are a separate measure. Comparisons across teams can have different samples.

Opponent, venue and rest filters apply before taking each team's latest matching games, up to 100. Explicit back-to-backs require a recorded prior fixture on the previous NBA day. Missing history may overstate rest. Missing quarter scores, missing player stats and DNPs are excluded from the applicable measure. Player averages use appearances within that team window.

Broad rankings default to three results or the selected window if shorter. Named team queries default to one. The interface flags samples under five. Equal unrounded values share rank, then rows are ordered by sample size and name. The display defaults to ten rows and accepts top counts up to 30.

This is a single-statistic lookup, with no general conversation, individual player name search, arbitrary date ranges, injury adjustments or future forecasts. Check the displayed filters before interpreting the answer. Use the Player Database for named player lookups.
