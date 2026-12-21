/*
   StoX Cloudflare Worker — CORS proxy (deploy this to YOUR worker).

   Why: many market-data hosts and AI gateways do not return browser CORS
   headers, so a page fetch fails with "Failed to fetch". StoX retries
   through this worker (your own infrastructure — your AI key is never
   sent to public proxies).

   SETUP (~3 min):
   1. dash.cloudflare.com → Workers & Pages → your existing StoX worker
      (young-unit-*.workers.dev) → Edit code → paste this file → Deploy.
   2. Optionally set env STOX_APP_ORIGIN to your StoX origin to restrict
      which browser origins may use the proxy.

   Behaviour:
   - GET  ?url=<encoded>  → forwards GET to the allow-listed market-data
     hosts below (Yahoo, NSE live API + archives, NiftyIndices, BSE/SEBI/RBI,
     AMFI/mfapi, World Bank/FX/crypto/gold, Moneycontrol/InvestorGain,
     news/search feeds, static mirrors). NSE requests get a browser-like
     header set and a per-isolate cookie jar warmed from nseindia.in, which
     the NSE live API requires. The DeepSeek balance endpoint is the only GET
     host that receives the caller's Authorization header (AUTH_GET_HOSTS).
   - POST ?url=<encoded>  → forwards POST (body + allow-listed auth/content
     headers) ONLY to the AI provider hosts below.
   Hosts are allow-listed on purpose: this worker will not proxy arbitrary
   targets. Remove a host here if you do not want it proxied.
*/

const GET_HOSTS = new Set([
  /* Yahoo Finance (prices, quotes, spark, search) */
  "query1.finance.yahoo.com", "query2.finance.yahoo.com",
  /* NSE live API + archives (46 paths, bhavcopy/delivery/RSS/etc.) */
  "www.nseindia.in", "www.nseindia.com", "nsearchives.nseindia.com", "nsearchives.nseindia.in",
  /* NiftyIndices constituent CSVs */
  "www.niftyindices.com",
  /* Official feeds: BSE, SEBI, RBI, AMFI */
  "www.bseindia.com", "www.sebi.gov.in", "www.rbi.org.in", "portal.amfiindia.com",
  /* Funds */
  "api.mfapi.in",
  /* Macro / FX / crypto / gold / government data */
  "api.worldbank.org", "open.er-api.com", "api.frankfurter.dev", "cdn.jsdelivr.net",
  "api.gold-api.com", "api.coingecko.com", "api.binance.com", "api.data.gov.in",
  /* Calendar / GMP pages */
  "www.moneycontrol.com", "www.investorgain.com",
  /* News, search & reference */
  "news.google.com", "html.duckduckgo.com", "api.duckduckgo.com", "en.wikipedia.org", "api.rss2json.com",
  "economictimes.indiatimes.com", "www.livemint.com", "www.business-standard.com",
  "www.thehindubusinessline.com", "www.cnbctv18.com",
  /* Static mirrors */
  "raw.githubusercontent.com", "iprajax.github.io",
  /* Legacy */
  "stooq.com",
  /* DeepSeek account balance (GET /user/balance, Bearer key) */
  "api.deepseek.com",
]);

/* GET hosts that may receive the caller's Authorization header. Kept to an
   explicit list so a provider key is never forwarded to a data host. */
const AUTH_GET_HOSTS = new Set(["api.deepseek.com"]);

const POST_HOSTS = new Set([
  "opencode.ai",
  "api.openai.com",
  "api.anthropic.com",
  "generativelanguage.googleapis.com",
  "api.deepseek.com",
]);

const FORWARD_HEADERS = [
  "content-type",
  "authorization",
  "x-api-key",
  "x-opencode-session",
  "anthropic-version",
  "anthropic-dangerous-direct-browser-access",
  "accept",
];

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const NSE_HOSTS = new Set(["www.nseindia.in", "www.nseindia.com", "nseindia.com", "nsearchives.nseindia.com", "nsearchives.nseindia.in"]);
const NSE_JAR_TTL_MS = 10 * 60 * 1000;
const nseJar = { cookie: "", ts: 0 };

function isNseHost(host) { return NSE_HOSTS.has(host) || /\.nseindia\.(in|com)$/i.test(host); }

function mergeSetCookies(resp) {
  let list = [];
  try { if (typeof resp.headers.getSetCookie === "function") list = resp.headers.getSetCookie(); } catch (e) {}
  if (!list || !list.length) { const one = resp.headers.get("set-cookie"); if (one) list = [one]; }
  if (!list.length) return;
  const jar = {};
  nseJar.cookie.split(";").forEach((part) => {
    const i = part.indexOf("=");
    if (i > 0) jar[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  });
  list.forEach((c) => {
    const first = String(c).split(";")[0];
    const i = first.indexOf("=");
    if (i > 0) jar[first.slice(0, i).trim()] = first.slice(i + 1).trim();
  });
  nseJar.cookie = Object.keys(jar).map((k) => k + "=" + jar[k]).join("; ");
  nseJar.ts = Date.now();
}

async function warmNseJar() {
  if (nseJar.cookie && Date.now() - nseJar.ts < NSE_JAR_TTL_MS) return;
  try {
    const warm = await fetch("https://www.nseindia.in/", {
      method: "GET",
      redirect: "follow",
      headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,*/*", "Accept-Language": "en-US,en;q=0.9" },
    });
    mergeSetCookies(warm);
    if (!nseJar.cookie) nseJar.ts = Date.now();
  } catch (e) { /* best effort */ }
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const configured = env && env.STOX_APP_ORIGIN ? String(env.STOX_APP_ORIGIN) : "";
  const headers = {
    "Access-Control-Allow-Headers": "content-type, authorization, x-api-key, x-opencode-session, anthropic-version, anthropic-dangerous-direct-browser-access",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
  if (origin && (!configured || origin === configured)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function errorJson(msg, status, cors) {
  return new Response(JSON.stringify({ error: msg }), {
    status,
    headers: Object.assign({ "Content-Type": "application/json; charset=utf-8" }, cors),
  });
}

async function handleGet(request, target, cors) {
  if (!GET_HOSTS.has(target.hostname)) return errorJson("Host not allowed: " + target.hostname, 403, cors);
  const nse = isNseHost(target.hostname);
  if (nse && target.hostname === "www.nseindia.in") await warmNseJar();
  try {
    const headers = {
      "User-Agent": UA,
      Accept: nse && /\/api\//.test(target.pathname) ? "application/json, text/plain, */*" : "application/json,text/csv,*/*",
      "Accept-Language": "en-US,en;q=0.9",
    };
    if (AUTH_GET_HOSTS.has(target.hostname)) {
      const auth = request.headers.get("authorization");
      if (auth) headers.Authorization = auth;
    }
    if (nse) {
      headers.Referer = "https://www.nseindia.in/";
      headers.Origin = "https://www.nseindia.in";
      if (nseJar.cookie) headers.Cookie = nseJar.cookie;
    }
    const upstream = await fetch(target.toString(), { method: "GET", redirect: "follow", headers });
    if (nse) mergeSetCookies(upstream);
    const out = Object.assign({}, cors);
    const ct = upstream.headers.get("content-type");
    if (ct) out["Content-Type"] = ct;
    out["Cache-Control"] = "no-store";
    return new Response(await upstream.arrayBuffer(), { status: upstream.status, headers: out });
  } catch (e) {
    return errorJson("Upstream fetch failed: " + e.message, 502, cors);
  }
}

async function handlePost(request, target, cors) {
  if (!POST_HOSTS.has(target.hostname)) return errorJson("POST host not allowed: " + target.hostname, 403, cors);
  const headers = {};
  for (const name of FORWARD_HEADERS) {
    const v = request.headers.get(name);
    if (v) headers[name] = v;
  }
  try {
    const upstream = await fetch(target.toString(), {
      method: "POST",
      redirect: "follow",
      headers,
      body: await request.text(),
    });
    const out = Object.assign({}, cors);
    const ct = upstream.headers.get("content-type");
    if (ct) out["Content-Type"] = ct;
    out["Cache-Control"] = "no-store";
    return new Response(await upstream.arrayBuffer(), { status: upstream.status, headers: out });
  } catch (e) {
    return errorJson("Upstream fetch failed: " + e.message, 502, cors);
  }
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    const url = new URL(request.url);
    const raw = url.searchParams.get("url");
    if (!raw) return errorJson("Missing ?url= parameter", 400, cors);
    let target;
    try { target = new URL(raw); } catch { return errorJson("Invalid url parameter", 400, cors); }
    if (target.protocol !== "https:") return errorJson("Only https targets are allowed", 403, cors);

    if (request.method === "GET") return handleGet(request, target, cors);
    if (request.method === "POST") return handlePost(request, target, cors);
    return errorJson("Method not allowed", 405, cors);
  },
};
