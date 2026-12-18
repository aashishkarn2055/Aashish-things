// Output choice for a post: size, file format and max file size (0 = no limit). Never throws; bad parts fall back to the default.
const PRESETS = [
  { key: "post", label: "Post", w: 1080, h: 1350 }, { key: "square", label: "Square", w: 1080, h: 1080 },
  { key: "story", label: "Story", w: 1080, h: 1920 }, { key: "banner", label: "Banner", w: 750, h: 350, format: "jpg", maxKB: 400 },
  { key: "a4", label: "A4", w: 1240, h: 1754 }, { key: "poster", label: "Poster", w: 1800, h: 2400 },
];
const DEFAULT_OUTPUT = { w: 1080, h: 1350, format: "png", maxKB: 0 };
const side = (v) => Number.isInteger(v) && v >= 100 && v <= 4000;
function parseOutput(raw) {
  const o = raw && typeof raw === "object" ? raw : {};
  const ok = side(o.w) && side(o.h);
  return {
    w: ok ? o.w : DEFAULT_OUTPUT.w, h: ok ? o.h : DEFAULT_OUTPUT.h,
    format: ["png", "jpg", "webp"].includes(o.format) ? o.format : DEFAULT_OUTPUT.format,
    maxKB: Number.isInteger(o.maxKB) && o.maxKB >= 10 && o.maxKB <= 10000 ? o.maxKB : 0,
  };
}
const nearestShape = (w, h) => { const r = w / h; return r > 1.1 ? "landscape" : r >= 0.9 ? "square" : "portrait"; };
const isDefault = (o) => ["w", "h", "format", "maxKB"].every((k) => o[k] === DEFAULT_OUTPUT[k]);
// Size, format and limit typed in the post text box or the change box. A line of the POST TEXT counts only when the whole
// line is an instruction ("Size: A4", "make it a banner as webp under 300 KB"), and then it is taken out of the post copy;
// a copy line that merely contains a word like "banner" stays copy. The change box is read as a whole sentence.
const KEY = { a4: [1240, 1754], poster: [1800, 2400], banner: [750, 350], story: [1080, 1920], square: [1080, 1080] };
const DIM = /\b(\d{3,4})\s*(?:x|×|by)\s*(\d{3,4})\b(?:\s*px)?/i;
const PRESET_LOOSE = /\b(a4|poster|banner|stor(?:y|ies)|square)\b/i;
const PRESET_CUED = /(?:\b(?:size|format|as|into|to|for)\s+(?:an?\s+)?|\bmake (?:it|this)\s+(?:an?\s+)?)(a4|poster|banner|stor(?:y|ies)|square)\b|\b(a4|poster|banner|story|stories|square)\s+(?:size|format)\b/i;
const FMT = /\b(png|jpe?g|webp)\b/i;
const LIMIT = /(?:\b(?:under|below|less than|max(?:imum)?(?: file)?(?: size)?|within|up to|at most)\s*:?\s*|[≤<]\s*)(\d+(?:\.\d+)?)\s*(kb|mb)\b/i;
const LIMIT_LOOSE = /(\d+(?:\.\d+)?)\s*(kb|mb)\b/i;
const FILLER = /\b(size|format|file|type|max|maximum|limit|under|below|less|than|within|up|to|at|most|make|it|this|post|as|an|a|in|into|for|the|px|pixels|and|output|resize|convert|please)\b/gi;
const CUE = /\b(size|format|make|as|into|resize|convert|output|to|for)\b/i;
function parseOutputText(t, loose) {
  const out = {}, d = DIM.exec(t);
  if (d) { if (side(+d[1]) && side(+d[2])) (out.w = +d[1], out.h = +d[2]); }
  else { const m = (loose ? PRESET_LOOSE : PRESET_CUED).exec(t), k = m && String(m[1] || m[2]).toLowerCase().replace("stories", "story"); if (k) [out.w, out.h] = KEY[k]; }
  const f = FMT.exec(t); if (f) out.format = f[1].toLowerCase() === "png" ? "png" : f[1].toLowerCase() === "webp" ? "webp" : "jpg";
  const l = (loose ? LIMIT_LOOSE : LIMIT).exec(t), kb = l && Math.round(+l[1] * (l[2].toLowerCase() === "mb" ? 1024 : 1));
  if (kb >= 10 && kb <= 10000) out.maxKB = kb;
  return out;
}
function instructionLine(line) { // the found fields when the WHOLE line is an instruction, else null
  const f = parseOutputText(line, true); if (!Object.keys(f).length) return null;
  const rest = line.replace(new RegExp(DIM.source, "gi"), "").replace(new RegExp(PRESET_LOOSE.source, "gi"), "").replace(new RegExp(FMT.source, "gi"), "").replace(new RegExp(LIMIT_LOOSE.source, "gi"), "").replace(FILLER, "").replace(/[\s,.:;=\-–·|/()]+/g, "");
  if (rest) return null;
  const onlyPreset = f.w && !DIM.test(line) && f.format === undefined && f.maxKB === undefined; // "Poster" alone may be a headline
  return onlyPreset && !CUE.test(line) ? null : f;
}
// How many images: "5 posts", "make 4 images please", "Images: 6" (a whole line, up to 10); a copy line like "3 posts a week" stays copy.
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }, NUMRE = "\\d{1,2}|" + Object.keys(NUM).join("|");
const NOUN = "(?:posts?|images?|versions?|variations?|designs?|options?|thumbnails?|creatives?)";
const COUNT_A = new RegExp("^\\s*(?:please\\s+)?(?:(?:make|create|give|generate|produce|need|want)\\s+(?:me\\s+)?)?(?:i\\s+want\\s+)?(" + NUMRE + ")\\s+(?:different\\s+|new\\s+)?" + NOUN + "\\s*(?:please)?\\s*[.!]?\\s*$", "i");
const COUNT_B = new RegExp("^\\s*(?:(?:number\\s+of|no\\.?\\s+of|how\\s+many)\\s+)?(?:" + NOUN + "|count)\\s*[:=\\-]\\s*(" + NUMRE + ")\\s*$", "i");
function countLine(line) {
  const m = COUNT_A.exec(line) || COUNT_B.exec(line); if (!m) return 0;
  const n = NUM[m[1].toLowerCase()] || +m[1]; return n >= 1 ? Math.min(n, 10) : 0;
}
const COUNT_DEFAULT = { post: 3, thumb: 2, change: 1 };
const parseCount = (v, def) => { const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v; return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 3 ? n : def; };
// Temperature 0..1 (one decimal), 0.5 = balanced = how posts were made before. Higher = each version differs more from the others.
const parseTemp = (v) => { const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v; return typeof n === "number" && n >= 0 && n <= 1 ? Math.round(n * 10) / 10 : 0.5; };
function readOutputText({ text, changes }, { countOnly = false } = {}) {
  let found = {}, count; const kept = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const c = countLine(line); if (c) { count = c; continue; }
    const f = countOnly ? null : instructionLine(line); if (f) found = { ...found, ...f }; else kept.push(line);
  }
  if (!countOnly) {
    found = { ...found, ...parseOutputText(String(changes || ""), false) };
    for (const line of String(changes || "").split(/\r?\n/)) found = { ...found, ...(instructionLine(line) || {}) };
  }
  const pk = found.w && PRESETS.find((p) => p.w === found.w && p.h === found.h); // a preset with its own type and limit (Banner: JPG, 400 KB) unless the text says otherwise
  if (pk?.format) found = { format: pk.format, maxKB: pk.maxKB, ...found };
  return { text: kept.join("\n"), found, count };
}
// Published name: a redone version keeps its name but takes the type of the file now published (PNG first, JPG export later).
const postName = (prev, fresh, ext) => (prev ? prev.replace(/\.\w+$/, "." + ext) : fresh);
module.exports = { COUNT_DEFAULT, parseCount, parseTemp, readOutputText, postName, PRESETS, DEFAULT_OUTPUT, parseOutput, nearestShape, isDefault };
