// Stats > "Cost and images": estimated Claude cost and saved image files per local day. Read only.
// Cost = the list-price figure in each log's result lines, not money paid.
const fs = require("fs");
const path = require("path");
const { readUsage, cached } = require("./stats");

const ls = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
const json = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")) ?? d; } catch { return d; } };
const day = (t) => { const d = new Date(t); return t && !isNaN(d) ? d.toLocaleDateString("en-CA") : ""; };
const IMG = /\.(png|jpe?g|webp|gif)$/i;

// assistant: the assistant data folder, or null (one company picked: chats belong to no company).
async function money({ companies, jobDirs = new Map(), assistant = null, all = true, since }) {
  const days = {};
  const add = (t, k, v) => { const d = day(t); if (!d || !v || (since && new Date(t) < new Date(since))) return null; const row = (days[d] ||= { date: d, studio: 0, chat: 0, images: 0, chatImages: 0, tokens: 0, from: {} }); row[k] += v; return row; };
  const tag = (row, label, n) => { if (row) row.from[label] = (row.from[label] || 0) + n; };
  const names = Object.fromEntries(companies.map((c) => [c.slug, c.company || c.slug]));
  let seen = 0;
  const logs = async (dir, key, when) => {
    if (++seen % 20 === 0) await new Promise(setImmediate); // the Studio runs browser jobs in this process
    for (const f of ls(dir).filter((f) => /^log.*\.jsonl$/.test(f))) {
      const file = path.join(dir, f);
      try { for (const r of cached(file, readUsage).runs) { const at = r.at || when || fs.statSync(file).mtimeMs; add(at, key, r.costUSD); add(at, "tokens", Object.values(r.tokens || {}).reduce((a, b) => a + b, 0)); } } catch {}
    }
  };

  const dirs = [...companies.flatMap((c) => ls(path.join(c.dir, "essentials")).map((id) => path.join(c.dir, "essentials", id))), ...jobDirs.values()];
  const slugs = new Set(companies.map((c) => c.slug)), done = new Set();
  for (const dir of dirs) {
    const j = json(path.join(dir, "job.json"), null);
    if (!j?.id || done.has(j.id) || (!all && !slugs.has(j.brand))) continue;
    done.add(j.id);
    const n = (Array.isArray(j.results) ? j.results : []).filter((x) => IMG.test(x?.file || x)).length;
    const kind = { posts: "post", thumbnails: "thumbnail" }[j.lib || "posts"] || j.lib;
    tag(add(j.created, "images", n), "Studio: " + (names[j.brand] || j.brand || "no company") + ", " + kind, n);
    await logs(dir, "studio", j.created);
  }
  for (const c of companies) {
    for (const line of (() => { try { return fs.readFileSync(path.join(c.dir, "lessons", "log-learner.jsonl"), "utf8").split("\n"); } catch { return []; } })()) {
      try { const u = JSON.parse(line); add(u.time, "studio", u.costUSD); add(u.time, "tokens", Object.values(u.tokens || {}).reduce((a, b) => a + b, 0)); } catch {}
    }
  }
  if (assistant) {
    for (const id of ls(path.join(assistant, "threads"))) await logs(path.join(assistant, "threads", id), "chat");
    const once = new Set(); // one banner saved as .jpg and .png (or @2x) counts once
    for (const a of json(path.join(assistant, "assets", "index.json"), [])) {
      const key = a.thread + "/" + String(a.file).replace(/(@2x)?\.\w+$/, "");
      if (!IMG.test(a.file) || once.has(key) || !fs.existsSync(path.join(assistant, "assets", path.basename(a.file)))) continue;
      once.add(key);
      // an old chat waits in assets\\deletable\\assistant until the clean-up empties it
      const title = [path.join(assistant, "threads"), path.join(assistant, "..", "..", "..", "assets", "deletable", "assistant")]
        .map((d) => json(path.join(d, path.basename(String(a.thread)), "thread.json"), {}).title).find(Boolean);
      tag(add(a.at, "chatImages", 1), "Chat: " + (title || "deleted chat"), 1);
    }
  }
  return { chats: !!assistant, days: Object.values(days).sort((a, b) => (a.date < b.date ? 1 : -1)) };
}

module.exports = { money };
