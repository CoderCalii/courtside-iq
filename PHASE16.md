# Phase 16 development replay

Run `python -m backend.challenger` from the root. The read-only experiment uses expanding monthly training and calibration folds for the season ending 2026. It excludes the season ending 2027 from fitting and scoring. It does not write to the model registry. The archived holdout and all production requirements in MODEL_METHODOLOGY.md remain unchanged.

Context adds rest (schedule-day gaps capped at five, three when unseen), consecutive-day flags, same-venue margins and pooled offensive and defensive ratings to Ada. It uses up to 15 previous eligible games per side. Missing rating pairs get a missingness flag and zero differential. Only paired positive possession estimates contribute. Blended averages Elo probabilities and context probabilities using the square root of the fitted temperature on the context component. Each market is fit separately.

These figures are exploratory. The small full-game gain needs fresh prospective validation. Q3 favors Ada and Q4 favors Elo on log loss. Box scores can include retrospective corrections. The local observation inventory includes injuries and rosters but no confirmed pregame starting-lineup feed. Final box-score starters cannot establish what was known at tip. Neither injuries nor lineups enter these models.

Capture monitoring counts matching game, tip and team records over the latest 30 days after the latest Ada run was created, excluding its replay dates and canceled or postponed games. An uncovered fixture does not establish that a fresh receipt was available. Rolling accuracy uses UTC elapsed days by scheduled tip, with the latest reconciled grade per batch and distinct model versions.

Matched possession estimates for 3689 of 3690 development games.

| Market | Model | Games | Log loss | Brier | Max ECE |
|---|---|---:|---:|---:|---:|
| game | Ada | 1230 | 0.60487 | 0.20860 | 3.45% |
| game | Elo | 1230 | 0.60750 | 0.21000 | 2.41% |
| game | Context | 1230 | 0.60794 | 0.21027 | 3.01% |
| game | Blended | 1230 | 0.60421 | 0.20856 | 3.32% |
| q1 | Ada | 1230 | 0.82294 | 0.51883 | 2.24% |
| q1 | Elo | 1230 | 0.82223 | 0.51940 | 2.43% |
| q1 | Context | 1230 | 0.82544 | 0.52084 | 2.15% |
| q1 | Blended | 1230 | 0.82268 | 0.51933 | 2.73% |
| q2 | Ada | 1230 | 0.80994 | 0.51748 | 2.72% |
| q2 | Elo | 1230 | 0.80700 | 0.51819 | 2.77% |
| q2 | Context | 1230 | 0.80992 | 0.51782 | 3.17% |
| q2 | Blended | 1230 | 0.80473 | 0.51624 | 2.36% |
| q3 | Ada | 1230 | 0.85125 | 0.53760 | 1.99% |
| q3 | Elo | 1230 | 0.85434 | 0.54071 | 1.79% |
| q3 | Context | 1230 | 0.85752 | 0.53996 | 2.46% |
| q3 | Blended | 1230 | 0.85355 | 0.53893 | 2.67% |
| q4 | Ada | 1230 | 0.83875 | 0.53430 | 2.35% |
| q4 | Elo | 1230 | 0.83282 | 0.53060 | 2.88% |
| q4 | Context | 1230 | 0.83998 | 0.53501 | 2.13% |
| q4 | Blended | 1230 | 0.83473 | 0.53204 | 2.40% |
