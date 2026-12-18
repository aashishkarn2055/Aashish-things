// Runs one Photoshop script (.jsx, ExtendScript) on this PC and prints what the script returns.
// Used by the local change step (app/server.js local()): small changes are made here, not in ChatGPT.
// Usage: node workflow/ps-run.js <script.jsx>      (BPS_PS_DRY=1 only prints the PowerShell command)
// Tested 2026-12-17 with Photoshop already open: answered in under 3 s. A cold start takes longer, so the limit is 120 s.
// shortcut: Photoshop opens its window on the first run and stays open; close it by hand when it is not needed.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const file = process.argv[2];
if (!file || !fs.existsSync(file)) { console.error("Usage: node workflow/ps-run.js <script.jsx>"); process.exit(2); }
// No dialogs: a dialog would block the job for ever. The script text goes in through an env var (no quoting problems).
const ps = "$ErrorActionPreference='Stop'; $a = New-Object -ComObject Photoshop.Application; " +
  "$a.DoJavaScript('app.displayDialogs = DialogModes.NO;' + [IO.File]::ReadAllText($env:PS_JSX))";
if (process.env.BPS_PS_DRY) { console.log(ps); process.exit(0); }
const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps],
  { env: { ...process.env, PS_JSX: path.resolve(file) }, encoding: "utf8", timeout: 120000, windowsHide: true });
process.stdout.write(r.stdout || "");
if (r.status !== 0) { process.stderr.write((r.stderr || "Photoshop did not answer in 120 s.") + "\nFix the script and try once more, else write route.txt (chatgpt).\n"); process.exit(r.status || 1); }
