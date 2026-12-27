import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);

// src/core/glob.ts
function norm(p) {
  return p.replace(/\\/g, "/").replace(/^\.\//, "");
}
function segToRe(seg) {
  return seg.replace(/[.+^${}()|[\]]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]");
}
var MAX_PATH_CHARS = 4096;
var compiled = /* @__PURE__ */ new Map();
function globToRegExp(glob) {
  const known = compiled.get(glob);
  if (known) return known;
  if (compiled.size >= 5e3) compiled.clear();
  const re = compileGlob(glob);
  compiled.set(glob, re);
  return re;
}
var fixed = /* @__PURE__ */ new Map();
function fixedFolders(glob) {
  let known = fixed.get(glob);
  if (known === void 0) {
    const at = glob.search(/[*?]/);
    known = at < 0 ? null : glob.slice(0, Math.max(0, glob.lastIndexOf("/", at)));
    if (fixed.size >= 5e3) fixed.clear();
    fixed.set(glob, known);
  }
  return known;
}
function compileGlob(glob) {
  const segs = glob.split("/").filter((s, i, a) => !(s === "**" && a[i - 1] === "**"));
  if (segs.length === 1 && segs[0] === "**") return /^.*$/;
  let re = "";
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    const isFirst = i === 0;
    const isLast = i === segs.length - 1;
    if (seg === "**") {
      if (isLast) {
        re += "(?:/.*)?";
      }
    } else {
      const prevGlobstar = i > 0 && segs[i - 1] === "**";
      if (prevGlobstar) {
        re += isFirst ? "" : i - 1 === 0 ? "(?:.*/)?" : "/(?:.*/)?";
      } else if (!isFirst) {
        re += "/";
      }
      re += segToRe(seg);
    }
  }
  return new RegExp("^" + re + "$");
}
var expanded = /* @__PURE__ */ new Map();
function expandBraces(glob) {
  if (!glob.includes("{")) return [glob];
  const known = expanded.get(glob);
  if (known) return known;
  let out = [glob];
  for (; ; ) {
    const next = out.flatMap((g) => {
      const m = /\{([^{}]*,[^{}]*)\}/.exec(g);
      return m ? m[1].split(",").map((alt) => g.slice(0, m.index) + alt + g.slice(m.index + m[0].length)) : [g];
    });
    if (next.length > 1e3) {
      out = [glob];
      break;
    }
    if (next.length === out.length && next.every((g, i) => g === out[i])) break;
    out = next;
  }
  if (expanded.size >= 5e3) expanded.clear();
  expanded.set(glob, out);
  return out;
}
function braceProblem(glob) {
  let depth = 0;
  for (const ch of glob) {
    if (ch === "{") depth++;
    else if (ch === "}" && --depth < 0) return true;
  }
  return depth !== 0;
}
function inEveryFolder(glob) {
  const out = isExclusion(glob) ? "!" : "", name = glob.slice(out.length);
  return /^[^/]*[*?][^/]*$/.test(name) && !/^\*+$/.test(name) ? `${out}**/${name}` : glob;
}
function pathMatchesGlob(path, glob) {
  if (glob.length > MAX_PATH_CHARS) return false;
  const p = norm(path);
  if (norm(glob) === p) return true;
  return expandBraces(norm(glob)).some((g) => matches(p, g));
}
var isExclusion = (glob) => glob.startsWith("!");
var included = (scope) => scope.some(isExclusion) ? scope.filter((g) => !isExclusion(g)) : scope;
var leavesOut = (path, scope) => scope.some((g) => isExclusion(g) && pathMatchesGlob(path, g.slice(1)));
var scopeCovers = (path, scope) => scope.some((g) => !isExclusion(g) && pathMatchesGlob(path, g)) && !leavesOut(path, scope);
var holdsEverywhere = (scope) => included(scope).some((g) => /^(?:\*\*?\/?)+$/.test(norm(g)));
function scopeWords(scope) {
  const out = scope.filter(isExclusion).map((g) => g.slice(1));
  return included(scope).join(", ") + (out.length ? `, except ${out.join(", ")}` : "");
}
function matches(p, g) {
  if (g === p) return true;
  const folders = fixedFolders(g);
  if (folders === null) return p.startsWith(g) && (g.endsWith("/") || p[g.length] === "/");
  return p.startsWith(folders) && globToRegExp(g).test(p);
}
function pathsRelated(left, right) {
  const a = norm(left);
  const b = norm(right);
  return a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`);
}
function isIndexedPath(target, symbolFiles, componentPaths) {
  for (const f of symbolFiles) if (f === target) return true;
  for (const globs of componentPaths) {
    for (const g of globs) if (pathMatchesGlob(target, g)) return true;
  }
  return false;
}
var QUALIFIER_KINDS = /* @__PURE__ */ new Set(["class", "interface"]);
var MEMBER_KINDS = /* @__PURE__ */ new Set(["function", "method"]);
function matchSymbolsTiered(target, symbols, indexed) {
  const byId = symbols.find((s) => s.id === target);
  if (byId) return [byId];
  const byName = symbols.filter((s) => s.name === target);
  if (byName.length) return byName;
  const byFile = symbols.filter((s) => s.file === target);
  if (byFile.length) return byFile;
  if (indexed) return [];
  const dot = target.lastIndexOf(".");
  if (dot > 0 && dot < target.length - 1 && !/[\\/]/.test(target)) {
    const qualifier = target.slice(0, dot);
    const member = target.slice(dot + 1);
    const files = new Set(symbols.filter((s) => s.name === qualifier && QUALIFIER_KINDS.has(s.kind ?? "")).map((s) => s.file));
    const qualified = files.size ? symbols.filter((s) => s.name === member && MEMBER_KINDS.has(s.kind ?? "") && files.has(s.file)) : [];
    if (qualified.length) return qualified;
  }
  return symbols.filter((s) => pathsRelated(s.file, target));
}

// src/core/paths.ts
import { join } from "node:path";
import { existsSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
var HUNCH_DIR = ".hunch";
var HOOK_LAUNCHER_FILE = ".claude/hunch-hook-launch.cjs";
function toPosixTarget(target) {
  return target.replace(/\\/g, "/").replace(/^\.\//, "");
}
function safeRepoScope(value) {
  const normalized = toPosixTarget(value.trim());
  if (!normalized || normalized.length > 1024 || normalized.includes("\0") || isAbsolute(normalized) || /^[a-zA-Z]:/.test(normalized) || normalized === ".." || normalized.startsWith("../") || normalized.includes("/../") || normalized.startsWith("private:")) return null;
  return normalized.replace(/^\.\//, "");
}
function safeScopeEntry(value) {
  const text = value.trim();
  if (!text.startsWith("!")) {
    const scope = safeRepoScope(text);
    return scope && inEveryFolder(scope);
  }
  const rest = safeRepoScope(text.slice(1));
  return rest && !rest.startsWith("!") ? inEveryFolder(`!${rest}`) : null;
}
function realpathNorm(p) {
  const tail = [];
  let cur = p;
  for (; ; ) {
    try {
      const real = realpathSync.native(cur);
      return tail.length ? join(real, ...tail.reverse()) : real;
    } catch {
      const parent = dirname(cur);
      if (parent === cur) return p;
      tail.push(basename(cur));
      cur = parent;
    }
  }
}
function samePlace(p) {
  return realpathNorm(resolve(p));
}
function repoRelativeTarget(target, root) {
  const norm2 = toPosixTarget(target);
  if (!isAbsolute(norm2) && !/^[A-Za-z]:/.test(norm2)) return norm2;
  const rel = relative(realpathNorm(toPosixTarget(root)), realpathNorm(norm2)).replace(/\\/g, "/");
  if (rel === "" || rel === ".." || rel.startsWith("../") || isAbsolute(rel) || /^[A-Za-z]:/.test(rel)) return norm2;
  return rel;
}
function repoFiles(files, root) {
  const rel = files.map((f) => inEveryFolder(repoRelativeTarget(f.trim(), root)));
  return [...new Set(rel)].filter((f) => f && !isAbsolute(f) && !/^[A-Za-z]:/.test(f) && !f.split("/").includes(".."));
}
function isRepoFile(root, target) {
  const t = toPosixTarget(target);
  if (!t || isAbsolute(t) || /^[a-zA-Z]:/.test(t)) return false;
  const abs = resolve(root, t);
  const rel = relative(resolve(root), abs);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return false;
  try {
    if (!statSync(abs).isFile()) return false;
    const realRel = relative(realpathNorm(resolve(root)), realpathSync.native(abs));
    return !!realRel && realRel !== ".." && !realRel.startsWith(`..${sep}`) && !isAbsolute(realRel);
  } catch {
    return false;
  }
}
function hunchPaths(root) {
  const hunch = join(root, HUNCH_DIR);
  return {
    root,
    hunch,
    sqlite: join(hunch, "hunch.sqlite"),
    manifest: join(hunch, "manifest.json"),
    config: join(hunch, "config.json"),
    dir: (kind) => join(hunch, kind)
  };
}
function hunchPathsForDir(hunchDir) {
  const lexical = resolve(hunchDir);
  let hunch = lexical;
  try {
    if (statSync(lexical).isDirectory()) hunch = realpathSync(lexical);
  } catch {
  }
  return {
    root: dirname(hunch),
    hunch,
    sqlite: join(hunch, "hunch.sqlite"),
    manifest: join(hunch, "manifest.json"),
    config: join(hunch, "config.json"),
    dir: (kind) => join(hunch, kind)
  };
}
function isDir(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
var onlyPersonToken = (dir) => existsSync(join(dir, HUNCH_DIR, "person-token.json")) && !["config.json", "manifest.json"].some((f) => existsSync(join(dir, HUNCH_DIR, f)));
function findRoot(start = process.cwd()) {
  let cur = resolve(start);
  for (; ; ) {
    if (isDir(join(cur, HUNCH_DIR)) && !onlyPersonToken(cur)) return cur;
    if (existsSync(join(cur, ".git"))) return cur;
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return resolve(start);
}

// src/core/version.ts
import { existsSync as existsSync2, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname as dirname2, join as join2 } from "node:path";
var HUNCH_VERSION = (() => {
  try {
    const pkgPath = join2(dirname2(fileURLToPath(import.meta.url)), "../../package.json");
    const v = JSON.parse(readFileSync(pkgPath, "utf8")).version;
    return typeof v === "string" ? v : "0.0.0";
  } catch {
    return "0.0.0";
  }
})();
var carried;
function carriedByPlugin() {
  return carried ??= existsSync2(join2(dirname2(fileURLToPath(import.meta.url)), "../../../.claude-plugin/plugin.json"));
}
var HUNCH_PACKAGE_NAME = "@davesheffer/hunch";
var HUNCH_PACKAGE_SPEC = `${HUNCH_PACKAGE_NAME}@${HUNCH_VERSION}`;
var HUNCH_NPX_PACKAGE_SPEC = `hunch-exact@npm:${HUNCH_PACKAGE_SPEC}`;

export {
  MAX_PATH_CHARS,
  expandBraces,
  braceProblem,
  inEveryFolder,
  pathMatchesGlob,
  isExclusion,
  included,
  leavesOut,
  scopeCovers,
  holdsEverywhere,
  scopeWords,
  pathsRelated,
  isIndexedPath,
  matchSymbolsTiered,
  HUNCH_DIR,
  HOOK_LAUNCHER_FILE,
  toPosixTarget,
  safeRepoScope,
  safeScopeEntry,
  realpathNorm,
  samePlace,
  repoRelativeTarget,
  repoFiles,
  isRepoFile,
  hunchPaths,
  hunchPathsForDir,
  isDir,
  findRoot,
  HUNCH_VERSION,
  carriedByPlugin,
  HUNCH_PACKAGE_NAME,
  HUNCH_PACKAGE_SPEC,
  HUNCH_NPX_PACKAGE_SPEC
};
