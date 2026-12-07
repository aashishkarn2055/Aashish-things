// Company learning for Brand Post Studio: Finalized marks (lessons\finalized.json), the change-request inbox
// (lessons\corrections.md), and learner runs: one `claude -p` per company at a time, as <slug>-learner.
// Every function is a no-op (false) for a company without a lessons\ folder (run app/company-setup.js).
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const tavily = require("./tavily");
const { countRules } = require("./stats");

const lessons = (companyDir) => path.join(companyDir, "lessons");
const has = (companyDir) => fs.existsSync(lessons(companyDir));
// Missing file = no marks. A broken one (half-written, hand-edited) throws: overwriting it would wipe every mark,
// and the delete guard must not read it as "nothing is final".
// name: finalized.json (Finalized marks) or disliked.json (Dislike marks, Aashish's thumbs-down).
function readMarks(companyDir, name) {
  const f = path.join(lessons(companyDir), name);
  if (!fs.existsSync(f)) return [];
  try { return JSON.parse(fs.readFileSync(f, "utf8")); }
  catch { throw new Error(`${f} is broken (not valid JSON). Fix it by hand; nothing was changed.`); }
}
const readFinal = (companyDir) => readMarks(companyDir, "finalized.json");
// Adds or removes one entry; returns the removed/added entry, or null when nothing changed.
function setMark(companyDir, name, { file, job = null, on, lib = "posts", ...extra }) {
  const list = readMarks(companyDir, name), old = list.find((x) => x.file === file);
  if (!!on === !!old) return null;
  const entry = on ? { file, job, at: new Date().toISOString(), ...(lib !== "posts" ? { lib } : {}), ...extra } : old;
  const next = on ? [...list, entry] : list.filter((x) => x.file !== file);
  const f = path.join(lessons(companyDir), name);
  fs.writeFileSync(f + ".tmp", JSON.stringify(next, null, 2)); fs.renameSync(f + ".tmp", f); // never half-written
  return entry;
}

// Listings only show the badge, so a broken file shows none instead of breaking the page.
const markSet = (companyDir, name) => { try { return new Set(has(companyDir) ? readMarks(companyDir, name).map((x) => x.file) : []); } catch { return new Set(); } };
const finalizedSet = (companyDir) => markSet(companyDir, "finalized.json");
const dislikedSet = (companyDir) => markSet(companyDir, "disliked.json");
const isFinalized = (companyDir, file) => has(companyDir) && readFinal(companyDir).some((x) => x.file === file);

const setFinalized = (companyDir, mark) => has(companyDir) && !!setMark(companyDir, "finalized.json", mark);
// Returns { reason, ref? } on a change (on undo: the reason and small copy the dislike had), false when nothing changed.
function setDisliked(companyDir, { reason = "", ...mark }) {
  if (!has(companyDir)) return false;
  const r = String(reason || "").trim(), e = setMark(companyDir, "disliked.json", { ...mark, ...(r ? { reason: r } : {}) });
  return e ? { reason: e.reason || "", ...(e.ref ? { ref: e.ref } : {}) } : false;
}

function logCorrection(companyDir, { job, target, kind, text }) {
  if (!has(companyDir)) return false;
  const line = `- ${new Date().toISOString().slice(0, 10)} | job ${job} | ${kind} | ${target} | ${String(text).trim().replace(/\s*\r?\n\s*/g, " / ")}\n`;
  fs.appendFileSync(path.join(lessons(companyDir), "corrections.md"), line);
  return true;
}

// Finalized posts no longer in posts (deleted in Explorer): listed so they can still be unmarked.
// lib: "posts" or "thumbnails"; an entry without lib is a post.
const missingFinal = (companyDir, lib = "posts") => { try { return has(companyDir) ? readFinal(companyDir).filter((x) => (x.lib || "posts") === lib && !fs.existsSync(path.join(companyDir, lib, x.file))) : []; } catch { return []; } };

// companyDir -> { busy, current, waiting: [{ mode, target, ... }] }
const queues = new Map();
// lessonslearner-queue.json = the running + waiting runs, so a Studio restart picks them up again (resume()).
function save(companyDir) {
  const q = queues.get(companyDir), f = path.join(lessons(companyDir), "learner-queue.json");
  const list = [q.current, ...q.waiting].filter(Boolean).map(({ mode, target, slug }) => ({ mode, target, slug }));
  try { fs.writeFileSync(f + ".tmp", JSON.stringify(list, null, 2)); fs.renameSync(f + ".tmp", f); } catch {}
}
function resume(companyDir, { agentsDir, claudeBin }) {
  if (!has(companyDir)) return;
  let list = []; try { list = JSON.parse(fs.readFileSync(path.join(lessons(companyDir), "learner-queue.json"), "utf8")); } catch {}
  for (const t of list) queueLearn({ ...t, companyDir, agentsDir, claudeBin });
}
const idle = (companyDir) => { const q = queues.get(companyDir); return !q || (!q.busy && !q.waiting.length); };

function queueLearn(task) {
  return; // teammates' Studio doesn't learn: the lessons come from Aashish's updates
  if (!has(task.companyDir)) return;
  const q = queues.get(task.companyDir) || { busy: false, current: null, waiting: [] };
  queues.set(task.companyDir, q);
  if (task.mode === "corrections" && q.waiting.some((x) => x.mode === "corrections")) return; // one waiting run covers all new lines
  q.waiting.push(task);
  next(task.companyDir); save(task.companyDir);
}

function next(companyDir) {
  const q = queues.get(companyDir);
  if (q.busy || !q.waiting.length) return;
  q.busy = true;
  const t = q.current = q.waiting.shift();
  const logLine = (result) => { try { fs.appendFileSync(path.join(lessons(companyDir), "learner.log"), `${new Date().toISOString()} ${t.mode} ${t.target} -> ${result}\n`); } catch {} };
  const rulesBefore = countRules(companyDir), startedAt = Date.now();
  let ended = false, out = "";
  // One usage line per run (read by the Stats page). Usage fields are null when stdout held no result JSON (timeout, crash).
  const logUsage = (result) => { try {
    let r = null; try { r = JSON.parse(out); } catch {}
    const u = r && r.usage, m = r && r.modelUsage && Object.keys(r.modelUsage)[0];
    const line = { time: new Date().toISOString(), mode: t.mode, target: t.target, result, ms: r ? r.duration_ms ?? null : Date.now() - startedAt, costUSD: r ? r.total_cost_usd ?? null : null, model: m || null,
      tokens: u ? { input: u.input_tokens, output: u.output_tokens, cacheRead: u.cache_read_input_tokens, cacheWrite: u.cache_creation_input_tokens } : null, rulesBefore, rulesAfter: countRules(companyDir) };
    fs.appendFileSync(path.join(lessons(companyDir), "log-learner.jsonl"), JSON.stringify(line) + "\n");
  } catch {} };
  const end = (result) => { if (ended) return; ended = true; logLine(result); logUsage(result); q.busy = false; q.current = null; next(companyDir); save(companyDir); };
  // Research goes through Tavily (Aashish's pick) while it has credits; otherwise the built-in WebSearch/WebFetch.
  tavily.status().then((tv) => run(tv), (e) => end(`error ${e.message}`));
  function run(tv) { try {
    let body = "";
    try { body = fs.readFileSync(path.join(t.agentsDir, `${t.slug}-learner.md`), "utf8").replace(/^---[\s\S]*?\n---\s*/, ""); } catch {}
    const research = tv.ok
      ? `RESEARCH: use Tavily (the mcp__tavily tools: search, extract) for web research; ${tv.left} credits left. If a Tavily call fails (credits, limit or any error), switch to WebSearch/WebFetch.`
      : `RESEARCH: Tavily is unavailable (${tv.reason}); use WebSearch/WebFetch.`;
    const prompt = ["LEARNER RUN", `Lessons folder: ${lessons(companyDir)}`, `MODE: ${t.mode}`, `TARGET: ${t.target}`, research, "", body].join("\n");
    // --tools: file tools + web, no shell; --strict-mcp-config: no MCP servers except Tavily's hosted one (key from .env).
    const mcp = tv.ok ? ["--mcp-config", JSON.stringify({ mcpServers: { tavily: { type: "http", url: `https://mcp.tavily.com/mcp/?tavilyApiKey=${tavily.key()}` } } })] : [];
    const args = ["-p", prompt, "--model", "sonnet", "--output-format", "json", "--tools", "Read,Write,Edit,Glob,Grep,WebFetch,WebSearch", ...mcp, "--strict-mcp-config", "--permission-mode", "acceptEdits",
      "--allowedTools", "Read", "Write", "Edit", "Glob", "Grep", "WebFetch", "WebSearch", ...(tv.ok ? ["mcp__tavily"] : []), "--add-dir", companyDir];
    const opts = { cwd: companyDir, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }; // cwd: the company's CLAUDE.md and settings load
    const child = t.claudeBin.endsWith(".js") ? spawn(process.execPath, [t.claudeBin, ...args], opts) : spawn(t.claudeBin, args, opts);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d) => { out += d; });
    child.on("error", (e) => end(`error ${e.message}`));
    const timer = setTimeout(() => { end("timeout"); child.kill(); }, t.timeoutMs || 20 * 60e3); // a hung run must not block the company
    child.on("close", (code) => { clearTimeout(timer); end(code === 0 ? "ok" : `exit ${code}`); });
  } catch (e) { end(`error ${e.message}`); } }
}

module.exports = { isFinalized, finalizedSet, setFinalized, dislikedSet, setDisliked, missingFinal, logCorrection, queueLearn, resume, idle };
