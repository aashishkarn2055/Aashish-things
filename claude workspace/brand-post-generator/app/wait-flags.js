// Run by a job's Claude session after its posts are done: blocks until the job folder has an unanswered flag,
// or the final check is done (checked.txt, written by the studio) or the time runs out. Prints "flag" or "timeout".
// Usage: node wait-flags.js <job folder> [seconds]
const fs = require("fs"), path = require("path");
const [dir, secs = 300] = process.argv.slice(2), fd = path.join(dir, "flags"), end = Date.now() + secs * 1000;
const waiting = () => { try { return fs.readdirSync(fd).some((f) => /^flag-\d+\.json$/.test(f) && !fs.existsSync(path.join(fd, f.replace(".json", ".done.txt")))); } catch { return false; } };
(function tick() { if (waiting()) return console.log("flag"); if (fs.existsSync(path.join(dir, "checked.txt")) || Date.now() >= end) return console.log("timeout"); setTimeout(tick, 2000); })();
