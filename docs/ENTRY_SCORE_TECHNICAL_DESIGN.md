# StoX Seven-Pillar Entry Score — Technical Design

**Status:** current v40 behavior, StoX `9.1.0`, score config version `40`.  
**Authority:** `src/` is the build input. Only generated `dist/` is published, and `dist/` is never hand-edited. Rebuild with `npm.cmd run build`.  
**Scope:** this document describes the engine output and the gate boundary that remains authoritative for optional post-score pattern/ML overlays. It is a design and implementation record; approved review decisions D1–D6 are implemented in v40.

---

## 1. Purpose and invariants

The Entry Score is a bounded `0–100` setup-quality score. It answers **“how good is this entry setup?”**; it is not, by itself, a buy signal and does not replace Expected Value (EV), risk sizing, or position monitoring.

Invariants kept by this design:

1. Seven pillars, one shared `0–100` budget.
2. Final engine score:
   ```text
   finalScore = clamp(rawTotal + netModifiers, 0, totalPillarMax())
   ```
   With defaults, `totalPillarMax()` is `100`. The cap is derived dynamically so user-tunable budgets cannot silently exceed the scale.
3. Hard gates preserve the protective behavior of the old model: spike suppression, index-downtrend cap, and the missing-confidence classification cap. The dead Strong-Buy raw-score downgrade and the break-even Entry Score gate were removed in v40; break-even is an EV diagnostic.
4. ATR targets are per stock and per signal bar. Missing ATR returns `null`; there is no fixed-percent fallback in the live StoX path.
5. Live scores use completed candles from every provider. Live quotes and charts may show the forming bar; score math does not.
6. F&O is a bounded modifier/IV layer inside the existing budget, never a new pillar and never a way to bypass hard gates.
7. `SCORE_CONFIG_VERSION` is `40`, marking the approved D1–D6 scoring and gate fixes. Saved v39 configs reset to v40 defaults.

---

## 2. Source map and runtime call flow

### 2.1 Canonical files

| Concern | Source |
|---|---|
| Score config, pillar formulas, aggregation, gates, classification | `src/stox/indicators.js` |
| Provider-neutral completed-bar boundary and live wrapper | `src/stox/app-core.js` |
| FYERS normalization and F&O context construction | `src/stox/fyers-adapter.js` |
| Provider-neutral OHLCV/quote wrapper and cache TTLs | `src/stox/data-fetcher.js` |
| EV final decision label and frozen target snapshots | `src/stox/expected-value-engine.js` |
| Backup/sync/config persistence | `src/stox/backup.js`, `src/stox/sync.js` |

Ownership boundary: StoX Score Config defines the ATR target, stop geometry and cost inputs. The EV engine prices that configured plan and owns only the final trade-qualification label; it does not redefine the Entry Score plan or feed target/stop/cost qualification back into the score.

Key engine functions in `indicators.js`:

- `computeEntryScore()` — single-timeframe daily score.
- `scoreEntryPillarsForTF()` — per-timeframe structural pillars.
- `computeMultiTFEntryScore()` — production MTF score; this is the live path.
- `buildEntrySnapshot()` — compact scoring snapshot.
- `calcRangeAdequacyDetail()`, `calcConfidencePillarScore()`, `calcTrendHealthScore()`, `calcPullbackScore()`, `calcSwingPotentialScore()`, `calcBreakoutContinuationScore()`, `calcMarketRsAlignmentScore()`.
- `buildEntryModifiers()`, `foPoint()`, `normalizeFoFields()`.
- `classifyScore()`, `totalPillarMax()`.

Key runtime functions in `app-core.js`:

- `stoxIstClock()`, `stoxCandleDate()`, `stoxSessionOpen()`, `stoxCompletedCandles()`, `stoxAlignIndexCandles()`, `stoxScoreBasis()`.
- `computeCompatEntryScore()` — converts the MTF engine result into the result shape consumed by the UI.
- `buildEntryScoreContext()` — exposes score/pillar/F&O context to confidence, EV, ML and pattern consumers.

### 2.2 Live call flow

```text
Provider candles (Yahoo or FYERS)
  → stoxScoreBasis()                 completed-candle filter + index alignment
  → tfResults W/D/H                  only timeframes with >= 50 completed candles
  → getFnoContextForSymbol()         short-TTL, in-memory F&O registry when available
  → TechIndicators.computeMultiTFEntryScore()
      → seven pillar values
      → net modifiers
      → hard gates
      → classification
  → computeCompatEntryScore()        UI result + boundary metadata
  → optional pattern overlay         records original score/delta
  → UI, snapshots, EV/ML context
```

There are fourteen live `computeCompatEntryScore()` call sites, covering the screener, single-stock analysis, watchlist, Add Entry Score, confidence panels, background refresh, and snapshot fallbacks. All inherit the completed-candle boundary because the filter lives inside the wrapper, not in individual screens.

Historical backtests use their own candle arrays and do **not** apply the live forming-bar filter. QuantX scoring remains a separate engine with its own target settings.

---

## 3. Completed-candle boundary

### 3.1 Problem

Yahoo often omits or nulls the forming daily row. FYERS may return it and could cache it. Without a shared boundary, the same stock could score differently depending on provider or cache timing. The fix was applied at the scoring boundary, not by changing pillar weights.

### 3.2 Rule

All calculations use an IST-aware session window:

```text
Session window: Monday–Friday, 09:15–15:40 IST
15:40 gives a 10-minute vendor buffer after the 15:30 close.
```

`stoxCompletedCandles()` drops the last row when:

| Timeframe | Forming row test |
|---|---|
| Daily | candle date equals current IST date |
| Weekly | candle stamp is on or after the current IST calendar week’s Monday; handles week-start and week-end stamps |
| Hourly | candle stamp is for the current IST clock hour |

`stoxScoreBasis()` then aligns index candles to the stock’s last completed daily or weekly date, so momentum, regime, and breadth checks do not compare a completed stock bar with a forming index bar.

### 3.3 Storage contract

Filtered arrays are kept in a `WeakMap` registered against the in-memory result object and exposed through `window.__stoxScoreBoundary`. Serialized results store only:

- `scoreAsOf`
- `partialBarExcluded`
- `scoreBarsExcluded` (for example `["Daily", "Hourly"]`)

No candle arrays are persisted in unified FSA/Drive backups, exports, or screener snapshots.

### 3.4 Cache alignment

- Outer `fetchOHLCVCached()` TTL: `5 min` during `09:15–15:40 IST`, `24 h` after close; failed entries `60 s`.
- FYERS inner daily/weekly cache: same `5 min` active / `24 h` closed policy.
- Quotes remain live: normal quote cache `15 s`; prefetched screener snapshot `10 min`.

This keeps display responsive while preventing a partial bar from being frozen for 24 hours.

### 3.5 UI explainer

The score detail card shows, when applicable:

> Market hours: this score uses completed candles through `<scoreAsOf>`. Forming [daily/weekly/hourly] candles are excluded; live price is shown for reference only.

The screener shows an aggregate warning naming the number of rows affected and the excluded timeframes. This is informational only; it does not change the score or add a modifier.

---

## 4. Pillar budgets

### 4.1 Current shipped budgets

`SCORE_CONFIG.pillarMax` in `src/stox/indicators.js`:

| Pillar | Internal key | Current default |
|---|---|---:|
| Range Adequacy | `rangeAdequacy` | **35** |
| Confidence | `confidence` | **25** |
| Trend Health | `trendHealth` | **15** |
| Pullback Quality | `pullbackQuality` | **10** |
| Swing Potential | `swingPotential` | **5** |
| Breakout Continuation | `breakoutContinuation` | **5** |
| Regime / Market–RS Alignment | `regimeAlignment` | **5** |
| **Total** |  | **100** |

Budgets are user-tunable in Score Config. Caps and classification scale from `totalPillarMax()` rather than a hardcoded `100`.

**Source caveat:** many comments and Info paragraphs still cite older maxima (for example Pullback `28`, Swing `12`/`24`, Breakout `22`, Regime `4`/`6`, and superseded calibration constants). The active values are the `pillarMax` object above and the active constants `SWING_CAL = {p0: 0.57, k: 45}` and `BREAKOUT_CAL = {p0: 0.57, k: 35}`.

### 4.2 User-supplied proven allocation — not applied

A different allocation was supplied as proven by the user:

| Pillar | Proven allocation |
|---|---:|
| Range Adequacy | 20 |
| Confidence | 05 |
| Trend Health | 15 |
| Pullback Quality | 20 |
| Swing Potential | 15 |
| Breakout Continuation | 15 |
| Regime | 10 |
| **Total** | **100** |

This is **not** the shipped config and has not been merged. Do not rebase `pillarMax` to this allocation, and do not bump `SCORE_CONFIG_VERSION`, without explicit approval and forward validation.

Because Range Adequacy is normalized, moving only its cap from `35` to `20` would scale its output proportionally. For example, current synthetic qualities `27.8/35`, `22.8/35`, `19.5/35`, and `8.5/35` would become about `15.9`, `13.0`, `11.1`, and `4.9` respectively. That change would also alter confidence normalization and every threshold calibration, so it is a full recalibration, not a one-line edit.

---

## 5. Aggregation pipeline

### 5.1 Raw total

```text
rawTotal =
    rangeAdequacy
  + confidence
  + trendHealth
  + pullbackQuality
  + swingPotential
  + breakoutContinuation
  + regimeAlignment
```

### 5.2 Timeframe treatment

Default `tfWeights`:

```text
Daily 55% | Hourly 30% | Weekly 15%
```

Each timeframe must have at least `50` completed candles.

Aggregated pillars: `trendHealth`, `pullbackQuality`, `swingPotential`, `breakoutContinuation`, `regimeAlignment`.

```text
for each pillar p:
  acc  = Σ(weight[tf] × perTF[tf][p]) for available tf values
  wSum = Σ(weight[tf])                 for available tf values
  agg[p] = wSum > 0 ? min(pillarMax[p], acc / wSum) : 0
```

Missing timeframes are removed from both numerator and denominator, so they do not dilute the pillar. `swingPotential`, `breakoutContinuation`, and `regimeAlignment` are daily-only judgments; hourly and weekly return `null` for them and are excluded by `wSum`.

`rangeAdequacy` uses the best available base snapshot in order D → W → H, with hourly candles from H when present. `confidence` uses hourly + daily + index candles.

If `p_shrunk == null` (no usable confidence evidence), v40 earns `0` confidence points and does **not** rescale the other pillars:

```text
confidencePillar = 0
rawTotal = sum of the seven pillars
classification <= WATCHLIST
```

The former `100 / 75 = 1.3333` upscale was removed because it made absent evidence better than weak evidence. Numeric score is not directly changed by the WATCHLIST classification cap.

### 5.3 Modifiers

Net modifiers are computed once from the base daily snapshot and clamped:

```text
netModifiers = clamp(Σ modifier amounts, -5, +5)
finalScore   = clamp(rawTotal + netModifiers, 0, totalPillarMax())
```

### 5.4 Hard gates

Applied after the clamp, in this order:

| Gate | Behavior |
|---|---|
| Spike | If latest daily bar is a spike or gap exceeds the threshold, cap to `classification.watchlist - 1`, currently `54`. Spike points default to `0`; the cap is the enforcement. |
| Index downtrend | If index close is below SMA200 with at least 200 candles, cap to `45` unless leader override. MTF override: positive `regimeAlignment` or SectorRRG `Leading`. Single-TF override uses leader/SectorRRG logic. |
| Missing confidence | If `p_shrunk == null`, cap classification at `WATCHLIST`; numeric score is unchanged and the other pillars are not upscaled. |

The former `rawTotal < 80` Strong-Buy downgrade and `belowBreakEven → WATCHLIST` downgrade were removed in v40 (D3/D5). `breakEvenP` / `belowBreakEven` remain diagnostic metadata. StoX owns the target/stop/cost inputs; EV prices the plan and owns only the final trade-qualification label.

Classification uses fixed thresholds:

| Final score | Classification | Allocation |
|---:|---|---:|
| `>= 85` | `STRONG_BUY` | 100% |
| `>= 72` | `BUY` | 70% |
| `>= 55` | `WATCHLIST` | 40% |
| `>= 40` | `NEUTRAL` | 0% |
| `< 40` | `AVOID` | 0% |

The `adaptiveThresholds` block exists in config and UI but is not used by `classifyScore()`; backtests remain reproducible on fixed thresholds.

---

## 6. Range Adequacy

### 6.1 Purpose

Range Adequacy asks whether the planned move is actually realistic for this stock. In v40 it is a **plan-quality** score, not a simple ATR% boost.

Default `rangeAdequacy.curve.mode` is `plan`. Legacy `atr` mode remains only for A/B runs:

```text
atr mode: score = pillarMax.rangeAdequacy × band(ATR%, 1.0, 3.5, 9.0)
```

### 6.2 Shared plan geometry

Inputs are percent-based:

```text
atrPct    = ATR14 / close × 100
targetATR = configured ATR multiple         // default 1.5
targetPct = targetATR × atrPct
stopPct   = clamp(1.8 × atrPct, 1.5, 6.0)
horizon   = horizonDays                     // default 10
```

The old `ratio = targetPct / (atrPct × √horizon)` simplified to `targetATR / √horizon`, a constant across stocks, so its `0.08 / 0.30 / 0.90` band was removed from active plan scoring in v40. Missing or invalid stock ATR returns `null`, and the pillar score is `0`. Optional inputs are neutral `0.5`, never zero.

### 6.3 Five fixed internal factors

These weights are fixed internals, not new config knobs. The only live volatility parameter added for F&O is `fo.ivSigmaWeight`.

| Factor | Weight | Logic |
|---|---:|---|
| Efficiency | `0.20` | `ramp(efficiencyRatio10 × directionMultiplier, 0.10, 0.45)`; multiplier `1` for positive ROC10, `0.35` for negative, `0.6` for flat. |
| Geometry | `0.30` | `0.5 × targetGap + 0.5 × stopBuffer` (structural distances only). |
| IV | `0.15` | `impliedMove = straddle% × √(horizon / optionDays)`; `ivRatio = impliedMove / (atrPct × √horizon)`; `iv = 0.5 + ivSigmaWeight × (band(ivRatio, 0.5, 1.0, 2.0) - 0.5)`. Missing options → `0.5`. |
| MTF | `0.20` | `0.75 × band(hourlyAtrPct / (atrPct / √6.5), 0.6, 1.0, 1.8) + 0.25 × daily/hourly direction alignment`; missing hourly → `0.5`. |
| Expansion | `0.15` | `band(average(ATR10/ATR14, BBwidth/BBwidthPrev5), 0.9, 1.2, 2.2)`; missing structure → `0.5`. |

Geometry details:

- Overhead = nearest of `dcUpperPrior`, `swingHigh20`, `bbUpper` above price.
- Support = nearest of `buyRef`, `bbLower` below price.
- `targetGap = overhead == null ? 0.5 : 1 - clamp(overheadATR / targetATR, 0, 1)`.
- `stopBuffer = support == null ? 0.5 : clamp((stopATR - supportATR) / stopATR, 0, 1)`.
- `geometry = 0.5 × targetGap + 0.5 × stopBuffer`.

D4 removed the constant `reach` band and the mostly-constant `stopPct / targetPct` asymmetry term. Geometry is deliberately structural and ATR-normalized. IV is not mixed into geometry because the target is already volatility-scaled; it enters only its own factor, preventing double-counting. Stop clamps still feed EV/break-even display, not hidden Range scoring preference.

Final Range score:

```text
quality = Σ(factor × weight)
score   = pillarMax.rangeAdequacy × quality
```

### 6.4 One-day sensitivity — why one candle can remove ~15 points

Investigated 2026-12-03 against v40. No scoring change was made. The behavior was
reproduced with completed NSE daily/weekly/hourly bars through 2026-12-01 using
the production MTF path. Across 11 large caps and 429 day-over-day pairs, the
median absolute score change was `3.2`, p90 `10.1`, p99 `19.2`, and the maximum
`32.1`. Seventeen pairs (`4.0%`) fell by at least 10 points; 16 of those 17
followed a positive prior session (average `+2.17%`), and the drop day averaged
`-1.84%`. The pattern is a **post-breakout hangover**, not a single bad
calculation.

Worked example — HDFCBANK, 2026-11-26 to 2026-11-27, close `862.00 -> 857.25`
(`-0.55%`), final score `46.1 -> 32.6` (`-13.5`), raw `47.1 -> 33.6`:

| Pillar | Prev | Cur | Delta | What changed on the one candle |
|---|---:|---:|---:|---|
| Range Adequacy | 19.8 | 13.5 | -6.3 | efficiency `-1.7`, geometry `-0.9`, MTF `-2.6`, expansion `-1.1`; IV neutral |
| Breakout Continuation | 5.0 | 0.0 | -5.0 | close fell below the prior 20-day high (871.60), so `detectBreakoutState` turned off |
| Pullback Quality | 7.9 | 5.9 | -2.0 | daily path `10 -> 4.2`: green candle (+4) and volume confirm (+4) both failed; squeeze (+3) stayed |
| Trend Health | 14.4 | 14.1 | -0.3 | hourly trend leg cooled |
| Regime Alignment | 0.0 | 0.1 | +0.1 | Mansfield RS tick |
| Modifiers | -1.0 | -1.0 | 0.0 | unchanged |

Second worked example — HAL, 2026-12-01 to 2026-12-02, close `5410 -> 5460`
(`+0.92%`), final score `57.0 -> 46.8` (`-10.2`), raw `56.0 -> 47.2`. This
reproduction matches the live app's displayed `57 -> 46.8` exactly, and it is
the clearest proof that the drop is **not** a down-day reaction: the stock rose
on the drop day.

| Pillar | Prev | Cur | Delta | What changed on the one candle |
|---|---:|---:|---:|---|
| Range Adequacy | 24.2 | 21.6 | -2.6 | MTF `-1.5`, expansion `-0.9`, geometry `-0.2`; efficiency and IV flat |
| Breakout Continuation | 5.0 | 0.0 | -5.0 | `barsSinceBreakout` moved `2 -> 3`, past the 2-bar freshness window, so the credit expired by age (price still made a new high) |
| Pullback Quality | 6.8 | 5.4 | -1.4 | daily pillar `8 -> 4`: volume confirm failed as `volRatio` fell `2.155 -> 1.409` |
| Trend Health | 15.0 | 14.7 | -0.3 | hourly trend leg cooled |
| Confidence | 0.0 | 0.5 | +0.5 | `p_shrunk` moved just above `p_prior` |
| Regime Alignment | 5.0 | 5.0 | 0.0 | unchanged |
| Modifiers | +1.0 | -0.4 | -1.4 | MTF bonus `2.0 -> 0.6`; mean-reversion penalty stayed `-1` |

`24.2 + 0 + 15 + 6.8 + 0 + 5 + 5 + 1 = 57.0`;
`21.6 + 0.5 + 14.7 + 5.4 + 0 + 0 + 5 - 0.4 = 46.8`.

HAL's `-5` breakout loss is pure **time decay**, not a failed breakout: the
2026-11-30 breakout was one session old on 12-01 (`bsb = 2`) and two sessions old
on 12-02 (`bsb = 3`), one bar past `breakoutFreshMaxBars = 2`. The 5-point
premium simply expired while the price kept climbing. The daily pullback pillar
lost its volume-confirmation gate because `volRatio` dropped below the confirm
threshold on lighter volume. Together with a cooling hourly legs input, that is
the whole `-10.2`.

Why the cliff is possible:

- The prior session was a fresh breakout: `+1.87%`, close above the prior
  20-bar high, volume `1.62x`. That earned the fresh-breakout pillar and the
  breakout/pullback confirmation points.
- The next candle only had to close below that prior high to turn off
  `detectBreakoutState`. It also turned red and lost volume confirmation, which
  removed two discrete Pullback Quality gates at once.
- The breakout credit is a **freshness** credit, not a trend credit: it expires
  after `breakoutFreshMaxBars` (2) regardless of direction. HAL lost the same 5
  points by age while still making new highs, so a green day can drop 10 points
  without any bearish candle.
- Range Adequacy is 35% of the budget and four of its five factors use short
  lookbacks: 10-day efficiency, nearest overhead, 5-hour direction/ATR ratio,
  and 5-bar ATR/Bollinger expansion. One bar moves all four.
- The 25-point Confidence pillar contributed `0` because `p_shrunk` (`0.402`)
  was below `p_prior` (`0.452`). That is v40/D1 behavior and did not change on
  the drop day; it means the visible score is concentrated in the more reactive
  Range pillar.
- Pillar sums and modifiers reconciled exactly to the final score; the completed
  candle boundary held and no hard cap fired. This is **legitimate v40
  behavior**, not an arithmetic bug: the score measures setup freshness, so one
  completed candle can invalidate several freshness gates simultaneously.

Any smoothing change (two-bar confirmation, decayed breakout credit, averaged
range inputs) would alter approved v40 behavior and require a full
recalibration; it was not applied.

### 6.5 Breakout freshness gate — what `breakoutFreshMaxBars = 2` means

`breakoutFreshMaxBars` is not a calibrated probability threshold. It is the
definition of the **entry window** for the Breakout Continuation pillar:

- `barsSinceBreakout = 1` is the crossing bar itself (close above the prior
  20-bar Donchian high); `2` is the first follow-through session. The gate
  admits both.
- Two bars is the minimum window that includes an actionable entry: the
  breakout close is often not tradeable, so the next session must still be
  eligible. From bar 3 onward the move is treated as an extended trend, which
  is the Steady Trend sub-path's job, and the separate `breakoutExtensionCapATR
  = 1.5` gate already handles price-chase distance.
- The same constant defines the training window for
  `empiricalContinuationRate()`, which pools fresh-breakout windows
  (`bsb <= freshMax`) to estimate the stock's own continuation probability.
  Gate and probability model are therefore self-consistent.

Provenance: the value was inherited from the pre-v40 10-point breakout sub-path
in Pullback Quality and carried into `detectBreakoutState()`. The R4/mod16
calibration passes swept the pillar **budget** and re-derived `BREAKOUT_CAL`,
but no sweep of `breakoutFreshMaxBars` is recorded; the 2 is a design choice,
not a fitted breakpoint.

A 2026-12-03 spot-check (50 NSE large caps, 5 years of completed daily bars,
same gate, same 1.5×ATR / 10-session continuation test, `n = 3,879`
gate-valid bars) does **not** show a cliff at 2 → 3:

| `barsSinceBreakout` | n | 10d target hit | 5d hit | avg max DD |
|---|---:|---:|---:|---:|
| 1 | 2,644 | 50.6% | 32.8% | -3.55% |
| 2 | 864 | 51.7% | 32.9% | -3.46% |
| 3 | 268 | 49.6% (CI 43.7–55.6%) | 29.9% | -3.72% |
| 4 | 76 | 43.4% | 23.7% | -3.68% |
| 5+ | 27 | 51.9% | 18.5% | -3.64% |

Day 3 is statistically indistinguishable from days 1–2 (z = 0.40) and slightly
worse on the 5-day and drawdown measures; the visible decay starts around bar 4,
where the sample is thin. So `2` is defensible as a conservative, tradeable
"fresh entry" definition, but it is **not** an empirically derived optimal
cutoff, and the 5-point drop between bars 2 and 3 is a hard step rather than a
measured change in continuation odds.

Changing the constant would also change the empirical rate's sample definition,
so it must not be edited in isolation; it needs the same forward-validation
treatment as a calibration change. It remains `2` in v40.

---

## 7. Confidence pillar and its two roles

There are two distinct confidence objects.

### 7.1 The seven-pillar `confidence` block (25 pts)

`calcConfidencePillarScore()` requires at least `60` hourly candles and `30` daily candles. Otherwise it returns `{score: 0, p_shrunk: null, p_prior: null, p_emp: null, empiricalSampleCount: 0, n_eff: 0, k: 100, breakEvenP: null, belowBreakEven: null, evidenceAvailable: false}`. In v40 this means zero confidence points, no renormalization of the other pillars, and a WATCHLIST classification cap.

```text
p_emp   = empirical probTouch / 100        only if empiricalMethod === 'empirical'
p_prior = 0.35 + 0.30 / (1 + exp(-(atrPct - 3.0) × 1.2))
k       = 100
n_eff   = floor(empiricalSampleCount / 10)
p_shrunk = (n_eff × p_emp + k × p_prior) / (n_eff + k)   // prior when no empirical
excess   = p_shrunk - p_prior
score    = min(1, excess / 0.15) × pillarMax.confidence
```

The prior is volatility-aware. The pillar scores only evidence-driven improvement over that prior; a high-vol name does not earn confidence merely because a vol-inflated prior is high.

Break-even diagnostic (not an Entry Score gate in v40):

```text
breakEven = (stopPct + roundTripCostPct) / (targetPct + stopPct)
belowBreakEven = p_shrunk < breakEven
```

`roundTripCostPct` defaults to `0.24` as the offline mirror; at runtime `planRoundTripCostPct()` reads the statutory stack once from `ExpectedValueEngine.totalRoundTripCost()` so there is a single cost source for the diagnostic. The helper is clamped to `[0.05, 0.95]` and falls back to `0.55` only when target/stop are invalid. Explainers pass an explicit `2% ATR`, producing about `58%` rather than the fallback. D3 removed the classification downgrade: these fields are metadata for panels and EV diagnostics only. StoX owns the plan inputs; EV prices them and owns only the final trade-qualification label.

This pillar does **not** receive `entryScore`; there is no direct Entry Score → Confidence Pillar feedback loop.

### 7.2 Horizon confidence model (0–100 display)

`computeTenDayForwardConfidence()` / `computeHorizonConfidence()` is used by prediction and EV displays. Despite the historical “TenDay” name, the horizon comes from `horizonDays`.

- Empirical touch probability is primary; lognormal reflection is secondary.
- Display calibration in that model uses `calP0 = 0.45`, `calK = 35`.
- When callers pass `entryScoreContext.entryScore`, display confidence may be blended `0.60 × modelScore + 0.40 × entryScore`, with caps for weak entry scores.
- This blended value is not the 25-point pillar above.

---

## 8. ATR-based target layer

### 8.1 StoX helpers

Helpers in `indicators.js` are percent-based:

- `atrPctFromSnapshot(sn)` → `ATR14 / close × 100`.
- `atrPctFromCandles(candles)` → ATR14 from candles, percent of last close.
- `targetPctFromAtrPct(atrPct)` → `targetATR × atrPct`.
- `getTargetPctDisplay(source)` accepts an ATR%, candles, `{dailyCandles}`, or a snapshot and returns a rounded percent, or `null` when no ATR exists.
- Callers that need fractions divide by `100`.

Missing ATR never becomes a fixed fallback.

### 8.2 Config and migration

```text
forwardSim.targetATR = 1.5
horizonDays          = 10
```

`forwardSim.targetPct` is intentionally absent. `normalizeAtrTargetConfig()` deletes legacy `targetPct` and defaults invalid `targetATR` to `1.5`. `setScoreConfig()`, backup restore, sync restore, and startup config repair all run this normalization.

### 8.3 Where ATR targets are used

- Range Adequacy target/stop geometry and reachability.
- Confidence pillar target and break-even diagnostic (not a gate).
- Swing Potential and Breakout Continuation empirical barrier:
  ```text
  target = historicalClose + targetATR × ATR14[historicalBar]
  ```
- EV predictions, target grid `[1, 1.5, 2, 2.5, 3]`, and frozen live target snapshots.
- Backtests use per-signal ATR targets. Fixed mode is opt-in only via `targetMode:'fixed'`.
- Screener ATR columns and target cells recompute live from the completed-bar snapshot; target changes do not require a rescan.
- The Screener filter bar includes a Sector selector that uses the same `SectorRRG.STOCK_SECTOR_ALL || STOCK_SECTOR` map as Steady Leaders, so sector membership and counts match the sector tools. The selector combines with the score/EV filters, includes an `Unclassified` bucket for unmapped tickers, and only narrows the visible rows (scans, saved results and exports are unchanged).

### 8.4 QuantX boundary

QuantX remains independent:

- `Settings → Target Mode`
- Default `percent` `3%`
- `atr` mode uses `ATR% × targetAtrMult`, default `2.5×`
- R:R is not a scored pillar.

StoX pillar budgets are not reused inside QuantX.

---

## 9. F&O enrichment

### 9.1 Purpose and constraints

F&O is a short-TTL risk/confirmation layer for shortlisted symbols only. It is not persisted in unified FSA/`StoxData`, and missing or `no_data` F&O is neutral.

Requirements:

- `contFlag` and expiry filtering are required.
- Basis is scored only as **excess over theoretical carry**:
  ```text
  carryPct          = (carryRatePct - dividendYieldPct) × daysToExpiry / 365
  excessBasisPct    = basisPct - carryPct
  excessBasisPerDay = excessBasisPct / daysToExpiry
  ```
- `carryRatePct` defaults to `7` and is frozen.
- Near-expiry is `min(futuresDays, nearestOptionDays) <= 2`. Near+next combined OI may replace near-month OI during rollover.
- India VIX is market-level regime/risk context only.

### 9.2 Master switch and cap

```text
fo.enabled  = true       // master A/B switch
fo.totalCap = 4          // intended net direct-point ceiling
```

`foPoint(sn, amount)` accumulates direct point contributions on the snapshot and clamps running totals to `±totalCap`. When `fo.enabled === false`, `normalizeFoFields()` returns an all-neutral object and every F&O consumer becomes a no-op.

Gross reach before cap is intentionally asymmetric:

```text
+2.5 / -6.5
```

This is a risk filter; larger downside is deliberate.

| Signal | Points | Pillar / modifier |
|---|---:|---|
| OI × price confirmation or contradiction | `+1 / -1` | Pullback or structural breakout path |
| Excess futures basis confirming/diverging from trend | `+1.5 / -1.5` | Trend Health, non-near-expiry only |
| Near-expiry OI concentration `>= 0.5` | `-1` | Modifier |
| Price under call wall/max pain within `2%` | `-1` | Modifier |
| PCR OI `<= 0.5` or `>= 2.0` | `-1` | Regime Alignment |
| 25-delta put skew `> 5` | `-1` | Regime Alignment |

IV is not a point contribution. `ivSigmaWeight` drives:

- ATM IV daily-sigma blend in forward volatility, and
- the straddle implied-move factor in Range Adequacy.

Only one IV parameter exists; deprecated `fo.rangeIvWeight` is deleted during config normalization.

### 9.3 Current implementation caveat

The intended contract is a single net F&O cap of `±4`. In the current MTF path, `foPoint()` clamps each timeframe’s snapshot, then `computeMultiTFEntryScore()` sums the per-timeframe deltas into the base snapshot. If all three timeframes spend the cap and no later F&O modifier fires, reported `fo.appliedDelta` can exceed `±4`. This is recorded as current behavior, not an approved design change.

### 9.4 Runtime workflow

F&O enrichment is bounded:

- In-memory registry keyed by normalized symbol, TTL `75 s`.
- Default enrichment limit `20` symbols, up to `3` workers.
- Screener exposes `Connect FYERS` / `Check connection`; live FYERS work is blocked without a fresh session.
- Sessions before `06:30 IST` today require re-auth.
- Recommended workflow remains: full Yahoo scan of all `257` stocks first → connect FYERS → enable `fo.enabled` → `Refresh Top N Live`.
- Top-N options stay `5 / 10 / 15 / 20 / 25`. `Refresh Selected` and background refresh force fresh data; normal full scans continue using caches.

---

## 10. Provider and security boundaries

### 10.1 Providers

- FYERS proxy is primary; Cloudflare Worker is primary deployment, with Vercel/local Node secondary.
- Yahoo worker behavior remains intact.
- `fetchOHLCV()` returns provider-neutral `{candles, source}`; quote objects are identical across providers.
- Provider namespace resets prevent Yahoo/FYERS cache contamination when provider or proxy changes.

### 10.2 Secrets

The browser stores only:

```text
stox_fyers_proxy_url
stox_fyers_session_ref
stox_fyers_connected_at
```

The client never stores or ships:

```text
access_token
app_secret / secret_key
appIdHash
```

Tokens remain server-side in encrypted HttpOnly cookies. FYERS session data is not added to the FSA envelope or backups. Google Drive `access_token` strings in sync code are unrelated OAuth tokens.

### 10.3 Unified data path

StoX owns one FSA handle/write queue through `window.StoxData`. Payload version is `v4` with `data.quantx`; legacy `v3` and QuantX imports are migrated. Entry-score results, snapshots, and score config travel through this path; filtered candle arrays do not.

---

## 11. EV, ML, and pattern boundaries

### 11.1 EV

Entry Score is setup quality only. EV qualification separately uses calibrated target probability, modeled outcome distribution, net EV, and evidence confidence.

- `computeScreenerEV()` passes `baseScore`, `baseDecision`, `foContext`, and completed-bar policy to the EV engine.
- EV independently excludes forming daily/index bars via `intraday.partialBar = 'exclude'`.
- First prediction freezes ATR-derived target snapshots; settlement reads the frozen `snap.targetPct` / `decisionSnapshot.targetPct` so later config changes cannot reprice old predictions.
- Qualified ranking uses EV classifications, not Entry Score alone.

### 11.2 ML

Do not add new `FEATURE_KEYS` without retraining every champion. Defaults remain frozen until forward data exists. Permitted tuning is limited to IV blend and OI/basis points, evaluated with walk-forward folds and stratified lift.

### 11.3 Pattern overlay

Optional pattern intelligence runs after `computeCompatEntryScore()`. It may replace `finalScore` and `decision`, while recording:

- `_patternOriginalScore`
- `_patternDelta`
- `_patternApplied`
- `_patternGateAppliedCaps`

This overlay is not one of the seven pillars and does not change pillar budgets. In v40, `reapplyEntryScoreGates()` replays the engine’s spike/index caps and missing-confidence classification cap **after** pattern weighting, power bonuses, and ML blending. A capped score may be lowered by the overlay but cannot be lifted back above its active cap. The sync screener overlay, async `PatternScoring`, and `batch-backtest` adjusted-metrics path all use the same gate boundary.

### 11.4 Holdings

Holdings do not recompute the seven-pillar score on every tick. Stored `holding.entryScore` feeds exit scoring and session confidence; position monitoring runs on its own schedule during market hours.

---

## 12. UI and Info behavior

- Score cards, screener rows, single-stock MTF detail, and the Entry Score analysis card display all seven pillar contributions using the current `pillarMax` values.
- The modifier cell shows the net modifier and a tooltip listing individual reasons.
- The “How the score is calculated” block shows pillar × effective weight → raw → penalties/bonuses → final.
- Score Config exposes seven pillar budgets, classification thresholds, MTF weights, ATR multiple, horizon, and the F&O panel. Numeric F&O editors are intentionally free of hardcoded min/max.
- Info pages explain behavior in plain English, with technical names in `[brackets]`, and read dynamic values from the current Score Config instead of hardcoding them.
- The market-hours warning is driven by `partialBarExcluded` / `scoreBarsExcluded`; it is absent outside the session boundary.
- Settings remains visible even when other navbar pages are hidden.

---

## 13. Config version and migration policy

```text
SCORE_CONFIG_VERSION = 40
```

Version 40 implements approved decisions D1–D6. Version 39 changed what Range Adequacy and Confidence measure and introduced the ATR-target redesign. Neither version changed the shipped `pillarMax` budgets or classification thresholds.

Compatibility rules:

- Saved v39 configs are reset to v40 defaults on load, backup restore, and Score Config sync.
- `defaultTargetATR` / `targetATRs` are the primary EV spellings; `targetATR` / `targets` are accepted legacy aliases.
- `BASIS_REV` remains `'7'`.
- Legacy `forwardSim.targetPct` is removed on restore, sync, startup, and `setScoreConfig()`.
- Deprecated `fo.rangeIvWeight` is removed after merge.
- Additive F&O keys use fallbacks and do not require a version bump.
- Range plan subweights are fixed internals; no new knobs were added.
- `fo.carryRatePct = 7`, `fo.totalCap`, expiry/max-pain/PCR/skew penalties, and `fo.neutralBandPct` remain frozen until forward data exists.

A future change to pillar budgets, classification thresholds, or stored-key meaning requires explicit approval and a version decision. The user-supplied proven allocation in §4.2 is such a change and has not been accepted.

---

## 14. Build and verification conventions

- All edits are made in `src/`; generated files live in `dist/`.
- Rebuild only with `npm.cmd run build`.
- Do not hand-edit `dist/`.
- Runtime version invariants: React `18.3.1`, StoX `9.1.0`, QuantX `1.6.23`, score config version `40`, script order vendor → xlsx → qx → app, one React instance, shared global scope.
- Dist invariant verifier: `verify-atr-dist.cjs`.
- Completed-bar regression test: `test-score-boundary.cjs`.
- v40 decision regression test: `test-v40-review-fixes.cjs`.
- Last recorded build hash in `docs/FYERS_FNO_SCORING_REVIEW.md`: `stox-9.1.0-88a101275ebe`.

This document records the v40 implementation; all runtime code changes were made in `src/` and published only by rebuilding `dist/`.

---

## 15. Approved v40 review decisions

**Status:** all six decisions below are approved and **implemented** in v40. `SCORE_CONFIG_VERSION` is `40`. Pillar budgets and classification thresholds remain unchanged.

### Decision summary

| ID | Decision | Priority | v40 outcome |
|---|---|---|---|
| D1 | Missing confidence must not improve a score or bypass a gate | High | Renormalization removed; WATCHLIST cap added |
| D2 | Confidence calibration is data-gated, not intuitive | High | Report added; `k=100`, `samples/10`, `0.15` frozen |
| D3 | Break-even qualification belongs to EV, not Entry Score | High | Entry Score gate removed; diagnostic metadata retained |
| D4 | Range Adequacy must score only stock-varying geometry | Medium | Structural 50/50 target-gap/stop-buffer geometry |
| D5 | Remove the unreachable Strong-Buy downgrade | Low | Dead branch removed from all score paths |
| D6 | Hard gates must be re-applied after the pattern/ML overlay | High | Gate replay added to sync, async and backtest overlays |

---

### D1 — Missing confidence must never improve a score or bypass a gate

**Decision.** Remove the `totalPillarMax() / (totalPillarMax() - confidenceMax)` renormalization when `p_shrunk == null`. The confidence pillar stays at `0`; the other pillars are not scaled up. A missing evidence input cannot produce `BUY` or `STRONG_BUY`.

Until sufficient hourly/evidence data exists, the classification is capped at `WATCHLIST`. The numeric score is unchanged by this cap, consistent with other classification downgrades.

Because D3 is adopted, there is no Entry Score break-even gate to bypass; the EV engine owns only the final trade-qualification label after pricing the StoX-configured plan.

**Rationale.** The old `100/75` upscale made absent evidence better than weak evidence. A `60/75` non-confidence base becomes about `80` when data is missing, but about `60` when confidence is computed and merely unremarkable. That is a perverse incentive and a documented gate bypass.

**Required behavior.**

```text
if p_shrunk == null:
    confidencePillar = 0
    rawTotal = sum of seven pillar values     // no upscale
    classification <= WATCHLIST
```

**Acceptance tests.**

- Non-confidence pillars `60/75` with missing confidence → final numeric `60`, not `80`.
- Non-confidence pillars `68/75` with missing confidence → numeric `68`, classification capped to `WATCHLIST`.
- Present-but-weak confidence never scores worse than missing confidence at the same pillar base.
- No saved config or import path can reintroduce the renormalization.

**v40 status.** Implemented in single-TF and MTF paths; regression-checked in `test-v40-review-fixes.cjs`.

---

### D2 — Confidence calibration is data-gated, not intuitive

**Decision.** `k = 100`, `n_eff = floor(samples / 10)`, and the `+0.15` excess denominator stay frozen until walk-forward evidence justifies recalibration. They must not be tuned by intuition. v40 adds a repeatable distribution report over the full `257`-symbol scan, callable from Score Configuration via `window.stoxRunConfidenceDistributionReport()` or the “Run confidence distribution report” button.

The report records confidence `p10 / p50 / p90`, percentage at exactly `0`, percentage at or above `20`, empirical sample counts, shrunk probabilities, and break-even diagnostic hit rate by ATR bucket. A hypothetical target of `65%` hits at `2.5% ATR` over `~500` windows may eventually approach `25/25`, but no new calibration is adopted here. The 25-point budget remains nominal, not guaranteed spend.

**Rationale.** At `2.5% ATR`, `p_prior ≈ 0.4563`. With `k = 100`, full marks require about `381` samples even at a 100% hit rate and about `3,420` samples at a 65% hit rate. The empirical lookback is capped at `500` windows, so realistic scores cluster near the bottom of the budget.

**Required behavior.**

- Repeatable distribution report added in v40; run it after a complete scan.
- `k`, `n_eff` scaling, and the `0.15` excess denominator are unchanged and exposed in the report metadata.
- Any future change must be validated walk-forward and then versioned.

**Acceptance tests.**

- Report reads the saved screener results (expected `257` rows), records empirical sample counts, and prints/logs a structured summary.
- No calibration change was applied in v40; forward validation remains a prerequisite.
- No champion ML model is retrained; `FEATURE_KEYS` remain frozen.

**v40 status.** Report implemented; calibration constants unchanged.

---

### D3 — Break-even qualification belongs to EV, not Entry Score

**Decision.** Remove the `belowBreakEven → WATCHLIST` classification downgrade from Entry Score. Keep `breakEvenP` and `belowBreakEven` as diagnostic metadata only. StoX owns the target/stop/cost inputs; the EV engine prices that plan, freezes target snapshots, models outcomes, and owns only the final trade-qualification label.

The Entry Score hard gates after D1/D3 are:

```text
spike cap
index-downtrend cap
missing-confidence WATCHLIST cap
```

**Rationale.** The gate is inverted relative to its stated purpose. At `5% ATR`, break-even is about `0.462` while the prior is `0.625`, so high-vol names pass easily. At `1% ATR`, break-even is about `0.618` while the prior is `0.375`, so low-vol names are structurally downgraded. It is acting as an ATR filter, not a setup-quality filter, and duplicates EV logic with a weaker model.

**Required behavior.**

- `calcConfidencePillarScore()` may still return `breakEvenP` / `belowBreakEven` for display and debugging.
- `computeEntryScore()` and `computeMultiTFEntryScore()` must not reclassify on `belowBreakEven`.
- Info copy must say break-even qualification is an EV check, not an Entry Score gate.

**Acceptance tests.**

- A `2.5% ATR` stock with a BUY-grade setup is not downgraded solely by break-even.
- A `5% ATR` stock is still not automatically qualified; EV must qualify it separately.
- Gate explainers remain accurate or are removed from Entry Score UI.

**v40 status.** Implemented in both single-TF and MTF score paths; UI and Info copy updated to describe break-even as an EV diagnostic.

---

### D4 — Range Adequacy must score only stock-varying geometry

**Decision.** Remove `reach` and `asymmetry` from the Range Adequacy plan geometry. Keep the five-factor outer mix at `20% efficiency / 30% geometry / 15% IV / 20% MTF / 15% expansion`, but redefine geometry as:

```text
geometry = 0.5 × targetGap + 0.5 × stopBuffer
```

Stop clamps (`1.5%` min, `6%` max) remain valid for break-even/EV display, but no longer create a hidden ATR preference inside Range scoring.

If cross-sectional reachability is wanted later, it must come from an explicit empirical target-touch measure with a de-duplication rule against the Confidence pillar. It must not be introduced as another global constant.

**Rationale.** `ratio = targetPct / (atrPct × √horizon)` simplifies to `targetATR / √horizon`, about `0.474` for every stock under defaults. It cannot rank stocks. `stopPct / targetPct` is `1.2` for most stocks, giving a constant `0.93` asymmetry, and only varies when clamps bind — which is an ATR tilt, not signal.

**Required behavior.**

- Delete the `minRatio / peakRatio / maxRatio` reach band from active plan scoring, or mark it legacy-only.
- Delete the asymmetry term from geometry.
- Renormalize geometry to the two structural distances.
- Do not add new config knobs.

**Acceptance tests.**

- Two stocks with identical overhead/support geometry receive the same geometry component, even if ATR differs, assuming IV/hourly/efficiency/expansion are held equal.
- No fixed offset remains in Range quality under defaults.
- Legacy `curve.mode='atr'` remains available for A/B runs.

**v40 status.** Implemented; stale `peakRatio / minRatio / maxRatio` keys were removed from active plan config, and the regression test checks that no `reachRatio` diagnostic remains in Range Adequacy.

---

### D5 — Remove the unreachable Strong-Buy downgrade

**Decision.** Delete the `classification === 'STRONG_BUY' && rawTotal < 80` downgrade. If a Strong-Buy quality ceiling is wanted later, define it on a reachable condition such as `rawTotal >= 85` with an explicit rationale. Do not retain the current condition as a perceived safeguard.

**Rationale.** With modifiers capped at `±5` and `STRONG_BUY` requiring final `>= 85`, `rawTotal >= 80` is mathematically implied. The condition can never fire with defaults.

**Required behavior.**

- Remove the dead branch from both single-TF and MTF score paths.
- Add a regression test proving no fixture changes score or classification.
- Update UI/Info copy so it no longer implies an active Strong-Buy raw-score gate.

**Acceptance tests.**

- Fixture sweep over `0–100` raw scores and `-5…+5` modifiers shows no behavior change.
- Documentation marks the gate as removed, not merely inactive.

**v40 status.** Implemented in single-TF, legacy, and MTF score paths. The regression test asserts no `baseScore < 80` branch remains.

---

### D6 — Hard gates must be re-applied after the pattern/ML overlay

**Decision.** Any post-score overlay must treat the engine’s hard gates as authoritative. After pattern weighting, power bonuses, and ML blending, re-apply in this order:

```text
1. clamp to [0, totalPillarMax()]
2. spike cap        -> watchlist - 1, currently 54
3. index cap        -> 45 unless leader override
4. missing-confidence WATCHLIST cap   (D1)
5. classify from the gated score
```

D3 removes the break-even gate from Entry Score, so it is not re-applied here. The overlay may lower a score; it may not lift a capped score above its active cap.

**Rationale.** The old overlay recomputed `adjustedScore`, clamped only to `0–100`, reclassified, and replaced `finalScore`. With non-uniform pattern weights, power bonuses, or the `25–35%` ML blend, a stock capped at `54` or `45` could be lifted back above the cap.

**Required behavior.**

- Propagate cap metadata from `computeCompatEntryScore()` into the overlay, or recompute from flags already present.
- Preserve `_patternOriginalScore` and `_patternDelta`, and record whether the post-overlay score was capped.
- ML blending must be inside the gate boundary, not outside it.

**Acceptance tests.**

- Spike-capped result at `54` stays `<= 54` after pattern/ML overlay.
- Index-capped result at `45` stays `<= 45` after overlay.
- ML blend targeting `90` cannot lift either capped result above its cap.
- Classification is always recomputed from the final gated score.

**v40 status.** Implemented in `pattern-integration.js`, `pattern-scoring.js`, and `batch-backtest.js`. The helper `reapplyEntryScoreGates()` is exported from `TechIndicators`; overlay cap metadata is recorded without removing `_patternOriginalScore` or `_patternDelta`.

---

## 16. Still open and unchanged

| Item | Status |
|---|---|
| User-supplied proven allocation | Not applied; requires explicit approval and recalibration. |
| Real authenticated FYERS option-chain end-to-end test | Not verifiable without credentials and live session; F&O behavior verified through neutral/missing-data paths and source review. |
| Forward validation for pillar budgets, confidence, EV buckets | Not supplied; defaults remain frozen. |
| MTF F&O reported `appliedDelta` | Can exceed `±4` in current implementation; documented caveat, not changed here. |
| Single-TF index-downtrend leader override | The `close > SMA200` half is effectively false because `buildEntrySnapshot()` does not populate `sma200`; SectorRRG `Leading` override still works. MTF path is unaffected. |
| Latest market-hours UI warning browser smoke test | Passed after the v40 rebuild: app loaded with React `18.3.1`, StoX `9.1.0`, score config `40`, gate replay and distribution report exposed; only external Yahoo-worker HTTP errors appeared. |
| Stale historical comments in `indicators.js` | Cosmetic; active config and constants are authoritative. |

`SCORE_CONFIG_VERSION` was bumped from `39` to `40` for these approved implementations.
