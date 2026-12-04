// Job logs (log*.jsonl) carried every browser screenshot twice as base64 (~1.5 GB per copy). Nothing reads
// them back: only the text and the cost line ("type":"result") matter. slimLine() drops the screenshots;
// server.js uses it while writing logs and runs flush() at start-up and once a day.
//   node app/slim-logs.js <Companies folder>     (one-off slim, e.g. on the live D:\zimox\Companies)
// flush() never touches posts, raw-N / result-N images, job.json or any other job file.
const fs = require("fs");
const os = require("os");
const path = require("path");

// Every Studio test makes its temp folder as bps-<name>-: one rule covers tests added later.
const TEST = /^bps-/;
const BIG = 20000; // screenshots are 100 KB+; ordinary text and tool output stay below this
const DAY = 24 * 3600e3;

function strip(o) {
  if (!o || typeof o !== "object") return o;
  for (const k of Object.keys(o)) {
    if ((k === "data" || k === "base64") && typeof o[k] === "string" && o[k].length > BIG) o[k] = "[image removed]";
    else strip(o[k]);
  }
  return o;
}

function slimLine(line) {
  if (line.length <= BIG) return line;
  try { return JSON.stringify(strip(JSON.parse(line))); } catch { return line; }
}

// Rewrites big logs without their screenshots (in place: the screenshots are gone for good).
// Logs written in the last hour are skipped so a running job's open log is never touched.
function slimLogs(companies, dry) { // dry: only measure (the preview)
  let before = 0, after = 0, n = 0;
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name !== "node_modules") walk(p); continue; }
    if (!/^log.*\.jsonl$/.test(e.name)) continue;
    const st = fs.statSync(p);
    if (st.size < 1e6 || Date.now() - st.mtimeMs < 3600e3) continue;
    const text = fs.readFileSync(p, "utf8");
    const slim = text.split("\n").map(slimLine).join("\n");
    if (slim.length >= text.length) continue;
    if (!dry) fs.writeFileSync(p, slim);
    before += text.length; after += slim.length; n++;
  } };
  if (fs.existsSync(companies)) walk(companies);
  return { n, before, after };
}

// Time-to-time clean-up: slim any big log that slipped through, and drop test-run folders older than a day.
function flush(companies) {
  const r = slimLogs(companies);
  let tests = 0;
  for (const name of fs.readdirSync(os.tmpdir())) {
    if (!TEST.test(name)) continue;
    const p = path.join(os.tmpdir(), name);
    try { if (Date.now() - fs.statSync(p).mtimeMs > DAY) { fs.rmSync(p, { recursive: true, force: true }); tests++; } } catch {}
  }
  if (r.n || tests) console.log(`flush: slimmed ${r.n} logs (${(r.before / 1e6).toFixed(0)} -> ${(r.after / 1e6).toFixed(0)} MB), removed ${tests} old test folders`);
  return r;
}

// Scratch images a job leaves in its folder (wiped/crop/zoom/preview copies, ChatGPT downloads, test pictures).
// Only these names, only .png, only when a day old. raw-N, result-N, font-sample, fit-*, plans and logs are never matched.
// shortcut: name list copied from the 1-2 Dec 2026 clean-up, add a pattern when a new kind of scratch file shows up.
const SCRATCH = /^(wiped(-\d+)?|crop-?\d*|raw-\d+-(crop|prev|wiped)|zoom.*|z-.*|preview-.*|.*prev-sheet|blank-\d+|trial-\d+|check-.*|logo-check.*|logo-zoom|current-post|results-sheet|hf__.*|[abc13]|web-\d+|cab\d*)\.png$/;
function scratchImages(root, dry) {
  const out = { n: 0, bytes: 0 }, comp = path.join(root, "Companies");
  const dirs = (p) => { try { return fs.readdirSync(p, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(p, e.name)); } catch { return []; } };
  for (const co of dirs(comp)) for (const job of dirs(path.join(co, "essentials"))) for (const f of fs.existsSync(job) ? fs.readdirSync(job) : []) {
    const p = path.join(job, f);
    try { const st = fs.statSync(p); if (!st.isFile() || !SCRATCH.test(f) || Date.now() - st.mtimeMs < DAY) continue; out.n++; out.bytes += st.size; if (!dry) fs.rmSync(p, { force: true }); } catch {}
  }
  return out;
}
// The full clean-up, for each project root (D:zimox, D:Aashish-things). dry = preview: says what would go,
// changes nothing. Used by Clean up.cmd, Studio's Monday prompt (/api/cleanup) and the /clean skill.
// It removes only: screenshots inside job logs, everything in assetsdeletable (Aashish's bin), test-run
// folders older than a day, git's loose leftovers, and day-old SCRATCH images in job folders. Posts, raw-N/result-N
// images and every other job file stay.
// reportDirs: the report projects (app/reports.js): their Studio job logs (assets\studio) are slimmed and their
// assets\deletable\ emptied too. Their .claude\work\ is never touched.
function cleanup(roots, dry, reportDirs = require("./reports").REPORTS.map((r) => r.dir)) {
  const { spawnSync } = require("child_process");
  const size = (p) => { try { const s = fs.statSync(p); return s.isDirectory() ? fs.readdirSync(p).reduce((t, n) => t + size(path.join(p, n)), 0) : s.size; } catch { return 0; } };
  const items = [];
  for (const root of roots.filter((r) => fs.existsSync(r))) {
    const r = slimLogs(path.join(root, "Companies"), dry);
    if (r.n) items.push({ root, what: `screenshots inside ${r.n} job logs (the text and cost lines stay)`, bytes: r.before - r.after });
    const sc = scratchImages(root, dry);
    if (sc.n) items.push({ root, what: `${sc.n} scratch images inside finished job folders (wiped/crop/zoom/preview copies)`, bytes: sc.bytes });
    const bin = path.join(root, "assets", "deletable");
    for (const n of fs.existsSync(bin) ? fs.readdirSync(bin) : []) {
      items.push({ root, what: `assets\\deletable\\${n}`, bytes: size(path.join(bin, n)) });
      if (!dry) fs.rmSync(path.join(bin, n), { recursive: true, force: true });
    }
    if (fs.existsSync(path.join(root, ".git"))) {
      const loose = size(path.join(root, ".git", "objects")) - size(path.join(root, ".git", "objects", "pack"));
      if (loose > 1e6) { items.push({ root, what: "git loose objects (packed, nothing lost)", bytes: loose }); if (!dry) spawnSync("git", ["-C", root, "gc", "-q"]); }
    }
  }
  for (const d of reportDirs.filter((x) => fs.existsSync(x))) {
    const r = slimLogs(path.join(d, "assets", "studio"), dry);
    if (r.n) items.push({ root: d, what: `screenshots inside ${r.n} job logs (the text and cost lines stay)`, bytes: r.before - r.after });
    const bin = path.join(d, "assets", "deletable");
    for (const n of fs.existsSync(bin) ? fs.readdirSync(bin) : []) {
      items.push({ root: d, what: `assets\\deletable\\${n}`, bytes: size(path.join(bin, n)) });
      if (!dry) fs.rmSync(path.join(bin, n), { recursive: true, force: true });
    }
  }
  const old = fs.readdirSync(os.tmpdir()).filter((n) => TEST.test(n)).map((n) => path.join(os.tmpdir(), n)).filter((p) => { try { return Date.now() - fs.statSync(p).mtimeMs > DAY; } catch { return false; } });
  if (old.length) { items.push({ root: os.tmpdir(), what: `${old.length} old Studio test folders`, bytes: old.reduce((t, p) => t + size(p), 0) }); if (!dry) old.forEach((p) => fs.rmSync(p, { recursive: true, force: true })); }
  return { items, bytes: items.reduce((t, i) => t + i.bytes, 0), done: !dry };
}
const ROOTS = [require("path").join(__dirname, "..", "..", "..")];
const mb = (b) => (b / 1e6).toFixed(b < 1e7 ? 1 : 0) + " MB";
function report(r) { return r.items.length ? r.items.map((i) => `- ${i.root}: ${i.what} (${mb(i.bytes)})`).join("\n") + `\n${r.done ? "Freed" : "Total"}: ${mb(r.bytes)}` : "Nothing to clean."; }

// node app/slim-logs.js --preview | --all      (Clean up.cmd shows the preview, asks, then runs --all)
if (require.main === module && /^--(all|preview)$/.test(process.argv[2] || "")) { console.log(report(cleanup(ROOTS, process.argv[2] === "--preview"))); return; }
if (require.main === module) {
  if (!process.argv[2] || !fs.existsSync(process.argv[2])) { console.error("usage: node app/slim-logs.js --preview | --all | <Companies folder>"); process.exit(1); }
  const r = slimLogs(path.resolve(process.argv[2]));
  console.log(`slimmed ${r.n} logs: ${(r.before / 1e6).toFixed(0)} MB -> ${(r.after / 1e6).toFixed(0)} MB`);
}

module.exports = { slimLine, slimLogs, scratchImages, flush, cleanup, report, ROOTS, DAY };
