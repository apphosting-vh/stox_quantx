# Pre-registered exit study protocol (D7)

Status: protocol only. The current production exit (`1.5 x ATR` target,
`1.8 x ATR` stop clamped to `1.5-6%`, 10-day horizon) is unchanged. The D7
implementation in `src/stox/redesign-v2.js` supplies the cost, gap, capacity
and path-metric primitives; this document fixes the study before results are
used to change anything.

## Question

Does a wider target/stop with a longer horizon improve net expectancy after
all-in costs, without unacceptable drawdown, time-in-trade or capacity loss?

## Design

- Universe: the existing large-cap calibration universe, evaluated on the last
  five years of completed daily bars.
- Entry: next session open. Reject entries whose open gap exceeds
  `maxEntryGapATR = 0.75` ATR14 at the signal bar.
- Exit grid:
  - current: target `1.5 ATR`, stop `1.8 ATR` (clamped), horizon `10`;
  - candidates: target `{1.5, 1.75, 2.0, 2.25} ATR`, stop `{1.8, 2.25, 2.5, 3.0} ATR`,
    horizon `{10, 15, 20}`.
- Costs: statutory round trip from `ExpectedValueEngine.totalRoundTripCost`
  plus an explicit spread and impact input. Missing spread/impact is reported,
  never silently replaced with zero for an all-in comparison.
- Same-bar target+stop: stop first (conservative).

## Splits

- Train: through 2023; test: 2024.
- Train: through 2024; test: 2025.
- Train: through 2025; test: 2026.
- Primary result is pooled OOS. The 2026 fold is reported separately.
- Uncertainty: ISO-week clustered bootstrap and paired weekly differences.
- Selection: choose the candidate on train only; report that fixed choice OOS.
  No post-hoc choice from OOS. Benjamini-Hochberg control across grid cells.

## Metrics

- Mean and median net EV per trade (percentage points).
- EV per day in trade.
- Target/stop/timeout shares.
- Maximum drawdown of the equal-risk cumulative trade sequence.
- Mean and 90th-percentile time in trade.
- Capacity: median ADV in rupees and days to fill at 1% participation.
- Split by liquidity bucket (ATR% and ADV quartiles).

## Decision rule

Adopt a new exit only if all hold:

1. The pre-registered train-selected candidate has positive pooled OOS EV.
2. Its paired weekly difference versus current is positive with a two-sided
   week-clustered p-value below 0.05.
3. The 2026 fold is not negative.
4. Max drawdown and time-in-trade do not deteriorate beyond the pre-declared
   tolerances (drawdown no worse than 1.25x current; mean days no more than
   1.5x current).
5. Capacity remains at least 1% of ADV for the intended position size.

Otherwise keep the current exit and record the result as inconclusive. This
protocol does not authorize changing `minNetEV`, classification cutoffs or any
score component.
