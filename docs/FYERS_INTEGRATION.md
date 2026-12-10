# FYERS integration

## Final decision

StoX and QuantX use the **existing Cloudflare Worker** as the FYERS backend proxy. The worker keeps the existing Yahoo/CORS behavior and adds FYERS auth/data routes. A local Node reference proxy and Vercel Function equivalents are included as alternatives, but the browser contract is the same for all of them.

**The FYERS access token never reaches browser JavaScript.** In the Cloudflare Worker it is encrypted with `FYERS_SESSION_SECRET` into an `HttpOnly`, `SameSite=None`, `Secure` cookie. The browser stores only:

- `stox_fyers_proxy_url` — worker/proxy origin
- `stox_fyers_session_ref` — opaque session ID returned by the proxy
- `stox_fyers_connected_at` — timestamp used for the 06:30 IST re-auth check

No `access_token`, `secret_key`, or `appIdHash` is stored in localStorage, FSA/Drive backups, `src/`, or `dist/`.

## Cloudflare Worker setup

The deployable worker source is `src/static/cloudflare-worker.js`. It is copied to `dist/cloudflare-worker.js` by the build, but it is not part of `dist/assets/app.js`.

Add Worker secrets (never paste these into the app or commit them):

```text
wrangler secret put FYERS_APP_ID
wrangler secret put FYERS_SECRET_KEY
wrangler secret put FYERS_REDIRECT_URI
wrangler secret put FYERS_SESSION_SECRET
wrangler secret put STOX_APP_ORIGIN
```

Optional: set `COOKIE_SECURE=false` only for local HTTP testing.

`FYERS_REDIRECT_URI` must point back to the PWA (for example, `https://your-site.example/`), not to the worker. `STOX_APP_ORIGIN` must be the exact PWA origin so CORS with credentials is limited to your app.

If the browser is run with third-party cookies blocked and the worker is on `workers.dev`, the encrypted HttpOnly session cookie may not be sent across origins. In that case, route the worker through a custom domain on the same site as the PWA (for example `https://api.example.com` for `https://app.example.com`).

## Client files

- `src/stox/fyers-adapter.js` — config, symbol mapping, chunking, rate spacing, F&O helpers, auth-code capture
- `src/stox/data-fetcher.js` — provider-aware wrappers with unchanged public shapes
- `src/index.html` — adapter inserted after `data-fetcher.js`, before all consumers
- `src/stox/app-core.js` — Settings controls and dynamic provider labels
- `src/qx/types.ts`, `src/qx/App.tsx`, `src/qx/services/marketDataService.ts` — QuantX `fyers` source
- `src/static/cloudflare-worker.js` — deployed Cloudflare proxy

Alternative server code (not part of the static build):

- `server/fyers-proxy/server.mjs`
- `api/**` Vercel Functions

## Auth flow

1. Settings → **Connect FYERS** sends the browser to `GET /api/auth/start?redirect=<current-app-url>` on the worker.
2. The worker creates a signed, short-lived `state` token and redirects to:
   `https://api-t1.fyers.in/api/v3/generate-authcode?client_id=...&redirect_uri=...&response_type=code&state=...`
3. FYERS redirects back to `FYERS_REDIRECT_URI?auth_code=...&state=...`.
4. `FyersAdapter.captureAuthCodeFromUrl()` strips the code from browser history immediately and POSTs `{ auth_code, state }` to `/api/auth/token`.
5. The worker verifies the signed state, computes `SHA256(app_id:secret_key)`, calls `POST https://api-t1.fyers.in/api/v3/validate-authcode`, encrypts the token, and returns only `{ sessionId, connectedAt, expiresAt }`.
6. The adapter stores the opaque session ID and timestamp locally.

## Worker routes

- `GET /api/auth/start?redirect=<app-url>`
- `POST /api/auth/token`
- `GET /api/fyers/history`
- `GET /api/fyers/quotes`
- `GET /api/fyers/options-chain`
- `GET /api/fyers/futures-chain`
- `GET /api/fyers/fno/expired/expiry-dates` → FYERS `history/fno/expired/expiry-dates`
- `GET /api/fyers/fno/expired/contracts` → FYERS `history/fno/expired/underlying-symbols`
- `GET /api/fyers/fno/expired/history` → FYERS `history/fno/expired/historical-data`
- `GET /api/fyers/symbol-master?market=NSE_CM`

FYERS history limits are handled client-side by `FyersAdapter`: daily/weekly/monthly requests are chunked to 360 days, intraday to 90 days, then deduplicated and sorted. Requests are admitted one at a time, spaced ~1.25 s apart (≈48/min) to stay under the Standard plan's 5/s and 50/min ceilings; an earlier version let a screener batch burst together and triggered 429 backoff sleeps. A failed chunk (for example, an intraday chunk older than the Standard plan's rolling 1-year window) is skipped rather than failing the whole request; successful chunks are still returned. Only an all-chunks failure leaves `fetchOHLCVCached()` with no data. This is why hourly `1h` and weekly `weekly` pulls still work on plans with shorter history windows, and why `Conf 10DLN` / `Conf 10DEM` are populated once at least 60 hourly bars are returned.

A cold 257-symbol scan is therefore inherently slower than Yahoo (one chart call per symbol): each symbol needs 5 years of daily and weekly data plus 2 years of hourly data, which FYERS serves only in chunks. Subsequent scans reuse the adapter's 24-hour cache after market close (5 minutes during market hours). Screener prices are preloaded with `prefetchQuotes()` — 25 symbols per `/quotes` call — and held as a 10-minute snapshot instead of 257 individual quote requests. `fetchTickerPrice()` also uses the FYERS quote path in FYERS mode rather than falling back to Yahoo proxies.

### Recommended schedule

Run the full `Scan 257 Stocks` **once after market close (~16:00–16:30 IST)**. EOD bars are then final, the 24-hour cache is valid, and repeat scans that evening are effectively free. During market hours use the **Refresh Top N Live** control (Top 5 / 10 / 15 / 20 / 25) instead: it picks the highest current entry-score rows and force-refreshes candles, quote and F&O context for those symbols only. Manual **Refresh Selected** and **Background** now also bypass the cache. A live refresh re-runs the same scoring path, so the 0–100 clamp and hard gates are unchanged. It preflights the FYERS connection first and refuses to run if re-auth is needed.

### Non-FYERS (Yahoo) mode

When Settings → **Price data source** is `Yahoo Finance (NSE)`, `OHLCVFetcher` uses Yahoo v8 chart data through the existing CORS proxies for daily, weekly and intraday bars. It strips an existing `.NS` / `.BO` suffix before appending `.NS`, so callers holding a suffixed ticker never request `SBIN.NS.NS`. Quote reads use the Yahoo v6 quote path and the same 15-second / 24-hour cache as FYERS mode. `fetchTickerPrice()` falls back to that quote path when a proxy returns chart rows without `meta`. F&O helpers return neutral, non-zero-safe objects in Yahoo mode. Cache keys are namespaced by provider/proxy, so switching FYERS → Yahoo cannot reuse a FYERS candle.

Selecting FYERS without a fresh session is deliberately **not** a silent Yahoo fallback: scan and live refresh preflight the connection and block with an inline re-auth message. Switch the source back to Yahoo to scan without FYERS.

QuantX Charts in `Cloudflare Worker` mode first tries the configured worker with the app-style `?symbol=` route, then the same worker with the legacy `?url=` route, then the known Yahoo CORS proxies used by StoX. A temporarily unavailable worker (for example HTTP 503) therefore no longer leaves the chart empty with `Worker 503`; the chart loads from the first working proxy. FYERS chart mode still requires a current FYERS session.

### Staged workflow (recommended)

1. With the source still on Yahoo, run `Scan 257 Stocks` after close. This is 257 chart calls with no FYERS auth and gives the full table its baseline entry scores.
2. In Settings, connect FYERS and turn on the F&O A/B switch (`Score Config → fo.enabled`). Connecting switches the active source to FYERS but does not rescan the other 252 rows.
3. Use the **Refresh Top N Live** selector. Only the chosen 5/10/15/20/25 highest-scoring rows are refreshed and F&O-enriched; the remaining rows keep their Yahoo-scan scores. The F&O cap follows the selector, so Top 25 gets 25 contexts. This keeps the expensive FYERS calls bounded to the shortlist instead of the full universe.

## Verified FYERS API facts (October 2026 docs)

Checked against **Get Expired F&O Data**, **Get Expiry Dates**, **Get Expired Contracts**, **Futures Chain**, **Option Chain** and **Plans & Rate Limits** before wiring the next three features.

- **Expired candles do include OI.** `include_oi=1` appends `open_interest` after the six fixed OHLCV columns; `include_greeks=1` appends IV/delta/gamma/theta/vega (options only — a futures request with this flag is rejected). Optional fields must be read by name from the returned `columns` array, never by fixed index. A valid request with no candles returns `s: "no_data"` and an empty `candles` array; that is an empty result, not a failure.
- **How far back:** Standard plan serves expired **daily** candles for the **last 2 years**; Prime serves 7+ years. Exchange availability starts 10 Oct 2018 (NSE), 07 Aug 2023 (BSE), 11 Oct 2018 (MCX). Expired **intraday** is only 10 API requests/day on Standard. Minute resolutions accept up to 100 days per request; seconds 30 days. `1D`, `1W` (and `1M`, listed as coming soon) are accepted. Expiry-date requests accept up to 366 days and return futures and options expiries separately.
- **Rate limits (Standard Data APIs):** 5 requests/second, 50 requests/minute, 5,000 requests/day. Exceeding the per-minute limit more than three times in a day blocks the user for the rest of the day. The adapter's 1250 ms spacing targets ~48/min.
- **Futures chain has no OI field.** Each entry returns `symbol`, `fyToken`, `lp` (last price), `ch`, `chp`, `expiry` (string epoch, empty for the underlying) and `volume`. A combined near+next OI therefore needs a separate OI side-channel pull per contract; volume is not a substitute.
- **Option chain carries India VIX** in `indiavixData.ltp` (with `ltpch`/`ltpchp`), alongside `expiryData`, `callOi`/`putOi` and per-strike `oi`/`oich`/`prev_oi`.

Consequence: the expired-futures backfill uses **daily** candles with `include_oi=1`, is limited to a ~2-year lookback on Standard, is cached permanently in IndexedDB (expired data is immutable), and is fetched only on demand for symbols actually being backtested. No expired **intraday** backfill is attempted.

## Exposed F&O helpers

`window.FyersAdapter` exposes:

- `fetchOptionChain(symbol, opts)`
- `fetchFuturesChain(symbol)`
- `fetchExpiredExpiryDates(symbol, from, to)`
- `fetchExpiredContracts(symbol, expiryDate)`
- `fetchExpiredHistory(symbol, opts)`
- `buildExpiredFuturesSeries(symbol, opts)` — expiry dates → expired futures contract symbols → daily candles with `open_interest`, stitched into one near-month-per-date series. Rolls to the next contract when the near month is within `rollDays` (default 2). Carry-adjusted basis is computed per date; results are persisted through `window.__stoxExpiredFnoCache`.
- `fetchNearNextOi(nearSymbol, nextSymbol, opts)` — OI side-channel for both live futures contracts; returns `nearOi`, `nextOi`, `combinedOi`, `nextSharePct` and recent OI change. Called automatically only when the near contract is within 2 days of expiry (or when `opts.withNearNextOi === true`), so the normal scan does not pay for two extra requests.

Two scoring-facing helpers were added for the F&O enrichment work:

- `fetchOiSeries(ticker, interval, range, opts)` — open interest returned as a timestamp-keyed side-channel: `[{ t, oi }]`. It aligns to the canonical StoX candles by IST timestamp. OI is **not** written into `candles`, because `{t,o,h,l,c,v}` is consumed by `YahooValidation`, charts, bridges and caches.
- `fetchCandlesWithOi(ticker, interval, range, opts)` — returns `{ candles, oi }` from one raw pull.
- `buildFnoContext(symbol, opts)` — normalizes futures basis, futures OI, OI trend, PCR, ATM IV, IV skew, max pain, option OI walls and straddle expected move into a neutral-safe object. Missing/unrecognised fields stay `null`, never `0`. It calls `futures-chain` for the underlying and selects the nearest valid contract using FYERS' `lp` (last traded price) and string-epoch `expiry`; the raw basis is kept for display and the carry-adjusted excess basis is what scoring uses. Flat v3 option-chain rows (`option_type`, top-level `oi`/`volume`/`ltp`, `greeks.iv`) and `expiryData` are normalized into the same leg shape.

The option-chain normalizer also exposes `indiaVix` and `indiaVixChangePct` from `indiavixData.ltp`/`ltpchp`. `buildFnoContext()` copies both to the top level of the context. Market-level consumers can read them without a second option-chain request.

`window.OHLCVFetcher` also exposes `fetchFnoContext(ticker, opts)` and `fetchOiSeries(ticker, timeframe, opts)`. Both return neutral values in Yahoo mode or when FYERS is disconnected, so scoring code does not branch on provider.

### Historical backtests

`window.__stoxHistoricalFno` converts `buildExpiredFuturesSeries()` into an as-of-date context map. Pulse, Backtest Suite, Score Sweep, batch backtests, EV calibration, the score audit and Live ML historical collection request the context for the date being scored. No live chain data is used for a past date, and expired F&O never enters the unified FSA/`StoxData` payload. When historical F&O is available, backtest engines disable their symbol-level score cache so one date's score cannot be reused for another.

Expired series live in the app-owned `stox_expired_fno` IndexedDB database, separate from offline OHLCV and PatternStore. A new FYERS session (`setSessionRef`) or Clear All Data calls `FyersAdapter.clearExpiredCaches()`, dropping both the in-memory copy and the IDB store.

### Market Pulse India VIX

`getIndiaVix()` asks for a one-strike NIFTY option chain and reads `indiavixData.ltp` / `ltpchp`. It uses a 5-minute cache and a single in-flight request. The value is displayed as market context in Market Pulse; it does not alter pillar budgets, hard gates or the 0–100 scale.

Cache keys are namespaced by `oiFlag` and `contFlag`; an OI-less request can never reuse rows fetched with OI, and vice versa. F&O snapshots use a short 60-second TTL and are not written into the unified FSA/`StoxData` payload.

## Screener connection preflight

The Stock Screener page shows a compact `FYERS connection` strip above the results table with **Connect FYERS** and **Check connection** buttons. **Connect FYERS** switches the data source to FYERS and opens the Worker-hosted login using the proxy URL saved in Settings. **Check connection** runs the same lightweight NIFTY quote probe used by Settings. When FYERS is the active data source, every scan runs that probe first; if the proxy URL is missing, a fresh login is needed, or the probe fails, the scan is blocked with an inline message instead of producing hundreds of empty rows. Yahoo mode is unaffected and skips the probe.

## How F&O data enters the scores

F&O enrichment is deliberately additive: it never adds a pillar, never changes the ML feature vector, and never changes the 0–100 entry-score budget or the existing hard gates.

- `normalizeFoFields()` (`src/stox/indicators.js`) maps a context onto `fo*` snapshot fields. Missing data stays `null`/`false`, so every consumer is a no-op when FYERS is disconnected.
- **Stage 1 — OI × price** (`calcPullbackScore()`): falling OI on a dip is long unwinding (small bonus), rising OI on a dip is fresh shorts (discount), rising OI on a Donchian breakout is long build-up (confirmation), falling OI on a breakout is short covering (discount). Near-expiry OI is skipped because rollover collapse is mechanical.
- **Stage 2 — futures basis** (`calcTrendHealthScore()`): a premium confirms an uptrend; a discount under the same uptrend is a divergence discount. Basis appears in exactly one StoX location, so it is not double-counted.
- **Stage 3 — IV / sigma** (`calcBlendedDailySigma()`): ATM IV daily sigma is blended (default 30%) with realised/ATR sigma before it reaches the swing, breakout and horizon confidence probabilities. `computeHorizonConfidence()` reads the context from `cfg.foContext` or `cfg.entryScoreContext.foContext`.
- **Stage 4 — positioning** (`calcMarketRsAlignmentScore()`, `buildEntryModifiers()`, `calcRangeAdequacyScore()`): extreme PCR and heavy put skew are small risk discounts; near-expiry pinning and price capped under a call wall / max pain are small modifier discounts; the ATM straddle's implied move is blended into plan reachability.
- All weights live under `SCORE_CONFIG.fo` and are editable in **Market Pulse → Score Tuner → Score Config → F&O Enrichment** with no hardcoded min/max. The Info page explains each term in plain English with the bracketed technical field name and live values.

Threading uses optional trailing arguments so the 14+ existing synchronous call sites stay untouched. `app-core.js` owns a small short-TTL registry (`window.__stoxSetFnoContext`, `window.__stoxGetFnoContext`, `window.__stoxEnrichFnoContexts`); only the top 20 shortlisted symbols are enriched after a scan.

**QuantX** has its own four-factor model and does not reuse StoX pillar budgets. `IndicatorSnapshot` gained optional `fo*` fields; `scoreFromIndicators()` applies a bounded `foFamily` (default ±4) inside the existing momentum `totalMax` of 30. `evaluateSymbol(..., { foContext })` and `rescoreResults()` carry the context; the top 20 scanned symbols are enriched non-blockingly. Missing data is neutral.

**Live Expert** stores a scalar F&O snapshot in each resolved pick's `meta` inside PatternStore `live_features` (never in the ML vector). The Live Expert tab shows a descriptive F&O-stratified accuracy view; no champion is retrained on the new fields.

## 06:30 IST re-auth rule

FYERS sessions expire daily at 06:30 IST. `FyersAdapter.needsReauth()` is true when no connection timestamp exists or the stored timestamp is before today's 06:30 IST boundary. Settings shows a **Re-authenticate** prompt in that case. Worker data routes independently reject stale encrypted sessions with `{ reauth: true }`.

## Concrete defects / gaps recorded before behavior changes

1. **No provider abstraction in the canonical StoX fetcher.**
   - Path: `src/stox/data-fetcher.js`, `fetchFromYahooIntraday()`, `fetchOHLCV()`, `fetchQuote()`.
   - Repro: before the change, `fetchOHLCV()` always called Yahoo and returned `source: "Yahoo Finance (NSE)"`.
   - Fix: public contracts are unchanged; provider dispatch occurs behind the same functions, with cache keys namespaced by provider/proxy.

2. **Raw-fetch callers bypassed the cached fetcher.**
   - Paths: `src/stox/app-core.js` BacktestPanel/Score Tuner download, `src/stox/pattern-dashboard.js` `handleDownloadOffline()`.
   - Repro: with FYERS selected, those flows still called Yahoo directly.
   - Fix: `fetchFromYahooIntraday()` is now a provider-aware compatibility wrapper.

3. **No FYERS choice in QuantX.**
   - Paths: `src/qx/types.ts`, `src/qx/App.tsx`, `src/qx/services/marketDataService.ts`.
   - Repro: Data Source offered only Cloudflare, Yahoo, Proxy, Uploaded.
   - Fix: `fyers` is a first-class source; candles are converted to QuantX `{time,open,high,low,close,volume}` shape.

4. **Yahoo-only copy would lie after switching provider.**
   - Paths: `src/stox/app-core.js` InfoPage mechanics/data-source note, Settings About card, RRG note.
   - Repro: open Info/Settings after selecting FYERS; text still said Yahoo was the only source.
   - Fix: labels are derived from the active provider.

5. **Naive settings persistence would leak session state into backups.**
   - Path: `src/qx/services/fsaStorage.ts` includes `quantx.settings.v1` in the unified FSA payload.
   - Repro: adding a token field to `ScanSettings` would copy it into the backup file.
   - Fix: FYERS session data lives in StoX-local localStorage keys and is never added to `data.quantx` or the unified FSA envelope.

6. **FYERS history range limits.**
   - Repro: a single 5-year daily request to `/data/history` is rejected; FYERS allows 366 days for daily/weekly and 100 days for intraday.
   - Fix: `FyersAdapter` chunks, deduplicates, sorts, and rate-spaces requests.

7. **One failed history chunk discarded the whole series.**
   - Path: `src/stox/fyers-adapter.js`, `fetchRawRows()`.
   - Repro: on a Standard plan, a `1h` request for `2y` or a `weekly` request spanning an unavailable window returns an error for one chunk; all other chunks succeed. Before the fix, the chained promise rejected and `fetchOHLCVCached('1h')` / `fetchOHLCVCached('weekly')` returned no data, leaving screener `Conf 10DLN` / `Conf 10DEM` blank because `computeHorizonConfidence()` never received 60+ hourly bars.
   - Fix: per-chunk errors are recorded and skipped; successful chunks are deduplicated, sorted and cached. Only the all-chunks-failed case still yields no data.

8. **Futures-chain / option-chain field shapes were not consumed.**
   - Path: `src/stox/fyers-adapter.js`, `normalizeFuturesContract()` and `normalizeOptionRows()`.
   - Repro: FYERS futures-chain returns last price as `lp` and expiry as a string epoch; v3 option-chain returns flat rows with `option_type`, top-level `oi`/`volume`/`ltp`, `greeks.iv`, and expiries in `expiryData`. The old normalizers looked for `ltp`, nested `CE`/`PE` objects, and `Date.parse()`-able dates, so `futures.available` and most option fields stayed null even though the proxy calls succeeded.
   - Fix: added `lp` and epoch-expiry parsing, adapted flat option rows into CE/PE legs, merged CE+PE rows instead of replacing them, and sourced nearest expiry days from `expiryData`. Verified with the documented payload shapes: basis `0.63%`, `daysToExpiry 47`, PCR OI `0.66`, ATM IV `22.76`, and straddle move `1.38%`.

## Symbol notes

- `^NSEI` maps to `NSE:NIFTY50-INDEX`.
- Cash equities default to `NSE:<base>-EQ` and are refined from the public FYERS symbol master.
- Earlier mapping check found five StoX symbols without a clear automatic match: `ICICIPRULI.NS`, `KRT.NS`, `EMBASSY.NS`, `BAGMANE.NS`, `GUJGASLTD.NS`. Explicit RR overrides exist for KRT/EMBASSY/BAGMANE; the others fall back to `-EQ` and surface a provider error rather than silently returning Yahoo data.
- RRG sector mapping is unchanged; unmapped symbols skip the sector modifier.
