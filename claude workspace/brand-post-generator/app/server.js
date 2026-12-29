// Brand Post Studio: a local web app for making brand posts without chatting with Claude.
// Upload images (our post with dummy text / reference / photo), add content, placement and changes; each job
// runs a background Claude Code session with the /brand-post skill (ChatGPT in Brave via Claude in Chrome).
// Storage per company: D:\Aashish-things\Companies\<Company>\posts\ holds only the finished posts (the user deletes the ones they
// don't like there, and they disappear from the app); D:\Aashish-things\Companies\<Company>\essentials\<id>\ holds each job's working
// files (inputs, raw images, results, log). The app never deletes anything.
// Run: node app/server.js  ->  http://localhost:4401
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, spawnSync, execFile } = require("child_process");
const { slimLine, flush, tidyJob, cleanup, report: cleanReport, ROOTS: CLEAN_ROOTS, DAY } = require("./slim-logs");

const PORT = Number(process.env.PORT || 4401);
const BPG = path.resolve(__dirname, "..");
const JOBS = path.resolve(process.env.BPS_HOME || path.join(BPG, "..", "..", "Companies")); // the one project folder
const NOTION_LAST = path.join(BPG, `notion-last-${PORT}.json`); // last Fetch from Notion, reused by the clock button; kept out of temp so no clean-up deletes it (git-ignored)
const UNSORTED = "_Company not found yet"; // a job sits here until its website is known, then moves to its company
const CONCURRENCY = Number(process.env.CONCURRENCY || 4); // user asked for at least 4 at once // the skill also parallelises ChatGPT tabs inside a job
// A new post runs in 3 steps: plan (copy, reference analysis, the ChatGPT prompts), run (drives ChatGPT), check. All on
// Sonnet (Aashish, 2026-12-17); report turns stay on Opus. Change requests: Photoshop step, else runner.
const MODEL = { plan: process.env.BPS_MODEL_PLAN || "sonnet", run: process.env.BPS_MODEL_RUN || "sonnet", check: process.env.BPS_MODEL_CHECK || "sonnet", report: "opus" };
const MAX_BODY = 80 * 1024 * 1024;
const ROLES = { post: "OUR POST", reference: "REFERENCE", photo: "PHOTO", part: "PART TO CHANGE" };
const TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".md": "text/markdown; charset=utf-8",
  ".wav": "audio/wav", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".ogg": "audio/ogg" };
fs.mkdirSync(JOBS, { recursive: true });

// The desktop app keeps Claude Code in versioned folders; use the newest one (or CLAUDE_BIN).
function claudeBin() {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  const base = path.join(os.homedir(), "AppData", "Roaming", "Claude", "claude-code");
  const found = [], folders = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name); } catch { return []; } };
  for (const v of folders(base)) // folders only: the app also keeps files here (predownload-version, 2026-12-23)
    for (const h of folders(path.join(base, v))) {
      const exe = path.join(base, v, h, "claude.exe");
      if (fs.existsSync(exe)) found.push({ exe, t: fs.statSync(exe).mtimeMs });
    }
  if (!found.length) return path.join(os.homedir(), ".local", "bin", "claude.exe"); // where Setup.exe installs it
  return found.sort((a, b) => b.t - a.t)[0].exe;
}

const companyFolder = (slug) => (brands().find((b) => b.slug === slug)?.company || UNSORTED).replace(/[<>:"/\\|?*]/g, "-");
const workDir = (company) => (company === UNSORTED ? path.join(JOBS, UNSORTED) : path.join(JOBS, company, "essentials"));
// id -> folder. Jobs are found by scanning Companies\<Company>\essentials\<id>\job.json (and _Company not found yet\<id>) at start.
const dirs = new Map();
for (const c of fs.readdirSync(JOBS, { withFileTypes: true }).filter((d) => d.isDirectory()))
  for (const base of [path.join(JOBS, c.name), path.join(JOBS, c.name, "essentials")])
    for (const d of fs.existsSync(base) ? fs.readdirSync(base, { withFileTypes: true }) : [])
      if (d.isDirectory() && fs.existsSync(path.join(base, d.name, "job.json"))) dirs.set(d.name, path.join(base, d.name));
// Monthly reports (app/reports.js, lib "report"): every file stays in the report's project, the job folders too
// (Aashish: mandatory): <dir>\assets\studio\<id>. A test studio (BPS_HOME) gets its own folders (reports.js).
const { REPORTS, report: reportOf, editions } = require("./reports");
let inFlight = 0; const done1 = () => { inFlight--; }; // Drive calls and weekly emails in progress (auto-reload waits for them)
const { parseOutput, isDefault, nearestShape, postName, readOutputText, COUNT_DEFAULT, parseCount, parseTemp } = require("./output-size");
const drive = require("./drive-upload"); let driveQueue = Promise.resolve(); // Drive calls never overlap (one posts folder per week)
const weekly = null, weeklyCache = new Map(); // week -> { at, value }; Drive is read again after 2 min or on Refresh
// The Studio page's own origin: this PC, or a phone address (STUDIO_PHONE_ORIGIN in <project>\.env,
// e.g. https://pc.tail1234.ts.net). Read per request so a new .env line works without a restart.
const phoneOrigin = () => { if (process.env.STUDIO_PHONE_ORIGIN) return process.env.STUDIO_PHONE_ORIGIN; try { return (/^STUDIO_PHONE_ORIGIN=(.*)$/m.exec(fs.readFileSync(path.join(__dirname, "..", "..", "..", ".env"), "utf8")) || [])[1]?.trim().replace(/\/$/, "") || null; } catch { return null; } };
const studioOrigin = (o) => /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(o || "") || (!!o && o === phoneOrigin());
const WORK_NOTES = process.env.BPS_HOME ? path.join(process.env.BPS_HOME, "work-notes.md") : path.join(BPG, "..", "..", ".claude", "docs", "work-notes.md");
function weeklyReport(root, day, force) {
  const key = weekly.weekOf(day).key, hit = weeklyCache.get(key);
  if (!force && hit && Date.now() - hit.at < 120000) return hit.value;
  const value = weekly.report({ root, week: day, cos: brands().map((b) => ({ slug: b.slug, company: b.company, dir: companyDir(b.slug) })),
    gws: drive.gws, notesFile: WORK_NOTES });
  weeklyCache.set(key, { at: Date.now(), value }); value.catch(() => weeklyCache.delete(key));
  return value;
}
const reportJobs = (r) => path.join(r.dir, "assets", "studio");
// Live (4400) and branch (4401) share these folders: each studio lists and runs only the report jobs it made.
for (const r of REPORTS)
  for (const d of fs.existsSync(reportJobs(r)) ? fs.readdirSync(reportJobs(r), { withFileTypes: true }) : [])
    try { if (d.isDirectory() && JSON.parse(fs.readFileSync(path.join(reportJobs(r), d.name, "job.json"), "utf8")).owner === PORT) dirs.set(d.name, path.join(reportJobs(r), d.name)); } catch {}
const jobDir = (id) => dirs.get(id) || path.join(JOBS, UNSORTED, id);
// Moves a finished job into its company's essentials folder (a move, never a delete). Windows keeps fresh files
// locked for a moment (antivirus scan), so retry for up to ~10 s.
async function fileUnder(job) {
  const want = path.join(workDir(companyFolder(job.brand)), job.id);
  if (!job.brand || job.lib === "report" || jobDir(job.id) === want) return;
  fs.mkdirSync(path.dirname(want), { recursive: true });
  for (let i = 0; ; i++) {
    try { fs.renameSync(jobDir(job.id), want); break; } catch (e) {
      if (i >= 40 || !["EPERM", "EBUSY", "EACCES"].includes(e.code)) throw e;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  dirs.set(job.id, want);
}
const FAVICONS = path.join(__dirname, "favicons");
// An icon the user picked (favicons\custom\<slug>.*) wins over the one fetched from the website.
const favicon = (slug) => {
  for (const dir of [path.join(FAVICONS, "custom"), FAVICONS]) {
    try { const f = fs.readdirSync(dir).find((x) => x.startsWith(slug + ".")); if (f) return path.join(dir, f); } catch {}
  }
  return null;
};
// The user's Delete: sends a file to the Windows Recycle Bin (restorable). Path via env, never pasted into the command.
function recycle(p) {
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:BPS_DEL, 'OnlyErrorDialogs', 'SendToRecycleBin')"],
    { env: { ...process.env, BPS_DEL: p }, windowsHide: true });
  return r.status === 0 && !fs.existsSync(p);
}
// Many files in one PowerShell (one each would take ~0.3 s apiece). The list goes through a temp file, not the
// command or env (too long for hundreds of paths). Returns how many are still there afterwards.
function recycleMany(paths) {
  if (!paths.length) return 0;
  const list = path.join(os.tmpdir(), `bps-recycle-${process.pid}-${Date.now()}.txt`);
  fs.writeFileSync(list, paths.join("\n"), "utf8");
  spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    "Add-Type -AssemblyName Microsoft.VisualBasic; Get-Content -LiteralPath $env:BPS_LIST -Encoding UTF8 | % { try { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($_, 'OnlyErrorDialogs', 'SendToRecycleBin') } catch {} }"],
    { env: { ...process.env, BPS_LIST: list }, windowsHide: true, timeout: 120000 });
  try { fs.unlinkSync(list); } catch {} // our own temp list, not a user file
  return paths.filter((p) => fs.existsSync(p)).length;
}
// Show in Explorer: opens the file's folder with the file highlighted. Explorer's own /select switch left it unselected here,
// so app/reveal.ps1 calls Windows' SHOpenFolderAndSelectItems (the path goes through the environment, never the command).
function reveal(p) {
  if (!fs.existsSync(p)) return false;
  if (process.env.BPS_OPEN_DRY) return true;
  const plain = () => spawn("explorer.exe", [`/select,"${p}"`], { windowsVerbatimArguments: true, detached: true, stdio: "ignore" }).unref(); // old way: opens the folder at least
  // Not detached: a detached PowerShell never showed the window. If it fails, errors or takes over 8 s, the old way runs.
  const c = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "reveal.ps1")],
    { env: { ...process.env, BPS_REVEAL: path.resolve(p) }, windowsHide: true, stdio: "ignore" });
  let done = false; const fall = () => { if (!done) { done = true; clearTimeout(t); plain(); } }, t = setTimeout(fall, 8000);
  c.on("error", fall); c.on("close", (code) => { if (code === 0) { done = true; clearTimeout(t); } else fall(); });
  c.unref();
  return true;
}
// Copy button: puts the file itself on the Windows clipboard (like Ctrl+C in Explorer), so it pastes with its own name.
const copyFile = (p) => new Promise((ok) => process.env.BPS_OPEN_DRY ? ok(true) : spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
  "$ErrorActionPreference = 'Stop'; Set-Clipboard -LiteralPath $env:BPS_COPY"], { env: { ...process.env, BPS_COPY: p }, windowsHide: true, stdio: "ignore" })
  .on("error", () => ok(false)).on("close", (c) => ok(c === 0)));
// First page of a PDF as a PNG, for its card in the assistant (app/pdf-page.ps1, about 2 s). The last 20 stay in memory.
const pdfPages = new Map(); // path + mtime -> Promise of a PNG Buffer, or null
function pdfPage(p) {
  const key = p + fs.statSync(p).mtimeMs; if (pdfPages.has(key)) return pdfPages.get(key);
  const r = new Promise((ok) => execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "pdf-page.ps1")],
    { env: { ...process.env, BPS_PDF: p }, windowsHide: true, timeout: 20e3, maxBuffer: 40e6 }, (err, out) => { if (err || !out) { pdfPages.delete(key); return ok(null); } ok(Buffer.from(out, "base64")); }));
  pdfPages.set(key, r); if (pdfPages.size > 20) pdfPages.delete(pdfPages.keys().next().value);
  return r;
}
// Everything in a company's posts folder, newest first, linked to its job when the studio made it.
// owners=false skips reading job.json files (the slow part) when only the file names/times are needed.
// The page asks every 3 s; with thousands of posts the listing costs ~0.5 s of blocked server, so it is kept until
// the folder changes (adding, deleting or renaming a file moves the folder's mtime). The TTL is only a safety net.
// lib: "posts" (1080x1350 posts) or "thumbnails" (blog thumbnails); both libraries work the same way.
const LIBS = ["posts", "thumbnails"];
const libDir = (slug, lib = "posts") => path.join(JOBS, companyFolder(slug), lib);
// Weeks Aashish dragged posts/thumbnails to: <Company>\weeks.json { "posts/<file>": "<that week's Monday, YYYY-MM-DD>" }.
// Anything not in it shows in its job's Notion week, else in the week it was made (the page works that out).
const WEEK = /^\d{4}-\d\d-\d\d$/;
const weeksFile = (slug) => path.join(JOBS, companyFolder(slug), "weeks.json");
const readWeeks = (slug) => fs.existsSync(weeksFile(slug)) ? JSON.parse(fs.readFileSync(weeksFile(slug), "utf8")) : {}; // throws on a broken file, so it's never overwritten
function setWeek(slug, lib, file, week) {
  const w = readWeeks(slug), k = lib + "/" + file;
  if (w[k] === week) return;
  if (week) w[k] = week; else delete w[k];
  fs.writeFileSync(weeksFile(slug), JSON.stringify(w, null, 2));
  for (const o of [true, false]) folderCache.delete(slug + o + lib);
}
// Posts the Studio published to Drive: { "<lib>/<file>": { week, id } }. The card's button reads "Published";
// Unpublish trashes that Drive file (by id) and drops the entry.
const uploadedFile = (slug) => path.join(JOBS, companyFolder(slug), "uploaded.json");
const readUploaded = (slug) => fs.existsSync(uploadedFile(slug)) ? JSON.parse(fs.readFileSync(uploadedFile(slug), "utf8")) : {}; // throws on a broken file, so it's never overwritten
function setUploaded(slug, lib, entries) { // entries: { <file>: {week, id} | null }
  const u = readUploaded(slug), before = JSON.stringify(u);
  for (const [f, v] of Object.entries(entries)) { if (v) u[lib + "/" + f] = v; else delete u[lib + "/" + f]; }
  if (JSON.stringify(u) === before) return; // nothing changed: no file write (deletes call this for every post)
  fs.writeFileSync(uploadedFile(slug), JSON.stringify(u, null, 2));
  for (const o of [true, false]) folderCache.delete(slug + o + lib);
}
const folderCache = new Map();
function folderPosts(slug, owners = true, lib = "posts") {
  const dir = libDir(slug, lib);
  if (!brands().some((b) => b.slug === slug)) return [];
  let mtime; try { mtime = fs.statSync(dir).mtimeMs; } catch { return []; }
  const key = slug + owners + lib, hit = folderCache.get(key);
  if (hit && hit.mtime === mtime && Date.now() - hit.at < 30000) return hit.list;
  const list = listFolder(slug, dir, owners, lib);
  folderCache.set(key, { mtime, at: Date.now(), list });
  return list;
}
function listFolder(slug, dir, owners, lib) {
  const owner = {}, mine = path.join(JOBS, companyFolder(slug)) + path.sep; // only this company's jobs can own its posts
  if (owners) for (const [id, d] of dirs) { if (d.startsWith(mine)) try { const j = readJob(id); if ((j.lib || "posts") === lib) for (const [f, name] of Object.entries(j.posts || {})) owner[name] = { job: id, result: f, week: j.week }; } catch {} }
  let weeks = {}, up = {}; try { weeks = readWeeks(slug); } catch {} try { up = readUploaded(slug); } catch {}
  const fin = learn.finalizedSet(path.join(JOBS, companyFolder(slug))), dis = learn.dislikedSet(path.join(JOBS, companyFolder(slug)));
  return fs.readdirSync(dir).filter((f) => /\.(png|jpe?g|webp)$/i.test(f))
    .map((f) => { const st = fs.statSync(path.join(dir, f)); return { file: f, time: st.mtimeMs, size: st.size, finalized: fin.has(f), disliked: dis.has(f), ...owner[f], ...(weeks[lib + "/" + f] && { week: weeks[lib + "/" + f] }), ...(up[lib + "/" + f] && { uploaded: up[lib + "/" + f].week }) }; }).sort((a, b) => b.time - a.time);
}
// Copies each finished post into Companies\<Company>\posts\ with a readable name, e.g. infox-20261023-155809-v1.png.
// Thumbnails go to <Company>\thumbnails\ named by the blog: <slug>-v1.jpg (all JPG, max 350 KB); the Finalized one becomes <slug>.jpg.
const postsDir = (job) => libDir(job.brand, job.lib || "posts");
// A result's file: the job's own copy, else its post in posts\ (tidyJob removes the job copy once the session ends).
// parent.dir: a change started from a posts folder, where f is the post itself.
function resultFile(job, f) {
  const own = path.join(job.dir || jobDir(job.id), f);
  return job.dir || fs.existsSync(own) || !job.posts?.[f] ? own : path.join(postsDir(job), job.posts[f]);
}
const blogSlug = (job) => String(job.blogSlug || "").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/-{2,}/g, "-").replace(/^-|-$/g, "") || `${job.brand}-blog-${job.id.slice(0, 8)}`;
// JPG through ffmpeg (already used for previews); if it can't convert, the PNG is kept as is.
const MAX_THUMB = 350 * 1000; // blog images: 350 KB at most, ~300 KB is fine (Aashish, 2026-11-30)
function copyAs(from, to) {
  if (to.endsWith(".png") || path.extname(from).toLowerCase() === path.extname(to).toLowerCase()) return fs.copyFileSync(from, to), to; // same type: a plain copy (a post's export too)
  // Best JPEG quality that fits MAX_THUMB, by binary search over ffmpeg's -q:v 2 (best) .. 31: at most 5 encodes.
  const enc = (q) => spawnSync(process.env.FFMPEG || "ffmpeg", ["-v", "error", "-y", "-i", from, "-q:v", String(q), to], { windowsHide: true }).status === 0 && fs.existsSync(to) ? fs.statSync(to).size : -1;
  let lo = 2, hi = 31, fit = 0, last = 0, ok = true;
  while (lo <= hi) {
    const q = (lo + hi) >> 1, n = enc(q); last = q;
    if (n < 0) { ok = false; break; }
    if (n <= MAX_THUMB) { fit = q; hi = q - 1; } else lo = q + 1;
  }
  if (ok && last !== (fit || 31)) ok = enc(fit || 31) >= 0; // nothing fits: the smallest one (q 31)
  const r = { status: ok ? 0 : 1 };
  if (r.status === 0 && fs.existsSync(to)) return to;
  try { fs.unlinkSync(to); } catch {} // half-written output of our own failed conversion
  const png = to.replace(/\.jpg$/, ".png"); fs.copyFileSync(from, png); return png;
}
function publishPosts(job) {
  if (!job.brand) return;
  fs.mkdirSync(postsDir(job), { recursive: true });
  const prev = job.posts || {};
  job.posts = {};
  job.results.forEach((f, i) => {
    const thumbs = job.lib === "thumbnails", changed = job.kind === "change" ? "-changed" : "";
    // A post made as JPG/WebP (Output chip) is published as that file; the PNG master stays in the job and is tidied away.
    const fmt = !thumbs && job.output && job.output.format !== "png" ? job.output.format : null, exp = fmt && path.join(jobDir(job.id), f.replace(/^result-/, "export-").replace(/\.png$/, "." + fmt));
    // an export older than its result is stale (the version was redone and not exported again): publish the PNG
    const useExp = !!exp && fs.existsSync(exp) && (!fs.existsSync(path.join(jobDir(job.id), f)) || fs.statSync(exp).mtimeMs >= fs.statSync(path.join(jobDir(job.id), f)).mtimeMs);
    const stem = `${job.brand}-${job.id.slice(0, 8)}-${job.id.slice(8, 14)}`, end = `${changed}-v${i + 1}.${useExp ? fmt : "png"}`;
    const fresh = fs.existsSync(path.join(postsDir(job), stem + end)) ? `${stem}-${job.id.slice(-4)}${end}` : stem + end; // taken: another job started in the same second
    let name = thumbs ? prev[f] || `${blogSlug(job)}${changed}-v${i + 1}.jpg` : postName(prev[f], fresh, useExp ? fmt : "png");
    const to = path.join(postsDir(job), name);
    const from = useExp ? exp : path.join(jobDir(job.id), f);
    // A result redone after a flag (session still open) replaces its copy; a copy the user deleted stays deleted.
    if (fs.existsSync(to) ? fs.statSync(from).mtimeMs > fs.statSync(to).mtimeMs : !prev[f] || name !== prev[f]) name = path.basename(copyAs(from, to));
    job.posts[f] = name;
  });
}
const { identifyCompany } = require(path.join(BPG, "workflow", "identify.js"));
const voice = require("./voice");
const learn = require("./learn");
const notion = require("./notion-week");
// Company files (CLAUDE.md, lessons\) come from app/company-setup.js; agents live beside Companies\ in .claude\agents.
const AGENTS = path.join(__dirname, "instructions", "learners"); // learner instructions shipped as plain files
const companyDir = (slug) => path.join(JOBS, companyFolder(slug));
const bin = () => { try { return claudeBin(); } catch { return "claude-not-found"; } }; // the learner run logs the error
// Finalized toggle: records the mark and starts a learner run (learn / unlearn) for that post.
// The thumbnail Aashish selects (Finalized) takes the plain blog name: xyz-v2.jpg -> xyz.jpg (the other keeps -vN).
// Kept as it is when xyz.jpg already exists (another version holds the name).
// Aashish: the finalized one always drops its -vN. An earlier final that was unmarked but kept the plain name gives it
// back and goes to the next free -vN (its job and any dislike mark follow it); a name held by another final stays.
function finalName(slug, file, jobId) {
  const m = /^(.+?)(?:-changed)?-v\d+(\.\w+)$/.exec(file), dir = libDir(slug, "thumbnails"), plain = m && m[1] + m[2];
  if (!m) return file;
  if (fs.existsSync(path.join(dir, plain))) {
    const d = companyDir(slug);
    if (learn.isFinalized(d, plain)) return file;
    let k = 1; while (fs.existsSync(path.join(dir, `${m[1]}-v${k}${m[2]}`))) k++;
    const free = `${m[1]}-v${k}${m[2]}`, owner = folderPosts(slug, true, "thumbnails").find((x) => x.file === plain)?.job;
    fs.renameSync(path.join(dir, plain), path.join(dir, free));
    renameWeek(slug, plain, free);
    renamePost(owner, plain, free);
    const was = learn.setDisliked(d, { file: plain, on: false });
    if (was) learn.setDisliked(d, { file: free, on: true, lib: "thumbnails", reason: was.reason, ref: was.ref, job: owner || null });
  }
  fs.renameSync(path.join(dir, file), path.join(dir, plain));
  renameWeek(slug, file, plain);
  renamePost(jobId, file, plain);
  return plain;
}
function renameWeek(slug, from, to) { // a renamed thumbnail stays in the week it was dragged to, and keeps its Drive mark
  try { const w = readWeeks(slug)["thumbnails/" + from]; setWeek(slug, "thumbnails", from); setWeek(slug, "thumbnails", to, w); } catch (e) { console.error("weeks:", e.message); }
  try { const u = readUploaded(slug)["thumbnails/" + from]; if (u) setUploaded(slug, "thumbnails", { [from]: null, [to]: u }); } catch (e) { console.error("uploaded.json:", e.message); }
}
function renamePost(jobId, from, to) {
  if (!jobId || !dirs.has(jobId)) return;
  const job = readJob(jobId); for (const k in job.posts || {}) if (job.posts[k] === from) job.posts[k] = to; saveJob(job); viewCache.delete(jobId);
}
function finalize(slug, file, on, jobId, lib = "posts") {
  const d = companyDir(slug);
  if (!fs.existsSync(path.join(d, "lessons"))) throw Object.assign(new Error("This company has no lessons folder yet. Run app/company-setup.js."), { status: 400 });
  if (on && learn.dislikedSet(d).has(file)) dislike(slug, file, false, jobId, lib); // never both on; a broken disliked.json doesn't block Finalize
  if (on && lib === "thumbnails") file = finalName(slug, file, jobId);
  if (learn.setFinalized(d, { file, job: jobId || null, on, lib })) {
    const jd = jobId && dirs.get(jobId);
    learn.queueLearn({ companyDir: d, slug, mode: on ? "learn" : "unlearn", target: path.join(d, lib, file) + (lib === "thumbnails" ? " (a blog thumbnail)" : "") + (jd ? ` (job folder: ${jd})` : ""), agentsDir: AGENTS, claudeBin: bin() });
  }
  for (const k of [true, false]) for (const l of LIBS) folderCache.delete(slug + k + l);
  viewCache.clear();
  return { file, finalized: !!on };
}
// Dislike toggle (Aashish's thumbs-down). Every dislike becomes a corrections line and a learner run; undoing it tells
// the learner to withdraw it. No reason given = "this kind was already made, for this or another brand: never again"
// (Aashish, 2026-12-02, strict). A small copy (<20 KB) goes to lessonsdisliked so the rule outlives the post: new
// posts and thumbnails of every company are planned against these copies (dislikedRefsLine).
const DISLIKE_DEFAULT = "No reason given, which means: this kind of post was already made (for this or another of our brands). Never make this kind again.";
function dislikeRef(slug, lib, file) {
  const out = path.join(companyDir(slug), "lessons", "disliked", file.replace(/.w+$/, "") + ".jpg"), src = path.join(libDir(slug, lib), file);
  if (!fs.existsSync(src)) return null;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  for (const [w, q] of [[240, 6], [200, 10], [160, 16]]) { // smallest step that fits 20 KB
    spawnSync(process.env.FFMPEG || "ffmpeg", ["-v", "error", "-y", "-i", src, "-vf", `scale=${w}:-2`, "-q:v", String(q), out], { windowsHide: true });
    if (fs.existsSync(out) && fs.statSync(out).size <= 20480) break;
  }
  return fs.existsSync(out) ? path.relative(companyDir(slug), out) : null;
}
// Every company's disliked copies for this library, for a plan/thumbnail run (empty when there are none).
function dislikedRefsLine(lib = "posts") {
  const refs = [];
  for (const b of brands()) { const d = companyDir(b.slug); try { for (const x of JSON.parse(fs.readFileSync(path.join(d, "lessons", "disliked.json"), "utf8")))
    if ((x.lib || "posts") === lib && x.ref && fs.existsSync(path.join(d, x.ref))) refs.push(`- ${path.join(d, x.ref)} (${b.company}): ${x.reason || DISLIKE_DEFAULT}`); } catch {} }
  return refs.length ? ["", `DISLIKED (strict, Aashish): Read each small image below before you choose the design. Aashish disliked them; with no reason of its own it means that kind of ${lib === "thumbnails" ? "thumbnail" : "post"} was already made for this or another of our brands. Never make the same kind again for ANY company: not the same composition, layout, main visual idea or scene type.`, ...refs] : [];
}
function dislike(slug, file, on, jobId, lib = "posts", reason = "") {
  const d = companyDir(slug);
  if (!fs.existsSync(path.join(d, "lessons"))) throw Object.assign(new Error("This company has no lessons folder yet. Run app/company-setup.js."), { status: 400 });
  const wasFinal = on && learn.isFinalized(d, file); // throws on a broken finalized.json, before anything changes
  const ref = on ? dislikeRef(slug, lib, file) : null;
  const ch = learn.setDisliked(d, { file, job: jobId || null, on, lib, reason: String(reason || "").trim().slice(0, 1000) || DISLIKE_DEFAULT, ...(ref ? { ref } : {}) }); // throws on a broken disliked.json
  if (!on && ch?.ref) try { fs.rmSync(path.join(d, ch.ref)); } catch {} // undone: its small copy goes too (a derived copy, not a post)
  if (wasFinal) finalize(slug, file, false, jobId, lib);
  const t = lib === "thumbnails" ? "thumbnail " : "";
  if (ch && ch.reason && learn.logCorrection(d, { job: jobId || "-", kind: t + (on ? "dislike" : "undo dislike"), target: file, text: ch.reason + (ch.ref ? ` (small copy: ${ch.ref})` : "") }))
    learn.queueLearn({ companyDir: d, slug, mode: "corrections", target: "-", agentsDir: AGENTS, claudeBin: bin() });
  for (const k of [true, false]) for (const l of LIBS) folderCache.delete(slug + k + l);
  viewCache.clear();
  return { file, disliked: !!on };
}
// Called on nearly every request (companyFolder uses it), so the 11 kit files are re-read at most every 5 s.
let brandsCache = { at: 0, list: [] };
const brands = () => Date.now() - brandsCache.at < 5000 ? brandsCache.list : (brandsCache = { at: Date.now(), list: readBrands() }).list;
const readBrands = () => fs.readdirSync(path.join(BPG, "brand-kits")).filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(fs.readFileSync(path.join(BPG, "brand-kits", f), "utf8")))
  .map((k) => ({ slug: k.slug, company: k.company, website: k.website, domains: k.identify.domains, name_aliases: k.identify.name_aliases || [] })).sort((a, b) => a.company.localeCompare(b.company));
const readJob = (id) => migrate(JSON.parse(fs.readFileSync(path.join(jobDir(id), "job.json"), "utf8")));
const saveJob = (job) => fs.writeFileSync(path.join(jobDir(job.id), "job.json"), JSON.stringify(job, null, 2));
for (const b of brands()) for (const sub of ["essentials", ...LIBS]) fs.mkdirSync(path.join(JOBS, companyFolder(b.slug), sub), { recursive: true });
const newId = () => new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14) + "-" + Math.random().toString(36).slice(2, 6);

// A job made before the report chat (lib "pulse") reads as a report job with its history as the chat. Saved as such
// on its next save; the file on disk stays as it is until then.
function migrate(job) {
  if (job.lib !== "pulse") return job;
  const { pulse: pu, fixes, stage, runs, ...rest } = job;
  const chat = [...(fixes || []).map((f) => ({ who: "you", text: f.note, time: f.time })), ...(job.summary ? [{ who: "claude", text: job.summary, time: job.finished || job.created }] : [])];
  return { ...rest, lib: "report", report: "pulse", edition: pu ? { month: pu.month, year: pu.year, pdf: pu.pdf, indd: pu.indd, finals: [pu.rate, ...(pu.carousel || [])].filter(Boolean), final: !!pu.final } : null,
    chat, session: null, sessions: [], turns: runs || 0, turn: stage === "fix" && fixes?.length ? { kind: "send", text: fixes.at(-1).note } : { kind: stage === "final" ? "final" : "report", text: "" }, context: null, handoffs: 0, handoff: null };
}
const MAX_REPORT_FILE = 30 * 1024 * 1024;
// A report job: the dragged email (+ the report's optional extra files), or an edition that already exists
// (picked up, never re-run; its first message starts the session).
function createReportJob(body) {
  const r = reportOf(body.report);
  if (!r) throw Object.assign(new Error("Unknown report."), { status: 400 });
  const bad = () => Object.assign(new Error(r.drop), { status: 400 });
  const id = newId(), now = new Date().toISOString(), changes = String(body.changes || "").trim().slice(0, 4000);
  const base = { id, created: now, lib: "report", report: r.key, brand: r.brand, brandPicked: true, kind: "new", parentId: null, mode: "content", text: "", changes,
    images: [], inputs: [], results: [], chosen: [], error: null, summary: null, owner: PORT, edition: null, chat: [], session: null, sessions: [], turns: 0, turn: null, context: null, handoffs: 0, handoff: null };
  let job, files = [];
  if (body.existing) {
    const ed = editions(r.key).find((e) => e.pdf === body.existing);
    if (!ed) throw Object.assign(new Error("Unknown report."), { status: 400 });
    job = { ...base, status: "done", finished: now, edition: { ...ed }, chat: [{ who: "note", text: `Picked up the existing ${ed.month} ${ed.year} report.`, time: now }] };
  } else {
    // Validate every file before creating anything.
    files = [].concat(body.files || []).map((f) => {
      const name = String(f?.name || ""), m = /^data:[^;,]*;base64,(.*)$/.exec(f?.data || "");
      if (!(r.email.test(name) || r.extra.test(name)) || !m) throw bad();
      const bytes = Buffer.from(m[1], "base64");
      if (!bytes.length || bytes.length > MAX_REPORT_FILE) throw bad();
      return { ext: path.extname(name).slice(1).toLowerCase(), name: name.slice(0, 160), email: r.email.test(name), bytes };
    });
    if (files.filter((f) => f.email).length !== 1 || files.filter((f) => !f.email).length > r.maxExtra) throw bad();
    files.sort((a, b) => b.email - a.email); // the email is input-1
    job = { ...base, status: "queued", inputs: files.map((f, i) => ({ file: `input-${i + 1}.${f.ext}`, name: f.name })), turn: { kind: "report", text: changes },
      chat: [{ who: "you", text: changes || `Make the report from ${files[0].name}.`, time: now }] };
  }
  const dir = path.join(reportJobs(r), id);
  fs.mkdirSync(dir, { recursive: true });
  dirs.set(id, dir);
  files.forEach((f, i) => fs.writeFileSync(path.join(dir, job.inputs[i].file), f.bytes));
  saveJob(job);
  pump();
  return job;
}

// The blog's own image file named in the text (".../xyz.jpg") names the thumbnail "xyz" (Aashish, 2026-11-30).
const imageName = (text) => /([A-Za-z0-9][\w-]*)\.(?:jpe?g|png|webp)\b/i.exec(String(text || ""))?.[1] || null;
// A change may set its own output; the first value wins: the change's, else the original's, else the default. A changed size is a recompose.
// Size, format or limit typed in the text boxes (readOutputText) fills a field only when the sheet left it as it was.
function outputOf(body, parent, found = {}) {
  const ref = parseOutput(parent?.output), ui = parseOutput(parent ? body.output ?? parent.output : body.output), output = { ...ui };
  if (found.w && ui.w === ref.w && ui.h === ref.h) (output.w = found.w, output.h = found.h);
  if (found.format && ui.format === ref.format) output.format = found.format;
  if (found.maxKB && ui.maxKB === ref.maxKB) output.maxKB = found.maxKB;
  return parent && (output.w !== ref.w || output.h !== ref.h) ? { output, outputResize: true } : { output };
}
function createJob(body, parent) {
  if (!parent && body.lib === "report") return createReportJob(body);
  const id = newId();
  // Validate every image before creating anything, so a rejected upload leaves no half-made job.
  const decoded = (body.images || []).map((img, i) => {
    if (!ROLES[img.role]) throw Object.assign(new Error("Each image needs a type: post, reference, photo or part to change."), { status: 400 });
    const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(img.data || "");
    if (!m) throw Object.assign(new Error("Images must be PNG, JPG or WEBP."), { status: 400 });
    const file = `input-${i + 1}-${img.role}.${m[1] === "jpeg" ? "jpg" : m[1]}`;
    return { file, role: img.role, name: String(img.name || file).slice(0, 120), bytes: Buffer.from(m[2], "base64") };
  });
  const hasPost = decoded.some((i) => i.role === "post");
  const lib = parent ? parent.lib || "posts" : body.lib === "thumbnails" ? "thumbnails" : "posts";
  const typed = readOutputText(body, { countOnly: lib !== "posts" }); // lines in the text box that only say size/format/limit or how many
  body = { ...body, text: typed.text };
  const kind = parent ? "change" : lib === "thumbnails" ? "thumb" : "post", asked = parseCount(body.count ?? body.counts?.[kind], COUNT_DEFAULT[kind]);
  const count = !parent && typed.count && asked === COUNT_DEFAULT[kind] ? typed.count : asked; // a number picked in the sheet wins over the text
  if (!parent && lib === "thumbnails" && !String(body.text || "").trim()) throw Object.assign(new Error("Paste the blog link or the blog content."), { status: 400 });
  if (!parent && !String(body.text || "").trim() && !hasPost) throw Object.assign(new Error("Add the idea or post text (with the company website)."), { status: 400 });
  if (parent && !String(body.changes || "").trim()) throw Object.assign(new Error("Describe the changes you want."), { status: 400 });
  if (parent && !(parent.results || []).length) throw Object.assign(new Error("That job has no finished posts to change."), { status: 400 });
  const chosenBrand = parent ? parent.brand : brands().some((b) => b.slug === body.brand) ? body.brand : null;
  // Folder: the picked brand, else the website in the text; a website only in an image is found by Claude later.
  const found = identifyCompany(body.text, brands());
  // A change to a post planned for a coming week stays in that week.
  const week = WEEK.test(body.week || "") ? body.week : parent?.week > new Date().toISOString().slice(0, 10) ? parent.week : undefined;
  const dir = path.join(workDir(companyFolder(chosenBrand || (found.via === "website" ? found.slug : null))), id);
  fs.mkdirSync(dir, { recursive: true });
  dirs.set(id, dir);
  const images = decoded.map(({ bytes, ...img }) => (fs.writeFileSync(path.join(dir, img.file), bytes), img));
  const job = {
    id, created: new Date().toISOString(), status: "queued",
    kind: parent ? "change" : "new", parentId: parent ? parent.id : null,
    mode: body.mode === "idea" ? "idea" : "content",
    count, temp: parseTemp(body.temp), // how many versions, and the temperature 0..1 (how different they are)
    ...(lib === "posts" ? outputOf(body, parent, typed.found) : {}), // size, format, max file size; a change keeps the original's unless the box sets another
    text: String(body.text || "").trim(),
    changes: String(body.changes || "").trim(), images,
    // A change request works on the post the user clicked Change on, else the chosen ones, else all of them.
    baseResults: parent ? [[].concat(body.files || []).filter((f) => parent.results.includes(f)), parent.chosen || [], parent.results]
      .find((l) => l.length).map((f) => resultFile(parent, f)) : [],
    brand: chosenBrand, brandPicked: !!chosenBrand && !parent, results: [], chosen: [], error: null, summary: null, week,
    ...(lib === "thumbnails" ? { lib, blogSlug: parent?.blogSlug || imageName(body.text) } : {}),
  };
  saveJob(job);
  pump();
  return job;
}

// Points the job's session at the company's own CLAUDE.md and lessons (from app/company-setup.js).
function companyFilesLine(job) {
  const rules = "Follow its Must follow and strict rules. They never override the brand kit or strategies; if one seems to, follow the brand kit and say so in the summary.";
  const found = identifyCompany(job.text, brands()); // a website in the text names the company before the job runs
  const slug = job.brand || (found.via === "website" ? found.slug : null);
  const d = slug && companyDir(slug);
  if (d && fs.existsSync(path.join(d, "CLAUDE.md")))
    return `COMPANY FILES: before the brief, read ${path.join(d, "CLAUDE.md")} and ${path.join(d, "lessons", "lessons.md")} and the lesson files it points to for this kind of post. ${rules}`;
  return `COMPANY FILES: once you know the company, read ${path.join(JOBS, "<Company>", "CLAUDE.md")} and lessons\\lessons.md there (skip if missing). ${rules}`;
}

// One Claude account can have the extension connected on several PCs, so "any Brave" may be a teammate's screen. Only a
// browser on this PC reaches this server on localhost and reads this id (GET /api/pc).
const PC_ID = require("crypto").randomUUID();
const BROWSER_LINE = require("./updates").read().browser === "chrome" ? `BROWSER: use only the Google Chrome browser (wherever the instructions say Brave, use Chrome) on THIS PC. Never Brave, and never a browser on another PC, even if it is the only one connected (the same Claude account can be connected on a teammate's PC). Before any other browser step: call list_connected_browsers, then for each browser call select_browser with its deviceId, open a new tab, navigate to http://localhost:${PORT}/api/pc and run the javascript \`document.body.innerText.trim() === '${PC_ID}'\`; close that tab, and keep the browser where it is true. If it is true in none, do not touch ChatGPT: report the error "Chrome on this PC is not connected to the Claude extension. Open Chrome here and connect it." and stop.` : `BROWSER: use only the BRAVE browser on THIS PC. Never Google Chrome, and never a browser on another PC, even if it is the only one connected (the same Claude account can be connected on a teammate's PC). Before any other browser step: call list_connected_browsers, then for each browser call select_browser with its deviceId, open a new tab, navigate to http://localhost:${PORT}/api/pc and run the javascript \`document.body.innerText.trim() === '${PC_ID}' && typeof navigator.brave !== 'undefined'\`; close that tab, and keep the browser where it is true. If it is true in none, do not touch ChatGPT: report the error "Brave on this PC is not connected to the Claude extension. Open Brave here and connect it." and stop.`;
// Non-default size, format or max file size for a post job. Nothing is added for the default, so the prompt stays as it was.
function outputLines(job, plan, thumbs) {
  if (thumbs || job.lib === "report" || !job.output || (isDefault(job.output) && !job.outputResize)) return [];
  const { w, h, format, maxKB } = job.output, shape = nearestShape(w, h), tall = w / h > 2 || w / h < 0.5;
  const lines = ["", `OUTPUT SIZE: ${w} x ${h} px. Ignore every "1080 x 1350" and "4:5" in the skill and the brief; use this size.`,
    `- Ask ChatGPT for a ${shape} image (its nearest native shape), and plan the layout for the final ${w}:${h} ratio. Put all text, the logo and the subject inside a centred safe zone with a ${tall ? 12 : 6}% margin from every edge, so the fit to ${w} x ${h} cuts only empty background.`];
  if (job.outputResize) lines.push("- This change also changes the size. Recompose the same design (same text, logo, photo, colours and style) for the new shape in ChatGPT. Never stretch the old image and never crop it to fit.");
  if (!plan) lines.push(
    `- Run fit-post.js with --size ${w}x${h} added (the logo box px are in the ${w} x ${h} frame). If it exits with 3 (more than 15% cut off), ask ChatGPT again for a closer shape with more empty margin, then fit again.`,
    `- The result stays result-N.png at ${w} x ${h}. Then for each result run: node workflow/export-post.js "${path.join(jobDir(job.id), "result-N.png")}" ${format} ${maxKB || 0}  (writes export-N.${format}${maxKB ? `, under ${maxKB} KB` : ""}). If it says ok:false, put the reason in result.json's summary. After ANY redo of a version, run export-post.js for it again.`);
  return lines;
}
// How many versions (not the usual 3 / 2 / 1) and how different they are. Nothing is added for the defaults, so the prompt stays as it was.
function variationLines(job, thumbs) {
  if (job.lib === "report") return [];
  const change = job.kind === "change", def = change ? COUNT_DEFAULT.change : thumbs ? COUNT_DEFAULT.thumb : COUNT_DEFAULT.post;
  const n = job.count || def, ourPost = !change && !thumbs && (job.images || []).some((i) => i.role === "post"), lines = [];
  if (ourPost) lines.push("", `VERSIONS: make ${n} variation${n > 1 ? "s" : ""} of EACH "OUR POST" image (same design, a small difference each). Each variation in its own ChatGPT chat; list every file in result.json, grouped by post image.`);
  else if (n !== def) lines.push("", change
    ? `VERSIONS: make ${n} different versions of this change for each post. Save each as its own result, in order (result-1 ... result-N); a change is normally one output.`
    : `VERSIONS: ${n} variations, not ${def}. Ignore every "${def} variations" and "${def} versions" in the skill, the brief and the lines below; make ${n} (Variation 1 to ${n}), each in its own ChatGPT chat, and list all ${n} files in result.json.`);
  const t = job.temp ?? 0.5, many = n > 1;
  if (many && t >= 0.7) lines.push(`DIFFERENCE: HIGH (temperature ${t} on a scale from 0 to 1). Make every ${change ? "version" : "variation"} a completely different design: another design principle, layout, photo idea, colour emphasis and type treatment. Anyone must see at a glance that they are not the same post.`);
  if (many && t <= 0.3) lines.push(`DIFFERENCE: LOW (temperature ${t} on a scale from 0 to 1). Keep one design family: the same photo idea, layout and style. Change only a few things between ${change ? "versions" : "variations"} (for example the crop or camera angle, the headline position, a colour accent, the icon set or one background detail), so the differences are minor but clearly visible. Never make two identical.`);
  return lines;
}
function prompt(job, stage = "run") {
  const dir = jobDir(job.id), plan = stage === "plan", thumbs = job.lib === "thumbnails"; // thumbnails never get a plan run
  const lines = [
    plan ? `PLAN RUN (step 1 of 3) for a Brand Post Studio job. Read "${path.join(__dirname, "instructions", "post.md")}", then do only what this prompt says.` : `Read "${path.join(__dirname, "instructions", thumbs ? "thumbnail.md" : "post.md")}" and follow it.`,
    "",
    "AUTOMATED JOB from the Brand Post Studio app. The user is not watching this chat: never ask questions and never wait for a reply.",
    `If something blocks you (no company website found, ChatGPT not signed in, browser not connected), write ${path.join(dir, "result.json")} as {"error": "<plain explanation for the user>"} and stop.`,
    "Never change the brand rules (strategies, brand kits, logos, fonts, workflow code, the skill).",
    companyFilesLine(job),
    thumbs ? "In the company's lessons\\ folder write only thumbnail-history.json, through thumb-recipe.js record: the studio records everything else."
      : "Write nothing in the company's lessons\\ folder: the studio records changes there itself.",
  ];
  if (!plan) lines.push(
    BROWSER_LINE);
  lines.push("",
    `Job folder (inputs are here, write every output here): ${dir}`);
  if (!thumbs) lines.push(`When you run make-brief.js, add --out "${dir}" so the brief is saved in this job folder too.`);
  if (thumbs) lines.push("",
    job.kind === "change" ? "JOB TYPE: CHANGE REQUEST on these finished blog thumbnails:" : "JOB TYPE: BLOG THUMBNAILS, 2 versions (one ChatGPT chat each).",
    ...(job.kind === "change" ? [...job.baseResults.map((f) => "- " + f),
      "Upload each one to a new ChatGPT chat with the change request; keep everything else (scene, camera, light, logo). One output each."]
      : ["BLOG (a link, or the article itself):", "<<<", job.text, ">>>",
        `Save the article text as ${path.join(dir, "blog.md")} (the company learner reads it after the job).`]));
  const planFile = path.join(dir, "plan.md");
  if (job.kind !== "change" && (plan || thumbs || !fs.existsSync(planFile))) lines.push(...dislikedRefsLine(thumbs ? "thumbnails" : "posts"));
  if (!plan && fs.existsSync(planFile)) lines.push("",
    `PLAN (written by the planning session, final): ${planFile}. The company, brief, reference analysis, copy and font`,
    "sample are done: don't redo them. Paste each variation's ChatGPT prompt exactly as written, upload the files it",
    "lists, and use its logo placement and checks. The job details below are for reference.");
  // Every browser run (posts, changes, thumbnails) gets the token rules, not only runs with a plan (thumbnail jobs have none).
  if (!plan) lines.push("",
    "SAVE TOKENS: read the page with find, get_page_text or javascript; take a screenshot only to look at a received",
    "image or when a click didn't work. Start every tab first, then collect; don't poll in a loop.",
    "Every image you look at stays in this session and is paid again on every later step: Read each image file at",
    "most once (note what you saw in words), and wait with javascript (a timed check), not the computer wait action.",
    "Never cat a whole long file: read only the part you need (the company's Must follow, strict rules and the lesson file for this post type).");
  if (thumbs) { /* job type and blog are above */ } else if (job.kind === "change") {
    lines.push("", "JOB TYPE: CHANGE REQUEST on these finished posts:", ...job.baseResults.map((f) => "- " + f),
      "Apply exactly the changes below to each of them and keep everything else the same (same design, photo, copy, logo).",
      "Upload each finished post to a ChatGPT chat with the change request; then put the real logo on with fit-post.js again.",
      `Also upload the brand's font sample (node workflow/font-sample.js <slug> "${path.join(dir, "font-sample.png")}" "<the post's headline>|<subhead>|<body>") and its font files, tell ChatGPT to keep every word in that font, and check the lettering against the sample before accepting (redo only the text if it is off; after 2 failed tries, say so in the summary).`,
      "One output per finished post.");
  } else {
    lines.push("", `INPUT TYPE: ${job.mode === "idea" ? "Idea (design around it; write the copy from the brand's website, see the brief)" : "Content (exact copy)"}`);
    if (job.text) lines.push("TEXT:", "<<<", job.text, ">>>");
  }
  if (job.images.length) {
    lines.push("", "IMAGES:");
    for (const img of job.images) {
      const p = path.join(dir, img.file);
      if (thumbs && job.kind !== "change") { // a new thumbnail: every version uses the image
        if (img.role === "reference") lines.push(`- ${p}: REFERENCE for the look. Read it once and put its style (composition, camera, light, colours, mood) in words in the ChatGPT prompt of every version; it wins over the recipe values. Never copy its text, logo or brand, and never upload it to ChatGPT.`);
        if (img.role === "photo") lines.push(`- ${p}: PHOTO. The main picture of every version: upload it to each ChatGPT chat and keep its real subject as it is; make it wide 16:9 without cutting the subject. The versions differ in framing, light and surroundings only. The skill's rules for text, logo and clean, real photos still apply.`);
        continue;
      }
      if (img.role === "post") lines.push(`- ${p}: OUR POST with dummy content. Keep its design exactly (photo, layout, icons, colors, type style) and only replace the dummy text with the real copy in the same style. Not a reference. Make the number of variations given in the VERSIONS line for each post image.`);
      if (img.role === "reference") lines.push(`- ${p}: REFERENCE. Analyse it and borrow its design strategy only, in our brand. Never decides the company.`);
      if (img.role === "part") lines.push(`- ${p}: PART TO CHANGE. A screenshot showing which part of the finished ${thumbs ? "thumbnail" : "post"} the change is about (any circle, arrow or note on it only points at the spot). Find that part, describe it to ChatGPT in words, change only it and keep everything else. Never upload this screenshot to ChatGPT or use it as a photo or reference.`);
      if (img.role === "photo") lines.push(`- ${p}: PHOTO. Use it as the main visual of the post.`);
    }
  }
  if (job.changes) lines.push("", job.kind === "change" ? "CHANGES TO MAKE:" : "EXTRA INSTRUCTIONS FROM THE USER:", job.changes);
  if (thumbs) lines.push("", job.brand ? `BRAND: ${job.brand} (chosen in the app; brand-kits/${job.brand}.json, logos/${job.brand}/).` : "BRAND: the company whose website the blog is on.");
  else if (job.brand) lines.push("", `BRAND: ${job.brand} (${job.brandPicked ? "chosen by the user in the app; use make-brief.js --brand " + job.brand : "same brand as the original job"}). Still show that brand's website on the post.`);
  else lines.push("", "BRAND: detect it from the company website in the text or the OUR POST / PHOTO image (never from a reference).");
  if (job.kind !== "change" && !thumbs) lines.push("",
    "CONTENT PLACEMENT: decide it yourself for each variation from its design principle and the photo: clear",
    "hierarchy, headline where the eye lands first, text only on calm areas with strong contrast, nothing over faces",
    "or the subject, logo and website where the brand's layout puts them, all inside the 6% safe margin. Tell",
    "ChatGPT the exact placement you chose.");
  lines.push(...outputLines(job, plan, thumbs), ...variationLines(job, thumbs));
  if (plan) return lines.concat("",
    "YOUR PART: only the thinking. Do the skill's steps 1-3 (company, brief, reference analysis) and write the copy.",
    "Never open a browser or ChatGPT: a second session does that from your plan, on a smaller model, so be complete.",
    `Make the font sample: node workflow/font-sample.js <slug> "${path.join(dir, "font-sample.png")}" "<headline>|<subhead>|<body>"`,
    `Then write ${planFile} with:`,
    "- Brand: the slug and company name.",
    "- Per variation (Variation 1, 2, 3; or one per OUR POST image): the complete ChatGPT prompt to paste as is (the",
    "  brief's ChatGPT prompt + your reference analysis + that variation's design principle + the exact placement),",
    "  and the files to upload with it (original logo on_dark or on_light, font sample, font files, the job's images).",
    "- Logo per variation: which logo file and where it sits (the runner sets fit-post.js's exact spot from the image).",
    "- Checks before accepting an image: the brief's list plus the company's strict rules, short.",
    "Write nothing else (no result.json unless something blocks you).").join("\n");
  lines.push("",
    "SAVING IMAGES FROM CHATGPT: NEVER download. No download button, no a.download, no Save dialog (the user",
    "hates the pop-up). Hand each image to the app's receiver instead: a tab that opens for one image, takes it",
    "and closes itself within a second (the user doesn't want it hanging around). In each ChatGPT tab:",
    "1) Once per tab, run javascript to add the hand-off button (opening a tab needs a real click):",
    `   window.__bpsAcks = []; addEventListener("message", e => { if (e.origin !== "http://localhost:${PORT}") return;`,
    `     if (e.data?.type === "bpstudio-ready" && window.__bpsSend) { e.source.postMessage(window.__bpsSend, e.origin); window.__bpsSend = null; } else __bpsAcks.push(e.data); });`,
    `   const b = document.createElement("button"); b.id = "bps-send"; b.textContent = "Send image to app";`,
    `   Object.assign(b.style, { position: "fixed", right: "20px", bottom: "20px", zIndex: 99999, padding: "10px 16px" });`,
    `   b.onclick = () => { window.open("http://localhost:${PORT}/receive?once=1", "bps-" + Date.now()); window.focus(); };`,
    "   document.body.appendChild(b);",
    "2) For each finished image, run javascript to queue it:",
    `   const img = [...document.querySelectorAll("main img")].filter(i => i.naturalWidth >= 512).at(-1);`,
    `   window.__bpsSend = { type: "bpstudio-image", job: "${job.id}", name: "raw-1.png", blob: await (await fetch(img.src, { credentials: "include" })).blob() }; "queued"`,
    "   then find the \"Send image to app\" button (find tool) and click it with the computer tool (a real click), then run:",
    `   for (let i = 0; i < 40 && !__bpsAcks.some(a => a.name === "raw-1.png"); i++) await new Promise(r => setTimeout(r, 250));`,
    `   __bpsAcks.find(a => a.name === "raw-1.png")`,
    `   Use raw-1.png, raw-2.png, ... (one per variation). An ack with ok:true means it is saved as ${path.join(dir, "raw-1.png")}.`,
    "   The receiver tab closes itself; never open the receiver without a queued image, and never leave one open.",
    "If no ack arrives after a retry, write the error \"Couldn't hand images to the app (receiver tab blocked)\" and stop.",
    "",
    "VERSION NUMBERS: variation N has its own ChatGPT tab, its image is raw-N and its finished post is result-N.",
    "LABEL EVERY CHATGPT TAB so the user can tell them apart (they watch and may flag one). Right after opening the",
    "tab for variation N, and again after the first prompt is sent (ChatGPT changes page then), run this javascript",
    "with N and the company name filled in:",
    `   window.__bpsLabel = "V<N> - <Company> · ${job.id.slice(-4)}"; clearInterval(window.__bpsT);`,
    "   window.__bpsT = setInterval(() => { if (!document.title.startsWith(__bpsLabel)) document.title = __bpsLabel + \" | \" + document.title.replace(/^V\\d+ - [^|]+ \\| /, \"\");",
    "     if (!document.getElementById(\"bps-badge\")) { const d = document.createElement(\"div\"); d.id = \"bps-badge\"; d.textContent = __bpsLabel.replace(/^V/, \"Version \");",
    "       Object.assign(d.style, { position: \"fixed\", top: \"10px\", left: \"50%\", transform: \"translateX(-50%)\", zIndex: 99999, pointerEvents: \"none\", background: \"#111\", color: \"#fff\", font: \"600 13px system-ui\", padding: \"6px 14px\", borderRadius: \"999px\" }); document.body.appendChild(d); } }, 1000);",
    `   Then, once the chat has its own address (chatgpt.com/c/...), write that address into ${path.join(dir, "chat-<N>.txt")}`,
    "   so the app can link the user to it.",
    "",
    "USER FLAGS (the user watches ChatGPT and may flag a version while you work):",
    `- After every step (prompt sent, image received, result written) list ${path.join(dir, "flags")} for flag-<k>.json without a flag-<k>.done.txt:`,
    "  {\"version\": N, \"kind\": ..., \"note\": ...}. For each new one first write flag-<k>.seen.txt (text: seen).",
    "- A note that only says something looks bad means: redo that part in a clearly different way, never a small nudge.",
    "- \"fix\": in variation N's tab ask for exactly that fix, keep the rest, redo raw-N and result-N (even if finished), then write",
    "  flag-<k>.done.txt with one plain sentence saying what you changed.",
    "- \"ask\" (version 0 = whole job): answer shortly and plainly in flag-<k>.done.txt. Apply a suggestion that fits the brand",
    "  rules (that version, or all for 0) and say so; if it breaks a rule, say which.",
    `- "images" in a flag are files in ${dir}: Read each and use it as the note says (reference, or upload to that chat); no note = reference.`,
    "- \"stop\": close variation N's tab (the first tab stays until the end), make no result-N, write \"Stopped Version N.\" in",
    "  flag-<k>.done.txt and leave it out of result.json.",
    "- A flag of kind \"cancel\": write nothing more, close every tab you opened, write \"Cancelled.\" in flag-<k>.done.txt and end.",
    "- Never write result.json while a flag is unhandled; check once more right before writing it.",
    "",
    "OUTPUT:",
    ...(thumbs ? [
      `- Scale each raw file to 1920x1080 without cropping (the skill's ffmpeg line) and save it as ${path.join(dir, "result-1.png")}, result-2.png, ...`,
      "  Write each result as soon as it is ready: the app shows it to the user immediately.",
      `  Save NOTHING into ${path.join(JOBS, "<Company>", "thumbnails")} yourself (ignore the skill's save step): the studio names and copies the finished results there.`,
      "- Record each version with thumb-recipe.js record (the skill's step 6) before writing result.json.",
      `- Then write ${path.join(dir, "result.json")}: {"brand": "<slug>", "slug": "<the blog's own image file name without extension if it names one (e.g. xyz for .../xyz.jpg), else its SEO slug>", "files": ["result-1.png", ...], "summary": "<one or two plain sentences: which blog point and look each version shows>"}.`,
      "- New blog: 2 versions. Change requests: one output each.",
    ] : [
      `- Run fit-post.js on each raw file with the real logo and save the result as ${path.join(dir, "result-1.png")}, result-2.png, ...`,
      "  Write each result as soon as it is ready: the app shows it to the user immediately.",
      "  Save NOTHING into D:\\Aashish-things\\Companies\\<Company>\\posts\\ yourself (ignore the skill's save step for that folder): the studio copies the finished results there, and a second copy would show up as a duplicate post.",
      "- Before writing result.json, check each result against the company's lessons\\strict-rules.md (the Rules part); fix any miss first.",
      `- Then write ${path.join(dir, "result.json")}: {"brand": "<slug>", "files": ["result-1.png", ...], "summary": "<one or two plain sentences for the user>"}.`,
      "- New posts with no OUR POST image: 3 variations. OUR POST images or change requests: one output each.",
    ]),
    "- Open new ChatGPT tabs for this job only; never reuse tabs from other jobs.",
    "- TABS: before you end for any reason (done, error, all stopped, wrong browser), close every tab you opened, blank and test tabs too.",
    `  Never close a tab titled with another job's id (yours is · ${job.id.slice(-4)}). Your first tab anchors the group: close your first tab LAST.`,
    "  Call tabs_context_mcp first (the first tab listed now is the anchor), then close from the last listed to the first, one",
    "  tabs_close_mcp per message, never in parallel or in browser_batch, checking each reply still lists the others.",
    "",
    ...(thumbs || job.kind === "change" ? ["DONE: After writing result.json, close every tab you opened in this job (see TABS) and end. No change window (Aashish: tabs close right away)."] : [
    "WAIT ONLY FOR THE FINAL CHECK, then close (Aashish: tabs close right away, no change window):",
    `- After writing result.json, run with Bash (timeout 570000 ms):`,
    `  node "${path.join(__dirname, "wait-flags.js")}" "${dir}" 540`,
    "  It returns as soon as the studio's final check is done (or a flag comes in).",
    "- If it prints \"flag\", handle the new flags exactly as in USER FLAGS (a fix redoes raw-N and result-N), write",
    "  result.json again, then run the wait again.",
    "- When it prints \"timeout\", close every tab you opened in this job (see TABS) and end at once."]));
  return lines.join("\n");
}

const running = new Map(); // id -> child process
// One report turn at a time across the studio: the reports share one InDesign. A turn left running by a restart
// (an orphan) counts too: its claude.exe may still hold InDesign.
const reportBusy = () => [...running.keys(), ...orphans].some((id) => { try { return readJob(id).lib === "report"; } catch { return false; } });
function pump() {
  const busy = [...running.keys()].filter((id) => { try { return readJob(id).status !== "done"; } catch { return true; } }).length;
  if (busy >= CONCURRENCY) return; // a session kept open for changes after its posts are done doesn't take a slot
  const next = [...dirs.keys()].sort().map((id) => { try { return readJob(id); } catch { return null; } })
    .find((j) => j && j.status === "queued" && !running.has(j.id) && !(j.lib === "report" && reportBusy()));
  if (!next) return;
  start(next);
  pump();
}

function start(job) {
  const dir = jobDir(job.id);
  job.status = "running"; job.started = new Date().toISOString(); saveJob(job);
  if (job.lib === "report") return reportTurn(job);
  if (canLocal(job) && !fs.existsSync(path.join(dir, "route.txt"))) return local(job);
  if (!fs.existsSync(path.join(dir, "plan.md"))) planLoad(job);
  if (job.kind === "change" || job.lib === "thumbnails" || fs.existsSync(path.join(dir, "plan.md"))) return run(job); // the thumbnail skill plans and drives in one session
  // Step 1, planner: no browser. A plan.md lets the runner skip the thinking; without one it does the whole skill.
  const tools = ["WebFetch", "ToolSearch", "Skill", "Read", "Write", "Edit", "Glob", "Grep", "Bash", "PowerShell"];
  const p = prompt(job, "plan");
  fs.writeFileSync(path.join(dir, "prompt-plan.txt"), p);
  const child = claude(job.id, ["-p", p, "--model", MODEL.plan, ...JOB_ARGS(), "--output-format", "stream-json", "--verbose", "--permission-mode", "acceptEdits", "--add-dir", dir, "--allowedTools", ...tools], "log-plan.jsonl", (err) => {
    const j = readJob(job.id);
    if (j.status === "cancelled") { running.delete(job.id); return pump(); }
    let res = {}; try { res = JSON.parse(fs.readFileSync(path.join(jobDir(job.id), "result.json"), "utf8")); } catch {}
    if (res.error || (err && !fs.existsSync(path.join(jobDir(job.id), "plan.md")))) return finish(job.id, err); // blocked, or Claude didn't start
    run(j);
  }, BPG, undefined, { skill: "brand-post" });
  if (child) running.set(job.id, child);
}
// Small changes without ChatGPT. A change that only moves, crops, resizes, recolours or re-types what is already in the image is
// done on the finished post (Photoshop, fit-post.js); the session says "chatgpt" in route.txt for anything that needs new picture
// content, and then run() does what it always did. Skipped for a new size, several versions, or the user's own images.
// Only Adobe apps edit images here (Aashish, 2026-12-17): Photoshop first, Illustrator for vector work (2026-12-23).
// shortcut: Photoshop is driven by a script the session writes (workflow/ps-run.js); if it fails twice the job goes to ChatGPT.
function canLocal(job) {
  return job.kind === "change" && !process.env.BPS_NO_LOCAL && !job.outputResize && (job.count || 1) <= 1 && (job.baseResults || []).length > 0
    && !(job.images || []).some((i) => ["post", "photo", "reference"].includes(i.role));
}
function localPrompt(job) {
  const dir = jobDir(job.id), thumbs = job.lib === "thumbnails";
  return [
    "LOCAL RUN (step 1 of 2) for a Brand Post Studio change request. No browser and no ChatGPT in this step.",
    "AUTOMATED JOB from the Brand Post Studio app. The user is not watching this chat: never ask questions and never wait for a reply.",
    "Never change the brand rules (strategies, brand kits, logos, fonts, workflow code, the skill). Write nothing in the company's lessons\\ folder.",
    `Job folder (inputs are here, write every output here): ${dir}`,
    "", `FINISHED ${thumbs ? "THUMBNAILS" : "POSTS"} TO CHANGE:`, ...job.baseResults.map((f) => "- " + f),
    "", "CHANGES TO MAKE:", job.changes || "(none written)",
    "", "STEP 1, DECIDE FROM THE TEXT ALONE. Do not open any image yet.",
    "PHOTOSHOP (this step) = every small change to the finished image: crop, zoom, move, resize, colour, light, edit or re-type text, remove an object, swap or move the logo, add or fix a shape, button, line or gradient, extend the background, add one small simple thing with Generative Fill.",
    "CHATGPT = only what Photoshop cannot make: big new picture content (add a ship, truck, person or other main subject, replace the sky or scene, new style or design). If unsure whether it needs new content, choose CHATGPT.",
    "If CHATGPT: write route.txt in the job folder with one line \"chatgpt: <reason>\" and end at once.",
    "", "STEP 2, ONLY IF LOCAL.",
    companyFilesLine(job),
    "Use ONLY Adobe apps to edit, Photoshop first: write a .jsx (ExtendScript) in the job folder and run node workflow/ps-run.js <script.jsx> with a Bash timeout of 600000 (it waits by itself while Photoshop is busy; do not start it a second time meanwhile). For vector work (redraw an icon, curved or outlined shapes, an .ai/.svg/.eps file) run an Illustrator script with node workflow/ps-run.js <script.jsx> illustrator, export a transparent PNG into the job folder and place it in Photoshop. No ffmpeg, no other image tool. If it fails twice, write route.txt.",
    "Aashish may have his own documents open: open a copy of the image, save only with saveAs(file, options, true) into the job folder, close only your document (SaveOptions.DONOTSAVECHANGES) in a finally block. Never save, change or close any other document.",
    "Use the real tool for each part, never a painted or flat patch. Remove or fill: select the area with a small margin, then genFill(\"\") (Generative Fill, ready in every Photoshop script; genFill(\"words\") adds a thing); Content-Aware Fill only if it fails. Buttons, boxes and lines: shape layers. Colour fades: gradient fill layers in the brand colours. Words: live text layers. Never use Generative Fill for text or a logo.",
    "Logo: place the original file from logos\\<slug>\\, never draw it. Text: remove the old text, type the new with the brand kit's font (find it in app.fonts by name); if that font is not in Photoshop, write route.txt. Never substitute a font.",
    "Work on the finished image; keep size, design, photo, copy and logo as they are unless the change says otherwise. The company logo stays on the post.",
    "Save one result per image as result-1.png, result-2.png ... in the order listed above, at the same pixel size as the original. Read each image file at most once (note what you saw in words), then read each result once and check it against the change and the company's rules.",
    "After two failed tries write route.txt (\"chatgpt: <reason>\") instead of a result.",
    `When every result is final write ${path.join(dir, "result.json")} as {"brand": "<slug>", "files": ["result-1.png"], "summary": "<one plain sentence: what you changed and the Adobe app you used>"}.`,
  ].join("\n");
}
function local(job) {
  const dir = jobDir(job.id), p = localPrompt(job);
  fs.writeFileSync(path.join(dir, "prompt-local.txt"), p);
  const child = claude(job.id, ["-p", p, "--model", MODEL.run, ...JOB_ARGS([], "low"), "--output-format", "stream-json", "--verbose", "--permission-mode", "acceptEdits",
    "--add-dir", dir, "--allowedTools", "Read", "Write", "Edit", "Glob", "Grep", "Bash", "PowerShell"], "log-local.jsonl", (err) => {
    const j = readJob(job.id);
    if (j.status === "cancelled") { running.delete(job.id); return pump(); }
    let res = {}; try { res = JSON.parse(fs.readFileSync(path.join(dir, "result.json"), "utf8")); } catch {}
    if (!err && !res.error && (res.files || []).length && res.files.every((f) => fs.existsSync(path.join(dir, f)))) return finish(job.id, err);
    // Not a local job (or it failed): keep the note, set a stray result aside, and do the change in ChatGPT as before.
    if (fs.existsSync(path.join(dir, "result.json"))) fs.renameSync(path.join(dir, "result.json"), path.join(dir, "local-error.json"));
    if (!fs.existsSync(path.join(dir, "route.txt"))) fs.writeFileSync(path.join(dir, "route.txt"), "chatgpt: the local step made no result" + (err ? " (" + err + ")" : "") + "\n");
    run(j);
  }, BPG, undefined, { skill: "none" });
  if (child) running.set(job.id, child);
}
// Plan cache: a new post with the same text, images, settings, brand kit and strategies as a finished one reuses its plan.md
// (the thinking step), font sample and brief. Entries older than 3 days are ignored; the newest 20 are kept.
// shortcut: company lessons are not in the key (the 3-day limit covers them); add them if a stale plan shows up.
const PLAN_CACHE = process.env.BPS_PLAN_CACHE || path.join(BPG, "plan-cache"), PLAN_DAYS = 3, PLAN_KEEP = Number(process.env.BPS_PLAN_KEEP || 20);
function planKey(job) {
  if (job.kind === "change" || job.lib === "thumbnails" || job.lib === "report" || !job.brand) return null;
  const h = require("crypto").createHash("sha1"), dir = jobDir(job.id);
  try {
    for (const f of [path.join(BPG, "brand-kits", job.brand + ".json"), path.join(BPG, "strategies", job.brand + ".md"), path.join(BPG, "strategies", "_global.md")]) h.update(fs.readFileSync(f));
    for (const i of job.images || []) h.update(i.role + fs.readFileSync(path.join(dir, i.file)).toString("base64"));
  } catch { return null; }
  h.update(JSON.stringify([job.brand, job.mode, job.text, job.changes, job.output, job.count, job.temp]));
  return h.digest("hex").slice(0, 16);
}
function planLoad(job) {
  const key = planKey(job), src = key && path.join(PLAN_CACHE, key), dir = jobDir(job.id);
  try {
    if (!src || !fs.existsSync(path.join(src, "plan.md")) || Date.now() - fs.statSync(path.join(src, "plan.md")).mtimeMs > PLAN_DAYS * 864e5) return false;
    const old = JSON.parse(fs.readFileSync(path.join(src, "meta.json"), "utf8")).dir;
    for (const f of fs.readdirSync(src).filter((x) => x !== "meta.json")) {
      const body = fs.readFileSync(path.join(src, f));
      fs.writeFileSync(path.join(dir, f), f === "plan.md" ? body.toString("utf8").split(old).join(dir) : body);
    }
    fs.appendFileSync(path.join(dir, "progress.txt"), "The plan of an identical earlier post is reused.\n");
    return true;
  } catch { return false; }
}
function planSave(job) {
  const key = planKey(job), dir = jobDir(job.id);
  if (!key || !fs.existsSync(path.join(dir, "plan.md"))) return;
  const dest = path.join(PLAN_CACHE, key);
  if (fs.existsSync(dest)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const f of fs.readdirSync(dir).filter((x) => x === "plan.md" || x === "font-sample.png" || /-brief\.md$/.test(x))) fs.copyFileSync(path.join(dir, f), path.join(dest, f));
  fs.writeFileSync(path.join(dest, "meta.json"), JSON.stringify({ dir }));
  const all = fs.readdirSync(PLAN_CACHE).map((n) => [n, fs.statSync(path.join(PLAN_CACHE, n)).mtimeMs]).sort((a, b) => b[1] - a[1]);
  for (const [n] of all.slice(PLAN_KEEP)) fs.rmSync(path.join(PLAN_CACHE, n), { recursive: true, force: true }); // cache copies only, never a job or a post
}
// Step 2, runner: drives ChatGPT in Brave and stays open 5 min for changes.
function run(job) {
  const dir = jobDir(job.id);
  const tools = ["ToolSearch", "Skill", "Read", "Write", "Edit", "Glob", "Grep", "Bash", "PowerShell", "mcp__claude-in-chrome__*", ...(job.lib === "thumbnails" ? ["WebFetch"] : [])]; // a blog link is read when Tavily can't
  // (The Downloads mover below stays only as a harmless fallback; jobs are told never to download.)
  const args = ["-p", prompt(job), "--model", MODEL.run, ...JOB_ARGS(job.lib === "thumbnails" ? ["WebFetch"] : [], "low"), "--chrome", "--output-format", "stream-json", "--verbose", "--permission-mode", "acceptEdits", "--add-dir", dir, "--allowedTools", ...tools];
  fs.writeFileSync(path.join(dir, "prompt.txt"), args[1]);
  const watch = setInterval(() => early(job.id), 3000); // posts count as done once result.json lands; the session stays open
  // finish() may move the folder, so it runs once the log file is closed (Windows can't move open files).
  const child = claude(job.id, args, "log.jsonl", (err) => { clearInterval(watch); finish(job.id, err); }, BPG, undefined, { skill: job.lib === "thumbnails" ? "blog-thumbnail" : "brand-post" });
  if (child) running.set(job.id, child);
}
// Monthly reports (app/reports.js): each chat message is one claude -p run inside the report's project, so its
// CLAUDE.md, lessons and scripts apply unchanged. The first turn starts a Claude session; later ones --resume it, so
// the session remembers the whole conversation. result.json (absolute paths of the outputs) is written each turn.
const REPORT_TOOLS = ["Skill", "Read", "Write", "Edit", "Glob", "Grep", "Bash", "PowerShell"];
// Images pasted in a flag or a report message: PNG/JPG/WEBP data URLs (max 6), checked, then saved in the job folder
// as <prefix>-<i>.<ext>. Returns the file names.
function saveImages(id, list, prefix) {
  const imgs = [].concat(list || []).slice(0, 6).map((im) => {
    const mm = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(im?.data || "");
    if (!mm) throw Object.assign(new Error("Images must be PNG, JPG or WEBP."), { status: 400 });
    return { ext: mm[1] === "jpeg" ? "jpg" : mm[1], bytes: Buffer.from(mm[2], "base64") };
  });
  return imgs.map((im, i) => { const f = `${prefix}-${i + 1}.${im.ext}`; fs.writeFileSync(path.join(jobDir(id), f), im.bytes); return f; });
}
function reportPrompt(job) {
  const r = reportOf(job.report), dir = jobDir(job.id), ed = job.edition, t = job.turn, edName = ed && `${ed.month} ${ed.year}`;
  const lines = [`REPORT TURN (${r.key}, ${t.kind}) for a Brand Post Studio job (${r.name}).`, `Job folder (inputs and result.json only): ${dir}`];
  if (!job.session) {
    lines.push(`You are in the ${r.name} project. Read CLAUDE.md and ${r.lessons} here first and follow them exactly. Never delete files; move unneeded ones only as its rules say.`,
      "The report PDF, InDesign working copy and final images go exactly where CLAUDE.md says, never in the job folder; it gets only result.json (and the work files below, if any).",
      ...(r.runNote ? [r.runNote.replace(/\{job\}/g, dir).replace(/\{jobfwd\}/g, dir.replace(/\\/g, "/"))] : []),
      `You can't edit files inside .claude\\ in this run: put a new lesson (one line) in result.json as "lesson"${r.checklist ? ` and this month's filled ${path.basename(r.checklist)} table as "checklist" (markdown)` : ""}; the studio adds them.`,
      "This is a chat with Aashish through the Studio: each of his messages resumes this session. Nobody watches live, so never wait for input. You may end your reply with a question; his answer comes as the next message. Keep your reply short and plain: it is shown to him in the chat.",
      `Already made (never rebuild or overwrite these): ${editions(r.key).map((e) => `${e.month} ${e.year}`).join(", ") || "none"}.`);
    if (ed) lines.push(`This chat is about the ${edName} edition: PDF ${ed.pdf}${ed.indd ? `, InDesign ${ed.indd}` : ""}${ed.final ? " (already final; its images are made)" : ""}.`);
    if (job.handoff) {
      let text = ""; try { text = fs.readFileSync(path.join(dir, job.handoff), "utf8"); } catch {}
      lines.push("Use the ausis-session-handoff skill, mode 2 (resume), with this handoff from the earlier conversation on this job. Skip its verification commands and its lessons step.", "HANDOFF:", text);
    }
  }
  if (t.kind !== "handoff") lines.push(BROWSER_LINE);
  if (t.kind === "handoff") {
    lines.push("Write a handoff for this report job using the ausis-session-handoff skill, mode 1, as your reply text only. Skip its step 4 (its lessons file is outside this run's folders). Write no files, not even result.json.");
    return lines.join("\n");
  }
  if (t.kind === "report") {
    lines.push(`Inputs: ${job.inputs.map((i) => path.join(dir, i.file)).join(", ")}.`,
      "Build the report: the PDF and the InDesign working copy only, by the project rules. Decide the edition month by those rules. The final images wait for Aashish's yes.",
      `If this email's edition is in Already made, change nothing and write {"error": "The <Month> <Year> report already exists. Use it from Already made."}.`);
    if (t.text) lines.push("EXTRA INSTRUCTIONS FROM AASHISH:", t.text);
  }
  if (t.kind === "send") lines.push("MESSAGE FROM AASHISH:", t.text, ...(t.images?.length ? [`Images he attached (open each with Read): ${t.images.map((f) => path.join(dir, f)).join(", ")}`] : []));
  lines.push("MESSAGES WHILE YOU WORK: Aashish may send more messages during this turn.",
    `After every step, and once more right before writing result.json, list ${path.join(dir, "inbox")} for msg-<k>.json files with no msg-<k>.done.txt. Each is {"text": "...", "images": [file names in ${dir}]}.`,
    "Read each new one (and each image with Read) and follow it now: it may add to or change what you are doing. Then write msg-<k>.done.txt with one plain sentence saying what you did with it.");
  if (t.kind === "final") lines.push(`Aashish confirms the ${edName} PDF is final (this is the yes; don't ask again). Do ${r.finalStep} from ${ed.pdf}.`);
  lines.push("If a file can't be overwritten because it is open (the PDF in a viewer, the .indd in InDesign), write the error \"Close <file name>, then send it again.\" and stop.",
    `When done write ${path.join(dir, "result.json")} as {"month": "<Month>", "year": <YYYY>, "pdf": "<abs path>", "indd": "<abs path>", "finals": ["<abs path of each final image, once made>"], "summary": "<1-2 plain sentences>", "lesson": "<one line, only if you learned something new>"${r.checklist ? ', "checklist": "<markdown table, when you filled it>"' : ""}}. If blocked write {"error": "<plain explanation>"}.`);
  return lines.join("\n");
}
function reportTurn(job) {
  const r = reportOf(job.report), dir = jobDir(job.id);
  job.turns = (job.turns || 0) + 1;
  if (job.turn.kind === "report") job.before = editions(r.key).map((e) => e.pdf.toLowerCase()); // a report must not land on one of these
  saveJob(job);
  // A failed turn must not show the last turn's paths: move the old result aside (the studio never deletes in a report folder).
  if (job.turn.kind !== "handoff") try { fs.renameSync(path.join(dir, "result.json"), path.join(dir, `result-run-${job.turns - 1}.json`)); } catch {}
  const p = reportPrompt(job), st = {};
  fs.writeFileSync(path.join(dir, `prompt-${job.turns}.txt`), p);
  const args = ["-p", p, ...(job.session ? ["--resume", job.session] : []), "--model", MODEL.report, "--output-format", "stream-json", "--verbose", "--permission-mode", "acceptEdits",
    "--add-dir", dir, ...r.addDirs.flatMap((d) => ["--add-dir", d]), "--tools", REPORT_TOOLS.join(","), "--allowedTools", ...REPORT_TOOLS];
  const child = claude(job.id, args, `log-${job.turns}.jsonl`, (err) => finish(job.id, err, st), r.dir, (ev) => readTurnEvent(st, ev));
  if (child) running.set(job.id, child);
}
// What a report turn's stream says: the session id (init), the context used (last assistant usage), the reply and
// the window (result). The same reader rebuilds it from the turn's log when the studio restarted mid-turn.
// The tokens a conversation holds, from one assistant message's usage.
const usedOf = (u) => (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
function readTurnEvent(st, ev) {
  if (ev.type === "system" && ev.subtype === "init" && ev.session_id) st.session = ev.session_id;
  // The main conversation only: a subagent has its own context, and an API error's message carries zeros.
  if (ev.type === "assistant" && ev.message?.usage && !ev.parent_tool_use_id && (usedOf(ev.message.usage) || !st.usage)) { st.usage = ev.message.usage; st.model = ev.message.model; }
  if (ev.type === "result") { st.done = true; st.isError = !!ev.is_error; st.reply = typeof ev.result === "string" ? ev.result.trim() : ""; const mu = Object.entries(ev.modelUsage || {}).filter(([, m]) => m.contextWindow); st.window = (mu.find(([k]) => st.model && k.startsWith(st.model)) || mu[0])?.[1].contextWindow; } // the main model's: subagents are listed too
}
const readText = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };
function turnFromLog(job) {
  const st = {};
  for (const l of readText(path.join(jobDir(job.id), `log-${job.turns}.jsonl`)).split("\n")) try { readTurnEvent(st, JSON.parse(l)); } catch {}
  return st;
}
// Puts a "## heading" section into a markdown file: replaces the section with that heading, or adds it at the end.
// The checklist is re-sent after each fix, so this month's table is replaced, not stacked.
function putSection(file, heading, body) {
  const s = readText(file), i = s.indexOf(heading + "\n");
  if (i < 0) return addTo(file, `\n${heading}\n\n${body}`);
  const j = s.indexOf("\n## ", i + heading.length);
  try { fs.writeFileSync(file, s.slice(0, i) + `${heading}\n\n${body}\n` + (j < 0 ? "" : s.slice(j))); } catch (e) { console.error(`Couldn't update ${file}: ${e.message}`); }
}
// Appends a line or block to a file in a report project (the session can't write inside .claude\ itself).
function addTo(file, text) {
  try {
    const nl = fs.existsSync(file) && !fs.readFileSync(file, "utf8").endsWith("\n") ? "\n" : "";
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, nl + text + "\n");
  } catch (e) { console.error(`Couldn't add to ${file}: ${e.message}`); }
}
// Messages sent while a report turn runs: inbox\msg-<k>.json from the app, msg-<k>.done.txt (one-line reply) from the session.
function readInbox(dir) {
  const ib = path.join(dir, "inbox");
  if (!fs.existsSync(ib)) return [];
  return fs.readdirSync(ib).filter((f) => /^msg-\d+\.json$/.test(f)).map((f) => {
    const k = +/\d+/.exec(f)[0], done = path.join(ib, `msg-${k}.done.txt`);
    return { k, ...JSON.parse(fs.readFileSync(path.join(ib, f), "utf8")), reply: fs.existsSync(done) ? fs.readFileSync(done, "utf8").trim() : null };
  }).sort((a, b) => a.k - b.k);
}
// After a turn: inbox messages the session never answered become the next turn, so none is lost.
function inboxTurn(job) {
  const left = readInbox(jobDir(job.id)).filter((m) => m.reply === null);
  if (job.status !== "done" || !left.length || !job.edition?.pdf) return;
  for (const m of left) fs.writeFileSync(path.join(jobDir(job.id), "inbox", `msg-${m.k}.done.txt`), "Sent as the next message.");
  job.turn = { kind: "send", text: left.map((m) => m.text).join("\n\n"), images: left.flatMap((m) => m.images || []) };
  job.status = "queued";
}
// Aashish keeps every Claude conversation under ~20-25% of its window (long contexts work worse): past this share,
// the session writes a handoff and the next message starts a fresh session from it.
const HANDOFF_AT = 0.2;
// After a turn: the reply joins the chat, the session id and context use are kept, result.json updates the edition.
// Earlier paths stay when a later turn leaves them out.
function collectReport(job, err, st) {
  const r = reportOf(job.report), now = new Date().toISOString(), kind = job.turn?.kind;
  if (kind === "handoff") { // the old session's handoff: saved in the job folder; the session is retired
    if (!err && !st.isError && st.reply) {
      job.handoffs = (job.handoffs || 0) + 1; job.handoff = `handoff-${job.handoffs}.txt`;
      fs.writeFileSync(path.join(jobDir(job.id), job.handoff), st.reply);
      job.sessions = [...(job.sessions || []), job.session]; job.session = null; job.context = null;
      job.chat.push({ who: "note", text: "Started a fresh conversation (the last one was 20% full). Nothing is lost: the next message picks up from a handoff.", time: now });
    } else job.chat.push({ who: "note", text: "Handoff failed; still in the same conversation. It tries again after the next message.", time: now });
    job.status = "done"; job.finished = now;
    return inboxTurn(job);
  }
  // Failed turn (Retry): the CLI exited with an error, e.g. an expired login, a session missing on disk, or the studio
  // restarted mid-turn. An error the session itself reports in result.json (a PDF left open) keeps the chat usable.
  const turnErr = err || (st.isError ? st.reply || "Claude reported an error." : null);
  // A session counts once Claude worked in it; a turn that failed before that keeps the old one (and its handoff).
  if (st.session && st.usage) { job.session = st.session; job.handoff = null; }
  if (/No conversation found/i.test(turnErr || "") && job.session) { job.sessions = [...(job.sessions || []), job.session]; job.session = null; } // gone from disk: the next message starts fresh
  const u = st.usage; // no window reported: no meter and no handoff (a guessed window could hand over on every message)
  if (u) job.context = st.window ? { used: usedOf(u), window: st.window } : null;
  let res = {}; try { res = JSON.parse(fs.readFileSync(path.join(jobDir(job.id), "result.json"), "utf8")); } catch {}
  const ed = job.edition || {}, pick = (k) => (res[k] !== undefined && res[k] !== null ? res[k] : ed[k] ?? null), ok = !res.error && !!(res.month || ed.month);
  if (ok) job.edition = { month: pick("month"), year: pick("year"), pdf: pick("pdf"), indd: pick("indd"), finals: [].concat(res.finals || ed.finals || []), final: kind === "final" || !!ed.final };
  job.summary = res.summary || job.summary;
  const lesson = String(res.lesson || "").replace(/\s+/g, " ").trim().replace(/^-?\s*\d{4}-\d{2}-\d{2}:?\s*/, "").slice(0, 400); // the date is added here
  if (lesson && !readText(path.join(r.dir, r.lessons)).includes(`: ${lesson}\n`)) addTo(path.join(r.dir, r.lessons), `- ${now.slice(0, 10)}: ${lesson}`);
  if (r.checklist && String(res.checklist || "").trim()) putSection(path.join(r.dir, r.checklist), `## ${job.edition?.month || ""} ${job.edition?.year || ""} (from Studio)`, String(res.checklist).trim().slice(0, 20000));
  const has = !!job.edition?.pdf && fs.existsSync(job.edition.pdf);
  const again = kind === "report" && ok && (job.before || []).includes(String(res.pdf || "").toLowerCase()); // an edition that existed before
  job.error = turnErr ? turnErr : !ok ? res.error || err || "The run ended without a result. See the progress notes."
    : again ? `The ${res.month} ${res.year} report already exists. Use it from Already made.`
    : !has ? "No report was produced. See the progress notes." : null;
  if (again) job.edition = ed.pdf ? ed : null;
  if (st.reply && !st.isError) job.chat.push({ who: "claude", text: st.reply.slice(0, 20000), time: now });
  if (job.error) job.chat.push({ who: "note", text: job.error, time: now });
  job.status = job.error && (turnErr || !(job.edition?.pdf && fs.existsSync(job.edition.pdf))) ? "failed" : "done";
  job.finished = now;
  // Over the line: the handoff turn runs at once (a turn can't be stopped midway, so it hands over after it).
  if (job.status === "done" && job.session && job.context && job.context.used / job.context.window > HANDOFF_AT) { job.turn = { kind: "handoff", text: "" }; job.status = "queued"; }
  inboxTurn(job); // no-op while a handoff is queued (status "queued"); it runs after the handoff
}
// Starts one `claude -p` session for a job: stream log in the job folder, Claude's short notes in progress.txt.
// done(err) runs once the log is closed; err is null on a clean exit. Returns the child (null if it didn't start).
// onEvent(ev), if given, sees every stream line (report turns read the session id, usage and reply from it).
// Lean start (measured 64k -> 44k tokens per step, 2026-12-02): jobs need only --chrome and their own tools, so no
// claude.ai connectors, plugin MCP servers or plugins (their tool lists, hooks and skill listings rode on every step).
// shortcut: plugin ids are listed by hand, add a new one here when Aashish installs it.
const LEAN_PLUGINS_OFF = ["nateherk-design@nateherk", "ponytail@ponytail", "superpowers@claude-plugins-official", "pdf-viewer@synced",
  "vpai@synced", "searchfit-seo@synced", "cloudinary@synced", "brand-voice@synced", "design@synced", "marketing@synced"];
// A job step gets only the skill it uses: skill "brand-post" turns every other skill off ("none" turns all off). Measured 2026-12-17:
// first step 44.7k -> 21k tokens with the tools below. The built-in names are listed by hand; the project's own skills are read from its folder.
// shortcut: a new built-in skill shows up again (about 100 tokens) until its name is added here.
const BUILTIN_SKILLS = ["verify", "debug", "code-review", "simplify", "batch", "fewer-permission-prompts", "doctor", "claude-approvals", "loop", "schedule",
  "eval-builder", "claude-api", "workflow-authoring", "run", "run-skill-generator", "plugin-authoring", "update-config", "dataviz", "design-sync", "deep-research"];
const SKILLS_ALL = (() => { const n = new Set(BUILTIN_SKILLS); try { fs.readdirSync(path.join(BPG, "..", "..", ".claude", "skills")).forEach((d) => n.add(d)); } catch {} return [...n]; })();
const leanArgs = (skill) => ["--strict-mcp-config", "--settings", JSON.stringify({ enabledPlugins: Object.fromEntries(LEAN_PLUGINS_OFF.map((p) => [p, false])),
  ...(skill ? { skillOverrides: Object.fromEntries(SKILLS_ALL.filter((x) => x !== skill).map((x) => [x, "off"])) } : {}) })];
const LEAN_ARGS = leanArgs();
// Job steps skip the user-level skills and drop built-in tools they never use; no Task tool also hides the 28 agents from the prompt.
// Browser tools come from --chrome, not from --tools.
// shortcut: the tool list is by hand; add a tool here when a job prompt needs a new one.
// A short system prompt replaces the default one (-4.6k), and claude() turns CLAUDE.md files and auto-memory off for job steps (-8.2k):
// the job prompt names the company files to read. Measured 2026-12-17: first step 60k -> 14k tokens, browser tools included.
// effort "low" = little thinking (the plan step keeps its default).
const JOB_SYSTEM = "Automated Brand Post Studio job. Never ask questions. Follow the prompt and the skill exactly. Use the tools. Keep notes short.";
const JOB_ARGS = (extra = [], effort) => ["--setting-sources", "project,local", "--system-prompt", JOB_SYSTEM, ...(effort ? ["--effort", effort] : []),
  "--tools", ["Read", "Write", "Edit", "Glob", "Grep", "Bash", "Skill", "ToolSearch", ...extra].join(",")];
// Which Claude model does each step of a job: the CLI names it in its first line; kept in <job>\models.json.
const working = new Map(); // job id -> Set of steps whose Claude is running now
const stepOf = (log) => ({ "log-plan.jsonl": "plan", "log.jsonl": "run", "log-check.jsonl": "check", "log-local.jsonl": "local" })[log] || "report";
const readModels = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, "models.json"), "utf8")); } catch { return undefined; } };
// lean:false (assistant turns) keeps Aashish's full setup (connectors, plugins); dir: where the log and models.json go.
function claude(id, args, logName, done, cwd = BPG, onEvent, { lean = true, dir: logDir, stdin = false, skill, env } = {}) {
  const dir = logDir || jobDir(id), step = stepOf(logName);
  let child, bin; // a .js CLAUDE_BIN is an offline stand-in (app/test)
  try { bin = claudeBin(); } catch (e) { done("Could not start Claude: " + e.message); return null; } // the job fails with the reason; it never stays "running"
  if (lean) args = [...(skill ? leanArgs(skill) : LEAN_ARGS), ...args];
  // stdin ignored: an open stdin pipe made every claude -p wait 3 s for input (measured 2026-12-11).
  const opts = { cwd, windowsHide: true, stdio: [stdin ? "pipe" : "ignore", "pipe", "pipe"], env: lean ? { ...process.env, ENABLE_CLAUDEAI_MCP_SERVERS: "false", ...(skill ? { CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" } : {}) } : { ...process.env, ...env } };
  try { child = bin.endsWith(".js") ? spawn(process.execPath, [bin, ...args], opts) : spawn(bin, args, opts); } catch (e) { done(e.message); return null; }
  const log = fs.createWriteStream(path.join(dir, logName));
  let buf = "", lastErr = "";
  child.stdout.on("data", (c) => {
    buf += c;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      log.write(slimLine(line) + "\n"); // screenshots are dropped from the log (they made it GBs)
      try {
        const ev = JSON.parse(line);
        onEvent?.(ev);
        if (ev.type === "system" && ev.subtype === "init" && ev.model) {
          fs.writeFileSync(path.join(dir, "models.json"), JSON.stringify({ ...readModels(dir), [step]: ev.model }));
          working.set(id, (working.get(id) || new Set()).add(step)); viewCache.delete(id);
        }
        if (ev.type === "result" && ev.is_error && ev.result) lastErr = String(ev.result); // e.g. expired login
        // Keep Claude's short progress notes for the job card.
        const texts = ev.type === "assistant" ? (ev.message?.content || []).filter((b) => b.type === "text").map((b) => b.text.trim()).filter(Boolean) : [];
        if (texts.length) fs.appendFileSync(path.join(dir, "progress.txt"), texts.join("\n") + "\n");
      } catch {}
    }
  });
  child.stderr.on("data", (c) => log.write(c));
  let ended = false; const end = (err) => { if (!ended) { ended = true; working.get(id)?.delete(step); viewCache.delete(id); if (buf) log.write(slimLine(buf)); log.end(() => done(err)); } };
  child.on("error", (e) => end("Could not start Claude: " + e.message));
  child.on("close", (code) => end(code === 0 ? null : `Claude exited with code ${code}.` + (lastErr ? ` ${lastErr}` : "")));
  return child;
}
const STUDIO_TOKEN = require("crypto").randomBytes(16).toString("hex"); // per-boot secret the page sends with its own calls
// Step 3, checker: Sonnet looks at the finished posts once; each clear miss becomes a fix flag the open runner makes.
const checking = new Map(); // job id -> promise, so finish() doesn't move the folder while the checker still writes
function check(job) {
  const dir = jobDir(job.id);
  const p = [
    "CHECK RUN (step 3 of 3) for a Brand Post Studio job. No browser; never ask questions.",
    `Job folder (inputs are here, write every output here): ${dir}`,
    "Look at each finished post (Read the image):", ...job.results.map((f) => "- " + path.join(dir, f)),
    `Compare it with ${path.join(dir, "plan.md")} (if there), the brief in the job folder (*-brief.md, its "Checks before accepting an image"),`,
    `the font sample (font-sample.png), strategies/_global.md, strategies/${job.brand}.md and ${path.join(companyDir(job.brand), "lessons", "strict-rules.md")}.`,
    "Flag only clear misses: copy changed, misspelled or missing; not the brand font; wrong brand colors; logo redrawn, cropped, or a fake",
    "one still showing; website missing or wrong; text cut off or over a face; a strict rule broken. Taste is not a miss.",
    `Write ${path.join(dir, "check.json")}: {"fixes": [{"version": N, "note": "<the exact fix to ask ChatGPT for, one or two sentences>"}]}`,
    "(N from result-N.png; an empty list when every post passes). Write nothing else.",
  ].join("\n");
  fs.writeFileSync(path.join(dir, "prompt-check.txt"), p);
  checking.set(job.id, new Promise((ok) => {
    const done = () => {
      let fixes = []; try { fixes = JSON.parse(fs.readFileSync(path.join(dir, "check.json"), "utf8")).fixes || []; } catch {}
      const fd = path.join(dir, "flags"); fs.mkdirSync(fd, { recursive: true });
      for (const fx of fixes.filter((x) => Number.isInteger(x.version) && x.version > 0 && x.note)) {
        const k = readFlags(dir).length + 1;
        fs.writeFileSync(path.join(fd, `flag-${k}.json`), JSON.stringify({ version: fx.version, kind: "fix", by: "checker", note: "Final check: " + String(fx.note).slice(0, 1000), images: [], time: new Date().toISOString() }));
      }
      fs.writeFileSync(path.join(dir, "checked.txt"), new Date().toISOString()); // wait-flags.js: the session may close its tabs now
      checking.delete(job.id); viewCache.delete(job.id); ok();
    };
    if (!claude(job.id, ["-p", p, "--model", MODEL.check, "--tools", "Read,Write,Glob,Grep", "--output-format", "stream-json", "--verbose", "--permission-mode", "acceptEdits", "--add-dir", dir], "log-check.jsonl", done)) done();
  }));
}

const viewCache = new Map(); // id -> { mtime, at, value }
const NET_DROP = /stopped arriving|connection (lost|error|reset|closed)|ECONNRESET|ETIMEDOUT|socket hang up|fetch failed|overloaded|no verdict/i;
async function finish(id, err, stream = {}) {
  running.delete(id);
  const job = readJob(id);
  if (job.status === "cancelled") return pump();
  await checking.get(id); // its fix flags must land (and its log close) before the folder moves
  if (job.lib === "report") { collectReport(job, err, stream); saveJob(job); viewCache.delete(id); return pump(); } // nothing to publish or learn
  collect(job, err);
  if (job.status === "done") try { planSave(job); } catch {}
  // A dropped API connection (flaky network, many jobs at once) gets one automatic retry before the job fails.
  if (job.status === "failed" && !job.netRetried && NET_DROP.test(String(err || ""))) {
    job.netRetried = true; job.status = "queued"; job.error = null; delete job.finished;
    fs.appendFileSync(path.join(jobDir(id), "progress.txt"), "The connection to Claude dropped. Trying again once.\n");
    saveJob(job); viewCache.delete(id); return pump();
  }
  delete job.openUntil;
  try { await fileUnder(job); } catch (e) { console.error("Couldn't move job " + id + ": " + e.message); } // stays where it is
  try { publishPosts(job); } catch (e) { console.error("Couldn't copy posts of " + id + ": " + e.message); }
  saveJob(job); // after the move, so "done" always means the post is in its final folder
  // A flag the session never got to (it arrived as the job was ending) becomes a change request on that version.
  // Every note gets an answer, so none is left "waiting" after the job ends.
  const late = new Set(); // notes answered here, not by the session: the change job they become logs them itself
  const answer = (fl, text) => { late.add(fl.k); fs.writeFileSync(path.join(jobDir(id), "flags", `flag-${fl.k}.done.txt`), text); };
  for (const fl of readFlags(jobDir(id)).filter((x) => !x.reply)) {
    if (fl.kind === "ask") { answer(fl, "The job finished before Claude could answer. Use Change on a post to act on it."); continue; }
    if (fl.kind === "stop") { answer(fl, `Stopped. ${job.status === "failed" ? "Nothing was made." : "The job has ended."}`); continue; }
    const f = `result-${fl.version}.png`;
    if (!job.results.includes(f)) { answer(fl, "The job ended before this version was made, so there was nothing to fix."); continue; }
    try { createJob({ changes: fl.note, files: [f] }, job); fl.reply = "This came in as the job ended, so it was started as a change request (see the new tab)."; late.add(fl.k); fs.writeFileSync(path.join(jobDir(id), "flags", `flag-${fl.k}.done.txt`), fl.reply); }
    catch (e) { console.error("Couldn't turn flag into a change: " + e.message); }
  }
  viewCache.delete(id); // the flag replies above land after saveJob(), so drop any card cached in between
  logLessons(job, late);
  if (job.brand) try { tidyJob(jobDir(id), job, postsDir(job), path.dirname(JOBS)); } catch (e) { console.error("Couldn't tidy job " + id + ": " + e.message); } // posts live in posts\ now
  pump();
}
// Change requests and fixes are lessons too: one line each in <Company>\lessons\corrections.md, then a learner run.
function logLessons(job, late = new Set()) {
  if (!job.brand || job.status !== "done") return;
  const d = companyDir(job.brand);
  let n = 0; const t = job.lib === "thumbnails" ? "thumbnail " : ""; // the learner keeps thumbnail lessons apart from post lessons
  if (job.kind === "change" && job.changes) n += learn.logCorrection(d, { job: job.id, kind: t + "change", target: (job.baseResults || []).map((f) => path.basename(f)).join(", ") || "-", text: job.changes });
  for (const fl of readFlags(jobDir(job.id)).filter((x) => x.kind === "fix" && x.by !== "checker" && x.reply && !late.has(x.k))) n += learn.logCorrection(d, { job: job.id, kind: t + "fix", target: `result-${fl.version}.png`, text: fl.note });
  // Notes to Claude ("I don't like any of these") teach as much as fixes do; none of them becomes a change job.
  for (const fl of readFlags(jobDir(job.id)).filter((x) => x.kind === "ask" && x.by !== "checker")) n += learn.logCorrection(d, { job: job.id, kind: t + "chat", target: fl.version ? `result-${fl.version}.png` : "all versions", text: fl.note });
  if (n) learn.queueLearn({ companyDir: d, slug: job.brand, mode: "corrections", target: "-", agentsDir: AGENTS, claudeBin: bin() });
  // A blog teaches the company its language: the learner files words, phrasing and structure (not the text itself).
  const blog = path.join(jobDir(job.id), "blog.md");
  if (t && job.kind !== "change" && fs.existsSync(blog)) learn.queueLearn({ companyDir: d, slug: job.brand, mode: "content", target: `${blog} (the company's own blog article: learn its language, phrasing, structure and stated services into content-language.md and services.md; never copy the article)`, agentsDir: AGENTS, claudeBin: bin() });
}
// Reads result.json into the job (on session end, and early while the session stays open for changes).
function collect(job, err) {
  const dir = jobDir(job.id);
  let res = {};
  try { res = JSON.parse(fs.readFileSync(path.join(dir, "result.json"), "utf8")); } catch {}
  job.results = (res.files || []).map((f) => path.basename(f)).filter((f) => fs.existsSync(path.join(dir, f)));
  if (!job.results.length) job.results = fs.readdirSync(dir).filter((f) => /^result-\d+\.png$/.test(f)).sort();
  job.brand = res.brand || job.brand;
  if (job.lib === "thumbnails" && res.slug && !job.blogSlug) job.blogSlug = String(res.slug).slice(0, 120);
  job.summary = res.summary || null;
  job.error = res.error || (job.results.length ? null : err || "No posts were produced. See the progress notes.");
  job.status = job.error && !job.results.length ? "failed" : "done";
  job.finished = job.finished || new Date().toISOString();
}
// result.json written (first time, or again after a fix): publish the posts now, while the session waits 5 min
// for flags. The folder is moved under its company only when the session ends (it is still in use).
function early(id) {
  let mt; try { mt = fs.statSync(path.join(jobDir(id), "result.json")).mtimeMs; } catch { return; }
  const job = readJob(id);
  if (job.status === "cancelled" || job.resultAt === mt) return;
  collect(job, null);
  if (job.status !== "done") return; // nothing made: let the session end normally
  job.resultAt = mt; job.openUntil = new Date(Date.now() + 5 * 60e3).toISOString();
  if (job.kind !== "change" && job.lib !== "thumbnails" && !job.checked) { job.checked = true; check(job); } // once: not again after its own fixes
  try { publishPosts(job); } catch (e) { console.error("Couldn't copy posts of " + id + ": " + e.message); }
  saveJob(job); viewCache.delete(id); pump();
}
// Flags the user raised on a running job: flags\flag-<k>.json from the app, flag-<k>.done.txt from the session.
function readFlags(dir) {
  const fd = path.join(dir, "flags");
  if (!fs.existsSync(fd)) return [];
  return fs.readdirSync(fd).filter((f) => /^flag-\d+\.json$/.test(f)).map((f) => {
    const k = /\d+/.exec(f)[0], done = path.join(fd, `flag-${k}.done.txt`);
    return { k: +k, seen: fs.existsSync(path.join(fd, `flag-${k}.seen.txt`)), ...JSON.parse(fs.readFileSync(path.join(fd, f), "utf8")), reply: fs.existsSync(done) ? fs.readFileSync(done, "utf8").trim() : null };
  }).sort((a, b) => a.k - b.k);
}

// Job ids whose Claude session (claude.exe with the job folder in its prompt) is still alive.
function liveSessions() {
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    "Get-CimInstance Win32_Process -Filter \"Name='claude.exe'\" | ForEach-Object { $_.CommandLine }"], { windowsHide: true, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return new Set((r.stdout || "").match(/\d{14}-[a-z0-9]{4}/g) || []);
}
// Ends a job's Claude session even when this app didn't start it (the app was restarted meanwhile).
function killSession(id) {
  spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    "Get-CimInstance Win32_Process -Filter \"Name='claude.exe'\" | Where-Object { $_.CommandLine -like ('*' + $env:BPS_JOB + '*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"],
    { env: { ...process.env, BPS_JOB: id }, windowsHide: true });
}
// A job left "running" by a previous app session: if its Claude session survived (only the app restarted), wait
// for its result.json; if the session is gone, close the job now with whatever it finished.
const orphans = new Set([...dirs.keys()].filter((id) => { try { return readJob(id).status === "running"; } catch { return false; } }));
const DEAD_TURN = "This turn stopped because the studio was closed or restarted while Claude worked on it. Use Try again.";
const DEAD = "This post stopped because the studio was closed or restarted while it was being made, which ended its Claude session. Use Try again.";
setInterval(() => {
  if (!orphans.size) return;
  const alive = liveSessions();
  for (const id of orphans) {
    let rj = null; try { rj = readJob(id); } catch {}
    if (rj?.lib === "report") { // its result.json lands before the reply: wait for the session to end, then read its log
      if (!alive.has(id)) { orphans.delete(id); const st = turnFromLog(rj); finish(id, st.done ? null : DEAD_TURN, st); }
      continue;
    }
    if (fs.existsSync(path.join(jobDir(id), "result.json"))) { orphans.delete(id); finish(id, null); }
    else if (!alive.has(id)) { orphans.delete(id); finish(id, DEAD); }
  }
}, 5000);

function send(res, status, type, body) { res.writeHead(status, { "Content-Type": type }); res.end(body); }
const json = (res, status, obj) => send(res, status, "application/json", JSON.stringify(obj));
// Images: the browser keeps them and only asks "changed?" (ETag = size+mtime), so a reload costs a 304, not 1.6 MB.
// Grid previews: a 480 px WebP (~30 KB instead of ~1.6 MB), made once by ffmpeg in the background and kept in
// app/.thumbs (never in the posts folder) as <slug>~<post file>~<size>-<mtime>.webp, so an edited post gets a new one.
// Nothing is deleted: the preview of a deleted or edited post moves to .thumbs\leftovers\ (the user clears it).
// A test run with its own BPS_HOME keeps its previews there, so its start-up sweep never touches the real ones.
const THUMBS = process.env.BPS_HOME ? path.join(JOBS, ".thumbs") : path.join(__dirname, ".thumbs");
const LEFTOVERS = path.join(THUMBS, "leftovers");
// Preview key: the slug for posts, <slug>_t for thumbnails (so the two libraries never share a preview).
const pkey = (slug, lib = "posts") => lib === "thumbnails" ? slug + "_t" : slug;
const unkey = (key) => /_t$/.test(key) ? { slug: key.slice(0, -2), lib: "thumbnails" } : { slug: key, lib: "posts" };
const thumbName = (slug, file, st) => `${slug}~${file}~${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}.webp`;
function retireThumbs(isOld) { // moves every preview isOld(name) picks into leftovers; returns how many
  let names = []; try { names = fs.readdirSync(THUMBS, { withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name); } catch { return 0; }
  let n = 0;
  for (const name of names.filter(isOld)) try { fs.mkdirSync(LEFTOVERS, { recursive: true }); fs.renameSync(path.join(THUMBS, name), path.join(LEFTOVERS, name)); n++; } catch {}
  return n;
}
// At start: previews whose post is gone (deleted in Explorer), changed, or from an older naming -> leftovers.
// Newest first. slug/post come from the name (<slug>~<post file>~...); older random names have neither.
function leftoverList() {
  let ds = []; try { ds = fs.readdirSync(LEFTOVERS, { withFileTypes: true }); } catch { return []; }
  return ds.filter((d) => d.isFile() && d.name.endsWith(".webp")).map((d) => {
    const st = fs.statSync(path.join(LEFTOVERS, d.name)), m = /^([\w-]+)~([\w.-]+)~/.exec(d.name), k = m && unkey(m[1]);
    // "older" = the post is still there but was changed since; "deleted" = the post is gone
    const why = !m ? null : fs.existsSync(path.join(libDir(k.slug, k.lib), m[2])) ? "older" : "deleted";
    return { file: d.name, size: st.size, time: st.mtimeMs, slug: k?.slug || null, lib: k?.lib || null, post: m?.[2] || null, why };
  }).sort((a, b) => b.time - a.time);
}
// Leftovers hold only previews whose exact post is gone: deleted posts and older versions of changed posts.
// A preview of a post that is still there (also one restored from the Recycle Bin, or one with the earlier
// random name sha1(post path)-size-mtime) is put back in use under its proper name; any other moves to leftovers.
function sweepThumbs() {
  const live = new Map(); // preview name (current or earlier naming) -> current name, for every post that exists
  for (const b of brands()) for (const lib of LIBS) {
    const dir = libDir(b.slug, lib);
    let files = []; try { files = fs.readdirSync(dir).filter((f) => /^[\w-][\w.-]*\.(png|jpe?g|webp)$/i.test(f)); } catch {}
    for (const f of files) try {
      const st = fs.statSync(path.join(dir, f)), name = thumbName(pkey(b.slug, lib), f, st);
      live.set(name, name);
      live.set(`${require("crypto").createHash("sha1").update(path.join(dir, f)).digest("hex").slice(0, 16)}-${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}.webp`, name);
    } catch {}
  }
  const names = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".webp") && !e.name.endsWith(".part.webp")).map((e) => e.name); } catch { return []; } };
  let moved = 0, restored = 0;
  for (const n of names(LEFTOVERS)) if (live.has(n)) try { fs.renameSync(path.join(LEFTOVERS, n), path.join(THUMBS, live.get(n))); restored++; } catch {}
  for (const n of names(THUMBS)) if (live.get(n) !== n) try {
    if (live.has(n)) { fs.renameSync(path.join(THUMBS, n), path.join(THUMBS, live.get(n))); restored++; }
    else { fs.mkdirSync(LEFTOVERS, { recursive: true }); fs.renameSync(path.join(THUMBS, n), path.join(LEFTOVERS, n)); moved++; }
  } catch {}
  return { moved, restored };
}
let sweptAt = 0; // the Leftovers page re-checks at most every 30 s (posts deleted or restored in Explorer)
const thumbJobs = new Map(); // thumbnail path -> promise, so one post is never converted twice at once
let thumbsRunning = 0; const thumbQueue = [];
function thumb(slug, file, lib = "posts") {
  const src = path.join(libDir(slug, lib), file), key = pkey(slug, lib);
  let st; try { st = fs.statSync(src); } catch { return Promise.resolve(null); }
  const out = path.join(THUMBS, thumbName(key, file, st));
  if (fs.existsSync(out)) return Promise.resolve(out);
  if (!thumbJobs.has(out)) thumbJobs.set(out, new Promise((done) => {
    const run = () => {
      thumbsRunning++;
      fs.mkdirSync(THUMBS, { recursive: true });
      const tmp = out + ".part.webp";
      const ff = spawn(process.env.FFMPEG || "ffmpeg", ["-v", "error", "-y", "-i", src, "-vf", "scale=480:-2", "-c:v", "libwebp", "-quality", "80", tmp], { windowsHide: true });
      let ended = false;
      const end = (ok) => {
        if (ended) return; ended = true; // "error" and "close" can both fire
        thumbsRunning--; thumbJobs.delete(out); thumbQueue.shift()?.();
        try { if (ok) fs.renameSync(tmp, out); } catch { ok = false; }
        if (ok) retireThumbs((n) => n.startsWith(`${key}~${file}~`) && n !== path.basename(out)); // the post was edited: old preview out
        done(ok ? out : null);
      };
      ff.on("error", () => end(false)); // no ffmpeg: callers fall back to the full image
      ff.on("close", (code) => end(code === 0));
    };
    thumbsRunning < Math.max(2, os.cpus().length - 2) ? run() : thumbQueue.push(run);
  }));
  return thumbJobs.get(out);
}
function sendFile(req, res, f, headers = {}) {
  let st; try { st = fs.statSync(f); } catch { return send(res, 404, "text/plain", "not found"); }
  if (!st.isFile()) return send(res, 404, "text/plain", "not found");
  const etag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`;
  const base = { "Content-Type": TYPES[path.extname(f).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-cache", ETag: etag, "Accept-Ranges": "bytes", ...headers };
  if (req.headers["if-none-match"] === etag) { res.writeHead(304, base); return res.end(); }
  // One part of the file: a player asks for it to skip ahead, and iPhones play no sound without it.
  const part = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
  if (part) {
    const start = +part[1], end = Math.min(part[2] ? +part[2] : st.size - 1, st.size - 1);
    if (start > end) { res.writeHead(416, { "Content-Range": `bytes */${st.size}` }); return res.end(); }
    res.writeHead(206, { ...base, "Content-Range": `bytes ${start}-${end}/${st.size}`, "Content-Length": end - start + 1 });
    return fs.createReadStream(f, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...base, "Content-Length": st.size });
  fs.createReadStream(f).pipe(res);
}
function readBody(req) {
  return new Promise((ok, fail) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > MAX_BODY) { req.destroy(); fail(Object.assign(new Error("Upload too large (80 MB max)."), { status: 413 })); } else chunks.push(c); });
    req.on("end", () => { try { ok(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch { fail(Object.assign(new Error("Bad request."), { status: 400 })); } });
  });
}
// A finished job's card never changes until its job.json does, but rebuilding it costs about a dozen
// sync fs calls (readdir/readFile/stat), and /api/jobs rebuilds 300 of them on every poll - roughly
// 4000 blocking calls that freeze the whole server, so uploads from the receiver window time out.
// Cache the finished ones, keyed on job.json's mtime: every change made through the app calls
// saveJob(), so the key moves on its own. The TTL is only for other files changed by hand in Explorer.
const VIEW_TTL = 60000;
// The company posts folder is in the key too: deleting a post there in Explorer changes that folder, not job.json.
const jobStamp = (id) => {
  let posts = 0; for (const l of LIBS) try { posts += fs.statSync(path.join(jobDir(id), "..", "..", l)).mtimeMs; } catch {}
  try { return fs.statSync(path.join(jobDir(id), "job.json")).mtimeMs + ":" + posts; } catch { return 0; }
};
// The cancel button's work, also used by Settings > Stop all jobs.
function stopJob(job) {
  if (job.status !== "queued" && job.status !== "running") return;
  job.status = "cancelled"; job.error = "Cancelled."; saveJob(job);
  const c = running.get(job.id), browser = c && job.lib !== "report" && fs.existsSync(path.join(jobDir(job.id), "prompt.txt"));
  if (!c) { orphans.delete(job.id); killSession(job.id); } else if (!browser) c.kill();
  for (const fl of readFlags(jobDir(job.id)).filter((x) => !x.reply)) // nothing left "waiting" on a stopped job
    fs.writeFileSync(path.join(jobDir(job.id), "flags", `flag-${fl.k}.done.txt`), "Stopped: you stopped the whole job.");
  if (browser) { // the job's own session closes its tabs, then ends; stopped anyway after 2 minutes
    const fd = path.join(jobDir(job.id), "flags"); fs.mkdirSync(fd, { recursive: true });
    fs.writeFileSync(path.join(fd, `flag-${readFlags(jobDir(job.id)).length + 1}.json`), JSON.stringify({ version: 0, kind: "cancel", note: "Cancelled by the user.", images: [], time: new Date().toISOString() }));
    const cf = path.join(fd, `flag-${readFlags(jobDir(job.id)).length}.done.txt`);
    setTimeout(() => { c.kill(); if (!fs.existsSync(cf)) fs.writeFileSync(cf, "Cancelled."); }, 120e3); // never left "waiting"
  }
}
const settled = (job) => job.status === "done" || job.status === "failed" || job.status === "cancelled";
const cacheHit = (id, mtime) => {
  const hit = viewCache.get(id);
  return hit && hit.mtime === mtime && mtime && Date.now() - hit.at < VIEW_TTL ? hit.value : null;
};
function publicJob(job) {
  const open = running.has(job.id) && job.status === "done"; // posts done, its Claude still open for changes
  return open ? { ...publicJobCached(job), open: true } : publicJobCached(job);
}
function publicJobCached(job) {
  if (!settled(job) || running.has(job.id)) return buildPublicJob(job); // still open: its posts can be redone any moment
  const mtime = jobStamp(job.id);
  const hit = cacheHit(job.id, mtime);
  if (hit) return hit;
  const value = buildPublicJob(job);
  if (mtime) viewCache.set(job.id, { mtime, at: Date.now(), value });
  return value;
}
// For the list: check the stamp before readJob(), so a cached card costs one statSync instead of a file read.
function publicJobById(id) {
  const hit = cacheHit(id, jobStamp(id));
  return hit ? (running.has(id) && hit.status === "done" ? { ...hit, open: true } : hit) : publicJob(readJob(id));
}
function buildPublicJob(job) {
  const dir = jobDir(job.id);
  let progress = "";
  try { progress = fs.readFileSync(path.join(dir, "progress.txt"), "utf8").trim().split("\n").slice(-60).join("\n"); } catch {} // enough to find each version's latest note
  // Show finished posts while the job is still running, so the user sees each one as it lands.
  const live = job.results.length ? job.results : fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^result-\d+\.png$/.test(f)).sort() : [];
  // A post the user deleted from <Company>\posts\ is hidden here too (its working copy stays in essentials).
  const kept = live.filter((f) => !(job.deleted || []).includes(f) && (!job.posts?.[f] || fs.existsSync(path.join(postsDir(job), job.posts[f]))));
  // For the progress panel: how many ChatGPT images have reached the app so far.
  const received = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^raw-\d+\.(png|jpe?g|webp)$/.test(f)).length : 0;
  // Each version's ChatGPT conversation, so a card can link to it (only real chatgpt.com addresses).
  const chats = {};
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    const m = /^chat-(\d+)\.txt$/.exec(f); if (!m) continue;
    const u = fs.readFileSync(path.join(dir, f), "utf8").trim();
    if (/^https:\/\/chatgpt\.com\/c\/[\w-]+$/.test(u)) chats[m[1]] = u;
  }
  // A redone post keeps its file name; its time tells the page to load the new image.
  const vers = Object.fromEntries(kept.map((f) => { try { return [f, Math.round(fs.statSync(resultFile(job, f)).mtimeMs)]; } catch { return [f, 0]; } }));
  const exports = {}; // result-N.png -> export-N.<format>: what Download gives (only when the job chose a format)
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) { const e = /^export-(\d+)\.(png|jpg|webp)$/.exec(f); if (e && f !== "export-" + e[1] + ".png") exports[`result-${e[1]}.png`] = f; }
  const liveJob = job.status === "running" || job.status === "queued";
  const fin = job.brand ? learn.finalizedSet(companyDir(job.brand)) : new Set(), dis = job.brand ? learn.dislikedSet(companyDir(job.brand)) : new Set();
  return { ...job, inbox: job.lib === "report" ? readInbox(dir).map((m) => ({ k: m.k, reply: m.reply })) : undefined, exports, baseResults: undefined, baseCount: (job.baseResults || []).length, models: readModels(dir), working: [...(working.get(job.id) || [])], results: kept, vers, finalized: kept.filter((f) => fin.has(job.posts?.[f])), disliked: kept.filter((f) => dis.has(job.posts?.[f])), progress, received, flags: readFlags(dir), chats,
    stages: liveJob ? versionStages(dir) : undefined, timing: liveJob ? timingStats() : undefined };
}
// When each version reached each step, from its own files: chat-N (prompt sent), raw-N (image in), result-N (done).
function versionStages(dir) {
  const st = {};
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    const m = /^(chat|raw|result)-(\d+)\.\w+$/.exec(f); if (!m) continue;
    (st[m[2]] ||= {})[m[1]] = fs.statSync(path.join(dir, f)).mtimeMs;
  }
  return st;
}
// How long the steps really took on earlier finished jobs (medians, ms), per version number where there's enough data:
// toImage = job start -> image in, sendToImage = prompt sent -> image in, finish = image in -> finished post.
let timingCache = { at: 0, value: null };
function timingStats() {
  if (Date.now() - timingCache.at < 60e3) return timingCache.value;
  const med = (a) => (a.length ? a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
  const toImage = {}, sendToImage = [], finish = [];
  for (const id of dirs.keys()) {
    let job; try { job = readJob(id); } catch { continue; }
    if (job.status !== "done" || !job.started) continue;
    const t0 = new Date(job.started).getTime();
    for (const [n, s] of Object.entries(versionStages(jobDir(id)))) {
      if (s.raw && s.raw > t0 && s.raw - t0 < 2 * 3600e3) (toImage[n] ||= []).push(s.raw - t0);
      if (s.chat && s.raw > s.chat && s.raw - s.chat < 3600e3) sendToImage.push(s.raw - s.chat);
      if (s.result && s.raw && s.result > s.raw && s.result - s.raw < 3600e3) finish.push(s.result - s.raw);
    }
  }
  const all = Object.values(toImage).flat();
  const value = {
    samples: all.length,
    toImage: Object.fromEntries(Object.entries(toImage).filter(([, a]) => a.length >= 3).map(([n, a]) => [n, med(a)])),
    toImageAll: med(all) ?? 6 * 60e3, // until there is history: a typical ChatGPT image
    sendToImage: med(sendToImage), finish: med(finish) ?? 90e3,
  };
  timingCache = { at: Date.now(), value };
  return value;
}

// ChatGPT's page security blocks sending images to localhost, so the job saves each image into Downloads as
// "bpstudio-<jobId>-raw-N.<ext>" and this mover files it into that job's folder, leaving Downloads clean.
const DOWNLOADS = path.join(os.homedir(), "Downloads");
function moveDownloads() {
  let names = [];
  try { names = fs.readdirSync(DOWNLOADS); } catch { return; }
  for (const n of names) {
    const m = /^bpstudio-([\w-]+?)-(raw-\d+\.(?:png|jpe?g|webp))$/.exec(n);
    if (!m || !dirs.has(m[1])) continue;
    try { fs.renameSync(path.join(DOWNLOADS, n), path.join(jobDir(m[1]), m[2])); } catch {} // still being written: next pass
  }
}
setInterval(moveDownloads, 2000); // fallback only; the receiver window below is the main route

// Images handed over by the /receive window (same origin as this app, so no CORS is involved).
function saveUpload(req, res, id, name) {
  let job = null;
  try { job = readJob(id); } catch {}
  const bad = (msg) => json(res, 400, { error: msg });
  if (!job || job.status === "cancelled" || (!["running", "queued"].includes(job.status) && !running.has(id))) return bad("That job is not running."); // "done" with its session open: a redone image
  if (!/^raw-\d+\.(png|jpg|jpeg|webp)$/.test(name)) return bad("Name must be raw-N.png/jpg/webp.");
  const host = req.headers.origin;
  if (host && !studioOrigin(host)) return bad("Uploads come from the app's receiver window only.");
  const chunks = []; let size = 0;
  req.on("data", (c) => { size += c.length; if (size <= 40 * 1024 * 1024) chunks.push(c); });
  req.on("end", () => {
    const buf = Buffer.concat(chunks);
    const isImage = buf.length > 1000 && (buf.readUInt32BE(0) === 0x89504e47 || buf.readUInt16BE(0) === 0xffd8 || buf.toString("ascii", 8, 12) === "WEBP");
    if (!isImage || size > 40 * 1024 * 1024) return bad("Not an image.");
    fs.writeFileSync(path.join(jobDir(id), name), buf);
    json(res, 200, { saved: name, bytes: buf.length });
  });
}

// Studio screen themes only: nothing here reaches a job, a prompt or an image. Every folder with a theme.css is listed in Settings.
const THEMES = path.join(__dirname, "themes");
function themedPage() {
  const list = (fs.existsSync(THEMES) ? fs.readdirSync(THEMES) : []).filter((id) => /^[\w-]+$/.test(id) && fs.existsSync(path.join(THEMES, id, "theme.css")))
    .map((id) => [id, /\/\*\s*name:\s*([^*<]+?)\s*\*\//.exec(fs.readFileSync(path.join(THEMES, id, "theme.css"), "utf8"))?.[1] || id]);
  const add = `<meta name="studio-token" content="${STUDIO_TOKEN}"><script>window.THEMES = ${JSON.stringify(list)};</script>` + list.map(([id]) => `<link rel="stylesheet" href="/themes/${id}/theme.css">`).join("");
  return fs.readFileSync(path.join(__dirname, "index.html"), "utf8").replace("</head>", () => add + "</head>"); // after the page's own styles, so a theme wins
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    const p = decodeURIComponent(url.pathname);
    if (await require("./updates").handle(req, res, p, { json, readBody, busy: () => running.size + orphans.size + checking.size > 0 })) return;
    if (await require("./notion-key").handle(req, res, p, { json, readBody })) return;
    if (await require("./drive-key").handle(req, res, p, { json, readBody })) return;
    if (await voice.handle(req, res, p, { readBody, json, claudeBin, brands })) return; // mic buttons: app/voice.js
    if (req.method === "GET" && p === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }); // always the latest UI
      return res.end(themedPage());
    }
    const th = /^\/themes\/([\w-]+)\/([\w-]+\.(css|svg|png|jpg|webp))$/.exec(p); // one folder per theme: app/themes/README.md
    if (req.method === "GET" && th && fs.existsSync(path.join(THEMES, th[1], th[2]))) {
      res.writeHead(200, { "Content-Type": { css: "text/css; charset=utf-8", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", webp: "image/webp" }[th[3]], "Cache-Control": "no-cache" });
      return fs.createReadStream(path.join(THEMES, th[1], th[2])).pipe(res);
    }
    if (req.method === "GET" && p === "/api/pc") { res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" }); return res.end(PC_ID); }
    if (req.method === "GET" && p === "/api/jobs") { // shortcut: the 300 newest feed History; page it once there are more
      const jobs = [...dirs.keys()].sort().reverse().slice(0, 300).map((id) => { try { return publicJobById(id); } catch { return null; } }).filter(Boolean);
      return json(res, 200, jobs);
    }
    if (req.method === "GET" && p === "/receive") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      return res.end(fs.readFileSync(path.join(__dirname, "receive.html")));
    }
    let up = /^\/api\/jobs\/([\w-]+)\/upload$/.exec(p);
    if (req.method === "POST" && up) return saveUpload(req, res, up[1], url.searchParams.get("name") || "");
    if (req.method === "GET" && p === "/sw.js") { // phone alerts; at the root so it covers the whole page
      res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache" });
      return res.end(fs.readFileSync(path.join(__dirname, "sw.js")));
    }
    if (req.method === "GET" && p === "/inter.ttf") {
      res.writeHead(200, { "Content-Type": "font/ttf", "Cache-Control": "max-age=604800" });
      return fs.createReadStream(path.join(BPG, "fonts", "Inter", "Inter-VariableFont_opsz,wght.ttf")).pipe(res);
    }
    if (req.method === "GET" && p === "/api/brands") return json(res, 200, brands());
    if (req.method === "GET" && p === "/identify.js") { // the one company-matching code, shared by the page, the server and the workflow
      res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
      return res.end(fs.readFileSync(path.join(BPG, "workflow", "identify.js")));
    }
    if (req.method === "GET" && p === "/api/companies") // every company with how many posts its posts folder holds
      return json(res, 200, brands().map((b) => { const ps = folderPosts(b.slug, false); return { ...b, count: ps.length, latest: ps[0]?.time || null, tlatest: folderPosts(b.slug, false, "thumbnails")[0]?.time || null, cover: ps[0]?.file || null, icon: favicon(b.slug) ? Math.round(fs.statSync(favicon(b.slug)).mtimeMs) : 0 }; })); // icon = version, so a refetched icon isn't served from cache
    const fv = /^\/favicon\/([\w-]+)$/.exec(p); // (?v=<version> in the query is only for the browser cache) // each company's site icon, saved by app/fetch-favicons.js
    if (req.method === "GET" && fv && favicon(fv[1])) {
      const f = favicon(fv[1]);
      res.writeHead(200, { "Content-Type": { ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".jpg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" }[path.extname(f)] || "application/octet-stream", "Cache-Control": "max-age=86400" });
      return fs.createReadStream(f).pipe(res);
    }
    // A company's library: /api/posts/<slug>/... or /api/thumbnails/<slug>/... (same actions for both).
    const lm = /^\/api\/(posts|thumbnails)\/([\w-]+)(?:\/(changes|missing-final|finalize|dislike|delete|reveal|copy|week))?$/.exec(p);
    if (lm) {
      const [, lib, slug, act] = lm, known = (file) => folderPosts(slug, false, lib).some((x) => x.file === file), dir = libDir(slug, lib);
      if (req.method === "GET" && !act) return json(res, 200, folderPosts(slug, true, lib));
      if (req.method === "GET" && act === "missing-final" && brands().some((b) => b.slug === slug)) return json(res, 200, learn.missingFinal(companyDir(slug), lib)); // finalized ones deleted in Explorer, still unmarkable
      if (req.method === "POST" && act === "changes") { // Change on any file in the folder, including ones made in Claude chats
        const body = await readBody(req);
        if (!known(body.file)) return json(res, 400, { error: "Unknown post." });
        const parent = { id: null, brand: slug, results: [body.file], dir, lib, week: folderPosts(slug, true, lib).find((x) => x.file === body.file)?.week, blogSlug: lib === "thumbnails" ? body.file.replace(/((-changed)?-v\d+)?\.\w+$/, "") : undefined };
        return json(res, 201, publicJob(createJob({ ...body, files: [body.file] }, parent)));
      }
      if (req.method === "POST" && act === "finalize") {
        const { file, on } = await readBody(req);
        const gone = !on && brands().some((b) => b.slug === slug) && learn.missingFinal(companyDir(slug), lib).some((x) => x.file === file);
        if (gone) return json(res, 200, finalize(slug, file, false, null, lib));
        if (!known(file)) return json(res, 400, { error: "Unknown post." });
        return json(res, 200, finalize(slug, file, !!on, folderPosts(slug, true, lib).find((x) => x.file === file)?.job, lib));
      }
      if (req.method === "POST" && act === "dislike") {
        const { file, on, reason } = await readBody(req);
        if (!known(file)) return json(res, 400, { error: "Unknown post." });
        return json(res, 200, dislike(slug, file, !!on, folderPosts(slug, true, lib).find((x) => x.file === file)?.job, lib, reason));
      }
      if (req.method === "POST" && act === "delete") {
        const { file, files = [file] } = await readBody(req); // files: Select mode sends them all, one PowerShell for all
        if (!Array.isArray(files) || !files.length || !files.every(known)) return json(res, 400, { error: "Unknown post." });
        const left = files.length === 1 ? +!recycle(path.join(dir, files[0])) : recycleMany(files.map((f) => path.join(dir, f)));
        const gone = files.filter((f) => !fs.existsSync(path.join(dir, f)));
        retireThumbs((n) => gone.some((f) => n.startsWith(`${pkey(slug, lib)}~${f}~`)));
        for (const f of gone) try { setWeek(slug, lib, f); } catch {} // a later thumbnail may take this name
        if (gone.length) try { setUploaded(slug, lib, Object.fromEntries(gone.map((f) => [f, null]))); } catch {} // its Drive copy stays; only the mark goes
        if (left) return json(res, 500, { error: files.length === 1 ? "Couldn't move it to the Recycle Bin." : `${left} couldn't be moved to the Recycle Bin.`, left });
        return json(res, 200, { ok: true });
      }
      if (req.method === "POST" && act === "week") {
        const { file, week } = await readBody(req);
        if (!known(file) || !WEEK.test(week || "")) return json(res, 400, { error: "Unknown post or week." });
        setWeek(slug, lib, file, week);
        return json(res, 200, { file, week });
      }
      if (req.method === "POST" && act === "copy") {
        const { file } = await readBody(req);
        if (!known(file)) return json(res, 400, { error: "Unknown post." });
        return await copyFile(path.join(dir, file)) ? json(res, 200, { ok: true }) : json(res, 500, { error: "Couldn't copy it." });
      }
      if (req.method === "POST" && act === "reveal") {
        const { file } = await readBody(req);
        if (!known(file)) return json(res, 400, { error: "Unknown post." });
        return reveal(path.join(dir, file)) ? json(res, 200, { ok: true }) : json(res, 404, { error: "The file isn't there any more." });
      }
    }
    // Upload to the team Drive (gws CLI): week folders, then finalized posts/thumbnails. One drive call chain at a time.
    if (p === "/api/drive/weeks" || p === "/api/drive/upload" || p === "/api/drive/unpublish" || /^\/api\/reports\/\w+\/drive$/.test(p)) {
      const root = drive.rootId();
      if (!root) return json(res, 409, { error: "Connect Google Drive first: Settings > Google Drive.", setup: true });
      const send = (work, code = 200) => { const t = driveQueue.then(work); driveQueue = t.catch(() => {}); inFlight++; t.then(done1, done1);
        return t.then((r) => json(res, code, r), (e) => json(res, e.setup ? 409 : 500, { error: e.message, setup: !!e.setup })); };
      const origin = req.headers.origin; // only the Studio page itself may start Drive changes (files leave the PC)
      if (req.method !== "GET" && origin && !studioOrigin(origin)) return json(res, 403, { error: "Drive uploads come from the Studio page only." });
      if (req.method === "GET" && p === "/api/drive/weeks") return send(async () => ({ weeks: await drive.listWeeks(root), current: drive.isoWeek(new Date()) }));
      if (req.method === "POST" && p === "/api/drive/weeks") return send(() => drive.newWeek(root), 201);
      if (req.method !== "POST") return json(res, 405, { error: "POST only." });
      const body = await readBody(req);
      if (p === "/api/drive/unpublish") { // trash the Drive copy the Studio made; the post stays in the Studio
        const { lib, slug, file } = body;
        if (!LIBS.includes(lib) || !brands().some((b) => b.slug === slug)) return json(res, 400, { error: "Unknown post." });
        if (!readUploaded(slug)[lib + "/" + file]?.id) return json(res, 400, { error: "This post isn't published from the Studio." });
        return send(async () => {
          const e = readUploaded(slug)[lib + "/" + file]; // read again in the queue: an upload just before may have changed it
          if (!e?.id) return { ok: true };
          // Gone from Drive for good (deleted forever, no access): nothing to trash, so the mark goes too.
          try { await drive.trash(e.id); } catch (err) { if (!/not found|404/i.test(err.message)) throw err; }
          setUploaded(slug, lib, { [file]: null }); return { ok: true, week: e.week };
        });
      }
      if (!body.weekId || typeof body.weekId !== "string") return json(res, 400, { error: "Pick a week." });
      // names = { "<file>": "<name on Drive>" }: only those files go again, under the new name (never a path, same type).
      const names = body.names;
      if (names !== undefined && !(names && typeof names === "object" && Object.entries(names).every(([f, n]) => typeof n === "string" && n.length <= 180 && !/[\/]/.test(n) && path.extname(n).toLowerCase() === path.extname(f).toLowerCase() && n.length > path.extname(n).length)))
        return json(res, 400, { error: "That name can't be used. Keep the file type, and use no / or \ signs." });
      const renamed = (items) => names ? items.filter((i) => Object.hasOwn(names, path.basename(i.file))).map((i) => ({ ...i, as: names[path.basename(i.file)] })) : items;
      if (p === "/api/drive/upload") {
        const { lib, slug, files } = body, list = LIBS.includes(lib) ? folderPosts(slug, false, lib) : [];
        if (!list.length || !Array.isArray(files) || !files.length || !files.every((f) => list.some((x) => x.file === f))) return json(res, 400, { error: "Unknown post." });
        const fin = files.filter((f) => list.find((x) => x.file === f).finalized), sub = lib === "thumbnails" ? ["thumbnails", companyFolder(slug)] : ["posts"];
        const items = renamed(fin.map((f) => ({ file: path.join(libDir(slug, lib), f), sub })));
        return send(async () => {
          const { ids = {}, ...r } = await drive.upload({ weekId: body.weekId, items });
          // Only files the Studio uploaded itself count as Published (a same-name file on Drive may be someone else's).
          const week = String(body.weekName || "Drive").slice(0, 40);
          const marks = Object.fromEntries(items.filter((i) => ids[i.as || path.basename(i.file)]).map((i) => [path.basename(i.file), { week, id: ids[i.as || path.basename(i.file)] }]));
          // The files are on Drive now: a broken uploaded.json must not turn that into an error (a retry would make copies).
          if (Object.keys(marks).length) try { setUploaded(slug, lib, marks); } catch (e) { console.error("uploaded.json:", e.message); }
          return { ...r, notFinal: files.filter((f) => !fin.includes(f)) };
        });
      }
      const key = /^\/api\/reports\/(\w+)\/drive$/.exec(p)[1]; // only Ocean Pulse has a carousel (design)
      const e = key === "pulse" && editions(key).find((x) => x.pdf.toLowerCase() === String(body.pdf || "").toLowerCase());
      if (!e || !e.final) return json(res, 400, { error: "Only a final Ocean Pulse edition can be uploaded." });
      return send(() => drive.upload({ weekId: body.weekId, items: renamed(e.finals.map((file) => ({ file, sub: ["carousel", companyFolder(reportOf(key).brand)] }))) }));
    }
    // Full images /posts|thumbnails/<slug>/<file>; previews /thumb (posts) and /tthumb (thumbnails).
    const fp = /^\/(posts|thumb|thumbnails|tthumb)\/([\w-]+)\/([^\\/:]+)$/.exec(p); // any file name Aashish gives, never a path
    // Checked by name, not by listing the whole folder (that made every image cost ~300 job.json reads).
    if (req.method === "GET" && fp && /^[^.].*\.(png|jpe?g|webp)$/i.test(fp[3]) && brands().some((b) => b.slug === fp[2])) {
      const lib = fp[1] === "thumbnails" || fp[1] === "tthumb" ? "thumbnails" : "posts", f = path.join(libDir(fp[2], lib), fp[3]);
      return sendFile(req, res, fp[1].endsWith("thumb") ? (await thumb(fp[2], fp[3], lib)) || f : f); // no preview -> the full image
    }
    if (req.method === "GET" && p === "/api/reports") return json(res, 200, REPORTS.map((r) => ({ key: r.key, name: r.name, brand: r.brand, drop: r.drop, accept: r.accept, dir: r.dir })));
    const re = req.method === "GET" && /^\/api\/reports\/(\w+)\/editions$/.exec(p);
    if (re) return reportOf(re[1]) ? json(res, 200, editions(re[1])) : json(res, 404, { error: "Unknown report." });
    const ro = req.method === "POST" && /^\/api\/reports\/(\w+)\/open$/.exec(p);
    if (ro) { // Earlier reports row: PDF / InDesign / folder icons. Only a file an edition lists can be opened.
      if (!reportOf(ro[1])) return json(res, 404, { error: "Unknown report." });
      const b = await readBody(req), e = editions(ro[1]).find((x) => x.pdf && x.pdf.toLowerCase() === String(b.pdf || "").toLowerCase());
      const f = e && { pdf: e.pdf, indd: e.indd, folder: path.dirname(e.pdf) }[b.what];
      if (!f) return json(res, 400, { error: "Nothing to open." });
      if (!fs.existsSync(f)) return json(res, 404, { error: "The file isn't there any more." });
      if (!process.env.BPS_OPEN_DRY) spawn("explorer.exe", [path.resolve(f)], { detached: true, stdio: "ignore" }).unref();
      return json(res, 200, { ok: true });
    }
    if (req.method === "POST" && p === "/api/jobs") return json(res, 201, publicJob(createJob(await readBody(req))));
    if (req.method === "POST" && p === "/api/notion/fetch") { // Create > Post > Fetch from Notion (read-only): app/notion-week.js
      try {
        const plan = { ...notion.toPlan(await require("./notion-key").fetchWeeks()), fetched: new Date().toISOString() };
        try { fs.writeFileSync(NOTION_LAST, JSON.stringify(plan)); } catch {} // the "Last fetch" button reads this, no Notion call
        return json(res, 200, plan);
      } catch (e) { return json(res, 502, { error: e.message }); }
    }
    if (req.method === "GET" && p === "/api/notion/last") {
      try { return json(res, 200, JSON.parse(fs.readFileSync(NOTION_LAST, "utf8"))); }
      catch { return json(res, 404, { error: "Nothing fetched yet. Use the Notion button first." }); }
    }
    // Settings > Stop all jobs: queued first (so none starts in a freed slot), then running; interrupted ones are closed.
    if (p === "/api/jobs/stop-all" && req.method === "POST") {
      if (req.headers["x-studio-token"] !== STUDIO_TOKEN) return json(res, 403, { error: "Only the Studio page can do this." });
      const all = [...dirs.keys()].map((id) => { try { return readJob(id); } catch { return null; } }).filter(Boolean)
        .sort((a, b) => (b.status === "queued") - (a.status === "queued"));
      let stopped = 0;
      for (const { id } of all) {
        const job = readJob(id);
        if (job.status === "queued" || job.status === "running") stopJob(job);
        else if (job.status === "failed") { job.status = "cancelled"; job.error = "Cancelled."; saveJob(job); }
        else if (running.has(id)) running.get(id).kill(); // done, its session still open for changes
        else continue;
        viewCache.delete(id); stopped++;
      }
      return json(res, 200, { stopped });
    }
    let m = /^\/api\/jobs\/([\w-]+)\/(changes|cancel|choose|retry|delete|flag|reveal|finalize|dislike|report|open)$/.exec(p);
    if (req.method === "POST" && m) {
      let job = readJob(m[1]);
      if (m[2] === "report" || m[2] === "open") {
        if (job.lib !== "report") return json(res, 400, { error: "Not a report job." });
        const b = await readBody(req);
        job = readJob(m[1]); // again after the body: a message from another tab may have queued a turn meanwhile
        const r = reportOf(job.report), ed = job.edition || {}, now = new Date().toISOString();
        if (m[2] === "open") { // Open PDF / InDesign / folder: only a path inside the report's project
          const f = { pdf: ed.pdf, indd: ed.indd, folder: ed.pdf && path.dirname(ed.pdf) }[b.what];
          if (!f) return json(res, 400, { error: "Nothing to open yet." });
          const rel = path.relative(r.dir, path.resolve(f));
          if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return json(res, 400, { error: `That file isn't in the ${r.name} folder.` });
          if (!fs.existsSync(f)) return json(res, 404, { error: "The file isn't there any more." });
          if (!process.env.BPS_OPEN_DRY) spawn("explorer.exe", [path.resolve(f)], { detached: true, stdio: "ignore" }).unref();
          return json(res, 200, { ok: true });
        }
        if (["queued", "running"].includes(job.status) || running.has(job.id)) {
          // Claude is working: the message goes to the job's inbox; the running turn reads it after each step, and
          // what it didn't get to is sent as the next message when the turn ends (see inboxTurn).
          if (b.action !== "send") return json(res, 400, { error: "Wait for the current reply." });
          const text = String(b.text || "").trim().slice(0, 4000);
          if (!text && !(b.images || []).length) return json(res, 400, { error: "Write your message or add an image first." });
          const ib = path.join(jobDir(job.id), "inbox"); fs.mkdirSync(ib, { recursive: true });
          const k = readInbox(jobDir(job.id)).length + 1, images = saveImages(job.id, b.images, `inbox-${k}`);
          const msg = { text: text || "See the attached image.", images, time: now };
          fs.writeFileSync(path.join(ib, `msg-${k}.json`), JSON.stringify(msg));
          job.chat.push({ who: "you", ...msg, inbox: k }); saveJob(job); viewCache.delete(job.id);
          return json(res, 200, publicJob(job));
        }
        if (b.action === "retry") { // re-sends the turn that failed (or was cancelled), unchanged
          if (!["failed", "cancelled"].includes(job.status) || !job.turn) return json(res, 400, { error: "Only a failed turn can be retried." });
        } else if (b.action === "send") {
          let text = String(b.text || "").trim().slice(0, 4000);
          if (!text && !(b.images || []).length) return json(res, 400, { error: "Write your message or add an image first." });
          if (!ed.pdf) return json(res, 400, { error: "There is no report yet. Use Try again first." }); // a message would replace the build turn and its inputs
          const images = saveImages(job.id, b.images, `msg-${job.chat.length + 1}`);
          if (!text) text = "See the attached image.";
          job.turn = { kind: "send", text, images }; job.chat.push({ who: "you", text, images, time: now });
        } else if (b.action === "final") {
          if (!ed.pdf) return json(res, 400, { error: "There is no report yet. Retry it first." });
          if (ed.final) return json(res, 400, { error: "Already final." });
          job.turn = { kind: "final", text: "" }; job.chat.push({ who: "you", text: "Mark final: the PDF is final. Make the final images.", time: now });
        } else return json(res, 400, { error: "Unknown action." });
        job.status = "queued"; job.error = null; saveJob(job); viewCache.delete(job.id);
        pump();
        return json(res, 200, publicJob(readJob(job.id)));
      }
      if (m[2] === "reveal") { // the copy in <Company>\posts\ when there is one, else the job's own result file
        const { file } = await readBody(req);
        if (!/^result-\d+\.png$/.test(file || "")) return json(res, 400, { error: "Unknown post." });
        const pub = job.posts?.[file] && path.join(postsDir(job), job.posts[file]);
        return reveal(pub && fs.existsSync(pub) ? pub : path.join(jobDir(job.id), file)) ? json(res, 200, { ok: true }) : json(res, 404, { error: "The file isn't there any more." });
      }
      if (m[2] === "flag") { // the user saw something wrong in ChatGPT; the running session picks it up from the folder
        let b = await readBody(req), version = b.version, note = b.note, kind = ["ask", "stop"].includes(b.kind) ? b.kind : "fix";
        if (kind !== "ask" && version === 0) return json(res, 400, { error: "Pick the version." });
        if (!["running", "queued"].includes(job.status) && !running.has(job.id)) return json(res, 400, { error: "This job has finished. Use Change on the post instead." });
        if (job.status === "cancelled") return json(res, 400, { error: "This job was cancelled." }); // its session is only closing its tabs
        if (kind === "stop" && !String(note || "").trim()) note = `Stop Version ${version}.`;
        if (!(Number.isInteger(version) && version >= 0) || (!String(note || "").trim() && !(b.images || []).length)) return json(res, 400, { error: "Write your note or add an image first." });
        const fd = path.join(jobDir(job.id), "flags"); fs.mkdirSync(fd, { recursive: true });
        const k = readFlags(jobDir(job.id)).length + 1;
        // Images the user attached to the note, saved in the job folder as flag-<k>-<i>.<ext> (checked before writing).
        const images = saveImages(job.id, b.images, `flag-${k}`);
        if (!String(note || "").trim() && images.length) note = "See the attached image.";
        fs.writeFileSync(path.join(fd, `flag-${k}.json`), JSON.stringify({ version, kind, note: String(note).trim().slice(0, 2000), images, time: new Date().toISOString() }));
        return json(res, 200, publicJob(job));
      }
      if (m[2] === "retry") {
        const images = job.images.map((im) => ({ role: im.role, name: im.name, data: `data:image/${path.extname(im.file).slice(1).replace("jpg", "jpeg")};base64,${fs.readFileSync(path.join(jobDir(job.id), im.file)).toString("base64")}` }));
        if (job.kind === "change") {
          let files = job.baseResults.map((f) => path.basename(f));
          const parent = job.parentId ? readJob(job.parentId) // else it changed a file from a posts folder
            : { id: null, brand: job.brand, results: files, dir: path.dirname(job.baseResults[0]), lib: job.lib, blogSlug: job.blogSlug, output: job.output };
          // a base read from posts\ (parent tidied) is named after the post: back to its result-N
          if (parent.id) files = files.map((f) => Object.keys(parent.posts || {}).find((r) => parent.posts[r] === f) || f);
          return json(res, 201, publicJob(createJob({ changes: job.changes, files, images, week: job.week }, parent)));
        }
        return json(res, 201, publicJob(createJob({ mode: job.mode, text: job.text, changes: job.changes, brand: job.brandPicked || job.lib ? job.brand : "auto", lib: job.lib, images, week: job.week, output: job.output })));
      }
      if (m[2] === "changes") return json(res, 201, publicJob(createJob(await readBody(req), job)));
      if (m[2] === "choose") {
        const { file } = await readBody(req);
        if (!/^result-\d+\.png$/.test(file || "") || !fs.existsSync(resultFile(job, file))) return json(res, 400, { error: "Unknown post." });
        job.chosen = [...new Set([...(job.chosen || []), file])]; saveJob(job);
        return json(res, 200, publicJob(job));
      }
      if (m[2] === "finalize") {
        const { file, on } = await readBody(req);
        if (!/^result-\d+\.png$/.test(file || "") || !job.results.includes(file)) return json(res, 400, { error: "Unknown post." });
        if (!job.brand || !job.posts?.[file] || !fs.existsSync(path.join(postsDir(job), job.posts[file]))) return json(res, 400, { error: "This post isn't in the company's posts folder yet." });
        finalize(job.brand, job.posts[file], !!on, job.id, job.lib || "posts");
        return json(res, 200, publicJob(readJob(job.id)));
      }
      if (m[2] === "dislike") {
        const { file, on, reason } = await readBody(req);
        if (!/^result-\d+\.png$/.test(file || "") || !job.results.includes(file)) return json(res, 400, { error: "Unknown post." });
        if (!job.brand || !job.posts?.[file] || !fs.existsSync(path.join(postsDir(job), job.posts[file]))) return json(res, 400, { error: "This post isn't in the company's posts folder yet." });
        dislike(job.brand, job.posts[file], !!on, job.id, job.lib || "posts", reason);
        return json(res, 200, publicJob(readJob(job.id)));
      }
      if (m[2] === "delete") {
        // User's Delete button: the post in <Company>\posts\ goes to the Recycle Bin (restorable); the working copy
        // in essentials stays, the card is hidden.
        const { file } = await readBody(req);
        if (!job.results.includes(file)) return json(res, 400, { error: "Unknown post." });
        const p = job.posts?.[file] && path.join(postsDir(job), job.posts[file]);
        if (p && fs.existsSync(p) && !recycle(p)) return json(res, 500, { error: "Couldn't move it to the Recycle Bin." });
        if (p) retireThumbs((n) => n.startsWith(`${pkey(job.brand, job.lib)}~${job.posts[file]}~`));
        if (p) try { setWeek(job.brand, job.lib || "posts", job.posts[file]); } catch {}
        job.deleted = [...new Set([...(job.deleted || []), file])];
        job.chosen = (job.chosen || []).filter((f) => f !== file);
        saveJob(job);
        return json(res, 200, publicJob(job));
      }
      stopJob(job);
      return json(res, 200, publicJob(job));
    }
    // Clean-up (Monday prompt): GET = what would be removed, POST = remove it. A test BPS_HOME cleans only its own root.
    if (p === "/api/cleanup" && (req.method === "GET" || req.method === "POST")) {
      const r = cleanup(process.env.BPS_HOME ? [JOBS] : CLEAN_ROOTS, req.method === "GET", REPORTS.map((r) => r.dir), process.env.BPS_HOME ? "" : "D:\\Aashish-things-share");
      // Clean now also tidies every CLAUDE.md in the background (app/claude-md-tidy.js); a test BPS_HOME never does.
      const tidied = false; // only Aashish tidies the CLAUDE.md files
      return json(res, 200, { ...r, text: cleanReport(r), tidy: !!tidied });
    }
    // Weekly report page (app/weekly.js): the week's Drive uploads per company + Other work; Claude writes the email.
    // Work done outside the Studio, added on the Weekly page: one line in work-notes.md (the report reads it).
    if (false) {
      if (!studioOrigin(req.headers.origin)) return json(res, 403, { error: "Only the Studio page can add work." });
      const b = await readBody(req), co = String(b.co || ""), date = String(b.date || "");
      const text = String(b.text || "").replace(/[\s|]+/g, " ").trim().slice(0, 300);
      if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !(co === "other" || brands().some((x) => x.slug === co))) return json(res, 400, { error: "Company, date and text are needed." });
      const old = fs.existsSync(WORK_NOTES) ? fs.readFileSync(WORK_NOTES, "utf8") : "# Work notes for the weekly report\n";
      fs.appendFileSync(WORK_NOTES, `${old.endsWith("\n") ? "" : "\n"}- ${date} | ${co} | ${text}\n`);
      weeklyCache.clear();
      return json(res, 200, { date, co, text });
    }
    if (false) {
      const root = drive.rootId();
      if (!root) return json(res, 409, { error: "No DRIVE_UPLOAD_FOLDER in .env.", setup: true });
      const body = req.method === "POST" ? await readBody(req) : {}, wk = body.week || url.searchParams.get("week") || "";
      const day = /^\d{4}-\d{2}-\d{2}$/.test(wk) ? new Date(+wk.slice(0, 4), +wk.slice(5, 7) - 1, +wk.slice(8, 10)) : wk ? null : new Date();
      if (!day) return json(res, 400, { error: "week must be YYYY-MM-DD." });
      let r;
      try { r = await weeklyReport(root, day, url.searchParams.has("force")); }
      catch (e) { return json(res, e.setup ? 409 : 500, { error: e.message, setup: !!e.setup }); }
      if (p === "/api/weekly") return json(res, 200, r);
      if (req.method !== "POST") return json(res, 405, { error: "POST only." });
      const prompt = weekly.emailPrompt(weekly.picked(r, body.report), typeof body.previous === "string" ? body.previous.slice(0, 20000) : "");
      const b = bin(), args = [...LEAN_ARGS, "-p", prompt, "--model", MODEL.run, "--output-format", "text", "--tools", ""];
      const [cmd, argv] = b.endsWith(".js") ? [process.execPath, [b, ...args]] : [b, args];
      inFlight++;
      return execFile(cmd, argv, { cwd: BPG, windowsHide: true, timeout: 180000, maxBuffer: 4 << 20, env: { ...process.env, ENABLE_CLAUDEAI_MCP_SERVERS: "false" } },
        (err, out, errOut) => done1() || err || !out.trim() ? json(res, 502, { error: err?.killed ? "Claude took longer than 3 minutes." : String(errOut || err?.message || "Claude gave no email.").trim().split("\n").pop() })
          : json(res, 200, weekly.parseEmail(out)));
    }
    // Stats page: numbers from the company folders and job logs; Storage view: bytes per company (cached 10 min).
    if (req.method === "GET" && p === "/api/usage") return json(res, 200, await require("./usage").usage({ force: url.searchParams.has("force") }));
    if (req.method === "GET" && p === "/api/money") {
      const cos = brands().map((b) => ({ slug: b.slug, company: b.company, dir: companyDir(b.slug) })), slug = url.searchParams.get("company"), all = !slug || slug === "all";
      return json(res, 200, await require("./money").money({ companies: all ? cos : cos.filter((c) => c.slug === slug), jobDirs: dirs, assistant: null, all, since: url.searchParams.get("since") || undefined }));
    }
    if (req.method === "GET" && (p === "/api/stats" || p === "/api/storage")) {
      const cos = brands().map((b) => ({ slug: b.slug, company: b.company, dir: companyDir(b.slug) }));
      if (p === "/api/storage") return json(res, 200, await require("./stats").storage({ companies: cos, force: url.searchParams.has("force"),
        extra: [{ name: "Studio app", dir: path.join(__dirname, "..") }, ...REPORTS.map((r) => ({ name: r.name, dir: r.dir }))].filter((x) => fs.existsSync(x.dir)) }));
      const slug = url.searchParams.get("company");
      if ([url.searchParams.get("from"), url.searchParams.get("to")].some((d) => d && !/^\d{4}-\d{2}-\d{2}$/.test(d))) return json(res, 400, { error: "from and to must be YYYY-MM-DD." });
      const pick = !slug || slug === "all" ? cos : cos.filter((c) => c.slug === slug);
      if (!pick.length) return json(res, 404, { error: "Unknown company." });
      return json(res, 200, await require("./stats").stats({ companies: pick, jobDirs: dirs, from: url.searchParams.get("from") || undefined, to: url.searchParams.get("to") || undefined, since: url.searchParams.get("since") || undefined, git: false }));
    }
    // Leftovers page: previews of deleted/edited posts; Delete sends them to the Recycle Bin (all, or the files named).
    if (req.method === "GET" && p === "/api/leftovers") {
      if (Date.now() - sweptAt > 30000) { sweptAt = Date.now(); sweepThumbs(); }
      return json(res, 200, leftoverList());
    }
    const lo = /^\/leftovers\/([^.\\/:][^\\/:]*\.webp)$/.exec(p);
    if (req.method === "GET" && lo) return sendFile(req, res, path.join(LEFTOVERS, lo[1]));
    if (req.method === "POST" && p === "/api/leftovers/delete") {
      const { files } = await readBody(req);
      const pick = leftoverList().map((x) => x.file).filter((f) => !Array.isArray(files) || files.includes(f));
      const left = recycleMany(pick.map((f) => path.join(LEFTOVERS, f)));
      return left ? json(res, 500, { error: `${left} couldn't be moved to the Recycle Bin.` }) : json(res, 200, { moved: pick.length });
    }
    m = /^\/files\/([\w-]+)\/([\w.-]+)$/.exec(p);
    if (req.method === "GET" && m) {
      let f = path.join(jobDir(m[1]), m[2]);
      // directly inside the job's own folder (report jobs live in their project, not under JOBS); ".." can't pass
      if (!dirs.has(m[1]) || path.dirname(f) !== jobDir(m[1])) return send(res, 404, "text/plain", "not found");
      if (!fs.existsSync(f) && /^result-\d+\.\w+$/.test(m[2])) try { f = resultFile(readJob(m[1]), m[2]); } catch {} // tidied: its post
      if (!fs.existsSync(f)) return send(res, 404, "text/plain", "not found");
      const headers = {};
      if (url.searchParams.has("download")) headers["Content-Disposition"] = `attachment; filename="${url.searchParams.get("download").replace(/[^\w.-]/g, "")}"`;
      return sendFile(req, res, f, headers);
    }
    send(res, 404, "text/plain", "not found");
  } catch (e) {
    json(res, e.status || 500, { error: e.message });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`Brand Post Studio on http://localhost:${PORT}  (jobs: ${JOBS})`));
// "localhost" tries IPv6 first on Windows; without this each new connection waits ~200 ms before falling back to IPv4.
const server6 = http.createServer(server.listeners("request")[0]).on("error", () => {}).listen(PORT, "::1");// Auto-reload, branch Studio (4401) only: a changed app\*.js starts the new code by itself once nothing runs: no job
// session (incl. the 5-min open window), no queued/running job, no learner or CLAUDE.md tidy, no Drive call, no email.
// Before, the old code kept answering until someone restarted it (lessons 2026-12-01, 2026-12-10).
const studioIdle = () => !running.size && !orphans.size && !inFlight && !require("./claude-md-tidy").isRunning()
  && brands().every((b) => learn.idle(companyDir(b.slug)))
  && ![...dirs.keys()].sort().slice(-200).some((id) => { try { return ["running", "queued"].includes(readJob(id).status); } catch { return false; } });
if ((process.env.BPS_RELOAD === "1" || PORT === 4401 && !process.env.BPS_HOME) && !process.env.BPS_NO_RELOAD) { // BPS_RELOAD=1: the reload test
  let changed = "";
  fs.watch(__dirname, (ev, f) => { if (f && /\.js$/.test(f)) changed = f; });
  setInterval(() => {
    if (!changed || !studioIdle()) return;
    const bad = fs.readdirSync(__dirname).filter((f) => f.endsWith(".js") && spawnSync(process.execPath, ["--check", path.join(__dirname, f)], { windowsHide: true }).status !== 0);
    if (bad.length) { console.error(`Auto-reload waits: syntax error in ${bad.join(", ")}`); changed = ""; return; } // the next save tries again
    console.log(`Auto-reload: ${changed} changed, starting the new code.`);
    changed = "";
    let left = 2; const next = () => { if (--left) return;
      // The launcher's "cmd >> studio.log" locks the file (EBUSY): then the new process writes to the same handle.
      let log = "inherit"; try { log = fs.openSync(path.join(BPG, "studio.log"), "a"); } catch {}
      spawn(process.execPath, [__filename], { cwd: process.cwd(), env: process.env, detached: true, windowsHide: true, stdio: ["ignore", log, log] }).unref();
      process.exit(0); };
    server.close(next); server6.close(next); server.closeAllConnections?.(); server6.closeAllConnections?.();
  }, 5000).unref();
}
pump();
const flushNow = () => { try { flush(JOBS); } catch (e) { console.error("flush:", e.message); } };
setTimeout(flushNow, 60e3); setInterval(flushNow, DAY).unref(); // after start-up settles, then daily
for (const b of brands()) learn.resume(companyDir(b.slug), { agentsDir: AGENTS, claudeBin: bin() }); // learner runs a restart cut off
setTimeout(() => { // after start-up, off the first requests
  const { moved, restored } = sweepThumbs(); sweptAt = Date.now();
  if (moved || restored) console.log(`Previews: ${moved} moved to ${LEFTOVERS}, ${restored} of existing posts put back in use`);
}, 3000);
