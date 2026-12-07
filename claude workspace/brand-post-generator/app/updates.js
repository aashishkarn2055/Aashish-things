// Teammates' Studio only: the browser choice and the update check ("Update available" / "Check for updates") in Settings. Updates come from Aashish through GitHub.
// Everything he shares becomes his version, except the company files their own Studio has learned into; posts, job files
// and .env are not in the repo, so an update never touches them.
const fs = require("fs"), path = require("path"), { execFile, spawn } = require("child_process");
const BPG = path.join(__dirname, ".."), ROOT = path.join(BPG, "..", "..");
const FILE = path.join(BPG, "studio-config.json");
const read = () => { let c = {}; try { c = JSON.parse(fs.readFileSync(FILE, "utf8")) || {}; } catch {} return { browser: c.browser === "chrome" ? "chrome" : "brave", last: c.last || null }; };
const write = (patch) => { const c = { ...read(), ...patch }; fs.writeFileSync(FILE, JSON.stringify(c)); return c; };
const bad = (message, status = 409) => Object.assign(new Error(message), { status });
// safe.directory: Git refuses a folder that Setup.exe made "as administrator".
const git = (...args) => new Promise((ok, fail) => execFile("git", ["-c", "safe.directory=*", "-C", ROOT, ...args], { windowsHide: true, timeout: 10 * 60e3, maxBuffer: 1e8 }, (e, out) => e ? fail(e) : ok(out.trim())));

const BUSY = "A post is being made. Try again when it's done.";
// Downloads Aashish's latest version (nothing changes yet) and returns how many files differ from this one.
async function check() {
  // Setup.exe sets this mark. Without it this could be Aashish's own folder, where a reset would lose work.
  if (await git("config", "--local", "studio.teammate").catch(() => "") !== "true") throw bad("Updates only work in a Studio installed with Setup.exe.");
  await git("remote", "get-url", "origin").catch(() => { throw bad("GitHub isn't connected yet."); });
  await git("fetch", "-q", "origin", "main").catch(() => { throw bad("Couldn't reach GitHub. Check the internet and your GitHub sign-in, then try again."); });
  return (await git("diff", "--name-only", "HEAD", "FETCH_HEAD")).split("\n").filter(Boolean).length;
}
async function update(busy = () => false) {
  const changed = await check();
  if (busy()) throw bad(BUSY); // one may have started during the download
  // Their own lessons stay: every company file their Studio changed (lessons, learned rules in CLAUDE.md) is put back after the reset.
  const mine = (await git("diff", "--name-only", "-z", "HEAD", "--", "Companies")).split("\0").filter(Boolean)
    .map((f) => [path.join(ROOT, f), fs.existsSync(path.join(ROOT, f)) ? fs.readFileSync(path.join(ROOT, f)) : null]).filter(([, b]) => b);
  await git("reset", "-q", "--hard", "FETCH_HEAD");
  for (const [p, b] of mine) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, b); }
  write({ last: new Date().toISOString() });
  return changed;
}
function restart() {
  if (process.env.BPS_OPEN_DRY) return;
  spawn("cmd.exe", ["/d", "/s", "/c", `"ping -n 4 127.0.0.1 >nul & wscript //E:JScript "${path.join(BPG, "Brand Post Studio.js")}""`], { detached: true, stdio: "ignore", windowsHide: true, windowsVerbatimArguments: true }).unref();
  setTimeout(() => process.exit(0), 500);
}
async function handle(req, res, p, { json, readBody, busy }) {
  if (p !== "/api/updates") return false;
  try {
    if (req.method !== "POST") { json(res, 200, read()); return true; }
    const b = await readBody(req);
    if (b.check) { json(res, 200, { ...read(), available: await check() }); return true; }
    if (b.get) {
      if (busy()) throw bad(BUSY);
      const changed = await update(busy);
      json(res, 200, { ...read(), changed });
      const go = () => busy() ? setTimeout(go, 5000) : restart(); // a restart ends the posts being made
      if (changed) go();
    } else {
      if (!["brave", "chrome"].includes(b.browser)) throw bad("Choose Brave or Chrome.", 400);
      json(res, 200, write({ browser: b.browser }));
    }
  } catch (e) { json(res, e.status || 500, { error: e.message }); }
  return true;
}
module.exports = { read, write, check, update, handle };
