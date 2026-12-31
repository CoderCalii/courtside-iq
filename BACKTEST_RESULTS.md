# Ada v1 evaluation

Archived run `2b675e26b1aaa1b18c40`. The 457 regular-season games from October 20 through December 25, 2026 form the final holdout. All five candidates remain offline. Lower loss is better within a market.

|Market|Accuracy|Balanced accuracy|Brier|Max class ECE|Tie cases|Review|
|---|---:|---:|---:|---:|---:|---|
|game|61.7%|61.7%|0.2323|7.0%|N/A|RECHECK|
|q1|46.8%|33.0%|0.5587|6.9%|24|INSUFFICIENT_DATA|
|q2|53.6%|37.9%|0.5328|4.3%|23|INSUFFICIENT_DATA|
|q3|55.6%|38.5%|0.5427|3.5%|28|RECHECK|
|q4|50.1%|35.4%|0.5557|2.7%|29|RECHECK|

## Walk-forward log loss across 1,230 games

|Market|Frequency|Elo logistic|Raw logistic|Calibrated|Boosting|95% interval on loss difference vs frequency|
|---|---:|---:|---:|---:|---:|---|
|game|0.68735|0.60750|0.60210|0.60487|0.60635|[-0.10440, -0.06086]|
|q1|0.84641|0.82223|0.82319|0.82294|0.83032|[-0.03476, -0.01131]|
|q2|0.82370|0.80700|0.80411|0.80994|0.81033|[-0.02758, 0.00135]|
|q3|0.86149|0.85434|0.85121|0.85125|0.85362|[-0.01974, -0.00025]|
|q4|0.84341|0.83282|0.83707|0.83875|0.83583|[-0.01369, 0.00452]|

## Final holdout log loss

|Market|Frequency|Elo logistic|Raw logistic|Calibrated|Boosting|95% interval on loss difference vs frequency|
|---|---:|---:|---:|---:|---:|---|
|game|0.69674|0.65149|0.64678|0.65927|N/A|[-0.06771, -0.00666]|
|q1|0.86474|0.86502|0.86989|0.87766|N/A|[-0.00324, 0.03039]|
|q2|0.85938|0.84199|0.84491|0.84465|N/A|[-0.03575, 0.00808]|
|q3|0.87908|0.87125|0.86790|0.86783|N/A|[-0.02636, 0.00325]|
|q4|0.88661|0.88750|0.88735|0.88780|N/A|[-0.00879, 0.01070]|

## Decision

Full-game calibrated log loss improved over frequency but trailed Elo. Q1 and Q2 fell below the 25-example tie threshold. Q3 beat both baselines on point estimates, but the paired interval includes zero. Q4 did not beat frequency. No archived input can establish what a live service actually saw. Preserve these results and require a new prospective test before deployment.

See [methodology](MODEL_METHODOLOGY.md) for thresholds, exclusions and class definitions.
