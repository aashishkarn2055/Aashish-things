// Claude plan usage for Settings: 5-hour session + this week, with reset times. Aashish OK'd this 2026-12-11.
// Reads the Claude Code sign-in on this PC (~/.claude/.credentials.json); the token never leaves this module.
// shortcut: the usage address is not a documented Anthropic API; if it changes, the card shows the error, nothing else breaks.
const fs = require("fs"), os = require("os"), path = require("path");
const CRED = path.join(os.homedir(), ".claude", ".credentials.json");
let cache = null; // { at, value }: asked again after 2 min

const bar = (x) => x ? { pct: Math.round(x.utilization_precise ?? x.utilization ?? 0), resets: x.resets_at || null } : null;
const shape = (raw) => ({ session: bar(raw.five_hour), week: bar(raw.seven_day) });

async function usage({ force } = {}) {
  if (!force && cache && Date.now() - cache.at < 120000) return cache.value;
  let value;
  try {
    const o = JSON.parse(fs.readFileSync(CRED, "utf8")).claudeAiOauth;
    if (!o?.accessToken) throw new Error("Claude Code is not signed in on this PC.");
    const r = await fetch("https://api.anthropic.com/api/oauth/usage", { headers: { Authorization: "Bearer " + o.accessToken, "anthropic-beta": "oauth-2025-04-20" }, signal: AbortSignal.timeout(10000) });
    if (r.status === 401) throw new Error("The Claude sign-in expired. Open Claude Code once, then check again.");
    if (!r.ok) throw new Error(`Anthropic answered ${r.status}.`);
    value = { ...shape(await r.json()), at: new Date().toISOString() };
  } catch (e) { value = { error: e.message || "Usage is not available." }; }
  cache = { at: Date.now(), value };
  return value;
}
module.exports = { usage, shape };
