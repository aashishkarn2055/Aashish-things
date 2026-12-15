// Studio's weekly Clean now also tidies every CLAUDE.md (D:\Aashish-things, report projects; never the global
// one): a background `claude -p` fixes missing paths and trims to lean, keeping every rule. Before it runs, each file is
// copied; any file it changed has its old version appended to .claude\docs\claude-md-trimmed.md, so nothing is lost.
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { check, findAll, ROOTS } = require("./claude-md-check");

const ARCHIVE = "D:\\Aashish-things\\.claude\\docs\\claude-md-trimmed.md";
const LOG = path.join(__dirname, "claude-md-tidy.log");
let running = false;

const PROMPT = (files) => `CLAUDE.MD TIDY (unattended; Aashish pressed Clean now in Studio)
Every session reads these files, so each extra line costs tokens. Make each one healthy and as lean as it can be
without losing anything a session needs. Files (edit only these; never ~/.claude/CLAUDE.md):
${files.map((f) => `- ${f.file}${f.issues.length ? `  ISSUES: ${f.issues.join("; ")}` : ""}`).join("\n")}

Rules:
- Missing path: find where it moved (git log --diff-filter=D -- <path>, Glob) and correct it. Never just delete the line.
- Lean: cut history ("retired on ..."), details already in a README/skill/agent the file points to, repeats, wordy
  lines. Keep every rule, route, path and "never/always/must" line; shorten, don't drop. Unsure? Keep it.
- Skip generated files: "# HyperFrames Composition Project" and Companies\\<Company>\\CLAUDE.md (made from
  app\\templates\\company\\CLAUDE.md; tidy that template instead). Never touch text between <!-- learned rules --> markers.
- Write Windows paths with Edit only (never through shell strings); no control characters.
- Don't archive cut lines yourself; Studio saves every old version.
- Finish by running: node "${path.join(__dirname, "claude-md-check.js")}" and fix what it flags.
End with one line per file you changed: <file>: <what changed>.`;

// done({changed, result}) runs when the run ends. Returns false if one is already running.
function tidy({ claudeBin, roots = ROOTS, archive = ARCHIVE, log = LOG, timeoutMs = 20 * 60e3, done = () => {} }) {
  if (running) return false;
  running = true;
  const files = roots.flatMap((r) => findAll(r).map((f) => check(f, r)));
  const before = new Map(files.map((f) => [f.file, fs.readFileSync(f.file, "utf8")]));
  const args = ["-p", PROMPT(files), "--model", "sonnet", "--tools", "Read,Edit,Glob,Grep,Bash", "--strict-mcp-config",
    "--permission-mode", "acceptEdits", "--allowedTools", "Read", "Edit", "Glob", "Grep", "Bash(git log:*)", "Bash(node:*)",
    ...roots.flatMap((r) => ["--add-dir", r])];
  const opts = { cwd: roots[0], windowsHide: true, stdio: "ignore" };
  let ended = false;
  const end = (result) => {
    if (ended) return; ended = true; running = false;
    const changed = [];
    const stamp = new Date().toISOString().slice(0, 10);
    for (const [file, old] of before) {
      let now; try { now = fs.readFileSync(file, "utf8"); } catch { now = null; }
      if (now === old) continue;
      changed.push(file);
      // shortcut: whole old file, not just the cut lines; fine at weekly runs, diff it if the archive grows too big
      try { fs.appendFileSync(archive, `\n## ${stamp}: ${file} before the Studio tidy\n\n\`\`\`markdown\n${old}\`\`\`\n`); } catch {}
    }
    try { fs.appendFileSync(log, `${new Date().toISOString()} ${result}, ${changed.length} changed: ${changed.join(", ")}\n`); } catch {}
    done({ changed, result });
  };
  try {
    const child = claudeBin.endsWith(".js") ? spawn(process.execPath, [claudeBin, ...args], opts) : spawn(claudeBin, args, opts);
    child.on("error", (e) => end(`error ${e.message}`));
    const timer = setTimeout(() => { end("timeout"); child.kill(); }, timeoutMs);
    child.on("close", (code) => { clearTimeout(timer); end(code === 0 ? "ok" : `exit ${code}`); });
  } catch (e) { end(`error ${e.message}`); }
  return true;
}

module.exports = { tidy, isRunning: () => running };
