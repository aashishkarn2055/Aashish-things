// Opens Brand Post Studio (the desktop icon runs this with wscript). JScript, because newer Windows comes without VBScript.
// Starts the app hidden if it isn't running yet; its output goes to studio.log next to this file.
// To stop it, run "Stop Brand Post Studio.cmd".
var sh = new ActiveXObject("WScript.Shell"), fso = new ActiveXObject("Scripting.FileSystemObject");
var dir = fso.GetParentFolderName(WScript.ScriptFullName), url = "http://localhost:4401", cfg = dir + "/studio-config.json";
var browser = "C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe";
if (fso.FileExists(cfg) && fso.OpenTextFile(cfg).ReadAll().indexOf('"chrome"') >= 0) browser = "C:/Program Files/Google/Chrome/Application/chrome.exe";
function up() { return sh.Run("curl -s -o nul " + url + "/api/brands", 0, true) === 0; }
if (!up()) {
  sh.CurrentDirectory = dir;
  sh.Run("cmd /c node app/server.js >> studio.log 2>&1", 0, false);
  for (var i = 0; i < 40; i++) { WScript.Sleep(250); if (up()) break; } // wait up to ~10 s for it to answer
}
if (fso.FileExists(browser)) sh.Run('"' + browser + '" ' + url, 1, false); else sh.Run(url); // installed elsewhere: the default browser
