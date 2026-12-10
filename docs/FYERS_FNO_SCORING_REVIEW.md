# FYERS F&O scoring — review decisions (v39, StoX 9.1.0)

Historical design record for the v39 review of the F&O enrichment panel. The
F&O keys were additive; `pillarMax` and classification thresholds were unchanged,
and `setScoreConfig()` deep-merges them into older saved configs.

**v40 addendum.** The approved Entry Score review D1–D6 was implemented
separately in `docs/ENTRY_SCORE_TECHNICAL_DESIGN.md`, bumping
`SCORE_CONFIG_VERSION` to `40` and resetting saved v39 configs. The F&O rules in
this document remain in force; D4 replaced only the Range Adequacy geometry
terms (`reach` / `asymmetry`) with structural target-gap/stop-buffer geometry.
Verification bullets below that mention score config `39` are historical.

v40 verification: `node --check` passed for all `src/stox/*.js`; `npm.cmd run build` produced
`app.js` ≈ 1.93 MB and service-worker hash `stox-9.1.0-88a101275ebe`; the dist
verifier confirmed script order, React `18.3.1`, StoX `9.1.0`, QuantX `1.6.23`,
score config `40`, gate replay metadata, the confidence-distribution report,
EV-5.0, ATR spelling invariants and a clean secret scan; `test-v40-review-fixes.cjs`
and `test-score-boundary.cjs` both passed. A post-rebuild in-app browser smoke test
loaded the app with React `18.3.1`, StoX `9.1.0` and score config `40`, and exposed
`reapplyEntryScoreGates()` plus `stoxRunConfidenceDistributionReport()`; the only
console errors were external Yahoo-worker HTTP 403/404/CORS failures, not app errors. The browser check also confirmed `EV-5.0`, a live cost mirror of about `0.239%`, and the single-source `planRoundTripCostPct()` helper. Source drift from the rejected legacy `scoreFixes.*` patch was removed before this rebuild; target/stop/cost inputs remain StoX-owned, while EV prices the plan and returns only the final trade-qualification label. The same post-rebuild browser check exercised the new QuantX Charts Timeframe selector: `Daily`, `Weekly`, `1H`, `15m`, `5m` and `1m` all became active, the Range buttons narrowed to provider-valid windows, and the observed chart requests used matching pairs such as `interval=1wk&range=1y`, `interval=1h&range=6mo`, `interval=15m&range=5d`, `interval=5m&range=5d`, `interval=1m&range=5d`, `interval=15m&range=2mo` and `interval=1m&range=1d`. The same chart check verified that the pointer uses a crosshair cursor, snaps to the nearest candle, shows a yellow tooltip with the snapped candle's date/time and only O / H / L / C / Vol, places the tooltip dot at that candle's high/low midpoint, labels the pointer price on the right axis, and clears the tooltip on mouse-out. No app-level JavaScript errors were introduced; only external Yahoo/CORS/worker failures remained. Portfolio → Active Holdings → Analyze was also retested after the v40 rebuild. Two app-level crashes were fixed: the Session Confidence panel threw `_tgtPct is not defined` because the ATR target was scoped only inside the fetch callback, and the Exit Score Trend legend referenced an undeclared `hovered`/`setHovered` pair, so the page rendered briefly and then blanked once the async trend data arrived. The target is now held in component state and the legend is static; the analysis view remained rendered across repeated scrolls and 15-second async waits with no app-level error.

## 1. Asymmetry is intentional

Gross reach, before the safety cap, is **+2.5 / −6.5** points:

- Bonus: OI × price 1.0 + excess basis 1.5
- Discount: OI 1.0 + basis divergence 1.5 + expiry pinning 1.0 + call wall / max pain 1.0 + PCR extreme 1.0 + put skew 1.0

This block is primarily a **risk filter**, so the larger downside is deliberate.
Because ±1 point only matters near a rating boundary, validation should focus on
near-`entryScoreMin` / BUY–WATCHLIST symbols and use stratified lift, not
whole-population averages.

## 2. Futures basis is carry-adjusted

Raw futures premium includes ordinary cost of carry. Scoring raw premium as
bullish would make long-dated contracts look stronger for mechanical reasons.
`normalizeFoFields()` now computes:

```
foCarryPct        = (carryRatePct − dividendYieldPct) × daysToExpiry / 365
foExcessBasisPct  = basisPct − foCarryPct
foExcessBasisPerDay = foExcessBasisPct / daysToExpiry
```

- `carryRatePct` defaults to **7** (`SCORE_CONFIG.fo`) and is a frozen modelling
  assumption, not a UI tuner.
- `dividendYieldPct` is accepted from `futures` in the F&O context when present,
  otherwise 0.
- `calcTrendHealthScore()` applies `neutralBandPct` (default 0.3, % of spot) to
  `foExcessBasisPct` and uses `foExcessBasisPerDay` only for the sign.
- Raw `foBasisPct` / `foBasisPerDay` remain in the snapshot for display and Live
  Expert metadata.

Near-expiry contracts (≤ 2 days) remain skipped for basis and OI because OI
collapse there is mechanical rollover.

## 3. One IV parameter

`rangeIvWeight` was removed. `ivSigmaWeight` (default 0.3) now drives both:

- the ATM IV daily-sigma blend in `calcBlendedDailySigma()` (forward sigma), and
- the time-scaled straddle implied move in `calcRangeAdequacyScore()`.

Older saved configs can still contain `rangeIvWeight`; `setScoreConfig()` deletes
it after merging so there is exactly one IV parameter. This is not a scoring
compatibility change — the key was never read by the engine.

## 4. Knob policy

Defaults stay frozen until forward data exists. When tuning, change at most
`ivSigmaWeight` and the OI/basis point values, using walk-forward folds and
stratified lift. The panel groups editors accordingly:

- **Tune first**: `fo.ivSigmaWeight`, `fo.oiSignalPoints`,
  `fo.basisTrendPoints`, `fo.basisDivergencePenalty`.
- **Hold frozen**: `fo.totalCap`, `fo.expiryRiskPenalty`,
  `fo.maxPainResistancePenalty`, `fo.pcrExtremePenalty`, `fo.ivSkewPenalty`,
  `fo.neutralBandPct`.

All numeric editors remain free of hardcoded `min`/`max`.

## 5. Master switch and cap

- `fo.enabled` (default `true`) is the master A/B switch. When false,
  `normalizeFoFields()` returns an all-neutral object, `computeHorizonConfidence()`
  ignores any F&O context, and background FYERS F&O fetches are skipped in both
  StoX (`enrichFnoContexts`, `enrichTopResultsWithFno`) and QuantX
  (`enrichTopWithFno`). The checkbox lives in Score Config → F&O Enrichment and
  persists with the rest of `stox_score_config`.
- `fo.totalCap` (default `4`) bounds the **net direct point contribution** of the
  block. `foPoint(sn, amount)` accumulates on the entry snapshot and clamps the
  running total to ±cap. `computeMultiTFEntryScore()` sums the per-timeframe
  accumulators before building modifiers, so the cap is applied once per
  evaluation. IV is a bounded weight (0–1) with existing pillar caps, not a
  point contribution, so it is outside this cap; the master switch still
  disables it.

## 6. Expired futures in historical scoring

Backtests no longer substitute live F&O snapshots for past dates. `buildExpiredFuturesSeries()` resolves expiry dates → expired contract symbols → daily candles with `include_oi=1`, then stitches one contract per IST date. `HistoricalFno.prepare()` converts that series into a per-date context; callers ask for the date being scored, so no later candle or live chain can leak into a historical score.

- Standard plan uses the last ~2 years of expired daily data. Expired intraday is intentionally excluded (10 requests/day).
- Expired series are immutable and are cached in a dedicated IndexedDB store (`stox_expired_fno`) through `window.__stoxExpiredFnoCache`. Clear All Data and a fresh FYERS session clear both the memory cache and that store.
- The context is as-of the scored date: OI points are restricted to the same date or earlier, and a contract change is never treated as an OI change.
- At ≤ 2 days to expiry the stitched series switches to the next contract. This is a data-alignment rule, not a new score modifier.
- `disableScoreCache` is set when a historical F&O context is present; the old symbol+target+holding key could otherwise reuse one date's score for every other date.

Threaded into Pulse backtest, Backtest Suite single/walk-forward/batch modes, Score Sweep, `batch-backtest.js`, the score-pillar audit, EV calibration, and Live ML's historical feature collection. Live ML's model vector is unchanged; the new context only affects the shared entry score used to build existing features.

## 7. Near + next contract positioning

FYERS `futures-chain` has no OI field, so OI for the near and next contracts comes from the OI side-channel (`fetchNearNextOi()` live, expired daily OI historically). The context now includes:

- `nearNextOi.combinedOi` / `combinedChangePct` — OI-weighted change across both contracts.
- `nearNextOi.nextSharePct` — share of combined OI carried by the next contract.
- `futures.rollSpreadPct` — near-to-next calendar spread, as a percentage of near LTP.

`foCombinedOiChangePct` replaces near-month OI only in the ≤ 2-day roll window, so mechanical rollover is not mistaken for long unwinding or fresh shorts. It stays inside the existing `oiSignalPoints` budget. `foRollSpreadPct` and `foNextOiSharePct` are exposed for display, backtest diagnostics and Live Expert metadata only; they carry **no points** until forward validation.

## 8. India VIX context

`indiavixData.ltp` / `ltpchp` is read from the option-chain payload and surfaced in Market Pulse as Calm / Normal / Elevated / Stress with today's change. It is a market-level risk signal: it does **not** change `pillarMax`, classification thresholds, the 0–100 clamp, or per-stock budgets. A VIX-only option-chain response is treated as usable even when it contains no strike rows.

## 9. Per-stock ATR target redesign

The StoX fixed `+3%` barrier was replaced by `targetATR × ATR14%` of each stock's completed daily signal bar; the fraction used by price maths is `targetPct / 100`. The default is **1.5×ATR**. `getTargetPctDisplay()` and the EV helpers return `null` when a stock has no ATR — there is no universe-wide fallback.

- Score Config exposes `Target (× ATR)` from 0.5 to 4.0 (step 0.1). The v39 pillar weights are deliberately reused with the new barrier; no version bump without forward data.
- Range Adequacy (still 35 points) no longer awards volatility alone. Default `curve.mode='plan'` is a fixed-weight plan-quality blend: 20% `[efficiencyRatio10]` directional cleanliness, 30% structural target/stop geometry (nearest `[dcUpperPrior]`/`[buyRef]` distances; v40 uses `0.5 × targetGap + 0.5 × stopBuffer` after removing constant reach and near-constant asymmetry), 15% IV-implied vs ATR-implied travel using the single existing `[ivSigmaWeight]`, 20% daily/hourly ATR alignment, and 15% recent `[ATR10]/[ATR14]` + `[bbWidth]` expansion. Missing IV/hourly/structure/expansion inputs are neutral (`0.5`), never a zero; missing stock ATR still scores zero. No new tuning knobs were added, and `curve.mode='atr'` remains as the legacy A/B curve.
- Confidence, swing/breakout probabilities, EV calibration, live settlement, watchlist milestones and backtests all use the per-stock target. EV is EV-5.0 with primary spelling `defaultTargetATR` / `targetATRs`; legacy `targetATR` / `targets` are normalized on read. `BASIS_REV` is `7`.
- The Screener table no longer shows Weekly / Daily / Hourly totals. Its two replacement columns are `ATR(14)` (absolute rupee ATR plus ATR%) and `ATR based Target Profit %`. The target cell is recomputed from the stored ATR% and the live Score Config multiplier, so changing the multiplier updates it without a rescan. CSV export and saved snapshots use the same columns.
- QuantX `Settings → Target Mode` is untouched: it still defaults to `percent` `3%`, with `atr` mode using `ATR% × targetAtrMult` (default 2.5×). R:R is not a scored pillar.

## Verification

- `node --check` on every edited `src/stox/*.js` file; `npm.cmd run build`
  passed (`app.js` ≈ 1.93 MB).
- Browser stub checks after the rebuild:
  - VIX-only option chain (`indiavixData.description = "India VIX"`, no strike
    rows) → `options.available = true`, `ctxVix = 14.2`, `ctxVixChg = −3.5`;
  - futures chain with an underlying row plus two dated futures → near contract
    is the dated 10-day contract, next is the 40-day contract, and the underlying
    row is never selected (`rollSpreadPct ≈ 3.96`);
  - expired daily stub with two contracts → stitched series rolls at ≤ 2 days
    to expiry, carries near/next OI and `rollSpreadPct`, and `contextFor(date)`
    returns `source: "fyers-expired"` with combined-OI context;
  - React `18.3.1`, StoX `9.1.0`, QuantX `1.6.23` (source), score config `39`,
    `fo.enabled = true`, `fo.totalCap = 4`, no `fo.rangeIvWeight`, one React
    version, no duplicate DOM ids, both Screener FYERS buttons present, no
    app-level console errors.
- ATR target / Screener browser check with three seeded rows: headers are exactly
  `ATR(14)` and `ATR based Target Profit %`, with no Weekly / Daily / Hourly
  columns. ATR cells showed `₹58.40 · 2.00%`, `₹112.20 · 3.40%` and
  `₹37.50 · 1.25%`; the target cells showed `+3.00%`, `+5.10%` and `+1.88%` at
  1.5×ATR. Changing Score Config to 2×ATR recalculated them to `+4.00%`,
  `+6.80%` and `+2.50%` without a rescan; restoring 1.5× returned the original
  values. No app-level console errors.
- Settings visibility regression: unchecking `Notes` hid it with
  `Show all (1 hidden)`, `Settings` stayed visible, and rechecking restored
  `Notes`.
- Plan-quality range check with synthetic snapshots and hourly bars: clean/
  supportive plan scored `27.8/35`, baseline `22.8/35`, all optional inputs
  missing (neutral) `19.5/35`, choppy/hostile plan `8.5/35`. The 35-point
  budget and classification thresholds were unchanged in that historical v39 run (`SCORE_CONFIG_VERSION` then `39`).
  Score Config and the Confidence explainer pass an explicit `2% ATR` to
  `planTargetPct()`, so the break-even diagnostic reads about `58%` instead
  of the old `55%` no-ATR fallback. In v40 this value is EV diagnostic metadata,
  not an Entry Score gate.
- Screener performance: requests are now admitted one at a time at ~1.25 s
  spacing (10 sequential requests measured over ~11.35 s, max concurrency 1),
  so a batch no longer bursts past the 5 req/s limit and incurs 429 backoff.
  FYERS-mode `fetchTickerPrice()` uses the FYERS quote path (0 Yahoo proxy
  calls). `prefetchQuotes()` loaded 60 tickers in 3 calls (batch sizes
  25/25/10), and two later price reads made 0 additional quote requests.
- Intraday top-N refresh: a forced `fetchOHLCVCached()` issued new history calls
  while the unforced call reused the cache. With 12 stub rows, **Refresh Top 10
  Live** force-fetched exactly 10 stocks × 3 timeframes, 10 quotes and 10 F&O
  contexts; switching the selector to 5 produced 5 stocks × 3 timeframes and 5
  quotes. Top 25 was also checked: 25 stocks × 3 timeframes, 25 quotes and 25
  F&O contexts (the old hardcoded cap of 20 was removed for this action). No
  scoring/config changes in that historical v39 run (`SCORE_CONFIG_VERSION` was then `39`).
- QuantX Charts `Worker 503` fix: the configured worker is tried with both
  `?symbol=` and legacy `?url=`, then known Yahoo CORS proxies. Browser check
  with `dataSource: cloudflare` loaded 132 RELIANCE candles and showed
  `Source: cloudflare` with no chart error.
- QuantX Charts gained the `Hilega Milega (HM)` lower oscillator panel: RSI(9),
  WMA(21) of RSI, EMA(3) of RSI, 20/50/80 levels and the green/blue EMA-above-
  50 trend fill. The panel is chart-only; no score, pillar, FSA or ML inputs
  changed. Browser check showed HM values in hover, both fill colours, and the
  panel toggle changing the SVG height from 876 to 768 and back with no console
  errors.
- QuantX Charts navigation: vertical wheel zoom is anchored to the exact bar
  under the pointer, mapped through the SVG screen CTM so letterboxing cannot
  shift the anchor to the chart centre. Horizontal drag (or horizontal wheel)
  slides the window while preserving the zoom level; `Wheel zoom` can be turned
  off and `Reset zoom` restores the selected range. Browser check: wheel-up at
  the right plot edge changed 103 → 77 bars with the latest visible bar staying
  at `18 Nov 26`; dragging right moved the last visible bar to `22 Oct 26` at a
  fixed 77 bars; `window.scrollY` unchanged and no console errors. Final
  post-rebuild spot check: wheel-up at 85% plot width returned
  `defaultPrevented = true`, reduced SVG rect count from 367 to 268, left
  `window.scrollY` at 0, and `Reset zoom` restored the range; no app-level
  console errors.
- Yahoo/non-FYERS audit (provider `yahoo`, FYERS disconnected): daily, weekly
  and `1h` chart reads each issued 1 Yahoo call and returned canonical
  `{t,o,h,l,c,v}` bars; a second cached daily read issued 0 calls, a forced
  read 1; raw quote 1 call, cached quote 1 then 0; F&O returned
  `reason: "fyers_not_active"` with empty OI; 0 FYERS adapter/network calls.
  `fetchTickerPrice('SBIN')` and `fetchTickerPrice('SBIN.NS')` both requested
  only `SBIN.NS`, and a chart stub without `meta` fell back to the Yahoo quote
  path. FYERS → Yahoo cache isolation was checked with sentinel candles. With
  FYERS selected but no session, `Scan 257 Stocks` made 0 network calls and
  showed `Scan blocked: FYERS needs a fresh login today`.
- Secret scan of `dist/assets/app.js`, `dist/assets/qx.js` and
  `dist/cloudflare-worker.js` is clean for `app_secret=`, `appIdHash=`,
  `FYERS_SECRET_KEY=`, `secret_key=`, `access_token=`. Service-worker cache
  hash: `stox-9.1.0-88a101275ebe` after the v40 rebuild.
- Screener sector-filter browser check with seeded RELIANCE, TCS, HDFCBANK and an
  unmapped ticker: the Sector selector used the Steady Leaders map and listed
  `Bank (1)`, `IT (1)`, `Energy (1)`, disabled zero-count sectors and
  `Unclassified (1)`. Each selection showed only its member row, and
  `All sectors (4)` restored all four. No app-level errors; test rows were
  removed afterward.
- Completed-bar regression test: with a synthetic 12:30 IST Monday session,
  forming daily, weekly and hourly bars were excluded, index candles were
  aligned to the stock's last completed daily date, and the resulting basis
  matched a payload that never contained the forming bars. A future-stamped
  current-week bar was also excluded. At 16:00 IST the same bars were retained
  as completed. No scoring weights, pillar budgets or `SCORE_CONFIG_VERSION`
  changed.
- Browser smoke test with synthetic uptrend candles and a stub context:
  - raw basis equal to theoretical carry → `excessBasisPct = 0`, no F&O points;
  - raw basis 1.5% at 30 days → `excessBasisPct ≈ 0.925`, +1.5 applied;
  - stacked premium/discount/PCR/skew/call-wall context → `appliedDelta = −4`
    with cap 4, and `0` with cap 0;
  - master off → F&O fields neutral, score identical to the no-context baseline;
  - with a non-saturated Trend Health budget, enriched score moved from 27.2 to
    29.0 (direct +1.5 plus bounded IV effect), and stayed within 0–100.
- UI: toggle persists, hides numeric rows when off, badge shows `● ACTIVE` /
  `○ OFF`; 10 numeric editors with no `min`/`max`; no `Range IV weight`.
- Info card shows live `IV 30% blend · ±4 cap`, carry explanation, "counted once,
  not twice", and the near-threshold guidance.
- No app-level console errors (only external RSS/Yahoo HTTP failures).

## 9. FYERS market-hours live-bar boundary

Asymmetric entry scores while FYERS was connected were traced to a data
boundary, not to F&O enrichment or pillar budgets:

- FYERS daily/weekly history requests end at `Date.now()`, so the forming day or
  week is returned during the session; Yahoo commonly omits or nulls that row.
- FYERS normalization keeps any positive-close row and backfills missing OHLC,
  while Yahoo validation drops invalid rows.
- FYERS daily/weekly candles had a 24-hour inner cache. With the outer StoX
  cache refreshing every 5 minutes during market hours, a partial bar fetched
  early could be reused all day.
- Entry scoring read `candles[length - 1]` unconditionally. `_dc_skip` existed
  only for displayed close/ATR metrics, never for the score itself.

The fix adds one IST-aware scoring boundary in `app-core.js`. During
09:15–15:40 IST on weekdays, `stoxScoreBasis()` excludes the forming daily bar,
the current week's bar and the current hourly bar from every live
`computeCompatEntryScore()` call, and aligns index candles to the stock's last
completed bar. Live quotes and charts still show the current price; the result
carries `scoreAsOf` and `scoreBarsExcluded` metadata only, with the filtered
arrays held in a `WeakMap` so snapshots and exports stay small. The Screener
and score-detail card both show a plain-English market-hours warning.

`data-fetcher.js` now uses the 5-minute cache TTL through 15:40 IST, and
`fyers-adapter.js` uses the short TTL for daily/weekly bars while that session
window is open, switching back to 24 hours only after the close has settled.
Historical backtests and QuantX remain on their existing paths; no
`pillarMax`, threshold, EV bucket or target defaults were changed.
