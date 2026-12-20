/*
   StoX Cloudflare Worker — CORS proxy (deploy this to YOUR worker).

   Why: some AI gateways (e.g. opencode.ai inference) do not return CORS
   headers, so a browser fetch to them fails with "Failed to fetch".
   StoX AI Analyst retries through this worker (your own infrastructure —
   your key is never sent to public proxies).

   SETUP (~3 min):
   1. dash.cloudflare.com → Workers & Pages → your existing StoX worker
      (young-unit-*.workers.dev) → Edit code → paste this file → Deploy.
   2. Optionally set env STOX_APP_ORIGIN to your StoX origin to restrict
      which browser origins may use the proxy.

   Behaviour:
   - GET  ?url=<encoded>  → forwards GET to allow-listed market-data hosts
     (existing StoX Yahoo/NSE behaviour, unchanged in spirit).
   - POST ?url=<encoded>  → forwards POST (body + allow-listed auth/content
     headers) ONLY to allow-listed AI hosts. This is the AI Analyst path.
   Hosts are allow-listed on purpose: this worker will not proxy arbitrary
   targets. Remove a host here if you do not want it proxied.
*/

const GET_HOSTS = new Set([
  "query1.finance.yahoo.com",
  "query2.finance.yahoo.com",
  "www.nseindia.com",
  "www.nseindia.in",
  "nsearchives.nseindia.com",
  "stooq.com",
]);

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

async function handleGet(target, cors) {
  if (!GET_HOSTS.has(target.hostname)) return errorJson("Host not allowed: " + target.hostname, 403, cors);
  try {
    const upstream = await fetch(target.toString(), {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Accept: "application/json,text/csv,*/*",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });
    const headers = Object.assign({}, cors);
    const ct = upstream.headers.get("content-type");
    if (ct) headers["Content-Type"] = ct;
    headers["Cache-Control"] = "no-store";
    return new Response(await upstream.arrayBuffer(), { status: upstream.status, headers });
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

    if (request.method === "GET") return handleGet(target, cors);
    if (request.method === "POST") return handlePost(request, target, cors);
    return errorJson("Method not allowed", 405, cors);
  },
};
