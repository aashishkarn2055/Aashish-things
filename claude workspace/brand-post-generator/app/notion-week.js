// Notion "Fetch" (Create > Post): reads the weekly Social Media Post board and turns its Idea Finalize cards into post
// ideas. Notion is READ-ONLY here: the Claude session only gets read tools, and the write tools are disallowed too.
// Board layout and IDs: memory notion-social-board.md; plan: .claude/docs/2026-11-30-notion-fetch-plan.md.
const { spawn } = require("child_process");

const WORKSPACE = "c1f5d725-ac75-8130-8072-0003f2725765"; // 3 workspaces share the name "zimox's Space": check by ID
const BOARD = "collection://3f15d725-ac75-803e-94a1-000b849f51cd"; // "Social Media Post": one row per week
const T = "mcp__plugin_brand-voice_notion__";
const READ = ["notion-get-self", "notion-fetch", "notion-query-data-sources", "notion-search"].map((t) => T + t);
const WRITE = ["create-pages", "update-page", "move-pages", "duplicate-page", "delete-pages", "restore-pages", "restore-version",
  "create-database", "delete-databases", "update-data-source", "create-view", "update-view", "create-comment", "update-comment",
  "delete-comment", "create-suggested-edit", "resolve-suggested-edit", "set-comment-reaction", "set-discussion-resolved",
  "create-attachment", "create-file-upload", "update-page-favorites", "update-sidebar-tabs"].map((t) => T + "notion-" + t);

// Card name -> brand slug (Aashish, 2026-11-30). Unknown -> null: he picks the company in the confirm list.
const BRANDS = [[/^info-?x$/, "infox"], [/^ideal-?x$/, "idealx"], [/^(byc|bookyourcargo)$/, "byc"], [/^cargorates?(\.ai)?$/, "cargorate"],
  [/^fr8/, "fr8"], [/^(eol|expressocean(logistics)?)$/, "eol"], [/^(igl|integratedgloballogistics)$/, "igl"], [/^wcm/, "wcm"],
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

const PROMPT = [
  "READ-ONLY Notion fetch for Brand Post Studio. Never create, edit, move, delete or comment on anything in Notion. Never ask questions.",
  `1. Call ${T}notion-get-self and note workspace.id.`,
  `2. Fetch the data source ${BOARD} ("Social Media Post") for its schema, then query its rows whose Status is "In progress". Each row is a week page.`,
  "3. For each week page: fetch it. It holds an inline board database; fetch that database to get its collection:// data source, then query the cards whose Status is \"Idea Finalize\" (ignore every other column). Fetch each of those cards and take the plain text of its page body.",
  'Reply with ONLY this JSON and nothing else: {"workspace":"<id>","weeks":[{"name":"<week page title>","url":"<week page url>","cards":[{"name":"<card Name>","body":"<page body text exactly as written>"}]}]}',
  "If no week is In progress, reply with weeks as []. Stop after the JSON.",
].join("\n");

// One `claude -p` run. The claude.ai Notion connector (another workspace) shadows the plugin one in -p sessions, so
// claude.ai connectors are switched off for this run (spike 2026-11-30).
function fetchBoard({ bin, cwd, timeoutMs = 5 * 60e3 }) {
  const args = ["-p", PROMPT, "--model", "sonnet", "--output-format", "json", "--allowedTools", "ToolSearch", ...READ, "--disallowedTools", ...WRITE];
  return new Promise((resolve, reject) => {
    const env = { ...process.env, ENABLE_CLAUDEAI_MCP_SERVERS: "false" };
    const child = bin.endsWith(".js") ? spawn(process.execPath, [bin, ...args], { cwd, env, windowsHide: true }) : spawn(bin, args, { cwd, env, windowsHide: true });
    let out = "";
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on("data", (c) => (out += c));
    child.on("error", (e) => { clearTimeout(timer); reject(new Error("Could not start Claude: " + e.message)); });
    child.on("close", () => {
      clearTimeout(timer);
      let text = ""; try { text = String(JSON.parse(out.trim().split("\n").pop()).result || ""); } catch {}
      let board = null; try { board = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)); } catch {}
      if (!board || !Array.isArray(board.weeks)) return reject(new Error("Claude didn't return the board. " + text.slice(0, 300)));
      if (board.workspace !== WORKSPACE) return reject(new Error(`Notion is signed in to the wrong Notion workspace (${board.workspace}). In Claude Code run /mcp > plugin:brand-voice:notion > re-authenticate and pick workspace ${WORKSPACE}.`));
      resolve(board);
    });
  });
}
// Two Fetch clicks at once share one run.
let pending = null;
const fetchWeeks = (opts) => pending || (pending = fetchBoard(opts).finally(() => { pending = null; }));

module.exports = { WORKSPACE, brandOf, splitIdeas, toPlan, fetchBoard, fetchWeeks };
