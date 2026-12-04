// Tavily web research (Aashish's pick). Key: TAVILY_API_KEY from the environment, else the project's .env
// (git-ignored, never shared). When credits run out or the key fails, callers switch to WebSearch/WebFetch.
// CLI: node app/tavily.js status | search "<query>" | extract <url> [url...]
//   prints JSON; prints "TAVILY_UNAVAILABLE: <why> ..." and exits 3 when Tavily can't be used.
const fs = require("fs");
const path = require("path");

const ENV_FILE = path.join(__dirname, "..", "..", "..", ".env"); // <project>\.env
function key() {
  if ("TAVILY_API_KEY" in process.env) return process.env.TAVILY_API_KEY.trim();
  try { return (/^TAVILY_API_KEY=(.*)$/m.exec(fs.readFileSync(ENV_FILE, "utf8")) || [])[1]?.trim() || ""; } catch { return ""; }
}
const base = () => process.env.TAVILY_URL || "https://api.tavily.com";
const unavailable = (msg) => Object.assign(new Error(msg), { unavailable: true });

async function call(p, body) {
  const k = key();
  if (!k) throw unavailable("no TAVILY_API_KEY in .env");
  let r;
  try {
    r = await fetch(base() + p, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${k}`, "Content-Type": "application/json" },
      body: body && JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  } catch (e) { throw unavailable(`can't reach Tavily (${e.message})`); }
  // 401 bad key, 429 rate limit, 432 plan credits used up, 433 pay-as-you-go limit reached
  if ([401, 429, 432, 433].includes(r.status)) throw unavailable(`Tavily HTTP ${r.status}${r.status >= 432 ? " (credits used up)" : ""}`);
  if (!r.ok) throw new Error(`Tavily HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

// { ok, left, plan, reason }: ok = a search can run now (plan credits left, or pay-as-you-go room).
async function status() {
  try {
    const a = (await call("/usage")).account || {};
    const left = a.plan_limit == null ? Infinity : a.plan_limit - (a.plan_usage || 0);
    const paygo = a.paygo_limit != null && (a.paygo_usage || 0) < a.paygo_limit;
    return left > 0 || paygo ? { ok: true, left, plan: a.current_plan } : { ok: false, left: 0, plan: a.current_plan, reason: "Tavily credits used up" };
  } catch (e) { return { ok: false, left: 0, reason: e.message }; }
}
const search = (query, opts = {}) => call("/search", { query, max_results: 5, ...opts });
const extract = (urls) => call("/extract", { urls: [].concat(urls) });

module.exports = { key, status, search, extract };

if (require.main === module) (async () => {
  const [cmd, ...rest] = process.argv.slice(2);
  try {
    if (cmd === "status") { const s = await status(); console.log(JSON.stringify(s)); if (!s.ok) throw unavailable(s.reason); return; }
    if (cmd === "search" && rest.length) return console.log(JSON.stringify(await search(rest.join(" ")), null, 2));
    if (cmd === "extract" && rest.length) return console.log(JSON.stringify(await extract(rest), null, 2));
    console.log('Usage: node tavily.js status | search "<query>" | extract <url> [url...]'); process.exitCode = 2;
  } catch (e) {
    if (!e.unavailable) throw e;
    console.log(`TAVILY_UNAVAILABLE: ${e.message}. Use WebSearch/WebFetch instead.`); process.exitCode = 3;
  }
})();
