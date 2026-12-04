// Renders a type sample of a brand's real font files (headline / subhead / body weights from its brand kit) as a PNG.
// ChatGPT's image tool can't install a font, but it copies letter shapes it can see: this image goes to ChatGPT with
// every request, and Claude compares the generated post's lettering against it before accepting.
// Usage: node workflow/font-sample.js <slug> <out.png> ["Headline|Subhead|Body text"]
const fs = require("fs");
const path = require("path");
const puppeteer = require("../render-service/node_modules/puppeteer-core");

const BPG = path.resolve(__dirname, "..");
const [slug, out, text] = process.argv.slice(2);
if (!slug || !out) throw new Error('Usage: node workflow/font-sample.js <slug> <out.png> ["Headline|Subhead|Body text"]');
const kit = JSON.parse(fs.readFileSync(path.join(BPG, "brand-kits", slug + ".json"), "utf8"));
const f = kit.font;
const BROWSER = ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"].find(fs.existsSync);
const [head, sub, body] = (text || `${kit.company}|Subheading sample in ${f.family}|Body text sample in ${f.family}, as it reads on the post.`).split("|");
const esc = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const roles = ["headline", "subhead", "body"].filter((r) => f[r]);
const faces = roles.map((r) => {
  const file = path.join(BPG, f.files_dir, f[r].file);
  if (!fs.existsSync(file)) throw new Error("Font file missing: " + file);
  const fmt = path.extname(file).toLowerCase() === ".otf" ? "opentype" : "truetype";
  return `@font-face{font-family:"${r}";src:url(data:font/${fmt === "opentype" ? "otf" : "ttf"};base64,${fs.readFileSync(file).toString("base64")}) format("${fmt}")}`;
}).join("");
const fam = (r) => `"${f[r] ? r : roles[0]}"`;
const html = `<html><head><style>${faces}
  body{margin:0;width:1200px;background:#fff;color:#111;padding:56px 64px;box-sizing:border-box;font-family:${fam("body")}}
  .lab{font:600 15px/1 ${fam("body")};letter-spacing:.14em;text-transform:uppercase;color:#777;margin:34px 0 12px}
  .h{font-family:${fam("headline")};font-size:88px;line-height:1;letter-spacing:-.01em}
  .s{font-family:${fam("subhead")};font-size:44px;line-height:1.15}
  .b{font-family:${fam("body")};font-size:30px;line-height:1.4}
  .abc{font-size:40px;line-height:1.3;word-break:break-all;margin-top:18px}
</style></head><body>
  <div class="lab" style="margin-top:0">${esc(f.family)} · the only font for ${esc(kit.company)}</div>
  <div class="lab">Headline · ${esc(f.headline?.file)}</div><div class="h">${esc(head)}</div>
  <div class="h abc">ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789</div>
  ${f.subhead ? `<div class="lab">Subhead · ${esc(f.subhead.file)}</div><div class="s">${esc(sub)}</div>` : ""}
  ${f.body ? `<div class="lab">Body · ${esc(f.body.file)}</div><div class="b">${esc(body)}</div><div class="b abc">abcdefghijklmnopqrstuvwxyz &amp; ?!.,:%$€</div>` : ""}
</body></html>`;

(async () => {
  const browser = await puppeteer.launch({ executablePath: BROWSER, headless: true, args: ["--font-render-hinting=none"] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 800 });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  // Fail loudly if a face didn't load, rather than handing ChatGPT a sample in a fallback font.
  const loaded = await page.evaluate((rs) => rs.map((r) => [r, document.fonts.check(`40px "${r}"`)]), roles);
  const bad = loaded.filter(([, ok]) => !ok).map(([r]) => r);
  if (bad.length) { await browser.close(); throw new Error("Font did not load: " + bad.join(", ")); }
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  await page.screenshot({ path: out, fullPage: true });
  await browser.close();
  console.log(JSON.stringify({ sample: path.resolve(out), family: f.family, files: roles.map((r) => path.join(BPG, f.files_dir, f[r].file)) }));
})();
