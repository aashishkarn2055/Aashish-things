// Fits a generated post image to exactly 1080 x 1350 (4:5, or the --size WxH given): scales to cover and crops evenly, so a 4:5 image
// is only resized and a 2:3 image loses equal strips top and bottom (the brief keeps text 6% inside the edges).
// Then places the ORIGINAL logo file on top (always done for final posts: ChatGPT redraws or drops logos).
// Position and size follow the design; an optional #hex backing patch covers ChatGPT's drawn logo when it sits
// on a flat brand-color area (the patch is drawn 12% larger than the logo, behind it).
// Usage: node workflow/fit-post.js <input image> <output.png> [logo.(png|svg) centerX,topY,width[,#hex]]
//        (px in the target frame) [--size WxH, default 1080x1350]; exit 3 = more than 15% cut off
const fs = require("fs");
const path = require("path");
const puppeteer = require("../render-service/node_modules/puppeteer-core");

const args = process.argv.slice(2);
const si = args.indexOf("--size");
const [W, H] = si < 0 ? [1080, 1350] : (args.splice(si, 2)[1] || "").split("x").map(Number);
if (!(W >= 100 && H >= 100)) throw new Error("--size needs WxH, e.g. 1920x600");
const [input, output, logo, box] = args;
if (!input || !output) throw new Error("Usage: node workflow/fit-post.js <input image> <output.png> [logo.png centerX,topY,width]");
if (logo && !/^\d+,\d+,\d+(,#[0-9a-fA-F]{6})?$/.test(box || "")) throw new Error("Logo needs a box: centerX,topY,width[,#hex]");
const [cx, top, lw] = logo ? box.split(",").slice(0, 3).map(Number) : [];
const patch = logo ? box.split(",")[3] : null;
const logoMime = logo && path.extname(logo).toLowerCase() === ".svg" ? "image/svg+xml" : "image/png";
const logoTag = logo
  ? `${patch ? `<div id="p" style="position:absolute;background:${patch}"></div>` : ""}<img id="l" src="data:${logoMime};base64,${fs.readFileSync(logo).toString("base64")}" style="position:absolute;left:${cx - lw / 2}px;top:${top}px;width:${lw}px">`
  : "";
const BROWSER = ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"].find(fs.existsSync);
const mime = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" }[path.extname(input).toLowerCase()] || "image/png";
const src = `data:${mime};base64,${fs.readFileSync(input).toString("base64")}`;

(async () => {
  const browser = await puppeteer.launch({ executablePath: BROWSER, headless: true });
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H });
  await page.setContent(`<html><body style="margin:0"><img id="i" src="${src}" style="display:block;width:${W}px;height:${H}px;object-fit:cover">${logoTag}</body></html>`);
  const [w, h] = await page.$eval("#i", (i) => i.decode().then(() => [i.naturalWidth, i.naturalHeight]));
  if (logo) {
    // Size the backing patch from the logo's rendered height (known only after it loads).
    await page.$eval("#l", (l) => l.decode());
    if (patch) await page.evaluate(() => {
      const r = document.getElementById("l").getBoundingClientRect(), p = document.getElementById("p").style;
      Object.assign(p, { left: r.left - r.width * 0.06 + "px", top: r.top - r.height * 0.06 + "px", width: r.width * 1.12 + "px", height: r.height * 1.12 + "px" });
    });
  }
  await page.screenshot({ path: output, type: "png", clip: { x: 0, y: 0, width: W, height: H } });
  await browser.close();
  const lost = Math.max(0, 1 - (w / h) / (W / H), 1 - (W / H) / (w / h));
  console.log(JSON.stringify({ output, source: `${w}x${h}`, croppedPercent: Math.round(lost * 100) }));
  if (lost > 0.15) process.exitCode = 3; // file is written, but too much was cut: ask ChatGPT for a closer shape
})();
