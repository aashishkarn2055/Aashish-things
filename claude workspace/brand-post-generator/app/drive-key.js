// Teammates' Studio only: Settings > Google Drive. Each teammate signs in with their own Google account (gws, Drive only).
// The client ID, secret and folder come from Aashish and stay in drive-key.json (not in the repo, so an update keeps it).
const fs = require("fs"), path = require("path"), { spawn, execFile } = require("child_process");
const FILE = path.join(__dirname, "..", "drive-key.json");
const SCOPE = "https://www.googleapis.com/auth/drive";
const EXE = path.join(process.env.APPDATA || "", "npm", "node_modules", "@googleworkspace", "cli", "bin", "gws.exe");
const read = () => { try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return null; } };
const apply = (c) => { if (c) process.env.DRIVE_UPLOAD_FOLDER = c.folder; }; // drive-upload.js reads the folder from here
apply(read());
const cmd = (args) => { const b = process.env.GWS_BIN || (fs.existsSync(EXE) ? EXE : "gws"); return b.endsWith(".js") ? [process.execPath, [b, ...args]] : [b, args]; };
const run = (args) => new Promise((ok) => execFile(...cmd(args), { windowsHide: true, timeout: 30000 }, (e, out) => ok(e ? null : out)));
const connected = async () => { const out = await run(["auth", "status"]); try { return JSON.parse(out.slice(out.indexOf("{"))).auth_method !== "none"; } catch { return false; } };

async function install() {
  if (await run(["--version"])) return;
  // The tested version. Fixed text only: nothing typed by anyone reaches this command line.
  await new Promise((ok, fail) => execFile("cmd.exe", ["/c", "npm install -g @googleworkspace/cli@0.22.5"], { windowsHide: true, timeout: 600000 },
    (e) => e ? fail(new Error("Couldn't install the Google tool. Check the internet connection and try again.")) : ok()));
}
let login = null;
// Starts the sign-in and returns Google's link; gws waits (10 minutes) for the teammate to click Allow.
function signIn(c) {
  login?.kill();
  const child = login = spawn(...cmd(["auth", "login", "--scopes", SCOPE]), { windowsHide: true, env: { ...process.env, GOOGLE_WORKSPACE_CLI_CLIENT_ID: c.clientId, GOOGLE_WORKSPACE_CLI_CLIENT_SECRET: c.secret } });
  setTimeout(() => child.kill(), 600000).unref();
  return new Promise((ok, fail) => {
    let text = "";
    const see = (d) => { text += d; const m = /https:\/\/accounts\.google\.com\/\S+(?=\s)/.exec(text); if (m) ok(m[0]); };
    child.stdout.on("data", see); child.stderr.on("data", see);
    child.on("error", fail);
    child.on("exit", () => fail(new Error("Google sign-in didn't start. Check the Client ID and secret.")));
  });
}
function parse(b) {
  const clientId = String(b.clientId || "").trim(), secret = String(b.secret || "").trim(), link = String(b.folder || "").trim();
  const folder = (/\/folders\/([\w-]{10,})/.exec(link) || /^([\w-]{20,})$/.exec(link) || [])[1];
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId)) throw new Error("That Client ID is not complete. It ends with .apps.googleusercontent.com");
  if (!/^GOCSPX-[\w-]{28,}$/.test(secret)) throw new Error("That secret is not complete. It starts with GOCSPX- and has 35 characters.");
  if (!folder) throw new Error("Paste the link of the team Drive folder.");
  return { clientId, secret, folder };
}
// GET: is a key saved and is the sign-in done (the secret is never sent back). POST {clientId, secret, folder}, {} or {remove}.
async function handle(req, res, p, { json, readBody }) {
  if (p !== "/api/drive/connect") return false;
  try {
    if (req.method !== "POST") { json(res, 200, { saved: !!read(), connected: !!read() && await connected() }); return true; }
    const origin = req.headers.origin; // only the Studio page itself may change who this PC is signed in as
    if (origin && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) { json(res, 403, { error: "Only the Studio page can do this." }); return true; }
    const body = await readBody(req);
    if (body.remove) {
      login?.kill(); await run(["auth", "logout"]); fs.rmSync(FILE, { force: true }); delete process.env.DRIVE_UPLOAD_FOLDER;
      json(res, 200, { saved: false, connected: false }); return true;
    }
    const c = body.clientId || !read() ? parse(body) : read(); // {} = sign in again with the saved key
    await install();
    const url = await signIn(c);
    fs.writeFileSync(FILE, JSON.stringify(c)); apply(c);
    json(res, 200, { saved: true, connected: false, url });
  } catch (e) { json(res, 400, { error: e.message }); }
  return true;
}
module.exports = { handle, parse, FILE };
