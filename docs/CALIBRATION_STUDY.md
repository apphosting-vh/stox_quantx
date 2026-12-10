# Entry Score calibration study

**Status:** complete (harness run finished 2026-12-04). **No production scoring constant was changed.**

**Objective.** Replace arbitrary StoX Entry Score thresholds, pillar weights, and gate constants with values justified by out-of-sample NSE large-cap evidence, or explicitly report that evidence does not support a change.

**Primary decision rule.** A candidate change is eligible for application only when it improves a pre-declared out-of-sample metric, has a week-clustered confidence interval that excludes no-effect in the direction of benefit, and survives Benjamini–Hochberg multiple-comparison control where a family of thresholds was scanned. Otherwise it is **do not apply** or **inconclusive**.

---

## 0. Harness defect discovered and corrected

The first build pass computed `EV.totalRoundTripCost(cfg)` where `cfg` was the full EV config. `totalRoundTripCost` expects the `costs` sub-object; passing the full config returned **0**, so stored `ev` values were gross P&L, not net.

- **Detected:** after the first full run, by verifying `totalRoundTripCost(cfg)=0` vs `totalRoundTripCost(cfg.costs)=0.23893%`.
- **Correction:** deterministic in-place transform on all row JSONL files: `ev_net = round(ev_gross - 0.23893, 4)`. This is exact because `outcomeValues().pre = tP*(target-cost)+sP*(sRet-cost)+oP*(x-cost)` and `tP+sP+oP==1` in every row (verified).
- **Auditability:** `tools/calibration/out/cost-applied.json` records the applied cost and affected files. Build scripts (`build-rows.cjs`, `build-mtf.cjs`, `analyze-exits.cjs`, `lib/common.cjs`) were fixed to use `cfg.costs`; a fresh rebuild reproduces the net values directly.
- **Impact:** all EV levels shifted down by 0.23893 pp. Rank ordering, ICs, win rates, barrier-hit rates, and paired-week t-statistics on EV differences were unchanged because the shift is constant. Recommendations below are based on the corrected net analyses.

---

## 1. Data and scope

| Item | Value |
|---|---|
| Universe | 60 NSE large caps from `tools/calibration/universe.cjs` (Nifty 50 + 10 liquid large caps) |
| Daily rows | 72,802 scored bars, 60 symbols, 2021-12-03 → 2026-11-17 |
| MTF rows | 9,536 scored bars, 60 symbols, 2024-12-16 → 2026-11-16 (Yahoo hourly capped ~730 days) |
| Benchmark | `^NSEI`, sliced to signal date (no future index leakage) |
| Source | Yahoo Finance adjusted daily/hourly candles, cached in `tools/calibration/.cache/` |
| Scoring code | Production `src/stox/indicators.js` and `src/stox/expected-value-engine.js` loaded read-only via Node VM (`lib/sandbox.cjs`); instrumentation only exposes internal snapshots, does not change scoring logic |
| No F&O | Rows scored with `foContext = null` |

### Limitations (material)

- **Survivorship bias.** Current membership, not point-in-time Nifty constituents. Absolute EV is likely optimistic; relative comparisons still informative but not definitive.
- **MTF history is 2 years.** Yahoo hourly history is ~730 days; MTF gives one train year and one test year, not the 5-year walk-forward available to daily.
- **Overlapping outcomes.** 10-day horizon means adjacent rows overlap; inference uses ISO-week clustering. This is conservative relative to naive row SEs but not a full HAC estimator.
- **Large-cap only.** Not validated for mid/small caps.
- **Daily-only audit path cannot earn Confidence.** `computeEntryScore` with `hourlyCandles=null` gives Confidence 0, so daily max is ~75/100. Live classification calibration requires MTF.
- **No live execution model.** Next-open entry, fixed ATR barriers, no gap/auction model beyond bar OHLC, no partial fills, no liquidity impact beyond the fixed 0.23893% round-trip cost.

---

## 2. Measurement definition

Identical to the app audit path:

- Entry: next bar open (`lockDelay: true`).
- Target: `1.5 × ATR14%`.
- Stop: `clamp(1.8 × ATR14%, 1.5%, 6%)`.
- Horizon: 10 trading days.
- Round-trip cost: **0.23893%** (`ExpectedValueEngine.totalRoundTripCost(cfg.costs)`).
- Win: `tP >= 0.5`.
- Primary metric: `outcomeValues(...).pre` net EV, percentage points per trade.
- Secondary diagnostics: win rate, EV/ATR%, EV/stop%, ATR-residual rank IC.

## 3. Statistical protocol

- **Walk-forward daily folds:** train ≤2023→test 2024, ≤2024→2025, ≤2025→2026. Pooled OOS reported separately. Full-sample optimizer reported only as in-sample reference.
- **MTF split:** train ≤2025-11-30, test >2025-11-30.
- **Uncertainty:** ISO-week clusters; paired weekly differences for A/B comparisons.
- **Multiple comparisons:** Benjamini–Hochberg q-values for scanned threshold families.
- **Volatility confounding:** report corr(score,ATR%), corr(ATR%,EV), raw IC, ATR-residual IC (score/EV residualized on ATR% + ATR%²), and IC by ATR quintile.

## 4. Current values under test

| Parameter | Current |
|---|---|
| Pillar max (declared) | Range 35, Confidence 25, Trend 15, Pullback 10, Swing 5, Breakout 5, Regime 5 |
| Regime effective max (defect) | `SCORE_CONFIG.regimeAlignment.rs = 8` while `pillarMax.regimeAlignment = 5` |
| TF weights | D 0.55 / H 0.30 / W 0.15 |
| ADX gate | 25 |
| Mansfield RS gate | 0 |
| Volume confirm | 1.5 |
| Breakout extension cap | 1.5 ATR |
| Breakout freshness | 2 bars |
| Donchian period | 20 |
| Pullback depth | 5% / 15% / 25% |
| RSI oversold | 40 normal, 35 high-vol |
| StochRSI | 20 |
| Support confluence | 2 |
| Classification | 85 / 72 / 55 / 40 |

---

## 5. Results

### 5.1 Dataset and baseline

| Slice | n | Net EV % | Win | Week-cluster SE |
|---|---:|---:|---:|---:|
| Daily all | 72,802 | -0.161 | 44.7% | 0.097 |
| Daily train <2024 | 30,326 | 0.032 | 47.2% | 0.155 |
| Daily OOS 2024-2026 | 42,476 | -0.299 | 42.8% | 0.121 |
| MTF train ≤2025-11-30 | 4,797 | -0.369 | 42.6% | 0.258 |
| MTF test >2025-11-30 | 4,739 | -0.415 | 42.3% | 0.236 |

Daily by year:

| Year | n | Net EV % | Win | SEw |
|---|---:|---:|---:|---:|
| 2021 | 1,239 | -0.028 | 46.6% | 1.175 |
| 2022 | 14,632 | -0.139 | 44.0% | 0.266 |
| 2023 | 14,455 | 0.210 | 50.5% | 0.167 |
| 2024 | 14,589 | -0.223 | 42.8% | 0.196 |
| 2025 | 14,940 | -0.211 | 44.4% | 0.207 |
| 2026 | 12,947 | -0.484 | 41.1% | 0.226 |

**Interpretation.** After realistic round-trip cost, the studied universe/setup has negative mean net EV in recent OOS years. This makes score calibration harder: the score is trying to rank a mostly negative-EV opportunity set.

### 5.2 Score predictive value (primary)

| Metric | Daily train | Daily OOS | MTF train | MTF test |
|---|---:|---:|---:|---:|
| Score IC (EV) | -0.007 | -0.016 | -0.074 | -0.072 |
| Score IC (win) | 0.025 | -0.018 | -0.046 | -0.034 |
| Score IC (EV/ATR%) | -0.002 | -0.027 | -0.089 | -0.045 |
| Score IC (EV/stop%) | -0.006 | -0.025 | -0.081 | -0.051 |
| Raw pillar-sum IC (EV) | -0.006 | -0.015 | -0.076 | -0.071 |
| Q5-Q1 EV (score) | — | -0.206 pp | -0.527 pp | -0.625 pp |

Volatility control:

| Track | n | corr(score,ATR%) | corr(ATR%,EV) | Raw IC | ATR-residual IC |
|---|---:|---:|---:|---:|---:|
| Daily all | 72,802 | -0.054 | 0.026 | -0.009 | -0.007 |
| Daily OOS | 42,476 | 0.014 | 0.053 | -0.016 | -0.019 |
| MTF 2y | 9,536 | -0.355 | 0.036 | -0.069 | -0.044 |

**Interpretation.** The current score is **not positively predictive** of net EV in the studied sample. MTF is more strongly anti-predictive than daily. The effect is not explained away by ATR normalization; residual IC remains negative. This is a serious finding, but it is not permission to invert the score post hoc.

### 5.3 Pillar-level evidence (daily OOS)

| Pillar | Declared / effective max | Mean | At cap | IC train | IC OOS | Q5-Q1 OOS EV |
|---|---:|---:|---:|---:|---:|---:|
| Range Adequacy | 35/35 | 13.90 | 0.0% | -0.005 | -0.024 | -0.179 pp |
| Trend Health | 15/15 | 9.61 | 36.4% | -0.024 | -0.027 | -0.207 pp |
| Pullback Quality | 10/10 | 9.14 | 78.2% | 0.006 | 0.017 | +0.182 pp |
| Swing Potential | 5/5 | 1.36 | 24.3% | 0.028 | 0.023 | +0.212 pp |
| Breakout Continuation | 5/5 | 0.30 | 5.9% | -0.011 | -0.019 | -0.004 pp |
| Regime Alignment | 5/8 | 2.71 | 18.9% | 0.016 | 0.009 | +0.199 pp |

Multivariate OLS (per fully-earned pillar fraction, week-cluster bootstrap CI; not causal):

| Pillar | β pp EV | 95% CI | Implied positive share |
|---|---:|---:|---:|
| Range | -0.041 | [-0.693, 0.582] | 0% |
| Trend | -0.175 | [-0.576, 0.121] | 0% |
| Pullback | -0.077 | [-0.409, 0.325] | 0% |
| Swing | 0.046 | [-0.205, 0.258] | 31.9% |
| Breakout | -0.128 | [-0.488, 0.023] | 0% |
| Regime | 0.099 | [-0.079, 0.385] | 68.1% |

**Interpretation.** Only Swing and Regime show small positive OOS univariate IC/Q5-Q1; both CIs in OLS cross zero. Pullback is saturated (78% at cap) so it cannot rank well in its current form. Trend/Range/Breakout have negative OOS IC. No pillar has strong, stable, positive causal evidence.

### 5.4 Walk-forward pillar budgets (daily-only, 6 pillars)

| Fold | Train n | Test n | Budget [range,trend,pull,swing,break,regime], sum=84 | Test IC current | Test IC new | Test net EV % |
|---|---:|---:|---|---:|---:|---:|
| 2024 | 30,326 | 14,589 | [1,1,1,41,21,19] | 0.036 | 0.103 | -0.223 |
| 2025 | 44,915 | 14,940 | [3,1,1,46,8,25] | -0.052 | -0.009 | -0.211 |
| 2026 | 59,855 | 12,947 | [1,1,1,31,4,46] | -0.052 | -0.064 | -0.484 |

Pooled OOS: IC current -0.015, new 0.013, live score -0.016; IC diff 0.032 (SE 0.011, t 2.96, 151 weeks). Average budgets [2,1,1,39,11,30], sum 84. Full-sample in-sample [0,0,4,45,7,22], sum 78.

**Interpretation.** The optimizer can find in-fold positive IC by moving mass to Swing/Regime/Breakout, but fold stability is poor (2026 test IC becomes worse than current) and the searched space is invalid for live product decisions: it excludes Confidence (daily path cannot earn it), uses daily-only score, and optimizes a 84-point/78-point effective space while live app uses 100 declared with MTF. **This is overfit and not applicable.**

### 5.5 MTF timeframe weights

| D | H | W | IC train | IC test | Q5-Q1 test |
|---:|---:|---:|---:|---:|---:|
| 0.20 | 0.00 | 0.80 | -0.064 | -0.070 | -0.587 pp |
| 0.20 | 0.05 | 0.75 | -0.065 | -0.070 | -0.563 pp |
| 0.25 | 0.00 | 0.75 | -0.065 | -0.070 | -0.574 pp |
| ... current ... | | | | | |
| 0.55 | 0.30 | 0.15 | -0.076 | -0.071 | -0.625 pp |

**Interpretation.** No TF-weight combination makes test IC positive. Best train weight is weekly-heavy but gives no meaningful OOS improvement and is likely overfit to one train year. **Do not apply.**

### 5.6 Confidence pillar (MTF, 2y)

| f_conf bucket | n | Net EV % | Win |
|---|---:|---:|---:|
| 0-0.15 | 5,008 | 0.015 | 43.3% |
| 0.15-0.30 | 1,745 | -0.478 | 39.2% |
| 0.30-0.45 | 1,424 | -0.328 | 41.6% |
| 0.45-0.60 | 1,010 | -0.095 | 44.0% |
| 0.60-0.75 | 343 | -0.242 | 45.5% |
| 0.75-1.00 | 6 | -0.929 | 33.3% |

Confidence IC train -0.071, test -0.100. Best scanned confidence budget 0 (train IC -0.045, test -0.049, still negative). Above break-even vs at/below: 0.356% vs -0.155%, but paired weekly edge -0.066 pp (t -0.10, p 0.919, 35 weeks). Only 35 weeks have both groups.

**Interpretation.** Confidence as currently constructed does not provide reliable positive OOS EV. The simple bucket view is non-monotonic and the paired edge is null. Setting confidence budget to 0 would be a major semantic/product change (removes empirical probability signal) and should not be auto-applied from 2y evidence alone. **Inconclusive; redesign candidate, not a direct constant tweak.**

### 5.7 Live classification cutoffs (MTF)

Live test score distribution: p10 20.8, p25 26.7, p50 35.7, p75 45.0, p90 52.3, p99 63.8, max 75.4. Share ≥85 = 0%, ≥72 = 0.08%, ≥55 = 6.48%, ≥40 = 37.86%.

Current cutoffs on held-out test: STRONG_BUY ≥85 not testable (n=0); BUY ≥72 Δ +1.15 pp but n=4, p 0.65; WATCHLIST ≥55 Δ -0.20 pp p 0.51; NEUTRAL ≥40 Δ -0.088 pp p 0.67. Train-best cutoff ≥45 gives held-out Δ -0.216 pp (p 0.327, q 0.763).

**Interpretation.** Current high cutoffs are mostly unreachable in live MTF. No cutoff has positive q-significant OOS EV. Lowering cutoffs would increase label count but not create edge. **Do not apply cutoff retune.** The real issue is score/ceiling calibration, not cutoff math.

### 5.8 Threshold sweeps (daily walk-forward)

All sweeps report train-selected candidate and its OOS result; q-values are BH-adjusted within family.

| Gate | Current | Current OOS ΔEV pp | p | q | Train-best | Train-best OOS ΔEV | p | q | Verdict |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| Pullback volume > x & up close | 1.5 | -0.23 | 0.383 | 0.520 | 1.1 | -0.18 | 0.255 | 0.520 | Do not apply |
| Breakout volume > x | 1.5 | +0.35 | 0.049 | 0.136 | 1.0 | +0.22 | 0.201 | 0.247 | Inconclusive |
| ADX ≥ x & +DI>-DI (all) | 25 | -0.08 | 0.472 | 0.888 | 27.5 | -0.07 | 0.549 | 0.888 | Do not apply |
| ADX in uptrend (close>SMA50) | 25 | +0.07 | 0.524 | 0.852 | 30 | +0.02 | 0.833 | 0.887 | Do not apply |
| Mansfield RS > x | 0 | -0.04 | 0.631 | 0.958 | 17.5 | -0.23 | 0.094 | 0.772 | Do not apply |

**Interpretation.** No threshold has a BH-significant positive OOS effect. Breakout volume has raw p<0.05 but q=0.136 and train-selected best does not confirm; treat as hypothesis only.

### 5.9 Pullback depth / RSI / support (within active pullbacks, OOS)

Depth (OOS, pullbacks only):

| Depth | n | Net EV % | Win |
|---|---:|---:|---:|
| 4-5% | 2,806 | -0.130 | 44.7% |
| 5-6% | 2,307 | +0.000 | 46.0% |
| 6-8% | 3,288 | -0.243 | 42.4% |
| 8-10% | 1,849 | -0.293 | 40.5% |
| 10-12.5% | 1,050 | -0.059 | 42.4% |
| 12.5-15% | 485 | -0.786 | 33.2% |
| 15-20% | 333 | -0.983 | 31.8% |
| 20-25% | 56 | -1.396 | 25.0% |

Best train-searched band 8–25% (n 5589, train spread 0.043 pp) gave OOS Δ 0.170 pp (p 0.142). Configured 5–15% ranked 22/41 in train search, train spread -0.095 pp. RSI shows monotonic improvement up to ~60-70 in OOS but sample thins; support confluence 0-3 has tiny differences and 3 is rare (n 87).

**Interpretation.** Very deep pullbacks (>12.5%) look bad, but the current 5–15% "ideal" band is not strongly supported either. Evidence is mixed and likely context-dependent. **Inconclusive; do not retune without a richer pullback model.**

### 5.10 Breakout freshness / extension

OOS, base = close above prior 20D Donchian, extension ≤1.5 ATR, not pullback:

| Bars since breakout | n | Net EV % | Win |
|---|---:|---:|---:|
| 1 | 1,717 | -0.587 | 40.0% |
| 2 | 552 | -0.597 | 40.2% |
| 3 | 168 | -0.310 | 42.3% |
| 4 | 57 | 0.020 | 47.4% |
| 5 | 19 | 0.355 | 42.1% |
| 6+ | 5 | -1.721 | 20.0% |

≤2 vs 3: train Δ +0.098 pp (p 0.707), OOS Δ -0.346 pp (p 0.265). 1 vs 2: train Δ -0.027 pp (p 0.904), OOS Δ +0.071 pp (p 0.727). Extension 1.25-1.5 ATR has small n=75 and positive EV but this conflicts with the extension-cap rationale and may be noise.

**Interpretation.** No stable OOS cliff supports changing `breakoutFreshMaxBars`. The current value remains a defensible tradeability/policy choice, not an empirically optimal cutoff. **Do not apply.**

### 5.11 Exit grid

Sampled 18,201 rows (every 4th of 72,802), net of 0.23893%:

| Target ATR | Stop ATR | Horizon | Net EV % | EV/day % | Win | Target hit | Stop hit | Timeout | TopQ EV % |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1.5 | 1.8 | 10 (current) | -0.143 | -0.0143 | 45.0% | 45.0% | 33.4% | 21.6% | -0.256 |
| 2.25 | 3.0 | 20 (best EV) | 0.104 | 0.0052 | 45.9% | 45.9% | 33.0% | 21.2% | -0.005 |
| 2.25 | 2.5 | 20 | 0.072 | 0.0036 | 45.0% | 45.0% | 36.7% | 18.3% | -0.050 |
| 2.25 | 3.0 | 15 | 0.067 | 0.0045 | 39.7% | 39.7% | 28.0% | 32.3% | -0.000 |

**Interpretation.** Current 1.5/1.8/10 is net negative in this sample. Wider target/stop/horizon improves EV in-sample grid, but this is a different trade style (longer holds, larger drawdowns, more timeout risk), was not pre-registered as primary objective, and has no separate OOS fold in this report. It also does not rescue top-quintile score quality. **Inconclusive; candidate for a separate, pre-registered exit study.**

### 5.12 Defects / inconsistencies observed

1. **Regime ceiling mismatch:** `SCORE_CONFIG.regimeAlignment.rs = 8` but `pillarMax.regimeAlignment = 5`; effective max observed 8. Daily effective ceiling 103, not 100. This is a scoring/config correctness defect.
2. **Daily-only path has no Confidence.** Max reachable score ~75; current classification bands above that are unreachable in audit path and nearly unreachable in live MTF (max 75.4).
3. **STRONG_BUY/BUY almost unreachable live.** MTF test: ≥85 0%, ≥72 0.08%. Labels exist but are not calibrated to observed live score distribution.
4. **Cost-path bug in calibration harness (fixed).** Not a production scoring bug; it affected initial study artifacts and is now corrected/documented.

---

## 6. Recommendation register

| ID | Candidate | Evidence | Decision | Rationale |
|---|---|---|---|---|
| R1 | Change pillar budgets to optimizer output | Daily walk-forward unstable; 2026 fold worse; invalid live space | **Do not apply** | Overfit, fold-unstable, excludes Confidence/MTF reality. |
| R2 | Change TF weights D/H/W | No positive test IC; train-best overfits | **Do not apply** | No OOS gain; all tested weights anti-predictive. |
| R3 | Set Confidence budget to 0 | Confidence IC negative; best scanned 0; paired edge null; 2y sample | **Inconclusive** | Evidence weak/negative, but removal is semantic/product change; needs redesign + longer data. |
| R4 | Retune ADX/RS/volume thresholds | BH-adjusted q-values not significant; train-best fails OOS | **Do not apply** | No robust OOS edge. |
| R5 | Change pullback depth/RSI/support bands | Mixed, context-dependent, some monotonicity but no robust train→OOS band win | **Inconclusive** | Needs richer pullback-state model; avoid piecemeal retune. |
| R6 | Change `breakoutFreshMaxBars` | No stable OOS 2→3 cliff; small n at 3+ | **Do not apply** | Keep policy value until stronger evidence. |
| R7 | Change classification cutoffs | Live max 75.4; no q-significant positive cutoff; lower cutoffs add labels without edge | **Do not apply now** | First fix score ceiling/predictive validity; then recalibrate cutoffs. |
| R8 | Change exit to 2.25/3/20 | Better in sampled grid, but different trade style, no pre-registered OOS exit study | **Inconclusive** | Run separate pre-registered exit study with drawdown/capacity constraints. |
| R9 | Fix regime rs/max mismatch (8 vs 5) | Direct code/config inconsistency; observable effective ceiling | **Apply after approval** | Correctness fix, not a performance optimization. Must document score-distribution impact. |
| R10 | Invert or negate score | Negative IC observed | **Do not apply** | Post-hoc inversion is data-mined; would require new hypothesis + clean OOS validation. |

---

## 7. Redesign candidates

These remain hypotheses, not fitted production defaults. D1-D8 are now
implemented and **enabled by default**. No legacy score weight, threshold, cost
or classifier was changed by this implementation.

**Activation:** enabled unless explicitly opted out. Disable with
`StoxRedesignV2.setEnabled(false)` (stored as
`stox_redesign_v2_enabled = "0"`) and reload; re-enable with
`StoxRedesignV2.setEnabled(true)`. When disabled,
`computeCompatEntryScore()` and `relabelDecision()` behave exactly as before.
When enabled, the app attaches `setupQuality`, `tradeEV`, `probability`,
`labels`, `pullback` and `regime` objects to each result and lets `TradeEV`
gate BUY labels. The new objects are diagnostic until a fresh walk-forward
study approves thresholds. The Screener table exposes them as the
**Setup Q / Trade EV / P(target) / Pullback v2 / Exposure** columns; rows saved
before the redesign was enabled show `—` until the next scan. TradeEV pricing is
memoised per completed bar, but the first pass over a large scan still adds
EV-optimizer work per symbol.

### D1. Make the target predict a score-relevant object
- **Problem:** Current score is anti-predictive of fixed-barrier net EV after cost in this sample. Components often behave like trend/quality labels, while the outcome is a short-horizon barrier trade.
- **Candidate:** Define separate targets: (a) 10-day forward return/vol-adjusted return, (b) barrier hit probability, (c) MFE/MAE-adjusted expectancy. Train/calibrate score against the same target the UI implies.
- **Test:** Pre-register target; evaluate OOS IC and calibration curve by score decile.

### D2. Split “setup quality” from “tradability/EV”
- **Problem:** A high-quality trend setup can have poor short-horizon net EV after cost and stop placement.
- **Candidate:** Two explicit outputs: `SetupQuality` (trend/structure) and `TradeEV` (barrier + cost + volatility + spread/slippage). Do not force them into one 0–100 score without a calibrated mapping.
- **Test:** Show both; gate BUY labels on TradeEV, not SetupQuality.

### D3. Rebuild Confidence as calibrated probability, not a bonus pillar
- **Problem:** Confidence IC is negative in MTF; buckets non-monotonic; current pillar can add points without OOS EV.
- **Candidate:** Replace confidence points with a calibrated P(target before stop) / expected R model. Display probability and confidence interval; use it as a gate/multiplier only if calibrated.
- **Test:** Reliability diagram, Brier score, week-clustered OOS calibration.

### D4. De-saturate Pullback and re-specify it
- **Problem:** Pullback mean 9.14/10, 78% at cap; cannot discriminate.
- **Candidate:** Replace binary cap-heavy rules with continuous distance/shape features: distance to VWAP/AVWAP/EMA zone, pullback slope, volume contraction, reclaim quality, and adverse excursion.
- **Test:** OOS IC and monotonicity after de-saturation.

### D5. Regime as exposure/filter, not small additive points
- **Problem:** Regime has small positive univariate signal but current implementation has ceiling bug and limited budget.
- **Candidate:** Model regime as a separate exposure scalar or trade filter (index trend, breadth, volatility regime), calibrated against conditional EV.
- **Test:** Conditional EV by regime state; interaction with setup score.

### D6. Fix score scale and label semantics
- **Problem:** Live max ~75.4; STRONG_BUY/BUY unreachable. Users see labels that imply strength not supported by distribution.
- **Candidate:** Either recalibrate score so 0–100 spans observed live distribution, or relabel bands by percentile/calibrated EV. Also fix regime 8/5 defect.
- **Test:** Label occupancy over rolling OOS window; no unreachable labels except truly rare extremes.

### D7. Cost/slippage-aware exit and entry realism
- **Problem:** Fixed 0.23893% cost ignores spread/impact; current 1.5/1.8/10 is net negative.
- **Candidate:** Add spread/liquidity model, gap-aware entry, and pre-registered exit study. Evaluate EV, drawdown, time-in-trade, and capacity.
- **Test:** Walk-forward by year and by liquidity bucket.

### D8. Data upgrades before next calibration
- **Problem:** Survivorship and 2y hourly cap limit confidence.
- **Candidate:** Acquire point-in-time index membership, longer intraday history or broker historical bars, and corporate-action/audit trail. Add midcap out-of-universe test.
- **Test:** Repeat protocol unchanged; compare whether conclusions survive.

### Implementation status

| ID | Implemented as | Status / caveat |
|---|---|---|
| D1 | `StoxRedesignV2.forwardTargets()` / `historicalTargetProfile()` | Gap-aware barrier, 10d forward and vol-adjusted return, MFE/MAE, expectancy-R. Targets are explicit. The purged walk-forward test in §11 finds **no target the current score predicts**; these primitives must not drive BUY labels yet. |
| D2 | `StoxRedesignV2.assess()` and `computeCompatEntryScore()` attachment | Returns separate `setupQuality` and `tradeEV`; when enabled, BUY labels require a qualified TradeEV and are never upgraded from a non-Buy setup. |
| D3 | `fitProbabilityCalibration()` (weighted isotonic), `predictCalibration()`, Wilson interval, Brier/reliability | Replaces confidence points with a probability/expected-R display candidate. Needs a pre-registered OOS reliability study before use as a gate. |
| D4 | `pullbackFeatures()` | Continuous VWAP/EMA distance, slope, volume contraction, reclaim and adverse-excursion features. Weighted composite is explicitly marked uncalibrated. |
| D5 | `regimeExposure()` / `applyExposure()` / `conditionalEVByRegime()` | Separate exposure scalar and filter; no additive regime points. Conditional-EV helper exists for walk-forward rows. |
| D6 | `fitScoreDistribution()` / `classifyPercentile()` / `labelOccupancy()` plus TradeEV labels | Makes percentile bands reachable and supports EV-based labels. `regimeAlignment.rs = 8` vs cap `5` remains intentionally unchanged (R9 excluded). |
| D7 | `costModel()` / `gapAwareEntry()` / `capacityEstimate()` / `tradePathMetrics()` plus `docs/EXIT_STUDY_PROTOCOL.md` | Explicit spread/impact inputs, gap rejection, capacity and drawdown/time metrics, and a pre-registered decision rule. The current exit multiple was not changed. |
| D8 | `tools/calibration/data-sources.cjs`, `audit-data.cjs`, `universe-midcap.cjs` | Reports point-in-time membership gaps, hourly span, corporate-action flags and midcap readiness. Real membership/intraday files must still be supplied. |

Status: implemented and enabled by default; the candidate thresholds are still
not validated as a production scoring change and can be opted out.
`node tools/calibration/test-redesign.cjs` exercises the D1-D7 contracts on
cached NSE data; `node tools/calibration/audit-data.cjs` writes the D8 report.
D8 still cannot remove survivorship bias without a point-in-time membership
file, and it does not fabricate one.

---

## 8. Reproduction

```powershell
# From repo root
node tools/calibration/fetch-data.cjs
node tools/calibration/run-parallel.cjs 4 build-rows.cjs --step=1
node tools/calibration/analyze-rows.cjs
node tools/calibration/run-parallel.cjs 4 build-mtf.cjs --step=3
node tools/calibration/merge-mtf.cjs
node tools/calibration/analyze-mtf.cjs
node tools/calibration/analyze-exits.cjs --sample=4
node tools/calibration/report-data.cjs
node tools/calibration/test-redesign.cjs
node tools/calibration/audit-data.cjs --sample=20
```

Artifacts: `tools/calibration/out/analysis-rows.json`, `analysis-mtf.json`, `analysis-exits.json`, `report-tables-net.md`, `cost-applied.json`, `data-audit.json`, `data-audit.md`, `rows-analysis-net.log`, `mtf-analysis-net.log`, `exits-analysis-net.log`.

## 9. Bottom line

The current Entry Score, as measured against the app’s own 10-day ATR barrier audit path on 5y NSE large caps, is **not positively predictive of net EV** out of sample. The evidence does **not** support applying any scanned threshold/weight/cutoff change. The only immediate defensible change is a correctness fix for the regime ceiling mismatch (after approval), followed by a redesign that targets calibrated tradability/EV rather than post-hoc threshold tuning.
---

## 10. Independent 194-name daily re-test (2026-12-06)

A second, independent daily sample was built from the local `history/` folder
(200 NSE stocks + `_NSEI`), which is **not** the Yahoo cache used above. The
purpose was to answer two questions the 60-large-cap study could not:

1. Does the production Entry Score rank realized net EV on a **broader**
   (large + mid cap) universe?
2. Can the EV engine or its parameters be **tuned** to select positive-EV
   trades out of sample?

Everything below is harness-only. **No production scoring constant,
threshold, plan or budget was changed.**

### 10.1 Data and folds

| Item | Value |
|---|---|
| Source | `history/*.json` (201 files: 200 stocks + `_NSEI`) |
| Span | 2023-09-11 to 2026-09-11 |
| Usable symbols | **194** (>=300 daily bars; 6 late listings skipped) |
| Scored rows | **90,154** bars (260-bar warm-up; first scored bar 2024-10-04) |
| Train | `date <= 2025-08-31`: 42,248 rows, 188 symbols |
| Test | `date >= 2025-09-01`: 47,906 rows, 194 symbols |
| Outcome | production barrier path: next-open entry, target 1.5xATR%, stop clamp(1.8xATR%,1.5,6), h=10, cost 0.23893%, win = tP>=0.5 |
| Inference | ISO-week clustered SE |

Converted read-only into `tools/calibration/.cache-history/` by
`prep-history-cache.cjs`; rows built with
`run-parallel.cjs 4 build-rows.cjs --outPrefix=rowsH` (resumed as `rowsHM`,
`rowsHN`). Limitations are unchanged and material: current-membership
survivorship bias, no point-in-time index membership, no F&O context, daily
only (no hourly/MTF on these 200 names), and overlapping 10-day outcomes.

### 10.2 The score is not positively predictive OOS

| Metric | Train | Test |
|---|---:|---:|
| Realized net EV / trade | -0.5395% | **-0.3257%** |
| Win rate | 40.18% | 42.85% |
| Week-clustered SE | 0.2929 | 0.2107 |
| Spearman IC(score, net EV) | -0.0250 | **-0.0182** |
| Score Q5-Q1 spread | -0.4358 pp | **-0.2049 pp** |

Test-score bands (higher score is worse, not better):

| Score band | n | Net EV | Win |
|---|---:|---:|---:|
| 0-10 | 97 | +0.124% | 47.4% |
| 10-20 | 5,284 | +0.057% | 46.3% |
| 20-30 | 12,913 | -0.370% | 42.4% |
| 30-40 | 12,717 | -0.453% | 41.6% |
| 40-50 | 15,062 | -0.310% | 43.0% |
| 50-60 | 1,807 | -0.368% | 43.7% |

The two positive buckets (score < 20) are not significant (t ~ 0.2) and are
the *opposite* of a Buy filter. Every `score >= 25` sweep loses more than the
unfiltered test mean; `score >= 55` is -0.403%.

### 10.3 A 25-feature EV model does not generalize

Train-fitted ridge on 25 score/indicator features:

| Model | Train IC | Test IC | Test top-decile EV |
|---|---:|---:|---:|
| Full 25-feature model | 0.0914 | **0.0088** | -0.3695% |
| Score only (contrarian sign) | 0.0250 | 0.0182 | +0.0781% |

With thresholds *chosen on the test set* (optimistic), the best bucket is
`pred >= 0` at -0.3093% (n=2,818); `pred >= 0.25` is -0.4939%. The only
near-breakeven combination is `score >= 40 AND pred >= 0` at **-0.0304%**
(n=283) -- still negative and too small to trust.

Pillar diagnostics confirm the score cannot be repaired by reweighting:

| Pillar | OLS beta (train) | Test IC (univariate) | Test Q5-Q1 |
|---|---:|---:|---:|
| range | -0.597 | -0.0295 | -0.196 |
| trend | -0.320 | -0.0071 | -0.095 |
| pull | -0.005 | -0.0149 | -0.280 |
| swing | +0.165 | **-0.0213** | -0.400 |
| break | -0.250 | -0.0051 | -0.259 |
| regime | +0.004 | +0.0247 | +0.006 |

Only `regime` is positive OOS, and only marginally. The OLS-favoured `swing`
is negative univariately OOS, so the apparent budget shift is collinearity,
not signal. **No pillar reweighting is supported.**

Conditions that improve *relative* EV but never reach positive: Mansfield
RS > 0 (-0.230% vs -0.439%, diff +0.209 pp) and steady 1M/3M/6M/1Y positive
(-0.159% vs -0.355%). Conditions that make EV worse OOS: ER(10) >= 0.40
(-0.435% vs -0.266%), RSI oversold (-0.398% vs -0.288%), bullish candle
(-0.375% vs -0.284%).

By calendar year: 2024 -0.936% (n=11,228), 2025 -0.273% (n=46,974),
2026 -0.472% (n=31,952). **Every year is negative.**

### 10.4 Tuning the EV engine: cold vs warm vs retuned

**Cold start (783 sampled bars).** All 783 bars classified `NEGATIVE_EV`,
`tradeable = 0`. Predicted `netEV` ranged -2.33% to **-0.026%** -- it can
never be non-negative. Pooled rank IC looked positive (+0.107), but split by
period it was **+0.179 train and -0.129 test** (sign flip). Level calibration
had R^2 ~ 0.007 in both halves.

**Warm calibration (train window only).** `calibrateFromHistory()` was run on
<=2025-08-31 for 64 symbols, producing 2,000 prediction rows. The engine's own
`retuneTuning()` wanted `evPriorStdPct = 1.0` (grid maximum) and
`haircutCoef ~ 0.07`, driven by a **negative signal slope (-0.31)**. That is a
boundary-degenerate fit, not a tuning direction.

**Paired test (24 symbols, 144 untouched test bars):**

| Arm | netEV mean | netEV max | >=0 | rank IC | codes |
|---|---:|---:|---:|---:|---|
| Default | -0.646% | -0.193% | 0 | **+0.113** | 100% NEGATIVE_EV |
| Retuned (tau 0.4, haircut 0, b1 1.034) | -0.423% | +0.070% | 1 | **+0.007** | 143 NEG / 1 WATCH |

Retuning raises the EV *level* by ~0.22 pp but **destroys the ranking**
(IC +0.113 -> +0.007) and the single name it upgrades to WATCH realizes
**-6.24%**. More optimistic EV is not better EV. Not applied.

**Plan geometry pilot** (288 target/stop/horizon combinations, same 194 names,
two walk-forward folds): all 288 plans have negative pooled OOS EV. The best
full-sample plan `3xATR / 3xATR / h20` is +0.074% in-sample but **-0.241%
pooled OOS**. The current `1.5 / 1.8 / 10` is -0.348% OOS. Wider barriers
reduce the bleed but do not create an OOS edge.

### 10.5 Verdict

- **Score:** anti-predictive OOS on this broader sample (IC -0.018, Q5-Q1
  -0.205 pp), consistent with the 5-year study.
- **EV engine:** can rank weakly in one period but the sign is unstable, and
  it cannot produce a non-negative netEV even when warmed.
- **Tuning:** every tested lever (score threshold, fitted EV model, pillar
  reweighting, plan geometry, `evPriorStdPct`, `haircutCoef`) either does
  nothing or makes OOS worse. **No parameter change is applied.**
- The current conservative gate is doing the correct thing: the base trade
  loses money after cost in 2024, 2025 and 2026, so refusing to trade is the
  only evidence-supported behaviour.

The productive next step is the pre-registered **score/target redesign (D1)**
with purged walk-forward validation, using this 194-name set as a locked
holdout -- not further EV threshold tuning.

### 10.6 Reproduction

```powershell
node tools/calibration/prep-history-cache.cjs
$env:STOX_CALIBRATION_CACHE = (Resolve-Path 'tools/calibration/.cache-history').Path
node tools/calibration/run-parallel.cjs 4 build-rows.cjs --outPrefix=rowsH
node tools/calibration/analyze-rows-history.cjs rowsH,rowsHM,rowsHN
node tools/calibration/gate-history.cjs --prefixes=rowsH,rowsHM,rowsHN --every=50 --maxPerSym=6
node tools/calibration/analyze-gate-history.cjs
node tools/calibration/warm-calibrate.cjs --stride=3 --cap=60 --maxSamples=1000
node tools/calibration/warm-gate-tune.cjs --stride=8 --limit=24 --testPerSym=6
```

Artifacts: `out/analysis-rows-history.json`, `out/analysis-gate-history.json`,
`out/warm-calibration.json`, `out/warm-gate-tune.json`,
`out/pilot-history.json`.


---

## 11. D1 target/label redesign - purged walk-forward (2026-12-06)

**Status:** complete. **No production label, score, threshold or gate was changed.**
This closes the next step named in section 10.5.

**Question.** D1 hypothesised that the Entry Score might predict a different
object than fixed-barrier net EV (quality / forward return / barrier
probability), and that calibrating the score against the *right* target would
restore an out-of-sample edge. This section tests that hypothesis directly on
the locked 194-name `history/` holdout.

### 11.1 Labels built

`tools/calibration/d1-labels.cjs` re-ran the production
`StoxRedesignV2.forwardTargets()` on every already-scored bar (same next-open
entry, same ATR geometry, gap-aware, stop-first on a same-bar tie). It does not
re-score and does not touch `src/` or `dist/`.

| Label | Definition |
|---|---|
| `yNet` | net barrier return, % (current objective) |
| `yFwd` | 10-day forward close return from entry, % |
| `yVolAdj` | `yFwd / ATR%` |
| `yExpR` | `yNet / stop%` (expectancy in stop units) |
| `yMfeR` / `yMaeR` | max favourable / adverse excursion in stop units |
| `yHit` | 1 if target touched before stop, else 0 |

Coverage: **90,154 bars, 194 symbols, 2024-10-04..2026-08-28**. Sanity check:
`yNet` vs the existing production `ev` has Pearson **0.997** (mean absolute
difference 0.044 pp, from same-bar tie handling), so the new labels describe the
same trade, not a parallel one.

Unconditional pooled OOS means (week-clustered): `yNet` **-0.123%** (t -0.65),
`yFwd` **+0.611%** (t 1.86), `yVolAdj` +0.153 (t 1.39), `yExpR` -0.042
(t -1.08), `yHit` **0.437**. The 10-day forward drift is positive, but the
barrier plan converts it to roughly break-even after cost.

### 11.2 Pre-registered design

Declared before the run, in `d1-walkforward.cjs`:

| Element | Value |
|---|---|
| Folds | 5 expanding-window OOS blocks (2025Q2, 2025Q3, 2025Q4, 2026Q1, 2026Q2-Q3) |
| Train | all rows `<= testStart - 21 calendar days` |
| Purge | 21 calendar days, wider than the 10-trading-day label horizon, so no training label window overlaps test |
| Primary | pooled OOS **within-week** rank IC of the score against each target |
| Decision | compatible only if IC > 0, week-clustered 95% CI excludes 0, and >= 4/5 folds positive; BH-FDR across the 7-target family |

Fold sizes: train 20,628 -> 67,453 rows; test 11,468 -> 20,385 rows per block.

### 11.3 The production score has no cross-sectional edge on any target

Pooled OOS, 67,270 test rows, 74 weeks:

| Target | IC | t | +weeks | +folds | Q5-Q1 | Q t | p | q(BH) | compatible |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| yNet (current) | -0.0034 | -0.26 | 47% | 2/5 | -0.278 | -1.89 | 0.79 | 0.92 | no |
| yFwd | -0.0056 | -0.37 | 53% | 2/5 | -0.536 | -2.36 | 0.71 | 0.92 | no |
| yVolAdj | -0.0055 | -0.37 | 53% | 1/5 | -0.146 | -1.85 | 0.71 | 0.92 | no |
| yExpR | -0.0081 | -0.61 | 46% | 1/5 | -0.058 | -1.89 | 0.54 | 0.92 | no |
| yMfeR | -0.0022 | -0.17 | 53% | 2/5 | -0.029 | -1.59 | 0.86 | 0.92 | no |
| yMaeR | -0.0257 | -2.12 | 42% | 1/5 | -0.029 | -1.78 | 0.03 | 0.24 | no |
| yHit | +0.0011 | +0.10 | 50% | 2/5 | -0.022 | -1.39 | 0.92 | 0.92 | no |

**No target is score-compatible.** The only nominally significant row is
`yMaeR` (higher score -> slightly deeper adverse excursion), which is the wrong
direction for a Buy score and does not survive BH. Fold ICs change sign: for
`yNet`, F1 -0.079 (t -2.49), F3 +0.074 (t 2.98), F5 -0.025.

### 11.4 The calibration curve is a between-week artifact

A pooled score-decile curve slopes down monotonically for *every* target
(e.g. `yHit`: 46.1% in decile 1 vs 42.1% in decile 10; monotonicity -0.83).
This is not stock selection. Decomposing pooled rank correlation into within-
and between-week components:

| Target | Pooled | Within-week | Between-week |
|---|---:|---:|---:|
| yNet | -0.026 | **-0.007** | -0.259 |
| yFwd | -0.030 | **-0.003** | -0.318 |
| yVolAdj | -0.027 | +0.003 | -0.295 |
| yHit | -0.019 | +0.006 | -0.320 |
| yExpR | -0.025 | -0.007 | -0.256 |
| yMfeR | -0.020 | +0.003 | -0.340 |

A screener ranks stocks *within a week*, so only the within-week component is
tradeable: it is **zero for every target**. The apparent monotone decile curve
comes from weeks when the whole universe scores high tending to be followed by
lower returns (74 weeks, overlapping 10-day labels, so effective n is much
smaller). That is a market-timing artifact with the wrong sign for a Buy
screener, not an edge. **This also corrects the interpretation of the pooled
score bands in section 10.2:** those bands conflate regime with selection.

### 11.5 Fitted models do not repair it

Pooled OOS IC, score-only calibration vs 25-feature ridge (all fitted on the
expanding train window, purged):

| Target | Score-only | 25-feature ridge |
|---|---:|---:|
| yNet | +0.0004 | -0.0166 |
| yFwd | +0.0037 | -0.0210 |
| yVolAdj | +0.0030 | -0.0205 |
| yExpR | +0.0053 | -0.0508 |
| yMfeR | +0.0025 | -0.0128 |
| yMaeR | +0.0191 | +0.0104 |
| yHit | -0.0207 | -0.0078 (AUC 0.493) |

The ridge model is *worse* than the score alone, and the `yHit` model has
AUC 0.493 (base rate 0.430, constant-predictor Brier 0.245). There is no
recoverable linear signal in the pillar/indicator block.

Purge sensitivity: re-running with 10, 21 and 30 calendar-day embargoes leaves
every fitted-model IC within 0.001 of the table above and flips only the
near-zero `yMaeR` score-only sign. The conclusion is not an artifact of the
embargo length.

### 11.6 A raw-feature rebuild does not help either

Exploratory probe (`d1-rebuild-probe.cjs`), same folds and purge, using only raw
price/indicator features and **excluding the score, pillars and confidence**:

| Target | IC | t | +folds |
|---|---:|---:|---:|
| yNet | -0.0026 | -0.30 | 2/5 |
| yFwd | -0.0079 | -0.90 | 1/5 |
| yVolAdj | -0.0126 | -1.46 | 1/5 |
| yExpR | -0.0232 | -2.63 | 1/5 |
| yHit | -0.0049 | -0.67 | 2/5 (AUC 0.497) |

The best univariate raw features against `yNet` are weak and none survives BH
at 5%: `indexDowntrend` +0.129 (t 2.19, only 2/5 folds positive),
`atrPct` +0.063 (t 2.12, 4/5), `pullbackDepth` +0.039 (3/5), `bbWidth` +0.039
(4/5), `roc5` -0.035 (1/5), `inPullback` +0.029 (4/5), `ret1Y` +0.029 (4/5),
`adxL` +0.020 (4/5); minimum q = 0.096. The multivariate model that should
combine them still produces IC -0.003 for `yNet`.

### 11.7 Per-fold base rate (why "roughly break-even" is not an edge)

| Fold | Test window | yNet | t | yFwd | yHit |
|---|---|---:|---:|---:|---:|
| F1 | 2025-04..06 | +0.497 | 0.95 | +2.236 | 47.5% |
| F2 | 2025-07..09 | -0.277 | -0.80 | +0.129 | 42.4% |
| F3 | 2025-10..12 | -0.003 | -0.01 | +0.344 | 46.9% |
| F4 | 2026-01..03 | -0.966 | -1.82 | -0.323 | 38.5% |
| F5 | 2026-04..08 | +0.226 | 0.59 | +0.983 | 45.3% |

Two positive folds, three negative/near-zero; none significant. The positive
forward drift does not translate into a stable positive barrier EV.

### 11.8 Verdict

- **D1's relabelling hypothesis is falsified on this holdout.** The score does
  not positively predict barrier EV, forward return, vol-adjusted return,
  expectancy, MFE, MAE, or barrier probability. It has no within-week IC against
  *any* target.
- **Changing the displayed/optimised target would be cosmetic.** A
  score-calibrated P(target) or expectancy display would be fitted to a
  predictor with zero cross-sectional information.
- The production D1 primitives (`forwardTargets`,
  `historicalTargetProfile`) remain correct measurement tools, but they should
  not drive BUY labels or TradeEV until a predictor passes the same purged
  walk-forward test.
- The current conservative TradeEV gate is still the correct behaviour: in this
  walk-forward window the base trade is approximately break-even after cost,
  and nothing in the score identifies the better subset.
- **No production change is applied.** A target-first score would need to be
  rebuilt from new features; the existing raw-feature block does not contain a
  linear edge. The more promising levers are D7 (execution/geometry) and D8
  (point-in-time data), not another transform of the current score.

### 11.9 Reproduction

```powershell
node tools/calibration/d1-labels.cjs rowsH,rowsHM,rowsHN
node tools/calibration/d1-walkforward.cjs --purge=21
node tools/calibration/d1-rebuild-probe.cjs --purge=21
```

Artifacts: `out/d1-labels.jsonl`, `out/d1-labels-manifest.json`,
`out/d1-walkforward.json`, `out/d1-walkforward-p10.json`,
`out/d1-walkforward-p30.json`, `out/d1-rebuild-probe.json`.

---

## 12. Cross-sectional momentum / flow features - purged walk-forward (2026-12-06)

Section 11 falsified every *absolute* per-stock transformation of the existing
inputs. Section 12 tests a genuinely different question: **on a given day, do the
stocks ranked high on X outperform the stocks ranked low on X?** This is
invisible to absolute-feature models and immune to the between-week regime
artefact that inflated the score's pooled decile curve.

### 12.1 What data exists (and what does not)

| Family | Source | Available for a historical backtest? |
|---|---|---|
| Price/volume | `history/` + `.cache-history/` | Yes - 194 names, daily OHLCV, 2023-09-11..2026-09-11 |
| Delivery / FII / DII flows | none on disk | **No** |
| F&O open interest | FYERS live only (`FyersAdapter.fetchCandlesWithOi`) | **No history on disk**; must be exported (SS12.8) |
| Point-in-time Nifty membership | none | **No** (survivor universe) |

So the executable feature set here is **cross-sectional momentum plus
OHLCV-derived volume/flow proxies**. The volume features are *not* institutional
flow data; they proxy accumulation/distribution from price and volume only.

### 12.2 Pre-registered design

- Universe: the same 194 NSE names / 90,154 scored bars as SS11.
- Folds and 21-day purge: identical to SS11 (F1 2025Q2 ... F5 2026 Apr-Aug).
- Each raw feature is converted to a **within-date percentile rank** across the
  full 194-name panel (all names with a bar that date), so the predictor is
  "where does this stock sit among its peers today", in [0,1]. Dates with fewer
  than 30 finite peers produce null, never a fabricated rank.
- Headline estimator: **per-date cross-sectional rank IC**, averaged over dates;
  SE clustered by ISO week (labels overlap 10 trading days). The weekly
  estimator from SS11 is reported alongside for parity.
- Primary hypothesis (declared before results): **`xs_mom252_21`** = 12-month
  return skipping the most recent month (Jegadeesh-Titman) positively predicts
  `yNet`.
- Pass bar: daily IC > 0, week-clustered t >= 2, >= 4/5 folds with IC > 0,
  BH-FDR q < 0.10 across the 15-feature family vs `yNet`.
- No production change is implied by a pass; it only earns a further
  out-of-sample extension.

Panel breadth: 475 dates, median 194 names/date (min 183), so ranking is never
thin.

### 12.3 The result: long-horizon momentum is the only survivor

Pooled OOS, daily cross-sectional IC (production score re-scored on the **same
rows and same estimator** for a like-for-like comparison):

| Target | score IC | t | `xs_mom252_21` IC | t | Q5-Q1 (pp/10d) | Q t | 15-feature ridge IC | t |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| yNet (app objective) | 0.0147 | 1.19 | **0.0375** | **3.09** | **+0.453** | **3.36** | 0.0099 | 0.61 |
| yFwd (10d return) | 0.0121 | 0.84 | **0.0534** | **3.79** | **+0.777** | **3.69** | 0.0149 | 1.17 |
| yHit (P target first) | 0.0184 | 1.62 | 0.0232 | 2.27 | +0.034 | 2.51 | 0.0288 | 2.61 |
| yExpR (EV / stop) | 0.0117 | 0.92 | **0.0639** | **5.50** | +0.104 | 3.90 | -0.0219 | -1.29 |
| yVolAdj (fwd / ATR) | 0.0123 | 0.85 | **0.0535** | **3.80** | +0.295 | 3.92 | 0.0135 | 1.08 |

Weekly IC for the primary vs `yNet` is 0.0368 (t 3.09), essentially identical to
the daily IC. **This is not a between-week artefact** - the opposite of the
score's decile curve in SS11.

Full univariate scan vs `yNet` (BH q within the 15-feature family):

| Feature | IC | t | q | Feature | IC | t | q |
|---|---:|---:|---:|---|---:|---:|---:|
| **mom252_21** | **0.0375** | **3.09** | **0.030** | volSurge | 0.0082 | 1.11 | 0.78 |
| amihud20 | 0.0225 | 1.57 | 0.58 | turnoverTrend | 0.0081 | 0.70 | 0.78 |
| dist52wHigh | 0.0178 | 0.93 | 0.78 | mom21 | 0.0080 | 0.56 | 0.78 |
| cmf20 | 0.0152 | 1.43 | 0.58 | momConsistency | 0.0058 | 0.42 | 0.78 |
| mfi14 | 0.0147 | 1.50 | 0.58 | momAccel | 0.0050 | 0.43 | 0.78 |
| residMom63 | 0.0144 | 0.87 | 0.78 | obvSlope63 | 0.0050 | 0.43 | 0.78 |
| mom63 | 0.0093 | 0.54 | 0.78 | upVolShare63 | -0.0020 | -0.16 | 0.87 |
|  |  |  |  | mom126 | -0.0038 | -0.25 | 0.86 |

Only `xs_mom252_21` survives. Short-horizon momentum (1M/3M/6M) is flat, and
every volume/flow proxy is insignificant after correction. The 15-feature ridge
**underperforms the single 12-1 feature** - the classic dilution of one good
signal by fourteen noisy ones - so a simple single-feature tilt is indicated,
not a fitted model.

Fold stability (daily IC of `xs_mom252_21`, all 5 folds, no fitting):

| Fold | yNet | yFwd | yHit |
|---|---:|---:|---:|
| F1 2025Q2 | +0.0254 | +0.0404 | -0.0105 |
| F2 2025Q3 | +0.0122 | +0.0441 | +0.0075 |
| F3 2025Q4 | +0.0646 | +0.0699 | +0.0540 |
| F4 2026Q1 | +0.0521 | +0.0719 | +0.0368 |
| F5 2026 Apr-Aug | +0.0357 | +0.0464 | +0.0263 |
| positive folds | **5/5** | **5/5** | 4/5 |

Purge 10/21/30 days leaves the univariate result identical (0.0375 / t 3.09),
because it uses no training data; purge only affects the fitted model, which
already fails.

### 12.4 Robustness

- **Corporate actions.** Raw closes are unadjusted, so splits/bonuses can corrupt
  12-1. Only **10 / 67,270** OOS rows (0.01%, one symbol, BSE.NS) fall outside a
  sane [-70%, +250%] band. Excluding them moves the yNet IC from 0.0375 to
  0.0377 (t 3.10). Not a driver.
- **Size / volatility / short-term controls.** Per-date cross-sectional OLS of
  `yNet` on standardized [mom252_21, atrPct, amihud20, mom21, mom63] (353 days):
  momentum beta **0.0336 (t 2.55)**, illiquidity 0.0232 (t 2.23), ATR 0.0038
  (t 0.22), mom21 0.0128 (t 1.07), mom63 0.0012 (t 0.07). Momentum is
  incremental to volatility, liquidity and short-term reversal.
- **Liquidity terciles.** yNet IC: liquid 0.046, mid 0.019, illiquid 0.044;
  yFwd: 0.059 / 0.017 / 0.073. It is **not** an illiquidity artefact.
- **Long-only reality check.** Top-quintile mean per 10 days vs universe:
  yNet **-0.004% (t -0.02)** vs -0.185%; yFwd **+0.819% (t 2.33)** vs +0.478%.
  Momentum lifts the top bucket from a losing universe to roughly flat on the
  app's barrier geometry - real ranking information, but **not** a standalone
  positive-EV long-only trade in this window.

### 12.5 Interpretation and limits

- The effect is the well-known 12-1 momentum factor. Finding it is confirmation
  that the harness works, not a novel edge; the open question is whether it is
  strong enough, and stable enough, to act on.
- **Survivorship bias is the main threat.** The universe is 194 names that still
  exist in 2026; momentum is especially flattered by dropping delisted losers.
  The true forward edge is smaller than measured.
- No point-in-time index membership, no F&O, no delivery/flows, one market,
  ~1.4 years of OOS (100 weeks). Treat magnitudes, not just signs, as upper
  bounds.
- On the app's own barrier geometry a top-quintile long-only book nets ~0, so
  the honest use is a **relative ranker / avoidance filter**, not a BUY gate.

### 12.6 Verdict

- **`xs_mom252_21` clears the pre-registered bar** vs `yNet`: IC 0.0375,
  t 3.09, 5/5 folds, BH q 0.030. It is the first predictor in this study to do
  so. It also clears on `yFwd` (IC 0.0534, t 3.79, q 0.002) and `yExpR`.
- **Short-horizon momentum and all OHLCV flow proxies fail.** Do not add them.
- **The fitted multi-feature model fails**; if momentum is used, use the single
  ranked feature, not a ridge.
- **No engine or calibration change is applied.** The app-layer score tilt is
  now wired (SS12.9, explicit user approval) but the production engines,
  pillar weights and calibration harness are untouched. The data still cannot
  support a clean production claim (survivorship, no point-in-time membership).
- Candidate next steps, in order of evidence value:
  1. Watch the wired tilt live and compare against a clean-universe re-run.
  2. Backfill F&O OI via SS12.8, then re-run this exact protocol with OI/basis
     features added to the family.
  3. Rebuild the universe with delisted names / point-in-time membership before
     treating the tilt magnitude as production-grade.

### 12.7 Reproduction

```powershell
$env:STOX_CALIBRATION_CACHE = "$PWD\tools\calibration\.cache-history"
node tools/calibration/d1-xs-features.cjs
node tools/calibration/d1-xs-walkforward.cjs --purge=21
node tools/calibration/d1-xs-robustness.cjs
```

Artifacts: `out/d1-xs-labels.jsonl` (165 MB), `out/d1-xs-features-manifest.json`,
`out/d1-xs-walkforward.json`, `out/d1-xs-walkforward-p10.json`,
`out/d1-xs-walkforward-p30.json`, `out/d1-xs-robustness.json`.

### 12.8 F&O open-interest history (FYERS export path)

The app fetches F&O context live from FYERS (server-side OAuth session; no
history persisted). To test OI features in the backtest, capture point-in-time
continuous-futures OI from a connected browser session:

1. Open the StoX app with FYERS connected, open the console, paste
   `tools/calibration/export-fyers-fno-console.js`.
2. It calls `FyersAdapter.fetchCandlesWithOi(sym, "1d", "1y", {contFlag:true})`
   for the 194-name universe, checkpoints to `localStorage`, and downloads
   `fno-oi-YYYY-MM-DD.json`. It is sequential, retried and resumable; a full pull
   may exceed a Standard plan, so `CFG.from`/`CFG.to` split it into batches.
3. Ingest offline:

   ```powershell
   node tools/calibration/ingest-fno-oi.cjs fno-oi-YYYY-MM-DD.json
   ```

   This validates (sorted, de-duped, no future bars, OI only on real candle
   dates - never forward-filled), writes `tools/calibration/.cache-fno/` and a
   coverage manifest.

Once present, F&O features (OI change, price-OI quadrant, futures basis,
rollover) plug into the same `d1-xs-features.cjs` -> `d1-xs-walkforward.cjs`
pipeline as additional columns in the family.

### 12.9 Momentum tilt wired into the app score (on by default, opt-out)

The SS12 result is applied as a **default-on, opt-out** tilt. It is the only
place the app shifts the displayed/ranked score for momentum; the engines,
pillar weights, thresholds and calibration harness are untouched.

- It computes `momentum121` = close[n-22]/close[n-253]-1 (12 months skipping the
  most recent 21 bars) on completed daily bars, maps the raw value to a peer
  percentile with the **frozen OOS CDF from SS12** (20 quantile knots), and
  derives `points = (2*pct - 1) * 5`, in [-5, +5].
- `computeCompatEntryScore` (the canonical app scoring path used by the
  screener, chart and watchlist) adds those points to `finalScore`, then calls
  `TechIndicators.reapplyEntryScoreGates` so the spike / index-downtrend hard
  caps and the classification caps are re-applied. The re-gated classification
  drives the badge, and the tilted score drives ranking and score filters.
- `assess()` receives the tilted score **and** the precomputed tilt so it is
  not applied twice. It still exposes `momentum: { raw, pct, points,
  tiltScore }` and a separate `setupQuality`/`tradeEV`.
- It is **on by default**. Opt out with `StoxRedesignV2.setMomentumTilt(false)`
  (localStorage `stox_xs_momentum_tilt = "0"`). With it off, no points are
  added and the score is bit-identical to the pre-tilt engine result.
- The score breakdown shows the tilt as an explicit arithmetic term
  (`... + bonuses ± X momentum = Final`), and the "Redesign v2" block shows the
  raw 12-1 and peer percentile.

The frozen CDF is a fixed reference, **not refit** in the app. The tilt remains
subject to the SS12 survivorship caveat and the absence of point-in-time
membership; the live wiring is an explicit experiment, not a claim of
production-grade alpha.

Contract test: `node tools/calibration/test-redesign.cjs` (33/33 incl.
`MOM_on_by_default`, `MOM_opt_out`, `MOM_tilt_applied`,
`MOM_assess_no_double_apply`, `MOM_gate_respects_hard_cap`).

### 12.10 Momentum does not add information beyond the EV engine (falsified)

The open question after SS12.9 was whether 12-1 momentum should also enter the
**EV model** (not just the score/badge). A read-only harness re-prices the exact
plan the labels use on every one of the 90,154 scored bars and tests whether
momentum predicts the realized outcome *beyond* the engine's prediction. It does
not clear the bar, so **no EV change is applied**.

**Harness design.** `tools/calibration/d1-xs-ev-residual.cjs` loads the
production `EV` engine read-only in the VM and, for each bar, calls
`EV.optimize` with a single fixed plan (h=10, target 1.5xATR, stop 1.8xATR clamp
1.5..6), then `EV._test.windowOutcome`/`outcomeValues` on the **same** plan to get
the realized net % (gap-aware, stop-first, round-trip cost 0.23893%). The
engine's derived plan matched the label plan on **90,154/90,154 rows (100%)**, so
the realized return is measured on the plan the engine would actually have
proposed. The engine runs with `noHist`/`noTouch` (structural EV): the app's warm
calibration store cannot be reconstructed point-in-time without circularity, so
the test is on the structural triple-barrier model. A date fixed effect removes
the cross-date level (which is where the cold-store miscalibration lives), and
standard errors are clustered by ISO week to respect overlapping 10-day labels.
The regressor is the within-date percentile of `xs_mom252_21` — the same value
the app tilt consumes. Score and the seven raw pillars are included as
within-date controls (in two non-collinear blocks; score is the pillar sum, so
never both at once).

**Result: momentum is real alone but redundant with EV.** Within-date rank IC vs
realized return, pooled over 90,154 rows / 475 dates / 194 names:

| predictor | IC | t (week-clustered) | pos. days |
|---|---|---|---|
| engine `netPct` | 0.0242 | 2.36 | 0.58 |
| engine `rawBasisPct` | 0.0166 | 1.25 | 0.55 |
| production `score` | 0.0154 | 1.48 | 0.53 |
| `xs_mom252_21` (pct) | 0.0175 | 1.36 | 0.59 |
| `pPositive` vs hit | 0.0019 | 0.18 | 0.51 |

So the shipped EV is weakly but genuinely rank-predictive (IC 0.024, t 2.36), and
momentum is weakly rank-predictive on its own. But they are largely the **same**
signal: within-date correlation of `netPct` with momentum is **0.518**
(`rawBasisPct` 0.486, score 0.293). Momentum's incremental coefficient on the EV
residual (date FE, week-clustered) is:

- residual of `netPct`: beta **0.182, t 1.20** (+score 0.197, t 1.30; +pillars
  0.181, t 1.03) — far below the pre-registered t >= 2.
- residual of `rawBasisPct`: beta **-0.551, t -3.49** — significant but the wrong
  sign, i.e. raw (unshrunk) EV already over-penalizes high-momentum names and the
  shrink step absorbs it.
- joint `realized ~ netPct + momentum`: momentum beta 0.278, t 1.64 (0.302,
  t 1.76 against raw realized) with `netPct` attenuating to ~0.42 (t 0.72). Even
  letting EV's weight float, momentum stays under t >= 2.

The implied overlay is tiny: a q90-q10 momentum move is worth **0.145 pp** of
EV (0.144 pp with pillar controls) — smaller than the cost it would need to beat.

**Walk-forward OOS: adding momentum makes ranking slightly worse.** Fitting the
overlay beta on each expanding train window and applying it OOS (5 purged folds,
21-day purge):

| fold | beta (train) | IC net | IC adjusted | paired diff | t |
|---|---|---|---|---|---|
| F1 | -0.26 | -0.008 | -0.032 | -0.022 | -0.55 |
| F2 | -0.22 | -0.013 | -0.037 | -0.022 | -0.87 |
| F3 | -0.09 | 0.097 | 0.084 | -0.013 | **-2.46** |
| F4 | 0.00 | 0.031 | 0.031 | +0.000 | 0.32 |
| F5 | 0.17 | 0.013 | 0.024 | +0.012 | 1.33 |
| **pooled** | | **0.0226** (t 1.93) | **0.0151** (t 1.35) | **-0.0088** | **-0.96** |

The overlay is negative in F1-F3 (the one significant fold, F3, is negative),
positive only in F5, and the pooled paired-IC difference is negative. Consistency
requirement (>= 4/5 folds positive) fails outright.

**Reliability.** Across engine-EV deciles, the realized-return spread between
momentum Q5 and Q1 is small and not monotone in EV (D1 -0.04, D2 +0.12, D3 +0.32,
D4 +0.22, D5 +0.07, D6 +1.01, D7 +0.60, D8 +0.68, D9 +0.69, D10 +0.41 pp). There
is no decile band where momentum reliably re-sorts outcomes. `pPositive` is also
uninformative under the cold store (Brier 0.319 vs 0.243 for the constant base
rate; rank IC vs hits 0.0019, t 0.18). With a near-zero rank IC and a 0.145 pp
implied overlay, there is no room for momentum to turn `pPositive` into a usable
probability; only a full recalibration of the cold-store level could, which is a
separate problem (SS10.4).

**Caveats.** Structural (cold-store) EV, not the warm app calibration; the
date-FE design makes the momentum test robust to the cold-store level gap, and
score is controlled. Survivorship and no point-in-time membership still apply as
in SS12. The within-date calibration slope of realized on `netPct` is ~0.995
(t 1.94), so the EV is reasonably scaled *cross-sectionally* — the poor pooled
OLS slope (-0.64) is a between-date level artifact, not a cross-sectional defect.

**Verdict.** Momentum does **not** add reliable information beyond the shipped
EV, and an EV overlay would slightly degrade out-of-sample ranking. **Do not add
momentum to the EV model, calibration buckets, or `pPositive`.** Momentum remains
a score/ranking/badge effect only (SS12.9), fed in as the explicit score tilt, not
as an EV term. This closes the EV branch of the SS12 investigation; the next
evidence gains are the data upgrades in SS12.8 and a point-in-time universe.

### 12.11 Reproduction (EV incremental test)

```powershell
$env:STOX_CALIBRATION_CACHE = "$PWD\tools\calibration\.cache-history"
$root = (Get-Location).Path
for ($n = 0; $n -lt 4; $n++) {
  Start-Process -FilePath 'node' -WorkingDirectory $root -NoNewWindow `
    -ArgumentList @('tools\calibration\d1-xs-ev-residual.cjs','--build',"--shard=$n",'--of=4')
}
# wait for the four shards, then:
node tools/calibration/d1-xs-ev-residual.cjs --analyze
```

Artifacts: `out/d1-xs-ev-<shard>-of-4.jsonl` (per-bar plan + realized + engine
prediction) and `out/d1-xs-ev-residual.json` (ICs, incremental FE regressions,
walk-forward folds, reliability grid). Smoke test: `--build --shard=0 --of=1
--maxSymbols=3`. Delete any partial shards before `--analyze`; the analyzer pools
every `d1-xs-ev-*-of-*.jsonl` it finds.


## 13. Delivery-based cross-sectional features (H1-H4) - pre-registered design

Section 12 found exactly one surviving cross-sectional signal (12-1 momentum) and
that momentum does not add information beyond the shipped EV. Section 13 tests a
*new data family* the app has never used: **NSE delivery volumes**. The question
is whether the fraction of a stock's traded volume that results in actual delivery
(and its abnormal deviation) carries cross-sectional information about the 10-day
triple-barrier `yNet` outcome, on its own and incrementally to 12-1 momentum and
the shipped score.

This section is written **before** the full run. The hypotheses, features, gates
and decision rule below are fixed in advance; results are appended afterwards
without moving the bar.

### 13.1 Data source and point-in-time legality

- Source: NSE security-wise full bhavcopy
  `https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_DDMMYYYY.csv`
  (official archive; delivery columns present since 2019-10-01). One file per
  trading day. Downloaded into `.cache-bhavcopy/` (556 trading days,
  2024-06-03..2026-08-28, 1,203,809 EQ/BE/BZ rows, zero fetch failures).
- Delivery rate per stock-day is recomputed as `100 * DELIV_QTY / TTL_TRD_QNTY`
  (not the 2-dp `DELIV_PER` column) and validated: 0 <= rate <= 100,
  `DELIV_QTY <= TTL_TRD_QNTY`. Validation failures are counted, never silently
  imputed.
- Trading dates are taken from the `^NSEI` daily candles, so no weekend/holiday
  request is ever made; a true 404 is recorded as missing, never forward-filled.
- **Legality:** a feature stamped at date D uses delivery observations with
  date <= D only. The label enters at the **D+1 open** (Section 11/12 protocol),
  so delivery printed after the D close is legal for a D+1 entry. There is no
  same-bar leak and no forward-fill.
- Rolling windows use each stock's own recent observations; a missing day is
  simply absent from that stock's window. Minimum-observation guards (below)
  return null rather than a fabricated value.

### 13.2 Feature definitions (per stock, as of D)

| Code | Definition | Guard |
|---|---|---|
| `delivPct` | today's delivery rate `100*DELIV_QTY/TTL_TRD_QNTY` | 0..100 |
| `deliv_pct_5d` | mean delivery rate over the last 5 obs | >= 4 |
| `deliv_pct_20d` | mean delivery rate over the last 20 obs | >= 15 |
| `deliv_z60` | `(today - mean(prior 60)) / sd(prior 60)`, clipped +/-4 | >= 45 |
| `deliv_trend_5_20` | `mean5 - mean20` | both required |
| `deliv_value_z60` | same z-score on **delivery value** (`DELIV_QTY * AVG_PRICE`) | >= 45 |
| `logDelivValue20` | `log(mean delivery value over 20 obs)` - size control | >= 15 |

**H4 substitute (declared):** a true delivery *velocity* (delivered shares /
shares outstanding or free float) needs shares outstanding, free float or market
cap. The free NSE bhavcopy has none of these. `deliv_value_z60` - abnormal
delivery turnover versus the stock's own 60-day history - is the pre-registered
scale-free substitute; it cancels the stock's size level by construction. This
substitution is a **limitation**, not a clean test of velocity.

### 13.3 Cross-sectional construction

- Universe: the same 194 NSE names / 90,154 scored bars as Sections 11-12,
  2024-10-04..2026-08-28.
- Every raw feature is converted to a **within-date percentile rank** in [0,1]
  across all finite peers that date (min 30 peers), matching `d1-xs-features.cjs`.
- **Residualised** versions (H1, H3, H4) first regress the raw feature on six
  within-date z-scored controls and rank the residual:
  `logPrice`, `logADV20`, `vol20`, `ret5`, `ret21`, `ret252_21`. This removes the
  mechanical link between delivery and size/price/volatility/reversal/momentum
  before ranking. `mcap`, free float and sector are **not available** in free data
  and are documented as missing controls.
- **H2 `deliv_accum`** = `clip(deliv_z60,-3,3) * clip(ret5_z,-3,3)`: abnormal
  delivery in the direction of the 5-day move (accumulation vs distribution).
- `xs_dcomposite` = equal-weight mean of the four pre-registered signals
  (H1, H2, H3, H4), re-ranked within date.

### 13.4 Pre-registered hypotheses, estimator and gates

Label `yNet`: next-open entry, 1.5xATR target, 1.8xATR stop clamped 1.5..6,
10-day horizon, 0.23893% round-trip cost (identical to Sections 11-12).

| Id | Signal | Claim |
|---|---|---|
| **H1** | `deliv_pct_20d_resid` | sustained high delivery rate predicts positive `yNet` |
| **H2** | `deliv_accum` | abnormal delivery in the direction of the 5-day move predicts positive `yNet` |
| **H3** | `deliv_trend_5_20_resid` | a rising delivery rate predicts positive `yNet` |
| **H4** | `deliv_value_z60_resid` | abnormal delivery turnover predicts positive `yNet` |

- Folds: identical 5 expanding OOS blocks with a 21-day purge:
  F1 2025Q2, F2 2025Q3, F3 2025Q4, F4 2026Q1, F5 2026 Apr-Aug.
- Estimator: **per-date cross-sectional rank IC**, averaged over dates, SE
  clustered by ISO week; the weekly estimator reported alongside. Pooled OOS =
  concatenation of the 5 test blocks.
- **Pass bar (all required):** daily IC > 0, week-clustered t >= 2, IC > 0 in
  >= 4 of 5 folds, BH-FDR q < 0.10 within the four-hypothesis H1-H4 family vs
  `yNet`, Q5-Q1 net spread > 0, and top-quintile `yNet` > 0.
- **H5 (incremental):** within-date fixed-effects OLS of `yNet` on
  `[momentum, delivery]`, then `[momentum, delivery, score, logATR]`, then
  `[momentum, delivery, logATR, 7 pillars]`, week-clustered. Delivery must keep a
  positive coefficient with t >= 2 in the momentum-controlled model to count as
  genuinely incremental.
- Full scan of all 11 delivery columns vs `yNet` is reported with BH q within that
  11-column family, for transparency; only H1-H4 are pre-registered.

### 13.5 Decision rule

- **Any H clears the full bar + H5:** earns an out-of-sample H6 extension versus
  the shipped EV (the `d1-xs-ev-residual.cjs` design) before any production
  change. Even then, no score/pillar/EV change ships without explicit user
  approval and a documented holdout re-test.
- **None clears:** delivery is recorded as falsified for this objective on this
  data. No score, pillar, ranking or EV change. The delivery pipeline and cache
  remain as harness assets for a future hurdle/meta-label model.
- Thresholds, budgets, labels and gates are untouched under either outcome.

### 13.6 Data and coverage

The full bhavcopy pull completed with zero failures: **556 trading days,
2024-06-03..2026-08-28, 1,203,809 EQ/BE/BZ rows**. Delivery rates are recomputed
from `DELIV_QTY / TTL_TRD_QNTY` throughout (the printed `DELIV_PER` is 2-dp and
blank on a minority of rows), and validation recorded **zero** bound or
`DELIV_QTY > TTL_TRD_QTY` violations across those 556 days.

All **194/194** panel symbols resolved to an NSE series. Four were resolved from
Yahoo names to NSE names by daily-return correlation after the literal name
missed (rename/sanitisation), with zero ambiguity:

| Panel symbol | NSE series | corr | overlap (days) |
|---|---|---:|---:|
| ETERNAL.NS | ZOMATO | 0.968 | 212 |
| GMRAIRPORT.NS | GMRINFRA | 1.000 | 130 |
| LTM.NS | LTIM | 0.997 | 432 |
| TMPV.NS | TATAMOTORS | 0.997 | 346 |

Mean per-symbol bhavcopy coverage over the fetch window is **99.1%**
(`out/d1-delivery-map.json`). The one low-coverage name is `GVT_D.NS`
(GVT&D, 71.8%) because that line only lists from 2025-01-06; `COCHINSHIP` is
87.9%, everything else >= 95.3%. On the **label rows** (2024-10-04 onward, after
the 60-observation warmup) feature coverage is essentially complete:

| Feature | coverage on 90,154 rows |
|---|---:|
| `delivPct` | 0.9902 |
| `deliv_pct_20d` | 0.9901 |
| `deliv_z60` | 0.9897 |
| `deliv_value_z60` | 0.9897 |
| `deliv_trend_5_20` | 0.9901 |

Only 881 of 90,154 rows (0.98%) have no delivery observation for that date; those
are left null, never imputed. Panel breadth is the same 194 names / 475 dates as
Sections 11-12 (median 194 peers/date).

### 13.7 Result: no pre-registered hypothesis clears the bar

Pooled OOS (the 5 purged test blocks), daily cross-sectional rank IC with
week-clustered SE. The BH correction (`qOOS`) is computed on these **same pooled
OOS** estimates the gate uses; `qFull` is the full-sample correction, shown only
for contrast.

| Id | Signal | IC | t | qOOS | qFull | folds IC>0 | Q5-Q1 (pp) | top-Q yNet (pp) | pass |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| H1 | `deliv_pct_20d_resid` | 0.0124 | 0.97 | 0.41 | 0.21 | 3/5 | +0.168 | -0.109 | fail (t, folds, top) |
| H2 | `deliv_accum` | **-0.0143** | **-2.70** | **0.028** | 0.002 | 1/5 | -0.083 | -0.165 | fail (sign) |
| H3 | `deliv_trend_5_20_resid` | 0.0120 | 1.58 | 0.23 | 0.023 | **5/5** | +0.108 | -0.027 | fail (t, q, top) |
| H4 | `deliv_value_z60_resid` | 0.0054 | 0.82 | 0.41 | 0.71 | 2/5 | +0.054 | -0.131 | fail (t, folds, top) |

- **H2 is significantly *wrong-signed*.** Abnormal delivery in the direction of
  the recent 5-day move predicts *lower* forward `yNet` (IC -0.014, t -2.70,
  qOOS 0.028). The pre-registered "accumulation" story is falsified in the
  opposite direction (interpretable as distribution/supply absorption, but that
  is post-hoc).
- **H3 is the only one with perfect fold stability** (5/5 folds positive), but it
  loses significance out-of-sample (t 1.58 vs 2.52 full-sample; qOOS 0.23), and
  its top quintile is still negative. The full-sample significance came from the
  2024Q4-2025Q1 period that is *not* in any OOS test block.
- H1 and H4 are flat OOS.

Full-sample scan (all 11 columns, BH within that 11-column family), for
transparency - the two nominally significant raw columns are **exploratory**, not
pre-registered, and both lose the top-quintile gate:

| Column | IC | t | q (full) | Q5-Q1 (pp) | Q t | top-Q yNet (pp) |
|---|---:|---:|---:|---:|---:|---:|
| `deliv_trend_5_20` (raw) | 0.0218 | 3.04 | 0.0065 | +0.203 | 2.52 | -0.202 |
| `deliv_z60` (raw) | 0.0198 | 3.36 | 0.0029 | +0.214 | 3.54 | -0.241 |
| `deliv_pct_5d` (raw) | 0.0178 | 0.95 | 0.47 | +0.272 | 1.94 | -0.230 |
| `deliv_trend_5_20_resid` (H3) | 0.0159 | 2.52 | 0.0256 | +0.186 | 2.38 | -0.205 |
| `deliv_pct_20d_resid` (H1) | 0.0150 | 1.42 | 0.28 | +0.170 | 1.53 | -0.284 |
| delivery composite | 0.0082 | 1.10 | 0.43 | +0.100 | 1.33 | -0.318 |
| `deliv_pct_20d` (raw) | 0.0081 | 0.41 | 0.71 | +0.186 | 1.26 | -0.258 |
| `deliv_value_z60` (raw) | 0.0048 | 0.74 | 0.56 | +0.045 | 0.58 | -0.354 |
| `deliv_value_z60_resid` (H4) | 0.0020 | 0.37 | 0.71 | +0.032 | 0.51 | -0.352 |
| `deliv_accum` (H2) | -0.0150 | -3.44 | 0.0029 | -0.098 | -1.83 | -0.411 |
| `deliv_accum_resid` | -0.0171 | -3.58 | 0.0029 | -0.105 | -1.86 | -0.415 |

So the *only* delivery forms with any real cross-sectional signal are the
**abnormal-delivery z-score** (`deliv_z60`, today vs its own prior 60 days) and
the **delivery trend** (`5d - 20d`). The 20-day *level* and the delivery *value*
forms carry almost no ranking information. This redirects the hypothesis space but
does not by itself pass the gate.

### 13.8 The one robust exploratory signal: abnormal delivery z

`deliv_z60` (raw, ranked within date) is the standout, and unlike the
pre-registered forms it **survives out-of-sample**:

| Estimator | `deliv_z60` vs yNet |
|---|---:|
| Full-sample IC / t | 0.0198 / 3.36 |
| **OOS daily IC / t** | **0.0169 / 2.96** |
| OOS Q5-Q1 spread / t | +0.195 pp / 3.14 |
| OOS top-quintile yNet | -0.052 pp |

And it is **incremental to momentum** in the date-FE, week-clustered regression
(coefficient on delivery, controlling for the shipped 12-1 momentum):

| Model | full beta_d (t) | OOS beta_d (t) |
|---|---|---:|
| `yNet ~ momentum + dz60` | 0.227 (3.25) | **0.207 (2.92)** |
| `+ score + logATR` | - | **0.205 (2.79)** |
| `+ logATR + 7 pillars` | - | **0.221 (3.03)** |

**Period split.** Delivery-z is positive in both sub-periods (pre-2025Q2 IC 0.028;
OOS 0.017), whereas momentum was *negative* before the OOS blocks (IC -0.045,
t -1.33) and strongly positive inside them (0.038, t 3.09). The two edges are
partly complementary in time, which is consistent with dz60 staying incremental
to momentum out-of-sample and means the incremental result is not a single-regime
artefact.

This is the first feature in the whole study (Sections 10-13) that is both OOS
significant and additive to momentum *and* to the shipped score/pillars. It is a
genuine candidate - **but it is exploratory, not one of the four pre-registered
primaries**, so under the SS13.5 rule it cannot change production. It also still
fails the long-only test (top quintile -0.052 pp; see SS13.9). The correct next
step is a fresh **pre-registered H6** for a momentum + delivery-z ranking, with
the long-only top-quintile gate as the primary endpoint, not an immediate ship.

### 13.9 Why the net gate matters: every delivery quintile loses money

OOS weekly-clustered mean `yNet` per quintile (pp/trade; Q5 is the top fifth, the
long-only buy list; Q1 the bottom fifth):

| Signal | Q1 | Q2 | Q3 | Q4 | Q5 | Q5-Q1 |
|---|---:|---:|---:|---:|---:|---:|
| score | -0.079 | -0.141 | -0.224 | -0.117 | -0.050 | +0.024 |
| **momentum** | -0.385 | -0.102 | -0.215 | +0.037 | **+0.058** | +0.443 |
| H1 `dp20_resid` | -0.277 | -0.014 | -0.072 | -0.127 | -0.109 | +0.168 |
| H2 `daccum` | -0.082 | -0.074 | -0.139 | -0.144 | -0.165 | -0.083 |
| H3 `dtrend_resid` | -0.134 | -0.202 | -0.167 | -0.081 | -0.027 | +0.108 |
| H4 `dvaluez_resid` | -0.185 | -0.119 | -0.124 | -0.060 | -0.131 | +0.054 |
| **`deliv_z60` raw** | -0.247 | -0.140 | -0.120 | -0.058 | -0.052 | +0.195 |
| `deliv_trend_5_20` raw | -0.140 | -0.235 | -0.173 | -0.046 | -0.029 | +0.111 |

The OOS universe mean is -0.12 pp/trade, so a *positive* rank IC and a *positive*
Q5-Q1 spread are still compatible with a **negative long-only top quintile**. The
app is long-only, so only the Q5 column matters for tradability. Momentum is the
only signal whose top fifth is positive (+0.058 weekly-clustered; -0.004 pooled,
i.e. flat to slightly positive). The best delivery forms are negative but close
to zero (H3 -0.027, raw trend -0.029, raw z -0.052) and the rest are clearly
negative; no delivery ranking turns the top fifth positive. A delivery-only
ranking would therefore leave the long book at or below break-even, not improve
it, even though it ranks the cross-section. This is the same absolute-level
problem diagnosed in SS10.4 and SS12.10: the ranking layer is not the binding
constraint; the net-of-cost level is.

The composite (equal weight H1-H4) fails everywhere: OOS IC 0.0061 (t 0.68),
3/5 folds, Q5-Q1 +0.090 (t 1.03), top quintile -0.144, and paired daily IC
**-0.032 vs momentum (t -2.39)**. The 4-feature ridge is worse still (OOS IC
-0.0074). Adding H2 (wrong-signed) to a composite is what sinks it; even so, the
individually-positive components do not reach the gate.

### 13.10 Verdict

**Confirmatory (pre-registered): falsified.** None of H1-H4 clears the bar:
no daily IC with t >= 2 and q < 0.10 and 4/5 folds and a positive top quintile.
H2 is significantly wrong-signed; H3 has fold stability but loses OOS
significance and its top quintile is negative; H1/H4 are flat. **No score,
pillar, ranking, EV, label, threshold or gate change follows from this study.**

**Exploratory (single finding, needs a new pre-registration):** abnormal delivery
z-score (`deliv_z60`) is OOS-significant, incremental to momentum (OOS beta 0.207,
t 2.92) and to the shipped score + 7 pillars (OOS beta 0.221, t 3.03). Its
long-only top quintile is still negative (-0.052 pp), and it was not a
pre-registered primary. It is the strongest lead the study has produced and the
natural target of a **pre-registered H6**: a combined momentum + delivery-z
ranking, judged first on whether the top quintile turns positive net of cost, then
on the incremental-to-EV (`d1-xs-ev-residual.cjs`) test. That is a proposal, not a
change; it requires explicit approval and a fresh holdout.

**Limitations (material):** free bhavcopy has no shares outstanding, free float,
market cap or sector, so the six controls omit mcap/sector and H4 is a
self-normalised delivery-turnover *substitute*, not true velocity. Survivorship
and no point-in-time Nifty membership still apply as in Sections 11-12. Delivery
is the raw exchange print; it does not distinguish promoter, institutional or
retail delivery, and block/bulk deals outside the EQ series are excluded.

### 13.11 Reproduction

```powershell
$env:STOX_CALIBRATION_CACHE = "$PWD\tools\calibration\.cache-history"
# 1. fetch the NSE security-wise bhavcopy (resumable; skips cached dates)
node tools/calibration/fetch-bhavcopy-delivery.cjs --from=2024-06-01 --to=2026-08-28
# 2. symbol map + coverage diagnostic (writes out/d1-delivery-map.json)
node tools/calibration/diagnose-delivery.cjs --rebuildMap
# 3. build the delivery-enriched 194-name panel (writes out/d1-xs-delivery.jsonl)
node tools/calibration/d1-xs-delivery.cjs --build
# 4. analyse H1-H4 / H5 (writes out/d1-xs-delivery.json)
node tools/calibration/d1-xs-delivery.cjs --analyze
```

Smoke test: `--build --maxSymbols=12 --minNames=8 --out=out/.smoke-delivery.jsonl`
then `--analyze --minNames=8 --out=out/.smoke-delivery.jsonl
--result=out/.smoke-delivery.json`. The build reads
`out/d1-xs-labels.jsonl` (the SS12 panel) and the read-only `history` cache; it
never writes to `src/` or `dist/`. Cache layout:
`.cache-bhavcopy/YYYY-MM-DD.json` (one per trading day) plus
`symbol-map.json` and `manifest.json`.

## 14. H6: momentum + abnormal-delivery-z ranking - pre-registered design

Section 13 falsified the four delivery hypotheses, but found one exploratory
signal - the abnormal-delivery z-score (`deliv_z60`) - that was OOS significant
and incremental to both the shipped momentum and the score/pillars, while still
leaving the long-only top quintile negative. Section 14 turns that exploratory
lead into a single **pre-registered** hypothesis (H6): a fixed combination of the
shipped 12-1 momentum ranking and the abnormal-delivery-z ranking. The question is
whether the combination - not either leg alone - makes the **long-only top fifth
positive net of cost**, which is what the app actually trades.

This section is written **before** the H6 run. The signal, combination rule,
folds, endpoints and decision rule below are fixed in advance. Results are
appended afterwards without moving the bar.

### 14.1 Integrity caveat (read first)

Both inputs were already examined on these same OOS blocks in Section 13:
momentum in Section 12 and `deliv_z60` in Section 13.8. H6 is therefore
**pre-specified but not tested on virgin data**. It is a pre-registered
*combination* test on data whose components have been seen; a pass is necessary
but not sufficient for shipping. A pass qualifies H6 only for the Stage-2 EV test
and requires a genuinely new data window before any production change. A fail is
decisive against the combination on this data.

### 14.2 Signal (fixed in advance)

Both inputs are already within-date percentile ranks in [0,1] on the Section 13
panel, so the combination needs no re-ranking and no fitted weights:

- `mom` = `xs_mom252_21` - the shipped 12-1 momentum percentile.
- `delivZ` = `xs_dz60` - within-date percentile of `deliv_z60` (today's delivery
  rate vs its own prior 60 observations, clipped +/-4 before ranking).
- **H6 = 0.5 * mom + 0.5 * delivZ.**

The 50/50 weight is fixed ex ante because the two inputs are already comparable
[0,1] percentiles and there is no defensible ex-ante precision ratio between them.
No weight is fitted on the OOS data. Missing either input -> H6 is null for that
row (no imputation). Alternative fixed weights (0.25/0.75 and 0.75/0.25) are
reported **descriptively only** and are not part of the decision.

### 14.3 Universe, folds, label, estimator

Identical to Sections 12-13:

- 194 NSE names, the same scored bars, 2024-10-04..2026-08-28.
- Label `yNet`: next-open entry, 1.5xATR target, 1.8xATR stop clamped 1.5..6,
  10-day horizon, 0.23893% round-trip cost.
- Five expanding OOS blocks with a 21-day purge: F1 2025Q2, F2 2025Q3, F3 2025Q4,
  F4 2026Q1, F5 2026 Apr-Aug. Pooled OOS = the five test blocks concatenated.
- Daily cross-sectional rank IC, averaged over dates, SE clustered by ISO week.

### 14.4 Stage-1 gates (all required)

1. **Primary long-only endpoint:** OOS top-quintile mean `yNet` > 0 with
   week-clustered t >= 2. This is the app's actual objective (the top fifth is
   the buy list), not a rank-spread proxy.
2. OOS daily rank IC > 0 with week-clustered t >= 2.
3. IC > 0 in >= 4 of 5 folds.
4. BH-FDR q < 0.10 vs `yNet`. H6 is the only hypothesis in its family, so q equals
   the raw two-sided p; both are reported.
5. OOS Q5-Q1 net spread > 0.
6. **Incremental to the shipped momentum:** paired daily IC (H6 - `mom`) > 0 with
   week-clustered t >= 2. If H6 does not beat momentum, delivery adds nothing
   tradable and H6 fails even if its absolute level clears gate 1.

Descriptive (not gated): paired IC vs `delivZ` alone; the three fixed weights; the
OOS quintile shape; per-fold IC and top-quintile mean.

### 14.5 Stage 2 (conditional): incremental to shipped EV

Only if every Stage-1 gate passes: run the `d1-xs-ev-residual.cjs` design
(date-FE, week-clustered OLS of realized net on the engine EV plus H6) and require
a positive H6 coefficient with t >= 2. Stage 2 needs a fresh harness pass because
the Section 12 panel stores realized `ev`, not predicted EV. Even then, no
score/pillar/ranking/EV change ships without explicit user approval and a
documented fresh-holdout re-test.

### 14.6 Decision rule

- **Any Stage-1 gate fails:** H6 is recorded as falsified on this data. No score,
  pillar, ranking, EV, label, threshold or gate change. Momentum remains the only
  shipped cross-sectional tilt; delivery remains a harness-only asset.
- **Stage-1 passes but Stage-2 fails:** no production change; H6 is recorded as
  incremental at the ranking level but not beyond the shipped EV.
- **Both pass:** H6 becomes a *candidate*, still gated on user approval and a
  genuinely new data window (Section 14.1).
- Thresholds, budgets, labels and gates are untouched under every outcome.

### 14.7 Result: H6 fails the primary endpoint and the momentum test

Pooled OOS, 67,270 rows over 349 dates / 74 weeks:

| Signal | IC | t | p (=q) | folds IC>0 | Q5 (top) | top t | Q5-Q1 | spread t |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **H6 50/50** | 0.0368 | 3.95 | 7.7e-5 | **5/5** | **+0.0001** | **0.00** | +0.367 | 3.92 |
| momentum (reference) | 0.0375 | 3.09 | - | - | +0.0575 | 0.28 | +0.443 | 3.28 |
| deliveryZ (reference) | 0.0169 | 2.96 | - | - | -0.0524 | -0.27 | +0.195 | 3.14 |

Per-fold H6:

| Fold | rows | IC | t | top-Q (pp) | top t | Q5-Q1 (pp) |
|---|---:|---:|---:|---:|---:|---:|
| F1 2025Q2 | 11,468 | 0.0453 | 2.01 | +0.643 | 1.27 | +0.312 |
| F2 2025Q3 | 12,041 | 0.0170 | 0.70 | -0.252 | -0.65 | +0.131 |
| F3 2025Q4 | 11,809 | 0.0506 | 3.06 | +0.192 | 0.74 | +0.570 |
| F4 2026Q1 | 11,567 | 0.0616 | 2.35 | -0.761 | -1.40 | +0.413 |
| F5 2026 Apr-Aug | 20,385 | 0.0217 | 1.37 | +0.338 | 0.86 | +0.362 |

| Stage-1 gate | Required | H6 | Result |
|---|---|---|---|
| Primary long-only | top-Q `yNet` > 0 and t >= 2 | +0.0001, t 0.0004 | **FAIL** |
| Daily IC | IC > 0 and t >= 2 | 0.0368, t 3.95 | pass |
| Fold stability | >= 4/5 folds IC > 0 | 5/5 | pass |
| BH-FDR | q < 0.10 | 7.7e-5 | pass |
| Net spread | Q5-Q1 > 0 | +0.367 | pass |
| Beats momentum | paired diff > 0 and t >= 2 | -0.0001, t -0.02 | **FAIL** |

The blend is a genuinely strong **ranking** signal on every rank-based measure:
IC 0.0368 (t 3.95, q 7.7e-5), positive in all five folds, Q5-Q1 +0.367 pp
(t 3.92). But it fails the two gates that matter for a long-only app:

- **The long-only top fifth is break-even, not positive.** Point estimate
  +0.0001 pp/trade with t 0.0004 - indistinguishable from zero and far short of
  the momentum leg alone (+0.0575), let alone the pre-registered
  "> 0 with t >= 2".
- **It does not beat momentum.** Paired daily IC (H6 - momentum) is -0.0001
  (t -0.02), and H6's IC (0.0368) is marginally *below* momentum alone (0.0375).
  Delivery-z adds nothing once the shipped 12-1 momentum is present. H6 does beat
  delivery-z alone (+0.020, t 2.38), which simply confirms momentum dominates the
  blend.

This is the convex-combination outcome one should expect: the two legs have
opposite long-only tilts (momentum top +0.058, delivery-z top -0.052), so a
50/50 blend lands at zero, and its spread (0.367) sits between the legs (0.443 and
0.195) rather than above momentum. The OOS shape is monotone through Q4 but the
top bucket is flat: Q1 -0.367, Q2 -0.206, Q3 -0.097, Q4 +0.032, Q5 +0.0001.

The pre-registered alternative weights (descriptive only, not gated) do not
rescue it either:

| Weight (mom/delivery) | IC | t | top-Q (pp) | top t | Q5-Q1 (pp) |
|---|---:|---:|---:|---:|---:|
| 25/75 | 0.0271 | 4.09 | -0.010 | -0.05 | +0.298 |
| 50/50 | 0.0368 | 3.95 | +0.0001 | 0.00 | +0.367 |
| 75/25 | 0.0398 | 3.46 | +0.048 | 0.24 | +0.428 |

No fixed weight produces a top quintile that is both positive and statistically
distinguishable from zero; the momentum leg's own top fifth is +0.058 at t 0.28.
A weight search on this data would be exactly the overfitting the pre-registration
forbids.

### 14.8 Verdict

**H6 is falsified at Stage 1.** Two pre-registered gates fail: the primary
long-only endpoint (top quintile +0.0001 pp, t 0.0004) and the requirement that H6
beat the shipped momentum (paired IC -0.0001, t -0.02). The combination ranks the
cross-section well but does not make the buy list profitable and does not improve
on momentum. **No score, pillar, ranking, EV, label, threshold or gate change
follows.** Stage 2 (the EV-incremental test) is correctly *not* triggered because
its precondition is unmet.

This closes the delivery line of inquiry on this data. Across Sections 12-14 the
same conclusion repeats: a signal can be highly significant in the cross-section
(IC t ~4) and still leave the long-only top fifth at or below break-even, because
the binding constraint is the net-of-cost *level*, not the *ranking*
(Sections 10.4, 12.10, 13.9). Delivery, like momentum, is a ranking tool, not a
level fix.

**What would change the conclusion:** a genuinely new data window (Section 14.1),
or a different objective that can use the strong bottom quintile - a short /
avoidance screen, or a hurdle/meta-label model where "will this clear cost" is
modelled directly rather than inferred from a rank. Neither is a production change
today, and neither should be fitted on these same OOS blocks.

### 14.9 Reproduction

```powershell
$env:STOX_CALIBRATION_CACHE = "$PWD\tools\calibration\.cache-history"
# after the Section 13 build has written out/d1-xs-delivery.jsonl:
node tools/calibration/d1-xs-delivery.cjs --h6
```

`--h6` reads `out/d1-xs-delivery.jsonl`, applies the fixed 50/50 blend, runs the
pre-registered Stage-1 gates and writes `out/d1-xs-h6.json`. It never writes to
`src/` or `dist/`. The design (Section 14.2-14.6) was written and reviewed before
this command was run; the artifact records the exact gates and the
"not-virgin-data" caveat.

## 15. Label-geometry sensitivity: is 1.5xATR too hard? (exploratory)

**Status: exploratory and post-hoc.** This section was run *after* Sections 13-14
to answer a direct question - "is 1.5xATR unrealistic; does a fixed +3% target in
10 days work better?" It is **not** a pre-registered study, it does not move any
gate, and it cannot change the Section 14 verdict. The pre-registered route to a
new exit remains `docs/EXIT_STUDY_PROTOCOL.md` (D7).

### 15.1 What "1.5xATR" actually is

The target is `1.5 * ATR14%` of each stock at its signal bar, not a fixed 1.5%.
On the 90,154-bar panel the ATR% and implied target are:

| | p10 | p25 | p50 | p75 | p90 | mean |
|---|---:|---:|---:|---:|---:|---:|
| ATR14% | 1.87 | 2.20 | **2.66** | 3.27 | 3.97 | 2.82 |
| 1.5xATR target% | 2.81 | 3.30 | **3.99** | 4.91 | 5.96 | 4.24 |
| 1.8xATR stop% (clamp 1.5-6) | 3.37 | - | **4.79** | - | 6.00 | 4.77 |

So the current target is a median **~4.0%** move in 10 days, and a fixed +3% is
**easier** than the current target for 85% of bars (harder for only 15%). The
baseline OOS win rate is 43.0%, not a tiny number. The negative expectancy does
not come from an unreachable target; it comes from the level and the cost.

### 15.2 Re-pricing the same bars under fixed targets

The same signal bars were re-priced through the app's own
`StoxRedesignV2.forwardTargets()` (next-open entry, gap-aware, stop-first). The
baseline reproduces the study's `yNet` on **90,152/90,154** rows, so the
comparison is exact. Fixed targets are imposed by solving
`targetATR = pct / ATR%`; fixed stops pin the clamp. Pooled OOS, 67,270 rows:

| Geometry (target/stop/10d) | mean net (pp) | win % | stop % | timeout % | top-Q momentum | top-Q H6 |
|---|---:|---:|---:|---:|---:|---:|
| **1.5A / 1.8A (current)** | **-0.184** | 43.0 | 34.4 | 22.7 | **+0.058** | **+0.000** |
| +3% / 1.8A | -0.254 | 51.3 | 32.1 | 16.6 | -0.090 | -0.114 |
| +3% / -3% | -0.320 | 44.6 | 46.5 | 8.9 | -0.207 | -0.197 |
| +3% / -2% | -0.342 | 36.5 | 59.8 | 3.7 | -0.281 | -0.267 |
| +2% / -2% | -0.351 | 46.8 | 52.0 | 1.2 | -0.325 | -0.289 |
| +4% / -3% | -0.323 | 35.3 | 50.4 | 14.3 | -0.186 | -0.172 |

**Finding: a fixed +3% target is worse, not better.** It raises the hit rate to
51% only by shrinking the average win to 3%; the loss side is unchanged, so the
reward:risk falls from ~0.89 to ~0.63 and mean net drops by ~0.07 pp. Tightening
the stop to make the R:R back to 1.0 makes stop-outs explode (47-60%) and the
mean net falls much further. The current 1.5xATR/1.8xATR geometry is the *best*
of the fixed alternatives tested, and even it is net negative in this sample.

The long-only top quintile tells the same story. The current geometry's top fifth
is flat (H6 +0.000, momentum +0.058, neither significant); every +3% variant
turns it clearly negative (-0.11 to -0.29 pp). The 2026 fold (F5) is the only
recent positive for the current geometry (+0.08 pp universe mean) and is negative
under every fixed +3% variant.

This is consistent with the app's earlier deliberate move *from* a fixed `+3%`
barrier *to* the per-stock ATR target: a fixed percent ignores volatility and
gives a poor reward:risk against an ATR-scaled stop. The data here supports
keeping the ATR target.

**Limits.** Exploratory, one sample, one universe, no train/test selection of the
geometry grid, and the exit changes the trade style. A new exit still requires
the pre-registered D7 protocol (train-selected candidate, pooled OOS, paired
weekly difference, drawdown and capacity constraints). No production change.

### 15.3 Reproduction

```powershell
$env:STOX_CALIBRATION_CACHE = "$PWD\tools\calibration\.cache-history"
node tools/calibration/d1-xs-geometry.cjs    # -> out/d1-xs-geometry.json
```

Reads `out/d1-xs-delivery.jsonl` and the read-only history cache; writes only
`out/d1-xs-geometry.json`. It verifies its baseline against the panel's `yNet`
before reporting, and never writes to `src/` or `dist/`.

## 16. D7 exit-geometry study - implementation addendum (pre-registered before run)

**Status: pre-registered.** `docs/EXIT_STUDY_PROTOCOL.md` fixed the question,
grid, splits, metrics and decision rule earlier. This section fixes the
harness-specific choices *before* any D7 result is seen. It does not relax the
protocol; where the data cannot support a protocol clause, the clause is dropped
and recorded, never quietly replaced.

### 16.1 Data feasibility and split adjustment

The scored panel is 90,154 bars, 194 names, 475 dates, **2024-10-04..2026-08-28**.
The history cache begins 2023-09-11, but earlier bars do not carry the 60-day
delivery/cross-section warmup, so the protocol split "train through 2023, test
2024" is **infeasible** and is dropped (F1). The two usable walk-forward folds
are:

| Fold | Train (<=) | Test | Test dates |
|---|---|---:|---:|
| F2 | 2024-12-31 | 2025 | 249 |
| F3 | 2025-12-31 | 2026 | 166 |

Primary pooled OOS = F2 test + F3 test (2025 + 2026, 415 dates); each date
appears once. Because F1 is infeasible the OOS excludes 2024; this is a recorded
deviation and it does not favour any candidate. Universe = all 194 scored names,
all scored bars (the exit is evaluated per entry; no score filter), with the
protocol's gap rejection.

### 16.2 Selection (frozen before run)

- Grid: target `{1.5, 1.75, 2.0, 2.25}` ATR x stop `{1.8, 2.25, 2.5, 3.0}` ATR x
  horizon `{10, 15, 20}` = 48 cells; current = `1.5 / 1.8 / 10`.
- Select by **highest mean net EV per trade on the training window** (primary
  metric; tie-break higher EV/day in trade).
- **Primary decision candidate** = the cell selected on train `<= 2024-12-31`,
  *frozen*, then evaluated on the whole pooled OOS and on 2026 separately. No
  OOS peeking and no post-hoc pick.
- **Secondary diagnostic** (not used for the decision): walk-forward reselection
  - select on train `<= 2024` -> test 2025; reselect on train `<= 2025` -> test
  2026; concatenate.
- Because spread and impact are **row-level constants** (they depend on the
  signal bar's ATR/ADV, not on the exit geometry), the *ranking* of cells and
  every *paired* candidate-vs-current difference is identical under all cost
  scenarios. Only absolute EV levels move with costs.

### 16.3 Costs (explicit, never silently zero)

- **Statutory round trip:** `ExpectedValueEngine.totalRoundTripCost(cfg.costs)` =
  0.23893%.
- **Impact:** the engine's own `liquidityCostPct` formula, evaluated at the
  signal bar with the engine's declared parameters (`impactCoef 0.5`, ADV 20
  bars, position Rs 100,000, cap 1%/side): `impact = clamp(0.5 * ATR% *
  sqrt(position/ADV), 0, 1)` per side; round trip = 2x.
- **Spread:** Corwin-Schultz (2012) high-low effective-spread estimator, per
  symbol, trailing 120 pairs ending at the signal bar, median, negatives floored
  at 0, capped at 2%. Treated as a **round-trip** cost (conservative).
- The app config has `slippage = 0` and `liquidity.enabled = false`, so these
  two inputs are **not** in the app. They are supplied here explicitly and
  reported; they are never assumed to be zero for the all-in comparison.
- Scenarios reported for every geometry: **S0** statutory only; **S1** statutory
  + impact; **S2** statutory + impact + spread (all-in). The decision rule is
  evaluated on **S2**.

### 16.4 Metrics, inference and gates (from the protocol)

- Entry: next open; reject `|open gap| > 0.75 * ATR14` at the signal bar.
- Same-bar target+stop: stop first (via `StoxRedesignV2.forwardTargets`, which
  reproduces the panel's `yNet` on 90,152/90,154 rows - checked before use).
- Metrics: mean/median net EV pp; EV per day in trade; target/stop/timeout
  shares; max drawdown of the equal-risk cumulative sequence (`R = net S2 /
  stop%`, chronological by entry date); mean and p90 bars in trade; median ADV
  and days to fill at 1%; ATR%/ADV quartile splits.
- Inference: paired weekly difference vs current (ISO-week clusters, two-sided
  week-clustered p); week-clustered bootstrap CI; Benjamini-Hochberg across all
  48 grid cells.
- **Decision (all required):** (1) frozen candidate pooled-OOS S2 EV > 0;
  (2) paired weekly diff > 0 with p < 0.05; (3) 2026 fold S2 EV not negative;
  (4) max drawdown <= 1.25x current and mean days <= 1.5x current; (5)
  participation <= 1% of ADV. Otherwise keep the current exit and record the
  result as inconclusive.

### 16.5 What will not happen

No `src/` or `dist/` change. No threshold, label, gate or score change. A
failure cannot be rescued by a post-hoc grid pick, because the decision
candidate is frozen on train. Section 15's fixed +3% result remains exploratory
and separate from this study.

## 17. D7 exit-geometry study - results and verdict

**Status: pre-registered (Sections 16.1-16.5, `docs/EXIT_STUDY_PROTOCOL.md`) and
run once.** Read-only; no `src/` or `dist/` change.

### 17.1 Sample and explicit costs

| Item | Value |
|---|---:|
| Scored bars in panel | 90,154 |
| Eligible after gap rejection | 87,057 |
| Gap-rejected (abs gap > 0.75 ATR) | 3,097 (3.44%) |
| Panel window | 2024-10-04 .. 2026-08-28 |
| OOS (2025 + 2026) | 76,064 trades / 87 weeks |
| Statutory round trip | 0.23893% |
| Impact, median round trip | 0.0185% (p90 0.0317%) |
| Corwin-Schultz spread, median round trip | 0.3089% (p10 0, p90 0.599%) |
| All-in S2, median | approx. 0.57% |
| Median ADV | Rs 213 crore |
| Participation p90 (Rs 100k) | 0.011% of ADV |

Impact is the engine's own `liquidityCostPct` formula evaluated at the signal bar
with its declared parameters; spread is the Corwin-Schultz high-low estimator
(trailing 120 pairs, per-bar median, floored at 0, capped at 2%, treated as a
round-trip cost). Both are reported because the app config has `slippage = 0`
and `liquidity.enabled = false`; neither is assumed to be zero. Capacity at the
Rs 100,000 position is not a constraint (p90 participation 0.011% of ADV).

### 17.2 Selection: the train picks the incumbent

- Train `<= 2024-12-31` (10,993 rows): the best train mean net cell is the
  **current** `1.5A/1.8A/10d` (train S0 -0.953 pp). The frozen decision
  candidate is therefore the incumbent; there is **no new exit to adopt**.
- Train `<= 2025-12-31` (56,550 rows): the best cell is `1.5A/3A/20d`
  (train S0 -0.391). Applied walk-forward to 2025 it returns S2 -0.565; the 2026
  fold then uses the current geometry (S2 -0.694).
- The best *post-hoc* OOS cell is `2.0A/3.0A/20d` at **-0.616 pp S2**
  (-0.296 pp S0). It is reported as a diagnostic only and is **not eligible**.

Across the full 48-cell grid, **0 cells have positive pooled OOS EV** under S0
and **0 under S2**; likewise **0 cells are non-negative in 2025** and **0 in
2026**. No post-hoc cell choice changes the sign.

### 17.3 Grid (top 8 by pooled-OOS S2, all negative)

| Cell (target/stop/h) | OOS S0 | OOS S2 | 2025 S2 | 2026 S2 | Paired diff vs current | t | p | BH q |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 2.0A / 3.0A / 20d | -0.296 | -0.616 | -0.542 | -0.733 | +0.067 | 0.77 | 0.443 | 0.934 |
| 2.25A / 3.0A / 20d | -0.301 | -0.621 | -0.552 | -0.731 | +0.069 | 0.68 | 0.497 | 0.934 |
| 1.75A / 3.0A / 20d | -0.302 | -0.622 | -0.549 | -0.737 | +0.052 | 0.71 | 0.475 | 0.934 |
| 2.25A / 3.0A / 15d | -0.307 | -0.625 | -0.553 | -0.736 | +0.070 | 0.76 | 0.449 | 0.934 |
| 2.0A / 3.0A / 15d | -0.309 | -0.627 | -0.553 | -0.740 | +0.061 | 0.76 | 0.446 | 0.934 |
| 1.5A / 3.0A / 20d | -0.307 | -0.627 | -0.565 | -0.725 | +0.037 | 0.64 | 0.519 | 0.934 |
| 1.75A / 3.0A / 15d | -0.317 | -0.635 | -0.569 | -0.737 | +0.043 | 0.67 | 0.504 | 0.934 |
| 2.0A / 2.5A / 20d | -0.319 | -0.638 | -0.578 | -0.735 | +0.045 | 0.54 | 0.588 | 0.934 |
| **current 1.5A/1.8A/10d** | **-0.367** | **-0.683** | **-0.676** | **-0.694** | - | - | - | - |

No alternative beats current with week-clustered significance (smallest p 0.443,
all BH q 0.934). The 2026 fold is negative for every cell and the current
geometry is the least negative (-0.694).

### 17.4 Why wider geometry does not fix it: hit rate vs payoff

Pooled OOS, same eligible rows, S0/S2 as defined:

| Cell | Win % | Stop % | Timeout % | Target % | Stop % | Avg win | Avg loss | OOS S0 | OOS S2 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| current 1.5/1.8/10 | 41.7 | 36.8 | 21.4 | 4.16 | 4.71 | +4.24 | -4.90 | -0.367 | -0.683 |
| 2.0/3.0/20 | 44.6 | 39.7 | 15.7 | 5.58 | 5.88 | +5.55 | -6.12 | -0.296 | -0.616 |
| 1.5/3.0/20 | 54.2 | 36.1 | 9.6 | 4.18 | 5.88 | +4.18 | -6.12 | -0.307 | -0.627 |
| 2.25/3.0/20 | 40.2 | 40.9 | 18.9 | 6.27 | 5.88 | +6.24 | -6.13 | -0.301 | -0.621 |

The grid only moves along a hit-rate/payoff frontier. A wider 3-ATR stop raises
the hit rate (54.2% for 1.5/3.0/20) but the average loss grows from -4.90 to
-6.12 and reward:risk falls to 0.68. Widening the target to 2-2.25 ATR restores
payoff (0.87-1.02) but lowers the hit rate and raises stop-outs. Every mix lands
near -0.30 pp S0 and -0.62 pp S2. The binding constraint is the net-of-cost
**level**, not the geometry - the same conclusion as Sections 10.4, 12.10, 13.9
and 15.

### 17.5 Decision gates (all-in S2)

| Gate | Required | Result | Outcome |
|---|---|---|---|
| Positive pooled OOS | selected S2 EV > 0 | -0.683 (incumbent) | **FAIL** |
| Beats current | paired diff > 0, p < 0.05 | diff 0 (incumbent); best alt +0.067, p 0.443 | **FAIL** |
| 2026 not negative | S2 EV >= 0 | -0.694 | **FAIL** |
| Drawdown | MDD <= 1.25x current | 1.00x (incumbent) | pass |
| Time in trade | mean days <= 1.5x current | 1.00x (incumbent) | pass |
| Capacity | participation <= 1% ADV | 0.011% p90 | pass |

**Verdict: KEEP-CURRENT.** The frozen train candidate is the incumbent, so there
is no new exit to adopt; and no alternative cell in the pre-registered grid is
net positive OOS, none beats current with week-clustered significance, and 2026
is negative for every cell. This is recorded as a failure of the wider
target/stop/longer-horizon hypothesis, not as an inconclusive tie. No
production change.

### 17.6 Caveats

- **F1 dropped:** the panel starts 2024-10-04, so the protocol's "train through
  2023, test 2024" fold is infeasible; OOS is 2025+2026 only (two calendar
  folds, not the protocol's three). This is recorded in Section 16.1.
- **Spread is an estimate, not a feed.** Corwin-Schultz is noisy and is treated
  conservatively as a round-trip cost; the impact term uses the engine formula
  with a Rs 100,000 position. For larger size, impact rises. S0/S1 are shown so
  the reader can separate the geometry effect from the cost assumption - but
  even S0 is negative for all 48 cells, so the sign of the conclusion does not
  depend on the spread estimate.
- **All paid bars, no entry-signal filter.** The exit is evaluated on every
  scored bar; a score-filtered subset (e.g. top quintile) could differ. Section
  15 and the D1 studies already show the long-only top bucket is near
  break-even at best.
- **No intraday/queue modelling.** Fills are at the next open or the barrier
  price, stop-first on same-bar target+stop, gap-aware.
- **Selection metric** is mean net EV. A different objective (EV/day, drawdown)
  could pick another cell, but none is positive under any metric shown.

### 17.7 Reproduction

```powershell
$env:STOX_CALIBRATION_CACHE = "$PWD\tools\calibration\.cache-history"
node tools/calibration/d7-exit-study.cjs --reps=2000   # -> out/d7-exit-study.json
```

Selects on train only (Section 16.2), applies the protocol's gap rejection,
prices all 48 cells through `forwardTargets`, attaches explicit impact and
Corwin-Schultz spread, runs week-clustered pairing and BH, and writes
`out/d7-exit-study.json`. It never writes to `src/` or `dist/`.

## 18. "Will this clear cost?" hurdle/meta-label study

**Status: pre-registered here before the harness was run.** Read-only; no `src/`
or `dist/` change. This is the different objective named at the end of Section
14.8 and Section 16.5: instead of ranking the cross-section and hoping the top
bucket is positive, model the event that matters directly - whether a trade
clears its round-trip cost.

### 18.1 Question

Can a model of `P(clear)` - the probability that a trade's realized net return is
positive after cost - select a subset of scored bars whose **out-of-sample mean
net return is positive**, where the ranking signals in Sections 12-14 and the
exit grid in Section 17 could not? Secondary: does a direct model of the level
(`E[yN]`) beat the hurdle classifier, and does either add anything to momentum?

### 18.2 Data and label

- Source: the same 90,154 priced bars as Sections 12-15, from the four
  `out/d1-xs-ev-<shard>-of-4.jsonl` shards (build in Section 12), merged on
  `(s, d)` with `out/d1-xs-delivery.jsonl` for `xs_dz60` and `logADV20`.
- Outcome: `yN`, the canonical D1 label (next-open entry, 1.5xATR target,
  1.8xATR stop clamped 1.5..6, 10-day horizon, 0.23893% statutory round trip).
  The shard field `yN` equals the panel `yNet` exactly on all 90,154 rows.
- Hurdle label: `clear = 1{yN > 0}` (the trade clears the statutory round trip).
- Cost variants: **S0** statutory (the label as-is). **S2** all-in =
  `yN - (2 * impact + spread)`, where `impact` is the engine
  `liquidityCostPct` formula per side at the signal bar (`impactCoef 0.5`,
  Rs 100,000 position, `adv = exp(logADV20)`) and `spread` is the Corwin-Schultz
  high-low estimate (trailing 120 pairs, per-bar median, floored at 0, capped at
  2%, treated as round-trip). Both inputs are computed per row and reported; they
  are never assumed zero. The app config has `slippage = 0` and
  `liquidity.enabled = false`, so S2 is the explicit all-in scenario, as in
  Section 17.
- Design inputs, computed before freezing this protocol: `P(clear) = 0.4907`,
  mean `yN | clear = +3.681`, mean `yN | not clear = -4.316`, mean `yN = -0.392`,
  so the break-even clear rate is **53.97%**. A selected subset must lift the
  clear rate by about 5 points without giving up the conditional payoff.

### 18.3 Folds

Identical to Sections 13 and 14: five expanding, purged test blocks.

| Fold | Test block | Train |
|---|---|---|
| F1 | 2025-04-01 .. 2025-06-30 | `d <= testStart - 21 days` |
| F2 | 2025-07-01 .. 2025-09-30 | same rule |
| F3 | 2025-10-01 .. 2025-12-31 | same rule |
| F4 | 2026-01-01 .. 2026-03-31 | same rule |
| F5 | 2026-04-01 .. 2026-08-28 | same rule |

Pooled OOS is the concatenation of the five test blocks. Hyperparameters,
coefficients, feature standardization and the selection coverage are fitted on
each fold's train block only.

### 18.4 Features (standardized on train only)

| Key | Definition |
|---|---|
| `momPct` | within-date percentile of `xs_mom252_21` (the shipped tilt's percentile) |
| `dz60` | `xs_dz60`, the delivery z-score percentile (926 rows missing; imputed to the train mean, i.e. z = 0) |
| `score_z` | production Entry Score |
| `logATR_z` | `log(atrPct)` |
| `logADV_z` | `logADV20` (Rs, log10) |
| `net_z` | engine expected net EV (`net`, statutory) |
| `pPos` | engine `pPositive` |

All features are known at the signal bar. `raw` and the seven pillars are not
used, to keep the model small and to avoid re-deriving the score.

### 18.5 Models (pre-registered, exactly three)

- **M1 `hurdle_ctx`** - logistic `P(clear)` on `[momPct, dz60, score_z,
  logATR_z, logADV_z]`. This is the hurdle model without the EV engine's own
  prediction.
- **M2 `hurdle_full`** - logistic `P(clear)` on `[momPct, dz60, score_z,
  logATR_z, logADV_z, net_z, pPos]`. This is the hurdle model with the engine's
  EV belief as context.
- **M3 `level_ols`** - OLS of `yN` on the M2 feature set, ranked by predicted
  level. This is the direct-level comparator, not a hurdle classifier; it is
  included so the study can say whether modelling the hurdle beats modelling the
  level.

Both logits use ridge `lambda = 1.0` on standardized features, IRLS, fixed
before the run. No feature selection, no weighting search.

Descriptive baselines, not in the BH family: production `score`, `momPct`,
`net`, `pPos`, and `dz60`, each ranked alone.

### 18.6 Selection rule (frozen on train)

Each ranker is turned into a long-only buy list by taking, on every date, the
top `k` fraction of names by that ranker's score (at least one name). The
coverage grid is fixed:

`k in {0.05, 0.10, 0.15, 0.20, 0.25, 0.30, 0.40, 0.50}`.

For each fold and each ranker, `k` is chosen on that fold's train block to
maximize the train mean `yN` (S0) of the selected rows, with a minimum coverage
of 5% and ties broken toward the larger `k`. The chosen `k` is then applied
unchanged to the fold's test block. Selection uses S0 so the evaluation cost S2
is not used to choose anything.

### 18.7 Metrics

- **Discrimination:** OOS AUC of M1/M2 for `clear`, Brier score vs the base-rate
  Brier, and the calibration slope of `clear` on the predicted probability.
- **Level:** OOS selected mean and median `yN`, S0 and S2; clear rate; and the
  hit-rate/payoff decomposition (`P(clear)`, mean `yN | clear`, mean
  `yN | not clear`).
- **Inference:** mean selected `yN2` with ISO-week-clustered standard error and
  two-sided t/p; number of the five folds with positive selected mean `yN2`.
- **Incremental to momentum:** paired weekly difference between the model's
  selected rows and the `momPct` top-`k` rows at the **same** `k`, week-clustered
  two-sided t/p.
- **Capacity:** participation p90 at Rs 100,000; share of rows above 1% of ADV.
- The exit, horizon and cost are unchanged, so drawdown and time-in-trade are
  identical to the current plan by construction; they are not re-litigated here.

### 18.8 Pass bar (all required, S2 primary)

1. Frozen model's selected pooled-OOS mean `yN2` > 0.
2. Week-clustered t >= 2 for that mean.
3. Selected mean `yN2` > 0 in at least 4 of 5 folds.
4. Beat `momPct` top-`k` at the same `k`: paired weekly difference > 0 with
   p < 0.05.
5. Benjamini-Hochberg q < 0.10 across the three-model family {M1, M2, M3} for
   the selected-mean test.

S0 levels are reported alongside every S2 number. A model that is positive only
under S0 has not cleared the all-in hurdle and does not pass.

### 18.9 Decision

- **Any model passes all five:** it is a *candidate selection rule only*. No
  production change ships without explicit user approval and a fresh-data
  retest. The final `k` and coefficients from the last train window are recorded.
- **None passes:** the hurdle/meta-label route is recorded as falsified on this
  data for this objective. No score, pillar, EV, label, threshold, gate, exit or
  ranking change follows.
- This study does not revisit the Section 17 verdict and does not change the
  shipped momentum tilt.

### 18.10 Caveats fixed in advance

- **Not virgin data.** Sections 12-17 already looked at this panel, including the
  OOS blocks. The hurdle is a different objective on the same rows, not a new
  sample; a passing result would still require a fresh window before shipping.
- **Overlapping 10-day outcomes.** Week clustering is used throughout; a per-row
  t would be far too optimistic.
- **The label is binary and noisy.** A trade that lands just above zero counts
  the same as a target hit; the decomposition in 18.7 is reported so the reader
  can see whether a lift comes from a higher clear rate or from the payoff tails.
- **Corwin-Schultz is an estimate, not a feed.** S0 is shown separately; the
  decision uses S2, so a sign that depends on the spread estimate is not treated
  as a pass.
- **Per-date top-`k`** is a simplified buy list: no sector, liquidity or
  correlation constraints. Capacity is reported, not optimized.

### 18.11 Results

Sample: 90,154 priced bars, 194 symbols, 475 dates (2024-10-04 .. 2026-08-28).
Base rates on the full panel: `P(clear) = 0.4907`, `P(clear2) = 0.4802`, mean
`yN = -0.3916`, mean `yN2 = -0.7252`, mean `yN | clear = +3.681`, mean
`yN | not clear = -4.316`, so the break-even clear rate is **53.97%**.

Explicit all-in costs (S2): statutory 0.2389%, impact median round trip
0.0186% (p90 0.0318%), Corwin-Schultz spread median round trip 0.3076%
(p10 0, p90 0.5986%), median S2 add-on **0.3262%** (p90 0.622%). Impact is
small because the universe is liquid; the spread is the dominant add-on.

Pooled OOS universe (F1-F5, 67,270 trades, 74 weeks): mean `yN2 = -0.4797`,
week-clustered t -2.22. The selection rules below improve on that level but do
not cross zero.

| Model | OOS mean S0 | OOS mean S2 | week t (S2) | p | folds > 0 | pooled AUC | mean fold AUC | vs mom diff | p | BH q | Pass |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| M1 `hurdle_ctx` | -0.004 | -0.379 | -1.23 | 0.219 | 2/5 | 0.476 | 0.511 | +0.143 | 0.452 | 0.339 | no |
| M2 `hurdle_full` | +0.054 | -0.312 | -1.05 | 0.293 | 2/5 | 0.483 | 0.518 | +0.174 | 0.370 | 0.339 | no |
| M3 `level_ols` | +0.035 | -0.338 | -0.96 | 0.339 | 2/5 | 0.486 | 0.521 | +0.167 | 0.379 | 0.339 | no |

The train-selected coverage is **5% in every fold for all three models** - the
smallest allowed bucket and the only place where the train edge lives. That is a
warning sign, not a result: on the OOS blocks the same top-5% list is negative
on an all-in basis.

Selected OOS mean `yN2` by fold:

| Fold | M1 | M2 | M3 |
|---|---:|---:|---:|
| F1 2025Q2 | +0.967 | +0.955 | +0.812 |
| F2 2025Q3 | -0.288 | -0.394 | -0.403 |
| F3 2025Q4 | -1.086 | -1.184 | -1.385 |
| F4 2026Q1 | -1.996 | -1.444 | -1.418 |
| F5 2026Q2-Q3 | +0.190 | +0.210 | +0.303 |

Two positive folds (F1, F5) and three negative ones (F2, F3, F4). The pooled
positive S0 level for M2 is carried by F1 and F5; it is not a stable edge.

Per-fold AUC (M2): 0.553, 0.531, 0.473, 0.516, 0.516. Four of five folds are
above 0.5, but only barely; F3 is below 0.5. The **pooled** AUC is below 0.5
because the fold base rates move (F1 58.9% clear, F4 39.9% clear) and the
probability levels are not comparable across folds. The per-fold number is the
fairer discrimination measure, and it is weak: mean 0.511 (M1), 0.518 (M2),
0.521 (M3). The calibration slopes are negative (M1 -0.58, M2 -0.40), so the
predicted probability is anti-calibrated out of sample. Brier is 0.254 for both
logits, slightly worse than the constant-forecast Brier implied by the OOS base
rate (about 0.250).

### 18.12 Why the hurdle fails: clear rate vs break-even

Selected decomposition, statutory (S0):

| Model | P(clear) selected | mean `yN` given clear | mean `yN` given not clear | mean `yN` |
|---|---:|---:|---:|---:|
| M1 | 0.522 | +3.644 | -3.993 | -0.004 |
| M2 | 0.524 | +3.583 | -3.835 | +0.054 |
| M3 | 0.517 | +4.055 | -4.267 | +0.035 |

The break-even clear rate is 0.5397. Even the best model lifts the clear rate
from 0.4907 to only 0.524, about 3.3 points, and needs about 5 points. The
conditional payoff barely improves: the clear/not-clear spread is roughly the
same as the base panel. The model is selecting a slightly better slice, not a
profitable one.

The all-in result follows mechanically. The best S0 mean is +0.054 (M2), with a
week-clustered t of 0.53 - not significant even before the spread. The S2
add-on is 0.326% median, which is about six times that S0 edge, so S2 is -0.312.
There is no cost scenario in which the selected list is both positive and
significant.

Baselines (same train-selected top-`k` procedure), for context:

| Ranker | k | OOS mean S0 | OOS mean S2 | week t (S2) | folds > 0 | AUC |
|---|---|---:|---:|---:|---:|---:|
| `score` | 0.10 | -0.071 | -0.385 | -2.05 | 2/5 | 0.491 |
| `momPct` | 0.05 / 0.10 | -0.043 | -0.361 | -1.65 | 2/5 | 0.519 |
| `net` (engine EV) | 0.10 / 0.05 | -0.179 | -0.577 | -2.65 | 1/5 | 0.509 |
| `pPos` (engine) | 0.10 | -0.190 | -0.565 | -2.61 | 1/5 | 0.512 |
| `dz60` (delivery) | 0.10 | -0.104 | -0.399 | -1.64 | 1/5 | 0.510 |

Momentum has the best standalone discrimination (AUC 0.519) and the least-bad
selected level, but its top bucket is still negative all-in. The engine's own
`net` and `pPos` are among the worst rankers here, consistent with the negative
calibration slope in Section 12.

### 18.13 Decision gates

| Gate | Required | M1 | M2 | M3 | Outcome |
|---|---|---|---|---|---|
| Selected pooled-OOS mean S2 > 0 | > 0 | -0.379 | -0.312 | -0.338 | **FAIL** |
| Week-clustered t >= 2 | >= 2 | -1.23 | -1.05 | -0.96 | **FAIL** |
| Positive in >= 4/5 folds | >= 4 | 2/5 | 2/5 | 2/5 | **FAIL** |
| Beat momentum at same k | diff > 0, p < 0.05 | +0.143, p 0.452 | +0.174, p 0.370 | +0.167, p 0.379 | **FAIL** |
| BH q < 0.10 | < 0.10 | 0.339 | 0.339 | 0.339 | **FAIL** |

All five gates fail for all three models. The model does beat momentum at the
same `k` by a small amount (+0.14 to +0.17 pp), but the difference is not
significant and both lists are negative.

**Verdict: FALSIFIED-KEEP-CURRENT.** The "will this clear cost" hurdle/meta-label
route does not produce a positive, significant, all-in buy list on this panel.
The best pre-registered model (M2) is +0.054 pp statutory (t 0.53) and -0.312 pp
all-in (t -1.05), positive in two of five folds, with no BH-significant result.
The direct-level comparator (M3) is the same story, so the failure is not the
hurdle formulation - the available features simply do not separate the
cost-clearing trades enough. No score, pillar, EV, label, threshold, gate, exit,
ranking or calibration change follows. The shipped momentum tilt is untouched.

### 18.14 What this does and does not rule out

- **Ruled out on this panel:** a hurdle model built from momentum, delivery,
  score, ATR, ADV, and the engine's `net`/`pPositive` can select a positive
  all-in subset. The discrimination is too weak (mean fold AUC about 0.52) and
  the all-in spread is several times the achievable S0 edge.
- **Not ruled out:** a hurdle model with genuinely new signal that clears the
  same bar - for example a point-in-time F&O/OI, event or order-flow feature
  with OOS AUC materially above 0.55 and a stable sign across folds. That is a
  new data route, not a re-weighting of these features.
- **Not ruled out:** a lower-cost execution route. The S0 result is only +0.054
  at t 0.53, so cost is not the only problem, but the spread is what makes the
  all-in sign decisively negative.
- **Not revisited:** the Section 17 exit verdict. The exit, horizon and cost are
  unchanged.

### 18.15 Reproduction

```powershell
$env:STOX_CALIBRATION_CACHE = "$PWD\tools\calibration\.cache-history"
node tools/calibration/d1-xs-hurdle.cjs --reps=2000   # -> out/d1-xs-hurdle.json
```

Reads the four `out/d1-xs-ev-<shard>-of-4.jsonl` shards and
`out/d1-xs-delivery.jsonl`, re-standardizes every feature on each fold's train
block, fits the two ridge logits and the direct-level OLS, chooses the per-date
top-`k` coverage on train, applies it to the fold's test block, attaches the
explicit impact and Corwin-Schultz spread, and runs week-clustered pairing and
BH. It writes `out/d1-xs-hurdle.json` and never writes to `src/` or `dist/`.
The artifact includes the per-fold AUC, Brier, coefficients, chosen `k`, selected
EV and the gate results. The run takes about 15 seconds.

## 19. Fresh holdout, robust inference, realistic spread

This section answers four methodological objections to Sections 12-18 before any
result is treated as final:

1. every prior OOS block had already been looked at, so none was a clean
   holdout;
2. the standard errors clustered on ISO week only, which handles cross-sectional
   correlation but not serial correlation, and does not let a name be its own
   cluster;
3. the spread cost was a Corwin-Schultz high-low estimate on daily bars, which is
   noisy and biased high for liquid names;
4. the mean net EV quoted in different sections is not on one basis.

### 19.1 Question

Does the negative all-in result from Sections 12-18 survive (a) a genuinely
untouched, forward-labelled holdout window, (b) HAC and two-way (week x name)
cluster inference, and (c) a realistic spread built from intraday data instead
of daily Corwin-Schultz? The purpose is confirmation, not a new rule. A holdout
pass is only a candidate and still requires explicit approval and a further
window; a holdout fail confirms keep-current on virgin data.

### 19.2 Data (frozen before run)

- Source: `tools/calibration/.cache` - the 60-name large-cap universe
  (`universe.cjs`) plus `^NSEI`, daily and hourly, through 2026-12-03, plus
  `tools/calibration/.cache-bhavcopy` extended to 2026-12-03 for delivery.
- Holdout entries: every index trading day from **2026-08-31 to 2026-11-18**
  inclusive (54 days). 2026-11-18 is the last date with a complete 10-trading-day
  forward bar in the cache. This window is strictly after the last §18 fold
  (which ends 2026-08-28) and was never used to choose any model, feature,
  threshold or `k`.
- Label: identical to §18 - `yN` = canonical net barrier return (statutory
  round-trip 0.23893%), next-open entry, target `1.5 x ATR%`, stop
  `clamp(1.8 x ATR%, 1.5, 6)`, horizon 10, stop-first same bar.
- Training: the 194-name panel (`out/d1-xs-ev-*.jsonl` merged with
  `out/d1-xs-delivery.jsonl`) truncated to `date <= 2026-08-10`. The 21-calendar-
  day purge matches §18 and keeps every training label window clear of the
  holdout.

### 19.3 Frozen rules

Models are re-fit exactly once, on the truncated training panel, standardized on
that train block, and applied unchanged to the holdout:

- M1 `hurdle_ctx`: ridge logit of `1{yN > 0}` on `[momPct, dz60, score, logATR,
  logADV]` (`lambda = 1`).
- M2 `hurdle_full`: adds `[net, pPos]`.
- M3 `level_ols`: ridge OLS of `yN` on the M2 feature set.
- Baselines (no fit): `score`, `momPct`, `net`, `pPos`, `dz60`.

The per-date top-`k` coverage `k` is frozen from the last §18 fold (F5):
M1/M2/M3 = 0.05, `score` = 0.10, `momPct` = 0.10, `net` = 0.05, `pPos` = 0.10,
`dz60` = 0.10. No `k` is re-selected on the holdout.

`momPct` is the within-date percentile of 12-1 momentum over the 60-name
holdout panel; `dz60` is the within-date percentile of the raw 60-day delivery
z-score. Both are the same rank transforms used in training, with fewer names.

### 19.4 Realistic all-in cost (S2)

The statutory cost is still 0.23893%. On top of it:

- **Impact** (per side, at the signal bar): engine `liquidityCostPct` form,
  `clamp(0.5 x atrPct x sqrt(100000 / adv), 0, 1)` with `adv = exp(logADV20)`,
  reported round trip as `2 x impact`.
- **Spread** (round trip), computed per name/date from trailing data only:
  - `roll`: Roll (1984) effective spread on hourly log returns,
    `2 x sqrt(max(0, -cov(r_t, r_{t-1})))` over the last 140 hourly bars;
  - `ar`: Abdi-Ranaldo (2017) on hourly log prices,
    `2 x sqrt(max(0, mean((c_t - eta_t)(c_t - eta_{t+1}))))`,
    `eta = log((high + low) / 2)`;
  - `cs`: the §18 Corwin-Schultz daily estimate, kept only as a benchmark;
  - `floor`: `max(1 bp, 2 ticks / price)`, with a 0.05 tick (large-cap
    liquidity floor);
  - **primary** = `max(median(roll, ar), floor)`.

`yN2 = yN - (2 x impact + spread)`. Every row reports `yN2` under `roll`, `ar`,
`median`, `cs`, and `floor` so the verdict cannot be an artefact of one
estimator. This is not vendor-quoted bid/ask; no intraday quote archive exists
locally, and the Fyers quote endpoint needs a live session token. It is a
strictly better-identified estimate than daily Corwin-Schultz, not true L1 data.

### 19.5 Inference

For each selected list, on the pooled holdout:

- plain mean and week-clustered t (as before, for comparability);
- **Newey-West HAC** standard error of the weekly-mean series, Bartlett kernel,
  `lag = 4` weeks;
- **two-way cluster** standard error (Cameron-Gelbach-Miller) on week and on
  symbol, `V = V_week + V_symbol - V_week.symbol`, with a `G/(G-1)` correction
  per component; this lets a name be its own cluster and absorbs residual
  serial correlation;
- ISO-week block bootstrap 95% CI (2,000 reps);
- monthly means (2026-09, 2026-10, 2026-11 partial) for sign stability.

### 19.6 Metrics and decision

Reported per rule: holdout mean `yN` and `yN2` (primary plus estimator
envelope), HAC t, two-way t, block-bootstrap CI, number of positive months,
selected `P(clear)` versus the break-even clear rate, and the full-universe
holdout mean as the do-nothing benchmark.

A rule is "holdout-positive" only if all of: selected mean `yN2 > 0` under the
primary spread; both HAC t and two-way t `>= 2`; at least 2 of 3 monthly blocks
positive. Even then it is a **candidate only** - not shipped, needs approval and
another window. Otherwise the §18 keep-current verdict stands on untouched data.

### 19.7 Caveats fixed in advance

- 60 large caps, not the 194-name panel; breadth is lower and the names are the
  most liquid, so this is the easiest possible cost environment. A failure here
  is strong; a pass here does not generalise to the full universe.
- One 54-day window; it is a confirmation sample, not a new five-fold study.
- The 60-name daily cache is Yahoo-adjusted while bhavcopy is raw; delivery
  features are self-normalised and the window is recent, so the effect is small,
  but `logADV` levels can differ slightly from training.
- `M&M.NS` is stored as `M_M.NS` in the symbol map; the harness maps it
  explicitly.

## 20. Net EV reconciliation across sections

### 20.1 Objective

Put every headline mean net EV from Sections 10-19 on one table with its exact
basis so the numbers can be compared without guessing why they differ.

### 20.2 Basis to report

For each cell: section, sample and window, universe, entry and horizon, label
(statutory or all-in), cost add-on, selection rule, and the mean net EV in
percentage points per trade. The reconciliation script reads the stored
artifacts where a number exists and otherwise transcribes the documented value
with its stated basis. It also prints the full-universe mean for each window so
"selected" and "universe" levels are never mixed. It writes
`out/d1-xs-ev-reconcile.json` and does not touch `src/` or `dist/`.



## 21. Nifty-250 5-year backtest + walk-forward (daily-only, app-default replication)

### 21.1 Objective

Run a backtest and walk-forward analysis on the new 5-year Nifty-250 offline
dataset using the app's current default parameters, then identify tuning
opportunities (what-if only) to improve winner-picking rates. This section is a
calibration report. No production scoring, threshold, gate, budget, label, or
exit change is made.

### 21.2 Data and scope

- Source: `tools/offline_ohlcv_5y` (daily/hourly/weekly JSON, Nifty 250 + NSEI).
- Converted by `tools/calibration/convert-offline-n250.cjs` into `.cache-n250`
  (245 series: 244 stocks + `^NSEI`, 290,986 daily bars, 2021-12-07..2026-12-07).
- 10 short-history names skipped by the converter (insufficient daily history):
  GROWW, ICICIAMC, ICICIPRULI, LENSKART, LGEINDIA, MEESHO, PIRAMALFIN, TATACAP,
  TMCV, VAML.
- Scored rows: `n250-build-rows.cjs` (full-history production
  `computeEntryScore`, daily-only path, no trailing-window approximation),
  sampled every 2nd trading date across all names (`dateStep=2`) for tractable
  O(history) scoring. 111,456 rows total; 107,796 rows after dropping the last
  15 dates for label completeness.
- Study window: 2022-12-22 .. 2026-09-30 | 244 names | 466 scored dates | 198
  ISO weeks.
- No point-in-time Nifty-250 membership (survivorship/constituent drift). Daily
  bars only for scoring/labels here (hourly offline volume is often 0; hourly
  starts 2024-12-09). No F&O/OI.

### 21.3 Replicated app defaults (BT2)

- Entry: next bar open (realistic).
- Target: 1.5 x ATR14% (ATR at entry bar). Holding: 10 trading days.
- Stop: none (`useStopLoss=false`), matching BacktestEngine default.
- Costs: 0.10% slippage + 0.05% brokerage per side (0.30% round trip).
- Winner: target touched (`appWin`), matching BT2. `appRet` is the net % return
  of that simulated trade.
- Economics comparator: production triple-barrier `ev` (stop
  clamp(1.8 x ATR%,1.5,6), 10 sessions, statutory round-trip cost) for
  comparability with Sections 12-19.
- Score gate reference: threshold 65 (app backtest default).

### 21.4 Baseline (universe, no score gate)

- App winner (1.5xATR/10d, no stop): win rate 44.15%, mean return +0.148%.
- Triple-barrier EV: mean -0.203% (net-of-cost negative).
- Mean score 35.28 (mean ATR% 2.91%). Score range 4.6 .. 64.2.
- Read: target-touch is near coin-flip with slightly positive gross return; the
  cost-aware EV is negative. Geometry dominates economics.

### 21.5 Mechanical diagnosis: default threshold selects nothing on this panel

Daily-only scoring (no hourly/MTF confidence input) gives confidence = 0 for all
rows, so the practical score ceiling is low on this path.

Score distribution (111,456 rows): >=65: 0; >=60: 81; >=55: 1,847; >=50: 7,940;
>=45: 24,726; >=40: 42,931.

Implication: the app default threshold (65) never triggers on this N250
daily-only panel. "No winners picked" at default is a score-scale / gate
mismatch for this path, not evidence that ranking is absent. Any threshold
change is a production change and needs approval + pre-registered validation.

### 21.6 Ranking signal (daily cross-sectional, week-clustered)

| Signal vs target | mean IC | t | p | % positive days | weeks |
|---|---:|---:|---:|---:|---:|
| score vs appRet | 0.0363 | 4.59 | 0.0000 | 68.2% | 198 |
| score vs appWin (binary) | 0.0029 | 0.45 | 0.3259 | 54.0% | 198 |
| score vs EV (triple-barrier) | 0.0116 | 1.63 | 0.0513 | 55.1% | 198 |
| raw score vs appRet | 0.0371 | 4.73 | 0.0000 | 68.2% | 198 |
| momentum 12-1 vs appRet | 0.0714 | 7.28 | 0.0000 | 71.7% | 198 |
| momentum 12-1 vs EV | 0.0184 | 1.67 | 0.0479 | 59.1% | 198 |

The score has a small but real return-ranking signal; hit-rate (binary win) and
net-EV signal are weak. Momentum ranks returns more strongly than the score.

### 21.7 Threshold what-ifs (candidate only)

| Rule | n (share) | win rate | lift vs 44.15% | mean ret | mean EV | lift p (week bootstrap) |
|---|---:|---:|---:|---:|---:|---:|
| score >= 60 | 79 (0.07%) | 37.97% | -6.18pp | -0.683% | -0.812% | 0.84 |
| score >= 55 | 1,847 (1.71%) | 45.59% | +1.44pp | +0.331% | -0.234% | 0.18 |
| score >= 50 | 7,940 (7.37%) | 45.87% | +1.72pp | +0.431% | -0.149% | 0.07 |
| score >= 45 | 24,193 (22.4%) | 44.62% | +0.47pp | +0.226% | -0.221% | n/a |
| score >= 40 | 42,070 (39.0%) | 44.97% | +0.82pp | +0.268% | -0.157% | n/a |

No threshold clears p < 0.05 for win lift and none makes EV positive. >=50 is the
best simple point ( +1.72pp, p=0.07 ) but still EV-negative. >=60 is too sparse.
Threshold-family BH-FDR survivors: none.

### 21.8 Ranking / top-decile what-ifs (per day)

| Ranker | top decile win | top 10 win | top decile mean ret |
|---|---:|---:|---:|
| momentum_only (12-1) | 46.33% | 46.35% | +0.366% |
| pillar_drop_pull_swing | 45.12% | 44.03% | +0.222% |
| pillar_regime | 45.02% | 44.85% | +0.253% |
| production_plus_tilt | 44.83% | 45.28% | +0.257% |
| production_score | 43.94% | 44.27% | +0.238% |
| raw_score_pre_class_cap | 43.73% | 43.52% | +0.204% |
| bottom decile (score) | 43.12% | - | +0.094% |
| universe | 44.15% | - | +0.148% |

Momentum ranks best; production score top-decile is slightly below universe win
rate but above universe/bottom return. Tilt improves ranking modestly over raw
production score (and beats score top-decile in 7/9 half-year folds).

### 21.9 Pillar diagnostics (univariate and marginal IC)

Marginal IC = rank residual of pillar after production-score rank, correlated
with return rank (independent contribution).

| Pillar | mean frac | win/loss mean | uni IC (t) | marginal IC (t) |
|---|---:|---:|---:|---:|
| regimeAlignment | 0.680 | 0.697 / 0.667 | +0.060 (5.97) | +0.051 (5.87) |
| swingPotential | 0.319 | 0.308 / 0.328 | +0.030 (4.87) | +0.031 (5.62) |
| trendHealth | 0.645 | 0.653 / 0.638 | +0.018 (2.36) | -0.019 (-2.98) |
| rangeAdequacy | 0.394 | 0.395 / 0.394 | +0.005 (0.92) | -0.021 (-3.34) |
| pullbackQuality | 0.912 | 0.910 / 0.914 | -0.020 (-3.84) | -0.012 (-2.58) |
| breakoutContinuation | 0.052 | 0.052 / 0.052 | -0.007 (-1.66) | -0.020 (-5.02) |
| confidence | 0.000 | 0 / 0 | n/a | n/a (daily-only path) |

Signals: regime and swing carry positive independent ranking value. Pullback is
negative on this panel/label; breakout/range add no positive marginal value;
trend flips negative marginally once the rest of the score is accounted for.
Confidence is structurally absent in daily-only scoring.

### 21.10 Momentum tilt what-if

- Momentum 12-1: strongest ranker (IC 0.071, top-decile 46.33%).
- Production + exact momentum tilt (`(2*cdf-1)*5`, clamped, gate-reapplied)
  improves top-decile win to 44.83% and beats production top-decile in 7/9 folds.
- At threshold 65 the tilt is not actionable (base selects 0; tilted selects 24,
  29.17% win, EV -1.369%) because the base score ceiling binds.
- Momentum remains the only shipped production change; this confirms its ranking
  value but does not justify an EV overlay or a threshold change.

### 21.11 Target / horizon what-if (universe, app costs)

| target x hold | universe win | universe mean ret |
|---|---:|---:|
| 1.0 x 5 | 41.98% | -0.189% |
| 1.0 x 10 | 58.51% | +0.042% |
| 1.0 x 15 | 66.70% | +0.165% |
| 1.5 x 5 | 26.55% | -0.149% |
| 1.5 x 10 (default) | 44.15% | +0.148% |
| 1.5 x 15 | 54.12% | +0.321% |
| 2.0 x 5 | 16.42% | -0.129% |
| 2.0 x 10 | 32.72% | +0.220% |
| 2.0 x 15 | 43.19% | +0.421% |

Geometry moves hit-rate/return materially. 1.5x15 and 2.0x15 improve
universe-level return but are not score-conditioned, not cost-complete vs S2,
and not a pre-registered exit decision (SS16/17 KEEP-CURRENT). No target/hold
change is made.

### 21.12 Walk-forward fitted reweights (expanding half-years, OOS)

Ridge-fitted pillar (and pillar+momentum) weights, scored OOS by half-year top
decile, are inconsistent (some folds better, some worse; IC unstable, often
negative). No fitted scheme passes a consistency/net-EV gate. Not a production
candidate.

### 21.13 BH-FDR / gates

- Threshold family: no survivors (q < 0.10).
- Target/hold family: no survivors.
- Ranking IC family: score/momentum/raw ICs pass (signal exists); several
  rankers pass IC FDR, but no rule demonstrates positive net EV.
- Fold consistency (9 half-years): IC>0 8/9; tilt>score top-decile 7/9;
  threshold-65-vs-universe not testable (0 picks).

### 21.14 Verdict and candidate recommendations (NOT applied)

Verdict: KEEP CURRENT production settings. The score has weak but real
return-ranking signal; momentum has stronger ranking signal. The app-default
threshold 65 is mismatched to the daily-only score scale on this panel (selects
nothing) - this explains poor/no winner picking at default, but changing it is a
production decision.

Candidates for a future pre-registered test (no production change now):
1. Evaluate a rank-based selection (top-decile / top-N per day) or a lower
   calibrated gate near 50 for the daily-only path; require net-EV and
   consistency gates.
2. Keep momentum tilt (already shipped). Consider momentum as a ranking overlay
   only; no EV bucketing relabel.
3. Re-examine pullback/breakout/range/trend weights (negative/zero marginal IC)
   only under a pre-registered walk-forward redesign with cost-complete gates.
4. Treat confidence=0 daily-only scores as a different scale from MTF scores;
   any live threshold must be path-aware and validated separately.
5. Exit geometry remains KEEP-CURRENT per SS17; do not adopt 1.5x15/2.0x15
   without the pre-registered D7-style gate.

### 21.15 Reproduction

```powershell
node tools/calibration/convert-offline-n250.cjs
$env:STOX_CALIBRATION_CACHE = "$PWD\tools\calibration\.cache-n250"
node tools/calibration/n250-build-rows.cjs --shard=0 --of=4 --dateStep=2 --outPrefix=n250rows
node tools/calibration/n250-build-rows.cjs --shard=1 --of=4 --dateStep=2 --outPrefix=n250rows
node tools/calibration/n250-build-rows.cjs --shard=2 --of=4 --dateStep=2 --outPrefix=n250rows
node tools/calibration/n250-build-rows.cjs --shard=3 --of=4 --dateStep=2 --outPrefix=n250rows
node tools/calibration/n250-wf-study.cjs --reps=2000 --minNames=20 --dropLast=15
Remove-Item Env:\STOX_CALIBRATION_CACHE
```

Artifacts: `out/n250rows-*-of-4.jsonl`, `out/n250-study.json`,
`out/n250-study.log`. Harness only; no `src/` or `dist/` changes.

## 22. v41 production defaults (2026-12-07, user-directed; NOT study-validated)

### 22.1 Directive

The N250 study verdict in SS21 remains KEEP CURRENT. The owner then explicitly
directed a production change, including labels and exits, overriding the "no
production change now" recommendation. This section records exactly what was
shipped and how well it is supported. It does not retroactively make the change
study-validated.

Two things were being conflated and are separated here:

- Score quality (rank information): weak but positive in SS21; the reweight
  below is the best available candidate, not a proven edge.
- Win rate: the app's "win" is the forward target being touched before the
  hold expires. A closer target / longer hold raises the win rate by
  construction. That is a geometry change, not alpha.

### 22.2 What changed (`SCORE_CONFIG_VERSION` 40 -> 41)

Pillar budgets (sum 100):

| pillar | v40 | v41 |
|---|---|---|
| rangeAdequacy | 35 | 35 |
| confidence | 25 | 10 |
| trendHealth | 15 | 12 |
| pullbackQuality | 10 | 8 |
| swingPotential | 5 | 15 |
| breakoutContinuation | 5 | 5 |
| regimeAlignment | 5 | 15 |

Regime sub-weight: `regimeAlignment.rs` 8 -> 12, `rsSaturation` 12 -> 18 so the
raised budget is usable. Confidence is the funding source because daily-only
bars carry no confidence evidence (D1 already gives it 0 points and caps
daily-only classification at WATCHLIST); 25 points of budget that daily-only
cannot earn was suppressing the whole scale.

Entry labels: 85/72/55/40 -> 60/52/42/34 (STRONG_BUY/BUY/WATCHLIST/NEUTRAL).

Exit labels (new `exitClassification` block, now read by `classifyExitScore`
and `integratedExitDecision`): URGENT_EXIT 78, EXIT 60, PARTIAL_EXIT 48,
REDUCE_POSITION 35, MONITOR 22 (previous 85/65/50/35/22). The "entry score
collapsed" rule now uses `classification.neutral` / `classification.buy`
instead of hardcoded 40/65.

Trade geometry defaults: `forwardSim.targetATR` 1.5 -> 1.0, `horizonDays`
10 -> 15. Auto selection gate for the daily-only path 50 -> 45 (later moved
to 52, see SS24); MTF path stays `max(60, user threshold)`; `BacktestEngine`
threshold fallback 65 -> 45 -> 52.

Rationale for 1.0xATR/15d: on the full N250 grid it has the highest win rate
among the positive-net cells (66.9%) and a higher mean net per trade than the
previous 1.5xATR/10d (+0.192% vs +0.163%). Longer holds at 1.5xATR had a higher
mean net but a much lower win rate. The 8-symbol production-config check does
not reproduce the mean-net gain, so the win-rate gain should be read as barrier
geometry, not a profitability claim. SS23 reruns this at full capacity: the
66.92% win rate reproduces, but the triple-barrier EV is negative for both
geometries and the no-stop mean-net gain is only +0.03 pp.

### 22.3 Evidence actually used

Full N250 grid (111,456 rows, old score components; outcome labels are
score-independent so the grid is valid for the geometry question). "Mean net"
here is the app target-touch return with no stop and costs included:

| geometry | universe win | universe mean net | score>=60 win | score>=60 mean net |
|---|---|---|---|---|
| 1.0xATR / 15d | 66.9% | +0.192% | 67.7% | +0.563% |
| 1.5xATR / 10d | 44.4% | +0.163% | 44.4% | +0.563% |

Pillar reweight marginal IC (daily-only, SS21 table): regime +0.051,
swing +0.031, others flat to negative. That is why regime and swing are the
only raised budgets.

Production-config validation (`tools/calibration/validate-defaults.cjs`,
8 liquid names, every 15th bar, 1,176 samples, v41 weights and labels):

```
Universe:
  1.0xATR/15d (shipped)   n=1176 win=64.7% ret=-0.152%
  1.5xATR/10d (previous)  n=1176 win=42.9% ret=-0.159%
score >= 45 (14% of bars):
  1.0xATR/15d             n=163  win=58.9% ret=-0.647%
  1.5xATR/10d             n=163  win=37.4% ret=-0.574%
```

Read this honestly: the win rate rises sharply, mean net is essentially flat,
and on this subset higher scores do not improve win rate. The subset is small
and dominated by 2026 (negative for both geometries). This is exactly why the
study verdict stays KEEP CURRENT.

### 22.4 Validation status and rollback

- Not validated: no pre-registered walk-forward net-EV >= 0, no BH-FDR
  q < 0.10, fewer than 4/5 positive folds. SS21 2025-2026 folds remain negative.
- SS23 reruns this at full capacity and 1.0xATR/15d. The win-rate gain
  reproduces exactly (66.9%), but the triple-barrier net EV does not improve:
  it is negative for both geometries and 1.0xATR/15d is worse than 1.5xATR/10d
  because the stop stays at 1.8xATR while the target moves closer.
- In-sample win-rate improvement is real but mostly geometric (1.0xATR target
  vs 1.5xATR). It is not evidence of a better stock picker.
- SS24 then moved the daily-only gate from 45 to 52 at the owner's direction.
  That is a selection change on top of the same negative-EV universe; it does
  not make the net-EV verdict positive.
- Rollback: Score Config -> "Load previous v40 weights" restores pillar budgets
  and the RS sub-weight. Trade geometry must be set back manually
  (targetATR 1.5, horizonDays 10), and labels via the classification fields.
  Bumping `SCORE_CONFIG_VERSION` back is not required; stale configs are
  version-keyed and will be discarded on the next bump.

### 22.5 Reproduction

```powershell
$env:STOX_CALIBRATION_CACHE = "$PWD\tools\calibration\.cache-n250"
node tools/calibration/validate-defaults.cjs
# or a smaller pass:
node tools/calibration/validate-defaults.cjs --symbols=RELIANCE.NS,TCS.NS --step=120
Remove-Item Env:\STOX_CALIBRATION_CACHE
```

The scripted patch used to apply v41 was a one-off and is intentionally not
kept; the shipped values are asserted in `tools/calibration/validate-defaults.cjs`
output (`v41`, pillar budgets, labels) and in the app Score Config panel.

## 23. v41 geometry at full capacity: does the net-EV picture survive?

### 23.1 Question

SS22 shipped 1.0xATR / 15 sessions on the strength of the app's target-touch
win rate. This section reruns the N250 panel at full capacity at that geometry
to answer one question: does the production triple-barrier net EV hold out of
sample, or was the improvement only barrier geometry?

### 23.2 Method

Harness: `tools/calibration/n250-wf-v41.cjs` (read-only, writes
`tools/calibration/out/n250-v41-wf.json`).

- Reuses the 111,456 scored rows from `n250-build-rows.cjs` (244 names, 480
  sampled dates, 2022-12-22 .. 2026-11-12) rather than re-scoring, so the
  pillar points are unchanged. 111,212 rows have a complete 15-session forward
  window and enter the analysis.
- Rebuilds the v40 and v41 final scores from the stored pillar points. The v40
  rebuild matches the stored v40 score exactly (mean abs diff 0.0, max 0.0),
  including the spike and index-downtrend caps.
- Recomputes the production triple-barrier label at both geometries from real
  candles with the engine's own Wilder ATR14. The recomputed 1.5xATR/10d EV
  matches the stored `ev` (mean abs diff 0.0000, max 0.0043 pp).
- Keeps the app winner label separate from the barrier winner:
  - `appWin` / `appRet`: target touched, **no stop**, hold to horizon, 0.10%
    slippage + 0.05% brokerage per side.
  - `barrierWin` / `barrierEV`: production triple-barrier, target before a
    `clamp(1.8xATR, 1.5, 6)` stop, statutory round-trip cost.

Barrier EV is the risk-adjusted diagnostic. `appRet` is what the app's
no-stop BT2 simulation would earn.

### 23.3 Universe result

| geometry | app win | app mean net | barrier win | barrier mean EV |
|---|---|---|---|---|
| 1.0xATR / 15d (shipped) | 66.92% | +0.191% | 61.10% | -0.276% |
| 1.5xATR / 10d (previous) | 44.37% | +0.161% | 43.79% | -0.191% |

The SS22 win-rate claim reproduces exactly (66.92% vs the 66.9% grid cell).
The no-stop mean return is only 0.03 pp better. Barrier EV gets **worse**:
moving the target from 1.5xATR to 1.0xATR while leaving the stop at 1.8xATR
changes the payoff from risking 1.8 to make 1.5 into risking 1.8 to make 1.0.
That lowers EV even though more targets are touched.

### 23.4 Rules and gates at 1.0xATR / 15d

| rule | n | share | app win | app mean net | barrier EV | EV week-t |
|---|---|---|---|---|---|---|
| v41 score >= 45 (v41 ship gate, superseded by 52) | 45,943 | 41.3% | 67.86% | +0.361% | -0.207% | -2.14 |
| v41 score > 45 (ex-cap) | 34,851 | 31.3% | 69.46% | +0.566% | -0.092% | -1.41 |
| v41 score == 45 (index cap) | 11,100 | 10.0% | 62.81% | -0.284% | -0.572% | -1.28 |
| v41 score >= 52 (BUY label) | 26,463 | 23.8% | 69.99% | +0.664% | -0.071% | -1.14 |
| v41 top decile per day | 11,177 | 10.0% | 66.79% | +0.441% | -0.202% | n/a |
| v40 weights >= 45 | 24,639 | 22.2% | 68.11% | +0.308% | -0.272% | -2.89 |
| old gate >= 65 | 0 | 0.0% | n/a | n/a | n/a | n/a |

Two facts stand out:

1. The old gate of 65 selected **zero** rows on the full daily-only panel.
   The previous production configuration was effectively no-trade here, which
   is why lowering the gate was necessary. SS21.5 saw the same thing on the
   smaller panel.
2. The v41 gate of 45 is exactly the index-downtrend cap value. More below.
   The gate was moved to 52 in SS24, which removes that population entirely.

### 23.5 The v41 gate of 45 sits on the index-downtrend cap

`computeEntryScore` caps an index-downtrend bar at 45 unless the stock is a
relative-strength leader:

```
var isLeader = (sn.c > sn.sma200) && (sn.rsMansfield !== null && sn.rsMansfield > 0);
if (!isLeader) finalScore = Math.min(finalScore, 45);
```

But `buildEntrySnapshot` never populates `sn.sma200` (only `buildTFSnapshot`
does), so `sn.c > undefined` is always false and the leader override is dead.
This is pre-existing, not introduced by v41. Every index-downtrend bar is
therefore capped at 45, regardless of relative strength.

On this panel 28.86% of bars are index-downtrend bars, and 24.14% of the
`score >= 45` picks are exactly 45, i.e. auto-selected by the cap rather than
by their own score. Those picks are materially worse:

| pick type | app win | app mean net | barrier EV |
|---|---|---|---|
| exactly 45 (cap) | 62.81% | -0.284% | -0.572% |
| above 45 | 69.46% | +0.566% | -0.092% |

A one-point gate change (>= 46) removes the cap population. Moving to 52
(BUY) gives the best selected barrier EV in the table (-0.071%), still below
zero but less than a third of the -0.207% at 45. The alternative is to fix
`sn.sma200`; that is a real scoring change and would need its own validation.

### 23.6 Fold consistency (net barrier EV, 1.0xATR / 15d)

| fold | gate >= 45 | top decile | universe |
|---|---|---|---|
| 2022H2 | +0.093% | +0.116% | +0.086% |
| 2023H1 | -0.026% | -0.117% | -0.060% |
| 2023H2 | +0.376% | +0.442% | +0.362% |
| 2024H1 | +0.003% | -0.075% | -0.014% |
| 2024H2 | -0.582% | -0.655% | -0.665% |
| 2025H1 | -0.762% | -0.419% | -0.551% |
| 2025H2 | -0.224% | -0.046% | -0.264% |
| 2026H1 | -0.398% | -0.174% | -0.432% |
| 2026H2 | -0.623% | -0.677% | -0.634% |

Positive folds: gate 3/9, top decile 2/9. The gate beats the universe average
in 8/9 folds, so the score does add relative information; the universe itself
is negative after the stop and costs. Every fold from 2024H2 onward is
negative for all three columns.

### 23.7 Expanding-window reweights

Refitting the pillar weights on prior half-years and testing on the next one
does not beat the shipped weights: the fitted-EV score has a higher top-decile
EV in only 2/8 test folds, the fitted-win score in 3/8. Production's own top
decile is positive in 1/8. There is no stable data-driven reweight here that
would rescue net EV.

Ranking diagnostics for the v41 score at 1.0xATR / 15d:

| target | mean IC | week-t |
|---|---|---|
| barrier EV | +0.066 | +7.03 |
| app net return | +0.128 | +12.44 |
| app win (0/1) | -0.004 | -0.60 |

The score ranks return magnitude (it avoids the worst losers) but carries
almost no information about the probability of touching a 1.0xATR target.

### 23.8 Verdict

- Win rate: the improvement is real and reproduces exactly, but it is barrier
  geometry. A closer target over a longer hold touches more often by
  construction.
- Net EV: it does **not** hold out of sample. Both geometries are negative, and
  1.0xATR / 15d is worse than 1.5xATR / 10d on barrier EV because the stop was
  not moved with the target. The last five half-year folds are negative.
- The app's no-stop net return is slightly better at 1.0xATR / 15d
  (+0.191% vs +0.161%), but that metric hides tail risk and is not a
  risk-adjusted edge.
- No expanding-window reweight produces a stable out-of-sample improvement.

If the objective is win rate, keep 1.0xATR / 15d but move the daily-only gate
off the cap: 52 is best in this run, 46 is the minimum that removes the capped
population. If the objective is net EV, neither geometry is validated and
1.5xATR / 10d is less negative.

### 23.9 Reproduction

```powershell
$env:STOX_CALIBRATION_CACHE = "$PWD\tools\calibration\.cache-n250"
node tools/calibration/n250-wf-v41.cjs --reps=2000
# -> tools/calibration/out/n250-v41-wf.json (+ console table)
Remove-Item Env:\STOX_CALIBRATION_CACHE
```

Runtime is about 2.5-5 minutes depending on disk cache. The script is a
harness: it does not write to `src/` or `dist/`.

## 24. Daily-only gate moved to 52 (2026-12-07, user-directed)

### 24.1 Directive

The owner asked for the daily-only auto-selection gate to move from 45 to 52
after v41 shipped. This section records that change. It is a selection change,
not a net-EV validation. The shipped v41 score is unchanged; only the gate that
decides which scored bars are auto-selected on the daily-only path moved.

### 24.2 What changed

- Daily-only `autoSelect` branch: threshold 45 -> 52. The reason string is
  `daily-only path -> threshold 52 (v41 scale, BUY label; excludes index-cap rows)`.
- `BacktestEngine` threshold fallback: 45 -> 52.
- Persisted backtest input version: `_v` 41 -> 42, so stale saved inputs are
  discarded instead of silently reusing the old gate.
- MTF path unchanged: `max(60, user threshold)`.
- `SCORE_CONFIG_VERSION` stays at 41.

### 24.3 Evidence

N250 momentum harness (`n250-mom-wf.cjs`, all rows, 1.0xATR / 15d, statutory
round-trip cost 0.23893%, barrier EV in percent per trade):

| rule | n | share | app win | app mean net | barrier EV | week t |
|---|---|---|---|---|---|---|
| gate 52, fixed v41 score | 34,176 | 30.7% | 68.48% | +0.445% | -0.166% | -1.92 |
| gate 52, pre-fix capped cohort | 26,463 | 23.8% | 69.99% | +0.664% | -0.070% | -1.19 |

The pre-fix cohort was narrower because an index-downtrend bug interacted with
the gate. The `sma200` fix rescued 9,781 index-downtrend RS-leader rows, and the
fixed gate now keeps them. That makes gate 52 less selective than the accidental
cohort and moves its barrier EV from -0.070% to -0.166%. Both are negative.

The 8-symbol production-config validator (`validate-defaults-gate52.log`, 512
scored bars) selects 11 bars at score >= 52 (2%), app win 54.5%, app mean net
-0.927%. That sample is too small to confirm or refute the full panel; it only
shows that 52 is not obviously better on liquid large caps.

### 24.4 Verdict

Gate 52 is a user-directed selection change consistent with removing the capped
population. It is not evidence of positive net EV. v41 remains a screening
score, not a validated positive-EV selector.

Rollback: restore the daily-only gate to 45 and bump `_v` again.

### 24.5 Reproduction

```powershell
$env:STOX_CALIBRATION_CACHE = "$PWD\tools\calibration\.cache-n250"
node tools/calibration/n250-wf-mom.cjs --reps=2000
node tools/calibration/validate-defaults.cjs
Remove-Item Env:\STOX_CALIBRATION_CACHE
```

## 25. vNext entry architecture: cross-sectional ranks, separate setup rank, and cost-complete net EV

### 25.1 Question

Can replacing the fixed 100-point pillar budgets with cross-sectional feature
ranks, a separate setup rank, and a net-EV decision model beat v41 and the
universe after explicit spread and market impact?

This is a research-only harness. It does not change `src/` or `dist/`.

### 25.2 Pre-registration

Written before the full run:

- Panel: the stored N250 rows in `tools/calibration/out/n250rows-*-of-4.jsonl`,
  cached daily candles in `.cache-n250`.
- Label: canonical 1.0xATR / 15-session triple-barrier all-in net EV. Statutory
  round-trip cost is 0.23893%. The harness adds 5 bp per side spread and 5 bp
  per side impact, for an all-in round trip of 0.43893%. Spread and impact are
  never left at zero silently.
- Features: 18 measurements ranked inside each date's cross-section (momentum
  12-1, 1M/3M/6M/1Y returns, RS/Mansfield, ADX, RSI, ATR%, volume ratio,
  pullback, breakout, ADV20, turnover trend, distance to SMA50/SMA200, trend
  efficiency, 20-day range), six legacy pillar fractions ranked inside the
  cross-section, and raw index-downtrend. 25 model inputs total.
- Models:
  - `netEV`: ridge on all-in net EV, the primary decision model.
  - `netEVHurdle`: logistic target-first hit probability times ridge
    conditional all-in win EV and conditional all-in loss EV.
  - `setupReturn`: ridge on the app no-stop target-touch return.
  - `setupHit`: logistic on target-first barrier hit.
  - `setupRank`: mean of the cross-sectional percentile ranks of `setupReturn`
    and `setupHit`. It is reported separately from net EV.
- Risk flags: low momentum (`mom121` rank < 0.25), low liquidity (ADV20 below
  Rs 5 crore), index downtrend. Flags are explicit row attributes, not hidden
  score deductions.
- Folds: expanding training, test blocks 2023H2 through 2026H2, 21-calendar-day
  purge before each test block, at least 20 names per date, ridge lambda 5,
  1% winsor on the label.
- Primary arm: `vnext_ev_top10_risk`, the top decile of predicted all-in net EV
  among risk-eligible rows on each date.
- Pass bar, all required: OOS mean all-in EV > 0; week-clustered t >= 2;
  positive in at least 5 of 7 folds; beats the universe in at least 5 of 7
  folds; beats v41 gate 52 in at least 5 of 7 folds; BH-FDR q < 0.10 for the
  paired weekly difference versus the universe; week-block bootstrap 95% CI
  lower bound > 0.
- Multiple testing: Benjamini-Hochberg across the 13 non-universe arms,
  separately for the universe and gate-52 comparisons.
- No score tilt is used in the EV calibration label or in the EV model. There is
  no momentum EV overlay; momentum appears only as a feature and as a flag.

### 25.3 Panel

111,212 usable rows, 244 names, 480 dates, 2022-12-22 through 2026-11-12.
96,577 rows fall in the seven OOS folds. 244 rows were dropped because the
cached context was incomplete. Statutory cost 0.2389%, all-in cost 0.4389%.

### 25.4 OOS results

EV is all-in net percent per trade. `win` is the app target-touch win rate;
`barWin` is the triple-barrier target-first hit rate. `qU` is the BH-FDR q
versus the universe.

| arm | n | share | EV | 95% CI | week t | qU | win | barWin |
|---|---|---|---|---|---|---|---|---|
| universe | 96,577 | 100.0% | -0.510% | [-0.716, -0.310] | -4.45 | n/a | 66.53% | 60.57% |
| v41 gate 52 | 30,337 | 31.4% | -0.387% | [-0.616, -0.172] | -3.37 | 0.023 | 68.26% | 61.69% |
| v41 top decile | 9,682 | 10.0% | -0.455% | [-0.698, -0.224] | -3.37 | 0.284 | 65.99% | 60.28% |
| momentum top quartile | 24,324 | 25.2% | -0.483% | [-0.744, -0.230] | -3.49 | 0.684 | 67.18% | 59.75% |
| gate 52 + avoid low momentum | 28,887 | 29.9% | -0.382% | [-0.610, -0.164] | -3.31 | 0.023 | 68.29% | 61.77% |
| vnext EV top decile | 9,682 | 10.0% | -0.461% | [-0.694, -0.233] | -3.63 | 0.516 | 66.06% | 60.23% |
| vnext EV top decile + risk | 7,242 | 7.5% | -0.391% | [-0.626, -0.153] | -2.99 | 0.152 | 66.56% | 60.83% |
| vnext EV top decile + risk + no index downtrend | 4,998 | 5.2% | -0.339% | [-0.608, -0.068] | -2.47 | 0.667 | 66.97% | 60.86% |
| vnext core-only EV top decile + risk | 7,242 | 7.5% | -0.332% | [-0.563, -0.095] | -2.52 | 0.023 | 67.25% | 61.60% |
| vnext hurdle EV top decile + risk | 7,242 | 7.5% | -0.382% | [-0.645, -0.114] | -2.65 | 0.204 | 66.94% | 60.58% |
| vnext setupRank top decile + risk | 7,242 | 7.5% | -0.409% | [-0.652, -0.170] | -3.10 | 0.204 | 68.81% | 62.10% |
| vnext setup screen + EV top decile + risk | 3,701 | 3.8% | -0.408% | [-0.684, -0.143] | -2.59 | 0.248 | 65.82% | 60.42% |
| vnext hit-probability top decile + risk | 7,242 | 7.5% | -0.489% | [-0.685, -0.297] | -4.77 | 0.738 | 67.40% | 62.08% |
| vnext momentum-only EV top decile + risk | 7,242 | 7.5% | -0.600% | [-0.882, -0.338] | -4.08 | 0.204 | 66.78% | 59.39% |

No arm has positive all-in EV. The primary arm is -0.391%, CI
[-0.626, -0.153], week t -2.99, q versus universe 0.152. It beats the universe
in 6 of 7 folds and gate 52 in 6 of 7 folds, but that only means it is a less
bad subset of a negative-EV universe. It fails every positive-return condition
in the pass bar.

The core-only EV model is the least negative vNext arm at -0.332%. Its q versus
the universe is 0.023 after BH, but its confidence interval is entirely below
zero, it is positive in only 1 of 7 folds, and it does not beat gate 52 with
statistical significance (q = 0.652). The hurdle decomposition improves rank IC
but not the selected tail: -0.382%.

The momentum-only EV model is the worst arm at -0.600% and has negative OOS rank
IC (-0.020). That is direct evidence against adding a momentum EV overlay.

### 25.5 Fold consistency

Primary arm, all-in net EV by half-year:

| fold | n | EV | week t |
|---|---|---|---|
| 2023H2 | 1,037 | +0.184% | 0.83 |
| 2024H1 | 1,020 | -0.153% | -0.23 |
| 2024H2 | 1,071 | -0.634% | -1.75 |
| 2025H1 | 1,072 | -0.725% | -1.56 |
| 2025H2 | 1,134 | -0.481% | -2.53 |
| 2026H1 | 1,062 | -0.326% | -1.03 |
| 2026H2 | 846 | -0.610% | -2.51 |

Only 2023H2 is positive. The core-only arm is also positive only in 2023H2
(+0.309%). The no-index-downtrend variant is positive in 2023H2 and 2026H2,
still only 2 of 7. There is no fold pattern that suggests a regime-specific
edge worth carrying forward.

### 25.6 Diagnostics

OOS rank IC against all-in net EV, daily cross-section, week-clustered:

| signal | IC | t | positive weeks |
|---|---|---|---|
| setupReturn | 0.284 | 24.42 | 98.3% |
| setupHit | 0.042 | 5.97 | 65.3% |
| hurdle EV | 0.054 | 4.21 | 65.9% |
| setupRank | 0.032 | 5.62 | 65.3% |
| direct EV | 0.031 | 3.58 | 61.9% |
| core-only EV | 0.032 | 3.60 | 62.5% |
| momentum-only EV | -0.020 | -2.05 | 43.8% |
| v41 score | 0.070 | 7.06 | 72.2% |

`setupReturn` is measured against the app target-touch return, so its 0.284 is
partly mechanical. The decision-relevant comparison is against all-in net EV:
the best vNext model is the hurdle at 0.054, and the fixed v41 score is higher
at 0.070. The old score ranks net EV better out of sample than the new models.

Univariate feature IC against all-in net EV:

| feature | IC | t |
|---|---|---|
| ATR% | 0.218 | 8.54 |
| 20-day range % | 0.154 | 8.31 |
| momentum 12-1 | 0.075 | 6.15 |
| 1-year return | 0.074 | 6.08 |
| v41 score | 0.070 | 7.06 |
| RS/Mansfield | 0.065 | 5.24 |
| 6-month return | 0.062 | 5.03 |
| distance to SMA200 | 0.061 | 4.89 |
| ADV20 | -0.059 | -9.27 |

The two strongest correlates of percent net EV are volatility and range. This is
a scale effect: a wider target and stop produce a larger nominal percent payoff
and loss for the same barrier geometry. A model that selects on unnormalized
percent EV is therefore partly selecting high-volatility names, not a durable
directional edge. The direct ridge does not recover that univariate signal: its
ATR% coefficient is near zero or negative and its top coefficients flip sign
across folds. That instability is why its OOS rank IC collapses to 0.031.

This is the main methodological finding. Before another architecture attempt,
the target should be risk-normalized (for example EV per unit of ATR or per unit
of stop risk), or the evaluation should hold volatility constant. Otherwise the
selection metric rewards risk, and the negative base rate still dominates.

### 25.7 Verdict

FAIL. The vNext architecture does not pass the pre-registered research bar and
must not replace v41 in production.

What the run does establish:

- Fixed pillar budgets are not the only problem. Removing them and fitting a
  cost-complete net-EV model still produces a negative OOS return.
- The best vNext arm (core-only EV) is less bad than gate 52 and beats it in 6
  of 7 folds, but the difference is not significant and the arm is still
  negative.
- The hurdle decomposition and the separate setup rank are diagnostically
  useful but do not fix the selected tail.
- Momentum adds no EV information in this panel; the momentum-only EV model is
  negative on both IC and return.
- The fixed v41 score has a higher net-EV rank IC than every vNext model. That
  is a direct argument against replacing it with the current vNext design.

v41 stays the production screening score. The low-momentum warning stays a
non-blocking caution. Gate 52 stays a selection rule, not a validated edge.
The next study should risk-normalize the EV label before any new score
architecture is tested.

### 25.8 Reproduction

```powershell
$env:STOX_CALIBRATION_CACHE = "$PWD\tools\calibration\.cache-n250"
node tools/calibration/n250-vnext-wf.cjs --reps=2000
# -> tools/calibration/out/n250-vnext-wf.json and .log
Remove-Item Env:\STOX_CALIBRATION_CACHE
```

Runtime is a few minutes on the full panel. The harness is read-only: it does
not write to `src/` or `dist/`.

## 26. CSAR: cross-sectional alpha rank with a 15-session net risk-adjusted target

### 26.1 Question

Can a clean-slate cross-sectional ranking architecture, with no triple barrier
and no barrier EV in the label or the model, beat the universe and v41 gate 52
after explicit spread and market impact?

This is a research-only harness. It does not change `src/` or `dist/`.

### 26.2 Pre-registration (round 1)

Written in `tools/calibration/n250-csar-wf.cjs` before the full run:

- Panel: stored N250 rows in `tools/calibration/out/n250rows-*-of-4.jsonl`,
  cached daily candles in `.cache-n250`.
- Label: forward 15-session return from the next open to the close of `i+15`,
  minus all-in round-trip cost, divided by `max(ATR14%, 0.5)`. The target is the
  percentile rank of that risk-adjusted net return inside the date's
  cross-section. There is no target/stop geometry and no probability estimate.
- Costs: statutory round trip 0.2389%, plus 5 bp per side spread and 5 bp per
  side impact, for an all-in round trip of 0.4389%. EV is read only for the
  statutory constant.
- Features: 24 raw price/volume measurements, each ranked inside the date's
  cross-section (momentum 12-1, 5/10/21/63/126/252-day returns, RS vs Nifty,
  distance to SMA50/SMA200, SMA slopes, ADX, RSI, ATR%, volume ratio, turnover
  trend, 20-day range, distance to the 252-day high, log ADV20, pullback,
  breakout, above-SMA200), plus raw index-downtrend, index 20-day return, and
  index ATR%. 27 model inputs. Old pillar fractions are baselines, not inputs.
- Models: ridge on the target rank; ridge on winsorized risk-adjusted return;
  a shallow gradient-boosted regression tree (50 trees, depth 2); an
  equal-weight rank composite of the top 8 positive train-IC features; and an
  equal-weight ensemble of the four models' per-date percentile ranks.
- Risk flags: low momentum (12-1 rank < 0.25), low liquidity (ADV20 < Rs 5
  crore), high volatility (ATR% rank >= 0.90), index downtrend. Flags are
  explicit attributes, not hidden score deductions.
- Folds: expanding training, test blocks 2023H2 through 2026H2, 21-calendar-day
  purge before each test block, at least 20 names per date, ridge lambda 10,
  1% winsor on the risk-adjusted ridge label.
- Primary arm: `csar_ens_top10_liq`, the top decile of the ensemble by date
  among liquidity-eligible rows.
- Pass bar, all required: OOS mean net > 0; mean excess vs the N250
  equal-weight cohort > 0; mean risk-adjusted net > 0; week-clustered t on
  excess >= 2; positive excess in at least 5 of 7 folds; beat the universe on
  net in at least 5 of 7 folds; beat v41 gate 52 on net in at least 5 of 7
  folds; BH-FDR q < 0.10 for the paired weekly excess vs universe; week-block
  bootstrap 95% CI lower bound > 0 for net and excess.
- Multiple testing: Benjamini-Hochberg across all non-universe arms, separately
  for the universe and gate-52 comparisons.

### 26.3 Panel and costs

111,212 usable rows, 244 names, 480 dates, 2022-12-22 through 2026-11-12.
96,577 rows fall in the seven OOS folds. 244 rows were dropped because the
cached context was incomplete. Statutory cost 0.2389%, all-in cost 0.4389% per
round trip.

Because the label is a fixed 15-session hold, rows on adjacent dates overlap.
All inference is therefore week-clustered, and the portfolio check uses
non-overlapping 15-session cohorts.

### 26.4 OOS results

Net and excess are percent per trade. `CI` is the week-block bootstrap 95%
interval for net. `tExc` is the week-clustered t on excess. `qU` is the BH-FDR
q versus the universe. `hit` is the share of picks with positive net return.

| arm | n | share | net | excess | net 95% CI | tExc | qU |
|---|---|---|---|---|---|---|---|
| universe | 96,577 | 100.0% | +0.527% | 0.000% | [-0.038, +1.066] | -0.26 | n/a |
| v41 gate 52 | 30,337 | 31.4% | +1.091% | +0.328% | [+0.449, +1.711] | 2.96 | 0.005 |
| v41 top decile | 9,682 | 10.0% | +0.861% | +0.321% | [+0.173, +1.537] | 2.29 | 0.025 |
| momentum top quartile | 24,324 | 25.2% | +0.856% | +0.328% | [+0.165, +1.531] | 2.97 | 0.005 |
| avoid low momentum | 72,365 | 74.9% | +0.602% | +0.076% | [+0.035, +1.153] | 2.05 | 0.044 |
| ensemble top decile | 9,682 | 10.0% | +0.946% | +0.406% | [+0.251, +1.625] | 2.99 | 0.005 |
| ensemble top decile + liquidity | 9,682 | 10.0% | +0.945% | +0.405% | [+0.250, +1.625] | 2.98 | 0.005 |
| ensemble top decile + liquidity + no index downtrend | 6,676 | 6.9% | +1.343% | +0.584% | [+0.664, +2.085] | 3.49 | 0.002 |
| ensemble top 10/day + liquidity | 4,150 | 4.3% | +1.253% | +0.702% | [+0.489, +2.013] | 3.44 | 0.002 |
| ridge top decile | 9,682 | 10.0% | +1.009% | +0.470% | [+0.341, +1.673] | 3.60 | 0.002 |
| GBRT top decile | 9,682 | 10.0% | +0.721% | +0.182% | [+0.100, +1.335] | 1.79 | 0.075 |
| rank composite top decile | 9,682 | 10.0% | +1.248% | +0.708% | [+0.463, +2.053] | 3.55 | 0.002 |
| rank composite top decile + liquidity | 9,682 | 10.0% | +1.226% | +0.686% | [+0.448, +2.024] | 3.47 | 0.002 |
| ridge risk-adjusted top decile + liquidity | 9,682 | 10.0% | +0.949% | +0.409% | [+0.281, +1.631] | 2.92 | 0.005 |
| train-IC stack top decile | 9,682 | 10.0% | +0.854% | +0.315% | [+0.186, +1.492] | 2.46 | 0.018 |
| train-IC stack top decile + liquidity | 9,682 | 10.0% | +0.852% | +0.313% | [+0.184, +1.492] | 2.45 | 0.018 |
| train-IC stack top decile + liquidity + no index downtrend | 6,676 | 6.9% | +1.211% | +0.453% | [+0.559, +1.929] | 2.76 | 0.008 |
| train-IC stack top 10/day + liquidity | 4,150 | 4.3% | +1.075% | +0.523% | [+0.333, +1.825] | 2.64 | 0.011 |

The liquidity-eligible duplicates of the ridge and GBRT arms are omitted from
the table because they are within 0.003% of the unfiltered arms; the filter
binds on 0.05% of rows.

No arm has negative net return in this sample. The universe itself earns
+0.527% per 15 sessions after costs, so the absolute level is not the finding;
the finding is the excess over that cohort.

The pre-registered primary arm earns +0.945% net and +0.405% excess, week t
2.98, q 0.005. It beats the universe in 5 of 7 folds but gate 52 in only 4 of 7
and is positive on net in 4 of 7. It fails the pre-registered bar.

The rank composite earns +1.226% net and +0.686% excess, week t 3.47, with a
bootstrap net CI of [+0.448, +2.024] and an excess CI of [+0.280, +1.087]. It
beats gate 52 in 5 of 7 folds, is positive on net in 5 of 7, and has q 0.002
versus the universe and 0.037 versus gate 52. It satisfies every condition in
the pre-registered bar.

The liquidity filter is inert on this universe: only 0.05% of rows fall below
Rs 5 crore ADV20. The liquidity and no-liquidity arms are therefore nearly
identical and should not be read as independent evidence.

### 26.5 Fold consistency

Primary ensemble arm:

| fold | n | net | excess | tExc |
|---|---|---|---|---|
| 2023H2 | 1,403 | +3.455% | +0.529% | 1.88 |
| 2024H1 | 1,380 | +4.139% | +1.759% | 4.58 |
| 2024H2 | 1,449 | -0.768% | +0.316% | 1.21 |
| 2025H1 | 1,426 | +0.681% | +0.322% | 0.62 |
| 2025H2 | 1,480 | -0.717% | -0.440% | -1.70 |
| 2026H1 | 1,416 | +0.532% | +0.562% | 1.70 |
| 2026H2 | 1,128 | -0.854% | -0.272% | -0.96 |

Rank composite arm:

| fold | n | net | excess | tExc |
|---|---|---|---|---|
| 2023H2 | 1,403 | +4.782% | +1.857% | 3.19 |
| 2024H1 | 1,380 | +4.296% | +1.916% | 2.78 |
| 2024H2 | 1,449 | -1.355% | -0.270% | -1.05 |
| 2025H1 | 1,426 | +0.267% | -0.092% | -0.05 |
| 2025H2 | 1,480 | +0.098% | +0.375% | 1.25 |
| 2026H1 | 1,416 | +0.672% | +0.702% | 1.33 |
| 2026H2 | 1,128 | -0.254% | +0.328% | 1.33 |

The composite's edge is concentrated in 2023H2 and 2024H1, when it earned about
1.9% excess per trade. In 2024H2 and 2025H1 it is flat to slightly negative on
excess. It is not a stable per-fold edge; it passes because the strong folds are
large and the weak folds are small.

### 26.6 Diagnostics

OOS rank IC against the risk-adjusted target, daily cross-section,
week-clustered:

| signal | IC | t | positive weeks |
|---|---|---|---|
| rank composite | 0.0201 | 1.77 | 55.7% |
| ensemble | 0.0172 | 2.02 | 61.4% |
| ridge on target rank | 0.0169 | 2.27 | 60.8% |
| train-IC stack | 0.0110 | 1.42 | 57.4% |
| ridge on risk-adjusted return | 0.0129 | 1.65 | 55.1% |
| v41 score | 0.0129 | 1.32 | 55.1% |
| GBRT | 0.0022 | 0.32 | 54.5% |

The 50-tree GBRT is noise out of sample. At the 5-tree wiring check it was
useful (+0.894% net, IC 0.0065); at 50 trees it collapses to IC 0.0022 and
+0.721% net. The equal-weight ensemble inherits that drag.

Univariate feature IC against the risk-adjusted target:

| feature | IC | t |
|---|---|---|
| ATR% | 0.0257 | 2.24 |
| turnover trend (20d/80d) | 0.0221 | 3.12 |
| momentum 12-1 | 0.0216 | 2.04 |
| ADX | 0.0198 | 2.59 |
| 1-year return | 0.0195 | 1.77 |
| 20-day range % | 0.0195 | 1.94 |
| distance to 252-day high | 0.0156 | 1.62 |
| SMA200 slope | 0.0120 | 1.09 |
| above SMA200 | 0.0103 | 1.29 |
| 6-month return | 0.0095 | 0.87 |
| RS vs Nifty 126d | 0.0095 | 0.87 |
| distance to SMA50 | 0.0079 | 0.83 |
| distance to SMA200 | 0.0073 | 0.64 |
| RSI | 0.0009 | 0.10 |
| pullback | 0.0008 | 0.13 |

ATR% again sits at the top, but the sign is positive: high-ATR names earn
higher risk-adjusted net return in this sample. The composite therefore tilts
toward high volatility, not away from it. Round 3 tests this directly: a pure
lowest-ATR decile loses 0.413% per trade, and removing ATR% from the composite
improves every headline metric. ATR% is a drag in this model, not the source of
the edge.

The composite's selected features are stable across folds: momentum 12-1,
1-year return, ATR%, and 20-day range appear in all seven folds; turnover trend
appears in five. SMA200 slope, ADX, distance to SMA50, distance to SMA200, and
distance to the 252-day high rotate in and out. With ATR% removed, momentum
12-1, 1-year return, and 20-day range still appear in all seven folds and
turnover trend in six.

### 26.7 Round 2: train-IC-weighted stacking

The round-1 failure mechanism is the equal weighting. Round 2 replaced it with
a stack weighted by each model's mean in-sample daily rank IC, fitted only on
rows before the fold's purge boundary. The rule was written into the harness
before round 2 ran.

The weights expose the problem. In 2026H1, for example, the in-sample ICs are
ridge 0.061, ridge risk-adjusted 0.058, GBRT 0.097, composite 0.015. The stack
therefore gives GBRT more than six times the weight of the composite, even
though GBRT has the lowest OOS IC and the composite the highest.

| fold | ridge | ridge risk-adj | GBRT | composite |
|---|---|---|---|---|
| 2023H2 | 0.122 | 0.118 | 0.236 | 0.028 |
| 2024H1 | 0.083 | 0.081 | 0.158 | 0.031 |
| 2024H2 | 0.078 | 0.076 | 0.133 | 0.031 |
| 2025H1 | 0.079 | 0.075 | 0.113 | 0.028 |
| 2025H2 | 0.063 | 0.059 | 0.096 | 0.018 |
| 2026H1 | 0.061 | 0.058 | 0.097 | 0.015 |
| 2026H2 | 0.063 | 0.060 | 0.098 | 0.024 |

The result is worse than the equal-weight ensemble: +0.852% net, +0.313%
excess, week t 2.45, beats gate 52 in 4 of 7 folds, net CI [+0.184, +1.492],
excess CI [+0.052, +0.573]. It fails the bar. In-sample IC is the wrong
weighting signal because it rewards overfitting; the simplest model has the
lowest in-sample IC and the highest out-of-sample IC.

### 26.8 Round 3: volatility and target-definition controls

The label divides by ATR and the composite selects ATR% in every fold, so the
result could be a volatility exposure rather than selection skill. Four controls
were pre-registered before this round:

- composite with ATR% removed from the feature pool (26 inputs);
- composite with ATR% and 20-day range removed (25 inputs);
- composite trained on the raw net-return rank instead of the risk-adjusted
  target;
- a pure lowest-ATR decile as a tilt control.

All four use the same folds, costs, and top-decile liquidity selection.

| control | net | excess | net 95% CI | tExc | beat gate 52 |
|---|---|---|---|---|---|
| composite, no ATR% | +1.302% | +0.762% | [+0.548, +2.069] | 4.07 | 7/7 |
| composite, no ATR%/range | +1.137% | +0.598% | [+0.406, +1.871] | 3.13 | 6/7 |
| composite, raw net-return target | +1.242% | +0.703% | [+0.472, +2.051] | 3.40 | 5/7 |
| lowest-ATR decile | +0.126% | -0.413% | [-0.302, +0.556] | -2.93 | 3/7 |

The lowest-ATR decile earns negative excess and is the only control that fails.
The edge is therefore not a low-volatility tilt. The no-ATR composite is
stronger than the full composite on net, excess, t, and fold consistency: it is
excess-positive in 6 of 7 folds and beats gate 52 in all 7. The raw-target
version, which removes the ATR normalization from the label entirely, also
passes, so the result does not depend on the risk-adjusted label.

These controls are diagnostics, not new primaries. Still, the no-ATR version is
the cleanest specification for a forward test because it removes the feature
that is mechanically tied to the label. Choosing it is an a priori robustness
argument, not only a performance ranking.

One caveat: the no-ATR composite has a slightly lower global rank IC against the
risk-adjusted target (0.0172, t 1.55) than the full composite (0.0201, t 1.77),
even though it earns more in the top decile. IC is a linear measure over the
whole cross-section; the arm is a tail selection, so the two need not agree. The
decile return and the fold consistency are the decision-relevant evidence.

### 26.9 Portfolio check

Non-overlapping 15-session cohorts, equal-weight top decile, all-in costs:

| arm | cohorts | total | annualized | max drawdown | win cohorts |
|---|---|---|---|---|---|
| rank composite + liquidity | 28 | +55.33% | +30.24% | -16.60% | 75.0% |
| rank composite no ATR% + liquidity | 28 | +50.79% | +27.95% | -14.74% | 75.0% |
| v41 gate 52 | 28 | +49.04% | +27.05% | -8.45% | 67.9% |
| ensemble + liquidity | 28 | +40.87% | +22.83% | -16.09% | 60.7% |
| train-IC stack + liquidity | 28 | +29.47% | +16.76% | -16.50% | 60.7% |
| universe | 28 | +28.66% | +16.32% | -13.40% | 71.4% |

The composite has the highest return but about twice the drawdown of gate 52.
Gate 52 therefore has the better drawdown profile on this check.

### 26.10 Verdict

The pre-registered primary arm FAILS. The equal-weight ensemble does not beat
gate 52 often enough and must not replace v41. The train-IC stack also fails,
for the opposite reason: it trusts in-sample fit and overweights the model that
generalizes worst.

The rank composite passes every pre-registered gate, including net and excess
bootstrap CIs above zero, week t 3.47, 5 of 7 folds beating both the universe
and gate 52, and BH q 0.002. The no-ATR version is cleaner: +1.302% net,
+0.762% excess, t 4.07, excess-positive in 6 of 7 folds, and 7 of 7 against
gate 52, with q 0.010 versus gate 52. Both were chosen after the run, so they
are exploratory candidates, not confirmatory evidence. They need a fresh
holdout before any production switch.

What the run establishes:

- A clean-slate cross-sectional rank target works better than the barrier-EV
  target did in SS25. Every CSAR arm is positive on net, and the primary earns
  0.405% excess per trade with t 2.98, where every vNext EV arm was negative.
- Complexity does not pay here. Within the round-1 model set, the simplest
  model, an equal-weight composite of the top positive train-IC features, has
  the best net, excess, rank IC, and cohort return. The GBRT and the
  in-sample-IC stack both subtract value.
- The edge is not a low-volatility tilt. The composite tilts toward high ATR%
  in this sample, a pure lowest-ATR decile loses 0.413% excess per trade, and
  removing ATR% from the composite improves net, excess, t, and fold
  consistency. The target's ATR normalization is not what drives the result.
- Fold consistency improves when the label-linked feature is removed. The
  no-ATR composite beats gate 52 in every fold and is excess-positive in six of
  seven. The full composite is positive on excess in five of seven and its edge
  is concentrated in 2023H2 and 2024H1.

Recommendation:

1. Keep v41 as the production screening score and gate 52 as a selection rule.
2. Keep EV as a read-only audit metric. Do not purge it yet.
3. Freeze the no-ATR composite as the forward-test candidate: 26 cross-sectional
   inputs (ATR% excluded), top 8 positive train-IC features, equal weight, top
   decile, liquidity filter at Rs 5 crore, 15-session hold, all-in 0.4389%
   cost. The full 27-input composite is the sensitivity case.
4. Pre-register a forward paper-trading holdout on data after 2026-11-12, with
   the same gates, before authorizing a production switch.
5. If the holdout passes, wire CSAR as the primary rank and move EV to an
   audit-only surface, then remove EV in a separate controlled change.

### 26.11 Reproduction

```powershell
$env:STOX_CALIBRATION_CACHE = "$PWD\tools\calibration\.cache-n250"
node tools/calibration/n250-csar-wf.cjs --reps=2000
# -> tools/calibration/out/n250-csar-wf.json and .log
# round 1 and round 2 outputs are preserved in n250-csar-wf-round1.* and -round2.*
Remove-Item Env:\STOX_CALIBRATION_CACHE
```

Runtime is about 20 minutes on the full panel. The harness is read-only: it
does not write to `src/` or `dist/`.

### 26.12 Production switch and EV purge (2026-12-08)

Following review of the round-3 evidence for `csar_compNoAtr_top10_liq` (+1.302%
net, +0.762% excess, t 4.07, beat gate 52 in 7 of 7 folds, excess-positive in 6
of 7, BH-FDR qU 0.000), a user-directed production change was authorized to wire
the no-ATR CSAR composite as the production ranking and qualification engine and
purge the expected-value (EV) engine from `src/` in the same controlled pass.

What changed in production:

- New module `src/stox/csar-ranking.js` (`window.StoxCsar`, loaded after
  `indicators.js` and before `redesign-v2.js` in `src/index.html` and `src/sw.js`):
  - Frozen 8-feature no-ATR equal-weight percentile composite: `mom121`,
    `ret1Y`, `sma200Slope`, `turnoverTrend`, `rangePct20`, `distHigh252`,
    `ret1M`, `adx14`. (`ret6M` is excluded per the recorded fold-stability and
    collinearity decision.)
  - Per-date percentile ranking with averaged ties `((i + j) / 2) / (n - 1)`,
    liquidity eligibility at `adv20 >= 5e7` (Rs 5 crore), and top-decile
    membership when at least 20 eligible names share the bar date.
  - Non-blocking screening cautions (`lowMomentum` when `mom121` percentile
    < 0.25, `lowLiquidity` when `adv20 < 5e7`, `highVolatility` when `atrPct`
    percentile >= 0.90, `indexDowntrend`).
  - Deterministic ATR plan (`planFrom`): target `1.5 x ATR14`, stop
    `clamp(1.8 x ATR14, 1.5%, 6.0%)`, 15-session horizon, 0.4389% all-in cost
    (0.2389% statutory + 5 bp/side spread + 5 bp/side impact), break-even target
    probability `(stopPct + costPct) / (targetPct + stopPct)`. No probability
    or expected-value estimate is attached.
  - CSAR percentile decision bands: `>= 0.90` STRONG_BUY, `>= 0.75` BUY,
    `>= 0.50` WATCHLIST, `>= 0.25` NEUTRAL, `< 0.25` AVOID.
- `src/stox/redesign-v2.js`: removed `tradeEVFromPlan`, `evCache`, `evCacheKey`,
  `tradeEVFor`, and `conditionalEVByRegime`; added `entryPlan`,
  `conditionalRankByRegime`, and an EV-free `costModel`; `gateDecision` and
  `assess` now delegate to `StoxCsar` and return `{ csarRaw, csar, plan,
  decision, labels, setupQuality, pullback, momentum, regime, cost }`. Momentum
  tilt remains default-on and the low-momentum warning remains a non-blocking
  screening caution.
- `src/stox/app-core.js`: removed `ExpectedValueTradePanel`, EV/upside screener
  row computations, `stoxEv*` helpers, `runEvCalibration`,
  `stoxRunScorePillarAudit`, the EV tuner modal, the EV-first compact screener
  view, the upside candidates table, and the watchlist Trade EV / P(Tgt)
  columns. Screener scans, refreshes, background ticks, and imports now call
  `rankCsar` (`window.StoxCsar.rankRows`) and default-sort by CSAR percentile
  with filters for CSAR Top Decile, CSAR Eligible, and Low Momentum.
- `src/stox/indicators.js`: removed the `window.ExpectedValueEngine` cost
  lookup in `planRoundTripCostPct()` (now reads the Score Config statutory
  mirror directly) and renamed the internal export `_evAlign` to `_planAlign`.
- Deleted `src/stox/expected-value-engine.js` (pre-purge copy preserved in
  `backups/pre-csar-purge-20261207-231824/`). Legacy `stox_ev_*` backup/sync
  restore blocks in `src/stox/backup.js` and `src/stox/sync.js` are retained as
  inert compatibility shims so older backup files still import cleanly.
- Rebuilt `dist/` via `npm.cmd run build` and verified zero remaining EV engine
  symbols in `dist/assets/app.js`, `dist/index.html`, and `dist/sw.js`.

## 27. Entry Score v42 recalibration, CSAR two-stage gate, and pillar audit (2026-12-08)

### 27.1 Question

With the EV engine purged (SS26.12), CSAR is the production ranker but the
7-pillar Entry Score (v41) still drives single-stock views, Setup Q, and the
old gate-52 selection rule. Its largest budgets were sized for the retired
barrier-EV objective. This section records: (a) a read-only N250 diagnostic of
the Entry Score pillars and Entry-Score + CSAR combinations against the
validated 15-session net risk-adjusted target; (b) the v42 six-pillar
recalibration shipped from it; (c) the two-stage Entry Score >= 52 CSAR
qualification gate; and (d) a full audit of pillar component math, with fixes.

### 27.2 Diagnostic (read-only, tools/calibration/n250-entry-csar-diag.cjs)

Panel: 96,577 OOS rows, 7 half-year folds 2023H2-2026H2, 21-day purge,
15-session hold, all-in 0.4389% cost. Entry Score pillar fractions were read
from the stored N250 panel (`p_k / max_k`), so composite-score levels are
approximate (the panel was generated under older caps; regime fractions can
exceed 1). Rankings and excess comparisons are the reliable output; live v42
levels were measured separately in 27.5.

Pillar OOS rank IC (daily cross-section, week-clustered) vs the risk-adjusted
target rank:

| pillar | v41 budget | active share | IC | t | top-quartile excess | t |
|---|---|---|---|---|---|---|
| regime (Mansfield RS) | 15 | 57.6% | +0.0140 | +1.27 | +0.277% | +2.54 |
| swing | 15 | 33.8% | +0.0090 | +1.52 | +0.143% | +1.89 |
| range | 35 | 100.0% | +0.0072 | +1.30 | +0.063% | +0.97 |
| trend | 12 | 88.7% | -0.0030 | -0.35 | +0.068% | +0.81 |
| breakout | 5 | 5.5% | -0.0031 | -0.75 | +0.008% | +0.27 |
| pullback | 8 | 98.9% | -0.0101 | -1.85 | -0.003% | +0.06 |
| confidence | 10 | 0.0% | null | null | +0.015% | +0.33 |
| modifiers (net) | +-5 clamp | n/a | -0.0006 | -0.08 | n/a | n/a |

Composite OOS rank IC: frozen CSAR 8-feature percentile +0.0221 (t 2.07);
v41 score +0.0129 (t 1.32); v41 without modifiers +0.0142 (t 1.46);
5-pillar no-EV rescore +0.0114; regime/swing/trend-only +0.0117;
walk-forward train-IC pillar stack +0.0016 (in-sample IC weighting flips
sign out of sample, as in SS26.7); 75% CSAR + 25% v41 blend +0.0209 (t 1.93).

Combination arms (net / excess per 15-session trade, week-clustered t on
excess, 28 non-overlapping cohorts):

| arm | share | net | excess | tExc | cohort total | max DD |
|---|---|---|---|---|---|---|
| universe | 100% | +0.527% | 0.000% | -0.26 | +28.66% | -13.40% |
| v41 gate>=52 | 31.4% | +1.074% | +0.314% | 2.87 | +48.71% | -8.45% |
| CSAR frozen-8 top decile | 10.0% | +1.380% | +0.841% | 4.90 | +57.05% | -15.38% |
| CSAR top decile AND v41>=52 | 8.7% | +1.348% | +0.903% | 4.98 | +56.52% | -17.25% |
| CSAR top-15% AND v41>=52 | 12.4% | +1.216% | +0.770% | 4.77 | +57.16% | -14.29% |
| v41>=52, then top-10/day by CSAR | 10/day | +1.749% | +1.198% | 4.46 | +67.00% | -14.11% |
| blend 75% CSAR + 25% no-EV score, top decile | 10.0% | +1.435% | +0.896% | 5.08 | +59.32% | -15.25% |
| CSAR top decile, no index downtrend | 7.0% | +1.965% | +1.217% | 5.80 | +70.09% | -9.18% |

Findings: CSAR alone beats every standalone Entry Score variant by more than
2x on excess. The Entry Score adds value as (i) a structural gate - the
intersection and gate-then-rank arms improve excess or cohort return over
CSAR alone, and gate 52's low drawdown comes from its embedded spike cap (41)
and index-downtrend cap (45); and (ii) a setup-quality tiebreaker in a soft
blend. The no-index-downtrend line is the single biggest drawdown reducer
(Calmar 6.12) but only trades when NIFTY is above its 200-day average, so it
is regime-conditional by construction.

### 27.3 v42 pillar budgets (production, SCORE_CONFIG_VERSION 42)

| pillar | v41 | v42 | evidence |
|---|---|---|---|
| regimeAlignment | 15 (effective 12) | 30 | strongest IC and top-quartile excess |
| swingPotential | 15 | 20 | second positive pillar |
| rangeAdequacy | 35 | 20 | weak IC for the largest budget; EV-era plan geometry |
| trendHealth | 12 | 16 | structural trend state; small raise |
| pullbackQuality | 8 | 8 | budget kept, internals rescaled (below) |
| breakoutContinuation | 5 | 6 | rare mutually-exclusive state; small raise |
| confidence | 10 | 0 (retired) | 0% active on daily-only scans; cap blocked daily BUY labels |
| total | 100 | 100 | |

Classification thresholds are unchanged numerically ({60, 52, 42, 34}):
live measurements in 27.5 put BUY (>=52) at the top ~12-18% and STRONG_BUY
(>=60) at the top ~4-7% of daily scores, comparable selectivity to v41.
Confidence remains computed as a diagnostic (confidenceEvidence, C15
columns) but awards 0 points and applies no classification cap.

Sub-weight rescaling (audit fix A4 below): every pillar's components now sum
to at most its budget. Trend components sum to 16 (2.5/2.5/2.5/3/2.5/1.5/1.5).
Pullback path components sum to 8 (dist 2.5, candle 1.0, squeeze 0.5, RSI
1.0, volume 1.0, depth 1.5, support 0.5); the steady-trend path sums to 8
(2.0/1.6/1.2/1.2/1.2/0.8). Swing is 14 probability + 6 turn-confirm = 20.
Breakout probability weight is 6 (= budget). Regime RS sub-weight is 30
(= budget) with saturation 18 unchanged.

### 27.4 Pillar audit findings and fixes (src/stox/indicators.js unless noted)

- A1 Regime clamp mismatch: calcMarketRsAlignmentScore clamped the pillar to
  the rs sub-weight (12) while pillarMax.regimeAlignment was 15, leaving
  3 points unreachable (the tuner text documented the mismatch). Fix: clamp
  to min(rs, pillarMax); rs default set to the 30 budget. Tuner text updated.
- A2 Swing RSI-upturn inversion: lastVals returns newest-first, but the code
  read element [0] as the oldest bar, rewarding RSI falling into oversold
  instead of an upturn from below 40. Fix: read oldest from [2].
- A3 Swing fallback inconsistency: lognormalReversalProb used a swing-high
  recovery barrier while empiricalReversalRate (its primary) uses the
  entry-relative ATR target, and it subtracted 0.5*sigma^2 from an already-log
  drift (the continuation mirror did not). Fix: entry-relative ATR barrier
  log(1 + targetATR*atrPct/100); muLog = muDaily.
- A4 Sub-weight saturation from repeated budget cuts without rescaling:
  trend raw max 19 vs cap 12; pullback raw path 39 vs cap 8 (stored panel
  mean fraction 0.91 - near-constant); steady path 40 vs cap 8; breakout
  weight 22 vs cap 5 (saturates above display ~23); swing 20 vs cap 15.
  Fix: rescale all defaults and code fallbacks to sum to the v42 budgets
  (27.3). Pillar caps in code are retained as safety clamps.
- A5 Dead Confidence pillar + cap: daily-only scans score 0 (needs 60+
  hourly bars) yet the missing-evidence WATCHLIST cap blocked every daily
  BUY/STRONG_BUY label while leaving the numeric score unchanged. Fix:
  budget 0, caps removed in both single-TF and MTF paths. The separate
  SCORE_CONFIG.confidence {pillarMin, pillarMax} object is also unread by
  the engine (dead config; left in place, awards nothing).
- A6 MTF leader test weaker than single-TF: MTF passed any stock with
  regimeAlignment > 0; single-TF requires close > SMA200 AND RS > 0.
  Fix: MTF uses the identical test on the daily snapshot.
- A7 MTF spike gate definition mismatch: MTF gated on spikeLast-or-gap>3%
  while reporting computeSpikeGuard.todaySpike (detectSpike or gap >
  max(3.5, 1.5*ATR%)). Fix: MTF gates on computeSpikeGuard, same as single-TF.
- A8 MTF F&O budget carry overflow: per-TF foAppliedDelta values (each capped
  at +-4) were summed into the modifier snapshot unclamped (up to +-12);
  foPoint then clobbered the delta to the cap on first use, refunding budget
  to later modifiers. Fix: clamp the carry to +-foTotalCap().
- A9 Steady-trend RS double-pay: rsPersist added a further +30% when
  Mansfield RS > 5, paying RS magnitude twice inside the path on top of the
  Regime pillar and exceeding its own sub-weight. Fix: bonus removed.
- A10 Dead tuner keys: trendHealth.mansfieldRS/mansfieldRSThreshold (removed
  from scoring in v20 to avoid double-counting RS, keys remained) and
  regimeAlignment.longTrend/longSmaBars/relMomentum/relMomBars (never read
  by the engine). Fix: keys removed from defaults and tuner rows removed
  (app-core.js). Mansfield RS is scored only in Regime Alignment.
- A11 Range legacy-curve variable shadowing: the 'atr' mode branch reused
  the _ramp function variable for a numeric result. No functional effect
  (early return), renamed to _atrRamp for clarity.
- A12 Hammer doji: body == 0 made upperWick < body impossible, so dragonfly
  doji hammers never scored. Fix: allow body 0 with zero upper wick.
- A13 Stale horizon fallbacks: planHorizonDays/swing/breakout fell back to
  10 sessions while the config default is 15. Fix: fallback 15 (4 sites).
- A14 Modifier display mismatch (app-core.js): modifierNet was recomputed
  unclamped from item list while the engine applies a +-5 net clamp. Fix:
  clamp the displayed net to +-5.
- Noted, intentionally unchanged: (i) cross-pillar signal correlation by
  design - MA stack appears in Trend and in the steady path, efficiency
  ratio in Range and steady smoothness, RS in Regime and steady rsPersist
  (now only 1.2 pts); the pillar max-path structure prevents within-pillar
  summing. (ii) Range neutral defaults: missing IV/hourly/expansion inputs
  score 0.5 ("missing is neutral"), a ~10-point baseline at budget 20 -
  flagged for a future study. (iii) calcATRPercentileRank compares a 50-day
  mean ATR% to the daily TR% distribution; it only switches the RSI-oversold
  threshold and the low-beta modifier. (iv) foPoint verified correct: a
  single net +-4 F&O cap (fo.totalCap) shared by pillars and modifiers on
  one snapshot, consumed in deterministic order (trend, pullback, regime,
  modifiers); partial room awards the remaining room only.

### 27.5 CSAR two-stage gate (production)

Design (from 27.2 arms 13/15/17): a CSAR BUY/STRONG_BUY label additionally
requires Entry Score >= 52 (SPEC.entryGateScore in csar-ranking.js, matching
classification.buy). The Entry Score already embeds the spike hard cap (41)
and index-downtrend cap (45), so clearing 52 implies both passed (or the
downtrend leader override). Failing names are capped to WATCHLIST with
originalClassification preserved; the CSAR percentile is unchanged.
entryGatePass is recorded on every ranked row (null when no entry score is
carried - unverifiable, never silently a pass).

Wiring: StoxCsar.applyEntryGate/entryScoreOfRow/gateDecision(entryScore);
rankRows applies the gate per row (summary.gatedRows counts downgrades) and
mirrors the gated decision into result.redesign.decision; redesign-v2
assess() passes setup.score through gateDecision. Screener: new
"CSAR + Gate 52" filter pill (topDecile AND entryGatePass), CSAR cell
tooltip shows entry score vs threshold, Methodology explainer updated.

Live validation (sandbox, daily computeEntryScore + StoxCsar.rowFeatures on
cached candles, 60 names x 13 dates spread 2023-02 to 2026-10, n=748):
Entry >= 52 overall 18.4%; CSAR top-decile mean Entry 56.9 vs 33.5 overall;
76.9% of top-decile names pass the gate. A second sparse sample (n=432)
gave p50 28.0, p75 41.0, p90 52.7, p95 58.4, max 71.6, >=52 12.3%, >=60 3.7%.
Synthetic smoke tests verified: pillar sums and caps, spike cap 41,
index-downtrend cap 45, MTF path, and gate downgrade/keep behaviour
(top-ranked row at Entry 40 STRONG_BUY -> WATCHLIST gated; Entry 80 kept).

### 27.6 Files changed and verification

- src/stox/indicators.js: v42 budgets/version, sub-weight rescaling, fixes
  A1-A13.
- src/stox/csar-ranking.js: entryGateScore spec, applyEntryGate,
  entryScoreOfRow, gated rankRows/gateDecision.
- src/stox/redesign-v2.js: gateDecision passes SetupQuality score.
- src/stox/app-core.js: CSAR + Gate 52 filter/count/pill, tooltip gate note,
  explainer text, v42 restore defaults (v41 kept as rollback button), dead
  tuner rows removed, Confidence bars/cells hidden at budget 0, modifierNet
  clamp (A14), confidence-report fallback 0.
- Pre-change backup: backups/pre-v42-gate-20261208/.
- Verified: node --check on all edited files; sandbox end-to-end smoke
  (synthetic spike/downtrend/MTF/gate cases + cached-candle distributions);
  npm run build; dist/assets/app.js contains the gate symbols and no v41
  default budgets (the v41 rollback button values remain by design).

Caveat: the 27.2 diagnostic ranks pillars from stored panel fractions; a
full live-panel v42 walk-forward (recomputing Entry Scores from candles for
all 96,577 OOS rows) was not run. Recommended before any further budget
tuning. Production screener scores use the MTF compat path (D/H/W), while
27.5 validation used the daily path; gate pass rates will differ modestly.

## 28. Live-panel v42 walk-forward and pillar tuning to v43 (2026-12-08)

### 28.1 Live-panel harness (tools/calibration/n250-v42-live-wf.cjs)

Entry Scores were recomputed from cached candles for all 111,212 panel rows
(96,577 OOS) through the production pillar calculators (sandbox _calib:
calcTrendHealthScore, calcPullbackScore, calcRangeAdequacyDetail,
calcMarketRsAlignmentScore, buildEntryModifiers, detectPullbackState /
detectBreakoutState, classifyScore), with snapshots replicated from
indicator series precomputed once per symbol (production TI series functions
on full history; anchored VWAP, Mansfield RS, beta, stability, weekly-HA,
OU/VPIN/Amihud/DaysSince, ATR-percentile and spike-guard replicated from the
production formulas). Swing/breakout empirical rates are exact prefix
cumulatives of the production loops; lognormal fallbacks replicate the
production formulas on the same trailing windows (used on 0 swing rows and
77 breakout rows). CSAR features copy csar-ranking.js series formulas
verbatim. Labels: next-open to close+15 minus 0.4389% cost, risk-adjusted by
CSAR ATR% (SS26 definitions).

Validation gate: 278 stratified rows compared against production
computeEntryScore (slice from bar 0). Max abs diff: range/trend/pullback/
regime 0.00, swing 0.05, breakout 0.047-0.049, final score 0.05; zero rows
over 0.15 tolerance in any pillar; zero classification mismatches (both the
v42-fixed run and the v43 rerun in 28.5). Universe and CSAR arms reproduce
SS26/SS27 exactly (universe +0.5274% net, cohort +28.657%, DD -13.40%;
frozen-8 top decile +1.380% / +0.841%, t 4.90), confirming identical labels.
Per-row pillar fractions were persisted to out/n250-v42-rows.jsonl
(v42-fixed copy preserved as n250-v42-rows-v42fixed.jsonl).

### 28.2 Live v42-fixed results (before tuning)

Live pillar ICs vs the risk-adjusted target rank differ from the stored
fractions mainly where the v42 audit fixes bit: pullback improves from
-0.0101 (t -1.85, stored) to -0.0043 (t -0.80, live) after desaturation;
swing +0.0111 (t 1.86); regime +0.0142 (t 1.27); range +0.0076 (t 1.42);
trend -0.0007; breakout -0.0026; modifiers -0.0005. Entry Score IC +0.0131
(t 1.25), CSAR frozen-8 IC +0.0221 (t 2.07), 75/25 blend +0.0205 (t 1.87).
Distribution (OOS): p50 30.4, p90 58.9, max 74.2; >=52 20.7%, >=60 8.6%.

Key arms (net / excess, week t on excess): v42 gate>=52 +1.300% / +0.436%
(t 3.13, 6/7 folds, cohort +53.66%, DD -10.53%, Calmar 2.79); v42 top decile
+1.077% / +0.538% (t 3.35); CSAR top decile AND gate52 +1.303% / +0.808%
(t 4.11, cohort +48.16%); gate52-then-top10-by-CSAR +1.653% / +1.102%
(t 4.00, cohort +64.67%, DD -13.17%, Calmar 2.65); blend 75/25 +1.403% /
+0.863% (t 4.84). Live, the gate's value at the top-decile intersection is
drawdown/cohort quality rather than mean excess (CSAR alone +0.841%).

### 28.3 Tuning protocol and nested walk-forward (tools/calibration/n250-v42-tune.cjs)

Recombined scores from stored v42 fractions: score = sum(B_k * q_k) + mods,
hard caps 41 (spike) / 45 (index-down non-leader) as in tuning (production
watchlist changed 42 -> 43 in v43, cap 42; gate outcomes unaffected).
Objective on train rows: gate-arm (CSAR top decile AND entry >= 52) mean
excess + 0.5 * standalone (entry >= 52) mean excess + 0.002 * gate-cohort
total% - 0.002 * max(0, |cohort DD| - 15). Coordinate ascent over integer
budget transfers (steps 2 then 1, bounds: range 10-30, trend 6-26, pull
0-16, swing 10-32, break 0-12, regime 12-42), starting at v42, accepting
improvements > 0.003 (step 2) / > 0.002 (step 1). Nested: budgets tuned on
pre-fold rows only (21-day purge), applied to the test fold. Adoption rule
(pre-registered in the script): adopt the final fit only if pooled nested
test gate excess is not more than 0.02 below fixed v42.

| fold | tuned budgets (R/T/P/S/B/G) | test gate exc tuned | fixed v42 |
|---|---|---|---|
| 2023H2 | 19/16/8/22/2/33 | +1.8097% | +1.6918% |
| 2024H1 | 17/16/8/23/6/30 | +1.1739% | +1.2119% |
| 2024H2 | 18/16/8/20/4/34 | +0.5559% | +0.4380% |
| 2025H1 | 18/15/6/22/4/35 | -0.6397% | -0.7887% |
| 2025H2 | 20/15/6/22/3/34 | +1.1338% | +1.1117% |
| 2026H1 | 18/16/8/20/4/34 | +0.8923% | +0.8978% |
| 2026H2 | 18/16/8/20/4/34 | +0.5815% | +0.5133% |

Pooled nested test gate excess: tuned +0.8542% vs fixed v42 +0.8075%
(tuned better in 5 of 7 folds). Direction is stable: Regime up, Range and
Breakout down, Swing up only in early folds. Adoption rule passes.

Final fit on all rows (descriptive): {range 18, trend 16, pull 8, swing 20,
break 4, regime 34} via break 6->4 + regime 30->32 (objective 0.9924 ->
1.0485), then range 20->18 + regime 32->34 (-> 1.0835). Full-panel gate
excess 0.6808% -> 0.7642%, standalone 0.3738% -> 0.3796%, cohort total
62.38% -> 64.73%, max DD -11.25% (unchanged).

Threshold scan at final budgets (full panel): objective peaks at 52 among
thresholds meeting the pre-set constraint of >= 8 gate picks/day
(40: 0.9471, 44: 0.9993, 48: 1.0162, 52: 1.0835, 56: 1.0184, 60: 1.0103;
64 scored 1.1785 but only 7.1 picks/day, excluded by the constraint).
Gate threshold stays 52. STRONG_BUY/WATCHLIST/NEUTRAL are quantile-matched
to v42 label shares under the final budgets (suggested 62.7 / 43.4 / 34.0,
rounded to 63 / 43 / 34 in production).

### 28.4 v43 production config and rerun

Production (SCORE_CONFIG_VERSION 43): pillarMax {trend 16, pullback 8,
swing 20, breakout 4, regime 34, range 18, confidence 0} = 100;
classification {strongBuy 63, buy 52, watchlist 43, neutral 34}. Sub-weight
changes only where budgets moved: regimeAlignment.rs 30 -> 34,
breakoutContinuation.continuationProbability 6 -> 4 (trend/pullback/steady/
swing sub-weights already summed to their unchanged budgets). App-core
restore defaults updated to v43 (v41 kept as rollback button). CSAR gate
threshold remains 52 (SPEC.entryGateScore and classification.buy agree).

Rerunning the live harness under v43 (validation again clean: max diff
0.05, zero class mismatches) gives, descriptively (budgets were final-fit on
these rows, so the nested estimate in 28.3 is the honest one): entry IC
+0.0127; distribution p50 30.0, >=52 23.7%, max 77.2; gate52 +1.292% /
+0.443% (t 3.38, cohort +53.56%, DD -9.55%, Calmar 3.07); CSAR top decile
AND gate52 +1.354% / +0.894% (t 4.78, cohort +57.94%) - now above CSAR alone
(+0.841%); gate52-then-top10-by-CSAR +1.833% / +1.278% (t 4.68, cohort
+86.24%, DD -11.00%, Calmar 4.11); blend 75/25 +1.431% / +0.892% (t 5.07).

### 28.5 Files, verification, caveats

- New harnesses: tools/calibration/n250-v42-live-wf.cjs (live scores +
  arms, out/n250-v42-live-wf.json/.log, out/n250-v42-rows.jsonl) and
  tools/calibration/n250-v42-tune.cjs (out/n250-v42-tune.json/.log). The
  v42-fixed run outputs are preserved as *-v42fixed.* files.
- src/stox/indicators.js: v43 pillarMax, rs 34, breakout weight 4,
  classification {63, 52, 43, 34}, version 43. src/stox/app-core.js: v43
  restore defaults and texts. Pre-change backup:
  backups/pre-v42-gate-20261208/ (v42 state) - v43 differs only as above.
- Verified: node --check on edited files and harnesses; harness validation
  gate (278 rows vs production computeEntryScore, both runs); npm run build;
  dist/assets/app.js contains v43 budgets (regimeAlignment:34,
  breakoutContinuation:4) and gate symbols.
- Caveats: (i) panel scores are daily-path (computeEntryScore) without F&O
  context or the sector-outlier modifier (sandbox has no SectorRRG); the
  live screener uses the MTF compat path, so absolute pass rates will differ
  modestly. (ii) The replication oracle slices candles from bar 0 (panel
  generation convention); the live app fetches trailing windows, whose
  seeded series (RSI/ADX/EMA) and anchored-VWAP anchor can differ slightly.
  (iii) Tuning varied budgets/thresholds only; within-pillar sub-weights
  stay at their v42 rescaled values except where budgets moved. (iv) Final
  rerun arms in 28.4 are in-sample for the final-fit budgets; rely on the
  nested estimate (+0.8542% vs +0.8075% pooled test gate excess) for the
  expected gain.

## 29. Horizon x target-ATR grid for v43 + CSAR (2026-12-08)

### 29.1 Method (tools/calibration/n250-v43-grid.cjs)

Signals are fixed at their production v43 forms (v43 Entry Score and the
frozen-8 CSAR from the SS28 live run; both are horizon/target-invariant
inputs). Labels are recomputed per horizon H from cached candles:
net_H = close[idx+H] / open[idx+1] - 1 - 0.4389% cost, excess vs the same
date's universe mean at that H. Phase 2 simulates barrier exits on the
CSAR+Gate52 picks (and CSAR-only as secondary): entry at next open, target
T x ATR% for T in {0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5}, stop 1.8xATR clamped
[1.5, 6.0]%, same-bar double-hit counted stop-first (conservative),
gap-through exits at the bar open, timeout at close[idx+H]. This phase is
exact for CSAR (its features/labels do not depend on the Entry config); the
effect of changing the Entry Score's internal horizonDays/targetATR config
on its swing/breakout empirical rates was NOT swept (see caveats).

### 29.2 Horizon sweep (per-trade net / excess %, week t on excess)

| signal | H10 | H15 | H20 | H25 | H30 |
|---|---|---|---|---|---|
| CSAR top10 exc (t) | +0.503 (3.65) | +0.841 (4.90) | +1.166 (5.80) | +1.390 (5.74) | +1.499 (5.57) |
| CSAR+Gate52 exc (t) | +0.542 (3.43) | +0.894 (4.78) | +1.226 (5.58) | +1.440 (5.42) | +1.535 (5.15) |
| Entry>=52 exc (t) | +0.295 (2.68) | +0.443 (3.38) | +0.604 (4.06) | +0.716 (4.15) | +0.791 (4.11) |
| Universe net | +0.208 | +0.528 | +0.992 | +1.288 | +1.721 |

Excess per day peaks at H20 for both CSAR signals (0.058-0.061%/day vs
0.056-0.060 at H15 and 0.050-0.056 at H30); week t peaks at H20 and plateaus.
Fold pattern is unchanged (6/7 positive; 2025H1 negative at every H).
Entry>=52 folds-positive drops from 6/7 at H15 to 4/7 at H20+. Short
horizons are cost-dominated: at H3 even CSAR picks are net-negative
(-0.34%) after the fixed 0.4389% cost.

### 29.3 Barrier grid: target/stop exits destroy value at every multiple

On CSAR+Gate52 picks, EVERY (H, T) barrier cell is net-negative (range
-0.06% to -0.45% per trade, week t -2.3 to -5.5), versus hold-to-horizon
+1.29% to +2.67% at the same horizons. Outcomes improve monotonically with
T (larger target = closer to holding): best cells are T=2.5 at every H
(H20/T2.5: -0.061%, target-hit 35.9%, stop 52.0%, timeout 12.1%; current
production T=1.5 at H15: -0.239%, hits 49.4%/43.0%/7.6%). The 1.8xATR stop
truncates the dip-then-run paths that drive CSAR's forward-return edge.
The optimum within the tested family is the boundary: no barrier (hold to
horizon). The current Plan column levels, if traded as exit rules, would
convert a +1.35% (H15) hold expectancy into -0.24%.

### 29.4 Identification

- Best horizon: 20 sessions for CSAR-family signals (peak per-day excess
  and week t, stable folds); 15 remains best-supported for the Entry Score
  standalone (fold consistency). CSAR plan horizon and Entry horizonDays
  are separate production constants and can be set independently.
- Best target multiple: none within the barrier family - T=2.5 dominates
  T=1.5 at every H but remains negative; hold-to-horizon (full H, exit at
  close) dominates all barrier cells by a wide margin.

### 29.5 Caveats

Grid selection on the same panel (mitigated by smooth/monotone profiles and
fold consistency, not independent holdout); overlapping long-horizon labels
inflate week-t somewhat; cohort totals across H use different step grids
and are noisy (means/t are primary); barrier sim uses daily bars with
conservative same-bar ordering and no slippage beyond gap-to-open; best
barrier cells are still negative so the ranking of T is robust to these
choices. The Entry internal-config sweep (recomputing swing/breakout
empirical rates at each horizon/target) was not run; changing
SCORE_CONFIG.horizonDays or forwardSim.targetATR in production would change
scores in ways this grid does not measure. Recommended production changes
require separate authorization: CSAR SPEC horizon 15 -> 20 (plan/label
horizon only), and either raising Plan target multiple toward 2.5 or
recasting Plan as target-only/time-exit reference levels.

## 30. OOS exit-strategy tournament: hold-to-horizon vs price-triggered exits (2026-12-08)

### 30.1 Method (tools/calibration/n250-exit-strategies.cjs)

Signals frozen at production v43/CSAR (SS28 live rows). On identical OOS
pick sets (2023H2-2026H2 folds; primary = CSAR top decile AND Entry>=52,
n=8,223; secondary CSAR-only and Entry>=52), 14 pre-declared exit rules are
simulated from next-open entry at 0.4389% cost: hold-to-horizon time exits
H in {10,15,20,25}; target+stop barriers; target-only; stop-only; ATR
trailing stop (1.8x, previous-bar peak convention); partial half-exit at
target. Same-bar double-hit = stop-first; gap exits at bar open. Primary
comparison is paired (same picks) week-clustered mean difference vs Hold15,
plus per-fold winners. Exit-rule selection on this same OOS panel is the
selection caveat; gaps below are large and fold-consistent.

### 30.2 Results (primary picks CSAR+Gate52, ranked by mean net)

| strategy | net/trade | excess | paired vs Hold15 (mean/t) | exc folds |
|---|---|---|---|---|
| Hold 25d | +2.6656% | +1.4403% | +1.4104 / 4.78 | 6/7 |
| Hold 20d | +2.1653% | +1.2256% | +0.8672 / 4.25 | 6/7 |
| Hold 15d | +1.3538% | +0.8940% | baseline | 6/7 |
| Target-only T2.0 H20 | +1.0128% | +0.0732% | -0.3482 / -1.91 | 4/7 |
| Hold 10d | +0.7172% | +0.5423% | -0.7057 / -3.38 | 6/7 |
| Stop-only H20 | +0.5631% | -0.3766% | -0.8198 / -3.55 | 4/7 |
| Target-only T1.5 H15 | +0.4965% | +0.0367% | -0.9328 / -5.07 | 4/7 |
| Partial half T1.5 H15 | +0.0165% | -0.4433% | -1.4267 / -6.18 | 4/7 |
| Trailing 1.8x H20 | -0.0341% | -0.9737% | -1.5107 / -5.46 | 3/7 |
| Barrier T2.5 H20 | -0.0611% | -1.0007% | -1.4916 / -6.07 | 4/7 |
| Barrier T1.5 H15 (current plan) | -0.2390% | -0.6988% | -1.7238 / -6.09 | 4/7 |

Same ordering on CSAR-only and Entry>=52 pick sets (holds sweep the top
three by mean net in all three). Per-fold winners on primary picks: Hold25
in 5/7 folds, Hold20 in 2026H2, trailing in 2024H2 (least-negative fold).
Exit mix explains the mechanism: trailing stops exit 96% of trades, stops
trigger on 43-52% of barrier trades, and target exits cap the continuation
that time exits capture. Target-only variants have the highest hit rates
(0.63-0.65) but still lose paired vs Hold15 because capped winners give
back more than avoided losers save.

### 30.3 Identification

- No-barrier time exit is the best family at every horizon tested: every
  price-triggered variant (barrier, target-only, stop-only, trailing,
  partial) is significantly worse than Hold15 paired (t -1.9 to -6.2).
- Within holds, Hold15 is NOT the optimum on this panel: Hold20 and
  Hold25 beat it paired (t +4.25 / +4.78). Per-day excess peaks at H20
  (SS29); raw per-trade means keep rising to H25 partly via universe drift
  (universe net H25 +1.288% vs H15 +0.528%), and Entry-only fold
  consistency drops to 4/7 beyond H15 while CSAR sets hold 6/7.
- Recommended production horizon for the CSAR plan/label: 20 sessions.
  Entry Score internal horizonDays stays 15 pending a config sweep (SS29
  caveat). The Plan column's target/stop levels should not be traded as
  exit rules on this evidence; recasting Plan as horizon/time-exit
  reference levels (or dropping the stop) is the evidence-aligned change,
  subject to separate authorization.

### 30.4 Caveats

Exit-rule selection reuses the same OOS panel (mitigated by paired tests,
fold winners, and gap sizes, not eliminated); daily-bar simulation
conventions (stop-first same-bar, gap-to-open exits, no slippage beyond
cost) favour stops if anything; cohort totals across different H use
different rebalance grids and are not directly comparable (means and
paired diffs are primary); trailing-stop intrabar ordering uses the
previous-bar peak convention.

## 31. Horizon refinement within the 2-3 week mandate + Plan recast (2026-12-08)

### 31.1 Refinement H=7..20 (tools/calibration/n250-horizon-refine.cjs)

Holds only, frozen v43/CSAR picks, paired vs H15. Within 2-3 weeks
(H<=15) excess per day rises monotonically on CSAR+Gate52 picks:
H7 0.0471, H10 0.0542, H11 0.0553, H12 0.0587, H13 0.0585, H14 0.0594,
H15 0.0596 (%/day). Paired vs H15: H12 -0.4101 (t -2.91), H13 -0.3250
(t -3.28), H14 -0.0883 (t -1.36, not significant). No interior peak at
12-14 beats 15; 15 is the constrained optimum (boundary of the mandate,
curve still rising gently beyond: H16 0.0599/day paired +0.2305 t 3.03,
H20 per-day peak 0.0613). Entry>=52 per-day excess is flat at 0.029-0.030
from H10 onward. Longer holds are excluded by the 2-3 week requirement
regardless of raw per-trade means (universe drift inflates them).

### 31.2 Plan recast to time-exit framing (production)

Per SS30 evidence, the Plan column no longer presents target/stop exits:
- csar-ranking.js planFrom: basis/exitStyle = time_horizon, adds
  referenceMovePct/referencePrice aliases of the 1.5xATR move; note now
  states hold-to-horizon-close with no booking/stop-out trigger. Legacy
  fields (stopPct, stopPrice, rewardRisk, breakEvenTargetProb, netAt*)
  are retained in the plan object for compatibility with frozen watchlist
  snapshots and other consumers, but are no longer displayed as exits.
- Screener Plan cell: "+x.x% ref" / "15d time exit"; tooltip rewritten
  (entry, reference move, day-15 close exit, cost, SS30 evidence note);
  column sort now by reference-move % (was reward:risk).
- Watchlist Plan cell, header tooltip, sort (reference move), and CSV
  ("+x.xx% ref/15d") recast identically; frozen snapshots from before the
  recast render correctly through the new cell (targetPct/horizonDays).
- Stock-detail math block and CSAR explainer entry-plan card updated to
  time-exit wording. Horizon remains 15 sessions and the reference move
  remains 1.5xATR (a travel scale, not a tuned exit trigger).

### 31.3 Verification

node --check on app-core.js, csar-ranking.js, redesign-v2.js; refinement
and tournament harnesses run on the full OOS panel; npm run build; zero
remaining "break-even target probability" / "reward:risk" / "Deterministic
ATR" strings in app-core.js. Pre-change backup:
backups/pre-plan-recast-20261208/.

## 32. Production-path parity: MTF screener vs harness daily scores (2026-12-08)

### 32.1 Method (tools/calibration/n250-parity-mtf.cjs)

The live screener scores via computeCompatEntryScore (multi-timeframe
TI.computeMultiTFEntryScore + momentum tilt with gates reapplied), while
the SS28 live harness replicated the daily-only computeEntryScore path.
On four OOS dates (2023-12-28, 2024-12-30, 2025-12-29, 2026-06-29;
937 symbol-dates), sandbox production calls were compared row-by-row:
(a) harness daily replication (SS28 rows file), (b) production
computeEntryScore daily, (c) production MTF without tilt, (d) production
MTF + momentum tilt with gates reapplied (screener-equivalent finalScore).
No hourly candles exist in the calibration cache, so MTF here is D+synth-W
renormalized weights (production live adds H at 30% weight - see caveats).

### 32.2 Results (pooled n=937)

| comparison | MAE | mean diff (A-B) | Pearson | Spearman | pass>=52 A | pass>=52 B | agreement |
|---|---|---|---|---|---|---|---|
| harness vs prod-daily | 0.010 | -0.001 | 1.000 | 1.000 | 21.66% | 21.77% | 99.89% |
| harness vs MTF+tilt (screener) | 3.121 | -1.364 | 0.991 | 0.987 | 21.66% | 25.61% | 96.05% |
| prod-daily vs MTF+tilt | 3.120 | -1.363 | 0.991 | 0.987 | 21.77% | 25.61% | 96.16% |
| MTF-no-tilt vs MTF+tilt | 2.687 | -1.170 | 0.994 | 0.991 | 22.31% | 25.61% | 96.26% |

- Replication fidelity: harness vs production daily MAE 0.01, one
  discordant pass in 937 - the SS28 harness scores are the production
  daily scores.
- Path effect decomposition: MTF aggregation alone (daily -> MTF-no-tilt)
  moves pass rate 21.77% -> 22.31% (+0.5pp; pillar MAE trend 0.63,
  pullback 0.31, swing/breakout/regime/range 0.00 as expected for
  daily-only pillars). The momentum tilt contributes the rest
  (22.31% -> 25.61%): discordant rows are exclusively upward crossings
  (37 compat-only passes, 0 harness-only passes pooled; every sampled
  discordant row has tilt +2.2 to +5.0). Compat scores average +1.36
  points vs daily.
- Inside CSAR top decile (n=94 pooled): gate pass harness 88.3% vs
  screener-path 89.4% (+1.1pp). Per date: 95.7/95.7, 91.3/91.3, 66.7/70.8,
  100/100. The harness intersect/gate arms are therefore slightly
  conservative, not materially distorted.
- Per-date overall pass rates (harness -> screener-path): 37.6%->42.5%,
  21.2%->26.8%, 8.8%->11.3%, 19.9%->22.8%.

### 32.3 Verdict and caveats

Rankings are preserved (Spearman 0.987) and CSAR+Gate52 pass rates differ
by ~1pp, so SS28-SS31 conclusions (gate value, hold-to-horizon, horizon
15 within mandate) survive the path change. Standalone Entry>=52 pass
rates from the harness understate production by ~4pp pooled (borderline
strong-momentum names lifted by the tilt). Caveats: no hourly cache, so
live H=30% trend/pullback aggregation and the range pillar hourly part
remain unmeasured parity layers; weekly bars are synthesized from daily
(provider weekly aggregates should match); sample is 4 dates / 937 rows;
tilt uses the frozen production CDF exactly as compat does.

## 33. Full-MTF parity with real hourly/weekly candles (2026-12-08)

### 33.1 Method (tools/calibration/n250-parity-mtf2.cjs)

SS32 lacked hourly candles (calibration cache is daily-only). The offline
store at tools/offline_ohlcv_5y provides provider candles per ticker:
daily (5y, verified bar-identical to the calibration cache on RELIANCE:
1,236 common bars, 0 differences), weekly (5y), hourly (2y from
2024-12-09 - the same range=2y the live fetcher requests for 1h,
data-fetcher.js:298). Parity was rerun on 4 OOS dates (2025-06-30,
2025-12-29, 2026-06-29, 2026-09-30; every second symbol, n=480) with
production sandbox calls: B = MTF D+W(provider weekly), C = B+tilt,
D = MTF D+W+H(real hourly), E = D+tilt (full screener-equivalent),
vs A = harness daily scores.

### 33.2 Results (pooled n=480)

| comparison | MAE | mean diff | Pearson | Spearman | pass>=52 A->B | agreement |
|---|---|---|---|---|---|---|
| A harness vs E full | 3.057 | +0.387 | 0.985 | 0.979 | 14.58%->16.04% | 98.13% |
| A harness vs C (D+W+tilt) | 2.847 | -0.272 | 0.989 | 0.984 | 14.58%->17.08% | 97.50% |
| B vs D (hourly pre-tilt) | 1.452 | +0.656 | 0.995 | 0.993 | 15.63%->14.38% | 98.33% |
| C vs E (hourly post-tilt) | 1.447 | +0.659 | 0.996 | 0.995 | 17.08%->16.04% | 98.54% |
| D vs E (tilt with hourly) | 2.490 | +0.068 | 0.993 | 0.990 | 14.38%->16.04% | 97.50% |

- Hourly aggregation (30% weight on trend/pullback, range hourly part)
  lowers scores on average (mean diff B-D +0.656) and removes a net 1.0-1.3pp
  of passes. Pillar MAE full-vs-daily: trend 1.37, range 0.83, pullback
  0.61, swing/breakout/regime 0.00.
- Net full-path effect vs harness: pass rate +1.46pp (14.58%->16.04%),
  8 upward vs 1 downward crossings in 480 rows. The SS32 D+W-only estimate
  (+3.95pp) was an upper bound; with hourly included the gap roughly halves.
- Inside CSAR top decile (n=42 pooled across 4 dates): gate pass harness
  76.2% vs full production 83.3% (per date 88.9/88.9, 60.0/70.0, 100/100,
  58.3/75.0). Small subset - direction consistent with SS32 (+1.1pp on
  n=94) at a larger point estimate; treat as approx +1-4pp, not a reversal.

### 33.3 Verdict

With the complete production path (real hourly + provider weekly + tilt),
harness daily pass rates are slightly conservative (overall +1.5pp in
production, CSAR-gate +1-4pp on small samples) and rankings correlate
0.98+. SS28-SS31 conclusions stand. Remaining parity caveats: live FYERS
hourly/weekly bars (when FYERS is the selected provider) differ by vendor
from these Yahoo files; offline files were downloaded 2026-12-07 so
late-sample dates use bars as revised by then; every-second-symbol
subsample (n=480) limits CSAR-subset precision (pooled n=42).

## 34. MTF weight (D:H:W) identification (2026-12-08)

### 34.1 Method (tools/calibration/n250-mtf-extract.cjs + n250-mtf-tune.cjs)

Per-TF trend/pullback scores were extracted with production
scoreEntryPillarsForTF on trailing slices (D320/H420/W130 bars; hourly
history exists only from 2024-12-09, so sampled dates run 2025-02-03 to
2026-10-19, every 14th OOS date, 16 dates, 3,797 rows) using offline
provider weekly/hourly candles and calibration daily/index candles.
Daily-only pillars (swing/breakout/regime), MTF range (daily snapshot +
hourly candles), modifiers incl. mtfAlign bonus, spike guard and
index-downtrend leader are production-identical; recombination with
production weights vs full-slice computeMultiTFEntryScore on 24 spot rows:
MAE 0.43, max 2.21 (truncation effect). Candidates: ~200 normalized
(D,H,W) grid triples including production (0.55, 0.30, 0.15). Objective:
CSAR-gate arm excess + 0.5 x standalone>=52 excess (15d labels). Nested
walk-forward over 2025H2/2026H1/2026H2 (train-only grid choice, 21d purge);
final fit on all sampled rows is descriptive.

### 34.2 Results

Nested pooled test (gate arm): tuned-per-fold weights 1.596 (n=212) vs
production weights 1.693 (n=215); standalone: tuned 0.882 vs production
0.830. Per fold: 2025H2 chose D0.778/W0.222 (test gate 0.474 vs prod 0.709,
worse); 2026H1 and 2026H2 chose D0.444/H0.556/W0 (test gate 2.979 vs 2.837
better; 1.672 vs 1.704 slightly worse). Final in-sample fit is the H-heavy
(0.444/0.556/0) at objective 1.8286 vs production 1.7319, but the top-10
in-sample triples span only 1.735-1.829 - a flat plateau. Component
decomposition (full sample, in-sample objective): D-only 1.7122,
D+W(no H) 1.7289, production 1.7319, equal-thirds 1.7119,
H-heavy(0.35/0.45/0.20) 1.7451. Hourly helps modestly in-sample
(stand/gate excess up, D+H best), weekly adds ~nothing (D-only vs D+W
+0.017), and equal weights are within noise of production.

### 34.3 Identification

The production weights (D 0.55 / H 0.30 / W 0.15) cannot be reliably
beaten out-of-sample on the primary CSAR-gate metric: nested tuned
weights pooled worse on gate excess (1.596 vs 1.693) with unstable fold
choices. Recommendation: KEEP production weights. The in-sample H-heavy
optimum is not adopted (nested 2026 folds were mixed and 2025H2 chose a
different family entirely). Identification limits: 16 sampled dates /
3,797 rows, hourly history only from Dec-2024 (thin early folds),
truncated-slice extraction (validated MAE 0.43), momentum tilt excluded
from the sweep (applied after aggregation in production; weight ranking
is tilt-independent to first order). A denser date sample (every 3rd-5th
date, ~3x rows, ~30-45 min extraction) would sharpen identification if
revisited.

## 35. Limit-entry fill model (2026-12-08)

### 35.1 Question and method (tools/calibration/n35-limit-entry.cjs)

For a buy limit placed after the close, the fill event is "next session's
low trades at or below the limit". For each of the trailing 15 sessions,
depth = (prevClose - low) / prevClose measures how far below the prior
close that day's intraday low struck (daily low/range/volume are the
intraday-movement summary available for the whole scanned universe;
per-stock intraday fetches for ~250 names are not viable at scan time).
The empirical depth distribution estimates P(fill) at any discount below
the last close. Variants tested: stock-only CDF (U), volume-weighted CDF
(V), and blends with a pooled prior in vol-scaled units (depth/ATR%,
fit on signal dates < 2025-01-01, 835,485 observations; B30/B50/B70 =
stock weight 0.3/0.5/0.7). Evaluation on signal dates >= 2025-01-01,
245 symbols, n=116,301 for calibration events. Rule evaluation uses the
deepest tick-rounded price whose model P(fill) still meets a target tau,
n=112,635 with a 15-session forward outcome (all-in cost 0.4389%).

### 35.2 Calibration (Brier, lower better; climatology = base-rate Brier)

| discount | base rate | climatology | U | V | B30 | B50 | B70 |
|---|---|---|---|---|---|---|---|
| 0.5% | 0.704 | 0.2086 | 0.2190 | 0.2290 | 0.2088 | 0.2102 | 0.2128 |
| 1.0% | 0.510 | 0.2499 | 0.2576 | 0.2663 | 0.2462 | 0.2478 | 0.2508 |
| 1.5% | 0.352 | 0.2281 | 0.2303 | 0.2389 | 0.2206 | 0.2221 | 0.2246 |
| 2.0% | 0.239 | 0.1818 | 0.1817 | 0.1910 | 0.1744 | 0.1755 | 0.1774 |
| 3.0% | 0.110 | 0.0980 | 0.0977 | 0.1070 | 0.0940 | 0.0945 | 0.0955 |

Volume-weighting the 15-session window is WORSE than unweighted at every
discount and is rejected. Blends beat climatology at 1.0% and deeper;
B30 is marginally best, B50 close behind, and B50 keeps the stock's own
history primary. B50 calibration buckets at a 1% discount shrink toward
the middle (pred 0.147 -> actual 0.252; pred 0.657 -> actual 0.591): the
15-observation stock CDF is noisy, which is exactly what the prior fixes.

### 35.3 Rule evaluation (deepest price with P(fill) >= tau)

| rule | actual fill | mean depth | fwd15 \| filled | close below limit \| filled |
|---|---|---|---|---|
| U tau 0.55 | 60.8% | 0.82% | -0.000% | 52.2% |
| U tau 0.65 | 67.1% | 0.64% | -0.063% | 53.2% |
| U tau 0.75 | 78.2% | 0.30% | -0.207% | 55.4% |
| B50 tau 0.55 | 61.1% | 0.81% | +0.019% | 51.7% |
| B50 tau 0.65 | 70.7% | 0.54% | -0.095% | 53.3% |
| B50 tau 0.75 | 79.8% | 0.27% | -0.202% | 55.3% |
| fixed -1% | 50.9% | 1.01% | +0.222% | 50.4% |
| prior-day low | 48.7% | 1.33% | -0.006% | 52.3% |
| EMA20 level | 63.4% | -0.19% | -2.418% | 80.7% |
| buy at close (baseline) | - | - | +0.047% (all) | - |

Deeper fills are slightly better forward (dip selection), shallow
high-fill levels give back the discount to adverse selection. EMA20 as a
limit level is harmful (often above the close in downtrends). The model
is an execution aid for setting a limit on an already-selected stock,
not a standalone selection signal: filled-limit forward returns are
approximately flat versus buying at the close, with a 0.5-0.8% better
entry price when filled.

### 35.4 Production implementation and parity

StoxRedesignV2.limitEntry (src/stox/redesign-v2.js) implements B50 with
tau = 0.60, depth cap clamp(3 x ATR%, 1%, 5%), 0.05 tick floor. The
pooled prior is frozen as 41 quantiles (2.5% steps, fit period above).
Parity run of the production function over the same evaluation set
(tools/calibration/n35-limit-parity.cjs): n=112,635, mean predicted
65.6% vs actual fill 66.1%, mean depth 0.67%, fwd15|filled -0.039%;
probability buckets track closely (60-70%: pred 64.2% vs actual 64.6%;
70-80%: 73.2% vs 73.8%). Wired into assess() as limitEntry and shown in
the Screener as the "Best Limit" column (price + fill %). Caveat: the
prior quantiles are frozen from this panel; if the universe or vol
regime shifts materially, refit with n35-limit-entry.cjs.

## 36. Delivery quantity / delivery % (IndianAPI) (2026-12-10)

### 36.1 Data source and hard constraints

Delivery quantity and delivery % are sourced from IndianAPI
(stock.indianapi.in per the api-1.json spec servers entry; the
analyst.indianapi.in host serves a different, newer spec and rejects
keys issued for the stock host). GET /historical_data returns a
Volume dataset of [date, volume, {"delivery": N}] triples. Verified
live 2026-12-10: `delivery` is the integer delivery percentage
(%Dly Qt to Traded Qty), populated for every trading day returned
(e.g. RELIANCE 247/247 days, range 21-86).

Period semantics are the binding constraint: period=1yr returns
DAILY rows (~247 bars); period=3yr and 5yr return WEEKLY aggregates
(157 / 262 rows) despite the larger window. Daily delivery depth is
therefore capped at ~1 year regardless of period requested. Any
longer-window delivery backfill is impossible via this API; the
bhavcopy archive would be the alternative (one sec_bhavdata_full
file per day, all symbols, not implemented).

Quota economics drove the integration design: the free tier allows
500 calls/month and each symbol costs 1 call (the 1yr history comes
in that single response). A screener scan must therefore NEVER fetch
delivery (200 symbols/scan would exhaust the quota in ~2 scans).
Delivery is fetched only on explicit per-row Fetch clicks in the
Screener, on demand in the Technical Indicators / Single Stock
Analysis panels (daily), and in batch backtests when a key is saved.
Results are cached (fetcher memory 20h; Screener cells persist in
localStorage) and an on-device monthly counter tracks real network
calls. The studies below consumed roughly 300 calls in total
(including an initial mistaken weekly-period pull); the counter in
the app is per-browser and undercounts other devices sharing a key.

### 36.2 Study method

Universe: tools/calibration/.cache-n250 (244 symbols; 240 with
delivery data; GVT_D, M_M and M_MFIN returned no datasets payload,
OIL timed out once). Prices to 2026-12-07; delivery to 2026-12-09.

Signals: production computeEntryScore (single-TF daily, 420-bar
windows, index slice aligned by date) sampled every 3rd bar where a
delivery row exists for the bar date and >=20 delivery rows precede
it; records kept for score >= 40 (n=5,307; BUY+ subset score>=52
n=3,163). Features at the signal bar: dp (delivery %, known after
the close, hence point-in-time valid for next-open entry), dpAvg20,
dpAvg5, delivery qty (dp% x API volume) and its 20d ratio, price
volRatio, up-day and above-SMA20 flags.

Outcome (identical to the production plan): entry at next bar open,
target = 1.5 x ATR14% at the signal bar touched intraday within 15
sessions, else horizon close; net of 0.4389% all-in cost.

Walk-forward: chronological split at 2026-07-01 (train n=2,983 /
test n=2,324 recorded signals) plus 4 equal time folds. Three
predeclared bonus candidates were evaluated:
V1 (strong dp>=50 & avg20>=40 & up-day +2; healthy dp>=30 +1;
churn dp<15 & volRatio>1.5 -2; fade avg5<avg20-15 & aboveSMA20 -1),
V2 (dp>=avg20 +1; dp<20 -1), V3 (mid-band 30<=dp<50 +1; dp>=65 -1;
dp<20 -1); adjusted cohort = score+points >= 52. Six penalty-only
variants (P1-P6) were evaluated the same way.

### 36.3 Results

Delivery % is an inverted-U, not a conviction ramp. Within BUY+
signals (all folds pooled):

| Bucket | n | Hit % | Net %/trade |
|---|---|---|---|
| dp < 20 | 26 | 50.0 | -0.147 |
| dp 20-30 | 215 | 51.2 | -0.716 |
| dp 30-40 | 576 | 55.7 | +0.034 |
| dp 40-50 | 975 | 54.5 | -0.109 |
| dp 50-65 | 1,142 | 49.9 | -0.803 |
| dp >= 65 | 229 | 47.6 | -0.931 |
| dp >= avg20 | 1,648 | 50.3 | -0.722 |
| dp < avg20 | 1,515 | 54.5 | -0.122 |
| STRONG (V1 condition) | 645 | 46.8 | -1.120 |
| CHURN (dp<20 & volR>1.5, all scores) | 26 | 23.1 | -4.177 |

The best bucket in both halves is dp 30-50; dp>=50, dp>=avg20, a
delivery-qty spike (dqRatio20>=1.3: 50.1% / -0.613% within BUY+) and
the V1 STRONG combo all underperform. Per-symbol consistency agrees:
within BUY+, dp>=40 beat dp<40 on net in only 12 of 41 symbols with
both buckets populated (29 the other way).

Candidate modifiers (adjusted cohort vs base score>=52):

| Rule | All: adj net | Train adj | Test adj | Added trades (test) |
|---|---|---|---|---|
| Base | -0.434% | -0.263% | -0.678% | - |
| V1 bonuses | -0.489% | -0.329% | -0.714% | 48.1% hit, -1.290% |
| V2 dp>=avg20 | -0.464% | -0.300% | -0.695% | 47.2% hit, -1.313% |
| V3 mid-band | -0.453% | -0.272% | -0.710% | 44.4% hit, -2.263% |
| P2 climax>=65 -2 only | -0.408% | -0.238% | -0.650% | (drops only) |

Every bonus rule degraded or matched base in every fold. The only
fold-consistent improvement is penalty-only: dropping marginal
climax trades (score 52-53.9 with dp>=65, n=34 pooled) removed
trades averaging 32.4% hit / -2.891% net, improving cohort net by
~+0.026pp/trade. The churn penalty (dp<20 & volRatio>1.5, -2) fired
on 0 BUY+ trades in-sample (its toxic cohort sits mostly below 52)
but is retained as a cheap guardrail consistent with the bucket data.

### 36.4 Production implementation

- Fetcher (src/stox/data-fetcher.js): period=1yr daily pull,
  20h in-memory cache, monthly on-device usage counter (500 limit),
  enrichCandlesWithDelivery() merging {dq, dp} onto candles
  post-sanitize; unit auto-detect kept as a safety net (<=100 =>
  %, else quantity) although the live field is verified %.
  BUG FOUND BY THIS STUDY: the original integration used period=5yr,
  i.e. weekly rows - daily mapping was sparse and the "20d avg" was
  20 weeks. Fixed to 1yr before the scoring changes below.
- Engine (src/stox/indicators.js): buildEntrySnapshot carries
  deliveryPct/deliveryAvg20/deliveryAvg5 from enriched candles;
  buildEntryModifiers applies ONLY the two study-backed penalties
  (climax dp>=climaxThresholdPct (65) -2; churn dp<churnMaxPct (20)
  at volRatio>churnVolRatio (1.5) -2), tunable under
  SCORE_CONFIG.modifiers.delivery (Settings -> Score Config ->
  Modifiers, last five fields; penalty 0 disables). No bonuses.
  Missing delivery data is neutral everywhere.
- Screener: new Delivery column (between Plan and Best Limit).
  Scan scores are delivery-free; the per-row Fetch button (1 call,
  persisted in localStorage stox_delivery_cells_v1) shows
  dp% / verdict / 20d avg and recomputes that row's Entry Score with
  enriched daily candles (fetcher-cached series, no extra call),
  displaying the score delta. Header tooltip shows this device's
  monthly usage count. Table uses fixed layout with colgroup
  percentages at minWidth 1700 so all 26 columns fit 1920px displays
  without a horizontal scrollbar.
- Panels: Technical Indicators (Stock Analysis page) and Single
  Stock Analysis show a Delivery % card on the daily timeframe;
  Single Stock MTF scoring enriches its daily leg; the Backtest
  batch path enriches its dataMap when a key is saved. Verdict
  bands were relabelled to match the evidence: Climax >=65,
  High 50-65, Healthy 30-50, Low 20-30, Very low <20 (the previous
  "Strong >=50" wording contradicted the study).
- Deliberately NOT built: delivery bonuses in any pillar, a CSAR
  9th feature (frozen composite; would need its own fold study and
  turnoverTrend already covers part of the ground), ML delivery
  features (retrain-gated), horizon/exit-score delivery terms.

### 36.5 Caveats

One market year (2026) and one regime dominate the test half (base
hit fell 55.7% -> 47.5% between halves); sampled signals stride by 3
bars against a 15-session horizon, so outcomes overlap and nominal
confidence intervals are optimistic; scoring used the single-TF
daily path on 420-bar windows as a proxy for the production MTF
compat score; dp is integer-percent rounded by the vendor. The
adopted penalties are intentionally tiny (they only flip marginal
52-54 scores) - treat delivery as a display/risk-flag input whose
bonus direction this study rejects, and re-run this study on a
second year of daily delivery data (or bhavcopy history) before
considering any positive-points rule.

## 37. NIFTY 250 top-40 by target multiple: 1.5x vs 1.2x vs 1.0x ATR (2026-12-10)

### 37.1 Method (tools/calibration/n250-top40.cjs)

Universe: tools/calibration/.cache-n250 daily files (244 symbols;
240 with CSAR features on sampled dates). Signals are sampled every
5th index bar from bar 300 (184 dates, roughly Feb 2023 to Nov 2026;
the cache ends 2026-12-07 and a full 15-session outcome must fit).
At each sampled bar the production decision path is reproduced in
daily-only form: computeEntryScore on a trailing 420-bar window
(point-in-time, index slice aligned by date) must be >= 52, and the
frozen CSAR percentile that date (StoxCsar.featureRowsAt computed
once per symbol + rankRows per date across the universe) must be
>= 0.75, i.e. BUY/STRONG_BUY after the two-stage entry gate. This
daily-only score is a proxy for the production MTF compat score
(hourly candles are not in this cache); pillar behaviour is the
production daily pillar set.

Outcome (identical signals across the three runs; only the exit
target changes): entry at next bar open; target = MxATR14% at the
signal bar (M in {1.5, 1.2, 1.0} via env N250_TARGET_ATR); win if
the target is touched intraday within 15 sessions, else exit at the
day-15 close; net of 0.4389% all-in cost. Profit factor is
sum(positive net) / |sum(negative net)| per symbol. Rankings use
win rate (then PF) with a minimum of 12 gated trades. 43,629 bars
scored; 9,958 signals at score>=52; 7,032 CSAR-gated in every run.

### 37.2 Cohort results by target multiple

| Target | Cohort | n | Win % | PF | Net/trade |
|---|---|---|---|---|---|
| 1.5xATR | Entry>=52 (all) | 9,958 | 61.4 | 1.37 | +0.779% |
| 1.5xATR | CSAR-gated | 7,032 | 61.1 | 1.34 | +0.743% |
| 1.2xATR | Entry>=52 (all) | 9,958 | 69.0 | 1.32 | +0.610% |
| 1.2xATR | CSAR-gated | 7,032 | 68.6 | 1.30 | +0.585% |
| 1.0xATR | Entry>=52 (all) | 9,958 | 74.0 | 1.27 | +0.460% |
| 1.0xATR | CSAR-gated | 7,032 | 73.7 | 1.26 | +0.444% |

Each step down in multiple buys roughly +6-8pp hit rate and pays
roughly -0.15pp net per trade and -0.04 PF. The CSAR gate itself is
approximately neutral in this daily-only sampled implementation
(gated vs ungated remainder within 1pp hit and 0.1pp net at every
multiple); production MTF scores may interact with the gate
differently (see SS32/SS33 parity caveats).

Walk-forward (select Top-40 on pre-2025 signals, evaluate 2025+):
the train-selected list lags the gated universe out-of-sample at
every multiple (1.5x: 51.7% vs 55.0% universe hit; 1.2x: 61.4% vs
62.6%; 1.0x: 67.6% vs 68.5%; PF 0.81-0.83 in all test halves). The
full-period rankings below are therefore descriptive leaderboards of
where the current architecture has historically worked, NOT
validated stock-selection alpha. Fold profiles of the full-period
Top-40 (2023/2024/2025/2026 hit rates at 1.0x: 89.4 / 80.3 / 78.0 /
79.7%) mostly reflect in-sample selection plus the friendlier
2023-24 regime.

### 37.3 Top-40 at 1.0xATR (win rate, then PF; min 12 trades)

| # | Symbol | n | Win % | PF | Net/trade |
|---|---|---|---|---|---|
| 1 | DLF | 28 | 92.9 | 6.89 | +1.66% |
| 2 | ITC | 12 | 91.7 | 56.35 | +1.20% |
| 3 | RECLTD | 55 | 89.1 | 7.47 | +2.43% |
| 4 | AUROPHARMA | 53 | 88.7 | 5.79 | +1.58% |
| 5 | PNB | 34 | 88.2 | 10.48 | +2.16% |
| 6 | PFC | 59 | 88.1 | 4.36 | +2.13% |
| 7 | TMPV | 32 | 87.5 | 5.23 | +1.30% |
| 8 | TRENT | 54 | 87.0 | 1.56 | +0.74% |
| 9 | LTF | 58 | 86.2 | 3.09 | +1.46% |
| 10 | LAURUSLABS | 83 | 85.5 | 3.23 | +1.39% |
| 11 | HAL | 55 | 85.5 | 2.94 | +1.50% |
| 12 | LODHA | 40 | 85.0 | 2.79 | +2.18% |
| 13 | BHEL | 81 | 84.0 | 3.59 | +1.92% |
| 14 | NMDC | 37 | 83.8 | 1.98 | +1.15% |
| 15 | ETERNAL | 73 | 83.6 | 2.17 | +1.40% |
| 16 | JINDALSTEL | 18 | 83.3 | 2.82 | +1.31% |
| 17 | IOC | 24 | 83.3 | 0.91 | -0.20% |
| 18 | ASTERDM | 71 | 83.1 | 2.08 | +1.27% |
| 19 | MAHABANK | 52 | 82.7 | 1.91 | +1.29% |
| 20 | JKCEMENT | 22 | 81.8 | 2.37 | +1.23% |
| 21 | NLCINDIA | 49 | 81.6 | 1.81 | +1.32% |
| 22 | FEDERALBNK | 38 | 81.6 | 1.32 | +0.37% |
| 23 | BHARTIHEXA | 16 | 81.2 | 3.20 | +1.85% |
| 24 | COCHINSHIP | 48 | 81.2 | 2.28 | +2.02% |
| 25 | MAZDOCK | 69 | 81.2 | 2.96 | +2.39% |
| 26 | BLUESTARCO | 69 | 81.2 | 2.23 | +1.52% |
| 27 | HINDALCO | 37 | 81.1 | 1.12 | +0.19% |
| 28 | HUDCO | 52 | 80.8 | 1.96 | +1.80% |
| 29 | SUZLON | 52 | 80.8 | 1.72 | +1.35% |
| 30 | THERMAX | 36 | 80.6 | 2.80 | +1.87% |
| 31 | GICRE | 36 | 80.6 | 1.72 | +1.25% |
| 32 | ZYDUSLIFE | 56 | 80.4 | 2.17 | +0.90% |
| 33 | RADICO | 80 | 80.0 | 2.12 | +1.14% |
| 34 | CHOLAFIN | 35 | 80.0 | 1.49 | +0.60% |
| 35 | TATACOMM | 20 | 80.0 | 1.35 | +0.56% |
| 36 | EXIDEIND | 45 | 80.0 | 1.32 | +0.49% |
| 37 | BSE | 89 | 79.8 | 1.96 | +1.46% |
| 38 | ABB | 49 | 79.6 | 1.29 | +0.44% |
| 39 | BAJAJHLDNG | 34 | 79.4 | 3.44 | +1.89% |
| 40 | POLYCAB | 53 | 79.2 | 1.12 | +0.18% |

### 37.4 Cross-multiple stability

Overlap: 1.5x vs 1.2x = 27/40; 1.2x vs 1.0x = 30/40; 1.5x vs 1.0x =
28/40; all three = 24/40. Persistent top names across multiples:
DLF, RECLTD, HAL, TMPV, TRENT, LAURUSLABS, COCHINSHIP, NMDC, PFC,
ETERNAL, HUDCO, SUZLON, BLUESTARCO, BHEL, BSE, MAZDOCK, EXIDEIND,
NLCINDIA, LTF, MAHABANK, THERMAX, GICRE. Names entering only at
1.0x (vs 1.2x): ITC, JINDALSTEL, ASTERDM, JKCEMENT, FEDERALBNK,
CHOLAFIN, TATACOMM, ABB, BAJAJHLDNG, POLYCAB. ITC's PF of 56.35 at
1.0x is a small-n artifact (n=12, one small loss) and should be
ignored as a magnitude. IOC is the recurring trap: top-5 win rate
at every multiple but PF <= 1.27 and negative net at 1.2x/1.0x -
wins are capped by the nearer target while timeout losses are not,
so win-rate-only ranking must always be paired with PF (the
production plan's 1.5x multiple mitigates exactly this).

### 37.5 Identification and caveats

1) Target multiple is an expectancy-vs-hit-rate dial, not a free
lunch: 1.0x buys +12.6pp hit rate over 1.5x for -0.30pp net/trade
and -0.08 PF cohort-wide. Choose by objective (smoother harvesting
vs max net/trade), not by the leaderboard.
2) Per-symbol rankings do NOT persist walk-forward (37.2): treat
the lists as historical-behavior shortlists to validate live
through the normal CSAR+Entry gate, never as buy lists.
3) Method limits: daily-only score proxy (no hourly MTF leg in this
cache), every-5th-bar sampling with overlapping 15-session outcomes
(nominal counts overstate independence), min-12-trades filter still
admits small-n extremes, and the sample window is dominated by the
2023-24 regime. Re-run with full MTF scoring and per-bar (stride-1)
signals before promoting any name-level conclusion.










