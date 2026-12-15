// Voice input for the studio's text boxes: local speech-to-text (app/voice/stt.py, faster-whisper on this PC),
// the user's learned corrections ("CPZ" -> "Shipez"), and Claude's grammar tidy.
//   POST /api/voice          {audio: base64}       -> {raw, text}   (text = raw, instantly cleaned, learned fixes applied)
//   POST /api/voice          {load: true}          -> {}            (voice mode opened: start the engine)
//   POST /api/voice/clean    {text}                -> {text}        (instant clean-up on this PC, app/voice/cleanup.py)
//   POST /api/voice/learn    {heard, correct}      -> {fixes}
//   POST /api/voice/forget   {heard}               -> {fixes}
//   GET  /api/voice/words                          -> {fixes, hints}
//   POST /api/voice/say      {text}                -> {wav: base64} (one sentence read aloud, app/voice/tts.py)
//   POST /api/voice/say      {load: true}          -> {}            (the chat page opened: start the engine, it needs about 20 s)
//   POST /api/voice/tidy     {text}                -> {text}        (Claude polish: slower, optional)
// Learned words live in app/voice/words.json (plain JSON the user can open and edit).
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const DIR = path.join(__dirname, "voice");
const WORDS = path.join(DIR, "words.json");
const PY = path.join(DIR, "venv", "Scripts", "python.exe");
const SAY_PY = path.join(process.env.APPDATA || "", "VoiceStudio", "runtime", "project", ".venv", "Scripts", "python.exe");
// Always listened for: the product and freight words the user says most (company names come from the brand kits).
const BASE = ["Shipez", "Shipez.ai", "LCL", "FCL", "Ro-Ro", "drayage", "NVOCC", "BCO", "reefer", "3c", "eyebrow", "subheading", "ChatGPT"];

const readWords = () => { try { return { fixes: {}, ...JSON.parse(fs.readFileSync(WORDS, "utf8").replace(/^﻿/, "")) }; } catch { return { fixes: {} }; } };
const saveWords = (w) => fs.writeFileSync(WORDS, JSON.stringify(w, null, 2));
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function hints(brands) {
  const names = brands.flatMap((b) => [b.company, b.slug.length <= 5 ? b.slug.toUpperCase() : null]);
  return [...new Set([...BASE, ...names, ...Object.values(readWords().fixes)].filter(Boolean))].join(", ");
}
// Whole-word, case-insensitive; longest "heard" first so "CP Z" wins over "CP".
function applyFixes(text) {
  const fixes = readWords().fixes;
  return Object.keys(fixes).sort((a, b) => b.length - a.length)
    .reduce((t, h) => t.replace(new RegExp(`(^|[^\\w])${escRe(h)}(?![\\w])`, "gi"), (_, pre) => pre + fixes[h]), text);
}

// One long-lived worker per engine, so its model loads once (a few seconds) instead of on every call.
const engine = (py, script, missing) => {
let worker = null, seq = 0;
const waiting = new Map();
return (msg) => {
  if (!fs.existsSync(py)) return Promise.reject(new Error(missing));
  if (!worker) {
    worker = spawn(py, [path.join(DIR, script)], { cwd: DIR, windowsHide: true });
    let buf = "";
    worker.stdout.on("data", (d) => {
      buf += d; let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        try { const m = JSON.parse(line); const w = waiting.get(m.id); if (w) { waiting.delete(m.id); m.error ? w.fail(new Error(m.error)) : w.ok(m); } } catch {}
      }
    });
    worker.stderr.on("data", () => {}); // model download / symlink warnings
    worker.on("exit", () => { worker = null; for (const w of waiting.values()) w.fail(new Error("The speech engine stopped. Try again.")); waiting.clear(); });
  }
  if (!msg) return Promise.resolve(); // only start it
  const id = ++seq;
  return new Promise((ok, fail) => {
    // A hung worker would fail every later call too: kill its whole tree (venv python.exe is a launcher with a child) so the next call starts fresh.
    const t = setTimeout(() => { waiting.delete(id); if (worker) spawn("taskkill", ["/PID", String(worker.pid), "/T", "/F"], { windowsHide: true }); fail(new Error("Speech took too long. Try a shorter recording.")); }, 120000);
    waiting.set(id, { ok: (v) => { clearTimeout(t); ok(v); }, fail: (e) => { clearTimeout(t); fail(e); } });
    worker.stdin.write(JSON.stringify({ id, ...msg }) + "\n");
  });
};
};
const stt = engine(PY, "stt.py", "Voice isn't installed (app/voice/venv missing).");
const tts = engine(SAY_PY, "tts.py", "The reading voice needs VoiceStudio on this PC.");

function tidy(text, claudeBin, brands) {
  const bin = claudeBin();
  if (bin.endsWith(".js")) return Promise.resolve(text); // offline test stand-in: no real Claude to ask
  const keep = hints(brands);
  const ask = [
    "Correct this text the user dictated or typed for a social-post design tool. Fix grammar, spelling and punctuation,",
    "start each sentence with a capital letter, remove filler words (um, uh, like) and accidental repeats. Keep the meaning, every instruction and detail, and the",
    "user's own words where they are already fine. Never add, drop or soften anything: no new verbs, requests or",
    "instructions the user did not say (\"logo it dont look good\" becomes \"The logo doesn't look good\", not \"fix the logo\").",
    "Keep these spellings exactly:",
    keep + ".", "Reply with ONLY the corrected text, nothing else.", "", "TEXT:", text,
  ].join("\n");
  return new Promise((ok, fail) => {
    const child = spawn(bin, ["-p", ask, "--model", "haiku", "--output-format", "text", "--tools", ""], { cwd: DIR, windowsHide: true });
    let out = "", err = "";
    const t = setTimeout(() => { child.kill(); fail(new Error("Grammar fix took too long.")); }, 90000);
    child.stdout.on("data", (d) => (out += d)); child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(t); fail(e); });
    child.on("exit", (code) => { clearTimeout(t); out = out.trim(); code === 0 && out ? ok(out) : fail(new Error("Grammar fix failed. " + err.trim().slice(0, 200))); });
  });
}

// Returns true when it answered the request.
async function handle(req, res, p, { readBody, json, claudeBin, brands }) {
  if (!p.startsWith("/api/voice")) return false;
  if (req.method === "GET" && p === "/api/voice/words") return json(res, 200, { fixes: readWords().fixes, hints: hints(brands()) }), true;
  if (req.method !== "POST") return false;
  const b = await readBody(req);
  if (p === "/api/voice") {
    if (b.load) return await stt().catch(() => {}), json(res, 200, {}), true;
    if (typeof b.audio !== "string" || !b.audio) return json(res, 400, { error: "No recording." }), true;
    const r = await stt({ audio: b.audio, hints: hints(brands()) });
    return json(res, 200, { raw: r.raw, text: applyFixes(r.text) }), true;
  }
  if (p === "/api/voice/clean") {
    const text = String(b.text || "").slice(0, 4000);
    return json(res, 200, { text: text.trim() ? applyFixes((await stt({ clean: text })).text) : text }), true;
  }
  if (p === "/api/voice/say") {
    if (b.load) return await tts().catch(() => {}), json(res, 200, {}), true; // not installed: the page uses the browser's voice
    const say = String(b.text || "").slice(0, 1000).trim();
    if (!say) return json(res, 400, { error: "Nothing to say." }), true;
    return json(res, 200, { wav: (await tts({ say })).wav }), true;
  }
  if (p === "/api/voice/learn") {
    const heard = String(b.heard || "").trim().toLowerCase(), correct = String(b.correct || "").trim();
    if (!heard || !correct || heard.length > 40 || correct.length > 40 || heard === correct.toLowerCase()) return json(res, 400, { error: "Nothing to learn." }), true;
    const w = readWords(); w.fixes[heard] = correct; saveWords(w);
    return json(res, 200, { fixes: w.fixes }), true;
  }
  if (p === "/api/voice/forget") {
    const w = readWords(); delete w.fixes[String(b.heard || "").trim().toLowerCase()]; saveWords(w);
    return json(res, 200, { fixes: w.fixes }), true;
  }
  if (p === "/api/voice/tidy") {
    const text = String(b.text || "").slice(0, 4000);
    if (!text.trim()) return json(res, 400, { error: "Nothing to fix." }), true;
    const fixed = applyFixes(await tidy(text, claudeBin, brands()));
    return json(res, 200, { text: fixed.replace(/^(\s*)([a-z])/, (_, s, c) => s + c.toUpperCase()) }), true; // the model sometimes leaves it lowercase
  }
  return false;
}

module.exports = { handle, applyFixes, hints };
