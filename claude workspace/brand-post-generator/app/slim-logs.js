// Job logs (log*.jsonl) carried every browser screenshot twice as base64 (~1.5 GB per copy). Nothing reads
// them back: only the text and the cost line ("type":"result") matter. slimLine() drops the screenshots;
// server.js uses it while writing logs and runs flush() at start-up and once a day.
//   node app/slim-logs.js <Companies folder>     (one-off slim of any Companies folder)
// flush() never touches posts or job text files; its tidyJobs() pass empties finished jobs of images (see tidyJob).
const fs = require("fs");
const os = require("os");
const path = require("path");

// Every Studio test makes its temp folder as bps-<name>-: one rule covers tests added later.
const TEST = /^bps-/;
const BIG = 20000; // screenshots are 100 KB+; ordinary text and tool output stay below this
const DAY = 24 * 3600e3;
// Aashish's bin (assets\deletable): what the clean moves there gets the move time and waits BIN_WAIT before a clean
// deletes it, even when Clean now runs twice (Aashish, 2026-12-10). Files he puts there himself keep their own date.
const BIN_WAIT = 6 * DAY;
function toBin(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(from, to);
  const now = new Date(), stamp = (p) => { if (fs.statSync(p).isDirectory()) for (const n of fs.readdirSync(p)) stamp(path.join(p, n)); fs.utimesSync(p, now, now); };
  stamp(to);
}
// Empties a bin: files at least BIN_WAIT old go (an empty folder too); newer ones wait for a later clean.
function emptyBin(bin, root, items, dry) {
  for (const n of fs.existsSync(bin) ? fs.readdirSync(bin) : []) {
    const top = path.join(bin, n), old = []; let files = 0;
    const walk = (p) => { const st = fs.statSync(p); if (st.isDirectory()) fs.readdirSync(p).forEach((x) => walk(path.join(p, x))); else { files++; if (Date.now() - st.mtimeMs >= BIN_WAIT) old.push([p, st.size]); } };
    walk(top);
    if (files && !old.length) continue;
    items.push({ root, what: `assets\\deletable\\${n}${old.length < files ? ` (${old.length} of ${files} files; the rest are under 6 days in the bin)` : ""}`, bytes: old.reduce((t, [, b]) => t + b, 0) });
    if (dry) continue;
    for (const [p] of old) fs.rmSync(p, { force: true });
    if (fs.existsSync(top) && fs.statSync(top).isDirectory()) { dropEmpty(top); if (!fs.readdirSync(top).length) fs.rmdirSync(top); }
  }
}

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
  const r = slimLogs(companies), tj = tidyJobs(path.dirname(companies));
  if (tj.n) console.log(`flush: tidied ${tj.jobs} finished jobs (${tj.n} images, ${(tj.bytes / 1e6).toFixed(0)} MB)`);
  const tl = trimLogs(path.dirname(companies));
  if (tl.n) console.log(`flush: trimmed ${tl.n} week-old job logs to their cost lines (${(tl.bytes / 1e6).toFixed(0)} MB)`);
  let tests = 0;
  for (const name of fs.readdirSync(os.tmpdir())) {
    if (!TEST.test(name)) continue;
    const p = path.join(os.tmpdir(), name);
    try { if (Date.now() - fs.statSync(p).mtimeMs > DAY) { fs.rmSync(p, { recursive: true, force: true }); tests++; } } catch {}
  }
  const wn = trimNotes(path.join(path.dirname(companies), ".claude", "docs", "work-notes.md"));
  if (wn) console.log(`flush: removed ${wn} work-notes lines older than the Weekly page shows`);
  if (r.n || tests) console.log(`flush: slimmed ${r.n} logs (${(r.before / 1e6).toFixed(0)} -> ${(r.after / 1e6).toFixed(0)} MB), removed ${tests} old test folders`);
  return r;
}

// work-notes.md (Weekly page "Add work"): the page shows 12 weeks, so dated lines older than 13 weeks are never used.
// The header and any other lines stay. Returns how many lines went.
function trimNotes(file, now = Date.now()) {
  let t; try { t = fs.readFileSync(file, "utf8"); } catch { return 0; }
  const cut = new Date(now - 13 * 7 * DAY).toLocaleDateString("en-CA"), lines = t.split("\n");
  const keep = lines.filter((l) => { const m = /^- (\d{4}-\d{2}-\d{2}) \|/.exec(l); return !m || m[1] >= cut; });
  if (keep.length !== lines.length) fs.writeFileSync(file, keep.join("\n"));
  return lines.length - keep.length;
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

// Images of finished jobs whose posts are all gone from posts\ (Aashish deleted them, 2026-12-04: "only keep what is
// essential"). A job still counts while any post it made is in the company's posts\ (or thumbnails\) folder.
// Images are moved to assets\deletable\dead-jobs\<job>\ (cleaned on the next run); job.json, brief, plan and log stay.
// Also on in the teammates' copy (Aashish, 2026-12-07: jobs are temporary on every PC).
const DEAD_JOBS = true;
const IMG = /\.(png|jpe?g|webp)$/i;
const HOME = fs.realpathSync(path.resolve(__dirname, "..", "..", "..")); // the project root this code belongs to
function deadJobImages(root, dry) {
  const out = { n: 0, bytes: 0, jobs: 0 }, comp = path.join(root, "Companies");
  const dirs = (p) => { try { return fs.readdirSync(p, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(p, e.name)); } catch { return []; } };
  if (!DEAD_JOBS) return out;
  const dead = [], kept = [];
  for (const co of dirs(comp)) {
    const posts = {}; // size -> files, to spot a post that was only renamed
    for (const lib of ["posts", "thumbnails"]) for (const f of fs.existsSync(path.join(co, lib)) ? fs.readdirSync(path.join(co, lib)) : []) {
      const p = path.join(co, lib, f), st = fs.statSync(p);
      if (st.isFile()) (posts[st.size] ||= []).push(p);
    }
    const renamed = (p) => (posts[fs.statSync(p).size] || []).some((q) => fs.readFileSync(q).equals(fs.readFileSync(p)));
    for (const job of dirs(path.join(co, "essentials"))) {
      let text, j; try { text = fs.readFileSync(path.join(job, "job.json"), "utf8"); j = JSON.parse(text); } catch { continue; }
      const imgs = fs.readdirSync(job).filter((f) => IMG.test(f) && f !== "font-sample.png" && fs.statSync(path.join(job, f)).isFile());
      const results = imgs.filter((f) => /^result-\d+\./.test(f)), names = Object.values(j.posts || {});
      const gone = ["done", "failed", "cancelled"].includes(j.status) && j.lib !== "report" && Date.now() - Date.parse(j.finished || j.created) >= DAY
        && !names.some((f) => fs.existsSync(path.join(co, j.lib || "posts", f)))
        && (names.length || !results.length) // results that never reached posts weren't deleted by him
        && !results.some((f) => renamed(path.join(job, f)));
      if (gone) dead.push({ job, imgs }); else kept.push(text);
    }
  }
  const used = kept.join("\n"); // a kept change job may still need the images of the job it was built from
  for (const { job, imgs } of dead) {
    if (!imgs.length || used.includes(path.basename(job))) continue;
    out.jobs++;
    for (const f of imgs) {
      out.n++; out.bytes += fs.statSync(path.join(job, f)).size;
      if (dry) continue;
      const to = path.join(root, "assets", "deletable", "dead-jobs", path.basename(job));
      toBin(path.join(job, f), path.join(to, f));
    }
  }
  return out;
}
// A job is temporary (Aashish, 2026-12-07): once its session has ended, the posts live in posts\ and the job keeps text
// only (job.json, prompts, plan, logs) for Stats, learning and its card; Studio shows and changes the posts\ copy.
// Kept: the inputs he gave (job.images: the card, Reuse and Retry use them), images attached to notes (flag-*), and a
// result that never reached posts\ (the only copy). Deleted: a result that is byte for byte its post. Moved to <root>\assets\deletable\dead-jobs\<job>\: everything else (ChatGPT originals, versions he
// deleted from posts\, font sample, scratch). Runs when the session ends (server.js) and for older jobs in flush().
function tidyJob(dir, j, postsDir, root, dry) {
  const out = { n: 0, bytes: 0 };
  if (!DEAD_JOBS || j.status !== "done" || j.lib === "report") return out;
  const keep = new Set((j.images || []).map((im) => im.file));
  for (const f of fs.readdirSync(dir)) {
    if (!IMG.test(f) || keep.has(f) || /^flag-/.test(f)) continue;
    const p = path.join(dir, f), st = fs.statSync(p);
    if (!st.isFile()) continue;
    let same = false;
    const pm = /^(?:result|export)-(\d+)\./.exec(f); // export-N: the JPG/WebP the post was made as (server.js publishPosts)
    if (pm) {
      const key = `result-${pm[1]}.png`, post = j.posts?.[key] && path.join(postsDir, j.posts[key]);
      if (!post) continue; // never reached posts\
      // differs: a thumbnail's post is a JPG made from it, so it goes to the bin, not deleted
      if (fs.existsSync(post)) same = fs.statSync(post).size === st.size && fs.readFileSync(post).equals(fs.readFileSync(p));
    }
    out.n++; out.bytes += st.size;
    if (dry) continue;
    if (same) { fs.rmSync(p); continue; }
    const to = path.join(root, "assets", "deletable", "dead-jobs", path.basename(dir));
    toBin(p, path.join(to, f));
  }
  return out;
}
// Job logs older than a week keep only their "type":"result" lines (Aashish, 2026-12-07): those hold the cost, tokens
// and time that Stats reads (stats.js readUsage); the rest of the transcript only helps to debug a recent job.
const WEEK = 7 * DAY;
function trimLogs(root, dry) {
  const out = { n: 0, bytes: 0 }, comp = path.join(root, "Companies");
  const dirs = (p) => { try { return fs.readdirSync(p, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(p, e.name)); } catch { return []; } };
  const logDirs = [...dirs(comp).flatMap((co) => dirs(path.join(co, "essentials"))), ...dirs(path.join(root, ASSIST, "threads"))]; // + assistant threads
  for (const job of logDirs) for (const f of fs.readdirSync(job)) {
    if (!/^log.*\.jsonl$/.test(f)) continue;
    const p = path.join(job, f), st = fs.statSync(p);
    if (Date.now() - st.mtimeMs < WEEK) continue;
    const text = fs.readFileSync(p, "utf8");
    const kept = text.split(/\r?\n/).filter((l) => l.includes('"type":"result"')).join("\n");
    const slim = kept && kept + "\n";
    if (slim.length >= text.length) continue;
    out.n++; out.bytes += text.length - slim.length;
    if (!dry) { fs.writeFileSync(p, slim); fs.utimesSync(p, st.atime, st.mtime); } // keep its date: Stats and the next run see the same age
  }
  return out;
}
// tidyJob for every finished job under <root>\Companies whose session has ended (no openUntil; a day old if one was left behind).
function tidyJobs(root, dry) {
  const out = { n: 0, bytes: 0, jobs: 0 }, comp = path.join(root, "Companies");
  const dirs = (p) => { try { return fs.readdirSync(p, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(p, e.name)); } catch { return []; } };
  for (const co of dirs(comp)) for (const job of dirs(path.join(co, "essentials"))) {
    let j; try { j = JSON.parse(fs.readFileSync(path.join(job, "job.json"), "utf8")); } catch { continue; }
    if (j.openUntil && Date.now() - Date.parse(j.finished || j.created) < DAY) continue; // its session may still be open
    const r = tidyJob(job, j, path.join(co, j.lib || "posts"), root, dry);
    if (r.n) { out.jobs++; out.n += r.n; out.bytes += r.bytes; }
  }
  return out;
}
// Health check (Aashish, 2026-12-10): every kind of file the Studio keeps is listed here. Anything else is moved to
// assets\deletable\unknown\ (kept 6 days): agent scratch in finished jobs (helper scripts, fonts, temp
// folders) and stray files in a company folder. A new feature that saves a new kind of file MUST add it here:
// test/clean-known-test.js fails until it does. Paths are relative, with "/".
const JOB_KNOWN = /^(job\.json|log[^/]*\.jsonl|progress\.txt|prompt[^/]*\.txt|result\.json|chat-\d+\.txt|handoff-\d+\.txt|models\.json|[^/]+-brief\.md|blog\.md|plan\.md|route\.txt|local-error\.json|check\.json|checked\.txt|flags\/flag-[^/]+|inbox\/msg-[^/]+|[^/]+\.(png|jpe?g|webp))$/i;
const CO_KNOWN = /^(CLAUDE\.md|\.claude\/.+|lessons\/.+|docs\/.+|posts\/.+|thumbnails\/.+|essentials\/.+|uploaded\.json|weeks\.json)$/;
// In-app assistant (app/assistant.js, server.js, browser-lock.js), relative to its folder. browser.lock and
// browser-wait.txt are live while a turn runs: known, so a Clean never moves them. push.json = phone alert keys + devices.
const ASSIST_KNOWN = /^(threads\/t-[^/]+\/(thread\.json|messages\.jsonl|log-\d+\.jsonl|models\.json|progress\.txt|handoff-\d+\.txt|browser-wait\.txt|uploads\/.+|approvals\/approval-\d+\.json)|assets\/.+|browser\.lock|push\.json)$/;
const ASSIST = path.join("claude workspace", "brand-post-generator", "assistant"); // under the project root
// The threads under <root>\...\assistant\threads that no turn is using (a readable thread.json, status not "running").
const idleThreads = (root) => subdirs(path.join(root, ASSIST, "threads")).filter((d) => {
  try { return JSON.parse(fs.readFileSync(path.join(d, "thread.json"), "utf8")).status !== "running"; } catch { return false; }
});
const subdirs = (p) => { try { return fs.readdirSync(p, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(p, e.name)); } catch { return []; } };
const filesIn = (d, rel = "") => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? filesIn(path.join(d, e.name), rel + e.name + "/") : [rel + e.name]);
const dropEmpty = (d) => { for (const s of subdirs(d)) { dropEmpty(s); if (!fs.readdirSync(s).length) fs.rmdirSync(s); } };
function health(root, dry) {
  const out = { n: 0, bytes: 0, broken: [] }, bin = path.join(root, "assets", "deletable", "unknown");
  const move = (from, to) => { out.n++; out.bytes += fs.statSync(from).size; if (!dry) toBin(from, to); };
  for (const co of subdirs(path.join(root, "Companies"))) {
    const name = path.basename(co);
    for (const rel of filesIn(co)) if (!CO_KNOWN.test(rel)) move(path.join(co, rel), path.join(bin, name, rel));
    for (const job of subdirs(path.join(co, "essentials"))) {
      const jf = path.join(job, "job.json");
      if (!fs.existsSync(jf)) continue; // a /brand-post skill job, not the Studio's: left as it is
      let j; try { j = JSON.parse(fs.readFileSync(jf, "utf8")); } catch { out.broken.push(path.relative(root, job)); continue; } // never moved: Aashish looks
      if (!["done", "failed", "cancelled"].includes(j.status) || Date.now() - Date.parse(j.finished || j.created) < DAY) continue; // running or just ended
      let moved = false;
      for (const rel of filesIn(job)) if (!JOB_KNOWN.test(rel)) { move(path.join(job, rel), path.join(bin, name, path.basename(job), rel)); moved = true; }
      if (moved && !dry) dropEmpty(job);
    }
  }
  // The assistant folder: threads with a turn on (or not made yet) are never touched, like running jobs.
  const as = path.join(root, ASSIST), idle = new Set(idleThreads(root).map((d) => path.basename(d)));
  for (const rel of fs.existsSync(as) ? filesIn(as) : []) {
    const t = /^threads\/([^/]+)\//.exec(rel);
    if ((t && !idle.has(t[1])) || ASSIST_KNOWN.test(rel)) continue;
    move(path.join(as, rel), path.join(bin, "assistant", rel));
  }
  if (!dry) for (const id of idle) dropEmpty(path.join(as, "threads", id));
  return out;
}

// The full clean-up, for the project root (D:\Aashish-things). dry = preview: says what would go,
// changes nothing. Used by Clean up.cmd, Studio's Monday prompt (/api/cleanup) and the /clean skill.
// It removes only: screenshots inside job logs, everything in assets\deletable (Aashish's bin), test-run
// folders older than a day, git's loose leftovers, day-old SCRATCH images in job folders, the images of jobs whose posts are all deleted
// (deadJobImages), and every other image of finished jobs except their inputs (tidyJobs). Posts and every job text file stay.
// reportDirs: the report projects (app/reports.js): their Studio job logs (assets\studio) are slimmed and their
// assets\deletable\ emptied too. Their .claude\work\ is never touched.
function cleanup(roots, dry, reportDirs = require("./reports").REPORTS.map((r) => r.dir), share = "") { // share: the teammates' build folder; only the real Studio passes it (never tests)
  const { spawnSync } = require("child_process");
  const size = (p) => { try { const s = fs.statSync(p); return s.isDirectory() ? fs.readdirSync(p).reduce((t, n) => t + size(path.join(p, n)), 0) : s.size; } catch { return 0; } };
  const items = [];
  for (const root of roots.filter((r) => fs.existsSync(r))) {
    const r = slimLogs(path.join(root, "Companies"), dry);
    if (r.n) items.push({ root, what: `screenshots inside ${r.n} job logs (the text and cost lines stay)`, bytes: r.before - r.after });
    const sc = scratchImages(root, dry);
    if (sc.n) items.push({ root, what: `${sc.n} scratch images inside finished job folders (wiped/crop/zoom/preview copies)`, bytes: sc.bytes });
    const bin = path.join(root, "assets", "deletable");
    emptyBin(bin, root, items, dry);
    const hc = health(root, dry);
    if (hc.n) items.push({ root, what: `${hc.n} files with no clean rule (agent scratch, stray files; moved to assets\\deletable\\unknown, kept 6 days)`, bytes: hc.bytes });
    for (const b of hc.broken) items.push({ root, what: `${b}: its job.json cannot be read (left as it is; please look)`, bytes: 0 });
    const dj = deadJobImages(root, dry);
    if (dj.n) items.push({ root, what: `${dj.n} images of ${dj.jobs} old jobs whose posts you deleted (moved to assets\\deletable, kept 6 days)`, bytes: dj.bytes });
    const tj = tidyJobs(root, dry);
    if (tj.n) items.push({ root, what: `${tj.n} job images of ${tj.jobs} finished jobs: copies of posts, ChatGPT originals, deleted versions (copies deleted, the rest moved to assets\\deletable)`, bytes: tj.bytes });
    const tl = trimLogs(root, dry);
    if (tl.n) items.push({ root, what: `${tl.n} job logs older than a week, cut to their cost lines (Stats keeps every number)`, bytes: tl.bytes });
    if (fs.existsSync(path.join(root, ".git"))) {
      const loose = size(path.join(root, ".git", "objects")) - size(path.join(root, ".git", "objects", "pack"));
      if (loose > 1e6) { items.push({ root, what: "git loose objects (packed, nothing lost)", bytes: loose }); if (!dry) spawnSync("git", ["-C", root, "gc", "-q"]); }
    }
  }
  for (const d of reportDirs.filter((x) => fs.existsSync(x))) {
    const r = slimLogs(path.join(d, "assets", "studio"), dry);
    if (r.n) items.push({ root: d, what: `screenshots inside ${r.n} job logs (the text and cost lines stay)`, bytes: r.before - r.after });
    const bin = path.join(d, "assets", "deletable");
    emptyBin(bin, d, items, dry);
  }
  // The teammates' build folder (only on Aashish's PC): its bin, and installer copies older than the newest folder/zip.
  // Each copy holds his .env keys, so old ones should not stay around. Moved first, deleted at the next clean.
  if (share && fs.existsSync(share)) {
    const bin = path.join(share, "assets", "deletable");
    emptyBin(bin, share, items, dry);
    const newest = (p) => { const s = fs.statSync(p); return s.isDirectory() ? fs.readdirSync(p).reduce((t, n) => Math.max(t, newest(path.join(p, n))), 0) : s.mtimeMs; };
    for (const zip of [false, true]) {
      const all = fs.readdirSync(share).filter((n) => /^Aashish-things installer/.test(n) && n.endsWith(".zip") === zip)
        .map((n) => ({ n, t: newest(path.join(share, n)) })).sort((a, b) => b.t - a.t).slice(1);
      for (const { n } of all) {
        items.push({ root: share, what: `${n} (an older installer copy; moved to assets\\deletable, kept 6 days)`, bytes: size(path.join(share, n)) });
        if (!dry) try { toBin(path.join(share, n), path.join(bin, n)); } catch {} // in use or a same name left in the bin: next clean
      }
    }
  }
  const old = fs.readdirSync(os.tmpdir()).filter((n) => TEST.test(n)).map((n) => path.join(os.tmpdir(), n)).filter((p) => { try { return Date.now() - fs.statSync(p).mtimeMs > DAY; } catch { return false; } });
  if (old.length) { items.push({ root: os.tmpdir(), what: `${old.length} old Studio test folders`, bytes: old.reduce((t, p) => t + size(p), 0) }); if (!dry) old.forEach((p) => fs.rmSync(p, { recursive: true, force: true })); }
  return { items, bytes: items.reduce((t, i) => t + i.bytes, 0), done: !dry };
}
const ROOTS = [require("path").join(__dirname, "..", "..", "..")]; // D:\Aashish-things, the only project (Aashish, 2026-12-07: the old D:\Aashish-things is not used)
const mb = (b) => (b / 1e6).toFixed(b < 1e7 ? 1 : 0) + " MB";
function report(r) { return r.items.length ? r.items.map((i) => `- ${i.root}: ${i.what} (${mb(i.bytes)})`).join("\n") + `\n${r.done ? "Freed" : "Total"}: ${mb(r.bytes)}` : "Nothing to clean."; }

// node app/slim-logs.js --preview | --all      (Clean up.cmd shows the preview, asks, then runs --all)
if (require.main === module && /^--(all|preview)$/.test(process.argv[2] || "")) { console.log(report(cleanup(ROOTS, process.argv[2] === "--preview", undefined, "D:\\Aashish-things-share"))); return; }
if (require.main === module) {
  if (!process.argv[2] || !fs.existsSync(process.argv[2])) { console.error("usage: node app/slim-logs.js --preview | --all | <Companies folder>"); process.exit(1); }
  const r = slimLogs(path.resolve(process.argv[2]));
  console.log(`slimmed ${r.n} logs: ${(r.before / 1e6).toFixed(0)} MB -> ${(r.after / 1e6).toFixed(0)} MB`);
}

module.exports = { slimLine, slimLogs, trimNotes, health, JOB_KNOWN, CO_KNOWN, ASSIST_KNOWN, scratchImages, deadJobImages, tidyJob, tidyJobs, trimLogs, flush, cleanup, report, ROOTS, DAY };
