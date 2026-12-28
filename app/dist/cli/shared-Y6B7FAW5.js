import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  checkoutCommonDir,
  gitCommonDir,
  gitTrackedPaths,
  gitUntrackCached,
  isGitRepoRoot,
  memoryPolicy,
  memoryPolicyProblem,
  parseConfigText,
  readConfig
} from "./shared-HWYFA3VJ.js";
import {
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  hunchPaths
} from "./shared-RMPEXU5T.js";

// src/integrations/setUpHere.ts
import { existsSync } from "node:fs";
import { join } from "node:path";
var SET_UP_FILES = ["manifest.json", "config.json", "team.json"];
function branchHasHunch(root) {
  return SET_UP_FILES.some((file) => existsSync(join(root, ".hunch", file)));
}
function isSetUpHere(root) {
  if (process.env.HUNCH_PRIVATE_DIR?.trim() || branchHasHunch(root)) return true;
  const common = checkoutCommonDir(root);
  return !!common && existsSync(join(common, "hunch", "local.json"));
}
var SET_UP_HERE_SH = "{ " + [...SET_UP_FILES.map((file) => `[ -f .hunch/${file} ]`), '[ -n "$HUNCH_PRIVATE_DIR" ]', "[ -f .git/hunch/local.json ]"].join(" || ") + ' || { [ -f .git ] && [ -f "$(git rev-parse --git-common-dir 2>/dev/null)/hunch/local.json" ]; }; }';

// src/integrations/gitignore.ts
import { spawnSync } from "node:child_process";
import { readFileSync, existsSync as existsSync2, lstatSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { dirname, isAbsolute, join as join2, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";

// src/core/eol.ts
function normalizeEol(text) {
  return text.replace(/\r\n?|\n/g, "\n");
}
function lineContent(line) {
  return line.endsWith("\r") ? line.slice(0, -1) : line;
}
function eolLengthAt(text, at) {
  if (text[at] === "\r") return text[at + 1] === "\n" ? 2 : 1;
  return text[at] === "\n" ? 1 : 0;
}
function* sourceLines(text) {
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "\r" && text[i] !== "\n") continue;
    const end = i;
    if (text[i] === "\r" && text[i + 1] === "\n") i++;
    yield { content: text.slice(start, end), start, end };
    start = i + 1;
  }
  yield { content: text.slice(start), start, end: text.length };
}
function lineEolAt(text, at = 0) {
  const m = /[\r\n]/.exec(text.slice(at));
  return m && eolLengthAt(text, at + m.index) === 2 ? "\r\n" : "\n";
}
function withEol(text, eol) {
  const lf = normalizeEol(text);
  return eol === "\n" ? lf : lf.replace(/\n/g, eol);
}

// src/integrations/gitignore.ts
var MARK = "# >>> hunch (derived runtime index \u2014 regenerable from .hunch/*.json) >>>";
var END = "# <<< hunch <<<";
var ENTRIES = [
  ".hunch/*.sqlite",
  ".hunch/*.sqlite-shm",
  ".hunch/*.sqlite-wal",
  ".hunch/*.sqlite-journal",
  ".hunch/**/*.tmp*",
  // Hunch's own locks, and the claim taken while clearing a stale one. Held while it writes.
  ".hunch/write.lock",
  ".hunch/write.lock.reclaim",
  ".hunch/.hunch-commit.lock",
  ".hunch/**/.rmw-lock/",
  ".hunch/**/.rmw-lock.reclaim",
  ".hunch-cache/",
  // Per-machine private-overlay pointer written by `hunch private` (holds the local
  // path to the private store) — never committed.
  ".hunch/local.json",
  // The strict hook's append-only catch-log: clone-local, never a memory record.
  ".hunch/events.log",
  // The post-merge hook's clone-local queue of unconfirmed provenance repairs —
  // never committed; cleared by `hunch repair-provenance --apply`.
  ".hunch/pending-commit-repairs.json",
  // Tombstones for matches rejected via `--drop` — clone-local, never committed.
  ".hunch/dropped-commit-repairs.json",
  // `hunch derive-rules --propose` drafts awaiting human review — clone-local, never committed.
  ".hunch/pending-doc-rules.json",
  // This person's list of words that must not be published: publishing it would publish them.
  ".hunch/publication.local.json",
  // A local PRIVATE overlay store (HUNCH_PRIVATE_DIR) for sensitive memory — never
  // committed. This is the conventional in-repo path; point the env elsewhere for a
  // fully separate private repo.
  ".hunch-private/"
];
var MEM_MARK = "# >>> hunch private-only (engineering memory kept in a private overlay; not published here) >>>";
var MEM_END = "# <<< hunch private-only <<<";
var MEM_ENTRIES = [
  ".hunch/decisions/",
  ".hunch/bugs/",
  ".hunch/constraints/",
  ".hunch/components/",
  ".hunch/resources/",
  ".hunch/conventions/",
  ".hunch/workspaces/",
  ".hunch/thoughts/",
  ".hunch/evidence/",
  ".hunch/corpora/",
  ".hunch/policies/",
  ".hunch/proofs/",
  ".hunch/plans/",
  ".hunch/dispositions/",
  ".hunch/shadow/",
  ".hunch/symbols/",
  ".hunch/edges/",
  ".hunch/runbooks/",
  ".hunch/findings/",
  ".hunch/tasks/",
  // imported designs with a person's answers (core/hld.ts); .hunch/locks.json stays: CI checks it
  ".hunch/hld/",
  // nuryel.state/1 record kinds (state facets)
  ".hunch/receipts/",
  ".hunch/commitments/",
  ".hunch/derived/",
  ".hunch/entities/",
  ".hunch/relationships/",
  // nuryel.state/1 per-scope change ledgers (subscribe stream + idempotency table)
  ".hunch/changes/"
];
var IDX_MARK = "# >>> hunch local index (derived code graph; every clone rebuilds it) >>>";
var IDX_END = "# <<< hunch local index <<<";
var IDX_ENTRIES = [".hunch/symbols/", ".hunch/edges/"];
var GIT_ASK_TIMEOUT_MS = 5e3;
var CLONE_MARK = "# >>> hunch (this machine's files, kept out of every branch) >>>";
var CLONE_END = "# <<< hunch <<<";
function pathIsWithin(path, parent) {
  const rel = relative(parent, path);
  return rel === "" || rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}
function assertSafeTopLevelConfigFile(root, name) {
  const lexicalRoot = resolve(root);
  const rootStat = lstatSync(lexicalRoot);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error(`refusing to write integration config through unsafe repository root: ${root}`);
  }
  if (name !== ".gitignore" && name !== ".gitattributes") {
    throw new Error(`refusing unexpected integration config path: ${name}`);
  }
  const canonicalRoot = realpathSync(lexicalRoot);
  const path = join2(lexicalRoot, name);
  let stat;
  try {
    stat = lstatSync(path);
  } catch (error) {
    if (error.code === "ENOENT") return path;
    throw error;
  }
  if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink !== 1) {
    throw new Error(`refusing to write unsafe integration config: ${path}`);
  }
  const canonicalPath = realpathSync(path);
  if (!pathIsWithin(canonicalPath, canonicalRoot) || canonicalPath !== join2(canonicalRoot, name)) {
    throw new Error(`refusing integration config outside repository root: ${path}`);
  }
  return path;
}
var cleanLine = (line) => lineContent(line).trim();
function findBlock(lines, mark, end) {
  const start = lines.findIndex((l) => cleanLine(l) === mark);
  if (start < 0) return null;
  const stop = lines.findIndex((l, i) => i > start && cleanLine(l) === end);
  if (stop < 0) return null;
  return { start, end: stop, inner: lines.slice(start + 1, stop).map(cleanLine).filter(Boolean) };
}
function upgradeBlock(root, path, cur, mark, entries, end) {
  const lines = cur.split("\n");
  const span = findBlock(lines, mark, end);
  if (!span) return { path, action: "unchanged", added: [] };
  const cr = lines[span.start].endsWith("\r") ? "\r" : "";
  const endCr = lines[span.end].endsWith("\r") ? "\r" : "";
  const replacement = [mark + cr, ...entries.map((e) => e + cr), end + endCr];
  const next = [...lines.slice(0, span.start), ...replacement, ...lines.slice(span.end + 1)].join("\n");
  if (next === cur) return { path, action: "unchanged", added: [] };
  const had = new Set(span.inner);
  assertSafeTopLevelConfigFile(root, ".gitignore");
  writeFileAtomic(path, next);
  return { path, action: "updated", added: entries.filter((e) => !had.has(e)) };
}
function appendBlock(root, mark, entries, end, upgrade = true) {
  const path = assertSafeTopLevelConfigFile(root, ".gitignore");
  if (!existsSync2(path)) {
    assertSafeTopLevelConfigFile(root, ".gitignore");
    writeFileAtomic(path, [mark, ...entries, end].join("\n") + "\n");
    return { path, action: "created", added: [...entries] };
  }
  const cur = readFileSync(path, "utf8");
  if (cur.includes(mark)) {
    return upgrade ? upgradeBlock(root, path, cur, mark, entries, end) : { path, action: "unchanged", added: [] };
  }
  const lines = new Set(cur.split("\n").map(cleanLine));
  if (entries.every((e) => lines.has(e))) return { path, action: "unchanged", added: [] };
  const eol = cur.includes("\r\n") ? "\r\n" : "\n";
  const gap = cur.endsWith("\n") || cur.length === 0 ? "" : eol;
  assertSafeTopLevelConfigFile(root, ".gitignore");
  writeFileAtomic(path, `${cur}${gap}${[mark, ...entries, end].join(eol)}${eol}`);
  return { path, action: "appended", added: [...entries] };
}
function ensureGitignore(root, opts = {}) {
  const upgrade = opts.upgradeExisting ?? true;
  const result = appendBlock(root, MARK, ENTRIES, END, upgrade);
  let graph = null;
  try {
    if (readConfig(hunchPaths(root)).index === "local" && !["ignored", "kept"].includes(graphIgnore(root))) graph = appendBlock(root, IDX_MARK, IDX_ENTRIES, IDX_END, upgrade);
  } catch {
  }
  ensureCloneExclude(root);
  if (!graph || graph.action === "unchanged") return result;
  return { ...result, action: result.action === "unchanged" ? graph.action : result.action };
}
function graphBroughtBack(root) {
  const names = (file, prefixes) => {
    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      return false;
    }
    return text.split("\n").map(cleanLine).some((line) => {
      if (!line.startsWith("!")) return false;
      const pattern = line.slice(1);
      if (/^(\*\*\/)?(symbols|edges)\/?$/.test(pattern)) return true;
      const anchored = pattern.replace(/^\//, "");
      return prefixes.some((prefix) => anchored.startsWith(prefix) && /^(\*\*\/)?(symbols|edges)(\/|$)/.test(anchored.slice(prefix.length)));
    });
  };
  const from = (dir) => ["**/.hunch/", `${relative(dir, join2(root, ".hunch")).split(sep).join("/")}/`];
  if (names(join2(root, ".hunch", ".gitignore"), [""])) return true;
  const exclude = cloneExcludeFile(root);
  if (exclude && names(exclude, from(root))) return true;
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    if (names(join2(dir, ".gitignore"), from(dir))) return true;
    if (existsSync2(join2(dir, ".git")) || dirname(dir) === dir) return false;
  }
}
function graphIgnore(root) {
  const graph = IDX_ENTRIES.map((dir) => `${dir}index.json`);
  const neighbour = ".hunch/hunch-probe/index.json";
  const asked = spawnSync("git", ["check-ignore", "-z", "-v", "--no-index", "--stdin"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
    timeout: GIT_ASK_TIMEOUT_MS,
    input: [...graph, neighbour].map((path) => `${path}\0`).join("")
  });
  if (asked.status !== 0 && asked.status !== 1) return graphBroughtBack(root) ? "kept" : "unknown";
  const fields = (asked.stdout ?? "").split("\0");
  const byPath = /* @__PURE__ */ new Map();
  for (let i = 0; i + 3 < fields.length; i += 4) byPath.set(fields[i + 3], { source: fields[i], pattern: fields[i + 2] });
  const rules = graph.flatMap((path) => byPath.get(path) ?? []);
  if (rules.some((rule) => rule.pattern.startsWith("!"))) return "kept";
  if (rules.length < graph.length) {
    if (graphBroughtBack(root)) return "kept";
    const beside = byPath.get(neighbour);
    return beside && !beside.pattern.startsWith("!") ? "kept" : "none";
  }
  return rules.some((rule) => !/(^|[\\/])\.gitignore$/.test(rule.source) && IDX_ENTRIES.includes(rule.pattern)) ? "clone" : "ignored";
}
function cloneExcludeFile(root) {
  if (!existsSync2(join2(root, ".git"))) return "";
  const common = gitCommonDir(root);
  if (!common) return "";
  const file = join2(common, "info", "exclude");
  try {
    return realpathSync(file);
  } catch {
    return file;
  }
}
function ensureCloneExclude(root, more = []) {
  try {
    const file = cloneExcludeFile(root);
    if (!file) return;
    const cur = existsSync2(file) ? readFileSync(file, "utf8") : "";
    const lines = cur.split("\n");
    const span = findBlock(lines, CLONE_MARK, CLONE_END);
    if (!span && cur.includes(CLONE_MARK)) return;
    const paths = hunchPaths(root);
    const wanted = (entries2, here) => {
      if (here) return entries2;
      if (!span || !entries2.every((e) => span.inner.includes(e))) return [];
      return existsSync2(paths.config) && !gitTrackedPaths(root, entries2).length ? [] : entries2;
    };
    let local = false;
    try {
      local = readConfig(paths).index === "local";
    } catch {
    }
    const named = span?.inner.filter((e) => e.startsWith(".claude/")) ?? [];
    const entries = [.../* @__PURE__ */ new Set([...ENTRIES, ...named, ...more, ...wanted(IDX_ENTRIES, local), ...wanted(MEM_ENTRIES, memoryIsUnpublished(root))])];
    const block = [CLONE_MARK, ...entries, CLONE_END];
    const next = span ? [...lines.slice(0, span.start), ...block, ...lines.slice(span.end + 1)].join("\n") : `${cur}${cur === "" || cur.endsWith("\n") ? "" : "\n"}${block.join("\n")}
`;
    if (next === cur) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileAtomic(file, next);
  } catch {
  }
}
function stripCloneExclude(root) {
  const file = cloneExcludeFile(root);
  if (!file || !existsSync2(file)) return null;
  const strip = () => {
    const lines = readFileSync(file, "utf8").split("\n");
    const span = findBlock(lines, CLONE_MARK, CLONE_END);
    return span ? [...lines.slice(0, span.start), ...lines.slice(span.end + 1)].join("\n") : null;
  };
  if (strip() === null) return null;
  return { file, remove: () => {
    const next = strip();
    if (next === "") rmSync(file, { force: true });
    else if (next !== null) writeFileAtomic(file, next);
  } };
}
function ignoreHunchMemory(root) {
  const result = appendBlock(root, MEM_MARK, MEM_ENTRIES, MEM_END);
  ensureCloneExclude(root);
  return result;
}
function publishHunchMemory(root) {
  const file = assertSafeTopLevelConfigFile(root, ".gitignore");
  if (existsSync2(file)) {
    const lines = readFileSync(file, "utf8").split("\n"), span = findBlock(lines, MEM_MARK, MEM_END);
    if (span) writeFileAtomic(file, [...lines.slice(0, span.start), ...lines.slice(span.end + 1)].join("\n"));
  }
  ensureCloneExclude(root);
}
function ignoreLocalIndex(root) {
  const result = appendBlock(root, IDX_MARK, IDX_ENTRIES, IDX_END);
  ensureCloneExclude(root);
  return result;
}
var LOCAL_INDEX_DIRS = IDX_ENTRIES.map((e) => e.replace(/\/$/, ""));
var LOCAL_FILES = [".hunch/*.sqlite", ".hunch/*.sqlite-shm", ".hunch/*.sqlite-wal", ".hunch/*.sqlite-journal", ".hunch-cache", ".hunch/local.json"];
var HUNCH_MEMORY_DIRS = MEM_ENTRIES.map((e) => e.replace(/\/$/, ""));
function upgradeManagedGitignore(root) {
  const result = { base: null, memory: null, untracked: [], derived: [] };
  if (isSetUpHere(root)) ensureCloneExclude(root);
  if (isGitRepoRoot(root)) {
    result.derived = gitTrackedPaths(root, LOCAL_FILES);
    gitUntrackCached(root, LOCAL_FILES);
  }
  const path = assertSafeTopLevelConfigFile(root, ".gitignore");
  if (!existsSync2(path)) return result;
  if (readFileSync(path, "utf8").includes(MARK)) result.base = ensureGitignore(root);
  if (readFileSync(path, "utf8").includes(MEM_MARK)) {
    result.memory = ignoreHunchMemory(root);
    const dirs = result.memory.added.map((e) => e.replace(/\/$/, ""));
    if (dirs.length && isGitRepoRoot(root)) {
      result.untracked = gitTrackedPaths(root, dirs);
      if (result.untracked.length) gitUntrackCached(root, dirs);
    }
  }
  return result;
}
function describeGitignoreUpgrade(upgrade) {
  const out = [];
  if (upgrade.base?.action === "updated") {
    out.push(`.gitignore: Hunch runtime block updated (added ${upgrade.base.added.join(", ") || "nothing; block normalized"})`);
  }
  if (upgrade.memory?.action === "updated") {
    out.push(`.gitignore: private-only memory block updated (added ${upgrade.memory.added.join(", ") || "nothing; block normalized"})`);
  }
  if (upgrade.derived.length) {
    out.push(`removed Hunch's local files from the git index, kept on disk (commit the removal): ${upgrade.derived.join(", ")}`);
  }
  if (upgrade.untracked.length) {
    const shown = upgrade.untracked.slice(0, 5).join(", ") + (upgrade.untracked.length > 5 ? ", ..." : "");
    out.push(`removed ${upgrade.untracked.length} newly ignored memory file(s) from the git index, kept on disk (commit the removal): ${shown}`);
  }
  return out;
}
var PROBED_KINDS = ["decisions", "bugs", "constraints", "components", "findings"];
function inHunchBlock(file, line) {
  if (!existsSync2(file)) return false;
  const lines = readFileSync(file, "utf8").split("\n");
  return [[MARK, END], [MEM_MARK, MEM_END], [IDX_MARK, IDX_END], [CLONE_MARK, CLONE_END]].some(([mark, end]) => {
    const span = findBlock(lines, mark, end);
    return !!span && line - 1 > span.start && line - 1 < span.end;
  });
}
function memoryIgnoreRule(root) {
  const paths = hunchPaths(root);
  if (memoryPolicyProblem(paths) || memoryIsUnpublished(root)) return null;
  const policy = memoryPolicy(readConfig(paths));
  if (policy.home === "overlay" && !policy.publicKinds.has("decisions")) return null;
  const probes = PROBED_KINDS.filter((k) => policy.home !== "overlay" || policy.publicKinds.has(k)).map((k) => `.hunch/${k}/probe_0000000000.json`);
  const r = spawnSync("git", ["check-ignore", "-z", "-v", "--no-index", "--stdin"], { cwd: root, encoding: "utf8", windowsHide: true, timeout: GIT_ASK_TIMEOUT_MS, input: probes.map((p) => `${p}\0`).join("") });
  if (r.error || r.status !== 0) return null;
  const fields = (r.stdout ?? "").split("\0");
  const top = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: root, encoding: "utf8", windowsHide: true, timeout: GIT_ASK_TIMEOUT_MS });
  const base = !top.error && top.status === 0 ? lineContent(top.stdout.replace(/\n$/, "")) : root;
  for (let i = 0; i + 3 < fields.length; i += 4) {
    const rule = { source: fields[i], line: Number(fields[i + 1]), pattern: fields[i + 2] };
    if (rule.pattern && !rule.pattern.startsWith("!") && !inHunchBlock(resolve(base, rule.source), rule.line)) return rule;
  }
  return null;
}
var RULE_WORDS = [".hunch", ...PROBED_KINDS, "config", "json"];
function ruleSource(source) {
  const path = source.replace(/\\/g, "/");
  if (path === ".gitignore") return "`.gitignore`";
  if (path.endsWith(".git/info/exclude")) return "`.git/info/exclude`";
  return !isAbsolute(source) && path.endsWith("/.gitignore") ? "a `.gitignore` in a subfolder" : "an ignore file";
}
function ruleReference(rule) {
  const source = ruleSource(rule.source);
  const line = Number.isInteger(rule.line) && rule.line > 0 && rule.line < 1e7 ? ` line ${rule.line}` : "";
  const plain = /^[\w.*/!]{1,80}$/.test(rule.pattern) && (rule.pattern.toLowerCase().match(/\w+/g) ?? []).every((word) => RULE_WORDS.some((known) => known.includes(word)));
  return plain ? `${source}${line} (\`${rule.pattern}\`)` : `${source}${line}`;
}
function describeMemoryIgnoreRule(rule) {
  return `${ruleReference(rule)} keeps Hunch's records out of git, so other clones and cloud sessions start with no memory. Remove it, or run \`hunch private\` if that is intended.`;
}
function memoryBlockOf(text) {
  try {
    const parsed = parseConfigText(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed.memory : void 0;
  } catch {
    return void 0;
  }
}
function policyNotCommitted(root) {
  const config = hunchPaths(root).config;
  let working;
  try {
    working = existsSync2(config) ? memoryBlockOf(readFileSync(config, "utf8")) : void 0;
  } catch {
    return null;
  }
  const file = ".hunch/config.json";
  const git = (...args) => spawnSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true, timeout: GIT_ASK_TIMEOUT_MS });
  const tracked = git("ls-files", "--error-unmatch", "--", file);
  if (tracked.error) return null;
  if (tracked.status === 0) {
    const head = git("show", `HEAD:./${file}`);
    if (head.error) return null;
    if (head.status !== 0) {
      if (!setsPolicy(working)) return null;
      const hasHead = git("rev-parse", "--verify", "-q", "HEAD");
      if (hasHead.error) return null;
      return hasHead.status === 0 ? { reason: "modified" } : { reason: "untracked" };
    }
    const committed = memoryBlockOf(head.stdout);
    if (!setsPolicy(working) && !setsPolicy(committed)) return null;
    return isDeepStrictEqual(committed, working) ? null : { reason: "modified" };
  }
  if (!setsPolicy(working)) return null;
  const inside = git("rev-parse", "--is-inside-work-tree");
  if (inside.error || inside.status !== 0 || inside.stdout.trim() !== "true") return null;
  const ignored = spawnSync("git", ["check-ignore", "-z", "-v", "--stdin"], { cwd: root, encoding: "utf8", windowsHide: true, timeout: GIT_ASK_TIMEOUT_MS, input: `${file}\0` });
  const [source, line, pattern] = !ignored.error && ignored.status === 0 ? (ignored.stdout ?? "").split("\0") : [];
  if (source && line && pattern && !pattern.startsWith("!")) {
    const dir = git("check-ignore", "-q", "--", ".hunch");
    return { reason: "ignored", rule: { source, line: Number(line), pattern }, dirIgnored: !dir.error && dir.status === 0 };
  }
  return { reason: "untracked" };
}
function setsPolicy(memory) {
  return !!memory && typeof memory === "object" && !Array.isArray(memory) && Object.keys(memory).length > 0;
}
function describePolicyNotCommitted(p) {
  const routes = "it routes only this checkout; other checkouts, clones and CI use the committed policy or the default home.";
  if (p.reason === "modified") return `memory policy: \u26A0 the policy change in .hunch/config.json is not committed \u2014 ${routes} Commit it.`;
  if (p.reason === "untracked") return `memory policy: \u26A0 .hunch/config.json is not committed \u2014 ${routes} Commit it.`;
  const fix = p.dirIgnored ? "add it anyway with `git add -f .hunch/config.json` (a `!` line cannot re-include a file inside an ignored directory)" : "re-include it with `!.hunch/config.json`";
  return `memory policy: \u26A0 .hunch/config.json is gitignored (${ruleReference(p.rule)}) \u2014 ${routes} Commit it: ${fix}.`;
}
function memoryIsUnpublished(root) {
  try {
    return !!findBlock(readFileSync(join2(root, ".gitignore"), "utf8").split("\n"), MEM_MARK, MEM_END);
  } catch {
    return false;
  }
}
function hasRuntimeBlock(root) {
  try {
    return !!findBlock(readFileSync(join2(root, ".gitignore"), "utf8").split("\n"), MARK, END);
  } catch {
    return false;
  }
}
function stripManagedGitignore(text) {
  let lines = text.split("\n");
  let damaged = false;
  for (const [mark, end] of [[MARK, END], [MEM_MARK, MEM_END], [IDX_MARK, IDX_END]]) {
    if (!lines.some((l) => cleanLine(l) === mark)) continue;
    const span = findBlock(lines, mark, end);
    if (!span) {
      damaged = true;
      continue;
    }
    lines = [...lines.slice(0, span.start), ...lines.slice(span.end + 1)];
  }
  return { next: lines.join("\n"), damaged };
}

export {
  normalizeEol,
  eolLengthAt,
  sourceLines,
  lineEolAt,
  withEol,
  branchHasHunch,
  isSetUpHere,
  SET_UP_HERE_SH,
  GIT_ASK_TIMEOUT_MS,
  assertSafeTopLevelConfigFile,
  ensureGitignore,
  graphIgnore,
  ensureCloneExclude,
  stripCloneExclude,
  ignoreHunchMemory,
  publishHunchMemory,
  ignoreLocalIndex,
  LOCAL_INDEX_DIRS,
  HUNCH_MEMORY_DIRS,
  upgradeManagedGitignore,
  describeGitignoreUpgrade,
  memoryIgnoreRule,
  ruleReference,
  describeMemoryIgnoreRule,
  policyNotCommitted,
  describePolicyNotCommitted,
  memoryIsUnpublished,
  hasRuntimeBlock,
  stripManagedGitignore
};
