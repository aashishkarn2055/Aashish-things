// Checks every CLAUDE.md in D:\Aashish-things and the report projects (not the global one): too long, or pointing at paths
// that no longer exist. Reports only; never edits. Used by /clean (step 4). Run: node claude-md-check.js
const fs = require("fs");
const path = require("path");

const ROOTS = ["D:\\Aashish-things", ...require("./reports").REPORTS.map((r) => r.dir)]; // + report projects, like slim-logs
const SKIP = /node_modules|_old copies|\.git$|graphify-out|essentials|posts$|thumbnails$/;
const MAX_LINES = 80; // a CLAUDE.md is read on every session start; past this it costs more tokens than it saves

function findAll(dir, out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP.test(e.name)) findAll(p, out); }
    else if (e.name === "CLAUDE.md") out.push(p);
  }
  return out;
}

// Backticked paths (`D:\...`, `node "x\y.js"`, `app/x.js`); skips /commands, placeholders, optional ones.
function pathsIn(text) {
  const found = new Set();
  const optional = new Set();
  for (const line of text.split("\n")) {
    for (const m of line.matchAll(/`([^`]+)`/g)) {
      const q = m[1].match(/"([^"]+)"/); // a quoted path inside a command
      const raw = q ? q[1] : m[1].replace(/^node\s+/, "");
      const tok = raw.split(/\s{2,}/)[0].trim().replace(/[,;]+$/, ""); // paths may hold single spaces and "(...)"
      if (!/[\\/]/.test(tok) || /^\/|[<>{}*|#="]|https?:|^~/.test(tok)) continue;
      (/if it exists/.test(line) ? optional : found).add(tok);
    }
  }
  const base = (p) => path.basename(p).toLowerCase();
  return [...found].filter((p) => ![...optional].some((o) => base(o) === base(p)));
}

// Absolute paths must exist. Relative ones are checked only when their first folder is found next to the file,
// at the root or in brand-post-generator (otherwise they are relative to something the text names, e.g. a company).
function exists(p, file, root) {
  if (p.includes(" (") && exists(p.split(" (")[0], file, root)) return true; // `x\ (note)`
  if (path.isAbsolute(p)) return fs.existsSync(p);
  const bases = [path.dirname(file), root, path.join(root, "claude workspace", "brand-post-generator")];
  const first = p.split(/[\\/]/)[0];
  const anchored = bases.filter((b) => fs.existsSync(path.join(b, first)));
  return !anchored.length || anchored.some((b) => fs.existsSync(path.join(b, p)));
}

function check(file, root) {
  const text = fs.readFileSync(file, "utf8");
  const lines = text.split("\n").length;
  const dead = pathsIn(text).filter((p) => !exists(p, file, root));
  const learned = (text.match(/<!-- learned rules: start -->([\s\S]*?)<!-- learned rules: end -->/) || [, ""])[1]
    .split("\n").filter((l) => l.trim()).length;
  const issues = [];
  const generated = /^# HyperFrames Composition Project/.test(text); // written by `hyperframes init`; trimming it loses framework rules
  if (lines > MAX_LINES && !generated) issues.push(`${lines} lines (max ${MAX_LINES}): trim`);
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) issues.push("control character (a Windows path saved as \\b or \\t?)");
  if (learned >= 10) issues.push(`${learned} learned rules: review with Aashish, move trusted ones to Must follow`);
  for (const d of dead) issues.push(`missing path: ${d}`);
  return { file, lines, issues };
}

module.exports = { check, findAll, ROOTS };
if (require.main !== module) return;

const results = ROOTS.flatMap((r) => findAll(r).map((f) => check(f, r))); // global ~/.claude/CLAUDE.md: Aashish's own, never touched
for (const r of results) {
  console.log(`${r.issues.length ? "!!" : "ok"} ${String(r.lines).padStart(4)}  ${r.file}`);
  for (const i of r.issues) console.log(`         - ${i}`);
}
const bad = results.filter((r) => r.issues.length).length;
console.log(`\n${results.length} CLAUDE.md files, ${bad} need attention.`);
