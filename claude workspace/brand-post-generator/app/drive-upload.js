// Upload finalized work to the team Google Drive with the gws CLI (googleworkspace/cli).
// Design: .claude/docs/2026-12-07-drive-upload-design.md. Root folder: DRIVE_UPLOAD_FOLDER (env, else the project .env).
// Never moves, renames or overwrites anything on Drive: a file with the same name is skipped.
// It trashes only on Unpublish, and only a file it uploaded itself (by the id it got back).
const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");

const ENV_FILE = path.join(__dirname, "..", "..", "..", ".env"); // <project>\.env
const FOLDER = "application/vnd.google-apps.folder";
const WEEK = /^week\s+(\d+)$/i;
const SETUP = "Google Drive is not connected. Open Settings > Google Drive.";
const EXE = path.join(process.env.APPDATA || "", "npm", "node_modules", "@googleworkspace", "cli", "bin", "gws.exe");

function rootId() {
  if ("DRIVE_UPLOAD_FOLDER" in process.env) return process.env.DRIVE_UPLOAD_FOLDER.trim() || null;
  try { return (/^DRIVE_UPLOAD_FOLDER=(.*)$/m.exec(fs.readFileSync(ENV_FILE, "utf8")) || [])[1]?.trim() || null; } catch { return null; }
}
const bin = () => process.env.GWS_BIN || (fs.existsSync(EXE) ? EXE : "gws");

function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); // the Thursday of this week decides the year
  return Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
}

// One gws call -> its JSON. Missing gws or no sign-in -> Error with .setup.
function gws(args, cwd) {
  const b = bin(), [cmd, argv] = b.endsWith(".js") ? [process.execPath, [b, ...args]] : [b, args];
  return new Promise((ok, fail) => execFile(cmd, argv, { cwd, windowsHide: true, timeout: 120000, maxBuffer: 10 << 20 }, (err, out, errOut) => {
    if (err) {
      const msg = String(errOut || "").trim();
      // Only gws's own markers mean "not signed in" (err.message holds the command line, so file names could match).
      if (err.code === "ENOENT" || /^error\[auth\]/m.test(msg) || /"reason":\s*"authError"/.test(out)) return fail(Object.assign(new Error(SETUP), { setup: true, detail: msg }));
      return fail(new Error(err.killed ? "gws timed out after 2 minutes." : msg.split("\n").filter(Boolean).pop() || `gws failed (exit ${err.code}).`));
    }
    try { ok(JSON.parse(out.slice(out.indexOf("{")))); } catch { fail(new Error("gws gave no JSON.")); }
  }));
}
const q = (s) => `'${String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
const ALL = { supportsAllDrives: true };
async function list(parent, name, folderOnly) {
  const query = [`${q(parent)} in parents`, "trashed = false", name != null && `name = ${q(name)}`, folderOnly && `mimeType = '${FOLDER}'`].filter(Boolean).join(" and ");
  const r = await gws(["drive", "files", "list", "--params", JSON.stringify({ q: query, fields: "files(id,name)", pageSize: 1000, includeItemsFromAllDrives: true, ...ALL })]);
  return r.files || [];
}
async function folder(parent, name) {
  const f = (await list(parent, name, true))[0];
  if (f) return f.id;
  return (await gws(["drive", "files", "create", "--params", JSON.stringify(ALL), "--json", JSON.stringify({ name, mimeType: FOLDER, parents: [parent] })])).id;
}

async function listWeeks(root) {
  return (await list(root, null, true)).map((f) => ({ id: f.id, name: f.name, n: +(WEEK.exec(f.name) || [])[1] }))
    .filter((w) => w.n).sort((a, b) => b.n - a.n);
}
// This ISO week's folder if it's missing, else the next free number after it (names have no year: 53 -> 1 at New Year).
async function newWeek(root, now = new Date()) {
  const have = new Set((await listWeeks(root)).map((w) => w.n));
  let n = isoWeek(now); while (have.has(n)) n++;
  const name = `week ${n}`;
  return { id: await folder(root, name), name, n };
}
// The first "name (v2).png", "name (v3).png"... that is not in the folder yet.
async function freeName(parent, name) {
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length).replace(/ [(]v[0-9]+[)]$/, "");
  for (let n = 2; ; n++) { const next = `${base} (v${n})${ext}`; if (!(await list(parent, next, false)).length) return next; }
}
// items: [{ file: <abs path>, as?: <name on Drive>, sub: ["posts"] | ["thumbnails", "<Company>"] | ["carousel", "<Company>"] }]
async function upload({ weekId, items }) {
  const res = { uploaded: [], skipped: [], failed: [] }, ids = new Map();
  for (const { file, sub, as } of items) {
    const local = path.basename(file), name = as || local;
    try {
      let p = weekId;
      for (const s of sub) { const k = p + "/" + s; if (!ids.has(k)) ids.set(k, await folder(p, s)); p = ids.get(k); }
      if ((await list(p, name, false)).length) { res.skipped.push(name); (res.free ||= {})[local] = await freeName(p, name); continue; }
      const made = await gws(["drive", "files", "create", "--params", JSON.stringify(ALL), "--json", JSON.stringify({ name, parents: [p] }), "--upload", local], path.dirname(file)); // gws only uploads files inside its working folder
      res.uploaded.push(name); (res.ids ||= {})[name] = made.id; // the id lets Unpublish trash exactly this file

    } catch (e) {
      if (e.setup) throw e;
      res.failed.push({ file: name, error: e.message });
    }
  }
  return res;
}

// Unpublish: move one file the Studio uploaded to the Drive trash (restorable for 30 days). Nothing is deleted forever.
const trash = (id) => gws(["drive", "files", "update", "--params", JSON.stringify({ fileId: id, ...ALL }), "--json", JSON.stringify({ trashed: true })]);

module.exports = { rootId, isoWeek, listWeeks, newWeek, upload, trash, list, gws, SETUP };
