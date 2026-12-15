// Writes the delivery copy of a finished post in the chosen format, under a size limit.
// Usage: node workflow/export-post.js <result-N.png> <png|jpg|webp> <maxKB, 0 = no limit>
// Prints {ok, file, kb, quality} or {ok:false, reason}. Exit 2 = bad arguments, 4 = limit not reachable.
// JPG/WebP: highest quality (100..30) that fits. PNG has no quality setting: copied only if it already fits.
// The picture is never shrunk in pixels.
const fs = require("fs");
const path = require("path");

const [input, format, kbArg] = process.argv.slice(2);
const maxKB = Number(kbArg);
if (!input || !fs.existsSync(input) || !["png", "jpg", "webp"].includes(format) || !(maxKB >= 0)) {
  console.error("Usage: node workflow/export-post.js <result-N.png> <png|jpg|webp> <maxKB>"); process.exit(2);
}
const out = path.join(path.dirname(input), path.basename(input).replace(/^result-/, "export-").replace(/\.png$/i, "." + format));
const done = (o, code = 0) => (console.log(JSON.stringify(o)), process.exit(code));
const kb = (n) => Math.round(n / 1024);

(async () => {
  if (format === "png") {
    const size = fs.statSync(input).size;
    if (maxKB && size > maxKB * 1024) done({ ok: false, reason: `PNG is ${kb(size)} KB and cannot reach ${maxKB} KB. Choose JPG or WebP.` }, 4);
    fs.copyFileSync(input, out); done({ ok: true, file: out, kb: kb(size) });
  }
  const puppeteer = require("../render-service/node_modules/puppeteer-core");
  const BROWSER = ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"].find(fs.existsSync);
  const browser = await puppeteer.launch({ executablePath: BROWSER, headless: true });
  const page = await browser.newPage();
  const src = `data:image/png;base64,${fs.readFileSync(input).toString("base64")}`;
  await page.setContent(`<html><body style="margin:0"><img id="i" src="${src}" style="display:block"></body></html>`);
  const [w, h] = await page.$eval("#i", (i) => i.decode().then(() => [i.naturalWidth, i.naturalHeight]));
  await page.setViewport({ width: w, height: h });
  const shot = (q) => page.screenshot({ type: format === "jpg" ? "jpeg" : "webp", quality: q, clip: { x: 0, y: 0, width: w, height: h } });
  let lo = 30, hi = 100, best = null, smallest = await shot(30);
  if (!maxKB || smallest.length <= maxKB * 1024) { // binary search the highest quality that fits
    best = { q: 100, buf: await shot(100) };
    if (maxKB && best.buf.length > maxKB * 1024) { best = { q: 30, buf: smallest }; lo = 31; hi = 99; }
    else hi = 0;
    while (lo <= hi) { const m = (lo + hi) >> 1, b = await shot(m); if (b.length <= maxKB * 1024) (best = { q: m, buf: b }, lo = m + 1); else hi = m - 1; }
  }
  await browser.close();
  if (!best) done({ ok: false, reason: `Even the smallest ${format.toUpperCase()} is ${kb(smallest.length)} KB, over ${maxKB} KB. Raise the limit or use a smaller size.` }, 4);
  fs.writeFileSync(out, best.buf); done({ ok: true, file: out, kb: kb(best.buf.length), quality: best.q });
})().catch((e) => { console.error(e); process.exit(1); });
