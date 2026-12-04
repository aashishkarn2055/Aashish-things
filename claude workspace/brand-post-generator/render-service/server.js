// Renders post HTML to a 1080x1350 PNG for the n8n workflow, and serves fonts/logos/brand kits.
// POST /render  {"html": "...", "width": 1080, "height": 1350}  -> image/png
// GET  /assets/<path>  -> files under brand-post-generator/ (fonts, logos, brand-kits)
const http = require("http");
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");

const ROOT = path.resolve(__dirname, "..");
const PORT = Number(process.env.PORT || 3300);
const BASE = `http://localhost:${PORT}/assets/`;
const BROWSER =
  process.env.BROWSER_PATH ||
  ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"].find(fs.existsSync);
const TYPES = {
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".svg": "image/svg+xml", ".ttf": "font/ttf", ".otf": "font/otf",
  ".woff": "font/woff", ".woff2": "font/woff2", ".html": "text/html; charset=utf-8",
};
const MAX_BODY = 40 * 1024 * 1024; // uploaded photos arrive base64-embedded in the HTML

let browserP;
const browser = () => (browserP ??= puppeteer.launch({ executablePath: BROWSER, headless: true, args: ["--font-render-hinting=none"] }));

async function render({ html, width = 1080, height = 1350 }) {
  if (typeof html !== "string" || !html) throw Object.assign(new Error("html is required"), { status: 400 });
  // <base> lets templates reference fonts/logos with relative paths like "fonts/Outfit/Outfit-Bold.ttf"
  if (!/<base\s/i.test(html)) html = html.replace(/<head[^>]*>/i, (m) => `${m}<base href="${BASE}">`);
  const page = await (await browser()).newPage();
  try {
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: "networkidle0", timeout: 30000 });
    await page.evaluate(() => document.fonts.ready);
    return await page.screenshot({ type: "png", clip: { x: 0, y: 0, width, height } });
  } finally {
    await page.close();
  }
}

function serveAsset(urlPath, res) {
  const rel = decodeURIComponent(urlPath.slice("/assets/".length));
  const file = path.resolve(ROOT, rel);
  if (!file.startsWith(ROOT + path.sep)) return send(res, 403, "text/plain", "forbidden");
  fs.readFile(file, (err, data) =>
    err ? send(res, 404, "text/plain", "not found") : send(res, 200, TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", data));
}

function send(res, status, type, body) {
  res.writeHead(status, { "Content-Type": type, "Access-Control-Allow-Origin": "*" });
  res.end(body);
}

http
  .createServer((req, res) => {
    const urlPath = req.url.split("?")[0];
    if (req.method === "GET" && urlPath === "/health") return send(res, 200, "application/json", '{"ok":true}');
    if (req.method === "GET" && urlPath.startsWith("/assets/")) return serveAsset(urlPath, res);
    if (req.method !== "POST" || urlPath !== "/render") return send(res, 404, "text/plain", "not found");
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) req.destroy();
      else chunks.push(c);
    });
    req.on("end", async () => {
      try {
        const png = await render(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        send(res, 200, "image/png", png);
      } catch (e) {
        send(res, e.status || 500, "application/json", JSON.stringify({ error: e.message }));
      }
    });
  })
  .listen(PORT, () => console.log(`render-service on http://localhost:${PORT} using ${BROWSER}`));
