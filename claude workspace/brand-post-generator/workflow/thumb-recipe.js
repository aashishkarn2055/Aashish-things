// Variety picker for blog thumbnails (blog-thumbnail skill). Each thumbnail is a recipe on 5 axes; a new one must
// differ from each of the company's last 8 on at least 3 axes (and A from B), so no two blogs get the same look.
//   node thumb-recipe.js pick <history.json> [--light a,b] [--n 2]   -> {"recipes": [...], "recentSubjects": [...]}
//   node thumb-recipe.js record <history.json> '<json entry>'        -> appends {date, ...entry}
const fs = require("fs");

const AXES = {
  shot: ["aerial-drone-oblique", "top-down", "wide-establishing", "eye-level-mid", "low-angle", "long-lens-compressed", "close-detail", "interior-wide"],
  place: ["left-third", "right-third", "leading-lines", "layered-foreground", "symmetric", "off-centre-negative-space", "diagonal"],
  light: ["bright-midday", "soft-overcast", "morning-haze", "afternoon-side-light", "blue-hour", "night-floodlit", "indoor-industrial"],
  mood: ["brand-colour-dominant", "neutral-with-brand-accent", "cool-tones", "warm-neutral", "high-contrast", "muted-soft"],
  logo: ["none", "container", "trailer", "warehouse-wall", "truck-door"],
};
const KEYS = Object.keys(AXES);
const differs = (a, b) => KEYS.filter((k) => a[k] !== b[k]).length;

function pick(history = [], { light, n = 2, rand = Math.random } = {}) {
  const pools = { ...AXES, light: light?.length ? light : AXES.light };
  const recent = history.slice(-8), out = [];
  const one = () => Object.fromEntries(KEYS.map((k) => [k, pools[k][Math.floor(rand() * pools[k].length)]]));
  const score = (r) => Math.min(...[...recent, ...out].map((h) => differs(r, h)), KEYS.length);
  for (let i = 0; i < n; i++) {
    let best = one();
    for (let t = 0; t < 400 && score(best) < 3; t++) { const c = one(); if (score(c) > score(best)) best = c; } // best effort if pools are tiny
    out.push(best);
  }
  return { recipes: out, recentSubjects: history.slice(-5).map((h) => h.subject) };
}

const read = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { if (e.code === "ENOENT") return []; throw e; } };

if (require.main === module) {
  const [cmd, file, ...rest] = process.argv.slice(2);
  const opt = (k) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : undefined; };
  if (cmd === "pick") console.log(JSON.stringify(pick(read(file), { light: opt("--light")?.split(","), n: Number(opt("--n") || 2) }), null, 1));
  else if (cmd === "record") {
    const entry = JSON.parse(rest[0]); // throws on bad JSON: nothing written
    const list = read(file); list.push({ date: new Date().toISOString().slice(0, 10), ...entry });
    fs.writeFileSync(file + ".tmp", JSON.stringify(list, null, 1)); fs.renameSync(file + ".tmp", file);
    console.log("recorded", list.length);
  } else { console.error("usage: thumb-recipe.js pick|record <history.json> ..."); process.exit(2); }
}
module.exports = { AXES, pick, differs };
