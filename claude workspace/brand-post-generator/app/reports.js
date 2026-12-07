// Monthly report projects run from the Studio (one entry each). server.js (jobs, editions, prompts, UI tabs) and
// slim-logs.js (clean-up) read this list, so a new report is one new entry here.
// dir: the report's own project folder; every file of a report job stays in it (job folders: <dir>\assets\studio\<id>).
// BPS_REPORT_DIR_<KEY> overrides it; a test studio (BPS_HOME) gets <BPS_HOME>\.<key>.
const fs = require("fs");
const path = require("path");

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const home = (key, real) => path.resolve(process.env["BPS_REPORT_DIR_" + key.toUpperCase()] || (process.env.BPS_HOME ? path.join(process.env.BPS_HOME, "." + key) : real));
const sub = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name) : []);
const newest = (list) => list.sort((a, b) => b.year - a.year || MONTHS.indexOf(b.month) - MONTHS.indexOf(a.month));

const REPORTS = [
  {
    key: "pulse", name: "Ocean Pulse", brand: "apl", dir: home("pulse", "D:\\APL\\APL pdf claude"),
    lessons: ".claude/docs/lessons.md", checklist: null, email: /\.(msg|eml)$/i, extra: /\.xlsx$/i, maxExtra: 1, accept: ".msg,.eml,.xlsx",
    addDirs: ["D:\\APL\\pdf"], // the October design reference (read only)
    finalStep: "steps 2 (rate image) and 3 (carousel)",
    drop: "Drop the market email (.msg or .eml); the xlsx is optional.",
    runNote: "",
    // out\<mon yy>\APL-Ocean-Pulse-<Month>-<Year>.pdf; delivered (rate image or carousel there) = final.
    editions(dir) {
      const list = [];
      for (const d of sub(path.join(dir, "out"))) {
        const od = path.join(dir, "out", d);
        for (const f of fs.readdirSync(od)) {
          const m = /^APL-Ocean-Pulse-([A-Za-z]+)-(\d{4})\.pdf$/.exec(f);
          if (!m || !MONTHS.includes(m[1])) continue;
          const indd = path.join(dir, "assets", "projects", `APL Ocean Pulse ${m[1]} ${m[2]}.indd`), rate = path.join(od, `rates ${m[1]} ${m[2]}.jpg`);
          const carousel = fs.readdirSync(od).filter((x) => x.startsWith(`APL-Ocean-Pulse-${m[1]}-${m[2]}-`) && /-\d+\.png$/.test(x)).map((x) => path.join(od, x));
          const finals = [...(fs.existsSync(rate) ? [rate] : []), ...carousel];
          list.push({ month: m[1], year: Number(m[2]), pdf: path.join(od, f), indd: fs.existsSync(indd) ? indd : null, finals, final: finals.length > 0 });
        }
      }
      return newest(list);
    },
  },
  {
    key: "drayage", name: "Drayage Index", brand: "byc", dir: home("drayage", "D:\\BYC\\pdf\\claude"),
    lessons: ".claude/lessons.md", checklist: ".claude/docs/mail-checklist.md", email: /\.(msg|eml)$/i, extra: /\.(xlsx|pdf|txt)$/i, maxExtra: 3, accept: ".msg,.eml,.xlsx,.pdf,.txt",
    addDirs: ["D:\\BYC\\pdf", "D:\\BYC\\image\\exports"], // earlier human-made editions and social images (read only)
    finalStep: "the two social images (di-<month>.jpg + di-<month>-1080x1350.png)",
    drop: "Drop BYC's email (.msg or .eml); up to 3 extra files (.xlsx, .pdf, .txt) are optional.",
    // Claude Code blocks every write inside .claude\ in an unattended run (spike 2026-11-30); Aashish chose this.
    runNote: "STUDIO RUN: you can't write anywhere inside .claude\\ in this run. Wherever the rules say .claude\\work\\, use {job}\\work\\ instead: copy .claude\\scripts\\ to {job}\\scripts\\, and in those copies replace every D:/BYC/pdf/claude/.claude/work/ with {jobfwd}/work/ before running them (their ../work/ then points there too). Never edit the originals in .claude\\. Backups go to backup\\<mon yy>\\ as usual. The mail-checklist table comes back in result.json as \"checklist\" (markdown) and the studio adds it.",
    // out\<mon yy>\drayage-index <Month>.pdf (year from the folder name); social images there = final.
    editions(dir) {
      const list = [];
      for (const d of sub(path.join(dir, "out"))) {
        const yy = /^[a-z]{3} (\d{2})$/i.exec(d);
        if (!yy) continue;
        const od = path.join(dir, "out", d);
        for (const f of fs.readdirSync(od)) {
          const m = /^drayage-index ([A-Za-z]+)\.pdf$/.exec(f);
          if (!m || !MONTHS.includes(m[1])) continue;
          const indd = path.join(dir, "project", d, `drayage-index ${m[1]}.indd`), lo = m[1].toLowerCase();
          const finals = [`di-${lo}.jpg`, `di-${lo}-1080x1350.png`].map((x) => path.join(od, x)).filter((x) => fs.existsSync(x));
          list.push({ month: m[1], year: 2000 + Number(yy[1]), pdf: path.join(od, f), indd: fs.existsSync(indd) ? indd : null, finals, final: finals.length > 0 });
        }
      }
      return newest(list);
    },
  },
];
const report = (key) => REPORTS.find((r) => r.key === key);
const editions = (key) => { const r = report(key); return r ? r.editions(r.dir) : []; };

REPORTS.length = 0; // Ocean Pulse and Drayage Index stay on Aashish's PC (make/NEVER-SHARE.md)
module.exports = { REPORTS, report, editions, MONTHS };
