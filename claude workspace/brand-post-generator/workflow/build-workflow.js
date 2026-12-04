// Generates the importable n8n workflow (workflow/brand-post-generator.n8n.json) from brand-kits/*.json and
// strategies/*.md. Re-run after changing a brand kit or a strategy:  node workflow/build-workflow.js
//
// Flow: Form -> Prepare input (find website in the post text) -> [read website from the post image with
//   Claude if needed] -> Route by website (one output per company) -> <Company> ChatGPT brief (own branch)
//   -> Save request files (~/.n8n-files/brand-posts/<id>-<slug>/) -> Request saved page.
// The post images themselves are generated in ChatGPT (Brave) from that brief: 3 variations, no fixed templates.
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
// CLAUDE_URL / OUT / REQUESTS_DIR overrides exist only for the offline test (workflow/test/).
const OUT = process.env.OUT || path.join(__dirname, "brand-post-generator.n8n.json");
const CLAUDE_URL = process.env.CLAUDE_URL || "https://api.anthropic.com/v1/messages";
const REQUESTS_DIR = (process.env.REQUESTS_DIR || path.join(os.homedir(), ".n8n-files", "brand-posts")).replace(/\\/g, "/");
const MODEL = "claude-opus-5-5";
const API_HEADERS = [
  { name: "anthropic-version", value: "2026-10-21" },
  { name: "anthropic-beta", value: "server-side-fallback-2026-07-01" },
];

const kits = fs
  .readdirSync(path.join(ROOT, "brand-kits"))
  .filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(fs.readFileSync(path.join(ROOT, "brand-kits", f), "utf8")))
  .sort((a, b) => a.company.localeCompare(b.company));
const readStrategy = (name) => {
  const f = path.join(ROOT, "strategies", `${name}.md`);
  return fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim() : "";
};
const GLOBAL = readStrategy("_global");
const PRINCIPLES = GLOBAL.split("## Design-principle pool")[1].split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2).trim());
const registry = kits.map((k) => ({ slug: k.slug, domains: k.identify.domains, name_aliases: k.identify.name_aliases }));
const identifySrc = fs.readFileSync(path.join(__dirname, "identify.js"), "utf8").replace(/^if \(typeof module.*$/m, "");

// ---------- Code node sources (run inside n8n) ----------

const prepareCode = `// Reads the form and finds the company website in the post text. Only the post's own text and image can
// decide the company; a reference post (often another brand) is never used for that.
${identifySrc}
const REGISTRY = ${JSON.stringify(registry)};
const item = $input.first();
const f = item.json;
const pick = (label) => f[label] ?? f[Object.keys(f).find((k) => k.toLowerCase().startsWith(label.toLowerCase()))];
const given = String(pick("What are you giving") || "").toLowerCase();
const text = String(pick("Text") || "").replace(/\\r\\n?/g, "\\n").trim(); // browsers submit CRLF
const notes = String(pick("Reference notes") || "").replace(/\\r\\n?/g, "\\n").trim();
const bin = item.binary || {};
const image = bin.Image ? { key: "Image", mime: bin.Image.mimeType, ext: bin.Image.fileExtension || "png" } : null;
const reference = bin.Reference ? { key: "Reference", mime: bin.Reference.mimeType, ext: bin.Reference.fileExtension || "png" } : null;
const mode = image ? "image" : given.startsWith("idea") ? "idea" : "content";
if (given.startsWith("image") && !image) throw new Error("You chose Image + content but no image was uploaded.");

const found = identifyCompany(text, REGISTRY);
const needImageRead = !found.slug && !!image;
let visionRequest = null;
if (needImageRead) {
  const b64 = (await this.helpers.getBinaryDataBuffer(0, "Image")).toString("base64");
  visionRequest = {
    model: "${MODEL}", max_tokens: 1024, fallbacks: "default", output_config: { effort: "low" },
    messages: [{ role: "user", content: [
      { type: "image", source: { type: "base64", media_type: image.mime, data: b64 } },
      { type: "text", text: "This is a social media post image. Write out every website address, domain, email domain and company name you can see in it, one per line. If there are none, reply NONE." },
    ] }],
  };
}
return [{ json: { mode, text, notes, image, reference, slug: found.slug, matched: found.matched, via: found.via, needImageRead, visionRequest }, binary: bin }];`;

const identifyImageCode = `// Matches the website/company Claude read from the post image against the brand registry.
${identifySrc}
const REGISTRY = ${JSON.stringify(registry)};
const prep = $("Prepare input").first();
const res = $input.first().json;
const seen = (res.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\\n");
const found = identifyCompany(seen, REGISTRY);
return [{ json: { ...prep.json, visionRequest: null, slug: found.slug, matched: found.matched, via: found.slug ? "post image" : "none", seenInImage: seen, visionError: res.error ? String(res.error.message || res.error) : null }, binary: prep.binary }];`;

const brandCode = (kit) => `// ${kit.company} branch: this brand's kit and strategy only. Writes the ChatGPT brief for this request.
const KIT = ${JSON.stringify(kit)};
const GLOBAL_STRATEGY = ${JSON.stringify(GLOBAL)};
const BRAND_STRATEGY = ${JSON.stringify(readStrategy(kit.slug))};
const PRINCIPLES = ${JSON.stringify(PRINCIPLES)};
const ROOT = ${JSON.stringify(ROOT.replace(/\\/g, "/"))};
const item = $input.first();
const p = item.json;

// Three different design principles per request, so the variations never share one idea.
const pool = [...PRINCIPLES];
const picks = Array.from({ length: 3 }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
const hexes = (list) => list.filter(Boolean).map((c) => c.name + " " + c.hex).join(", ");
const c = KIT.colors;
const logoLines = ["on_light", "on_dark", "icon"].filter((k) => KIT.logos[k]).map((k) => "- " + k + ": " + ROOT + "/" + KIT.logos[k]);
const essential = KIT.gradients.filter((g) => g.essential).map((g) => "- " + g.name + ": " + g.css + " (" + g.use + ")");

// "3c" in the text (user shorthand) asks for: eyebrow (when it suits), heading, subheading, 3-4 pointers with icons.
const threeC = /(^|[^a-z0-9])3c(?![a-z0-9])/i.test(p.text);
const LAYOUT_3C = "LAYOUT (3c): an eyebrow (a short label above the heading, only when the content suits one), a heading, a subheading, then 3-4 short pointers, each with its own simple icon that matches the pointer, drawn in the brand colors and the post's style.";
// An idea never gets placeholder text: Claude writes the real copy from the brand's own website first (user rule).
const fromSite = "[COPY: Claude replaces this line with the copy written from " + KIT.website + ", see \\"Copy from the website\\" in the brief]";
// Font goes to ChatGPT as files AND as a rendered sample image of the real letters (it copies what it can see).
const fontRoles = ["headline", "subhead", "body"].filter((r) => KIT.font[r]).map((r) => r + " " + KIT.font[r].weight + " " + KIT.font[r].file).join(", ");
const fontFiles = ["headline", "subhead", "body"].filter((r) => KIT.font[r]).map((r) => "- font " + r + ": " + ROOT + "/" + KIT.font.files_dir + "/" + KIT.font[r].file);
const copyBlock = [
  p.mode === "idea"
    ? "IDEA: " + p.text + "\\nCOPY (use word for word; *asterisks* mark words to emphasise, drop the asterisks):\\n" + fromSite
    : "EXACT COPY (use word for word, no rewording; *asterisks* mark words to emphasise, drop the asterisks):\\n" + (threeC ? p.text.replace(/(^|[^a-z0-9])3c(?![a-z0-9])[ \\t]*\\n?/gi, "$1").trim() : p.text)
      + (threeC ? "\\nPARTS NOT GIVEN ABOVE (eyebrow, subheading, pointers):\\n" + fromSite : ""),
  threeC ? LAYOUT_3C : "",
].filter(Boolean).join("\\n");
const copyTask = p.mode === "idea" || threeC
  ? "## Copy from the website (Claude writes this before sending)\\nOpen " + KIT.website + " (WebFetch, or a Brave tab if that is blocked) and read the pages about this topic. Write " + (p.mode === "idea" ? "the post copy" : "only the parts the user did not give") + (threeC ? " in the 3c structure: eyebrow (only if it suits), heading, subheading, 3-4 pointers, each pointer with the icon to draw" : ". Without 3c the structure is your choice (headline, body, eyebrow, pointers, a stat... whatever suits this post), but every word comes from the website") + ". Use only facts, services and numbers found on the website, in the brand voice; never invent numbers or claims and never send placeholder text like \\"Headline goes here\\". Put the copy into the prompt below in place of the [COPY: ...] line and save it here."
  : "";

const prompt = [
  "Create a social media post for " + KIT.company + " (" + KIT.website + ").",
  "Format: 4:5 portrait (final size 1080 x 1350). Keep all text and the logo at least 6% inside every edge.",
  "",
  "PHOTOGRAPHY: real, ultra-realistic photography only. No illustration, no vector/3D-render look. NO GEOMETRIC SHAPES: no colour panels, bands, blocks or boxes behind the text, no gradient bars, no circles, triangles or chevrons; the photo fills the whole post and the text sits directly on it (use calm areas of the photo or a soft photo fade for legibility). Only allowed, small and only if useful: a button shape for a call to action or a thin strip at the bottom for the website. Small icons are fine. NO FACES: no portraits and no visible human faces" + (/(faces?|portraits?)/i.test(p.text + " " + p.notes) ? " unless the request above asks for a person" : "") + "; if workers help the scene, show only a few, from behind, far away or cropped, faces never visible. No golden sun or golden-hour flare. No rust, no dirt; ships, containers and trucks are clean and modern. REAL-WORLD COLOURS: the ocean, sky, containers, ships, trucks and equipment keep their true natural colours; never tint, grade or wash the photo in the brand colours (no red sea, no red sky, no brand-coloured containers unless the request asks). Brand colours go only on the text, icons, buttons and the website strip.",
  p.mode === "image" ? "Use the attached post image as the main visual. Do not replace it with another image." : "Choose a real, believable logistics photograph that fits the message.",
  "",
  "BRAND (stay strictly inside it):",
  "- Colors (only for text, icons, buttons and the website strip; the photo keeps real-world colours): " + hexes([c.primary, c.secondary, ...(c.accent || []), ...(c.neutrals || [])]),
  essential.length ? "- Brand gradients:\\n" + essential.join("\\n") : "- No brand gradients.",
  "- FONT: " + KIT.font.family + " ONLY, for every word on the post (" + fontRoles + "). The attached font sample image and font files show its exact letter shapes: copy those letterforms exactly (stroke weight, letter width, the shapes of a, g, R, G, Q and the numbers). Do not substitute a similar-looking font.",
  "- Logo: place the attached original logo file as-is and give it a clean spot that suits the layout. Never redraw or recolor it.",
  "- Show the website " + KIT.website + " on the post, small and in the light weight of the brand font (never bold).",
  "- Voice: " + (KIT.voice.tone || ""),
  "",
  copyBlock,
  "",
  "TYPOGRAPHY: must not look like a generic social post. Make one deliberate typographic idea the hero of the layout.",
  "",
  BRAND_STRATEGY ? "BRAND RULES:\\n" + BRAND_STRATEGY : "",
  p.reference ? "\\nREFERENCE: a reference post is attached. Apply its design strategy (see the analysis I will give you) to this brand, with our colors, font, logo and content. Do not copy its brand, colors, text or logo." : "",
  p.notes ? "\\nNOTES FROM THE USER: " + p.notes : "",
].filter((l) => l !== "").join("\\n");

const brief = [
  "# Post request: " + KIT.company,
  "",
  "- Website (unique id): " + KIT.website + " (found via " + p.via + (p.matched ? ": " + p.matched : "") + ")",
  "- Input: " + p.mode + (p.reference ? " + reference" : ""),
  "- Variations to generate in ChatGPT: 3",
  "",
  "## Upload to ChatGPT",
  ...logoLines,
  "- font sample (make it first, with this post's own copy): node '" + ROOT + "/workflow/font-sample.js' " + KIT.slug + " '<same prefix as this file>-font-sample.png' '<headline>|<subhead>|<body>'",
  ...fontFiles,
  p.image ? "- post image: <same prefix as this file>-image." + p.image.ext : "",
  p.reference ? "- reference: <same prefix as this file>-reference." + p.reference.ext : "",
  "",
  p.reference ? "## Reference analysis (Claude writes this before sending)\\nWhat makes the reference work: layout, hierarchy, crop, light, color logic, type treatment, negative space, focal point, the main trick. Then how each one maps to " + KIT.company + "." : "",
  "",
  copyTask,
  "",
  "## ChatGPT prompt (send with the uploads)",
  "",
  prompt,
  "",
  "## Variations (ask for each separately, all 3 must look different)",
  ...picks.map((x, i) => "- Variation " + (i + 1) + ": design principle: " + x),
  "",
  "## Checks before accepting an image",
  "- Brand colors on text, icons and buttons only; the photo (sea, sky, containers) in real-world colours, not tinted; " + KIT.website + " visible",
  "- FONT CHECK (every post): put the post next to the font sample and compare the lettering (a, g, R, G, Q, numbers, stroke weight, letter width). If it is not " + KIT.font.family + ", ask ChatGPT in the same chat to redo only the text in the attached font, keeping everything else. After 2 failed tries, tell the user that version's font is off instead of accepting it silently.",
  "- Real logo file placed on top as the last step (fit-post.js with the logo), positioned for this design; nothing fake left around it",
  "- Copy exact (an idea's copy written from the website, never placeholder text)" + (threeC ? "; 3c: heading, subheading, 3-4 pointers with matching icons" : "") + "; real ultra-realistic photo; no golden sun, rust, dirt or illustration",
  "- No shapes/panels/bands behind text (only a small button or thin bottom website strip); no visible human faces",
  "- Typography not generic (see banned list in strategies/_global.md)",
  "- Fits 4:5 without cutting text or logo",
  "",
  "## Global strategy",
  GLOBAL_STRATEGY,
].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\\n");

return [{ json: { ...p, slug: KIT.slug, company: KIT.company, brief, principles: picks }, binary: item.binary }];`;

const packCode = `// One item per file to save: brief.md, the post image and the reference (when given).
const p = $input.first();
// The write node does not create folders, so files sit flat in the requests folder: <id>-<slug>-<name>.
const dir = ${JSON.stringify(REQUESTS_DIR)};
const prefix = dir + "/" + p.json.slug + "-" + $execution.id + "-"; // brand shortcut first: byc-12-brief.md
const out = [{ json: { path: prefix + "brief.md", dir }, binary: { data: await this.helpers.prepareBinaryData(Buffer.from(p.json.brief, "utf8"), "brief.md", "text/markdown") } }];
for (const k of ["image", "reference"]) {
  const meta = p.json[k];
  if (meta) out.push({ json: { path: prefix + k + "." + meta.ext, dir }, binary: { data: p.binary[meta.key] } });
}
return out;`;

const savedCode = `// Collapses the written files into one item for the final page.
const items = $input.all();
return [{ json: { dir: items[0].json.dir, files: items.map((i) => i.json.path.split("/").pop()) } }];`;

// ---------- n8n nodes ----------

let idN = 0;
const id = () => `00000000-0000-4000-8000-${String(++idN).padStart(12, "0")}`;
const nodes = [];
const connections = {};
const node = (name, type, typeVersion, position, parameters, extra = {}) => (nodes.push({ id: id(), name, type, typeVersion, position, parameters, ...extra }), name);
const link = (from, to, output = 0) => {
  connections[from] ??= { main: [] };
  while (connections[from].main.length <= output) connections[from].main.push([]);
  connections[from].main[output].push({ node: to, type: "main", index: 0 });
};
const code = (name, position, jsCode) => node(name, "n8n-nodes-base.code", 2, position, { jsCode });
const cond = (left, operator, right = "") => ({
  options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
  conditions: [{ id: id(), leftValue: left, rightValue: right, operator }],
  combinator: "and",
});

const form = node("Post request form", "n8n-nodes-base.formTrigger", 2.3, [0, 300], {
  formTitle: "Brand post generator",
  formDescription: "Give an idea, post text, or an image with text. The company website in the text or the post image decides the brand. Add a reference post (any brand) to borrow its design strategy.",
  formFields: { values: [
    { fieldLabel: "What are you giving?", fieldType: "dropdown", requiredField: true,
      fieldOptions: { values: [{ option: "Idea" }, { option: "Content" }, { option: "Image + content" }] } },
    { fieldLabel: "Text", fieldType: "textarea", requiredField: true,
      placeholder: "Idea, or the exact post copy (first line = headline). Include the company website, e.g. www.infox.com. Wrap words in *asterisks* to emphasise them." },
    { fieldLabel: "Image", fieldType: "file", multipleFiles: false, acceptFileTypes: ".png, .jpg, .jpeg, .webp" },
    { fieldLabel: "Reference", fieldType: "file", multipleFiles: false, acceptFileTypes: ".png, .jpg, .jpeg, .webp" },
    { fieldLabel: "Reference notes", fieldType: "textarea", placeholder: "Optional: what you like about the reference" },
  ] },
  options: { appendAttribution: false },
}, { webhookId: "7c1f3a52-2b7e-4d55-9a61-0b5e7a1d0001" });

const prepare = code("Prepare input", [240, 300], prepareCode);
const needImg = node("Website only in post image?", "n8n-nodes-base.if", 2.2, [480, 300], {
  conditions: cond("={{ $json.needImageRead }}", { type: "boolean", operation: "true", singleValue: true }), options: {},
});
const readImg = node("Read website from post image", "n8n-nodes-base.httpRequest", 4.2, [720, 160], {
  method: "POST", url: CLAUDE_URL,
  authentication: "genericCredentialType", genericAuthType: "httpHeaderAuth",
  sendHeaders: true, headerParameters: { parameters: API_HEADERS },
  sendBody: true, specifyBody: "json", jsonBody: "={{ JSON.stringify($json.visionRequest) }}",
  options: { timeout: 120000 },
}, { credentials: { httpHeaderAuth: { id: "", name: "Anthropic API key" } }, onError: "continueRegularOutput" });
const idImg = code("Identify from post image", [960, 160], identifyImageCode);

const route = node("Route by website", "n8n-nodes-base.switch", 3.2, [1200, 300], {
  rules: { values: kits.map((k) => ({
    conditions: cond("={{ $json.slug }}", { type: "string", operation: "equals" }, k.slug),
    renameOutput: true, outputKey: k.company,
  })) },
  options: { fallbackOutput: "extra", renameFallbackOutput: "Company not found" },
});

const pack = code("Pack request files", [1740, 300], packCode);
const write = node("Save request files", "n8n-nodes-base.readWriteFile", 1, [1980, 300], {
  operation: "write", fileName: "={{ $json.path }}", dataPropertyName: "data", options: {},
});
const saved = code("Collect saved files", [2220, 300], savedCode);
const done = node("Request saved", "n8n-nodes-base.form", 2.3, [2460, 300], {
  operation: "completion", respondWith: "text", completionTitle: "Request saved",
  completionMessage: "={{ 'Saved to ' + $json.dir + ' (' + $json.files.join(', ') + '). Ask Claude to run it: Claude analyses any reference, then generates 3 variations in ChatGPT and fits them to 1080 x 1350.' }}",
  options: {},
}, { webhookId: "5d2e8b10-6c3f-4a71-8e22-0b5e7a1d0002" });
const notFound = node("Company not found", "n8n-nodes-base.form", 2.3, [1480, 300 + (kits.length / 2 + 1) * 140], {
  operation: "completion", respondWith: "text", completionTitle: "Which company is this for?",
  completionMessage: "No company website was found in the post text or the post image (a reference post never counts). Add the website, for example www.infox.com, to the text and submit again.", options: {},
}, { webhookId: "9a4c6e21-3d8b-4f02-b7a5-0b5e7a1d0003" });

link(form, prepare);
link(prepare, needImg);
link(needImg, readImg, 0);
link(needImg, route, 1);
link(readImg, idImg);
link(idImg, route);
kits.forEach((k, i) => {
  const b = code(`${k.company} ChatGPT brief`, [1480, 300 + (i - (kits.length - 1) / 2) * 140], brandCode(k));
  link(route, b, i);
  link(b, pack);
});
link(route, notFound, kits.length);
link(pack, write);
link(write, saved);
link(saved, done);

fs.mkdirSync(REQUESTS_DIR, { recursive: true }); // n8n can only write inside an existing folder
fs.writeFileSync(OUT, JSON.stringify({ name: "Brand post generator", nodes, connections, settings: { executionOrder: "v1" }, pinData: {}, meta: { templateCredsSetupCompleted: false } }, null, 2));
console.log(`wrote ${path.relative(ROOT, OUT)}: ${nodes.length} nodes, ${kits.length} brand branches, requests -> ${REQUESTS_DIR}`);
