# Phase 21 | Historical score simulation

Open [Score simulations](http://127.0.0.1:8000/#lab/scores) in Prediction Lab. This is an offline development replay for 1,230 completed 2025–26 regular-season games. It is independent of the live prediction gates. The season ending in 2027 contributes no training, calibration, or scoring examples.

## Findings

All errors are mean absolute points per team. Coverage is the percentage of actual team scores inside the central 80% simulated range, including endpoints. Width is the average difference between its two bounds.

| Period | Simulation error | Historical baseline error | Coverage | Width |
|---|---:|---:|---:|---:|
| Final including OT | 9.73 | 10.33 | 80.3% | 30.5 |
| Q1 | 4.69 | 4.85 | 83.1% | 15.2 |
| Q2 | 4.81 | 4.85 | 82.2% | 15.3 |
| Q3 | 4.83 | 4.89 | 82.4% | 15.7 |
| Q4 | 4.80 | 4.83 | 81.8% | 15.4 |

Quarter gains were small. The full-game range typically spanned about 30 points. These development results cannot establish future accuracy or winner probabilities. Two team scores within a game share context, and overlapping histories make observations dependent.

## Method

The monthly expanding splits reuse Ada's chronological separation and verified completion embargo. Each month reserves at least 300 eligible earlier games for calibration. Earlier fit games establish the scaling, ridge regression weights (alpha 100), mean home and away score baselines for each period, and the overtime pool. Inputs use the pregame Elo gap, available history counts, and quarter points for and against across up to five and fifteen eligible results per team. A team without history gets zero centered scoring features and a zero count.

For each completed game, 2,000 draws resample the eight quarter errors together from a calibration game. This preserves correlations between sides and across periods within the sampled errors. Quarter scores are rounded to nonnegative integers. A regulation tie samples both teams' cumulative overtime points from the same prior overtime game. Simulated means are stored to four decimals. The archive contains summaries rather than individual draws. Recorded final scores are used only for evaluation of that game. Historical corrections and missing event markers limit reconstruction of actual pregame availability.

## Reproduction

Run `python -m backend.score_replay` from the repository root with the pinned dependencies and local history. Seed 20261228. The archive includes the input digest, experiment source digest, fold sizes and library versions. The read-only API serves the explicitly selected [archive](backend/research/score-acfcf22b4a1afe37.json). Generating another file does not publish it. No live forecast or database write is part of this experiment.
