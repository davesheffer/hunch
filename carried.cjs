"use strict";
// The Hunch inside this plugin: where it is, which version, and how to run it in a project. Nothing is downloaded for it.
const F = require("fs"), P = require("path"), OS = require("os"), { spawnSync } = require("child_process");
const HOME = P.join(__dirname, "app"), APP = P.join(HOME, "dist", "cli", "index.js");
const VERSION = (() => { try { return String(JSON.parse(F.readFileSync(P.join(HOME, "package.json"), "utf8")).version); } catch { return "0.0.0"; } })();
/** Released versions only: 2.10.0 is newer than 2.9.1. */
const newer = (a, b) => { const [x, y] = [a, b].map((v) => /^\d+\.\d+\.\d+$/.test(v) && v.split(".").map(Number)); if (!x || !y) return false; const at = x.findIndex((n, i) => n !== y[i]); return at >= 0 && x[at] > y[at]; };
/** Where Hunch keeps what belongs to this computer rather than to a project (defaultCacheFile in src/core/updatecheck.ts). */
const machine = (name) => {
  const usable = (d) => !!d && P.isAbsolute(d) && !d.split(/[\\/]/).some((part) => /^\.hunch[ .]*$/i.test(part)), { XDG_CACHE_HOME: xdg, LOCALAPPDATA: local } = process.env, win = process.platform === "win32";
  return P.join(usable(xdg) ? xdg : win && usable(local) ? local : process.platform === "darwin" ? P.join(OS.homedir(), "Library", "Caches") : P.join(OS.homedir(), ".cache"), "hunch", name);
};
/** As the project's own Hunch would run: what it sets up is for every assistant and teammate, not only for this plugin. */
const run = (dir, ...what) => { const env = { ...process.env }; delete env.HUNCH_BY_PLUGIN; return spawnSync(process.execPath, [APP, ...what], { cwd: dir, env, windowsHide: true, encoding: "utf8", timeout: 10 * 60_000, maxBuffer: 64 * 1024 * 1024 }); };
module.exports = { VERSION, newer, machine, run };
