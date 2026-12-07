// Teammates' Studio only: "Fetch from Notion" with the teammate's own Notion key (Settings), straight from the Notion API.
// READ-ONLY: only GET and query calls, never a write. Reads Aashish's "Social Media Post" board: weeks "In progress",
// then each week's inline board, cards in "Idea Finalize", and each card's page text. Same shape as notion-week.js.
// The key is kept in studio-config.json's neighbour notion-key.txt (not in the repo, so an update never touches it).
const fs = require("fs"), path = require("path");
const FILE = path.join(__dirname, "..", "notion-key.txt");
const BOARD = "3f15d725ac7580319e6fed12f81342b5"; // "Social Media Post" (Aashish's workspace)
const key = () => { try { return fs.readFileSync(FILE, "utf8").trim(); } catch { return ""; } };
const save = (k) => { k = String(k || "").trim(); if (k) fs.writeFileSync(FILE, k); else fs.rmSync(FILE, { force: true }); };

async function api(k, method, p, body) {
  const r = await fetch("https://api.notion.com/v1/" + p, { method, body: body && JSON.stringify(body),
    headers: { Authorization: "Bearer " + k, "Notion-Version": "2022-06-28", "Content-Type": "application/json" } });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) throw new Error("Notion doesn't accept this key. Check it in Settings > Notion.");
  if (r.status === 404) throw new Error("This Notion key can't see Aashish's \"Social Media Post\" board. Ask Aashish to connect your integration to it.");
  if (!r.ok) throw new Error("Notion: " + (j.message || r.status));
  return j;
}
const all = async (k, method, p, body) => { // follows Notion's pages of 100
  const out = []; let cursor;
  do {
    const j = method === "GET" ? await api(k, "GET", p + (cursor ? `&start_cursor=${cursor}` : "")) : await api(k, "POST", p, { ...body, ...(cursor && { start_cursor: cursor }) });
    out.push(...j.results); cursor = j.has_more ? j.next_cursor : null;
  } while (cursor);
  return out;
};
const status = (name) => ({ filter: { property: "Status", status: { equals: name } } });
const title = (pg) => (Object.values(pg.properties).find((x) => x.type === "title")?.title || []).map((t) => t.plain_text).join("");
const text = (b) => (b[b.type]?.rich_text || []).map((t) => t.plain_text).join("");

async function fetchWeeks() {
  const k = key();
  if (!k) throw new Error("Add your Notion key first: Settings > Notion.");
  const weeks = [];
  for (const w of await all(k, "POST", `databases/${BOARD}/query`, status("In progress"))) {
    const cards = [];
    for (const b of (await all(k, "GET", `blocks/${w.id}/children?page_size=100`)).filter((x) => x.type === "child_database"))
      for (const c of await all(k, "POST", `databases/${b.id}/query`, status("Idea Finalize")))
        cards.push({ name: title(c), body: (await all(k, "GET", `blocks/${c.id}/children?page_size=100`)).map(text).filter(Boolean).join("\n") });
    weeks.push({ name: title(w), url: w.url, cards });
  }
  return { weeks };
}
// Settings > Notion: GET says whether a key is saved (never the key itself); POST {key} saves it ("" removes it).
async function handle(req, res, p, { json, readBody }) {
  if (p !== "/api/notion/key") return false;
  if (req.method !== "POST") { json(res, 200, { set: !!key() }); return true; }
  const k = String((await readBody(req)).key || "").trim();
  if (k && !/^(ntn_|secret_)\w{20,}$/.test(k)) { json(res, 400, { error: "That doesn't look like a Notion key. It starts with ntn_ or secret_." }); return true; }
  save(k); json(res, 200, { set: !!k });
  return true;
}
module.exports = { key, save, fetchWeeks, handle, FILE };
