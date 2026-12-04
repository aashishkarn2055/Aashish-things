// Makes a post request brief without n8n, using the exact brand-branch code from the generated workflow.
// Usage:
//   node workflow/make-brief.js --text "Headline\nBody www.infox.com" [--mode idea|content]
//        [--image post.jpg] [--reference ref.png] [--notes "what I like"] [--brand infox] [--out <folder>]
// --brand is only for when the website is inside the image and you have read it yourself.
// Prints the brief path. Files go to D:\Aashish-things\Companies\<Company>\essentials\<slug>-<stamp>\ (user rule: everything on D:),
// or into --out (a studio job passes its own job folder). BPS_HOME changes the D:\Aashish-things\Companies root.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { identifyCompany } = require("./identify");

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, "")] = process.argv[i + 1];
if (!args.text) throw new Error('--text is required (the idea or the exact post copy, with the company website)');

// The brief code lives in the generated workflow file: rebuild it first if a brand kit, strategy or the builder changed.
// shortcut: two jobs starting in the same second right after a brand edit could both rebuild; fine at this volume.
const WF = path.join(__dirname, "brand-post-generator.n8n.json");
const sources = [path.join(__dirname, "build-workflow.js"), path.join(__dirname, "identify.js"),
  ...["brand-kits", "strategies"].flatMap((d) => fs.readdirSync(path.join(__dirname, "..", d)).map((f) => path.join(__dirname, "..", d, f)))];
const built = fs.existsSync(WF) ? fs.statSync(WF).mtimeMs : 0;
if (sources.some((f) => fs.statSync(f).mtimeMs > built))
  require("child_process").execFileSync(process.execPath, [path.join(__dirname, "build-workflow.js")], { stdio: ["ignore", "ignore", "inherit"] });
const wf = JSON.parse(fs.readFileSync(WF, "utf8"));
const kits = fs.readdirSync(path.join(__dirname, "..", "brand-kits")).filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "brand-kits", f), "utf8")));
const registry = kits.map((k) => ({ slug: k.slug, domains: k.identify.domains, name_aliases: k.identify.name_aliases }));

const text = args.text.replace(/\\n/g, "\n").replace(/\r\n?/g, "\n").trim();
const found = args.brand ? { slug: args.brand, via: "given", matched: args.brand } : identifyCompany(text, registry);
if (!found.slug) {
  console.error(found.via === "multiple-websites"
    ? "MULTIPLE_COMPANIES: websites of " + found.candidates.join(", ") + " are all in this text. Split it into one text per post, or ask the user which brand."
    : "NO_COMPANY: no known website in the text. Ask the user for the website (a reference post never counts).");
  process.exit(2);
}
const kit = kits.find((k) => k.slug === found.slug);
if (!kit) throw new Error("Unknown brand: " + found.slug);

const ext = (f) => path.extname(f).slice(1).toLowerCase() || "png";
const p = {
  mode: args.image ? "image" : args.mode === "idea" ? "idea" : "content",
  text, notes: (args.notes || "").trim(),
  image: args.image ? { key: "Image", ext: ext(args.image) } : null,
  reference: args.reference ? { key: "Reference", ext: ext(args.reference) } : null,
  slug: found.slug, matched: found.matched, via: found.via,
};

// Run that brand's branch node exactly as n8n would.
const node = wf.nodes.find((n) => n.name === `${kit.company} ChatGPT brief`);
const run = new Function("$input", `return (async () => {${node.parameters.jsCode}})();`);
run({ first: () => ({ json: p, binary: {} }) }).then(([out]) => {
  // Brand shortcut first (byc-, igl-, apl- ...) so files sort and read by brand.
  const name = `${kit.slug}-${new Date().toISOString().replace(/[-:T]/g, "").slice(0, 12)}`;
  const dir = args.out ? path.resolve(args.out)
    : path.join(path.resolve(process.env.BPS_HOME || path.join(__dirname, "..", "..", "..", "Companies")), kit.company.replace(/[<>:"/\\|?*]/g, "-"), "essentials", name);
  fs.mkdirSync(dir, { recursive: true });
  const prefix = path.join(dir, `${name}-`);
  fs.writeFileSync(prefix + "brief.md", out.json.brief);
  if (args.image) fs.copyFileSync(args.image, prefix + "image." + p.image.ext);
  if (args.reference) fs.copyFileSync(args.reference, prefix + "reference." + p.reference.ext);
  console.log(JSON.stringify({ brand: kit.company, slug: kit.slug, via: found.via, brief: prefix + "brief.md", prefix }));
});
