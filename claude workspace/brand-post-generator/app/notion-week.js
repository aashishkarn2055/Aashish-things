// Notion "Fetch" (Create > Post): reads the weekly Social Media Post board and turns its Idea Finalize cards into post
// ideas. Notion is READ-ONLY here: this file only sends GETs and data source queries. Key: NOTION_API_KEY in <project>\.env.
// Board layout and IDs: memory notion-social-board.md; plan: .claude/docs/2026-11-30-notion-fetch-plan.md.
const fs = require("fs");
const path = require("path");

const WORKSPACE = "c1f5d725-ac75-8130-8072-0003f2725765"; // 3 workspaces share the name "zimox's Space": check by ID
const BOARD = "3f15d725-ac75-803e-94a1-000b849f51cd"; // data source "Social Media Post": one row per week

// Card name -> brand slug (Aashish, 2026-11-30). Unknown -> null: he picks the company in the confirm list.
const BRANDS = [[/^info-?x$/, "infox"], [/^ideal-?x$/, "idealx"], [/^(byc|bookyourcargo)$/, "byc"], [/^cargorates?(\.ai)?$/, "cargorate"],
  [/^fr8/, "fr8"], [/^(eol|expressocean(logistics)?)$/, "eol"], [/^(igl|integratedgloballogistics)$/, "igl"], [/^wcm/, "wcm"], [/^(ift|internationalfreighttransport)$/, "ift"],
  [/^(ls|linearship+ing)$/, "ls"], [/^(apl|atlanticpacificlines?)$/, "apl"], [/^(ugs|usgs|usglobalshipping)$/, "usgs"]];
const brandOf = (name) => { const k = String(name || "").toLowerCase().replace(/[\s_]+/g, ""); return BRANDS.find(([re]) => re.test(k))?.[1] || null; };

// Not made as single posts (carousels only when Aashish asks; the rest have their own flows).
const SKIP = /video|\bvdo\b|drayage index|ocean pulse|blog recap|carousel/i;
const splitIdeas = (body) => String(body || "").split(/[,\n]+/).map((s) => s.replace(/^[\s\-–•*]+|[\s\-–.]+$/g, "")).filter(Boolean);

function toPlan(board) {
  return { weeks: (board.weeks || []).map((w) => ({ name: w.name, url: w.url, items: (w.cards || []).flatMap((c) => {
    const brand = brandOf(c.name), ideas = splitIdeas(c.body);
    if (!ideas.length) return [{ card: c.name, brand, idea: "", skip: "empty card" }];
    return ideas.map((idea) => ({ card: c.name, brand, idea, skip: (SKIP.exec(idea)?.[0] || "").toLowerCase() || null }));
  }) })) };
}

const ENV_FILE = path.join(__dirname, "..", "..", "..", ".env"); // <project>\.env
function key() {
  if ("NOTION_API_KEY" in process.env) return process.env.NOTION_API_KEY.trim();
  try { return (/^NOTION_API_KEY=(.*)$/m.exec(fs.readFileSync(ENV_FILE, "utf8")) || [])[1]?.trim() || ""; } catch { return ""; }
}

async function call(k, url, body) {
  for (let tries = 0; ; tries++) {
    const r = await fetch(`${process.env.NOTION_URL || "https://api.notion.com/v1"}/${url}`, { method: body ? "POST" : "GET", body: body && JSON.stringify(body),
      headers: { Authorization: "Bearer " + k, "Notion-Version": "2025-09-03", "Content-Type": "application/json" }, signal: AbortSignal.timeout(30e3) })
      .catch((e) => { throw new Error("Could not reach Notion: " + (e.cause?.message || e.message)); });
    if (r.status === 429 && tries < 3) { await new Promise((ok) => setTimeout(ok, 1000 * Number(r.headers.get("retry-after") || 1))); continue; }
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j;
    if (r.status === 401) throw new Error("Notion refused the key. Put a valid NOTION_API_KEY in the project's .env file.");
    if (r.status === 404) throw new Error('The Notion key cannot see this page. In Notion, open "Social Media Post" > ... > Connections and add the integration.');
    throw new Error(`Notion error ${r.status}: ${j.message || j.code || r.statusText}`);
  }
}
// Every page of a list: a data source query (with a filter) or a block's children.
async function all(k, url, filter) {
  const out = [];
  for (let cursor; ;) {
    const j = filter ? await call(k, url, { filter, page_size: 100, start_cursor: cursor })
      : await call(k, url + "?page_size=100" + (cursor ? "&start_cursor=" + cursor : ""));
    out.push(...j.results);
    if (!j.has_more) return out;
    cursor = j.next_cursor;
  }
}
// A page's blocks with the nested ones (toggles, columns, sub-bullets), in reading order.
async function blocks(k, id) {
  const out = [];
  for (const b of await all(k, `blocks/${id}/children`)) {
    out.push(b);
    if (b.has_children && b.type !== "child_page" && b.type !== "child_database") out.push(...await blocks(k, b.id));
  }
  return out;
}
const title = (page) => (Object.values(page.properties).find((p) => p.type === "title")?.title || []).map((t) => t.plain_text).join("");
const status = (name) => ({ property: "Status", status: { equals: name } });

async function fetchBoard() {
  const k = key();
  if (!k) throw new Error("No NOTION_API_KEY in the project's .env file.");
  const workspace = (await call(k, "users/me")).bot?.workspace_id;
  if (workspace !== WORKSPACE) throw new Error(`The key belongs to the wrong Notion workspace (${workspace}). Put a NOTION_API_KEY for workspace ${WORKSPACE} in .env.`);
  const weeks = [];
  for (const week of await all(k, `data_sources/${BOARD}/query`, status("In progress"))) {
    const cards = [];
    for (const db of (await blocks(k, week.id)).filter((b) => b.type === "child_database")) {
      for (const source of (await call(k, "databases/" + db.id)).data_sources) {
        for (const card of await all(k, `data_sources/${source.id}/query`, status("Idea Finalize"))) {
          const body = (await blocks(k, card.id)).map((b) => (b[b.type]?.rich_text || []).map((t) => t.plain_text).join("")).join("\n");
          cards.push({ name: title(card), body });
        }
      }
    }
    weeks.push({ name: title(week), url: week.url, cards });
  }
  return { workspace, weeks };
}
// Two Fetch clicks at once share one run.
let pending = null;
const fetchWeeks = () => pending || (pending = fetchBoard().finally(() => { pending = null; }));

module.exports = { WORKSPACE, brandOf, splitIdeas, toPlan, fetchBoard, fetchWeeks };
