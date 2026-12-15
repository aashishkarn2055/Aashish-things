// Stats for Brand Post Studio: readers for job logs, corrections.md and learner.log. Read only.
// Must not require learn.js (learn.js requires this file for countRules).
const fs = require("fs");
const path = require("path");

const TYPES = ["logo", "text", "colour", "layout", "fact", "image", "other"];
// First match wins, in this order (spec: stats-and-storage design, Definitions).
const KEYWORDS = {
  logo: ["logo"],
  text: ["text", "typo", "spelling", "word", "headline", "font"],
  colour: ["colour", "color"],
  layout: ["layout", "collage", "composition", "crop", "size", "position", "space"],
  fact: ["wrong", "fact", "price", "number", "date", "address", "phone", "website", "service"],
  image: ["photo", "image", "ship", "truck", "container", "realistic"],
};
const REGEX = Object.entries(KEYWORDS).map(([t, k]) => [t, new RegExp("\\b(" + k.join("|") + ")s?\\b", "i")]); // whole word: "shipping" is not "ship"
const mistakeType = (text) => (REGEX.find(([, re]) => re.test(String(text || ""))) || ["other"])[0];

const lessons = (dir) => path.join(dir, "lessons");
const lines = (file) => { try { return fs.readFileSync(file, "utf8").split(/\r?\n/); } catch { return []; } };

function readUsage(logFile) {
  const name = path.basename(logFile).replace(/\.jsonl$/, "");
  const step = name === "log" ? "make" : name.replace(/^log-/, "");
  const runs = [], res = [];
  for (const line of lines(logFile)) {
    if (!line.includes('"type":"result"')) continue;
    try { res.push(JSON.parse(line)); } catch { /* half-written last line */ }
  }
  // modelUsage is a running total per process: use it only from the last result line that lacks the per-result field.
  const lastTotal = res.map((o) => !o.model_usage_since_last_result).lastIndexOf(true);
  for (const [i, o] of res.entries()) {
    const models = o.model_usage_since_last_result || (i === lastTotal ? o.modelUsage : null) || {};
    const run = { at: o.written_at, ms: o.duration_ms || 0, costUSD: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, model: Object.keys(models).join(",") };
    for (const m of Object.values(models)) {
      run.costUSD += m.costUSD || 0;
      run.tokens.input += m.inputTokens || 0;
      run.tokens.output += m.outputTokens || 0;
      run.tokens.cacheRead += m.cacheReadInputTokens || 0;
      run.tokens.cacheWrite += m.cacheCreationInputTokens || 0;
    }
    runs.push(run);
  }
  return { step, runs };
}

function readCorrections(companyDir) {
  const out = [];
  for (const line of lines(path.join(lessons(companyDir), "corrections.md"))) {
    const p = line.match(/^- (\d{4}-\d{2}-\d{2}) \| job (\S+) \| ([^|]+?) \| ([^|]*?) \| (.*)$/);
    if (!p || p[3].endsWith("undo dislike")) continue;
    // Only Aashish's requests count: skip Claude's own final check, the learner, and chat notes about him.
    if (/^Final check:/.test(p[5]) || p[2] === "learner" || (p[2] === "chat" && /Aashish/.test(p[5]))) continue;
    const kind = p[3];
    out.push({ date: p[1], job: p[2], kind, lib: kind.startsWith("thumbnail ") ? "thumbnails" : "posts", post: p[4], text: p[5], type: mistakeType(p[5]), idx: out.length });
  }
  return out;
}

function readLearnerLog(companyDir) {
  const out = [];
  for (const line of lines(path.join(lessons(companyDir), "learner.log"))) {
    const i = line.lastIndexOf(" -> ");
    const p = i < 0 ? null : line.slice(0, i).match(/^(\S+) (\S+) (.*)$/);
    if (!p) continue;
    const time = new Date(p[1]);
    if (isNaN(time)) continue;
    out.push({ time, mode: p[2], target: p[3], result: line.slice(i + 4).trim() });
  }
  return out;
}

function countRules(companyDir) {
  let n = 0;
  let files = [];
  try { files = fs.readdirSync(lessons(companyDir)); } catch { return 0; }
  for (const f of files) {
    if (!f.endsWith(".md") || f === "corrections.md") continue;
    n += lines(path.join(lessons(companyDir), f)).filter((l) => l.startsWith("- ")).length;
  }
  return n;
}

const cache = new Map();
function cached(file, parse) {
  let st;
  try { st = fs.statSync(file); } catch { return parse(file); } // gone (clean-up): readers give their empty value
  const hit = cache.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size && hit.parse === parse) return hit.value;
  const value = parse(file);
  cache.set(file, { mtimeMs: st.mtimeMs, size: st.size, parse, value });
  return value;
}

// ---- stats(): aggregation for the Stats page (rules: stats-and-storage plan, Task 2) ----
const { execFile } = require("child_process");
const DAY = 86400000, TEN_MIN = 600000;
const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const readLearnerUsage = (f) => lines(f).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((o) => o && o.time);
const tryRead = (f, parse, dflt) => { try { return cached(f, parse) ?? dflt; } catch { return dflt; } };
const ls = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
const arr = (f) => { const a = tryRead(f, readJson, []); return Array.isArray(a) ? a.filter((e) => e && typeof e === "object") : []; };
const day = (t) => { const d = new Date(t); return t && !isNaN(d) ? d.toLocaleDateString("en-CA") : ""; }; // local, like the page's date filter
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const ratio = (a, b) => (b ? a / b : null);
const tok = (t) => (t ? (t.input || 0) + (t.output || 0) + (t.cacheRead || 0) + (t.cacheWrite || 0) : 0);
const mins = (a, b) => { const v = (new Date(b) - new Date(a)) / 60000; return a && b && !isNaN(v) ? v : null; };
const STOP = new Set("this that with from have make made please again still more also only just very like should there them then than into does what when where which your post".split(" "));
const KW = new RegExp("^(" + TYPES.concat(...Object.values(KEYWORDS)).join("|") + ")s?$"); // whole word, like mistakeType
const words = (s) => new Set((String(s).toLowerCase().match(/[a-z]{4,}/g) || []).filter((x) => !STOP.has(x) && !KW.test(x)));

const gitCache = new Map();
function gitLessons(dir) { // { date: added rule lines } from lessons/*.md commits; {} when git is missing
  const hit = gitCache.get(dir);
  if (hit && Date.now() - hit.at < TEN_MIN) return hit.value;
  const value = new Promise((done) => execFile("git", ["log", "-p", "--date=short", "--format=@@@%ad", "--", "lessons/*.md", ":(exclude)lessons/corrections.md"],
    { cwd: dir, maxBuffer: 256 << 20, windowsHide: true }, (err, out) => {
      const per = {};
      let d = null;
      if (!err) for (const l of out.split(/\r?\n/)) { if (l.startsWith("@@@")) d = l.slice(3); else if (d && l.startsWith("+- ")) per[d] = (per[d] || 0) + 1; }
      done(per);
    }));
  gitCache.set(dir, { at: Date.now(), value });
  return value;
}

async function stats({ companies, jobDirs = new Map(), from, to, since, git = true }) {
  // since = a rolling window (24 or 48 hours): anything timed before it falls out. Date-only lines keep the calendar day.
  const hourly = {}, dayIn = (x) => (since && new Date(x) < new Date(since) ? "0000" : day(x));
  const inRange = (d) => (!from || d >= from) && (!to || d <= to);
  const jobs = new Map();
  const addJob = (dir) => { const j = tryRead(path.join(dir, "job.json"), readJson, null); if (j && j.id && !jobs.has(j.id)) jobs.set(j.id, { ...j, dir }); };
  let seen = 0;
  const yieldOften = async () => { if (++seen % 20 === 0) await new Promise(setImmediate); }; // the Studio runs browser jobs in this process
  for (const c of companies) for (const id of ls(path.join(c.dir, "essentials"))) { addJob(path.join(c.dir, "essentials", id)); await yieldOften(); }
  for (const dir of jobDirs.values()) { addJob(dir); await yieldOften(); }
  const root = (id) => { const seen = new Set(); let j = jobs.get(id); while (j && j.parentId && jobs.has(j.parentId) && !seen.has(j.id)) { seen.add(j.id); j = jobs.get(j.parentId); } return j ? j.id : id; };

  const T = { requests: 0, images: 0, finalized: 0, disliked: 0, mistakes: 0, caught: 0, fixNotDone: 0, lessonSkipped: 0, lessonsAdded: 0, costUSD: 0, tokens: 0, avgMinutes: null, failed: 0, cancelled: 0, notRecorded: 0 };
  const daily = {}, byStep = {}, fixNotDoneList = [], skippedPairs = [], allMinutes = [], seenFnd = new Set(), seenPair = new Set(); // lists show a repeated text once
  const byProject = Object.fromEntries(["posts", "thumbnails", "report", "learner"].map((k) => [k, { costUSD: 0, tokens: 0, minutes: 0, runs: 0 }]));
  const row = (d) => daily[d] || (daily[d] = { date: d, cost: {}, tokens: {}, lessons: {}, lessonsSource: "log" });
  const add = (o, k, v) => { o[k] = (o[k] || 0) + v; };
  const step = (k, usd, t, ms) => { const s = byStep[k] || (byStep[k] = { costUSD: 0, tokens: 0, ms: 0, runs: 0 }); s.costUSD += usd; s.tokens += t; s.ms += ms || 0; s.runs++; };
  const out = [];

  for (const { slug, company, dir } of companies) {
    const c = { slug, company, requests: 0, images: 0, byLib: { posts: 0, thumbnails: 0, report: 0 }, finalized: 0, disliked: 0, mistakes: 0,
      mistakesByType: Object.fromEntries(TYPES.map((t) => [t, 0])), caught: 0, fixNotDone: 0, lessonSkipped: 0, changeRounds: null, lessonsAdded: 0,
      learnDelayDays: null, openCorrections: 0, learnerRuns: 0, learnerFailed: 0, costUSD: 0, tokens: 0, avgMinutes: null, maxMinutes: null,
      waitMinutes: null, timeToFinalHours: null, failed: 0, cancelled: 0, finalizedPct: null, mistakesPerRequest: null, costPerFinalized: null };
    const spend = (d, usd, t) => { c.costUSD += usd; c.tokens += t; add(row(d).cost, slug, usd); add(row(d).tokens, slug, t); };
    const minutes = [], waits = [], finals = [], delays = [];
    let roots = 0, changes = 0;

    for (const j of jobs.values()) {
      if (j.brand !== slug || !inRange(dayIn(j.created))) continue;
      await yieldOften();
      const lib = j.lib || "posts", m = mins(j.started, j.finished), wt = mins(j.created, j.started);
      c.requests++;
      c.images += Array.isArray(j.results) ? j.results.length : 0;
      add(c.byLib, lib, 1);
      j.parentId ? changes++ : roots++;
      if (j.status === "cancelled") c.cancelled++; else if (j.error) c.failed++;
      if (m != null) minutes.push(m);
      if (wt != null) waits.push(wt);
      for (const f of ls(path.join(j.dir, "flags"))) if (tryRead(path.join(j.dir, "flags", f), readJson, {}).by === "checker") c.caught++;
      const p = byProject[lib] || (byProject[lib] = { costUSD: 0, tokens: 0, minutes: 0, runs: 0 });
      p.runs++; p.minutes += m || 0;
      let n = 0;
      for (const f of ls(j.dir).filter((f) => /^log.*\.jsonl$/.test(f))) {
        const u = tryRead(path.join(j.dir, f), readUsage, { runs: [] });
        for (const r of u.runs) { const t = tok(r.tokens); n++; spend(day(j.created), r.costUSD, t); p.costUSD += r.costUSD; p.tokens += t; step(u.step, r.costUSD, t, r.ms); }
      }
      if (!n) T.notRecorded++;
    }

    const L = lessons(dir);
    for (const e of arr(path.join(L, "finalized.json"))) {
      if (!inRange(dayIn(e.at))) continue;
      c.finalized++;
      const j = jobs.get(e.job), h = j && j.finished ? (new Date(e.at) - new Date(j.finished)) / 3600000 : NaN;
      if (!isNaN(h)) finals.push(h);
    }
    c.disliked = arr(path.join(L, "disliked.json")).filter((e) => inRange(dayIn(e.at))).length;

    const learner = readLearnerLog(dir);
    const ok = learner.filter((r) => r.mode === "corrections" && r.result === "ok").map((r) => r.time).sort((a, b) => a - b);
    // Unknown job ids ("job chat" lines) have no chain: root null never matches another line's root.
    const all = readCorrections(dir).map((x) => ({ ...x, root: jobs.has(x.job) ? root(x.job) : null, words: words(x.text) }));
    for (const x of all) {
      if (!inRange(x.date)) continue;
      c.mistakes++; c.mistakesByType[x.type]++;
      const earlier = all.filter((e) => e !== x && (e.idx < x.idx || e.date < x.date) && e.type === x.type);
      if (x.root && earlier.some((e) => e.root === x.root) && !seenFnd.has(JSON.stringify([slug, x.type, x.text]))) { seenFnd.add(JSON.stringify([slug, x.type, x.text])); c.fixNotDone++; fixNotDoneList.push({ slug, job: x.job, type: x.type, text: x.text, date: x.date }); }
      const e = earlier.filter((e) => e.lib === x.lib && (!x.root || e.root !== x.root) &&[...e.words].some((wd) => x.words.has(wd))
        && ok.some((t) => day(t) >= e.date && day(t) < x.date)).pop();
      if (e && !seenPair.has(JSON.stringify([slug, x.type, e.text, x.text]))) { seenPair.add(JSON.stringify([slug, x.type, e.text, x.text])); c.lessonSkipped++; skippedPairs.push({ slug, type: x.type, old: { date: e.date, text: e.text }, new: { date: x.date, text: x.text } }); }
      const first = ok.find((t) => day(t) >= x.date);
      if (first) delays.push((first - new Date(x.date)) / DAY); else c.openCorrections++;
    }

    const runs = learner.filter((r) => inRange(dayIn(r.time)));
    c.learnerRuns = runs.length;
    c.learnerFailed = runs.filter((r) => r.result !== "ok").length;
    const usage = tryRead(path.join(L, "log-learner.jsonl"), readLearnerUsage, []);
    const used = usage.filter((u) => inRange(dayIn(u.time)));
    for (const u of used) {
      const d = dayIn(u.time), t = tok(u.tokens), usd = u.costUSD || 0;
      spend(d, usd, t);
      const p = byProject.learner; p.costUSD += usd; p.tokens += t; p.minutes += (u.ms || 0) / 60000; p.runs++;
      step("learner", usd, t, u.ms);
      if (typeof u.rulesBefore === "number" && typeof u.rulesAfter === "number") { const h = d + " " + String(new Date(u.time).getHours()).padStart(2, "0"); add(hourly[h] ||= {}, slug, u.rulesAfter - u.rulesBefore); add(row(d).lessons, slug, u.rulesAfter - u.rulesBefore); c.lessonsAdded += u.rulesAfter - u.rulesBefore; }
    }
    T.notRecorded += Math.max(0, runs.length - used.length);
    if (git) {
      const firstLog = usage.map((u) => dayIn(u.time)).filter(Boolean).sort()[0];
      for (const [d, k] of Object.entries(await gitLessons(dir))) {
        if ((firstLog && d >= firstLog) || !inRange(d)) continue;
        add(row(d).lessons, slug, k); row(d).lessonsSource = "git"; c.lessonsAdded += k;
      }
    }

    Object.assign(c, { changeRounds: ratio(changes, roots), learnDelayDays: mean(delays), avgMinutes: mean(minutes), maxMinutes: minutes.length ? Math.max(...minutes) : null,
      waitMinutes: mean(waits), timeToFinalHours: mean(finals), finalizedPct: ratio(c.finalized * 100, c.requests), mistakesPerRequest: ratio(c.mistakes, c.requests),
      costPerFinalized: ratio(c.costUSD, c.finalized) });
    for (const k of Object.keys(T)) if (k !== "avgMinutes" && k !== "notRecorded") T[k] += c[k];
    allMinutes.push(...minutes);
    out.push(c);
  }
  T.avgMinutes = mean(allMinutes);
  const days = Object.values(daily).filter((d) => d.date).sort((a, b) => (a.date < b.date ? -1 : 1));
  return { totals: T, companies: out, daily: days, hourly, byProject, byStep, fixNotDoneList, skippedPairs };
}

// ---- storage(): bytes per company (Task 3) ----
async function walk(dir, fn, rel = "") { // files only, no links; entries that vanish mid-walk are skipped
  let ents;
  try { ents = await fs.promises.readdir(path.join(dir, rel), { withFileTypes: true }); } catch { return; }
  for (const e of ents) { // one entry at a time: never floods the thread pool the running Studio needs
    const r = path.join(rel, e.name);
    if (e.isDirectory()) await walk(dir, fn, r);
    else if (e.isFile()) try { fn(r, (await fs.promises.stat(path.join(dir, r))).size); } catch {}
  }
}

let storeCache = null, storeRun = null;
function storage(opts) { // a call during a walk reuses that walk, force or not
  if (!storeRun) storeRun = storageWalk(opts).finally(() => { storeRun = null; });
  return storeRun;
}
async function storageWalk({ companies, extra = [], force = false }) {
  const key = JSON.stringify([companies, extra]);
  if (!force && storeCache && storeCache.key === key && Date.now() - storeCache.time < TEN_MIN) return storeCache.value;
  const rows = [];
  for (const { slug, company, dir } of companies) {
    const parts = { posts: 0, thumbnails: 0, jobs: 0, logs: 0, lessons: 0, other: 0 };
    await walk(dir, (rel, size) => {
      const top = rel.split(path.sep)[0];
      parts[/^log.*\.jsonl$/.test(path.basename(rel)) ? "logs" : top === "essentials" ? "jobs" : ["posts", "thumbnails", "lessons"].includes(top) ? top : "other"] += size;
    });
    rows.push({ name: company, slug, total: Object.values(parts).reduce((a, b) => a + b, 0), parts });
  }
  for (const { name, dir } of extra) {
    if (!(await fs.promises.stat(dir).then((s) => s.isDirectory(), () => false))) continue;
    let total = 0;
    await walk(dir, (_, size) => { total += size; });
    rows.push({ name, total, parts: { other: total } });
  }
  const value = { at: new Date().toISOString(), total: rows.reduce((a, r) => a + r.total, 0), rows };
  storeCache = { key, time: Date.now(), value };
  return value;
}

module.exports = { TYPES, mistakeType, readUsage, readCorrections, readLearnerLog, countRules, cached, stats, storage };
