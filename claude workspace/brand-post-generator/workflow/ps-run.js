// Runs one Photoshop or Illustrator script (.jsx, ExtendScript) on this PC and prints what the script returns.
// Used by the local change step (app/server.js local()): small changes are made here, not in ChatGPT.
// Usage: node workflow/ps-run.js <script.jsx> [illustrator]      (BPS_PS_DRY=1 only prints the PowerShell command)
// Photoshop scripts get the helpers in ps-tools.jsx (genFill = Generative Fill).
// Tested 2026-12-17 with Photoshop already open: answered in under 3 s. A cold start or a Generative Fill takes longer.
// Photoshop is busy while Aashish works in it or another job's script runs: the script waits for its turn (up to 8 min, all in all 9.5 min).
// Photoshop 2027 registers only a name with its version (Photoshop.Application.210), so the newest such name is used when the plain one is missing.
// Photoshop 2027 may also leave its script library out of the registry ("Library not registered"): FIX adds it for this Windows user, no admin.
// Never open a .jsx with Photoshop.exe instead: that shows a window where the user must click OK for every script.
// shortcut: Photoshop opens its window on the first run and stays open; close it by hand when it is not needed.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const file = process.argv[2], ai = process.argv[3] === "illustrator", name = ai ? "Illustrator" : "Photoshop";
if (!file || !fs.existsSync(file)) { console.error("Usage: node workflow/ps-run.js <script.jsx> [illustrator]"); process.exit(2); }
// No dialogs: a dialog would block the job for ever. The script text goes in through an env var (no quoting problems).
// Runs only when the library is missing or its file is gone; if it fails, it says so on stderr and the script is tried anyway.
const FIX = "try { $c = 'Registry::HKEY_CLASSES_ROOT\\CLSID\\' + [Type]::GetTypeFromProgID($id).GUID.ToString('B'); $g = (Get-Item ($c + '\\TypeLib')).GetValue(''); " +
  "$k = Get-Item ('Registry::HKEY_CLASSES_ROOT\\TypeLib\\' + $g + '\\1.0\\0\\win64') -ErrorAction SilentlyContinue; if (-not $k -or -not (Test-Path -LiteralPath $k.GetValue(''))) { " +
  "$exe = (Get-Item ($c + '\\LocalServer32')).GetValue('') -replace '^\"?(.+?\\.exe).*$', '$1'; $lib = Join-Path (Split-Path $exe) 'Required\\Plug-ins\\Extensions\\ScriptingSupport.8li'; " +
  "Add-Type -Namespace Bps -Name Tlb -MemberDefinition '[DllImport(\"oleaut32.dll\", CharSet=CharSet.Unicode, PreserveSig=false)] public static extern void LoadTypeLibEx(string f, int k, out System.IntPtr t); " +
  "[DllImport(\"oleaut32.dll\", CharSet=CharSet.Unicode, PreserveSig=false)] public static extern void RegisterTypeLibForUser(System.IntPtr t, string f, string h);'; " +
  "$t = [IntPtr]::Zero; [Bps.Tlb]::LoadTypeLibEx($lib, 2, [ref]$t); [Bps.Tlb]::RegisterTypeLibForUser($t, $lib, $null) } } catch { [Console]::Error.WriteLine('Library fix failed: ' + $_.Exception.Message) }; ";
const ps = "$ErrorActionPreference='Stop'; $id = '" + name + ".Application'; " +
  "if (-not [Type]::GetTypeFromProgID($id)) { $v = [Microsoft.Win32.Registry]::ClassesRoot.GetSubKeyNames() | Where-Object { $_ -match ('^' + [regex]::Escape($id) + '\\.\\d+$') } | Sort-Object { [int]($_ -split '\\.')[-1] } | Select-Object -Last 1; if ($v) { $id = $v } }; " + (ai ? "" : FIX) +
  "$end = (Get-Date).AddMinutes(8); while ($true) { try { $a = New-Object -ComObject $id; " +
  (ai ? "$a.DoJavaScript('app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;' + [IO.File]::ReadAllText($env:PS_JSX))"
    : "$a.DoJavaScript('app.displayDialogs = DialogModes.NO;' + [IO.File]::ReadAllText($env:PS_TOOLS) + [IO.File]::ReadAllText($env:PS_JSX))") +
  // 8001010A / 80010001 = busy, the script did not start: safe to send again. Any other error is the script's own.
  "; break } catch { if ($_.Exception.ToString() -notmatch '8001010A|80010001' -or (Get-Date) -gt $end) { throw }; Start-Sleep -Seconds 5 } }";
if (process.env.BPS_PS_DRY) { console.log(ps); process.exit(0); }
const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps],
  { env: { ...process.env, PS_JSX: path.resolve(file), PS_TOOLS: path.join(__dirname, "ps-tools.jsx") }, encoding: "utf8", timeout: 570000, windowsHide: true });
process.stdout.write(r.stdout || "");
if (r.status !== 0) { process.stderr.write((r.stderr || name + " did not answer in 9.5 minutes.") + "\nFix the script and try once more, else write route.txt (chatgpt). Never open the .jsx with Photoshop.exe: the user would have to click OK.\n"); process.exit(r.status || 1); }
