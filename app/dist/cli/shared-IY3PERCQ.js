import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  BASELINE_VERSION,
  approversIn,
  createRepoFileReader,
  withoutBom
} from "./shared-OCEYVUZF.js";
import {
  ENTITY_KINDS,
  memoryWriteRefusal,
  removeLockDir,
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  askedOnce,
  headOf
} from "./shared-R6AXVSNL.js";
import {
  HUNCH_VERSION
} from "./shared-KAUWAZWF.js";
import {
  isSubstantive,
  isTestFile,
  languageFor,
  notebookSource
} from "./shared-TOJPP3YW.js";
import {
  diffWithoutSecrets
} from "./shared-5TTIZPL7.js";
import {
  samePlace
} from "./shared-RMPEXU5T.js";

// src/core/newerVersion.ts
function parseVersion(version) {
  if (version.length > 256) return null;
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(version);
  if (!match) return null;
  const prerelease = match[4]?.split(".") ?? null;
  if (prerelease?.some((part) => /^\d+$/.test(part) && part.length > 1 && part.startsWith("0"))) return null;
  return {
    core: [BigInt(match[1]), BigInt(match[2]), BigInt(match[3])],
    prerelease
  };
}
function isNewerVersion(candidate, current) {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < a.core.length; i++) {
    if (a.core[i] !== b.core[i]) return a.core[i] > b.core[i];
  }
  if (a.prerelease === null || b.prerelease === null) return a.prerelease === null && b.prerelease !== null;
  for (let i = 0; i < Math.max(a.prerelease.length, b.prerelease.length); i++) {
    const left = a.prerelease[i];
    const right = b.prerelease[i];
    if (left === void 0 || right === void 0) return right === void 0;
    if (left === right) continue;
    const leftNumeric = /^\d+$/.test(left);
    const rightNumeric = /^\d+$/.test(right);
    if (leftNumeric && rightNumeric) return BigInt(left) > BigInt(right);
    if (leftNumeric !== rightNumeric) return !leftNumeric;
    return left > right;
  }
  return false;
}

// src/core/config.ts
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
var FIRMNESS_LEVELS = ["off", "advisory", "firm", "strict"];
var DEFAULT_FIRMNESS = "advisory";
var WORKSPACE_PUBLISH_MODES = ["full", "branches", "off"];
var DEFAULT_WORKSPACE_PUBLISH = "branches";
function taskRecordsShared(paths) {
  return readConfig(paths).task_records === "shared";
}
function indexIsLocal(paths) {
  return readConfig(paths).index === "local";
}
var holdsEveryWrite = (policy) => policy.kind === "next-commit" || policy.kind === "milestones";
function autoCommitPolicyOf(raw) {
  if (raw === void 0 || raw === true) return { kind: "default" };
  if (raw === false) return { kind: "off" };
  if (raw === "next-commit") return { kind: "next-commit" };
  if (raw === "milestones") return { kind: "milestones", allow: [], deny: [] };
  const expected = 'expected true, false, "next-commit", "milestones", { "milestones": ["<branch>", "!<branch>", ...] } or { "branches": ["<branch>", ...] }';
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { kind: "invalid", problem: `.hunch/config.json has an auto_commit value ${JSON.stringify(raw)}; ${expected}` };
  }
  const keys = Object.keys(raw);
  const isBranch = (b) => typeof b === "string" && b.length > 0 && !/\s/.test(b);
  if (keys.length === 1 && keys[0] === "milestones") {
    const list = raw.milestones;
    if (!Array.isArray(list) || !list.every((b) => isBranch(b) && b !== "!")) return { kind: "invalid", problem: '.hunch/config.json auto_commit.milestones must be an array of branch names; "!name" excludes one' };
    const names = list;
    return { kind: "milestones", allow: names.filter((b) => !b.startsWith("!")), deny: names.filter((b) => b.startsWith("!")).map((b) => b.slice(1)) };
  }
  if (keys.length !== 1 || keys[0] !== "branches") {
    return { kind: "invalid", problem: `.hunch/config.json auto_commit has key(s) ${keys.length ? keys.join(", ") : "(none)"}; ${expected}` };
  }
  const branches = raw.branches;
  if (!Array.isArray(branches) || !branches.every(isBranch)) {
    return { kind: "invalid", problem: ".hunch/config.json auto_commit.branches must be an array of branch names (non-empty, no whitespace)" };
  }
  return { kind: "branches", branches: [...branches] };
}
var autoCommitUnset = (paths) => readAutoCommitPolicy(paths.hunch).kind === "default" && readSharedConfig(paths).auto_commit === void 0;
function readAutoCommitPolicy(hunchDir) {
  const file = join(hunchDir, "config.json");
  if (!existsSync(file)) return { kind: "default" };
  let parsed;
  try {
    parsed = parseConfigText(readFileSync(file, "utf8"));
  } catch (error) {
    return { kind: "invalid", problem: `.hunch/config.json cannot be read for auto_commit (${error instanceof Error ? error.message : String(error)})` };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { kind: "invalid", problem: ".hunch/config.json is not a JSON object, so auto_commit cannot be read" };
  }
  const raw = parsed.auto_commit;
  if (raw === void 0) {
    const nearMiss = Object.keys(parsed).find((k) => misspells(k, "auto_commit"));
    if (nearMiss) {
      const localHint = spelling(nearMiss) === "autocommit" ? ' (the per-machine "autoCommit" on/off belongs in .hunch/local.json)' : "";
      return { kind: "invalid", problem: `.hunch/config.json has a key ${JSON.stringify(nearMiss)}; the team setting is spelled "auto_commit"${localHint}` };
    }
  }
  return autoCommitPolicyOf(raw);
}
var DEFAULT_PUBLIC_KINDS = ["constraints", "components"];
var MEMORY_KEYS = ["home", "public_kinds", "min_version"];
var STRUCTURAL_KINDS = ["components", "symbols", "edges", "resources"];
function memoryPolicy(config) {
  const raw = config.memory;
  if (!raw || raw.home !== "overlay") return { home: "repo", publicKinds: /* @__PURE__ */ new Set(), unknownKinds: [] };
  const names = Array.isArray(raw.public_kinds) ? raw.public_kinds.filter((k) => typeof k === "string") : DEFAULT_PUBLIC_KINDS;
  const isKind = (k) => ENTITY_KINDS.includes(k);
  return { home: "overlay", publicKinds: /* @__PURE__ */ new Set([...names.filter(isKind), ...STRUCTURAL_KINDS]), unknownKinds: names.filter((k) => !isKind(k)) };
}
function workspacesConfig(config) {
  const raw = config.workspaces ?? {};
  const days = Number(raw.stale_after_days);
  return {
    publish: WORKSPACE_PUBLISH_MODES.includes(raw.publish) ? raw.publish : DEFAULT_WORKSPACE_PUBLISH,
    stale_after_days: Number.isInteger(days) && days >= 1 && days <= 3650 ? days : 7,
    publish_public: raw.publish_public === true
  };
}
function defaults() {
  return { firmness: DEFAULT_FIRMNESS };
}
function isFirmness(v) {
  return typeof v === "string" && FIRMNESS_LEVELS.includes(v);
}
function parseConfigText(text) {
  return JSON.parse(text.startsWith("\uFEFF") ? text.slice(1) : text);
}
function memoryPolicyProblem(paths) {
  if (!existsSync(paths.config)) return null;
  let text;
  try {
    text = readFileSync(paths.config, "utf8");
  } catch (error) {
    return `.hunch/config.json cannot be read (${error instanceof Error ? error.message : String(error)})`;
  }
  return memoryConfigTextProblem(text);
}
var spelling = (key) => key.toLowerCase().replace(/[_-]/g, "");
var misspells = (key, known) => key !== known && (spelling(known) === spelling(key) || spelling(known) === `${spelling(key)}s` || `${spelling(known)}s` === spelling(key));
function memoryConfigTextProblem(text) {
  let parsed;
  try {
    parsed = parseConfigText(text);
  } catch (error) {
    return `.hunch/config.json cannot be parsed (${error instanceof Error ? error.message : String(error)})`;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return ".hunch/config.json is not a JSON object";
  const misspelledMemory = Object.keys(parsed).find((key) => key !== "memory" && (misspells(key, "memory") || spelling(key).startsWith("memor")));
  if (misspelledMemory) return `.hunch/config.json has \`${misspelledMemory}\`; the memory policy key is \`memory\``;
  if (!("memory" in parsed)) return null;
  const memory = parsed.memory;
  if (!memory || typeof memory !== "object" || Array.isArray(memory)) return ".hunch/config.json has a `memory` field that is not an object";
  const { home, public_kinds } = memory;
  const unknown = Object.keys(memory).filter((key) => !MEMORY_KEYS.includes(key));
  for (const key of unknown) {
    const meant = MEMORY_KEYS.find((known) => misspells(key, known));
    if (meant) return `.hunch/config.json memory has \`${key}\`; did you mean \`${meant}\`?`;
  }
  if (home === void 0 && unknown.length) return `.hunch/config.json memory has key(s) this Hunch does not know (${unknown.join(", ")}) and no home; expected ${MEMORY_KEYS.join(", ")}`;
  if (home === void 0 && public_kinds !== void 0) return '.hunch/config.json memory.public_kinds is set but home is missing; add "home": "overlay"';
  if (home !== void 0 && home !== "repo" && home !== "overlay") return `.hunch/config.json memory.home must be "repo" or "overlay" (found ${JSON.stringify(home)})`;
  if (home === "overlay" && public_kinds !== void 0 && !Array.isArray(public_kinds)) return ".hunch/config.json memory.public_kinds must be an array of kind names";
  return null;
}
function newerHunchNeeded(paths) {
  const min = readSharedConfig(paths).memory?.min_version;
  return typeof min === "string" && isNewerVersion(min, HUNCH_VERSION) ? min : null;
}
function savingStopped(paths) {
  const min = newerHunchNeeded(paths), problem = memoryPolicyProblem(paths);
  return problem ? `${problem}. Nothing is saved until this is fixed` : min ? `This project asks for Hunch ${min} or newer, and this is ${HUNCH_VERSION}. Nothing is saved until you run hunch update` : null;
}
function readApprovers(paths) {
  try {
    return approversIn(readFileSync(paths.config, "utf8"));
  } catch (error) {
    return error.code === "ENOENT" ? null : { list: [], problem: ".hunch/config.json can't be read" };
  }
}
function writeApprovers(paths, list) {
  const { approvers: _, ...rest } = readObject(paths.config);
  mkdirSync(dirname(paths.config), { recursive: true });
  writeFileAtomic(paths.config, JSON.stringify(list ? { ...rest, approvers: list } : rest, null, 2) + "\n");
}
function configNeeds(paths) {
  const stopped = savingStopped(paths), commits = readAutoCommitPolicy(paths.hunch);
  const out = stopped ? [stopped] : commits.kind === "invalid" ? [`${commits.problem}. No commit takes new memory along until this is fixed`] : [];
  const signers = memoryPolicyProblem(paths) ? null : readApprovers(paths);
  if (signers?.problem) out.push(`${signers.problem}. ${signers.list.length ? "The others on the list can sign" : "Nobody can sign until this is fixed"}`);
  if (readConfig(paths).firmness === "off") {
    const shared = readSharedConfig(paths).firmness;
    out.push(shared === "off" ? "Hunch is off in this project, for everybody: your assistants are told nothing. To turn it on: hunch firmness advisory" : `Hunch is off in this copy of the project: your assistant is told nothing. To turn it on: hunch firmness ${shared} --here`);
  }
  return out;
}
var localFile = (paths) => join(paths.hunch, "local.json");
function firmnessHere(paths) {
  try {
    const { firmness } = parseConfigText(readFileSync(localFile(paths), "utf8"));
    return isFirmness(firmness) ? firmness : null;
  } catch {
    return null;
  }
}
function writeFirmnessHere(paths, level) {
  const file = localFile(paths);
  const { firmness: _, ...rest } = readObject(file);
  mkdirSync(dirname(file), { recursive: true });
  writeFileAtomic(file, JSON.stringify(level ? { ...rest, firmness: level } : rest, null, 2) + "\n");
}
function readConfig(paths) {
  const shared = readSharedConfig(paths), here = firmnessHere(paths);
  return here ? { ...shared, firmness: here } : shared;
}
function readSharedConfig(paths) {
  if (!existsSync(paths.config)) return defaults();
  try {
    const raw = parseConfigText(readFileSync(paths.config, "utf8"));
    return {
      firmness: isFirmness(raw.firmness) ? raw.firmness : DEFAULT_FIRMNESS,
      ...typeof raw.mcp_tools === "string" && raw.mcp_tools.trim() ? { mcp_tools: raw.mcp_tools.trim() } : {},
      ...raw.workspaces && typeof raw.workspaces === "object" && !Array.isArray(raw.workspaces) ? { workspaces: raw.workspaces } : {},
      ...raw.verify && typeof raw.verify === "object" && !Array.isArray(raw.verify) ? { verify: raw.verify } : {},
      ...raw.memory && typeof raw.memory === "object" && !Array.isArray(raw.memory) ? { memory: raw.memory } : {},
      ...raw.repo_id !== void 0 ? { repo_id: raw.repo_id } : {},
      ...raw.auto_commit !== void 0 ? { auto_commit: raw.auto_commit } : {},
      ...raw.index === "local" ? { index: "local" } : {},
      ...raw.task_records === "shared" ? { task_records: "shared" } : {},
      ...raw.hooks && typeof raw.hooks === "object" && !Array.isArray(raw.hooks) ? { hooks: raw.hooks } : {}
    };
  } catch {
    return defaults();
  }
}
function readObject(file) {
  if (!existsSync(file)) return {};
  let parsed;
  try {
    parsed = parseConfigText(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`refusing to overwrite unparseable ${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`refusing to overwrite ${file}: it is not a JSON object`);
  }
  return parsed;
}
function writeHookSwitchConfig(paths, name, value) {
  const onDisk = readObject(paths.config);
  const rawHooks = onDisk.hooks;
  if (rawHooks !== void 0 && (!rawHooks || typeof rawHooks !== "object" || Array.isArray(rawHooks))) {
    throw new Error(`refusing to overwrite ${paths.config}: "hooks" is not a JSON object`);
  }
  const hooks = { ...rawHooks };
  if (value === void 0) delete hooks[name];
  else hooks[name] = value;
  const next = { ...onDisk };
  if (Object.keys(hooks).length) next.hooks = hooks;
  else delete next.hooks;
  mkdirSync(dirname(paths.config), { recursive: true });
  writeFileAtomic(paths.config, JSON.stringify(next, null, 2) + "\n");
}
function writeConfig(paths, patch, by = "hunch") {
  const next = { ...readObject(paths.config), ...readSharedConfig(paths), ...patch };
  const before = textOf(paths.config), text = JSON.stringify(next, null, 2) + "\n";
  mkdirSync(dirname(paths.config), { recursive: true });
  writeFileAtomic(paths.config, text);
  if (by === "hunch") noteOwnConfig(paths.hunch, before, text);
  return next;
}
var textOf = (file) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
};
var hashOf = (text) => text === null ? "none" : createHash("sha256").update(text.replace(/\r\n/g, "\n")).digest("hex");
var ownConfigFile = (hunchDir) => join(dirname(hunchDir), ".hunch-cache", "own-config.json");
var MAX_OWN_CONFIGS = 20;
function readOwnConfig(hunchDir) {
  try {
    const { from, to } = JSON.parse(readFileSync(ownConfigFile(hunchDir), "utf8"));
    return Array.isArray(from) && typeof to === "string" ? { from: from.filter((f) => typeof f === "string"), to } : null;
  } catch {
    return null;
  }
}
function noteOwnConfig(hunchDir, before, after) {
  const was = hashOf(before), to = hashOf(after), known = readOwnConfig(hunchDir);
  if (was === to) return;
  const file = ownConfigFile(hunchDir);
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileAtomic(file, JSON.stringify({ from: [...known?.to === was ? known.from : [], was].slice(-MAX_OWN_CONFIGS), to }) + "\n");
  } catch {
  }
}
function ownConfigChange(hunchDir, committed) {
  const known = readOwnConfig(hunchDir);
  return !!known && known.to === hashOf(textOf(join(hunchDir, "config.json"))) && known.from.includes(hashOf(committed));
}

// src/core/taskTouched.ts
import { execFileSync } from "node:child_process";
import { existsSync as existsSync2, readFileSync as readFileSync2, statSync } from "node:fs";
import { dirname as dirname2, isAbsolute, join as join2, resolve } from "node:path";
var EXCLUDED_SEGMENTS = /* @__PURE__ */ new Set([".hunch", ".hunch-cache", ".git"]);
var HUNCH_MANAGED_FILES = /* @__PURE__ */ new Set(["CLAUDE.md", "AGENTS.md", ".cursor/rules/hunch.mdc", ".github/copilot-instructions.md", ".windsurf/rules/hunch.md"]);
var HUNCH_COMMIT_SUBJECT = /^(?:(?:revert|reapply) ")*hunch:/i;
var USER_CONFIG_LISTING = ["config", "-z", "--get-regexp", "^user\\.(name|email)$"];
function configEntriesFromZ(listedZ) {
  return listedZ.split("\0").filter((entry) => entry !== "").map((entry) => {
    const nl = entry.indexOf("\n");
    return nl < 0 ? { key: entry, value: null } : { key: entry.slice(0, nl), value: entry.slice(nl + 1) };
  });
}
function configListingFromZ(listedZ) {
  return configEntriesFromZ(listedZ).map((e) => e.value === null ? `${e.key}
` : `${e.key} ${e.value}
`).join("");
}
function userEmailFromZ(listedZ) {
  const last = configEntriesFromZ(listedZ).filter((e) => e.key === "user.email").at(-1);
  return (last?.value ?? "").trim();
}
function gitDate(ms) {
  return `${new Date(ms).toISOString().slice(0, 19).replace("T", " ")} +0000`;
}
function headUnmovedSince(root, sinceMs) {
  try {
    let dir = resolve(root);
    for (let up = 0; up < 8; up++) {
      const dotGit = join2(dir, ".git");
      if (existsSync2(dotGit)) {
        let gitDir = dotGit;
        if (!statSync(dotGit).isDirectory()) {
          const m = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync2(dotGit, "utf8"));
          if (!m) return false;
          gitDir = isAbsolute(m[1]) ? m[1] : resolve(dir, m[1]);
        }
        const before = (file) => statSync(file).mtimeMs < sinceMs - 2e3;
        if (!before(join2(gitDir, "logs", "HEAD"))) return false;
        const ref = /^ref:\s*(refs\/\S+)\s*$/m.exec(readFileSync2(join2(gitDir, "HEAD"), "utf8"))?.[1];
        if (!ref) return true;
        let common = gitDir;
        try {
          const c = readFileSync2(join2(gitDir, "commondir"), "utf8").trim();
          if (c) common = isAbsolute(c) ? c : resolve(gitDir, c);
        } catch {
        }
        return before(join2(common, "logs", ...ref.split("/")));
      }
      const parent = dirname2(dir);
      if (parent === dir) return false;
      dir = parent;
    }
  } catch {
  }
  return false;
}
function gitTouchedFiles(root, startedAt, finishedAt, options = {}) {
  const limit = Math.max(1, options.limit ?? 64);
  const timeout = options.timeoutMs ?? 3e3;
  const since2 = Date.parse(startedAt);
  if (!Number.isFinite(since2)) return [];
  const until = finishedAt ? Date.parse(finishedAt) : options.now ?? Date.now();
  if (!Number.isFinite(until) || until < since2) return [];
  const from = since2 - 1e3, to = until + 1e3;
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: "0" };
  for (const key of Object.keys(env)) if (key.startsWith("GIT_") && key !== "GIT_OPTIONAL_LOCKS") delete env[key];
  const run = (args) => execFileSync("git", ["-C", root, "-c", "core.quotePath=false", ...args], { env, encoding: "utf8", timeout, maxBuffer: 4e6, stdio: ["ignore", "pipe", "ignore"] });
  const out = /* @__PURE__ */ new Set();
  const normalize = (raw) => raw.trim().replace(/\\/g, "/").replace(/^\.\//, "");
  const keep = (raw) => {
    const path = normalize(raw);
    if (!path || path.split("/").some((segment) => EXCLUDED_SEGMENTS.has(segment))) return;
    out.add(path);
  };
  try {
    let email = "";
    if (!headUnmovedSince(root, from)) {
      let listedZ;
      try {
        listedZ = run(USER_CONFIG_LISTING);
      } catch (error) {
        if (error.status === 1 && !error.signal && options.facts) options.facts.userConfig = { cwd: root, listedZ: "" };
        throw error;
      }
      if (options.facts) options.facts.userConfig = { cwd: root, listedZ };
      email = userEmailFromZ(listedZ);
    }
    if (email) {
      const log = run(["log", "--no-merges", "-n", "50", `--since=${gitDate(from)}`, `--until=${gitDate(to)}`, `--author=${email}`, "--format=%x1e%s", "--name-only"]);
      for (const block of log.split("")) {
        const [subject = "", ...paths] = block.split("\n");
        if (HUNCH_COMMIT_SUBJECT.test(subject.trim())) continue;
        for (const line of paths) keep(line);
      }
    }
  } catch {
  }
  if (options.workingTree === false) return [...out].sort().slice(0, limit);
  try {
    const entries = run(["status", "--porcelain=v1", "-z", "--untracked-files=all"]).split("\0").filter(Boolean);
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const code = entry.slice(0, 2), path = entry.slice(3);
      if (code[0] === "R" || code[0] === "C") i++;
      if (code.includes("D") || !path || HUNCH_MANAGED_FILES.has(normalize(path))) continue;
      try {
        const mtime = statSync(join2(root, path)).mtimeMs;
        if (mtime >= since2 && mtime <= to) keep(path);
      } catch {
      }
    }
  } catch {
  }
  return [...out].sort().slice(0, limit);
}

// src/core/memorylog.ts
var MEMLOG_HEADER = "@@@";
var LINK_SEP = "";
var MEMLOG_FORMAT = `${MEMLOG_HEADER}%H	%h	%cI	%s%x1f%(trailers:key=Hunch-Code-Branch,valueonly,separator=%x20)%x1f%(trailers:key=Hunch-Code-Head,valueonly,separator=%x20)`;
var ID_RE = /\/((?:dec|bug|con|cmp|pol|fnd|htask)_[A-Za-z0-9_-]+)\.json$/;
var SHA_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
function linkValue(raw) {
  const v = raw?.trim() ?? "";
  return v && !/\s/.test(v) ? v : null;
}
function parseMemoryLog(raw, dir = ".hunch") {
  const moves = [];
  let cur = null;
  for (const line of raw.split("\n")) {
    if (line.startsWith(MEMLOG_HEADER)) {
      if (cur) moves.push(classify(cur));
      const parts = line.slice(MEMLOG_HEADER.length).split(LINK_SEP);
      const linked = parts.length >= 3;
      const head = linked ? parts.pop() : void 0;
      const branch = linked ? parts.pop() : void 0;
      const f = parts.join(LINK_SEP).split("	");
      const codeHead = linkValue(head);
      cur = {
        sha: f[0] ?? "",
        shortSha: f[1] ?? "",
        date: f[2] ?? "",
        subject: f.slice(3).join("	"),
        kind: "edit",
        decisionIds: [],
        otherIds: [],
        added: 0,
        modified: 0,
        deleted: 0,
        files: [],
        codeBranch: linkValue(branch),
        codeHead: codeHead && SHA_RE.test(codeHead) ? codeHead : null
      };
      continue;
    }
    if (!cur || !line.trim()) continue;
    addFile(cur, line, `${dir}/`);
  }
  if (cur) moves.push(classify(cur));
  return moves;
}
function addFile(m, line, memoryDir) {
  const parts = line.split("	");
  const status = parts[0]?.[0];
  const path = parts[parts.length - 1];
  if (!path || !path.startsWith(memoryDir)) return;
  m.files.push(path);
  if (status === "A") m.added++;
  else if (status === "D") m.deleted++;
  else m.modified++;
  const id = ID_RE.exec(path)?.[1];
  if (id) (id.startsWith("dec_") ? m.decisionIds : m.otherIds).push(id);
}
var LINE_FORMAT = "%x1e%H%x1f%h%x1f%cI%x1f%P%x1f%(trailers:key=Hunch-Code-Branch,valueonly,separator=%x20)%x1f%(trailers:key=Hunch-Code-Head,valueonly,separator=%x20)%x1f%s";
function parseLine(raw, prefix, memoryDir) {
  const isMemoryFile = (file) => file.startsWith(memoryDir) || file.startsWith(prefix) && HUNCH_MANAGED_FILES.has(file.slice(prefix.length));
  const out = [];
  for (const entry of raw.split("").slice(1)) {
    const [header = "", ...body] = entry.split("\n");
    const [sha = "", shortSha = "", date = "", parents = "", branch = "", head = "", ...subject] = header.split("");
    if (!SHA_RE.test(sha)) continue;
    const codeHead = linkValue(head);
    const move = {
      sha,
      shortSha,
      date,
      subject: subject.join(""),
      kind: "edit",
      decisionIds: [],
      otherIds: [],
      added: 0,
      modified: 0,
      deleted: 0,
      files: [],
      codeBranch: linkValue(branch),
      codeHead: codeHead && SHA_RE.test(codeHead) ? codeHead : null
    };
    const paths = [];
    for (const line of body) {
      if (!line.trim()) continue;
      paths.push(...line.split("	").slice(1));
      addFile(move, line, memoryDir);
    }
    const memoryCommit = head.trim() !== "" || HUNCH_COMMIT_SUBJECT.test(move.subject);
    out.push({
      sha,
      shortSha,
      date,
      subject: move.subject,
      parents: parents.split(" ").filter(Boolean),
      memoryOnly: memoryCommit && paths.every(isMemoryFile),
      move: move.files.length ? classify(move) : null
    });
  }
  return out;
}
function attributeLine(line, ownsMemory = () => true) {
  const groups = [];
  let pending = [];
  for (let i = line.length - 1; i >= 0; i--) {
    const c = line[i];
    if (c.memoryOnly) {
      if (c.move) pending.unshift(c.move);
      continue;
    }
    if (c.parents.length >= 2 && !ownsMemory(c)) continue;
    const own = c.move && c.parents.length < 2 ? [c.move] : [];
    if (own.length || pending.length) {
      groups.unshift({ commit: { sha: c.sha, shortSha: c.shortSha, date: c.date, subject: c.subject }, landed: null, moves: [...own, ...pending] });
    }
    pending = [];
  }
  if (pending.length) groups.unshift({ commit: null, landed: null, moves: pending });
  return groups;
}
function classify(m) {
  const s = m.subject.toLowerCase();
  m.kind = /\brepair\b/.test(s) ? "repair" : /\badopt/.test(s) ? "adopt" : /supersed/.test(s) ? "supersede" : m.deleted > 0 && m.added === 0 && m.modified === 0 ? "prune" : m.added > 0 && m.modified === 0 && m.deleted === 0 ? "capture" : /\bcapture\b/.test(s) ? "capture" : "edit";
  return m;
}

// src/core/boundedSpawn.ts
import { spawn, spawnSync } from "node:child_process";
var RESULT_SENTINEL = "\n__HUNCH_BOUNDED_SPAWN_RESULT__";
var DEFAULT_KILL_GRACE_MS = 1500;
var SUPERVISOR = `
const { spawn, execFile } = require("node:child_process");
const SENTINEL = ${JSON.stringify(RESULT_SENTINEL)};
const win = process.platform === "win32";
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => { raw += d; });
process.stdin.on("end", () => {
  const spec = JSON.parse(raw);
  const result = { status: null, signal: null, timedOut: false, overflowed: false, killSignal: null, error: null };
  let child = null, timer = null, finished = false, killing = false, bytes = 0, errBytes = 0;
  const finish = () => {
    if (finished) return;
    finished = true;
    if (timer) { clearTimeout(timer); timer = null; }
    if (child) {
      if (child.stdout) child.stdout.destroy();
      if (child.stderr) child.stderr.destroy();
      child.unref();
    }
    process.stderr.write(SENTINEL + JSON.stringify(result) + "\\n");
  };
  const rootGone = () => child.exitCode !== null || child.signalCode !== null;
  const alive = (pid) => {
    if (pid === child.pid) return !rootGone();
    try { process.kill(pid, 0); } catch (e) { return false; }
    if (process.platform !== "linux") return true;
    // A dead process that nothing has reaped yet still answers signal 0. In a container
    // whose first process doesn't reap orphans, that used to use up the whole grace.
    try {
      const stat = require("node:fs").readFileSync("/proc/" + pid + "/stat", "utf8");
      return stat.slice(stat.lastIndexOf(")") + 2)[0] !== "Z";
    } catch (e) { return !e || e.code !== "ENOENT" || !require("node:fs").existsSync("/proc/self/stat"); }
  };
  // pid -> ppid for every process: ps, else (Linux without procps, e.g.
  // busybox) /proc/*/stat, else an empty map (only the root gets signalled).
  const snapshot = (cb) => {
    execFile(spec.psFile || "ps", ["-A", "-o", "pid=,ppid="], { timeout: 2000, windowsHide: true }, (err, out) => {
      const ppids = new Map();
      if (!err) {
        for (const line of String(out).split("\\n")) {
          const f = line.trim().split(/\\s+/);
          if (f.length >= 2) ppids.set(Number(f[0]), Number(f[1]));
        }
        return cb(ppids);
      }
      if (process.platform !== "linux") return cb(ppids);
      try {
        const fs = require("node:fs");
        for (const d of fs.readdirSync("/proc")) {
          if (!/^\\d+$/.test(d)) continue;
          try {
            // "pid (comm) state ppid ...": comm may hold spaces and ')', so
            // parse past the LAST ')'.
            const stat = fs.readFileSync("/proc/" + d + "/stat", "utf8");
            const f = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
            ppids.set(Number(d), Number(f[1]));
          } catch (e) { /* exited mid-scan */ }
        }
      } catch (e) {}
      cb(ppids);
    });
  };
  // Every pid reachable from roots in a pid -> ppid snapshot (roots included).
  const reach = (roots, ppids) => {
    const kids = new Map();
    for (const [pid, ppid] of ppids) {
      if (!kids.has(ppid)) kids.set(ppid, []);
      kids.get(ppid).push(pid);
    }
    const seen = new Set(roots), stack = roots.slice();
    while (stack.length) {
      for (const c of kids.get(stack.pop()) || []) {
        if (c !== process.pid && !seen.has(c)) { seen.add(c); stack.push(c); }
      }
    }
    return Array.from(seen);
  };
  const signalAll = (pids, sig) => {
    // Descendants first, the root last: the root stays alive (and the tree
    // reachable) for as long as possible.
    for (const pid of pids) {
      if (pid === child.pid) continue;
      try { process.kill(pid, sig); } catch (e) {}
    }
    try { child.kill(sig); } catch (e) {}
  };
  const killTree = () => {
    if (killing) return;
    killing = true;
    if (!child || !child.pid) return finish();
    if (win) {
      execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, timeout: 10000 }, () => {
        try { child.kill("SIGKILL"); } catch (e) {}
        result.killSignal = "SIGKILL";
        finish();
      });
      return;
    }
    snapshot((ppids) => {
      const pids = reach([child.pid], ppids);
      signalAll(pids, "SIGTERM");
      result.killSignal = "SIGTERM";
      const deadline = Date.now() + spec.killGraceMs;
      const poll = () => {
        const left = pids.filter(alive);
        if (left.length === 0) return finish();
        if (Date.now() < deadline) { setTimeout(poll, 50); return; }
        // Re-walk from the survivors: anything they spawned during the grace.
        snapshot((now) => {
          const rest = reach(left, now);
          for (const pid of rest) { try { process.kill(pid, "SIGKILL"); } catch (e) {} }
          try { child.kill("SIGKILL"); } catch (e) {}
          result.killSignal = "SIGKILL";
          finish();
        });
      };
      poll();
    });
  };
  const hasInput = typeof spec.input === "string";
  try {
    child = spawn(spec.file, spec.args, {
      cwd: spec.cwd || undefined,
      env: spec.env || process.env,
      stdio: [hasInput ? "pipe" : "ignore", spec.stdout, "pipe"],
      shell: spec.shell === true,
      windowsHide: true,
    });
  } catch (e) {
    result.error = { code: e && e.code, message: String(e && e.message) };
    return finish();
  }
  if (spec.timeoutMs > 0) {
    timer = setTimeout(() => { timer = null; if (finished) return; result.timedOut = true; killTree(); }, spec.timeoutMs);
  }
  if (child.stdout) child.stdout.on("data", (c) => {
    if (killing) return;
    bytes += c.length;
    if (bytes > spec.maxBuffer) {
      result.overflowed = true;
      if (timer) { clearTimeout(timer); timer = null; }
      return killTree();
    }
    process.stdout.write(c);
  });
  child.stderr.on("data", (c) => {
    if (killing || errBytes > spec.maxBuffer) return;
    errBytes += c.length;
    process.stderr.write(c);
  });
  child.on("error", (e) => { if (killing) return; result.error = { code: e && e.code, message: String(e && e.message) }; finish(); });
  child.on("close", (code, signal) => {
    if (killing) return;
    result.status = code;
    result.signal = signal;
    finish();
  });
  if (hasInput) {
    child.stdin.on("error", () => {});
    child.stdin.end(spec.input);
  }
});
`;
var psFileOverride = null;
function supervisorRequest(file, args, opts) {
  const maxBuffer = opts.maxBuffer ?? 16 * 1024 * 1024;
  const spec = JSON.stringify({
    file,
    args,
    cwd: opts.cwd ?? null,
    env: opts.env ?? process.env,
    input: opts.input ?? null,
    timeoutMs: opts.timeoutMs && opts.timeoutMs > 0 ? opts.timeoutMs : 0,
    killGraceMs: opts.killGraceMs ?? DEFAULT_KILL_GRACE_MS,
    maxBuffer,
    shell: opts.shell === true,
    stdout: opts.stdout ?? "pipe",
    psFile: psFileOverride
  });
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
  delete env.NODE_OPTIONS;
  const backstopMs = opts.timeoutMs && opts.timeoutMs > 0 ? opts.timeoutMs + (opts.killGraceMs ?? DEFAULT_KILL_GRACE_MS) + 15e3 : void 0;
  return { spec, env, maxBuffer, backstopMs };
}
function toResult(stdout, rawErr, failure) {
  const at = rawErr.lastIndexOf(RESULT_SENTINEL);
  const stderr = at >= 0 ? rawErr.slice(0, at) : rawErr;
  let outcome = null;
  if (at >= 0) {
    try {
      outcome = JSON.parse(rawErr.slice(at + RESULT_SENTINEL.length).trim());
    } catch {
      outcome = null;
    }
  }
  const result = { stdout, stderr, status: null, signal: null, timedOut: false, overflowed: false };
  if (!outcome) {
    const error = new Error(`bounded spawn supervisor ${failure.error ? `failed: ${failure.error.message}` : `exited ${failure.status ?? failure.signal} without a result`}`);
    error.code = failure.error?.code ?? "ESUPERVISOR";
    result.error = error;
    result.signal = failure.signal;
    return result;
  }
  if (outcome.error) {
    const error = new Error(outcome.error.message);
    if (outcome.error.code) error.code = outcome.error.code;
    result.error = error;
  }
  result.timedOut = outcome.timedOut;
  result.overflowed = outcome.overflowed;
  result.status = outcome.status;
  result.signal = outcome.killSignal ?? outcome.signal;
  return result;
}
function boundedSpawn(file, args, opts = {}) {
  const { spec, env, maxBuffer, backstopMs } = supervisorRequest(file, args, opts);
  return new Promise((resolve4) => {
    const out = [];
    const err = [];
    let outLen = 0;
    let backstop = null;
    let settled = false;
    const supervisor = spawn(process.execPath, ["-e", SUPERVISOR], { env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    const settle = (failure) => {
      if (settled) return;
      settled = true;
      if (backstop) {
        clearTimeout(backstop);
        backstop = null;
      }
      resolve4(toResult(Buffer.concat(out).toString("utf8"), Buffer.concat(err).toString("utf8"), failure));
    };
    if (backstopMs) backstop = setTimeout(() => {
      backstop = null;
      supervisor.kill("SIGKILL");
    }, backstopMs);
    supervisor.stdout.on("data", (d) => {
      if (outLen <= maxBuffer) {
        out.push(d);
        outLen += d.length;
      }
    });
    supervisor.stderr.on("data", (d) => {
      err.push(d);
    });
    supervisor.on("error", (error) => settle({ error, status: null, signal: null }));
    supervisor.on("close", (status, signal) => settle({ status, signal }));
    supervisor.stdin.on("error", () => {
    });
    supervisor.stdin.end(spec);
  });
}
function boundedSpawnSync(file, args, opts) {
  const stdoutMode = opts.stdout ?? "pipe";
  const { spec, env, maxBuffer, backstopMs } = supervisorRequest(file, args, {
    ...opts,
    timeoutMs: opts.timeout,
    maxBuffer: opts.maxBuffer ?? 64 * 1024 * 1024,
    stdout: typeof stdoutMode === "number" ? "inherit" : stdoutMode
  });
  const run = spawnSync(process.execPath, ["-e", SUPERVISOR], {
    input: spec,
    stdio: ["pipe", typeof stdoutMode === "number" ? stdoutMode : "pipe", "pipe"],
    env,
    windowsHide: true,
    maxBuffer: maxBuffer * 2 + 1024 * 1024,
    timeout: backstopMs
  });
  return toResult(run.stdout ? run.stdout.toString("utf8") : "", run.stderr ? run.stderr.toString("utf8") : "", run);
}
function boundedExecFileSync(file, args, opts) {
  const r = boundedSpawnSync(file, args, opts);
  const fail = (message, fields) => {
    const error = new Error(message);
    Object.assign(error, { stdout: r.stdout, stderr: r.stderr, status: r.status, signal: r.signal }, fields);
    throw error;
  };
  if (r.timedOut) return fail(`${file} timed out after ${opts.timeout}ms`, { code: "ETIMEDOUT" });
  if (r.overflowed) return fail(`${file}: stdout exceeded maxBuffer`, { code: "ENOBUFS" });
  if (r.error) return fail(`${file}: ${r.error.message}`, { code: r.error.code ?? "ESPAWN" });
  if (r.status !== 0) return fail(`${file} exited ${r.status ?? r.signal}`, {});
  return r.stdout;
}

// src/core/overlaySafety.ts
import { existsSync as existsSync3, lstatSync, readdirSync, realpathSync } from "node:fs";
import { isAbsolute as isAbsolute2, join as join3, relative, resolve as resolve2, sep } from "node:path";
var gone = (e) => e?.code === "ENOENT";
function pathIsWithin(path, parent) {
  const rel = relative(parent, path);
  return rel === "" || rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute2(rel);
}
function safeOverlayTree(root) {
  try {
    const lexicalRoot = resolve2(root);
    const rootStat = lstatSync(lexicalRoot);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) return false;
    const canonicalRoot = realpathSync(lexicalRoot);
    const walk = (dir, topLevel = false) => {
      const dirStat = lstatSync(dir);
      if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) return false;
      if (!pathIsWithin(realpathSync(dir), canonicalRoot)) return false;
      for (const name of readdirSync(dir)) {
        const entry = join3(dir, name);
        let stat;
        try {
          stat = lstatSync(entry);
        } catch (e) {
          if (gone(e)) continue;
          throw e;
        }
        if (stat.isSymbolicLink()) return false;
        if (topLevel && (name === ".gitignore" || name === ".gitattributes") && (!stat.isFile() || stat.nlink !== 1)) return false;
        if (topLevel && name === ".hunch" && !stat.isDirectory()) return false;
        if (topLevel && name === ".git") {
          if (!stat.isDirectory() || !pathIsWithin(realpathSync(entry), canonicalRoot)) return false;
          continue;
        }
        if (stat.isDirectory()) {
          try {
            if (!walk(entry)) return false;
          } catch (e) {
            if (!gone(e) || existsSync3(entry)) throw e;
          }
        } else if (!stat.isFile()) {
          return false;
        }
      }
      return true;
    };
    if (!walk(lexicalRoot, true)) return false;
    const hunchDir = join3(lexicalRoot, ".hunch");
    if (existsSync3(hunchDir)) {
      for (const kind of ENTITY_KINDS) {
        const kindDir = join3(hunchDir, kind);
        if (existsSync3(kindDir) && !lstatSync(kindDir).isDirectory()) return false;
      }
      for (const name of ["manifest.json", "config.json"]) {
        const file = join3(hunchDir, name);
        if (existsSync3(file) && !lstatSync(file).isFile()) return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}
function safeOverlayGitTreeListing(listing) {
  const entries = /* @__PURE__ */ new Map();
  for (const row of listing.split("\0")) {
    if (!row) continue;
    const tab = row.indexOf("	");
    if (tab <= 0) return false;
    const header = row.slice(0, tab).match(/^([0-7]{6}) (blob|tree|commit) ([0-9a-f]+)$/);
    if (!header) return false;
    const path = row.slice(tab + 1);
    const segments = path.split("/");
    if (!path || path.startsWith("/") || path.includes("\\") || segments.some((segment) => !segment || segment === "." || segment === ".." || segment.toLowerCase() === ".git" || segment === ".hunch-commit.lock")) {
      return false;
    }
    if (path === ".hunch/local.json" || path === ".hunch-cache" || path.startsWith(".hunch-cache/") || /^\.hunch\/[^/]+\.sqlite[^/]*$/i.test(path) || path.startsWith(".hunch/") && segments.slice(1).some((segment) => segment.includes(".tmp"))) {
      return false;
    }
    const mode = header[1];
    const type = header[2];
    const ordinaryTree = mode === "040000" && type === "tree";
    const ordinaryBlob = (mode === "100644" || mode === "100755") && type === "blob";
    if (!ordinaryTree && !ordinaryBlob) return false;
    if (entries.has(path)) return false;
    entries.set(path, type);
  }
  const isTree = (path) => !entries.has(path) || entries.get(path) === "tree";
  const isBlob = (path) => !entries.has(path) || entries.get(path) === "blob";
  if (!isTree(".hunch")) return false;
  for (const kind of ENTITY_KINDS) if (!isTree(`.hunch/${kind}`)) return false;
  for (const path of [".gitattributes", ".gitignore", ".hunch/manifest.json", ".hunch/config.json"]) {
    if (!isBlob(path)) return false;
  }
  return true;
}
function hunchAttributesAreSafe(content) {
  for (const line of content.split(/\r?\n/)) {
    const candidate = line.trimStart();
    if (!candidate || candidate.startsWith("#")) continue;
    const fields = candidate.split(/\s+/);
    if (fields.length < 2) return false;
    const attributes = fields.slice(1);
    if (attributes.every((attribute) => attribute === "merge=hunch")) continue;
    if (["CLAUDE.md", "AGENTS.md", ".github/copilot-instructions.md", ".cursor/rules/hunch.mdc", ".windsurf/rules/hunch.md"].includes(fields[0]) && attributes.every((attribute) => attribute === "merge=hunch-grounding")) continue;
    if (fields[0] === ".hunch/manifest.json" && attributes.every((attribute) => attribute === "merge=text")) continue;
    return false;
  }
  return true;
}
function hunchTreeAttributesAreSafe(listing, readBlob) {
  if (!safeOverlayGitTreeListing(listing)) return false;
  for (const row of listing.split("\0")) {
    if (!row) continue;
    const tab = row.indexOf("	");
    if (tab < 1) return false;
    const header = row.slice(0, tab).match(/^100(?:644|755) blob ([0-9a-f]{40,64})$/i);
    const path = row.slice(tab + 1);
    if (path !== ".gitattributes" && !path.endsWith("/.gitattributes")) continue;
    if (!header) return false;
    const content = readBlob(header[1]);
    if (content === null || !hunchAttributesAreSafe(content)) return false;
  }
  return true;
}

// src/extractors/diff.ts
var DECL_PATTERNS = [
  { kind: "class", re: /^\s*(?:(?:final|abstract|readonly)\s+)+class\s+([A-Za-z_][\w]*)/ },
  { kind: "trait", re: /^\s*trait\s+([A-Za-z_][\w]*)/ },
  { kind: "enum", re: /^\s*enum\s+([A-Za-z_][\w]*)/ },
  { kind: "function", re: /^\s*(?:(?:public|protected|private|final|abstract|static)\s+)*function\s*&?\s*([A-Za-z_][\w]*)\s*\(/ },
  { kind: "function", re: /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/ },
  { kind: "class", re: /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/ },
  { kind: "interface", re: /^\s*(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)/ },
  { kind: "type", re: /^\s*(?:export\s+)?type\s+([A-Za-z_$][\w$]*)\s*[=<]/ },
  { kind: "const", re: /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/ },
  { kind: "const", re: /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?function/ },
  // No Python class pattern: the generic class pattern above already matches a
  // Python class header, and the first match wins.
  { kind: "function", re: /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/ }
];
var IMPORT_RE = /^\s*import\s+(?:[^'"]*from\s+)?['"]([^'"]+)['"]/;
var CONT_IMPORT_RE = /^\s*\}?\s*from\s+['"]([^'"]+)['"]/;
var EXPORT_FROM_RE = /^\s*export\s+[^'"]*\bfrom\s*['"]([^'"]+)['"]/;
var REQUIRE_RE = /\b(?:require|import)\(\s*['"]([^'"]+)['"]\s*\)/;
var PHP_REQUIRE_RE = /\b(?:require|require_once|include|include_once)\s*(?:\(\s*)?['"]([^'"]+)['"]/;
var PY_IMPORT_RE = /^\s*import\s+([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)(?:\s+as\s+\w+)?(?:\s*,\s*[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*(?:\s+as\s+\w+)?)*\s*(?:#.*)?$/;
var PY_FROM_RE = /^\s*from\s+(\.*[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*|\.+)\s+import\b/;
var isCode = (p) => p.length > 0 && languageFor(p) !== null;
function declOf(line) {
  for (const { kind, re } of DECL_PATTERNS) {
    const m = re.exec(line);
    if (m) return { name: m[1], kind };
  }
  return null;
}
function importOf(line) {
  const m = IMPORT_RE.exec(line) ?? CONT_IMPORT_RE.exec(line) ?? EXPORT_FROM_RE.exec(line) ?? REQUIRE_RE.exec(line) ?? PHP_REQUIRE_RE.exec(line) ?? PY_FROM_RE.exec(line) ?? PY_IMPORT_RE.exec(line);
  return m ? m[1] : null;
}
function stripAB(p) {
  return p.replace(/^[ab]\//, "");
}
var C_ESCAPES = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, "\\": 92 };
function unquoteGitPath(p) {
  if (p.length < 2 || !p.startsWith('"') || !p.endsWith('"')) return p;
  const body = p.slice(1, -1);
  const bytes = [];
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch !== "\\") {
      for (const b of Buffer.from(ch, "utf8")) bytes.push(b);
      continue;
    }
    const next = body[i + 1];
    if (next === void 0) return p;
    if (/[0-7]/.test(next)) {
      const oct = /^[0-7]{1,3}/.exec(body.slice(i + 1))[0];
      bytes.push(parseInt(oct, 8) & 255);
      i += oct.length;
      continue;
    }
    const code = C_ESCAPES[next];
    if (code === void 0) return p;
    bytes.push(code);
    i += 1;
  }
  return Buffer.from(bytes).toString("utf8");
}
function headerPath(raw) {
  const value = raw.replace(/\r$/, "").replace(/\t$/, "").trim();
  return value.startsWith('"') ? unquoteGitPath(value) : value;
}
var DIFF_TRUNCATED_LINE = "\u2026(diff truncated)\u2026";
function isTruncatedDiff(diff) {
  return diff === DIFF_TRUNCATED_LINE || diff.endsWith(`
${DIFF_TRUNCATED_LINE}`);
}
function diffBlockFiles(diff) {
  const out = [];
  let cur = null;
  const flush = () => {
    if (cur?.path) out.push(cur.path);
  };
  for (const raw of diff.split("\n")) {
    if (raw.startsWith("diff --git ")) {
      flush();
      cur = { path: gitHeaderNewPath(raw.slice("diff --git ".length)), inHunk: false };
      continue;
    }
    if (!cur) continue;
    if (raw.startsWith("@@")) {
      cur.inHunk = true;
      continue;
    }
    if (cur.inHunk) continue;
    if (raw.startsWith("rename to ") || raw.startsWith("copy to ")) {
      cur.path = headerPath(raw.slice(raw.indexOf(" to ") + 4));
    } else if (raw.startsWith("+++ ")) {
      const p = headerPath(raw.slice(4));
      if (p !== "/dev/null") cur.path = stripAB(p);
    } else if (raw.startsWith("--- ")) {
      const p = headerPath(raw.slice(4));
      if (p !== "/dev/null") cur.path = stripAB(p);
    }
  }
  flush();
  return out;
}
function diffContentGaps(diff, status) {
  const truncated = !!status?.truncated || isTruncatedDiff(diff);
  const unread = new Set(status?.unreadFiles ?? []);
  const wholeReason = status?.incomplete ?? (truncated ? "the diff was truncated before this file's changes" : void 0);
  if (!wholeReason && !unread.size) return null;
  let covered = null;
  if (wholeReason) {
    const blocks = diffBlockFiles(diff);
    if (truncated) blocks.pop();
    covered = new Set(blocks);
  }
  const outsideDiff = (f) => covered !== null && !covered.has(f);
  return {
    missing: (f) => unread.has(f) || outsideDiff(f),
    reason: (files) => {
      const parts = [];
      if (files.some(outsideDiff)) parts.push(wholeReason);
      if (files.some((f) => unread.has(f))) parts.push("file content could not be read");
      return parts.join("; ");
    }
  };
}
function gitHeaderNewPath(rest) {
  const line = rest.replace(/\r$/, "");
  if (line.startsWith('"')) {
    const close = /^"(?:[^"\\]|\\.)*"/.exec(line);
    if (!close) return "";
    const second = line.slice(close[0].length + 1);
    return stripAB(unquoteGitPath(second.startsWith('"') ? second : second.trim()));
  }
  if (line.endsWith('"')) {
    const open = line.lastIndexOf(' "');
    return open >= 0 ? stripAB(unquoteGitPath(line.slice(open + 1))) : "";
  }
  if ((line.length - 1) % 2 === 0) {
    const half = (line.length - 1) / 2;
    const a = line.slice(0, half), b = line.slice(half + 1);
    if (stripAB(a) === stripAB(b)) return stripAB(b);
  }
  const lastB = line.lastIndexOf(" b/");
  return lastB >= 0 ? line.slice(lastB + 3) : "";
}
function analyzeDiff(diff, written) {
  const isSubstantive2 = (file) => written ? written.has(file) : scripts.has(file) || isSubstantive(file);
  const scripts = /* @__PURE__ */ new Set();
  const filesAdded = /* @__PURE__ */ new Set();
  const filesDeleted = /* @__PURE__ */ new Set();
  const filesModified = /* @__PURE__ */ new Set();
  const filesRenamed = [];
  const perFile = /* @__PURE__ */ new Map();
  const addedImports = /* @__PURE__ */ new Set();
  const removedImports = /* @__PURE__ */ new Set(), codeImports = /* @__PURE__ */ new Set();
  const addedLinesBy = /* @__PURE__ */ new Map();
  const takenOut = /* @__PURE__ */ new Map();
  const takeOut = (file, name) => void (takenOut.get(file) ?? takenOut.set(file, /* @__PURE__ */ new Set()).get(file)).add(name);
  const changes = /* @__PURE__ */ new Map();
  let change = { file: "", added: [], removed: [] };
  const fileIs = (file) => {
    if (changes.get(change.file) === change) changes.delete(change.file);
    change.file = file;
    if (file) changes.set(file, change);
  };
  let addedLines = 0;
  let removedLines = 0;
  let curFile = "";
  let inHunk = false;
  let curAdded = false;
  let curDeleted = false;
  let renameFrom = "";
  const declsFor = (f) => {
    if (!isCode(f)) return null;
    let e = perFile.get(f);
    if (!e) {
      e = { added: /* @__PURE__ */ new Map(), removed: /* @__PURE__ */ new Map() };
      perFile.set(f, e);
    }
    return e;
  };
  for (const raw of diff.split("\n")) {
    if (raw.startsWith("diff --git")) {
      curFile = "";
      inHunk = false;
      curAdded = curDeleted = false;
      renameFrom = "";
      change = { file: "", added: [], removed: [] };
      fileIs(gitHeaderNewPath(raw.slice("diff --git ".length)));
      continue;
    }
    if (raw.startsWith("@@")) {
      inHunk = true;
      continue;
    }
    if (!inHunk) {
      if (raw.startsWith("new file mode")) {
        curAdded = true;
      } else if (raw.startsWith("deleted file mode")) {
        curDeleted = true;
      } else if (raw.startsWith("rename from ")) {
        renameFrom = headerPath(raw.slice("rename from ".length));
      } else if (raw.startsWith("copy from ")) {
        renameFrom = headerPath(raw.slice("copy from ".length));
      } else if (raw.startsWith("rename to ") || raw.startsWith("copy to ")) {
        const to = headerPath(raw.slice(raw.indexOf(" to ") + 4));
        curFile = to;
        fileIs(to);
        if (raw.startsWith("copy ")) change.copied = true;
        else change.from = renameFrom;
        if (isSubstantive2(to)) filesRenamed.push({ from: renameFrom, to });
      } else if (raw.startsWith("--- ")) {
        const p = headerPath(raw.slice(4));
        if (p !== "/dev/null") curFile = stripAB(p);
        fileIs(curFile);
      } else if (raw.startsWith("+++ ")) {
        const p = headerPath(raw.slice(4));
        if (p !== "/dev/null") curFile = stripAB(p);
        fileIs(curFile);
        if (isSubstantive2(curFile)) {
          if (curAdded) filesAdded.add(curFile);
          else if (curDeleted) filesDeleted.add(curFile);
        }
      } else if (raw.startsWith("Binary files ") || raw.startsWith("GIT binary patch")) {
        change.hidden = true;
      }
      continue;
    }
    if (/^[+ ]#!/.test(raw) && isSubstantive(curFile, raw.slice(1))) {
      scripts.add(curFile);
      if (curAdded) filesAdded.add(curFile);
    }
    if (raw.startsWith("+")) {
      const body = raw.slice(1);
      let lines = addedLinesBy.get(curFile);
      if (!lines) {
        lines = [];
        addedLinesBy.set(curFile, lines);
      }
      lines.push(body);
      change.added.push(body);
      if (!isSubstantive2(curFile)) continue;
      addedLines++;
      if (!curAdded && !curDeleted) filesModified.add(curFile);
      if (isCode(curFile)) {
        const decl = declOf(body);
        if (decl) declsFor(curFile).added.set(decl.name, decl);
        const spec = importOf(body);
        if (spec && !spec.startsWith(".")) addedImports.add(spec);
      }
    } else if (raw.startsWith("-")) {
      change.removed.push(raw.slice(1));
      if (!isSubstantive2(curFile)) continue;
      removedLines++;
      if (!curAdded && !curDeleted) filesModified.add(curFile);
      if (isCode(curFile)) {
        const body = raw.slice(1);
        const decl = declOf(body);
        if (decl) declsFor(curFile).removed.set(decl.name, decl);
        const spec = importOf(body);
        if (spec && !spec.startsWith(".")) {
          removedImports.add(spec);
          if (!isTestFile(curFile)) {
            codeImports.add(spec);
            takeOut(curFile, spec);
          }
        }
      }
    }
  }
  const addedSymbols = [];
  const removedSymbols = [];
  const changedSymbols = [];
  const retiredSymbols = [];
  for (const [file, { added, removed }] of perFile) {
    for (const [name, sc] of added) {
      if (removed.has(name)) changedSymbols.push(sc);
      else addedSymbols.push(sc);
    }
    for (const [name, sc] of removed) {
      if (!added.has(name)) {
        removedSymbols.push(sc);
        if (!isTestFile(file)) {
          retiredSymbols.push(name);
          takeOut(file, name);
        }
      }
    }
  }
  const stillHere = new Set([...addedSymbols, ...changedSymbols].map((a) => a.name).concat(...addedImports));
  const byFile = Object.fromEntries([...takenOut].map(([file, names]) => [file, [...names].filter((name) => !stillHere.has(name))]).filter(([, names]) => names.length));
  const renamedSet = new Set(filesRenamed.map((r) => r.to));
  return {
    filesAdded: [...filesAdded],
    filesDeleted: [...filesDeleted],
    filesModified: [...filesModified].filter((f) => !filesAdded.has(f) && !filesDeleted.has(f) && !renamedSet.has(f)),
    filesRenamed,
    addedSymbols,
    removedSymbols,
    changedSymbols,
    addedDeps: [...addedImports].filter((d) => !removedImports.has(d)),
    removedDeps: [...removedImports].filter((d) => !addedImports.has(d)),
    // A name that turns up in another file moved; it was not taken out.
    retired: { symbols: [...new Set(retiredSymbols)].filter((name) => !addedSymbols.some((a) => a.name === name)), deps: [...codeImports].filter((d) => !addedImports.has(d)), ...Object.keys(byFile).length ? { by_file: byFile } : {} },
    addedLines,
    removedLines,
    addedLinesByFile: addedLinesBy,
    changes
  };
}
function summarizeDiff(a) {
  const parts = [];
  const names = (arr) => arr.map((s) => s.name).slice(0, 8).join(", ");
  if (a.addedSymbols.length) parts.push(`added ${names(a.addedSymbols)}`);
  if (a.removedSymbols.length) parts.push(`removed ${names(a.removedSymbols)}`);
  if (a.changedSymbols.length) parts.push(`changed ${names(a.changedSymbols)}`);
  if (a.addedDeps.length) parts.push(`new import(s): ${a.addedDeps.slice(0, 6).join(", ")}`);
  if (a.removedDeps.length) parts.push(`dropped import(s): ${a.removedDeps.slice(0, 6).join(", ")}`);
  if (a.filesRenamed.length) parts.push(`renamed ${a.filesRenamed.map((r) => `${r.from}\u2192${r.to}`).slice(0, 4).join(", ")}`);
  if (a.filesAdded.length) parts.push(`${a.filesAdded.length} new file(s)`);
  if (a.filesDeleted.length) parts.push(`${a.filesDeleted.length} deleted file(s)`);
  return parts.join("; ");
}

// src/synthesis/initiator.ts
import { AsyncLocalStorage } from "node:async_hooks";
var context = new AsyncLocalStorage();
var aliases = { claude: "claude-cli", codex: "codex-cli", cursor: "cursor-agent", kimi: "kimi-cli", ollama: "openai-compat" };
function normalizeInitiator(name) {
  const normalized = aliases[name] ?? name;
  if (!/^[a-z][a-z0-9-]{0,59}$/.test(normalized) || ["auto", "available", "deterministic"].includes(normalized)) {
    throw new Error("Initiator must identify one concrete agent provider.");
  }
  return normalized;
}
function detectInitiator(env = process.env) {
  if (env.HUNCH_INITIATOR === "unknown") return { provider: null, source: "unknown" };
  if (env.HUNCH_INITIATOR) return { provider: normalizeInitiator(env.HUNCH_INITIATOR), source: "explicit" };
  const names = /* @__PURE__ */ new Set();
  if (env.CODEX_THREAD_ID || env.CODEX_SESSION_ID) names.add("codex-cli");
  if (env.CLAUDECODE === "1") names.add("claude-cli");
  return {
    provider: names.size === 1 ? [...names][0] : null,
    source: names.size === 1 ? "environment" : names.size > 1 ? "ambiguous" : "unknown"
  };
}
function currentInitiator(env = process.env) {
  return context.getStore() ?? detectInitiator(env);
}
function withInitiator(initiator, work) {
  return context.run(Object.freeze({ ...initiator }), work);
}
function initiatorFromClient(name) {
  const lower = name?.toLowerCase() ?? "";
  const providers = [
    [/\bclaude(?:[ _-]code)?\b/, "claude-cli"],
    [/\bcodex\b/, "codex-cli"],
    [/\bcursor\b/, "cursor-agent"],
    [/\bkimi\b/, "kimi-cli"]
  ];
  const matched = providers.filter(([pattern]) => pattern.test(lower));
  return {
    provider: matched.length === 1 ? matched[0][1] : null,
    source: matched.length > 1 ? "ambiguous" : "client"
  };
}
function initiatorChildEnv(env = process.env) {
  const origin = currentInitiator(env);
  return { ...env, HUNCH_INITIATOR: origin.provider ?? "unknown" };
}
function assertInitiatorProvider(provider) {
  const origin = currentInitiator();
  if (origin.provider && origin.provider !== provider) throw new Error(`Initiator ${origin.provider} cannot launch ${provider}; refusing an account switch.`);
  if (origin.source === "ambiguous") throw new Error("Ambiguous initiating agent; refusing to launch another provider.");
  if (origin.source === "client" && !origin.provider) throw new Error("Unknown initiating MCP client; refusing to launch another provider.");
  if (!origin.provider && (context.getStore() || process.env.HUNCH_INITIATOR === "unknown")) {
    throw new Error("Unknown initiating event; refusing to launch another provider.");
  }
}

// src/extractors/git.ts
import { execFile, execFileSync as execFileSync2, spawnSync as spawnSync2 } from "node:child_process";
import { createHash as createHash2 } from "node:crypto";
import { availableParallelism, devNull, tmpdir } from "node:os";
import { isAbsolute as isAbsolute3, resolve as resolve3, join as join4, basename, dirname as dirname3, relative as relative2, sep as sep2, posix } from "node:path";
import { mkdtempSync, openSync, closeSync, readSync, mkdirSync as mkdirSync2, rmSync, statSync as statSync2, writeFileSync, lstatSync as lstatSync2, realpathSync as realpathSync2, readFileSync as readFileSync3, renameSync, readdirSync as readdirSync2, existsSync as existsSync4 } from "node:fs";
import { fileURLToPath } from "node:url";
var LOCAL_GIT_ENV_VARS = [
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_CONFIG",
  "GIT_CONFIG_PARAMETERS",
  "GIT_CONFIG_COUNT",
  "GIT_OBJECT_DIRECTORY",
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_IMPLICIT_WORK_TREE",
  "GIT_GRAFT_FILE",
  "GIT_INDEX_FILE",
  "GIT_NO_REPLACE_OBJECTS",
  "GIT_REPLACE_REF_BASE",
  "GIT_PREFIX",
  "GIT_INTERNAL_SUPER_PREFIX",
  "GIT_SHALLOW_FILE",
  "GIT_COMMON_DIR"
];
function foreignRepoEnv(source) {
  const env = initiatorChildEnv(source);
  for (const key of LOCAL_GIT_ENV_VARS) delete env[key];
  for (const key of Object.keys(env)) {
    if (/^GIT_CONFIG_(?:KEY|VALUE)_\d+$/.test(key)) delete env[key];
  }
  return env;
}
function machineCommitEnv(repoRoot, source) {
  return applyMachineIdentity(repoRoot, foreignRepoEnv(source));
}
function applyMachineIdentity(repoRoot, env, sharedListedZ) {
  let listed = "";
  if (typeof sharedListedZ === "string") listed = configListingFromZ(sharedListedZ);
  else {
    try {
      listed = execFileSync2("git", ["-C", repoRoot, "config", "--get-regexp", "^user\\.(name|email)$"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        env,
        timeout: 2e3
      });
    } catch {
    }
  }
  const values = /* @__PURE__ */ new Map();
  for (const line of listed.split(/\r?\n/)) {
    const match = /^(user\.(?:name|email))\s+(.*)$/i.exec(line);
    if (match) values.set(match[1].toLowerCase(), match[2].trim());
  }
  const name = values.get("user.name") ?? "";
  const email = values.get("user.email") ?? "";
  if (!env.GIT_AUTHOR_NAME && !name) env.GIT_AUTHOR_NAME = "Hunch Memory";
  if (!env.GIT_COMMITTER_NAME && !name) env.GIT_COMMITTER_NAME = "Hunch Memory";
  if (!env.GIT_AUTHOR_EMAIL && !email) env.GIT_AUTHOR_EMAIL = "hunch-memory@localhost";
  if (!env.GIT_COMMITTER_EMAIL && !email) env.GIT_COMMITTER_EMAIL = "hunch-memory@localhost";
  return env;
}
function takeIdentityOf(repoRoot, commit, env) {
  let name = "", email = "";
  try {
    [name = "", email = ""] = execFileSync2("git", ["-C", repoRoot, "show", "-s", "--no-show-signature", "--format=%cn%x00%ce", "--end-of-options", commit], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: 2e3
    }).trim().split("\0");
  } catch {
    return;
  }
  if (!name || !email) return;
  env.GIT_AUTHOR_NAME ||= name;
  env.GIT_AUTHOR_EMAIL ||= email;
  env.GIT_COMMITTER_NAME ||= name;
  env.GIT_COMMITTER_EMAIL ||= email;
}
function git(args, cwd, maxBuffer = 64 * 1024 * 1024) {
  return execFileSync2("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer,
    env: initiatorChildEnv(),
    stdio: ["ignore", "pipe", "ignore"]
  }).trim();
}
function gitSafe(args, cwd, maxBuffer) {
  try {
    return git(args, cwd, maxBuffer);
  } catch {
    return "";
  }
}
function gitOutputOrNull(args, cwd, maxBuffer = 64 * 1024 * 1024) {
  try {
    return execFileSync2("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer,
      env: initiatorChildEnv(),
      stdio: ["ignore", "pipe", "ignore"]
    });
  } catch {
    return null;
  }
}
function nulPaths(out) {
  return out ? out.split("\0").filter(Boolean) : [];
}
function gitSafeWithoutReplacements(args, cwd, maxBuffer = 64 * 1024 * 1024) {
  try {
    return execFileSync2("git", args, {
      cwd,
      encoding: "utf8",
      env: { ...foreignRepoEnv(process.env), GIT_NO_REPLACE_OBJECTS: "1" },
      maxBuffer,
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
  } catch {
    return "";
  }
}
function gitRawSafe(args, cwd, maxBuffer = 64 * 1024 * 1024) {
  try {
    return execFileSync2("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer,
      stdio: ["ignore", "pipe", "ignore"]
    });
  } catch {
    return null;
  }
}
function gitSafeIsolated(args, cwd, maxBuffer = 64 * 1024 * 1024) {
  return (gitRawSafeIsolated(args, cwd, maxBuffer) ?? "").trim();
}
var proofAnswers = null;
function gitRawSafeIsolated(args, cwd, maxBuffer = 64 * 1024 * 1024) {
  if (!proofAnswers) return askGitIsolated(args, cwd, maxBuffer);
  const key = [cwd, ...args].join("\0");
  if (!proofAnswers.has(key)) proofAnswers.set(key, askGitIsolated(args, cwd, maxBuffer));
  return proofAnswers.get(key);
}
function askGitIsolated(args, cwd, maxBuffer) {
  try {
    return execFileSync2("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer,
      stdio: ["ignore", "pipe", "ignore"],
      env: foreignRepoEnv(process.env)
    });
  } catch {
    return null;
  }
}
function headShaWithEnv(cwd, env) {
  return gitSafeWithEnv(["rev-parse", "HEAD"], cwd, env);
}
function gitSafeWithEnv(args, cwd, env) {
  try {
    return execFileSync2("git", ["-C", cwd, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: pullLocalGitTimeoutMs()
    }).trim();
  } catch (error) {
    notePullGitError(error);
    return "";
  }
}
function isGitRepo(cwd) {
  return gitSafe(["rev-parse", "--is-inside-work-tree"], cwd) === "true";
}
function gitWorktreeRoot(cwd) {
  const top = gitSafeIsolated(["rev-parse", "--show-toplevel"], cwd);
  return top ? samePlace(top) : null;
}
function isGitRepoRoot(cwd) {
  const raw = gitSafeIsolated(["rev-parse", "--show-toplevel"], cwd);
  return !!raw && sameFilesystemEntry(raw, cwd);
}
function gitNullDevice() {
  return process.platform === "win32" ? "NUL" : devNull;
}
var STALE_INDEX_LOCK_MS = 3e4;
function clearStrandedIndexLock(repoDir, env, sinceMs, error) {
  const killed = error?.code === "ETIMEDOUT" || !!error?.signal;
  try {
    const rel = execFileSync2("git", ["-C", repoDir, "rev-parse", "--git-path", "index.lock"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: 5e3
    }).trim();
    const lockPath = isAbsolute3(rel) ? rel : join4(repoDir, rel);
    const mtimeMs = statSync2(lockPath).mtimeMs;
    const stranded = killed ? mtimeMs >= sinceMs : mtimeMs <= Date.now() - STALE_INDEX_LOCK_MS;
    if (!stranded) return false;
    rmSync(lockPath, { force: true });
    console.error(`hunch: removed a stranded index.lock at "${repoDir}" (${killed ? "this git operation timed out" : "left by an earlier interrupted git"}); retrying.`);
    return true;
  } catch {
    return false;
  }
}
var lastPullGitError;
function notePullGitError(error) {
  lastPullGitError = error;
}
function redactUrlUserinfo(text) {
  return text.replace(/:\/\/[^\s/@'"]+@/g, "://***@");
}
function pullFailureDetail(step, error) {
  const detail = { step };
  if (!error || typeof error !== "object") return detail;
  const err = error;
  if (typeof err.code === "string" && err.code) detail.code = err.code;
  else if (typeof err.signal === "string" && err.signal) detail.code = err.signal;
  else if (typeof err.status === "number") detail.code = `exit ${err.status}`;
  const stderr = (typeof err.stderr === "string" ? err.stderr : Buffer.isBuffer(err.stderr) ? err.stderr.toString("utf8") : "").trim();
  if (stderr) detail.stderr = redactUrlUserinfo(stderr).slice(-400);
  return detail;
}
function describePullFailure(detail) {
  if (!detail) return "";
  const firstLine = detail.stderr?.split(/\r?\n/).find((line) => line.trim())?.trim();
  return [`step: ${detail.step}`, detail.code, firstLine].filter(Boolean).join(", ");
}
function pullGitTimeoutOverride() {
  const raw = process.env.HUNCH_PULL_GIT_TIMEOUT_MS?.trim();
  if (!raw || !/^\d+$/.test(raw)) return void 0;
  const value = Number(raw);
  return value > 0 ? Math.min(6e5, value) : void 0;
}
function pullRemoteTimeoutMs(callerMs) {
  return callerMs ?? pullGitTimeoutOverride() ?? DEFAULT_READ_REMOTE_TIMEOUT_MS;
}
function pullLocalGitTimeoutMs() {
  const override = pullGitTimeoutOverride();
  return override === void 0 ? 2e3 : Math.max(2e3, Math.round(override / 2.5));
}
function sameFilesystemEntry(left, right) {
  try {
    const leftStat = statSync2(left, { bigint: true });
    const rightStat = statSync2(right, { bigint: true });
    if (leftStat.ino !== 0n && rightStat.ino !== 0n) {
      return leftStat.dev === rightStat.dev && leftStat.ino === rightStat.ino;
    }
  } catch {
  }
  return samePlace(left) === samePlace(right);
}
function sameGitRepository(left, right) {
  if (sameFilesystemEntry(left, right)) return true;
  const common = (cwd) => {
    const value = gitSafeIsolated(["rev-parse", "--git-common-dir"], cwd);
    return value ? isAbsolute3(value) ? value : resolve3(cwd, value) : "";
  };
  const leftCommon = common(left);
  const rightCommon = common(right);
  return !!leftCommon && !!rightCommon && sameFilesystemEntry(leftCommon, rightCommon);
}
function remoteIdentity(raw, cwd, purpose = "route") {
  const value = raw.trim();
  if (!value) return "";
  const trimRepoSuffix = (path) => path.replace(/[\\/]+$/, "").replace(/\.git$/i, "");
  const normalizeLocalPath = (path) => samePlace(path).replace(/[\\/]+$/, "");
  const normalizeNetworkPath = (host, path) => {
    const normalized = trimRepoSuffix(path).replace(/^\/+/, "");
    return host === "github.com" || host === "www.github.com" ? normalized.toLowerCase() : normalized;
  };
  const azureDevOpsIdentity = (host, path) => {
    const segments = trimRepoSuffix(path).replace(/^\/+/, "").split("/");
    let coordinates = null;
    if (host === "dev.azure.com" && segments.length === 4 && segments[2].toLowerCase() === "_git") {
      coordinates = [segments[0], segments[1], segments[3]];
    } else if ((host === "ssh.dev.azure.com" || host === "vs-ssh.visualstudio.com") && segments.length === 4 && segments[0].toLowerCase() === "v3") {
      coordinates = [segments[1], segments[2], segments[3]];
    } else {
      const legacyHost = host.match(/^([^.]+)\.visualstudio\.com$/);
      if (legacyHost && segments.length === 3 && segments[1].toLowerCase() === "_git") {
        coordinates = [legacyHost[1], segments[0], segments[2]];
      }
    }
    if (!coordinates?.every(Boolean)) return null;
    return `provider:azure-devops:${coordinates.map((part) => part.toLowerCase()).join("/")}`;
  };
  const networkIdentity = (host, path, pathCaseHost = host, username = "", transport = "ssh") => {
    const provider = azureDevOpsIdentity(host, path);
    if (provider) return provider;
    if (host === "github.com" || host === "www.github.com") {
      return `provider:github:${normalizeNetworkPath("github.com", path)}`;
    }
    const account = purpose === "route" && username ? `${username}@` : "";
    const route = ["ssh", "git+ssh", "ssh+git"].includes(transport) ? "ssh" : transport;
    const normalizedPath = normalizeNetworkPath(pathCaseHost, path);
    return `net:${purpose === "route" ? route : "any"}://${account}${host}/${purpose === "publication" ? normalizedPath.toLowerCase() : normalizedPath}`;
  };
  try {
    if (value.startsWith("file://")) return `file:${normalizeLocalPath(fileURLToPath(value))}`;
  } catch {
  }
  if (isAbsolute3(value) || value.startsWith("./") || value.startsWith("../")) {
    return `file:${normalizeLocalPath(resolve3(cwd, value))}`;
  }
  const scp = value.match(/^(?:([^@/]+)@)?([^:/]+):(.+)$/);
  if (scp && !value.includes("://")) {
    const rawHost = scp[2].toLowerCase().replace(/\.$/, "");
    const host = rawHost === "www.github.com" ? "github.com" : rawHost;
    return networkIdentity(host, scp[3], host, scp[1] ?? "", "ssh");
  }
  if (!value.includes("://")) return `file:${normalizeLocalPath(resolve3(cwd, value))}`;
  try {
    const url = new URL(value);
    const rawHostname = url.hostname.toLowerCase().replace(/\.$/, "");
    const protocol = url.protocol.toLowerCase();
    const githubSsh443 = rawHostname === "ssh.github.com" && ["ssh:", "git+ssh:", "ssh+git:"].includes(protocol) && url.port === "443";
    const hostname = rawHostname === "www.github.com" || githubSsh443 ? "github.com" : rawHostname;
    const defaults2 = { "ssh:": "22", "git+ssh:": "22", "ssh+git:": "22", "https:": "443", "http:": "80", "git:": "9418" };
    const port = !githubSsh443 && url.port && url.port !== defaults2[protocol] ? `:${url.port}` : "";
    const host = `${hostname}${port}`;
    return networkIdentity(
      host,
      decodeURIComponent(url.pathname),
      hostname,
      decodeURIComponent(url.username),
      protocol.replace(/:$/, "")
    );
  } catch {
    return `literal:${trimRepoSuffix(value)}`;
  }
}
function canonicalRemoteRepositoryIdentity(raw, cwd) {
  return remoteIdentity(raw, cwd, "publication");
}
function localRemotePath(raw, cwd) {
  const value = raw.trim();
  if (!value) return null;
  try {
    if (value.startsWith("file://")) return samePlace(fileURLToPath(value));
  } catch {
    return null;
  }
  if (isAbsolute3(value) || value.startsWith("./") || value.startsWith("../")) {
    return samePlace(resolve3(cwd, value));
  }
  const scp = value.match(/^(?:[^@/]+@)?[^:/]+:.+$/);
  if (!value.includes("://") && !scp) return samePlace(resolve3(cwd, value));
  return null;
}
var rootsOfHead = /* @__PURE__ */ new Map();
function rootCommits(cwd, head) {
  const key = `${cwd}\0${head}`;
  let roots = rootsOfHead.get(key);
  if (!roots) {
    roots = gitSafeIsolated(["rev-list", "--max-parents=0", head], cwd).split(/\r?\n/).filter((oid) => /^[0-9a-f]{40,64}$/i.test(oid));
    if (roots.length) rootsOfHead.set(key, roots);
  }
  return roots;
}
function repositoriesShareCommitObjects(left, right) {
  const leftHead = gitSafeIsolated(["rev-parse", "--verify", "HEAD^{commit}"], left);
  const rightHead = gitSafeIsolated(["rev-parse", "--verify", "HEAD^{commit}"], right);
  if (!leftHead || !rightHead) return false;
  const hasOneOf = (cwd, oids) => !!gitRawSafeIsolated(["rev-list", "--no-walk", "--ignore-missing", ...oids.slice(0, 500), "--"], cwd)?.trim();
  return hasOneOf(right, [leftHead, ...rootCommits(left, leftHead)]) || hasOneOf(left, [rightHead, ...rootCommits(right, rightHead)]);
}
function localRemoteTargets(cwd) {
  const out = gitRawSafeIsolated(["remote", "-v"], cwd) ?? "";
  const targets = /* @__PURE__ */ new Set();
  for (const line of out.split("\n")) {
    const match = line.match(/^[^\t]+\t(.+) \((?:fetch|push)\)$/);
    if (!match) continue;
    const target = localRemotePath(match[1], cwd);
    if (target) targets.add(target);
  }
  return [...targets];
}
function repositoryTargetMatches(target, repoRoot) {
  return sameGitRepository(target, repoRoot) || repositoriesShareCommitObjects(target, repoRoot);
}
function canonicalRemoteUrl(raw, cwd) {
  const value = raw.trim();
  if (!value) return "";
  try {
    if (value.startsWith("file://")) return samePlace(fileURLToPath(value));
  } catch {
  }
  if (isAbsolute3(value)) return samePlace(value);
  const scp = value.match(/^(?:[^@/]+@)?[^:/]+:.+$/);
  if (!value.includes("://") && !scp) return samePlace(resolve3(cwd, value));
  return value;
}
function sameRemoteUrl(left, leftCwd, right, rightCwd) {
  const leftIdentity = remoteIdentity(left, leftCwd, "route");
  return !!leftIdentity && leftIdentity === remoteIdentity(right, rightCwd, "route");
}
function gitRemoteIdentities(cwd, direction = "any") {
  const out = gitRawSafeIsolated(["remote", "-v"], cwd) ?? "";
  const identities = /* @__PURE__ */ new Set();
  for (const line of out.split("\n")) {
    const match = line.match(/^[^\t]+\t(.+) \((fetch|push)\)$/);
    if (!match) continue;
    if (direction !== "any" && match[2] !== direction) continue;
    const identity = remoteIdentity(match[1], cwd, "publication");
    if (identity) identities.add(identity);
  }
  return identities;
}
function sameGitPublication(left, right) {
  if (proofAnswers) return provesSamePublication(left, right);
  proofAnswers = /* @__PURE__ */ new Map();
  try {
    return provesSamePublication(left, right);
  } finally {
    proofAnswers = null;
  }
}
function provesSamePublication(left, right) {
  if (sameGitRepository(left, right)) return true;
  if (repositoriesShareCommitObjects(left, right)) return true;
  for (const target of localRemoteTargets(left)) if (repositoryTargetMatches(target, right)) return true;
  for (const target of localRemoteTargets(right)) if (repositoryTargetMatches(target, left)) return true;
  const leftRemotes = gitRemoteIdentities(left);
  if (!leftRemotes.size) return false;
  for (const remote of gitRemoteIdentities(right)) if (leftRemotes.has(remote)) return true;
  return false;
}
function repositoryUsesRemote(repoRoot, remoteUrl, remoteCwd = repoRoot) {
  const localTarget = localRemotePath(remoteUrl, remoteCwd);
  if (localTarget && repositoryTargetMatches(localTarget, repoRoot)) return true;
  const requested = remoteIdentity(remoteUrl, remoteCwd, "publication");
  return !!requested && gitRemoteIdentities(repoRoot).has(requested);
}
function mainWorktreeRoot(root) {
  const common = gitCommonDir(root);
  if (!common) return root;
  const abs = resolve3(root, common);
  return basename(abs) === ".git" ? dirname3(abs) : root;
}
function stableRepositoryName(root) {
  const fetchRemote = [...gitRemoteIdentities(root, "fetch")].sort()[0];
  if (fetchRemote) {
    const digest = createHash2("sha256").update(fetchRemote, "utf8").digest("hex");
    return `git-remote:sha256:${digest}`;
  }
  const shallow = gitSafeIsolated(["rev-parse", "--is-shallow-repository"], root) === "true";
  if (shallow) return basename(mainWorktreeRoot(root));
  const roots = gitSafeWithoutReplacements(["rev-list", "--max-parents=0", "HEAD"], root).split(/\s+/).filter(Boolean).sort();
  if (roots.length) return `git:${roots.join("+")}`;
  return basename(mainWorktreeRoot(root));
}
function probeMemoryRepo(hunchDir, options = {}) {
  const args = [
    "-C",
    hunchDir,
    "rev-parse",
    "--show-prefix",
    "--absolute-git-dir",
    "--is-shallow-repository",
    "--path-format=absolute",
    "--git-common-dir"
  ];
  let out;
  try {
    out = execFileSync2("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env: options.env ?? foreignRepoEnv(process.env),
      timeout: commitGitTimeoutMs()
    });
  } catch {
    return null;
  }
  const lines = out.split("\n");
  const [prefix = "", gitDir = "", shallow = "", commonDir = ""] = lines;
  if (lines.length < 5) return null;
  if (!isAbsolute3(gitDir) || !isAbsolute3(commonDir) || shallow !== "true" && shallow !== "false") return null;
  if ([prefix, gitDir, commonDir].some((value) => value.includes("\r"))) return null;
  return { dir: hunchDir, prefix, gitDir, commonDir, shallow };
}
function lazyMemoryRepoProbe(hunchDir, options = {}) {
  let probed;
  return () => (probed ??= { value: probeMemoryRepo(hunchDir, options) }).value;
}
function probeCovers(probe, cwd) {
  if (!probe || probe.prefix === "" || resolve3(dirname3(probe.dir)) !== resolve3(cwd)) return false;
  try {
    if (lstatSync2(probe.dir).isSymbolicLink()) return false;
    return realpathSync2(probe.dir) === join4(realpathSync2(cwd), basename(resolve3(probe.dir)));
  } catch {
    return false;
  }
}
var CONFIG_NEUTRAL_GIT_ENV = /* @__PURE__ */ new Set(["GIT_EDITOR", "GIT_PAGER", "GIT_TERMINAL_PROMPT", "GIT_OPTIONAL_LOCKS", "GIT_ASKPASS", "GIT_SSH", "GIT_SSH_COMMAND", "GIT_MERGE_AUTOEDIT"]);
function sharedUserConfig(hunchDir, probe, facts) {
  const shared = facts?.userConfig;
  if (!shared || !probeCovers(probe, shared.cwd) || resolve3(probe.dir) !== resolve3(hunchDir)) return null;
  if (Object.keys(process.env).some((key) => key.toUpperCase().startsWith("GIT_") && !CONFIG_NEUTRAL_GIT_ENV.has(key.toUpperCase()))) return null;
  return shared.listedZ;
}
function observeGit(observer, event) {
  try {
    observer?.(event);
  } catch {
  }
}
var CAPTURE_REMOTE_TIMEOUT_MS = 15e3;
var BRANCH_PUSH_TIMEOUT_MS = 3e5;
var DEFAULT_READ_REMOTE_TIMEOUT_MS = 5e3;
var CAPTURE_LOCK_HANDOFF_MS = 12e4;
var COMMIT_GIT_TIMEOUT_MS = 6e4;
var SLOW_FLUSH_MS = 5e3;
var OVERLAY_PROBE_BUDGET_MS = 1e4;
function commitGitTimeoutMs() {
  const raw = Number(process.env.HUNCH_COMMIT_GIT_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : COMMIT_GIT_TIMEOUT_MS;
}
function unsafeOverlayPublication(hunchDir, protectedRepoRoot) {
  let currentOverlayRoot = dirname3(resolve3(hunchDir));
  try {
    currentOverlayRoot = dirname3(realpathSync2(hunchDir));
  } catch {
    return true;
  }
  const standalone = isGitRepoRoot(currentOverlayRoot);
  const overlapsCode = standalone ? sameGitPublication(currentOverlayRoot, protectedRepoRoot) : null;
  const unsafe = !standalone || overlapsCode === true;
  if (unsafe && process.env.HUNCH_TEAM_CLONE_DEBUG === "1") {
    process.stderr.write(
      `[hunch-team-boundary] standalone=${standalone} overlaps_code=${overlapsCode ?? "unchecked"}
`
    );
  }
  return unsafe;
}
var CODE_HEAD_SEARCH_DEPTH = 200;
function codeLinkTrailers(hunchDir, env, probe) {
  const read = (args, cwd = hunchDir) => {
    try {
      return execFileSync2("git", ["--no-replace-objects", "-C", cwd, ...args], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        env,
        timeout: commitGitTimeoutMs(),
        maxBuffer: 64 * 1024 * 1024
      }).trim();
    } catch {
      return "";
    }
  };
  const isSha = (value) => /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);
  const lines = [];
  const ref = read(["symbolic-ref", "--quiet", "HEAD"]);
  const branch = ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : "";
  if (branch && !/\s/.test(branch)) lines.push(`Hunch-Code-Branch: ${branch}`);
  const [shallow = "", prefix = ""] = (probe ? parentLayout(hunchDir, probe) : null) ?? read(["rev-parse", "--is-shallow-repository", "--show-prefix"], dirname3(hunchDir)).split("\n");
  const memoryDir = `${prefix}${basename(resolve3(hunchDir))}/`;
  const isMemoryFile = (file) => !file || file.startsWith(memoryDir) || file.startsWith(prefix) && HUNCH_MANAGED_FILES.has(file.slice(prefix.length));
  const head = codeHeadOf(
    (skip, count, from) => read([
      "-c",
      "log.showSignature=false",
      "-c",
      "core.quotePath=false",
      "log",
      "--first-parent",
      "--no-color",
      "--name-only",
      `--max-count=${count}`,
      ...skip ? [`--skip=${skip}`] : [],
      "--format=%x1e%H%x1f%P%x1f%(trailers:key=Hunch-Code-Head,valueonly,separator=%x20)%x1f%s",
      from,
      "--"
    ]),
    isMemoryFile,
    shallow === "true"
  );
  if (head) lines.push(`Hunch-Code-Head: ${head}`);
  return lines.join("\n");
}
var CODE_HEAD_FIRST_WINDOW = 16;
function codeHeadOf(log, isMemoryFile, shallow) {
  const isSha = (value) => /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);
  let walked = 0;
  let from = "HEAD";
  let skip = 0;
  while (walked < CODE_HEAD_SEARCH_DEPTH) {
    const count = walked === 0 ? Math.min(CODE_HEAD_FIRST_WINDOW, CODE_HEAD_SEARCH_DEPTH) : CODE_HEAD_SEARCH_DEPTH - walked;
    const entries = log(skip, count, from).split("").slice(1);
    let last = "";
    for (const entry of entries) {
      const [header = "", ...files] = entry.split("\n");
      const [sha = "", parents = "", linked = "", ...subject] = header.split("");
      if (!isSha(sha)) return "";
      const memoryCommit = linked !== "" || HUNCH_COMMIT_SUBJECT.test(subject.join(""));
      if (memoryCommit && !parents && shallow) return "";
      if (memoryCommit && files.every(isMemoryFile)) {
        last = sha;
        continue;
      }
      return sha;
    }
    if (entries.length < count || !last) return "";
    walked += count;
    from = last;
    skip = 1;
  }
  return "";
}
function parentLayout(hunchDir, probe) {
  try {
    if (!probe.prefix.endsWith("/") || resolve3(probe.dir) !== resolve3(hunchDir) || lstatSync2(hunchDir).isSymbolicLink()) return null;
    const parts = probe.prefix.slice(0, -1).split("/");
    if (parts.pop() !== basename(resolve3(hunchDir))) return null;
    return [probe.shallow, parts.length ? `${parts.join("/")}/` : ""];
  } catch {
    return null;
  }
}
function memoryCommitMessageArgs(message, trailers) {
  if (!trailers) return ["-m", message];
  const body = message.replace(/\s+$/, "");
  const paragraphs = body.split(/\n\s*\n/);
  const last = paragraphs.length > 1 ? paragraphs[paragraphs.length - 1].split("\n") : [];
  return last.length && /^[A-Za-z0-9-]+:\s*\S/.test(last[0]) && last.every((line) => /^[A-Za-z0-9-]+:\s*\S/.test(line) || /^\s+\S/.test(line)) ? ["-m", `${body}
${trailers}`] : ["-m", message, "-m", trailers];
}
var afterHoldBackDecisionForTests = null;
var afterStateCommitForTests = null;
function copiedWorktreeOwner(dir) {
  try {
    for (let at = resolve3(dir); ; at = dirname3(at)) {
      const dotGit = join4(at, ".git");
      if (existsSync4(dotGit)) {
        if (!lstatSync2(dotGit).isFile()) return "";
        const named = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync3(dotGit, "utf8"))?.[1];
        if (!named) return "";
        const gitdir = resolve3(at, named);
        if (basename(dirname3(gitdir)) !== "worktrees") return "";
        const owner = resolve3(gitdir, readFileSync3(join4(gitdir, "gitdir"), "utf8").trim());
        return existsSync4(owner) && !sameFilesystemEntry(owner, dotGit) ? dirname3(owner) : "";
      }
      if (dirname3(at) === at) return "";
    }
  } catch {
    return "";
  }
}
function commitAndPushHunch(hunchDir, message, opts) {
  const holdBack = opts && opts.push === false && opts.holdBack && Object.keys(opts.holdBack.entries).length ? opts.holdBack : null;
  if (!holdBack) return commitHunchMemory(hunchDir, message, opts, null);
  let reported = false;
  const report = (still) => {
    if (reported) return;
    reported = true;
    try {
      holdBack.onResult(still);
    } catch {
    }
  };
  try {
    return commitHunchMemory(hunchDir, message, opts, { entries: holdBack.entries, onResult: report, groundingIfNoneHeld: holdBack.groundingIfNoneHeld });
  } finally {
    report(Object.keys(holdBack.entries));
  }
}
function commitHunchMemory(hunchDir, message, opts, holdBack) {
  if (!opts) {
    console.error(`hunch: refusing to auto-commit memory at "${hunchDir}" \u2014 the protected repository identity was not provided. Nothing was staged, committed, or pushed.`);
    return null;
  }
  if (opts.push !== false) {
    if (memoryWriteRefusal(join4(hunchDir, "decisions", "x.json"))) return null;
    if (unsafeOverlayPublication(hunchDir, opts.protectedRepoRoot)) {
      console.error(`hunch: refusing to auto-commit private memory at "${hunchDir}" \u2014 it is not a standalone Git repository distinct from the protected code repository. Nothing was staged, committed, or pushed. (Run \`hunch private\` or \`hunch shared --repo <url>\` to create a dedicated overlay repository.)`);
      return null;
    }
  }
  const owner = copiedWorktreeOwner(hunchDir);
  if (owner) {
    console.error(`hunch: this folder is a copy of the worktree at ${owner}, and both share one HEAD, so a commit here would land there. Nothing was committed. Make a real worktree instead: hunch worktree`);
    return null;
  }
  const lock = join4(hunchDir, ".hunch-commit.lock");
  const firstLockAttempt = acquireCommitLock(lock);
  if (firstLockAttempt.state !== "acquired" && !waitForCommitLockHandoff(lock, firstLockAttempt, CAPTURE_LOCK_HANDOFF_MS)) return null;
  try {
    const env = foreignRepoEnv({
      ...process.env,
      HUNCH_SYNC: "1",
      GIT_TERMINAL_PROMPT: "0",
      GIT_MERGE_AUTOEDIT: "no",
      GIT_ATTR_NOSYSTEM: "1"
    });
    const probe = opts.facts?.probe ?? lazyMemoryRepoProbe(hunchDir, { env });
    const run = (args) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        const startedAt = Date.now();
        try {
          execFileSync2("git", ["-C", hunchDir, "-c", "gc.auto=0", ...args], { stdio: "ignore", env, timeout: commitGitTimeoutMs() });
          const took = Date.now() - startedAt;
          if (took > SLOW_FLUSH_MS) console.error(`hunch: git ${args.find((a) => !a.startsWith("-") && a !== "core.autocrlf=false") ?? args[0]} in "${hunchDir}" took ${took} ms`);
          return true;
        } catch (error) {
          if (error.signal === "SIGTERM" || error.code === "ETIMEDOUT") {
            console.error(`hunch: git ${args.find((a) => !a.startsWith("-")) ?? args[0]} in "${hunchDir}" exceeded ${commitGitTimeoutMs()} ms and was stopped; the write stays local until the next flush`);
            return false;
          }
          if (!clearStrandedIndexLock(hunchDir, env, startedAt, error)) return false;
        }
      }
      return false;
    };
    const configStays = opts.push === false && leavesConfigOut(hunchDir);
    let preStaged = /* @__PURE__ */ new Set();
    if (opts.push !== false) {
      if (!overlayAttributeSourcesAreSafe(hunchDir, env)) {
        console.error(`hunch: refusing to auto-commit private memory at "${hunchDir}" \u2014 an unsafe Git attributes source could transform memory bytes. Nothing was staged, committed, or pushed.`);
        return null;
      }
      const paths = committableOverlayJsonPaths(hunchDir);
      if (!paths) return null;
      const toAdd = changedOverlayPaths(hunchDir, env, paths) ?? paths;
      for (let index = 0; index < toAdd.length; index += 128) {
        if (!run(["-c", `core.attributesFile=${gitNullDevice()}`, "-c", "core.autocrlf=false", "add", "-f", "--", ...toAdd.slice(index, index + 128)])) {
          run(["reset", "-q", "--", "."]);
          return null;
        }
      }
    } else {
      if (holdBack) {
        try {
          const pre = execFileSync2(
            "git",
            [
              "-C",
              hunchDir,
              "-c",
              "gc.auto=0",
              "-c",
              "core.quotePath=false",
              "ls-files",
              "--",
              "."
            ],
            { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env, timeout: commitGitTimeoutMs() }
          );
          preStaged = new Set(pre.split("\n").map((line) => line.trim().replace(/\\/g, "/")).filter(Boolean));
        } catch {
          preStaged = null;
        }
      }
      run(["add", "--", ".", ...configStays ? [":(exclude)config.json"] : []]);
    }
    if (opts.push !== false && !run([
      "-c",
      `core.attributesFile=${gitNullDevice()}`,
      "-c",
      "core.autocrlf=false",
      "add",
      "-u",
      "--",
      "."
    ])) {
      run(["reset", "-q", "--", "."]);
      return null;
    }
    const staged = stagedMemoryPaths(hunchDir, env, opts.push !== false, probe());
    if (staged === null) {
      try {
        execFileSync2("git", ["-C", hunchDir, "reset", "-q", "--", "."], { stdio: "ignore", env, timeout: commitGitTimeoutMs() });
      } catch {
      }
      if (opts.push !== false) {
        console.error(`hunch: refusing to auto-commit memory at "${hunchDir}" \u2014 the staged change includes an unsafe deletion or non-memory file, so this is not a clean overlay repo. Nothing was committed or pushed. (Use \`hunch shared --repo <url>\` so the overlay is its OWN git repo.)`);
      }
      return null;
    }
    if (staged.derived.length) run(["reset", "-q", "--", ...staged.derived]);
    const broken = staged.memory.filter((path) => unreadableRecordFile(join4(hunchDir, path)));
    for (let index = 0; index < broken.length; index += 128) run(["reset", "-q", "--", ...broken.slice(index, index + 128)]);
    let memoryPaths = staged.memory.filter((path) => !broken.includes(path) && !(configStays && path === "config.json"));
    if (memoryPaths.length === 0) return null;
    let heldBack = [];
    let heldIds = [];
    const alsoStage = [...opts.alsoStage ?? []];
    if (holdBack) {
      const decision = preStaged ? holdBackCandidates(hunchDir, env, memoryPaths, holdBack.entries, preStaged) : { paths: [], ids: [] };
      heldBack = decision.paths;
      heldIds = decision.ids;
      if (heldBack.length) {
        let unstaged = true;
        for (let index = 0; index < heldBack.length && unstaged; index += 128) unstaged = run(["reset", "-q", "--", ...heldBack.slice(index, index + 128)]);
        if (!unstaged) {
          for (let index = 0; index < heldBack.length; index += 128) run(["add", "--", ...heldBack.slice(index, index + 128)]);
          heldBack = [];
          heldIds = [];
        }
      }
      if (heldBack.length === 0) {
        holdBack.onResult([]);
        if (holdBack.groundingIfNoneHeld) {
          try {
            alsoStage.push(...holdBack.groundingIfNoneHeld());
          } catch {
          }
        }
      } else {
        const held = new Set(heldBack);
        const rest = memoryPaths.filter((path) => !held.has(path));
        if (rest.length === 0) {
          holdBack.onResult(heldBack);
          return null;
        }
        memoryPaths = rest;
        afterHoldBackDecisionForTests?.();
      }
    }
    const addArgs = (files) => opts.push === false ? ["add", "--", ...files] : ["-c", `core.attributesFile=${gitNullDevice()}`, "add", "--", ...files];
    if (alsoStage.length > 1 ? !run(addArgs(alsoStage)) : alsoStage.length === 1) {
      for (const file of alsoStage) run(addArgs([file]));
    }
    let committed = false;
    const hooksDir2 = disabledHooksDir(hunchDir, probe());
    if (!hooksDir2) return null;
    const commitPaths = [...memoryPaths, ...alsoStage];
    const trailers = opts.push === false ? codeLinkTrailers(hunchDir, env, probe()) : "";
    if (opts.push === false && opts.identityOf) takeIdentityOf(hunchDir, opts.identityOf, env);
    applyMachineIdentity(hunchDir, env, sharedUserConfig(hunchDir, probe(), opts.facts));
    const parentSha = holdBack && heldBack.length ? headShaWithEnv(hunchDir, env) : "";
    let stateSha = "";
    for (let attempt = 0; attempt < 2 && !committed; attempt++) {
      const commitStartedAt = Date.now();
      try {
        execFileSync2("git", [
          "-C",
          hunchDir,
          "-c",
          `core.hooksPath=${hooksDir2}`,
          ...opts.push === false ? [] : ["-c", `core.attributesFile=${gitNullDevice()}`],
          // Byte-exact .hunch JSON needs autocrlf off, but `commit --only` re-adds every path under
          // the commit's config: with grounding docs in the commit the repo's EOL settings win
          // (hunch's own JSON is LF, which autocrlf never rewrites on add).
          ...alsoStage.length > 0 ? [] : ["-c", "core.autocrlf=false"],
          "-c",
          "commit.gpgsign=false",
          "-c",
          "gc.auto=0",
          "commit",
          "--no-gpg-sign",
          "--only",
          ...memoryCommitMessageArgs(message, trailers),
          "--",
          ...commitPaths
        ], { stdio: "ignore", env, timeout: commitGitTimeoutMs() });
        committed = true;
        if (parentSha) stateSha = headShaWithEnv(hunchDir, env);
      } catch (error) {
        if (!clearStrandedIndexLock(hunchDir, env, commitStartedAt, error)) break;
      }
    }
    if (!committed) return null;
    if (holdBack && heldBack.length) {
      afterStateCommitForTests?.();
      if (headNamesNone(hunchDir, env, heldIds)) holdBack.onResult(heldBack);
      else {
        let grounding = [];
        if (holdBack.groundingIfNoneHeld) {
          try {
            grounding = holdBack.groundingIfNoneHeld();
          } catch {
          }
        }
        grounding = grounding.filter((file) => run(["ls-files", "--error-unmatch", "--", file]));
        const carry = [...heldBack, ...grounding];
        if (foldIntoCommit(hunchDir, env, hooksDir2, parentSha, stateSha, carry, message, trailers, grounding.length > 0)) holdBack.onResult([]);
        else {
          const followUp = (paths) => {
            let added = true;
            for (let index = 0; index < paths.length && added; index += 128) added = run(addArgs(paths.slice(index, index + 128)));
            if (!added) return false;
            try {
              execFileSync2("git", [
                "-C",
                hunchDir,
                "-c",
                `core.hooksPath=${hooksDir2}`,
                ...grounding.length > 0 ? [] : ["-c", "core.autocrlf=false"],
                "-c",
                "commit.gpgsign=false",
                "-c",
                "gc.auto=0",
                "commit",
                "--no-gpg-sign",
                "--only",
                ...memoryCommitMessageArgs(`${message}

(carries held records the commit above references)`, trailers),
                "--",
                ...paths
              ], { stdio: "ignore", env, timeout: commitGitTimeoutMs() });
              return true;
            } catch {
              return false;
            }
          };
          const unstageDocs = () => {
            for (let index = 0; index < grounding.length; index += 128) run(["reset", "-q", "--", ...grounding.slice(index, index + 128)]);
          };
          let carried = followUp(carry);
          if (!carried && grounding.length > 0) {
            unstageDocs();
            carried = followUp(heldBack);
            unstageDocs();
          }
          if (!carried) console.error(`hunch: held records the state commit in "${hunchDir}" references could not be committed with it; the next flush sweeps them`);
          holdBack.onResult([]);
        }
      }
    }
    if (opts.observe) {
      const commitSha = headShaWithEnv(hunchDir, env);
      if (/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commitSha)) observeGit(opts.observe, { kind: "committed", commitSha });
    }
    if (opts.push !== false) {
      if (unsafeOverlayPublication(hunchDir, opts.protectedRepoRoot)) {
        console.error(`hunch: private memory was committed locally, but the overlay publication boundary changed before sync. Nothing was pulled or pushed.`);
        return "committed";
      }
      if (!contractReady(opts.remote) || mergeRemote(hunchDir, env, CAPTURE_REMOTE_TIMEOUT_MS, opts.remote) === "failed") return "committed";
      if (pushAgainWhenBeaten(hunchDir, env, opts.protectedRepoRoot, CAPTURE_REMOTE_TIMEOUT_MS, opts.remote, opts.observe)) return "pushed";
    }
    return "committed";
  } finally {
    try {
      removeLockDir(lock);
    } catch {
    }
  }
}
var MAX_HELD_BACK_IDS = 1e3;
function holdBackCandidates(hunchDir, env, memoryPaths, entries, preStaged) {
  const none = { paths: [], ids: [] };
  try {
    if (memoryPaths.includes("manifest.json")) return none;
    const out = execFileSync2(
      "git",
      [
        "-C",
        hunchDir,
        "-c",
        "gc.auto=0",
        "-c",
        "core.quotePath=false",
        "diff",
        "--cached",
        "--name-status",
        "--no-renames",
        "--relative",
        "HEAD",
        "--",
        "."
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env, timeout: commitGitTimeoutMs() }
    );
    const added = new Set(out.split("\n").map((line) => line.split("	")).filter((parts) => parts[0]?.trim() === "A").map((parts) => (parts[parts.length - 1] ?? "").trim().replace(/\\/g, "/")));
    const staged = new Set(memoryPaths);
    const candidates = [];
    const ids = [];
    for (const [raw, hash] of Object.entries(entries)) {
      const path = raw.replace(/\\/g, "/");
      if (!staged.has(path) || !added.has(path) || preStaged.has(path) || candidates.includes(path)) continue;
      let current;
      try {
        current = createHash2("sha256").update(readFileSync3(join4(hunchDir, path))).digest("hex");
      } catch {
        continue;
      }
      if (current !== hash) continue;
      const recordIds = heldRecordIds(hunchDir, path);
      if (recordIds === null) continue;
      candidates.push(path);
      ids.push(...recordIds);
    }
    if (candidates.length === 0 || ids.length > MAX_HELD_BACK_IDS) return none;
    const held = new Set(candidates);
    for (const path of memoryPaths) {
      if (held.has(path)) continue;
      const text = readFileSync3(join4(hunchDir, path), "utf8");
      if (ids.some((id) => text.includes(id))) return none;
    }
    if (!headNamesNone(hunchDir, env, ids)) return none;
    return { paths: candidates, ids };
  } catch {
    return none;
  }
}
function heldRecordIds(hunchDir, path) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (name !== "index.json") return [name.replace(/\.json$/, "")];
  try {
    const parsed = JSON.parse(readFileSync3(join4(hunchDir, path), "utf8"));
    if (!Array.isArray(parsed)) return null;
    return parsed.map((entry) => entry?.id).filter((id) => typeof id === "string" && id !== "");
  } catch {
    return null;
  }
}
function foldIntoCommit(hunchDir, env, hooksDir2, parentSha, ours, paths, message, trailers, docs = false) {
  const sha = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
  if (!sha.test(parentSha) || !sha.test(ours)) return false;
  const g = (args, gitEnv) => execFileSync2("git", ["-C", hunchDir, "-c", `core.hooksPath=${hooksDir2}`, ...docs ? [] : ["-c", "core.autocrlf=false"], "-c", "commit.gpgsign=false", "-c", "gc.auto=0", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env: gitEnv,
    timeout: commitGitTimeoutMs()
  }).trim();
  let scratch = "";
  try {
    if (g(["rev-parse", "HEAD"], env) !== ours) return false;
    const parents = g(["rev-list", "--parents", "-n", "1", ours], env).split(/\s+/);
    if (parents.length !== 2 || parents[1] !== parentSha) return false;
    if (g(["for-each-ref", "--contains", ours, "--format=%(refname)", "refs/remotes"], env) !== "") return false;
    scratch = mkdtempSync(join4(tmpdir(), "hunch-fold-"));
    const indexEnv = { ...env, GIT_INDEX_FILE: join4(scratch, "index") };
    g(["read-tree", ours], indexEnv);
    for (let index = 0; index < paths.length; index += 128) g(["add", "--", ...paths.slice(index, index + 128)], indexEnv);
    const tree = g(["write-tree"], indexEnv);
    const folded = g(["commit-tree", "--no-gpg-sign", tree, "-p", parentSha, ...memoryCommitMessageArgs(message, trailers)], env);
    for (let index = 0; index < paths.length; index += 128) g(["reset", "-q", folded, "--", ...paths.slice(index, index + 128)], env);
    g(["update-ref", "-m", "hunch: fold held records into the state commit", "HEAD", folded, ours], env);
    return true;
  } catch {
    return false;
  } finally {
    if (scratch) try {
      rmSync(scratch, { recursive: true, force: true });
    } catch {
    }
  }
}
function headNamesNone(hunchDir, env, ids) {
  if (ids.length === 0) return true;
  for (let index = 0; index < ids.length; index += 200) {
    try {
      execFileSync2(
        "git",
        ["-C", hunchDir, "-c", "gc.auto=0", "grep", "-l", "-F", "--no-color", ...ids.slice(index, index + 200).flatMap((id) => ["-e", id]), "HEAD", "--", ".", ":(top,glob)**/*.md"],
        { stdio: ["ignore", "pipe", "ignore"], env, timeout: commitGitTimeoutMs() }
      );
      return false;
    } catch (error) {
      if (error.status !== 1) return false;
    }
  }
  return true;
}
function gitCleanPaths(root, rels) {
  const clean = /* @__PURE__ */ new Set();
  if (!rels.length) return clean;
  let out;
  try {
    out = execFileSync2("git", ["-C", root, "status", "--porcelain", "-z", "--", ...rels], {
      encoding: "utf8",
      env: foreignRepoEnv(process.env),
      stdio: ["ignore", "pipe", "ignore"]
    });
  } catch {
    return clean;
  }
  const fold = process.platform === "win32" || process.platform === "darwin" ? (s) => s.toLowerCase() : (s) => s;
  const dirty = [];
  const fields = out.split("\0");
  for (let i = 0; i < fields.length; i++) {
    const entry = fields[i];
    if (entry.length < 4) continue;
    dirty.push(fold(entry.slice(3)));
    if (/[RC]/.test(entry.slice(0, 2))) dirty.push(fold(fields[++i] ?? ""));
  }
  for (const rel of rels) {
    const r = fold(rel.replace(/\\/g, "/"));
    if (!dirty.some((p) => p === r || p.endsWith(`/${r}`))) clean.add(rel);
  }
  return clean;
}
function headFileContent(root, rel) {
  try {
    return execFileSync2("git", ["-C", root, "show", `HEAD:${rel.replace(/\\/g, "/")}`], {
      encoding: "utf8",
      env: foreignRepoEnv(process.env),
      maxBuffer: 16 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"]
    });
  } catch {
    return null;
  }
}
function stagedMemoryPaths(hunchDir, env, allowMemoryDeletions = false, probe) {
  let out = "";
  let prefix = "";
  if (probe) prefix = probe.prefix.trim().replace(/\\/g, "/");
  else {
    try {
      prefix = execFileSync2("git", ["-C", hunchDir, "rev-parse", "--show-prefix"], { encoding: "utf8", env, timeout: commitGitTimeoutMs() }).trim().replace(/\\/g, "/");
    } catch {
      return null;
    }
  }
  if (!prefix) return null;
  try {
    out = execFileSync2("git", ["-C", hunchDir, "diff", "--cached", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-status"], { encoding: "utf8", env, timeout: commitGitTimeoutMs() });
  } catch {
    return null;
  }
  const lines = out.split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return { memory: [], derived: [] };
  const memoryPaths = [];
  const derivedPaths = [];
  for (const line of lines) {
    const parts = line.split("	");
    const status = (parts[0] ?? "").trim();
    const path = (parts[parts.length - 1] ?? "").trim();
    if (path.includes(".hunch-commit.lock")) continue;
    if (!/^[AMD]$/.test(status) || status === "D" && !allowMemoryDeletions) return null;
    const normalizedPath = path.replace(/\\/g, "/");
    if (!normalizedPath.startsWith(prefix)) return null;
    const memoryRelativePath = normalizedPath.slice(prefix.length);
    if (!memoryRelativePath || memoryRelativePath === "local.json") return null;
    if (isDerivedStoreArtifact(memoryRelativePath)) {
      derivedPaths.push(memoryRelativePath);
      continue;
    }
    if (!normalizedPath.endsWith(".json")) return null;
    memoryPaths.push(memoryRelativePath);
  }
  return { memory: [...new Set(memoryPaths)], derived: [...new Set(derivedPaths)] };
}
function unreadableRecordFile(file) {
  if (!file.endsWith(".json") || /[\\/](?:symbols|edges)[\\/][^\\/]+$/.test(file)) return false;
  let text;
  try {
    text = readFileSync3(file, "utf8");
  } catch {
    return false;
  }
  if (!text.trim()) return false;
  try {
    JSON.parse(withoutBom(text));
    return false;
  } catch {
    return true;
  }
}
function isDerivedStoreArtifact(relativeName) {
  return /^[^/]+\.sqlite[^/]*$/i.test(relativeName) || relativeName.split("/").some((segment) => segment.includes(".tmp")) || relativeName === "events.log" || relativeName === "write.lock" || relativeName === "pending-commit-repairs.json" || relativeName === "dropped-commit-repairs.json" || relativeName === "pending-doc-rules.json" || relativeName === "publication.local.json";
}
function foldOverlayPath(path) {
  return path.normalize("NFC").toLowerCase();
}
var overlayFlushTestHooks = { failStatus: false };
function changedOverlayPaths(hunchDir, env, allowlist) {
  try {
    if (overlayFlushTestHooks.failStatus) return null;
    const deadline = Date.now() + Math.min(commitGitTimeoutMs(), OVERLAY_PROBE_BUDGET_MS);
    const opts = { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: { ...env, GIT_OPTIONAL_LOCKS: "0" }, maxBuffer: 256 * 1024 * 1024 };
    const prefix = execFileSync2("git", ["-C", hunchDir, "rev-parse", "--show-prefix"], { ...opts, timeout: deadline - Date.now() }).replace(/[\r\n]+$/, "");
    if (prefix && !prefix.endsWith("/")) return null;
    const remaining = deadline - Date.now();
    if (remaining < 1e3) return null;
    const status = spawnSync2("git", [
      "-C",
      hunchDir,
      "-c",
      "gc.auto=0",
      "-c",
      `core.attributesFile=${gitNullDevice()}`,
      "-c",
      "core.autocrlf=false",
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.untrackedCache=false",
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=all",
      "--ignored=matching",
      "--no-renames",
      "--",
      "."
    ], { ...opts, timeout: remaining, stdio: ["ignore", "pipe", "pipe"] });
    if (status.error?.code === "ETIMEDOUT") {
      console.error(`hunch: overlay change probe in "${hunchDir}" timed out; adding the full allowlist`);
    }
    if (status.error || status.status !== 0 || status.signal || status.stderr.length > 0) return null;
    const out = status.stdout;
    const files = /* @__PURE__ */ new Set();
    const dirs = [];
    const fields = out.split("\0");
    if (fields[fields.length - 1] === "") fields.pop();
    for (let i = 0; i < fields.length; i++) {
      const entry = fields[i];
      if (entry.length < 4 || entry[2] !== " ") return null;
      const x = entry[0], y = entry[1];
      const names = [entry.slice(3)];
      if (x === "R" || x === "C" || y === "R" || y === "C") {
        const extra = fields[++i];
        if (extra === void 0) return null;
        names.push(extra);
      }
      if (x === " " && y === " ") continue;
      for (const name of names) {
        if (!name.startsWith(prefix)) return null;
        const rel = name.slice(prefix.length);
        if (rel === "") return null;
        const folded = foldOverlayPath(rel);
        if (folded.endsWith("/")) dirs.push(folded);
        else files.add(folded);
      }
    }
    return allowlist.filter((p) => {
      const folded = foldOverlayPath(p);
      return files.has(folded) || dirs.some((d) => folded.startsWith(d));
    });
  } catch {
    return null;
  }
}
function committableOverlayJsonPaths(hunchDir) {
  try {
    const root = realpathSync2(hunchDir);
    const paths = [];
    const walk = (dir, prefix = "") => {
      for (const entry of readdirSync2(dir, { withFileTypes: true })) {
        if (!prefix && entry.name === ".hunch-commit.lock") continue;
        const absolute = join4(dir, entry.name);
        const relativeName = prefix ? `${prefix}/${entry.name}` : entry.name;
        const stat = lstatSync2(absolute);
        if (stat.isSymbolicLink()) return false;
        if (stat.isDirectory()) {
          if (!walk(absolute, relativeName)) return false;
        } else if (!stat.isFile()) {
          return false;
        } else if (relativeName.endsWith(".json") && relativeName !== "local.json") {
          const fromRoot = relative2(root, realpathSync2(absolute));
          if (fromRoot === ".." || fromRoot.startsWith(`..${sep2}`) || isAbsolute3(fromRoot)) return false;
          paths.push(relativeName);
        } else if (relativeName === "local.json") {
          return false;
        } else if (isDerivedStoreArtifact(relativeName)) {
          continue;
        } else {
          return false;
        }
      }
      return true;
    };
    return walk(root) ? paths.sort() : null;
  } catch {
    return null;
  }
}
function hunchWorktreeClean(hunchDir, env) {
  try {
    const changed = execFileSync2("git", ["-C", hunchDir, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--", "."], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: pullLocalGitTimeoutMs()
    }).split("\0").filter(Boolean);
    return changed.every((line) => /^(?: M|\?\?) /.test(line) && unreadableRecordFile(join4(dirname3(hunchDir), line.slice(3))));
  } catch (error) {
    notePullGitError(error);
    return false;
  }
}
function overlayGitTreeIsSafe(hunchDir, revision, env) {
  if (!/^[0-9a-f]+$/i.test(revision)) return false;
  try {
    const listing = execFileSync2("git", ["-C", hunchDir, "ls-tree", "--full-tree", "-r", "-t", "-z", revision], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: pullLocalGitTimeoutMs(),
      maxBuffer: 64 * 1024 * 1024
    });
    return hunchTreeAttributesAreSafe(listing, (oid) => {
      try {
        return execFileSync2("git", ["-C", hunchDir, "cat-file", "blob", oid], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
          env,
          timeout: pullLocalGitTimeoutMs(),
          maxBuffer: 4 * 1024 * 1024
        });
      } catch (error) {
        notePullGitError(error);
        return null;
      }
    });
  } catch (error) {
    notePullGitError(error);
    return false;
  }
}
var MAX_ATTRIBUTES_BYTES = 4 * 1024 * 1024;
function boundedAttributesFileIsSafe(file, expectedCanonicalPath) {
  try {
    const stat = lstatSync2(file);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink !== 1 || stat.size > MAX_ATTRIBUTES_BYTES) return false;
    if (!sameFilesystemEntry(file, expectedCanonicalPath)) return false;
    return hunchAttributesAreSafe(readFileSync3(file, "utf8"));
  } catch (error) {
    return error.code === "ENOENT";
  }
}
function absoluteGitMetadataDir(cwd, env) {
  try {
    const raw = execFileSync2("git", ["-C", cwd, "rev-parse", "--absolute-git-dir"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: 2e3
    }).trim();
    return canonicalGitMetadataDir(raw);
  } catch {
    return null;
  }
}
function canonicalGitMetadataDir(printed) {
  try {
    const raw = printed.trim();
    if (!raw) return null;
    const canonical = realpathSync2(raw);
    const stat = lstatSync2(canonical);
    return !stat.isSymbolicLink() && stat.isDirectory() ? canonical : null;
  } catch {
    return null;
  }
}
function overlayGitMetadataDir(hunchDir, env) {
  try {
    const overlayRoot = dirname3(realpathSync2(hunchDir));
    const expected = realpathSync2(join4(overlayRoot, ".git"));
    const actual = absoluteGitMetadataDir(hunchDir, env);
    return actual && sameFilesystemEntry(actual, expected) ? expected : null;
  } catch {
    return null;
  }
}
function overlayAttributeSourcesAreSafe(hunchDir, env, treeProvenRoot) {
  try {
    const canonicalHunch = realpathSync2(hunchDir);
    const overlayRoot = dirname3(canonicalHunch);
    if (canonicalHunch !== join4(overlayRoot, ".hunch") || treeProvenRoot !== overlayRoot && !safeOverlayTree(overlayRoot)) return false;
    const gitDir = overlayGitMetadataDir(hunchDir, env);
    if (!gitDir) return false;
    if (!boundedAttributesFileIsSafe(join4(overlayRoot, ".gitattributes"), join4(overlayRoot, ".gitattributes")) || !boundedAttributesFileIsSafe(join4(gitDir, "info", "attributes"), join4(gitDir, "info", "attributes"))) {
      return false;
    }
    const walk = (dir) => {
      for (const entry of readdirSync2(dir, { withFileTypes: true })) {
        if (dir === canonicalHunch && entry.name === ".hunch-commit.lock") continue;
        const path = join4(dir, entry.name);
        const stat = lstatSync2(path);
        if (stat.isSymbolicLink()) return false;
        if (stat.isDirectory()) {
          if (!walk(path)) return false;
        } else if (!stat.isFile()) {
          return false;
        } else if (entry.name === ".gitattributes" && !boundedAttributesFileIsSafe(path, path)) {
          return false;
        }
      }
      return true;
    };
    return walk(canonicalHunch);
  } catch {
    return false;
  }
}
var TEAM_FETCH_REF = "refs/hunch/team-sync";
function contractReady(contract) {
  if (!contract) return true;
  if (!contract.fetchUrl || !contract.pushUrl || !/^refs\/heads\/[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(contract.ref)) {
    return false;
  }
  try {
    return contract.verify();
  } catch {
    return false;
  }
}
function boundedTeamEnv(env) {
  const bounded = foreignRepoEnv(env);
  for (const key of Object.keys(bounded)) {
    if (key === "GIT_SSH" || key === "GIT_SSH_COMMAND" || key === "GIT_CONFIG_PARAMETERS" || key === "GIT_CONFIG_COUNT" || /^GIT_CONFIG_(?:KEY|VALUE)_\d+$/.test(key)) {
      delete bounded[key];
    }
  }
  bounded.GIT_CONFIG_NOSYSTEM = "1";
  bounded.GIT_ATTR_NOSYSTEM = "1";
  bounded.GIT_ALLOW_PROTOCOL = "https:ssh:git:file";
  bounded.GIT_TERMINAL_PROMPT = "0";
  return bounded;
}
function disabledHooksDir(hunchDir, probe) {
  try {
    const gitDir = probe ? canonicalGitMetadataDir(probe.gitDir) : absoluteGitMetadataDir(hunchDir, foreignRepoEnv(process.env));
    if (!gitDir) return null;
    const hooksDir2 = join4(gitDir, "hunch-disabled-hooks");
    mkdirSync2(hooksDir2, { recursive: true });
    const stat = lstatSync2(hooksDir2);
    if (stat.isSymbolicLink() || !stat.isDirectory() || relative2(gitDir, realpathSync2(hooksDir2)) !== "hunch-disabled-hooks" || readdirSync2(hooksDir2).length !== 0) return null;
    return hooksDir2;
  } catch {
    return null;
  }
}
function contractRemoteHeads(hunchDir, contract, direction, env, timeoutMs) {
  if (!contractReady(contract)) return null;
  const url = direction === "fetch" ? contract.fetchUrl : contract.pushUrl;
  const hooksDir2 = disabledHooksDir(hunchDir);
  if (!hooksDir2) return null;
  try {
    const out = boundedExecFileSync("git", [
      "-C",
      hunchDir,
      "-c",
      `core.hooksPath=${hooksDir2}`,
      "ls-remote",
      "--refs",
      "--heads",
      "--upload-pack=git-upload-pack",
      url
    ], { env: boundedTeamEnv(env), timeout: timeoutMs });
    if (!contractReady(contract)) return null;
    const heads = [];
    for (const line of out.split(/\r?\n/).filter(Boolean)) {
      const match = line.match(/^([0-9a-f]{40,64})\t(refs\/heads\/.+)$/i);
      if (!match) return null;
      heads.push({ oid: match[1], ref: match[2] });
    }
    return heads;
  } catch (error) {
    notePullGitError(error);
    return null;
  }
}
function fetchContractRef(hunchDir, contract, env, timeoutMs) {
  if (!contractReady(contract)) return "";
  const hooksDir2 = disabledHooksDir(hunchDir);
  if (!hooksDir2) return "";
  try {
    boundedExecFileSync("git", [
      "-C",
      hunchDir,
      "-c",
      `core.hooksPath=${hooksDir2}`,
      "fetch",
      "--no-tags",
      "--no-write-fetch-head",
      "--upload-pack=git-upload-pack",
      contract.fetchUrl,
      `+${contract.ref}:${TEAM_FETCH_REF}`
    ], { stdout: "ignore", env: boundedTeamEnv(env), timeout: timeoutMs });
    if (!contractReady(contract)) return "";
    const oid = execFileSync2("git", ["-C", hunchDir, "rev-parse", "--verify", TEAM_FETCH_REF], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: pullLocalGitTimeoutMs()
    }).trim();
    return /^[0-9a-f]{40,64}$/i.test(oid) ? oid : "";
  } catch (error) {
    notePullGitError(error);
    return "";
  }
}
function setContractUpstream(hunchDir, contract, env) {
  try {
    const branch = execFileSync2("git", ["-C", hunchDir, "symbolic-ref", "--quiet", "--short", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: pullLocalGitTimeoutMs()
    }).trim();
    if (!branch) return false;
    const remoteBranch = contract.ref.slice("refs/heads/".length);
    let oid = gitSafeWithEnv(["rev-parse", "--verify", TEAM_FETCH_REF], hunchDir, env);
    if (!oid) oid = headShaWithEnv(hunchDir, env);
    if (!oid || !remoteBranch) return false;
    execFileSync2("git", ["-C", hunchDir, "update-ref", `refs/remotes/origin/${remoteBranch}`, oid], {
      stdio: "ignore",
      env,
      timeout: pullLocalGitTimeoutMs()
    });
    execFileSync2("git", ["-C", hunchDir, "config", `branch.${branch}.remote`, "origin"], { stdio: "ignore", env, timeout: pullLocalGitTimeoutMs() });
    execFileSync2("git", ["-C", hunchDir, "config", `branch.${branch}.merge`, contract.ref], { stdio: "ignore", env, timeout: pullLocalGitTimeoutMs() });
    return contractReady(contract);
  } catch (error) {
    notePullGitError(error);
    return false;
  }
}
function unbornBootstrapFingerprint(hunchDir, env) {
  try {
    const status = execFileSync2("git", ["-C", hunchDir, "status", "--porcelain=v1", "--untracked-files=all", "--", "."], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: pullLocalGitTimeoutMs()
    }).trim();
    const lines = status ? status.split(/\r?\n/) : [];
    if (lines.some((line) => !/^\?\? (?:\.hunch\/)?manifest\.json$/.test(line.trim()))) return null;
    let manifest = "";
    try {
      manifest = readFileSync3(join4(hunchDir, "manifest.json"), "utf8");
      const value = JSON.parse(manifest);
      if (!value || Array.isArray(value) || typeof value !== "object" || Object.keys(value).some((key) => key !== "schema_version") || typeof value.schema_version !== "number") return null;
    } catch {
      if (lines.length) return null;
    }
    return createHash2("sha256").update(status).update("\0").update(manifest).digest("hex");
  } catch (error) {
    notePullGitError(error);
    return null;
  }
}
function adoptContractHead(hunchDir, fetchedHead, contract, env, fingerprint) {
  if (unbornBootstrapFingerprint(hunchDir, env) !== fingerprint || !contractReady(contract)) return false;
  const hooksDir2 = disabledHooksDir(hunchDir);
  if (!hooksDir2) return false;
  const manifest = join4(hunchDir, "manifest.json");
  const backup = join4(hunchDir, ".hunch-commit.lock", "bootstrap-manifest.json");
  let moved = false;
  try {
    try {
      renameSync(manifest, backup);
      moved = true;
    } catch {
    }
    execFileSync2("git", [
      "-C",
      hunchDir,
      "-c",
      `core.hooksPath=${hooksDir2}`,
      "-c",
      `core.attributesFile=${gitNullDevice()}`,
      "-c",
      "core.autocrlf=false",
      "reset",
      "--hard",
      fetchedHead
    ], {
      stdio: ["ignore", "ignore", "pipe"],
      env,
      timeout: 5e3
    });
    return overlayGitTreeIsSafe(hunchDir, headShaWithEnv(hunchDir, env), env) && overlayAttributeSourcesAreSafe(hunchDir, env);
  } catch (error) {
    notePullGitError(error);
    if (moved) {
      try {
        renameSync(backup, manifest);
      } catch {
      }
    }
    return false;
  } finally {
    if (moved) try {
      rmSync(backup, { force: true });
    } catch {
    }
  }
}
var joinedTeamFile = (overlayRoot) => join4(overlayRoot, ".git", "hunch-joined-team");
function noteJoinedTeam(hunchDir) {
  try {
    writeFileSync(joinedTeamFile(dirname3(realpathSync2(hunchDir))), "", { flag: "wx" });
  } catch {
  }
}
function unrelatedHistories(hunchDir, a, b, env) {
  try {
    execFileSync2("git", ["-C", hunchDir, "merge-base", a, b], { stdio: "ignore", env, timeout: pullLocalGitTimeoutMs() });
    return false;
  } catch (error) {
    return error.status === 1;
  }
}
function mayJoinFirstWriter(hunchDir, overlayRoot, localHead, seen, fetched, env) {
  try {
    if (!statSync2(join4(overlayRoot, ".git")).isDirectory() || existsSync4(joinedTeamFile(overlayRoot))) return false;
  } catch {
    return false;
  }
  const unrelated = (sha) => unrelatedHistories(hunchDir, localHead, sha, env);
  return unrelated(fetched) && (!seen || seen === fetched || unrelated(seen));
}
var replacedFile = (overlayRoot) => join4(overlayRoot, ".git", "hunch-history-replaced");
function replacedHistory(hunchDir) {
  try {
    const note = JSON.parse(readFileSync3(replacedFile(dirname3(hunchDir)), "utf8"));
    const sha = (v) => typeof v === "string" && /^[0-9a-f]{40,64}$/.test(v);
    return sha(note.remote) ? { remote: note.remote, base: sha(note.base) ? note.base : "", related: note.related === true } : null;
  } catch {
    return null;
  }
}
function lastSharedCommit(hunchDir, localHead, seen, env) {
  const git2 = (...args) => gitSafeWithEnv(args, hunchDir, env);
  let pushed = "";
  try {
    pushed = readFileSync3(join4(dirname3(realpathSync2(hunchDir)), ".git", PUSHED_NOTE), "utf8").trim();
  } catch {
  }
  const branch = git2("symbolic-ref", "--short", "HEAD");
  const shared = [.../* @__PURE__ */ new Set([replacedHistory(hunchDir)?.base, seen, pushed, branch && git2("rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}`)])].filter((sha) => !!sha).map((sha) => git2("merge-base", localHead, sha)).filter(Boolean).map((sha) => ({ sha, waiting: Number(git2("rev-list", "--count", `${sha}..${localHead}`)) })).sort((a, b) => a.waiting - b.waiting);
  return shared[0]?.sha ?? "";
}
function noteReplacedHistory(hunchDir, fetched, base, related) {
  try {
    writeFileAtomic(replacedFile(dirname3(realpathSync2(hunchDir))), JSON.stringify({ remote: fetched, base, related }));
  } catch {
  }
}
function withoutSharedCommits(hunchDir, localHead, seen, fetched, env) {
  if (localHead === fetched) return "";
  const meet = gitSafeWithEnv(["merge-base", localHead, fetched], hunchDir, env);
  if (!meet || meet === fetched || meet === localHead) return "";
  const base = lastSharedCommit(hunchDir, localHead, seen, env);
  return base && gitSafeWithEnv(["merge-base", base, fetched], hunchDir, env) !== base ? base : "";
}
function mergeRemote(hunchDir, env, timeoutMs, contract, allowUnrelatedHistories = false, diag) {
  env = machineCommitEnv(hunchDir, env);
  env.GIT_ATTR_NOSYSTEM = "1";
  const failed = (step, error = lastPullGitError) => {
    if (diag) diag.detail = pullFailureDetail(step, error);
    return "failed";
  };
  const firstFailure = (checks) => {
    for (const [step, ok] of checks) {
      lastPullGitError = void 0;
      if (!ok()) return step;
    }
    return null;
  };
  let overlayRoot = "";
  try {
    overlayRoot = dirname3(realpathSync2(hunchDir));
  } catch (error) {
    return failed("resolve-overlay", error);
  }
  let bad = firstFailure([
    ["overlay-repo-root", () => isGitRepoRoot(overlayRoot)],
    ["overlay-tree-safe", () => safeOverlayTree(overlayRoot)],
    ["overlay-attributes-safe", () => overlayAttributeSourcesAreSafe(hunchDir, env, overlayRoot)],
    ["remote-contract", () => contractReady(contract)]
  ]);
  if (bad) return failed(bad);
  lastPullGitError = void 0;
  const localHead = headShaWithEnv(hunchDir, env);
  const unbornFingerprint = localHead ? null : unbornBootstrapFingerprint(hunchDir, env);
  if (localHead ? !hunchWorktreeClean(hunchDir, env) : !unbornFingerprint) {
    return failed(localHead ? "worktree-clean" : "unborn-bootstrap");
  }
  const hooksDir2 = disabledHooksDir(hunchDir);
  if (!hooksDir2) return failed("hooks-dir");
  const tryGit = (args, timeout = timeoutMs) => {
    const startedAt = Date.now();
    lastPullGitError = void 0;
    const argv = [
      "-C",
      hunchDir,
      "-c",
      `core.hooksPath=${hooksDir2}`,
      "-c",
      `core.attributesFile=${gitNullDevice()}`,
      "-c",
      "core.autocrlf=false",
      "-c",
      "commit.gpgsign=false",
      ...args
    ];
    try {
      if (args[0] === "fetch") boundedExecFileSync("git", argv, { stdout: "ignore", env, timeout });
      else execFileSync2("git", argv, { stdio: ["ignore", "ignore", "pipe"], env, timeout });
      return true;
    } catch (error) {
      notePullGitError(error);
      clearStrandedIndexLock(hunchDir, env, startedAt, error);
      return false;
    }
  };
  let fetchedHead = "", seen = "";
  if (contract) {
    lastPullGitError = void 0;
    const heads = contractRemoteHeads(hunchDir, contract, "fetch", env, timeoutMs);
    if (!heads) return failed("ls-remote");
    if (heads.length === 0) return "unconfigured";
    if (heads.length !== 1 || heads[0].ref !== contract.ref) return failed("remote-heads", null);
    lastPullGitError = void 0;
    seen = localHead ? gitSafeWithEnv(["rev-parse", "--verify", TEAM_FETCH_REF], hunchDir, env) : "";
    fetchedHead = fetchContractRef(hunchDir, contract, env, timeoutMs);
    if (!fetchedHead) return failed("fetch");
    if (localHead) allowUnrelatedHistories ||= mayJoinFirstWriter(hunchDir, overlayRoot, localHead, seen, fetchedHead, env);
  } else {
    if (!tryGit(["rev-parse", "--abbrev-ref", "@{upstream}"], pullLocalGitTimeoutMs())) return "unconfigured";
    seen = upstreamSha(hunchDir, env);
    if (!tryGit(["fetch", "--no-tags"])) return failed("fetch");
    lastPullGitError = void 0;
    fetchedHead = upstreamSha(hunchDir, env);
    if (!fetchedHead) return failed("upstream-sha");
  }
  bad = firstFailure([["fetched-tree-safe", () => overlayGitTreeIsSafe(hunchDir, fetchedHead, env)]]);
  if (bad) return failed(bad);
  bad = firstFailure([
    ["local-head-unchanged", () => headShaWithEnv(hunchDir, env) === localHead],
    ["overlay-tree-safe-after-fetch", () => safeOverlayTree(overlayRoot)],
    ["overlay-attributes-safe-after-fetch", () => overlayAttributeSourcesAreSafe(hunchDir, env, overlayRoot)],
    [
      localHead ? "worktree-clean-after-fetch" : "unborn-bootstrap-after-fetch",
      () => localHead ? hunchWorktreeClean(hunchDir, env) : unbornBootstrapFingerprint(hunchDir, env) === unbornFingerprint
    ],
    ["local-tree-safe", () => !localHead || overlayGitTreeIsSafe(hunchDir, localHead, env)],
    ["remote-contract-after-fetch", () => contractReady(contract)]
  ]);
  if (bad) return failed(bad);
  lastPullGitError = void 0;
  if (contract && !setContractUpstream(hunchDir, contract, env)) return failed("set-upstream");
  if (!localHead && contract && unbornFingerprint) {
    lastPullGitError = void 0;
    return adoptContractHead(hunchDir, fetchedHead, contract, env, unbornFingerprint) ? "merged" : failed("adopt-remote-head");
  }
  const removed = localHead && !allowUnrelatedHistories ? withoutSharedCommits(hunchDir, localHead, seen, fetchedHead, env) : "";
  if (removed) {
    noteReplacedHistory(hunchDir, fetchedHead, removed, true);
    return failed("history-replaced", null);
  }
  if (tryGit(["merge", "--no-edit", ...allowUnrelatedHistories ? ["--allow-unrelated-histories"] : [], fetchedHead])) {
    bad = firstFailure([
      ["overlay-tree-safe-after-merge", () => safeOverlayTree(overlayRoot)],
      ["overlay-attributes-safe-after-merge", () => overlayAttributeSourcesAreSafe(hunchDir, env, overlayRoot)],
      ["remote-contract-after-merge", () => contractReady(contract)],
      ["merged-tree-safe", () => overlayGitTreeIsSafe(hunchDir, headShaWithEnv(hunchDir, env), env)]
    ]);
    if (!bad && contract) noteJoinedTeam(hunchDir);
    if (!bad) rmSync(replacedFile(overlayRoot), { force: true });
    return bad ? failed(bad) : "merged";
  }
  const mergeError = lastPullGitError;
  if (localHead && unrelatedHistories(hunchDir, localHead, fetchedHead, env)) {
    noteReplacedHistory(hunchDir, fetchedHead, lastSharedCommit(hunchDir, localHead, seen, env), false);
    return failed("history-replaced", mergeError);
  }
  tryGit(["merge", "--abort"], pullLocalGitTimeoutMs());
  return failed("merge", mergeError);
}
function upstreamSha(hunchDir, env) {
  try {
    return execFileSync2("git", ["-C", hunchDir, "rev-parse", "@{upstream}"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: pullLocalGitTimeoutMs()
    }).trim();
  } catch (error) {
    notePullGitError(error);
    return "";
  }
}
function runObservedPush(args, env, timeoutMs, observe) {
  if (!observe) {
    boundedExecFileSync("git", args, { stdout: "ignore", env, timeout: timeoutMs });
    return null;
  }
  let directory, descriptor;
  try {
    directory = mkdtempSync(join4(tmpdir(), "hunch-push-observation-"));
    descriptor = openSync(join4(directory, "stdout"), "wx+", 384);
  } catch {
    if (directory) {
      try {
        rmSync(directory, { recursive: true, force: true });
      } catch {
      }
    }
    boundedExecFileSync("git", args, { stdout: "ignore", env, timeout: timeoutMs });
    return null;
  }
  try {
    boundedExecFileSync("git", args, { stdout: descriptor, env, timeout: timeoutMs });
    try {
      const buffer = Buffer.alloc(1000001);
      const bytes = readSync(descriptor, buffer, 0, buffer.length, 0);
      return bytes <= 1e6 ? buffer.subarray(0, bytes).toString("utf8") : null;
    } catch {
      return null;
    }
  } finally {
    if (descriptor !== void 0) {
      try {
        closeSync(descriptor);
      } catch {
      }
    }
    try {
      rmSync(directory, { recursive: true, force: true });
    } catch {
    }
  }
}
function observePushResult(hunchDir, env, output, observer) {
  let destination = "", count = 0;
  const deadline = Date.now() + 2e3;
  for (const line of output.split("\n")) {
    if (line.startsWith("To ")) {
      destination = line.slice(3);
      continue;
    }
    const status = /^([ *+=])\t[^\t]+:(refs\/[^\t]+)\t(.+)$/.exec(line);
    if (!status || ++count > 32) continue;
    const ref = status[2];
    if (/[\x00-\x20\x7f]/.test(ref)) continue;
    const range = /^(?:[a-f0-9]{40}|[a-f0-9]{64})\.{2,3}([a-f0-9]{40}|[a-f0-9]{64})(?: |$)/.exec(status[3]);
    if (range) {
      observeGit(observer, { kind: "published", commitSha: range[1], ref, basis: "push-status" });
      continue;
    }
    if (!destination || /[\x00-\x1f\x7f]/.test(destination) || Date.now() >= deadline) continue;
    try {
      const result = boundedExecFileSync("git", ["-C", hunchDir, "ls-remote", "--refs", "--exit-code", "--", destination, ref], {
        env,
        timeout: Math.max(1, deadline - Date.now()),
        maxBuffer: 16384
      }).trim();
      const rows = result.split("\n").filter((row) => row.split("	")[1] === ref);
      const commitSha = rows.length === 1 ? rows[0].split("	")[0] : "";
      if (/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commitSha)) observeGit(observer, { kind: "published", commitSha, ref, basis: "remote-ref-confirmed" });
    } catch {
    }
  }
}
function tryPush(hunchDir, env, timeoutMs, contract, observe) {
  if (!contractReady(contract)) return false;
  const hooksDir2 = disabledHooksDir(hunchDir);
  if (!hooksDir2) return false;
  try {
    if (contract && !setContractUpstream(hunchDir, contract, env)) return false;
    const observeArgs = observe ? ["-c", "core.abbrev=no"] : [];
    const porcelain = observe ? ["--porcelain"] : [];
    const args = contract ? ["-C", hunchDir, "-c", `core.hooksPath=${hooksDir2}`, ...observeArgs, "push", ...porcelain, "--receive-pack=git-receive-pack", contract.pushUrl, `HEAD:${contract.ref}`] : ["-C", hunchDir, "-c", `core.hooksPath=${hooksDir2}`, ...observeArgs, "push", ...porcelain];
    const output = runObservedPush(args, contract ? boundedTeamEnv(env) : env, timeoutMs, !!observe);
    if (!contractReady(contract)) return false;
    if (contract) noteJoinedTeam(hunchDir);
    if (observe && output !== null) observePushResult(hunchDir, contract ? boundedTeamEnv(env) : env, output, observe);
    return true;
  } catch {
    return false;
  }
}
function establishEmptyRemoteUpstream(hunchDir, env, protectedRepoRoot, timeoutMs, contract, observe) {
  if (unsafeOverlayPublication(hunchDir, protectedRepoRoot) || !hunchWorktreeClean(hunchDir, env) || !contractReady(contract)) return false;
  if (contract) {
    const heads = contractRemoteHeads(hunchDir, contract, "push", env, timeoutMs);
    if (!heads || heads.length !== 0 || !contractReady(contract)) return false;
    return tryPush(hunchDir, env, timeoutMs, contract, observe);
  }
  let branch = "";
  let remotes = [];
  let preferred = "";
  try {
    branch = execFileSync2("git", ["-C", hunchDir, "symbolic-ref", "--quiet", "--short", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: 2e3
    }).trim();
    remotes = execFileSync2("git", ["-C", hunchDir, "remote"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: 2e3
    }).split("\n").map((remote2) => remote2.trim()).filter(Boolean);
    preferred = execFileSync2("git", ["-C", hunchDir, "config", "--get", "remote.pushDefault"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: 2e3
    }).trim();
  } catch {
  }
  const remote = preferred && remotes.includes(preferred) ? preferred : remotes.length === 1 ? remotes[0] : "";
  if (!branch || !remote) return false;
  const pushIdentity = () => {
    try {
      const url = execFileSync2("git", ["-C", hunchDir, "remote", "get-url", "--push", remote], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        env,
        timeout: 2e3
      }).trim();
      return remoteIdentity(url, hunchDir);
    } catch {
      return "";
    }
  };
  const before = pushIdentity();
  if (!before) return false;
  try {
    const refs = boundedExecFileSync("git", ["-C", hunchDir, "ls-remote", "--refs", remote], { env, timeout: timeoutMs }).trim();
    if (refs) return false;
  } catch {
    return false;
  }
  if (unsafeOverlayPublication(hunchDir, protectedRepoRoot) || !hunchWorktreeClean(hunchDir, env) || pushIdentity() !== before) return false;
  try {
    const hooksDir2 = disabledHooksDir(hunchDir);
    if (!hooksDir2) return false;
    const output = runObservedPush(["-C", hunchDir, "-c", `core.hooksPath=${hooksDir2}`, ...observe ? ["-c", "core.abbrev=no"] : [], "push", ...observe ? ["--porcelain"] : [], "--set-upstream", remote, `HEAD:refs/heads/${branch}`], env, timeoutMs, !!observe);
    if (observe && output !== null) observePushResult(hunchDir, env, output, observe);
    return true;
  } catch {
    return false;
  }
}
var PUSH_RETRIES = 6;
function pushAgainWhenBeaten(hunchDir, env, protectedRepoRoot, timeoutMs, contract, observe) {
  const pushed = pushUntilAccepted(hunchDir, env, protectedRepoRoot, timeoutMs, contract, observe);
  if (pushed) {
    try {
      writeFileAtomic(join4(dirname3(hunchDir), ".git", PUSHED_NOTE), headShaWithEnv(hunchDir, env));
    } catch {
    }
  }
  return pushed;
}
var PUSHED_NOTE = "hunch-pushed";
function hasRemote(hunchDir) {
  try {
    return /^\s*\[remote /m.test(readFileSync3(join4(dirname3(hunchDir), ".git", "config"), "utf8"));
  } catch {
    return false;
  }
}
function unpushedMemory(hunchDir, quick = false) {
  const git2 = join4(dirname3(hunchDir), ".git");
  const read = (file) => {
    try {
      return readFileSync3(join4(git2, file), "utf8").trim();
    } catch {
      return "";
    }
  };
  if (!hasRemote(hunchDir)) return 0;
  const branch = /^ref: (.+)$/.exec(read("HEAD"))?.[1];
  const known = [replacedHistory(hunchDir)?.base ?? "", read(PUSHED_NOTE), read(TEAM_FETCH_REF), ...branch ? [read(branch.replace("refs/heads/", "refs/remotes/origin/"))] : []].filter(Boolean);
  const head = branch ? read(branch) : "";
  if (head && known.includes(head)) return 0;
  if (quick) return head ? 1 : 0;
  const env = foreignRepoEnv(process.env);
  const refs = [...known, upstreamSha(hunchDir, env)].filter((sha) => sha && gitSafeWithEnv(["rev-parse", "--verify", "--quiet", `${sha}^{commit}`], hunchDir, env));
  return Number(gitSafeWithEnv(["rev-list", "--count", "HEAD", ...refs.length ? ["--not", ...refs] : []], hunchDir, env)) || 0;
}
function pushUntilAccepted(hunchDir, env, protectedRepoRoot, timeoutMs, contract, observe) {
  const safe = () => !unsafeOverlayPublication(hunchDir, protectedRepoRoot) && contractReady(contract);
  const remoteHead = () => contract ? gitSafeWithEnv(["rev-parse", "--verify", TEAM_FETCH_REF], hunchDir, env) : upstreamSha(hunchDir, env);
  if (!safe()) return false;
  let before = remoteHead();
  if (before ? tryPush(hunchDir, env, timeoutMs, contract, observe) : establishEmptyRemoteUpstream(hunchDir, env, protectedRepoRoot, timeoutMs, contract, observe)) return true;
  if (!before && !contract) return false;
  for (let attempt = 1; attempt <= PUSH_RETRIES; attempt++) {
    if (!safe()) return false;
    const merged = mergeRemote(hunchDir, env, timeoutMs, contract), after = remoteHead();
    if (merged !== "merged" || !after || before === after) return false;
    before = after;
    if (!safe()) return false;
    if (tryPush(hunchDir, env, timeoutMs, contract, observe)) return true;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.random() * 200 * attempt);
  }
  return false;
}
function teamPullIsFresh(status) {
  return status === "updated" || status === "current" || status === "empty";
}
function lastPullFile(remote) {
  try {
    const gitDir = join4(remote.urlCwd, ".git");
    return lstatSync2(gitDir).isDirectory() ? join4(gitDir, "hunch-last-pull.json") : null;
  } catch {
    return null;
  }
}
var pullKey = (remote) => createHash2("sha256").update(JSON.stringify([remote.fetchUrl, remote.pushUrl, remote.ref])).digest("hex");
var REUSABLE_PULLS = ["updated", "current", "empty", "failed"];
function recentPull(remote, withinMs) {
  try {
    const file = lastPullFile(remote);
    if (!file) return null;
    const note = JSON.parse(readFileSync3(file, "utf8"));
    const age = Date.now() - (note.at ?? 0);
    if (note.key !== pullKey(remote) || !(age >= 0 && age < withinMs) || !REUSABLE_PULLS.includes(note.status)) return null;
    return note.status === "updated" ? "current" : note.status;
  } catch {
    return null;
  }
}
function lastGoodPullAt(remote) {
  try {
    const note = JSON.parse(readFileSync3(lastPullFile(remote), "utf8"));
    return note.key === pullKey(remote) && typeof note.goodAt === "number" ? note.goodAt : 0;
  } catch {
    return 0;
  }
}
function notePull(remote, status) {
  if (!REUSABLE_PULLS.includes(status)) return;
  try {
    const file = lastPullFile(remote), at = Date.now();
    if (file) writeFileAtomic(file, JSON.stringify({ key: pullKey(remote), at, status, goodAt: status === "failed" ? lastGoodPullAt(remote) : at }));
  } catch {
  }
}
function pullHunchStatus(hunchDir, opts = {}) {
  return pullHunchStatusDetailed(hunchDir, opts).status;
}
function pullHunchStatusDetailed(hunchDir, opts = {}) {
  if (opts.remote && opts.reuseWithinMs) {
    const status = recentPull(opts.remote, opts.reuseWithinMs);
    if (status) return { status };
    const age = Date.now() - lastGoodPullAt(opts.remote);
    if (opts.serveStale && age >= 0 && age < opts.serveStale.withinMs && opts.serveStale.refresh(join4(opts.remote.urlCwd, ".git"))) return { status: "current" };
  }
  let result = pullHunchNow(hunchDir, opts);
  for (let waited = 0; opts.waitForLockMs && waited < Math.min(opts.waitForLockMs, 2e3) && result.detail?.step.startsWith("worktree-clean"); waited += 250) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    result = pullHunchNow(hunchDir, opts);
  }
  if (opts.remote) notePull(opts.remote, result.status);
  return result;
}
function pullHunchNow(hunchDir, opts) {
  const env = foreignRepoEnv({
    ...process.env,
    ...opts.env,
    HUNCH_SYNC: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_MERGE_AUTOEDIT: "no"
  });
  const before = headShaWithEnv(hunchDir, env);
  const lock = join4(hunchDir, ".hunch-commit.lock");
  const first = acquireCommitLock(lock);
  if (first.state !== "acquired" && !(opts.waitForLockMs && waitForCommitLockHandoff(lock, first, opts.waitForLockMs))) return { status: "busy" };
  const diag = {};
  try {
    const timeoutMs = pullRemoteTimeoutMs(opts.timeoutMs);
    const merged = mergeRemote(hunchDir, env, timeoutMs, opts.remote, opts.allowUnrelatedHistories ?? false, diag);
    if (merged === "failed" || merged === "unconfigured" || !contractReady(opts.remote)) {
      if (merged !== "unconfigured" || !contractReady(opts.remote)) {
        return { status: "failed", detail: merged === "failed" ? diag.detail ?? { step: "merge-remote" } : { step: "remote-contract-after-pull" } };
      }
      return { status: opts.remote && !before && !headShaWithEnv(hunchDir, env) ? "empty" : merged };
    }
    return { status: headShaWithEnv(hunchDir, env) !== before ? "updated" : "current" };
  } finally {
    try {
      removeLockDir(lock);
    } catch {
    }
  }
}
function syncExistingHunch(hunchDir, protectedRepoRoot, timeoutMs = CAPTURE_REMOTE_TIMEOUT_MS, remote) {
  if (memoryWriteRefusal(join4(hunchDir, "decisions", "x.json"))) return "failed";
  if (unsafeOverlayPublication(hunchDir, protectedRepoRoot) || !contractReady(remote)) return "failed";
  const lock = join4(hunchDir, ".hunch-commit.lock");
  if (acquireCommitLock(lock).state !== "acquired") return "failed";
  try {
    const env = foreignRepoEnv({
      ...process.env,
      HUNCH_SYNC: "1",
      GIT_TERMINAL_PROMPT: "0",
      GIT_MERGE_AUTOEDIT: "no"
    });
    const merged = mergeRemote(hunchDir, env, timeoutMs, remote);
    if (merged === "failed" || unsafeOverlayPublication(hunchDir, protectedRepoRoot) || !contractReady(remote)) return "failed";
    if (merged === "unconfigured") {
      return pushAgainWhenBeaten(hunchDir, env, protectedRepoRoot, timeoutMs, remote) ? "pushed" : "failed";
    }
    const upstream = remote ? gitSafeWithEnv(["rev-parse", "--verify", TEAM_FETCH_REF], hunchDir, env) : upstreamSha(hunchDir, env);
    if (!upstream) return "failed";
    let ahead = false;
    try {
      ahead = execFileSync2("git", ["-C", hunchDir, "rev-list", "--count", `${upstream}..HEAD`], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        env,
        timeout: 2e3
      }).trim() !== "0";
    } catch {
      return "failed";
    }
    if (!ahead) return "current";
    return pushAgainWhenBeaten(hunchDir, env, protectedRepoRoot, timeoutMs, remote) ? "pushed" : "failed";
  } finally {
    try {
      removeLockDir(lock);
    } catch {
    }
  }
}
var UNKNOWN_LOCK_STALE_MS = 10 * 6e4;
var OWNERLESS_LOCK_FRESH_MS = 2e3;
function createOwnedCommitLock(lock) {
  let created = false;
  try {
    mkdirSync2(lock);
    created = true;
    mkdirSync2(join4(lock, `owner-${process.pid}`));
    return true;
  } catch {
    if (created && !commitLockOwner(lock)) {
      try {
        rmSync(lock, { recursive: true, force: true });
      } catch {
      }
    }
    return false;
  }
}
function commitLockOwner(lock) {
  try {
    for (const name of readdirSync2(lock)) {
      const match = name.match(/^owner-([1-9][0-9]*)$/);
      if (match) return { name, pid: Number(match[1]) };
    }
  } catch {
  }
  return null;
}
function processIsAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}
function acquireCommitLock(lock) {
  if (createOwnedCommitLock(lock)) return { state: "acquired" };
  const observed = commitLockOwner(lock);
  if (observed && processIsAlive(observed.pid)) return { state: "held-live", ownerPid: observed.pid };
  let reclaimable = !!observed;
  if (!observed) {
    try {
      reclaimable = Date.now() - statSync2(lock).mtimeMs > UNKNOWN_LOCK_STALE_MS;
    } catch {
      return createOwnedCommitLock(lock) ? { state: "acquired" } : { state: "held-unknown" };
    }
  }
  if (!reclaimable) return { state: "held-unknown" };
  const claim = join4(lock, "reclaim");
  try {
    mkdirSync2(claim);
  } catch {
    return { state: "held-unknown" };
  }
  const current = commitLockOwner(lock);
  if (observed && (!current || current.name !== observed.name || processIsAlive(current.pid)) || !observed && current) {
    try {
      rmSync(claim, { recursive: true, force: true });
    } catch {
    }
    return current && processIsAlive(current.pid) ? { state: "held-live", ownerPid: current.pid } : { state: "held-unknown" };
  }
  try {
    rmSync(lock, { recursive: true, force: true });
  } catch {
    return { state: "held-unknown" };
  }
  return createOwnedCommitLock(lock) ? { state: "acquired" } : { state: "held-unknown" };
}
function ownerlessLockLooksTransient(lock) {
  try {
    return Math.abs(Date.now() - statSync2(lock).mtimeMs) <= OWNERLESS_LOCK_FRESH_MS;
  } catch (error) {
    return error.code === "ENOENT";
  }
}
function waitForCommitLockHandoff(lock, first, timeoutMs) {
  if (first.state === "held-live" && first.ownerPid === process.pid) return false;
  if (first.state === "held-unknown" && !ownerlessLockLooksTransient(lock)) return false;
  const deadline = Date.now() + timeoutMs;
  const sleeper = new Int32Array(new SharedArrayBuffer(4));
  let attempt = first;
  let ownerlessSince = first.state === "held-unknown" ? Date.now() : null;
  let vanishedStreak = 0;
  while (Date.now() < deadline) {
    if (attempt.state === "acquired") return true;
    if (attempt.state === "held-live") {
      if (attempt.ownerPid === process.pid) return false;
      ownerlessSince = null;
      vanishedStreak = 0;
    } else if (attempt.state === "held-unknown") {
      ownerlessSince ??= Date.now();
      if (Date.now() - ownerlessSince > OWNERLESS_LOCK_FRESH_MS) return false;
      if (!existsSync4(lock)) {
        vanishedStreak += 1;
        if (vanishedStreak >= 3) return false;
      } else vanishedStreak = 0;
    }
    Atomics.wait(sleeper, 0, 0, Math.min(25, deadline - Date.now()));
    attempt = acquireCommitLock(lock);
  }
  if (attempt.state === "acquired") return true;
  return false;
}
function headSha(cwd) {
  return gitSafe(["rev-parse", "HEAD"], cwd);
}
function isolatedHeadSha(cwd) {
  return gitSafeIsolated(["rev-parse", "HEAD"], cwd);
}
function gitUntrackCached(cwd, paths) {
  if (paths.length === 0) return;
  try {
    execFileSync2("git", ["-C", cwd, "rm", "-r", "--cached", "--quiet", "--ignore-unmatch", "--", ...paths], { stdio: "ignore" });
  } catch {
  }
}
function gitTrackedPaths(cwd, paths) {
  if (paths.length === 0) return [];
  const out = gitSafe(["-c", "core.quotePath=false", "ls-files", "--", ...paths], cwd);
  return out ? out.split("\n").filter(Boolean) : [];
}
function revParse(ref, cwd) {
  const r = ref.trim();
  return gitSafe(["rev-parse", "--verify", "--quiet", r], cwd) || r;
}
function hooksDir(cwd) {
  const p = gitSafe(["rev-parse", "--git-path", "hooks"], cwd);
  return p || ".git/hooks";
}
function gitCommonDir(cwd) {
  const p = gitSafe(["rev-parse", "--git-common-dir"], cwd);
  if (!p) return "";
  return isAbsolute3(p) ? p : resolve3(cwd, p);
}
function checkoutCommonDir(cwd) {
  const [top, own, commonOut] = gitSafeIsolated(
    ["-c", "safe.bareRepository=explicit", "rev-parse", "--show-toplevel", "--absolute-git-dir", "--git-common-dir"],
    cwd
  ).split("\n");
  if (!top || !own || !commonOut) return "";
  const common = isAbsolute3(commonOut) ? commonOut : resolve3(cwd, commonOut);
  const dotGit = join4(top, ".git");
  try {
    const entry = lstatSync2(dotGit);
    const stat = entry.isSymbolicLink() ? statSync2(dotGit) : entry;
    const indirect = entry.isSymbolicLink() || stat.isFile();
    if (stat.isDirectory()) {
      if (!sameFilesystemEntry(own, dotGit)) return "";
    } else if (stat.isFile()) {
      const named = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync3(dotGit, "utf8"))?.[1];
      if (!named || !sameFilesystemEntry(own, resolve3(top, named))) return "";
    } else {
      return "";
    }
    if (!gitDirServesWorktree(own, common, top, dotGit, indirect, entry.isSymbolicLink())) return "";
  } catch {
    return "";
  }
  if (!insideDirectory(cwd, top)) return "";
  return samePlace(common);
}
function commonDirCandidates(cwd) {
  const absent = (error) => {
    const code = error.code;
    return code === "ENOENT" || code === "ENOTDIR";
  };
  const starts = [resolve3(cwd)];
  try {
    starts.push(realpathSync2.native(cwd));
  } catch {
    return null;
  }
  const out = /* @__PURE__ */ new Set();
  for (const start of starts) {
    if (start.split(/[\\/]/).includes(".git")) return null;
    for (let dir = start; ; dir = dirname3(dir)) {
      const dotGit = join4(dir, ".git");
      let gitdir = "";
      try {
        const stat = statSync2(dotGit);
        if (stat.isDirectory()) gitdir = dotGit;
        else if (stat.isFile()) {
          const named = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync3(dotGit, "utf8"))?.[1];
          if (!named) return null;
          gitdir = resolve3(dir, named);
        }
      } catch (error) {
        if (!absent(error)) return null;
      }
      if (gitdir) {
        out.add(gitdir);
        try {
          const named = readFileSync3(join4(gitdir, "commondir"), "utf8").trim();
          out.add(resolve3(gitdir, named));
          out.add(resolve3(realpathSync2.native(gitdir), named));
        } catch (error) {
          if (!absent(error)) return null;
        }
      }
      if (dirname3(dir) === dir) break;
    }
  }
  return [...out];
}
function insideDirectory(path, dir) {
  for (let at = samePlace(path); ; at = dirname3(at)) {
    if (sameFilesystemEntry(at, dir)) return true;
    if (dirname3(at) === at) return false;
  }
}
function gitDirServesWorktree(gitdir, common, top, dotGit, indirect, symlinked) {
  if (sameFilesystemEntry(gitdir, common)) {
    if (!indirect) return true;
    const worktree = gitSafeIsolated(["config", "--file", join4(gitdir, "config"), "--get", "core.worktree"], gitdir);
    if (worktree) return sameFilesystemEntry(resolve3(gitdir, worktree), top);
    return !symlinked && separateGitDirLinksTo(gitdir, top);
  }
  if (symlinked) return false;
  const registry = dirname3(samePlace(gitdir));
  if (basename(registry) !== "worktrees" || !sameFilesystemEntry(dirname3(registry), common)) return false;
  try {
    const backLink = readFileSync3(join4(gitdir, "gitdir"), "utf8").trim();
    if (!backLink) return false;
    const named = resolve3(gitdir, backLink);
    return basename(named) === ".git" && sameFilesystemEntry(named, dotGit) && sameFilesystemEntry(dirname3(named), top);
  } catch {
    return false;
  }
}
function separateGitDirLink(gitdir) {
  return join4(gitdir, "hunch", "checkout-root");
}
function separateGitDirLinksTo(gitdir, top) {
  if (insideDirectory(gitdir, top)) return false;
  try {
    const linked = readFileSync3(separateGitDirLink(gitdir), "utf8").trim();
    return !!linked && isAbsolute3(linked) && sameFilesystemEntry(linked, top);
  } catch {
    return false;
  }
}
function claimSeparateGitDir(cwd) {
  const candidate = separateGitDirCandidate(cwd);
  if (!candidate) return "";
  try {
    const link = separateGitDirLink(candidate.gitDir);
    mkdirSync2(dirname3(link), { recursive: true });
    writeFileAtomic(link, `${samePlace(candidate.top)}
`);
  } catch {
    return "";
  }
  return checkoutCommonDir(cwd);
}
function separateGitDirCandidate(cwd) {
  const [top, own, commonOut] = gitSafeIsolated(
    ["-c", "safe.bareRepository=explicit", "rev-parse", "--show-toplevel", "--absolute-git-dir", "--git-common-dir"],
    cwd
  ).split("\n");
  if (!top || !own || !commonOut) return null;
  const common = isAbsolute3(commonOut) ? commonOut : resolve3(cwd, commonOut);
  if (!sameFilesystemEntry(own, common) || !insideDirectory(cwd, top)) return null;
  const dotGit = join4(top, ".git");
  const namesOwn = (file) => {
    try {
      if (!lstatSync2(file).isFile()) return false;
      const named = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync3(file, "utf8"))?.[1];
      return !!named && sameFilesystemEntry(own, resolve3(dirname3(file), named));
    } catch {
      return false;
    }
  };
  if (!namesOwn(dotGit)) return null;
  if (gitSafeIsolated(["config", "--file", join4(own, "config"), "--get", "core.worktree"], own)) return null;
  if (insideDirectory(own, top)) return null;
  try {
    const parentDotGit = join4(dirname3(samePlace(own)), ".git");
    if (lstatSync2(parentDotGit).isDirectory() && sameFilesystemEntry(parentDotGit, own)) return null;
  } catch {
  }
  try {
    const prior = readFileSync3(separateGitDirLink(own), "utf8").trim();
    if (prior && !sameFilesystemEntry(prior, top) && namesOwn(join4(prior, ".git"))) return null;
  } catch {
  }
  return { gitDir: samePlace(own), top };
}
function isLinkedWorktree(cwd) {
  const common = gitCommonDir(cwd);
  const own = gitSafe(["rev-parse", "--absolute-git-dir"], cwd);
  if (!common || !own) return false;
  return !sameFilesystemEntry(own, common);
}
function worktreePaths(root) {
  const out = gitSafe(["worktree", "list", "--porcelain"], root);
  if (!out) return [];
  const paths = [];
  for (const line of out.split("\n")) {
    if (line.startsWith("worktree ")) paths.push(line.slice("worktree ".length).trim());
  }
  return paths;
}
function pathKnownToHistory(root, file) {
  if (!file) return false;
  const out = gitRawSafe(
    ["log", "-n", "1", "--format=", "--name-only", "-z", "--diff-merges=first-parent", "HEAD", "--", `:(literal)${file}`],
    root
  );
  const comparable = posix.normalize(file);
  return !!out && out.split("\0").some((entry) => entry === comparable);
}
function lastRemovalOf(path, cwd) {
  return gitSafe(["log", "-1", "--diff-filter=D", "--no-renames", "--format=%H", "--", `:(literal)${path}`], cwd);
}
function gitUserName(cwd) {
  return process.env.GIT_AUTHOR_NAME?.trim() || gitSafe(["config", "--get", "user.name"], cwd);
}
function gitUserEmail(cwd) {
  return gitSafe(["config", "--get", "user.email"], cwd).trim();
}
function currentBranch(cwd) {
  const b = gitSafe(["rev-parse", "--abbrev-ref", "HEAD"], cwd);
  return b === "HEAD" ? "" : b;
}
function checkedOutBranch(cwd) {
  const ref = gitSafeIsolated(["symbolic-ref", "-q", "HEAD"], cwd);
  return ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : "";
}
function branchWork(cwd, base) {
  const fork = gitSafe(["merge-base", base, "HEAD"], cwd);
  if (!fork) return null;
  const commits = gitSafe(["log", "-n", "200", "--format=%H %ct", `${base}..HEAD`, "--"], cwd).split("\n").filter(Boolean).map((line) => {
    const [sha, at] = line.split(" ");
    return { sha, at: Number(at) * 1e3 };
  });
  const files = gitSafe(["diff", "--name-only", "-z", "--no-renames", fork, "--", ".", ":(exclude).hunch"], cwd).split("\0").filter(Boolean);
  const since2 = Number(gitSafe(["log", "-1", "--format=%ct", fork, "--"], cwd)) * 1e3;
  return { commits, files, ...since2 ? { since: since2 } : {} };
}
function onDefaultBranch(cwd) {
  const branch = currentBranch(cwd);
  if (!branch) return false;
  const remoteHead = gitSafe(["symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"], cwd);
  if (remoteHead) return branch === remoteHead.replace(/^origin\//, "");
  return branch === "main" || branch === "master";
}
var DEPLOY_BRANCH = /^(?:main|master|prod|production|live|stage|staging|preprod|pre-production|uat|(?:release|releases|deploy|hotfix)\/.+)$/i;
function isDeployBranch(branch) {
  return DEPLOY_BRANCH.test(branch);
}
var hasOwnChanges = (root) => gitSafe(["status", "--porcelain", "--", ".", ":(exclude).hunch"], root) !== "";
function hunchDirHasChanges(hunchDir) {
  return memoryPathsOf([
    gitSafeIsolated(["diff", "--name-only", "--relative", "--no-renames", "HEAD", "--", "."], hunchDir),
    gitSafeIsolated(["ls-files", "--others", "--exclude-standard", "--", "."], hunchDir)
  ]).length > 0;
}
function hunchDirChangedPaths(hunchDir) {
  if (gitRawSafeIsolated(["rev-parse", "--verify", "-q", "HEAD^{commit}"], hunchDir) === null) return null;
  const diff = gitRawSafeIsolated(["diff", "--name-only", "-z", "--relative", "--no-renames", "HEAD", "--", "."], hunchDir);
  const others = gitRawSafeIsolated(["ls-files", "--others", "-z", "--exclude-standard", "--", "."], hunchDir);
  if (diff === null || others === null) return null;
  return { all: memoryPathsOfNul([diff, others]), untracked: new Set(memoryPathsOfNul([others])) };
}
function leavesConfigOut(hunchDir) {
  if (!existsSync4(join4(hunchDir, "config.json"))) return false;
  const committed = gitRawSafeIsolated(["show", "HEAD:./config.json"], hunchDir);
  return !ownConfigChange(hunchDir, committed) && (committed !== null || gitRawSafeIsolated(["rev-parse", "--verify", "--quiet", "HEAD"], hunchDir) !== null);
}
function hunchDirUnstagedDeletions(hunchDir) {
  const out = gitRawSafeIsolated(["diff", "--name-only", "-z", "--relative", "--no-renames", "--diff-filter=D", "--", "."], hunchDir);
  return out === null ? null : memoryPathsOfNul([out]);
}
function memoryPathsOfNul(outputs) {
  const paths = outputs.flatMap((out) => out.split("\0")).map((raw) => raw.replace(/\\/g, "/")).filter((path) => path !== "" && path !== "local.json" && !isDerivedStoreArtifact(path));
  return [...new Set(paths)];
}
function memoryPathsOf(outputs) {
  const paths = outputs.flatMap((out) => out.split("\n")).map((raw) => raw.trim().replace(/\\/g, "/")).filter((path) => path !== "" && path !== "local.json" && !isDerivedStoreArtifact(path));
  return [...new Set(paths)];
}
var UNSETTLED_HEAD_PATHS = ["rebase-merge", "rebase-apply", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "BISECT_LOG"];
function gitHeadUnsettled(cwd) {
  const out = gitSafe(["rev-parse", ...UNSETTLED_HEAD_PATHS.flatMap((p) => ["--git-path", p])], cwd);
  if (!out) return null;
  const paths = out.split("\n").map((p) => p.trim()).filter(Boolean);
  if (paths.length !== UNSETTLED_HEAD_PATHS.length) return null;
  if (paths.some((p) => existsSync4(isAbsolute3(p) ? p : resolve3(cwd, p)))) return "git-operation-in-progress";
  return gitSafe(["symbolic-ref", "-q", "HEAD"], cwd) ? null : "detached-head";
}
function commitFiles(sha, cwd) {
  return nulPaths(gitOutputOrNull(commitFilesArgs(sha), cwd));
}
var commitFilesArgs = (sha) => ["-c", "core.quotePath=false", "diff-tree", "--no-commit-id", "--name-only", "-z", "-r", "--root", sha];
function gitMemoryLog(root, limit = 200, pathspecs = [".hunch/"]) {
  return gitSafe(
    ["log", `--max-count=${limit}`, "--no-color", "--relative", `--format=${MEMLOG_FORMAT}`, "--name-status", "--", ...pathspecs],
    root
  );
}
function memoryMoveDiff(sha, root) {
  return gitSafe(["show", "--no-color", "--format=%H%n%an%n%cI%n%s%n", sha, "--", ".hunch/"], root);
}
function pushCurrentBranch(root) {
  try {
    boundedExecFileSync("git", ["-C", root, "push"], { stdout: "ignore", timeout: BRANCH_PUSH_TIMEOUT_MS });
    return true;
  } catch {
    return false;
  }
}
var REVERTABLE_RECORD_DIRS = /* @__PURE__ */ new Set([
  "components",
  "edges",
  "symbols",
  "decisions",
  "bugs",
  "constraints",
  "runbooks",
  "evidence",
  "corpora",
  "policies",
  "proofs",
  "plans",
  "dispositions",
  "shadow"
]);
var REVERTABLE_AUXILIARY_PATHS = /* @__PURE__ */ new Set([
  ".hunch/manifest.json",
  ".hunch/config.json"
]);
var PARTIALLY_MANAGED_GROUNDING_PATHS = /* @__PURE__ */ new Set([
  "AGENTS.md",
  "CLAUDE.md",
  ".github/copilot-instructions.md"
]);
var FULLY_MANAGED_GROUNDING_PATHS = /* @__PURE__ */ new Set([
  ".cursor/rules/hunch.mdc",
  ".windsurf/rules/hunch.md"
]);
var HUNCH_GROUNDING_START = Buffer.from("<!-- HUNCH:START \u2014 auto-generated, do not edit by hand -->", "utf8");
var HUNCH_GROUNDING_END = Buffer.from("<!-- HUNCH:END -->", "utf8");
var HUNCH_GROUNDING_SENTINEL = Buffer.from("\0HUNCH-MANAGED-REGION\0", "utf8");
var MAX_REVERT_GROUNDING_BYTES = 8 * 1024 * 1024;
var REVERT_TRANSFORM_ATTRIBUTES = ["filter", "working-tree-encoding", "ident", "eol", "text", "crlf", "merge"];
function revertGitEnv() {
  const env = foreignRepoEnv(process.env);
  env.GIT_NO_REPLACE_OBJECTS = "1";
  env.GIT_TERMINAL_PROMPT = "0";
  env.GIT_ATTR_NOSYSTEM = "1";
  return env;
}
function revertGitRaw(args, root, env) {
  try {
    return execFileSync2("git", ["-C", root, ...args], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: 5e3
    });
  } catch {
    return null;
  }
}
function revertGit(args, root, env) {
  return revertGitRaw(args, root, env)?.trim() ?? "";
}
function regularBlobAt(ref, path, root, env) {
  const raw = revertGitRaw(["ls-tree", "-z", ref, "--", path], root, env);
  if (raw == null) return null;
  const tab = raw.indexOf("	");
  if (tab < 0 || raw.slice(tab + 1) !== `${path}\0`) return null;
  const header = raw.slice(0, tab).match(/^(100644|100755) blob ([a-f0-9]{40,64})$/i);
  return header ? { mode: header[1], oid: header[2] } : null;
}
function blobBytes(oid, root, env) {
  try {
    return execFileSync2("git", ["-C", root, "cat-file", "blob", oid], {
      maxBuffer: MAX_REVERT_GROUNDING_BYTES,
      stdio: ["ignore", "pipe", "ignore"],
      env,
      timeout: 5e3
    });
  } catch {
    return null;
  }
}
function groundingEnvelope(blob) {
  const start = blob.indexOf(HUNCH_GROUNDING_START);
  if (start < 0 || blob.indexOf(HUNCH_GROUNDING_START, start + HUNCH_GROUNDING_START.length) >= 0) return null;
  const end = blob.indexOf(HUNCH_GROUNDING_END, start + HUNCH_GROUNDING_START.length);
  if (end < 0 || blob.indexOf(HUNCH_GROUNDING_END, end + HUNCH_GROUNDING_END.length) >= 0) return null;
  return Buffer.concat([
    blob.subarray(0, start),
    HUNCH_GROUNDING_SENTINEL,
    blob.subarray(end + HUNCH_GROUNDING_END.length)
  ]);
}
function onlyManagedGroundingChanged(before, after, root, env) {
  if (before.mode !== after.mode) return false;
  const beforeBytes = blobBytes(before.oid, root, env);
  const afterBytes = blobBytes(after.oid, root, env);
  if (!beforeBytes || !afterBytes) return false;
  const beforeEnvelope = groundingEnvelope(beforeBytes);
  const afterEnvelope = groundingEnvelope(afterBytes);
  return !!beforeEnvelope && !!afterEnvelope && beforeEnvelope.equals(afterEnvelope);
}
function groundingAuthoredBytes(blob) {
  const envelope = groundingEnvelope(blob);
  if (!envelope) return null;
  const start = envelope[0] === 239 && envelope[1] === 187 && envelope[2] === 191 ? 3 : 0;
  const out = Buffer.alloc(envelope.length - start);
  let n = 0;
  for (let i = start; i < envelope.length; i++) {
    const byte = envelope[i];
    if (byte === 13) {
      out[n++] = 10;
      if (envelope[i + 1] === 10) i++;
    } else out[n++] = byte;
  }
  return out.subarray(0, n);
}
function onlyHunchBlockDiffers(before, after) {
  const a = groundingAuthoredBytes(before), b = groundingAuthoredBytes(after);
  return !!a && !!b && a.equals(b);
}
var GROUNDING_PATHS = [...FULLY_MANAGED_GROUNDING_PATHS, ...PARTIALLY_MANAGED_GROUNDING_PATHS];
var isGroundingPath = (file) => GROUNDING_PATHS.some((g) => file === g || file.endsWith(`/${g}`));
function commitOnlyRefreshesGrounding(sha, files, root) {
  if (!files.length || !files.every(isGroundingPath)) return false;
  const env = revertGitEnv();
  const prefix = revertGit(["rev-parse", "--show-prefix"], root, env);
  const rel = files.map((f) => f.startsWith(prefix) ? f.slice(prefix.length) : null);
  if (rel.some((f) => f === null || !GROUNDING_PATHS.includes(f))) return false;
  const parent = revertGit(["rev-parse", "--verify", "--quiet", `${sha}^1^{commit}`], root, env);
  for (const path of rel) {
    const after = regularBlobAt(sha, path, root, env);
    if (!after) return false;
    if (FULLY_MANAGED_GROUNDING_PATHS.has(path)) continue;
    if (!PARTIALLY_MANAGED_GROUNDING_PATHS.has(path) || !parent) return false;
    const before = regularBlobAt(parent, path, root, env);
    if (!before || before.mode !== after.mode) return false;
    const beforeBytes = blobBytes(before.oid, root, env);
    const afterBytes = blobBytes(after.oid, root, env);
    if (!beforeBytes || !afterBytes) return false;
    const beforeAuthored = groundingAuthoredBytes(beforeBytes);
    const afterAuthored = groundingAuthoredBytes(afterBytes);
    if (!beforeAuthored || !afterAuthored || !beforeAuthored.equals(afterAuthored)) return false;
  }
  return true;
}
function hunchJsonKind(path) {
  if (REVERTABLE_AUXILIARY_PATHS.has(path)) return "auxiliary";
  const match = path.match(/^\.hunch\/([^/]+)\/([A-Za-z0-9][A-Za-z0-9._-]*\.json)$/);
  if (!match || !REVERTABLE_RECORD_DIRS.has(match[1])) return null;
  if ((match[1] === "symbols" || match[1] === "edges") && match[2] !== "index.json") return null;
  return "record";
}
function pathsHaveTransformAttributes(paths, root, env) {
  if (!paths.length) return false;
  const raw = revertGitRaw(["check-attr", "-z", ...REVERT_TRANSFORM_ATTRIBUTES, "--", ...paths], root, env);
  if (raw == null) return true;
  const fields = raw.split("\0");
  if (fields.at(-1) === "") fields.pop();
  if (fields.length !== paths.length * REVERT_TRANSFORM_ATTRIBUTES.length * 3) return true;
  for (let index = 0; index < fields.length; index += 3) {
    const attribute = fields[index + 1];
    const value = fields[index + 2];
    if (!attribute || value == null || !REVERT_TRANSFORM_ATTRIBUTES.includes(attribute)) return true;
    if (value !== "unspecified" && value !== "unset") return true;
  }
  return false;
}
function revertableMemoryMove(sha, root) {
  const env = revertGitEnv();
  if (!/^[a-f0-9]{7,64}$/i.test(sha)) return null;
  const commit = revertGit(["rev-parse", "--verify", "--quiet", `${sha}^{commit}`], root, env);
  if (!/^[a-f0-9]{40,64}$/i.test(commit)) return null;
  if (revertGitRaw(["status", "--porcelain=v1", "-z", "--untracked-files=all"], root, env) !== "") return null;
  const row = revertGit(["rev-list", "--parents", "-n", "1", commit], root, env).split(/\s+/).filter(Boolean);
  if (row[0] !== commit || row.length > 2) return null;
  const parent = row[1] ?? null;
  try {
    execFileSync2("git", ["-C", root, "merge-base", "--is-ancestor", commit, "HEAD"], { stdio: "ignore", env, timeout: 5e3 });
  } catch {
    return null;
  }
  const raw = revertGitRaw(["diff-tree", "--root", "--no-commit-id", "--name-status", "-r", "-z", commit], root, env);
  if (raw == null) return null;
  const fields = raw.split("\0").filter((field) => field !== "");
  let sawMemoryRecord = false;
  const paths = [];
  for (let index = 0; index < fields.length; ) {
    const status = fields[index++];
    if (status !== "A" && status !== "M") return null;
    const path = fields[index++];
    if (!path) return null;
    paths.push(path);
    const parts = path.split("/");
    if (parts.some((part) => !part || part === "." || part === "..")) return null;
    const after = regularBlobAt(commit, path, root, env);
    if (!after) return null;
    const before = status === "M" && parent ? regularBlobAt(parent, path, root, env) : null;
    if (status === "M" && !before) return null;
    const memoryKind = hunchJsonKind(path);
    if (memoryKind) {
      sawMemoryRecord ||= memoryKind === "record";
      continue;
    }
    if (FULLY_MANAGED_GROUNDING_PATHS.has(path)) continue;
    if (PARTIALLY_MANAGED_GROUNDING_PATHS.has(path)) {
      if (status !== "M" || !before || !onlyManagedGroundingChanged(before, after, root, env)) return null;
      continue;
    }
    return null;
  }
  if (!sawMemoryRecord || pathsHaveTransformAttributes(paths, root, env)) return null;
  return { commit, paths };
}
function revertMemoryMove(sha, root) {
  const target = revertableMemoryMove(sha, root);
  if (!target) return false;
  const env = revertGitEnv();
  try {
    if (revertGitRaw(["status", "--porcelain=v1", "-z", "--untracked-files=all"], root, env) !== "") return false;
    if (pathsHaveTransformAttributes(target.paths, root, env)) return false;
    const hooksDir2 = disabledHooksDir(root);
    if (!hooksDir2) return false;
    execFileSync2("git", [
      "-C",
      root,
      "-c",
      `core.hooksPath=${hooksDir2}`,
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.autocrlf=false",
      "-c",
      "core.eol=lf",
      "-c",
      "core.safecrlf=false",
      "revert",
      "--no-edit",
      "--no-gpg-sign",
      target.commit
    ], { stdio: "ignore", env, timeout: 15e3 });
    return true;
  } catch {
    try {
      execFileSync2("git", [
        "-C",
        root,
        "-c",
        "commit.gpgsign=false",
        "-c",
        "core.autocrlf=false",
        "-c",
        "core.eol=lf",
        "-c",
        "core.safecrlf=false",
        "revert",
        "--abort"
      ], { stdio: "ignore", env, timeout: 5e3 });
    } catch {
    }
    return false;
  }
}
function commitMeta(sha, cwd) {
  const raw = gitSafe(["show", "-s", "--format=%H%x1f%h%x1f%s%x1f%b%x1f%an%x1f%aI", sha], cwd);
  if (!raw) return null;
  const [full = "", short = "", subject = "", body = "", author = "", date = ""] = raw.split("");
  return { sha: full, shortSha: short, subject, body, author, date, files: commitFiles(sha, cwd) };
}
function commitMessages(shas, cwd) {
  const out = /* @__PURE__ */ new Map();
  const wanted = [...new Set(shas)].filter((s) => /^[0-9a-f]{7,64}$/i.test(s));
  for (let i = 0; i < wanted.length; i += 200) {
    const batch = wanted.slice(i, i + 200);
    const raw = gitSafe(["log", "--no-walk=unsorted", "--ignore-missing", "--no-show-signature", "--format=%H%x1f%s%x1f%b%x1e", ...batch, "--"], cwd);
    for (const row of raw.split("")) {
      const [full = "", subject = "", body = ""] = row.replace(/^\n/, "").split("");
      if (full) {
        for (const sha of batch) if (full.startsWith(sha.toLowerCase())) out.set(sha, { subject, body });
      }
    }
  }
  return out;
}
function commitsSaying(patterns, after, refs, cwd) {
  const raw = gitSafe(["log", "--topo-order", "--no-show-signature", "-E", ...patterns.map((p) => `--grep=${p}`), ...since(after), "--format=%H%x1f%ct%x1f%s%x1f%b%x1e", ...refs, "--"], cwd);
  return raw.split("").flatMap((row) => {
    const [sha = "", at = "", subject = "", body = ""] = row.replace(/^\n/, "").split("");
    return sha ? [{ sha, at: Number(at) * 1e3, subject, body }] : [];
  });
}
var since = (after) => after > 0 ? [`--since=${Math.floor(after / 1e3) - 1}`] : [];
var commitsOf = (file, max, cwd) => gitSafe(["log", `-${max}`, "--format=%H", "--", file], cwd).split("\n").filter(Boolean);
function changedSince(files, after, cwd) {
  const out = /* @__PURE__ */ new Map();
  if (!files.length) return out;
  const raw = gitRawSafeIsolated(["--literal-pathspecs", "log", ...since(after), "--no-renames", "--name-only", "-z", "--format=%x01%ct", "--", ...files], cwd) ?? "";
  for (const entry of raw.split("").slice(1)) {
    const [at = "", ...names] = entry.split(/[\0\n]+/).filter(Boolean);
    for (const f of names) out.set(f, Math.max(out.get(f) ?? 0, Number(at) * 1e3));
  }
  return out;
}
function firstParent(sha, cwd) {
  const row = gitSafe(["rev-list", "--parents", "-n", "1", sha], cwd);
  const parts = row.split(/\s+/).filter(Boolean);
  return parts.length > 1 ? parts[1] : null;
}
function fileAtRef(ref, file, cwd) {
  return gitRawSafe(["show", `${ref}:${file}`], cwd);
}
function headsAt(ref, files, cwd) {
  return new Map(files.map((file) => [file, (fileAtRef(ref, file, cwd) ?? fileAtRef(`${ref}^`, file, cwd) ?? "").slice(0, 600)]));
}
function notebookChange(ref, file, cwd) {
  const cells = (at) => (notebookSource(fileAtRef(at, file, cwd) ?? "") ?? "").split("\n");
  const was = cells(`${ref}^`), is = cells(ref);
  let head = 0, tail = 0;
  while (head < was.length && head < is.length && was[head] === is[head]) head++;
  while (tail < was.length - head && tail < is.length - head && was.at(-1 - tail) === is.at(-1 - tail)) tail++;
  const gone2 = was.slice(head, was.length - tail), come = is.slice(head, is.length - tail);
  return gone2.length || come.length ? `@@ -${head + 1},${gone2.length} +${head + 1},${come.length} @@
${[...gone2.map((l) => `-${l}`), ...come.map((l) => `+${l}`)].join("\n")}
` : "";
}
function filesNaming(ref, names, cwd) {
  const out = new Map(names.map((name) => [name, /* @__PURE__ */ new Set()]));
  if (!names.length) return out;
  try {
    const text = execFileSync2(
      "git",
      ["-C", cwd, "-c", "core.quotePath=false", "-c", "grep.lineNumber=false", "-c", "grep.column=false", "grep", "-IowzF", "--no-color", "--full-name", ...names.flatMap((name) => ["-e", name]), ref, "--"],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 3e4, stdio: ["ignore", "pipe", "ignore"] }
    );
    for (const line of text.split("\n")) {
      const cut = line.indexOf("\0");
      if (cut > 0) out.get(line.slice(cut + 1))?.add(line.slice(ref.length + 1, cut));
    }
    return out;
  } catch (error) {
    return error.status === 1 ? out : null;
  }
}
function commitChanges(sha, cwd) {
  const raw = gitRawSafe(["diff-tree", "--root", "--no-commit-id", "--name-status", "-r", "-M", "-z", sha], cwd);
  if (raw == null) return [];
  const fields = raw.split("\0").filter((v) => v !== "");
  const out = [];
  for (let i = 0; i < fields.length; ) {
    const code = fields[i++];
    const kind = code[0];
    if (kind === "R" || kind === "C") {
      const before = fields[i++] ?? null;
      const after = fields[i++] ?? null;
      if (before && after) out.push({ status: kind === "R" ? "renamed" : "copied", before, after });
      continue;
    }
    const file = fields[i++] ?? null;
    if (!file) continue;
    if (kind === "A") out.push({ status: "added", before: null, after: file });
    else if (kind === "D") out.push({ status: "deleted", before: file, after: null });
    else out.push({ status: "modified", before: file, after: file });
  }
  return out;
}
var DEFAULT_RANGE_CAP = 500;
function mergeRangeChanges(oldRef, newRef, cwd, maxCount = DEFAULT_RANGE_CAP) {
  const raw = gitSafe(["rev-list", "--abbrev-commit", `--max-count=${maxCount}`, `${oldRef}..${newRef}`], cwd);
  if (!raw) return [];
  const shas = raw.split("\n").map((s) => s.trim()).filter(Boolean).reverse();
  return shas.map((sha) => ({
    sha,
    files: commitChanges(sha, cwd).filter((c) => c.status !== "deleted").map((c) => c.after ?? c.before).filter((f) => !!f)
  }));
}
var HEX_COMMIT_RE = /^[0-9a-f]{7,64}$/i;
function changedLinesByCommit(log) {
  const out = /* @__PURE__ */ new Map();
  let commit = null, file = "", header = false;
  for (const line of log.split("\n")) {
    if (line.startsWith("")) {
      out.set(line.slice(1).trim(), commit = /* @__PURE__ */ new Map());
      header = true;
      continue;
    }
    if (line.startsWith("diff --git ")) {
      header = true;
      file = line;
      continue;
    }
    if (line.startsWith("@@")) {
      header = false;
      continue;
    }
    if (header || !commit || line[0] !== "+" && line[0] !== "-") continue;
    const text = line.slice(1).replace(/\s+/g, " ").trim();
    if (text.length < 4) continue;
    let lines = commit.get(file);
    if (!lines) commit.set(file, lines = /* @__PURE__ */ new Set());
    lines.add(line[0] + text);
  }
  return out;
}
var CARRIES_SHARE = 0.5;
function commitsCarrying(sha, tip, cwd) {
  const log = ["-c", "core.quotePath=true", "log", "-p", "-U0", "--no-renames", "--no-ext-diff", "--no-textconv", "--no-color", "--src-prefix=a/", "--dst-prefix=b/", "--format=%x1e%h"];
  try {
    if (!HEX_COMMIT_RE.test(sha) || !isCompleteRepo(cwd)) return null;
    const opts = { cwd, encoding: "utf8", timeout: 3e4, maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] };
    const base = execFileSync2("git", ["merge-base", sha, tip], opts).trim();
    const own = [...changedLinesByCommit(execFileSync2("git", [...log, "--no-walk", sha, "--"], opts)).values()][0];
    const total = [...own?.values() ?? []].reduce((sum, lines) => sum + lines.size, 0);
    if (!base || !own || !total) return null;
    const files = execFileSync2("git", ["diff-tree", "--root", "--no-commit-id", "--name-only", "--no-renames", "-r", "-z", sha], opts).split("\0").filter(Boolean);
    const since2 = execFileSync2("git", ["--literal-pathspecs", ...log, "--no-merges", `${base}..${tip}`, "--", ...files], opts);
    const carrying = [];
    for (const [commit, theirs] of changedLinesByCommit(since2)) {
      let kept = 0;
      for (const [file, lines] of own) for (const line of lines) if (theirs.get(file)?.has(line)) kept++;
      if (kept / total >= CARRIES_SHARE) carrying.push(commit);
    }
    return carrying;
  } catch {
    return null;
  }
}
function commitsExist(shas, cwd) {
  if (!shas.length) return /* @__PURE__ */ new Set();
  const valid = shas.filter((s) => HEX_COMMIT_RE.test(s));
  if (!valid.length) return /* @__PURE__ */ new Set();
  let out;
  try {
    out = execFileSync2("git", ["-C", cwd, "cat-file", "--batch-check"], {
      input: valid.map((s) => `${s}^{commit}`).join("\n") + "\n",
      encoding: "utf8",
      timeout: 1e4,
      stdio: ["pipe", "pipe", "ignore"],
      maxBuffer: 16 * 1024 * 1024
    });
  } catch {
    return null;
  }
  const lines = out.split("\n");
  const found = /* @__PURE__ */ new Set();
  valid.forEach((sha, i) => {
    if (lines[i] !== void 0 && !/\bmissing$/.test(lines[i].trim())) found.add(sha);
  });
  return found;
}
function absentInCommit(asked, cwd) {
  const known = asked.length ? commitsExist([...new Set(asked.map((a) => a.commit))], cwd) : null;
  const names = [...new Set(asked.filter((a) => known?.has(a.commit) && !/[\r\n]/.test(a.file)).map((a) => `${a.commit}:${a.file}`))];
  if (!names.length) return /* @__PURE__ */ new Set();
  try {
    const out = execFileSync2("git", ["-C", cwd, "cat-file", "--batch-check"], { input: `${names.join("\n")}
`, encoding: "utf8", timeout: 1e4, stdio: ["pipe", "pipe", "ignore"], maxBuffer: 16 * 1024 * 1024 }).split("\n");
    return new Set(names.filter((_, i) => / missing$/.test(out[i] ?? "")));
  } catch {
    return /* @__PURE__ */ new Set();
  }
}
function isCompleteRepo(cwd) {
  try {
    return execFileSync2("git", ["rev-parse", "--is-shallow-repository"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5e3 }).trim() === "false";
  } catch {
    return false;
  }
}
function objectAbsent(commit, cwd) {
  try {
    const opts = { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5e3 };
    const format = execFileSync2("git", ["rev-parse", "--show-object-format"], opts).trim();
    if (commit.length > (format === "sha256" ? 64 : 40)) return false;
    return execFileSync2("git", ["rev-parse", `--disambiguate=${commit}`], opts).trim() === "";
  } catch {
    return false;
  }
}
function commitRepairStatus(commit, ref, cwd, opts2 = {}) {
  if (!HEX_COMMIT_RE.test(commit)) return "unresolvable";
  const opts = { cwd, stdio: "ignore", timeout: 5e3 };
  try {
    execFileSync2("git", ["cat-file", "-e", `${commit}^{commit}`], opts);
  } catch (e) {
    const err = e;
    if (err.code === "ENOENT" || err.code === "ENOTDIR") return "unresolvable";
    if (typeof err.status === "number") return opts2.probeMissing !== false && isCompleteRepo(cwd) && objectAbsent(commit, cwd) ? "missing" : "unresolvable";
    return "unknown";
  }
  try {
    execFileSync2("git", ["merge-base", "--is-ancestor", commit, ref], opts);
    return "current";
  } catch (e) {
    return e.status === 1 ? "orphaned" : "unknown";
  }
}
function commitRepairStatusAgainst(commit, refs, cwd, opts2 = {}) {
  for (const ref of new Set(refs)) {
    const status = commitRepairStatus(commit, ref, cwd, opts2);
    if (status !== "orphaned") return status;
  }
  return "orphaned";
}
function commitPatchIds(shas, cwd) {
  const out = /* @__PURE__ */ new Map();
  const exists = commitsExist([...new Set(shas)], cwd);
  const valid = exists ? [...exists] : [];
  if (!valid.length) return out;
  let ids;
  const env = { ...process.env };
  delete env.GIT_DIFF_OPTS;
  try {
    const log = execFileSync2(
      "git",
      ["-c", "core.quotePath=true", "-c", "diff.suppressBlankEmpty=false", "-C", cwd, "log", "--stdin", "--no-walk=unsorted", "--format=%H", "-p", "--no-merges", "--binary", "--full-index", "--no-renames", "--no-ext-diff", "--no-textconv", "-U3", "--inter-hunk-context=0", "--diff-algorithm=myers", "--no-color", "--indent-heuristic", "--submodule=short", "--src-prefix=a/", "--dst-prefix=b/", "--"],
      { env, input: valid.join("\n") + "\n", maxBuffer: 256 * 1024 * 1024, timeout: 3e4, stdio: ["pipe", "pipe", "ignore"] }
    );
    if (!log.byteLength) return out;
    ids = execFileSync2("git", ["-C", cwd, "patch-id", "--stable"], { input: log, encoding: "utf8", maxBuffer: 16 * 1024 * 1024, timeout: 3e4, stdio: ["pipe", "pipe", "ignore"] });
  } catch {
    return out;
  }
  for (const line of ids.split("\n")) {
    const [patchId = "", commit = ""] = line.trim().split(/\s+/);
    if (!/^[0-9a-f]{40,64}$/.test(patchId)) continue;
    for (const sha of valid) if (commit.startsWith(sha.toLowerCase())) out.set(sha, patchId);
  }
  return out;
}
var DIFF_NOISE = [
  ":(exclude,glob)**/package-lock.json",
  ":(exclude,glob)**/npm-shrinkwrap.json",
  ":(exclude,glob)**/pnpm-lock.yaml",
  ":(exclude,glob)**/go.sum",
  ":(exclude,glob)**/*.lock",
  ":(exclude,glob)**/dist/**",
  ":(exclude,glob)**/build/**",
  ":(exclude,glob)**/out/**",
  ":(exclude,glob)**/coverage/**",
  ":(exclude,glob)**/.next/**",
  ":(exclude,glob)**/node_modules/**",
  ":(exclude,glob)**/vendor/**",
  // the Hunch's OWN machine-generated records — re-synthesizing a commit that
  // wrote them would be circular noise, and they're large (JSON per record).
  ":(exclude,glob)**/.hunch/**",
  ":(exclude,glob)**/*.min.js",
  ":(exclude,glob)**/*.map",
  ":(exclude,glob)**/*.snap",
  ":(exclude,glob)**/__snapshots__/**",
  ":(exclude,glob)**/*.generated.*"
];
var SYNTHESIS_DIFF_BUDGET = 6e4;
function capDiff(out, maxBytes) {
  return out.length > maxBytes ? out.slice(0, maxBytes) + `
${DIFF_TRUNCATED_LINE}` : out;
}
var GATE_DIFF_MAX_BUFFER = 256 * 1024 * 1024;
var GATE_DIFF_FLAGS = ["-M", "--no-ext-diff", "--no-textconv", "--no-color", "--unified=2", "--src-prefix=a/", "--dst-prefix=b/"];
function gateDiff(args, cwd, what) {
  const out = gitOutputOrNull(["-c", "core.quotePath=false", ...args], cwd, GATE_DIFF_MAX_BUFFER);
  return out === null ? { diff: "", incomplete: `git could not produce the ${what} diff (git error, or output over ${GATE_DIFF_MAX_BUFFER / (1024 * 1024)} MB)` } : { diff: out };
}
function quoteDiffPath(path) {
  if (!/["\\\x00-\x1f\x7f]/.test(path)) return path;
  const named = { '"': '\\"', "\\": "\\\\", "	": "\\t", "\n": "\\n", "\r": "\\r" };
  let out = "";
  for (const ch of path) {
    const code = ch.charCodeAt(0);
    if (named[ch]) out += named[ch];
    else if (code < 32 || code === 127) out += "\\" + code.toString(8).padStart(3, "0");
    else out += ch;
  }
  return `"${out}"`;
}
function readGate({ commit, base, working, head = "HEAD" }, cwd) {
  if (commit) {
    const files = gitOutputOrNull(commitFilesArgs(commit), cwd);
    if (files === null) throw new Error(`git could not list what commit ${commit} changed. ${FETCH_ALL}`);
    return { files: nulPaths(files), gate: { ...commitGateDiff(commit, cwd), texts: changeTexts(cwd, `${commit}^`, commit), folderGone: folderGone(cwd, commit), ...recordFileChanges(`${commit}^`, commit, `${commit}^`, cwd), signoffs: () => signoffFacts(`${commit}^`, commit, `${commit}^`, cwd) } };
  }
  if (base) {
    const start = gitSafe(["merge-base", base, head], cwd);
    const files = start ? rangeFilesOrNull(base, cwd, head) : null;
    if (files === null) throw new Error(`git could not compare ${head} with ${base}: this checkout does not hold their common history. ${FETCH_ALL}`);
    return { files, gate: { ...rangeGateDiff(base, cwd, head), texts: changeTexts(cwd, start, head), folderGone: folderGone(cwd, head), ...recordFileChanges(base, head, start, cwd), signoffs: () => signoffFacts(base, head, start, cwd) } };
  }
  if (working) return { files: workingFiles(cwd), gate: { ...workingGateDiff(cwd), texts: changeTexts(cwd, "HEAD", null), folderGone: (folder) => !existsSync4(join4(cwd, folder)) } };
  const staged = gitOutputOrNull(stagedFilesArgs, cwd);
  if (staged === null && isGitRepo(cwd)) throw new Error("git could not list the staged files");
  return { files: nulPaths(staged), gate: { ...stagedGateDiff(cwd), texts: changeTexts(cwd, "HEAD", ":0"), folderGone: folderGone(cwd, null) } };
}
function folderGone(cwd, rev) {
  const known = /* @__PURE__ */ new Map();
  return (folder) => {
    let is = known.get(folder);
    if (is === void 0) known.set(folder, is = !filesUnder(folder, rev, cwd)?.length);
    return is;
  };
}
function filesUnder(folder, rev, cwd) {
  const args = rev === null ? ["ls-files", "--full-name", "-z", "--", `:(top,literal)${folder}`] : ["ls-tree", "-r", "-z", "--name-only", "--full-tree", rev, "--", `${folder}/`];
  const out = gitOutputOrNull(args, cwd);
  return out === null ? null : nulPaths(out);
}
var FETCH_ALL = "Fetch the full history first (git fetch --unshallow, or fetch-depth: 0 in GitHub Actions).";
function changeTexts(cwd, before, after) {
  const side = (read) => {
    const known = /* @__PURE__ */ new Map();
    return (files) => {
      const missing = [...new Set(files)].filter((f) => !known.has(f));
      if (missing.length) for (const [f, text] of read(missing)) known.set(f, text);
      return known;
    };
  };
  let readWorking;
  let gone2;
  return {
    before: side((files) => blobTexts(before, files, cwd)),
    after: side((files) => {
      if (after !== null) return blobTexts(after, files, cwd);
      readWorking ??= createRepoFileReader(cwd);
      const missing = () => gone2 === void 0 ? gone2 = isGitRepoRoot(cwd) ? "" : null : gone2;
      return new Map(files.map((f) => [f, existsSync4(join4(cwd, f)) ? readWorking(f) ?? (startsBinary(join4(cwd, f)) ? "\0" : null) : missing()]));
    })
  };
}
function startsBinary(path) {
  try {
    if (!lstatSync2(path).isFile()) return false;
    const fd = openSync(path, "r");
    try {
      const head = Buffer.alloc(8e3);
      return head.subarray(0, readSync(fd, head, 0, 8e3, 0)).includes(0);
    } finally {
      closeSync(fd);
    }
  } catch {
    return false;
  }
}
function blobTexts(rev, files, cwd) {
  const out = new Map(files.map((f) => [f, null]));
  const asked = files.filter((f) => !/[\r\n]/.test(f));
  for (let i = 0; i < asked.length; i += 200) {
    const batch = asked.slice(i, i + 200);
    let raw;
    try {
      raw = execFileSync2("git", ["cat-file", "--batch"], { cwd, env: initiatorChildEnv(), input: batch.map((f) => `${rev}:${f}
`).join(""), maxBuffer: GATE_DIFF_MAX_BUFFER, stdio: ["pipe", "pipe", "ignore"] });
    } catch {
      continue;
    }
    let pos = 0;
    for (const f of batch) {
      const nl = raw.indexOf(10, pos);
      if (nl < 0) break;
      const size = /^[0-9a-f]+ (\w+) (\d+)$/.exec(raw.toString("utf8", pos, nl));
      pos = nl + 1;
      if (!size) {
        out.set(f, "");
        continue;
      }
      out.set(f, size[1] === "blob" ? raw.toString("utf8", pos, pos + Number(size[2])) : "");
      pos += Number(size[2]) + 1;
    }
  }
  return out;
}
var RECORD_DIRS = [".hunch/constraints/", ".hunch/decisions/", ".hunch/policies/"];
var recordsAt = (rev, cwd) => new Map(nulPaths(gitOutputOrNull(["ls-tree", "-z", rev, "--", ...RECORD_DIRS], cwd)).flatMap((row) => {
  const m = /^\d+ blob ([0-9a-f]+)\t(?:.*\/)?([^/]+\/[^/]+\.json)$/.exec(row);
  return m ? [[m[2], m[1]]] : [];
}));
function schemaVersionAt(rev, cwd) {
  try {
    return JSON.parse(fileAtRef(rev, "./.hunch/manifest.json", cwd) ?? "").schema_version ?? BASELINE_VERSION;
  } catch {
    return BASELINE_VERSION;
  }
}
function signoffFacts(base, head, start, cwd) {
  const CONFIG = "./.hunch/config.json", list = fileAtRef(base, CONFIG, cwd);
  if (!approversIn(list)) return null;
  const by = (...args) => gitSafe(["log", "--format=%H %ae", ...args], cwd).split("\n").filter(Boolean);
  const was = recordsAt(base, cwd), began = recordsAt(start, cwd), is = recordsAt(head, cwd);
  const names = [...is.keys()].filter((n) => !was.has(n) && began.get(n) !== is.get(n)), path = (n) => `./.hunch/${n}`;
  const texts = blobTexts(head, names.map(path), cwd), version = names.length ? schemaVersionAt(head, cwd) : BASELINE_VERSION;
  return {
    config: { base: list, start: start === base ? list : fileAtRef(start, CONFIG, cwd), head: fileAtRef(head, CONFIG, cwd) },
    configCommits: by(`${start}..${head}`, "--", CONFIG).map((row) => {
      const [sha, email = ""] = row.split(" ");
      return { before: fileAtRef(`${sha}^`, CONFIG, cwd), after: fileAtRef(sha, CONFIG, cwd), by: email };
    }),
    added: names.map((n) => ({ kind: n.split("/")[0], name: n.split("/")[1], base: "", head: texts.get(path(n)) ?? "", touched: true, version })),
    lastBy: (name) => by("-1", `${start}..${head}`, "--", path(name))[0]?.split(" ")[1] ?? null
  };
}
function recordFileChanges(base, head, start, cwd) {
  const was = recordsAt(base, cwd), is = recordsAt(head, cwd);
  const names = [...was.keys()].filter((n) => was.get(n) !== is.get(n));
  if (!names.length) return {};
  const began = start === base ? was : recordsAt(start, cwd);
  const path = (name) => `./.hunch/${name}`;
  const before = blobTexts(base, names.map(path), cwd), after = blobTexts(head, names.filter((n) => is.has(n)).map(path), cwd);
  const version = schemaVersionAt(base, cwd);
  const of = (kind) => names.filter((n) => n.startsWith(`${kind}/`)).map((n) => ({ name: n.slice(kind.length + 1), base: before.get(path(n)) ?? "", head: after.get(path(n)) ?? "", touched: began.get(n) !== is.get(n), version }));
  return { rules: of("constraints"), decisions: of("decisions"), policies: of("policies"), baseRev: base };
}
function filesAtRev(rev, dirs, cwd) {
  const names = nulPaths(gitOutputOrNull(["ls-tree", "-r", "-z", "--name-only", rev, "--", ...dirs], cwd));
  return blobTexts(rev, names.map((n) => `./${n}`), cwd);
}
function commitGateDiff(sha, cwd) {
  return gateDiff(["show", sha, "--format=", ...GATE_DIFF_FLAGS], cwd, `commit ${sha}`);
}
function commitDiff(sha, cwd, maxBytes = SYNTHESIS_DIFF_BUDGET, found) {
  let out = gitSafe(["-c", "core.quotePath=false", "show", sha, "--no-color", "--format=", "--unified=2", "--", ...DIFF_NOISE], cwd);
  if (out.includes(".ipynb")) out = out.split(/^(?=diff --git )/m).map((part) => {
    const file = /^diff --git a\/.*? b\/(.*\.ipynb)$/m.exec(part)?.[1], at = part.search(/^@@ /m);
    return file && at >= 0 ? part.slice(0, at) + notebookChange(sha, file, cwd) : part;
  }).join("");
  const clean = diffWithoutSecrets(out);
  for (const value of clean.found) found?.add(value);
  return capDiff(clean.diff, maxBytes);
}
function linesAddedToDocs(sha, cwd) {
  const out = /* @__PURE__ */ new Map();
  let own = null;
  for (const line of gitSafe(["-c", "core.quotePath=false", "show", sha, "--no-color", "--no-ext-diff", "--src-prefix=a/", "--dst-prefix=b/", "--format=", "--unified=0", "--", ":(icase)*.md", ":(icase)*.mdx"], cwd).split(/\r?\n/)) {
    if (line.startsWith("diff --git ")) own = null;
    else if (!own && line.startsWith("+++ b/")) out.set(line.slice(6).replace(/\t$/, ""), own = /* @__PURE__ */ new Set());
    else if (own && line.startsWith("+") && line.length > 12) own.add(line.slice(1).trim());
  }
  return out;
}
function commitThatAdded(rel, cwd) {
  return gitSafe(["log", "-1", "--diff-filter=A", "--format=%H", "--", rel], cwd).trim() || null;
}
var MAX_LOOKED_UP = 60;
var MAX_MOVES = 5;
function whereMoved(names, known, cwd) {
  const found = /* @__PURE__ */ new Map();
  let left = new Map(names.filter((n) => !/[*?[\]\\]/.test(n)).slice(0, MAX_LOOKED_UP).map((n) => [n, n]));
  for (let step = 0; left.size && step < MAX_MOVES; step++) {
    const wanted = [...new Set(left.values())];
    const log = gitRawSafeIsolated(["log", "--diff-filter=D", "--no-renames", "--name-only", "-z", "--format=%x01%H", "--", ...wanted.map((n) => step ? `:(literal)${n}` : `:(glob)**/${n}`)], cwd) ?? "";
    const goneIn = /* @__PURE__ */ new Map();
    for (const entry of log.split("").slice(1)) {
      const [sha, ...files] = entry.split(/[\0\n]+/).filter(Boolean);
      for (const f of files) if (!goneIn.has(f)) goneIn.set(f, sha);
    }
    const next = /* @__PURE__ */ new Map(), renamed = /* @__PURE__ */ new Map();
    for (const [name, path] of left) {
      const fits = [...goneIn.keys()].filter((f) => f === path || !step && f.endsWith(`/${path}`));
      if (fits.length !== 1) continue;
      const sha = goneIn.get(fits[0]);
      if (!renamed.has(sha)) {
        const parts = (gitRawSafeIsolated(["diff-tree", "-r", "-M", "-z", "--diff-filter=R", "--name-status", "--no-commit-id", sha], cwd) ?? "").split("\0");
        const pairs = /* @__PURE__ */ new Map();
        for (let i = 0; i + 2 < parts.length; i += 3) pairs.set(parts[i + 1], parts[i + 2]);
        renamed.set(sha, pairs);
      }
      const to = renamed.get(sha).get(fits[0]);
      if (to && known.has(to)) found.set(name, to);
      else if (to) next.set(name, to);
    }
    left = next;
  }
  return found;
}
function docAge(rel, files, cwd) {
  const [sha, date] = gitSafe(["log", "-1", "--format=%H %cs", "--", rel], cwd).trim().split(" ");
  if (!sha || !date) return null;
  return { date, since: files.length ? Number(gitSafe(["--literal-pathspecs", "rev-list", "--count", `${sha}..HEAD`, "--", ...files], cwd).trim()) || 0 : 0 };
}
function hasOwnCommits(cwd) {
  const email = (process.env.GIT_AUTHOR_EMAIL ?? gitSafe(["config", "user.email"], cwd)).trim();
  if (!email) return false;
  try {
    return !!execFileSync2("git", ["log", "-1", "--fixed-strings", `--author=<${email}>`, "--format=%H"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 1500 }).trim();
  } catch {
    return false;
  }
}
function writtenByMe(rel, cwd) {
  const author = gitSafe(["log", "-1", "--format=%ae", "--", rel], cwd).trim();
  return !author || author === gitSafe(["config", "user.email"], cwd).trim();
}
var MAX_FIX_FILES = 20;
var MAX_FIX_RANGES = 60;
var MAX_FIX_LINES = 400;
function fixedOrigins(sha, cwd) {
  if (!isCompleteRepo(cwd) || gitSafe(["rev-list", "--parents", "-n", "1", sha], cwd).split(" ").length !== 2) return [];
  const diff = gitSafe(["-c", "core.quotePath=false", "diff", "--no-color", "--no-ext-diff", "-M", "-w", "--unified=0", `${sha}^`, sha, "--", ...DIFF_NOISE], cwd);
  const ranges = /* @__PURE__ */ new Map();
  let file = "", total = 0, count = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("--- ")) file = line.startsWith("--- a/") ? line.slice(6).replace(/\t$/, "") : "";
    const m = /^@@ -(\d+)(?:,(\d+))? /.exec(line);
    if (!m || !file) continue;
    const n = m[2] === void 0 ? 1 : Number(m[2]);
    if (!n) continue;
    total += n;
    count++;
    ranges.set(file, [...ranges.get(file) ?? [], `${m[1]},+${n}`]);
  }
  if (!total || total > MAX_FIX_LINES || count > MAX_FIX_RANGES || ranges.size > MAX_FIX_FILES) return [];
  const lines = /* @__PURE__ */ new Map();
  for (const [path, at] of ranges) {
    const blame = gitSafe(["blame", "-w", "--line-porcelain", ...at.flatMap((r) => ["-L", r]), `${sha}^`, "--", path], cwd);
    let from = "";
    for (const row of blame.split("\n")) {
      const head = /^([0-9a-f]{40,64}) \d+ \d+/.exec(row);
      if (head) from = head[1];
      else if (row.startsWith("	") && /[\p{L}\p{N}]/u.test(row)) lines.set(from, (lines.get(from) ?? 0) + 1);
    }
  }
  return [...lines].map(([origin, n]) => ({ sha: origin, lines: n })).sort((a, b) => b.lines - a.lines);
}
function linesWritten(sha, cwd) {
  const diff = gitSafe(["-c", "core.quotePath=false", "show", sha, "--no-color", "--no-ext-diff", "-M", "-w", "--unified=0", "--format=", "--", ...DIFF_NOISE], cwd);
  let n = 0, inHunk = false;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) inHunk = false;
    else if (line.startsWith("@@ ")) inHunk = true;
    else if (inHunk && line.startsWith("+") && /[\p{L}\p{N}]/u.test(line)) n++;
  }
  return n;
}
function firstCommitForFile(file, cwd) {
  const added = gitSafe(["log", "--diff-filter=A", "--format=%H", "--", file], cwd).split("\n").find(Boolean);
  if (added) return added;
  return gitSafe(["log", "--reverse", "--format=%H", "--", file], cwd).split("\n").find(Boolean) ?? "";
}
function lastChangeDate(file, cwd, rev) {
  return gitSafe(["log", "-1", "--format=%aI", ...rev ? [rev] : [], "--", file], cwd);
}
function parallelLastChange(cwd, concurrency = Math.min(16, availableParallelism())) {
  const memo = /* @__PURE__ */ new Map();
  let fallbacks = 0;
  const one = (file) => new Promise((done) => {
    try {
      execFile("git", ["log", "-1", "--format=%aI", "--", file], {
        cwd,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
        env: initiatorChildEnv(),
        windowsHide: true
      }, (err, stdout) => {
        if (!err) memo.set(file, String(stdout).trim());
        done();
      });
    } catch {
      done();
    }
  });
  const prefetch = async (files) => {
    const queue = [...new Set(files)].filter((f) => !memo.has(f));
    const worker = async () => {
      for (let f = queue.pop(); f !== void 0; f = queue.pop()) await one(f);
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, queue.length)) }, worker));
  };
  const lastChange = (file) => {
    const hit = memo.get(file);
    if (hit !== void 0) return hit;
    fallbacks++;
    return lastChangeDate(file, cwd);
  };
  return { lastChange, prefetch, fallbacks: () => fallbacks };
}
function checkFreshnessRevision(source, cwd) {
  if (source.commit) return `${source.commit}^`;
  if (source.base) return gitSafe(["merge-base", source.base, "HEAD"], cwd) || source.base;
  return void 0;
}
function earlierPaths(file, cwd) {
  const raw = gitRawSafeIsolated(["log", "-z", "--follow", "--diff-filter=R", "--name-status", "--format=", "--", file], cwd, 1024 * 1024);
  const parts = (raw ?? "").split("\0").filter(Boolean);
  const out = [];
  for (let i = 0; i + 2 < parts.length; i += 3) if (/^\s*R\d*$/.test(parts[i])) out.push(parts[i + 1]);
  return out;
}
function scopedLastChangeDates(scopes, cwd, maxChangedPaths = 4096) {
  const pathspecs = [...new Set(scopes)].map((scope) => {
    const normalized = scope.replaceAll("\\", "/");
    return /[*?[]/.test(normalized) ? `:(glob)${normalized}` : `:(literal)${normalized}`;
  });
  if (pathspecs.length === 0) return /* @__PURE__ */ new Map();
  const raw = gitRawSafeIsolated([
    "-c",
    "core.quotePath=false",
    "log",
    "-z",
    "--name-only",
    "--format=HUNCH_DATE:%aI%x00",
    "--",
    ...pathspecs
  ], cwd, 64 * 1024 * 1024);
  if (raw === null) return null;
  const out = /* @__PURE__ */ new Map();
  let commitDate = "";
  for (const rawToken of raw.split("\0")) {
    const token = rawToken.startsWith("\n") ? rawToken.slice(1) : rawToken;
    if (!token) continue;
    if (token.startsWith("HUNCH_DATE:")) {
      const candidate = token.slice("HUNCH_DATE:".length);
      commitDate = Number.isFinite(Date.parse(candidate)) ? candidate : "";
      continue;
    }
    if (!commitDate) continue;
    const previous = out.get(token);
    if (!previous || Date.parse(commitDate) > Date.parse(previous)) {
      out.set(token, commitDate);
      if (out.size > maxChangedPaths) return null;
    }
  }
  return out;
}
function fileGitMetrics(cwd, want, days = 90) {
  const out = /* @__PURE__ */ new Map();
  for (const f of want) out.set(f, { churn: 0, lastCommit: "" });
  if (out.size === 0) return out;
  if (days > 0) {
    const raw2 = gitSafe(["-c", "core.quotePath=false", "log", `--since=${days}.days.ago`, "--name-only", "--format="], cwd);
    if (raw2) {
      for (const line of raw2.split("\n")) {
        const e = line && out.get(line);
        if (e) e.churn++;
      }
    }
  }
  const raw = gitSafe(["-c", "core.quotePath=false", "log", "--name-only", "--format=%x00%h"], cwd, 256 * 1024 * 1024);
  if (raw) {
    let remaining = out.size;
    let sha = "";
    for (const line of raw.split("\n")) {
      if (line.charCodeAt(0) === 0) {
        sha = line.slice(1);
        continue;
      }
      if (!line) continue;
      const e = out.get(line);
      if (e && !e.lastCommit && sha) {
        e.lastCommit = `commit:${sha}`;
        if (--remaining === 0) break;
      }
    }
  }
  return out;
}
var stagedFilesArgs = ["-c", "core.quotePath=false", "diff", "--cached", "--no-ext-diff", "--no-textconv", "--name-only", "-z", "--diff-filter=ACMR"];
function workingFiles(cwd) {
  const changed = nulPaths(gitOutputOrNull(["-c", "core.quotePath=false", "diff", "HEAD", "--no-ext-diff", "--no-textconv", "--name-only", "-z", "--diff-filter=ACMR"], cwd));
  const untracked = nulPaths(gitOutputOrNull(["-c", "core.quotePath=false", "ls-files", "-z", "--others", "--exclude-standard"], cwd));
  return [.../* @__PURE__ */ new Set([...changed, ...untracked])].sort();
}
function revExists(ref, cwd) {
  return gitSafe(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], cwd) !== "";
}
function rangeFiles(base, cwd, head = "HEAD") {
  return rangeFilesOrNull(base, cwd, head) ?? [];
}
function rangeFilesOrNull(base, cwd, head = "HEAD") {
  const out = gitOutputOrNull(["-c", "core.quotePath=false", "diff", "--no-ext-diff", "--no-textconv", "--name-only", "-z", "--diff-filter=ACMR", `${base}...${head}`], cwd);
  return out === null ? null : nulPaths(out);
}
function rangeCommits(base, cwd, head = "HEAD", max = 50) {
  const out = gitSafe(["-c", "core.quotePath=false", "log", "--reverse", `-n${max}`, "--format=%x1e%s", "--name-only", `${base}..${head}`], cwd);
  if (!out) return [];
  return out.split("").filter(Boolean).map((block) => {
    const [subject = "", ...files] = block.split("\n");
    return { subject: subject.trim(), files: files.map((f) => f.trim()).filter(Boolean) };
  });
}
function rangeGateDiff(base, cwd, head = "HEAD") {
  return gateDiff(["diff", ...GATE_DIFF_FLAGS, `${base}...${head}`], cwd, `${base}...${head}`);
}
function stagedGateDiff(cwd) {
  return gateDiff(["diff", "--cached", ...GATE_DIFF_FLAGS], cwd, "staged");
}
function workingGateDiff(cwd) {
  const hasHead = revExists("HEAD", cwd);
  const tracked = hasHead ? gateDiff(["diff", "HEAD", ...GATE_DIFF_FLAGS], cwd, "working-tree") : { diff: "" };
  const trackedNames = hasHead ? gitOutputOrNull(["-c", "core.quotePath=false", "diff", "HEAD", "--no-ext-diff", "--no-textconv", "--name-only", "-z", "--diff-filter=ACMR"], cwd) : "";
  const untrackedNames = gitOutputOrNull(["-c", "core.quotePath=false", "ls-files", "-z", "--others", "--exclude-standard"], cwd);
  const incomplete = tracked.incomplete ?? (trackedNames === null || untrackedNames === null ? "git could not enumerate the working-tree changes" : void 0);
  const trackedSet = new Set(nulPaths(trackedNames));
  const untracked = nulPaths(untrackedNames).filter((f) => !trackedSet.has(f));
  const readWorkingFile = createRepoFileReader(cwd);
  const unreadFiles = [];
  let out = tracked.diff;
  for (const file of untracked) {
    let regular = false;
    try {
      regular = lstatSync2(join4(cwd, file)).isFile();
    } catch {
    }
    if (!regular) continue;
    const text = readWorkingFile(file);
    if (text === null) {
      unreadFiles.push(file);
      continue;
    }
    if (text.includes("\0")) continue;
    const lines = text.split("\n");
    const add = lines.map((line) => `+${line}`).join("\n");
    const newPath = quoteDiffPath(`b/${file}`);
    out += `${out && !out.endsWith("\n") ? "\n" : ""}diff --git ${quoteDiffPath(`a/${file}`)} ${newPath}
new file mode 100644
--- /dev/null
+++ ${newPath}
@@ -0,0 +1,${lines.length} @@
${add}
`;
  }
  return {
    diff: out,
    ...incomplete ? { incomplete } : {},
    ...unreadFiles.length ? { unreadFiles } : {}
  };
}
function asOfDate(ref, cwd) {
  if (!isGitRepo(cwd)) return void 0;
  return commitMeta(revParse(ref, cwd), cwd)?.date || void 0;
}
function windowArgs(spec, max) {
  if (/^\d+c$/i.test(spec)) return ["-n", spec.replace(/c$/i, "")];
  if (/^\d+d$/i.test(spec)) return [`--since=${spec.replace(/d$/i, "")} days ago`, "-n", String(max)];
  if (/^\d+$/.test(spec)) return [`--since=${spec} days ago`, "-n", String(max)];
  return [`--since=${spec}`, "-n", String(max)];
}
function logSince(spec, cwd, max = 200) {
  const out = gitSafe(["log", ...windowArgs(spec, max), "--format=%H"], cwd);
  return out ? out.split("\n").filter(Boolean) : [];
}
function trackedFiles(cwd, exts) {
  const out = gitSafe(["-c", "core.quotePath=false", "ls-files"], cwd);
  const all = out ? out.split("\n").filter(Boolean) : [];
  return all.filter((f) => exts.some((e) => f.endsWith(e)));
}
function listedFiles(cwd, pathspecs) {
  const out = gitRawSafeIsolated(["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...pathspecs], cwd);
  return out === null ? null : [...new Set(out.split("\0").filter((f) => f && !f.endsWith("/")))];
}
function ownCommits(cwd, max = 200) {
  let unsure = [];
  return askedOnce(cwd, ["own commits", String(max)], () => {
    const own = readOwnCommits(cwd, max);
    if (own.commits.length && own.sure) return own.commits;
    unsure = own.commits;
    return void 0;
  }) ?? unsure;
}
function readOwnCommits(cwd, max) {
  const rows = gitSafe(["log", "-g", `-n${max}`, "--date=unix", "--format=%H%x1f%gd%x1f%gs", "HEAD"], cwd).split("\n").filter(Boolean).map((row) => {
    const [sha = "", when = "", what = ""] = row.split("");
    return { sha, at: Number(/@\{(\d+)\}/.exec(when)?.[1] ?? 0) * 1e3, what };
  });
  const name = (ref) => /^[0-9a-f]{40,64}$/.test(ref) ? "" : ref;
  let branch = checkedOutBranch(cwd);
  const sure = !!branch || !headOf(cwd).branch;
  const out = [];
  rows.forEach((row, i) => {
    const moved = /^checkout: moving from (\S+) to \S+$/.exec(row.what);
    if (moved) {
      branch = name(moved[1]);
      return;
    }
    if (/^commit(?: \((?:initial|amend|merge)\))?:/.test(row.what)) out.push({ sha: row.sha, branch, at: row.at, amended: row.what.startsWith("commit (amend)") ? rows[i + 1]?.sha ?? null : null });
  });
  return { commits: out, sure };
}
function branchesContaining(sha, cwd) {
  return gitSafe(["for-each-ref", "--contains", sha, "--count=100", "--format=%(refname)", "refs/heads", "refs/remotes"], cwd).split("\n").filter(Boolean);
}
function branchCarrying(sha, path, cwd) {
  const refs = branchesContaining(sha, cwd);
  if (!refs.length) return null;
  try {
    const rows = execFileSync2("git", ["cat-file", "--batch-check=%(objecttype)"], { cwd, env: initiatorChildEnv(), encoding: "utf8", input: refs.map((r) => `${r}:./${path}
`).join(""), stdio: ["pipe", "pipe", "ignore"], timeout: 1e4 }).split("\n");
    const at = refs.findIndex((_, i) => rows[i] === "blob");
    return at < 0 ? null : refs[at].replace(/^refs\/(?:heads|remotes)\//, "");
  } catch {
    return null;
  }
}
function headCommitTime(cwd) {
  return (Number(gitSafe(["log", "-1", "--format=%ct"], cwd)) || 0) * 1e3;
}

export {
  isNewerVersion,
  FIRMNESS_LEVELS,
  taskRecordsShared,
  indexIsLocal,
  holdsEveryWrite,
  autoCommitUnset,
  readAutoCommitPolicy,
  STRUCTURAL_KINDS,
  memoryPolicy,
  workspacesConfig,
  isFirmness,
  parseConfigText,
  memoryPolicyProblem,
  memoryConfigTextProblem,
  newerHunchNeeded,
  savingStopped,
  readApprovers,
  writeApprovers,
  configNeeds,
  firmnessHere,
  writeFirmnessHere,
  readConfig,
  readSharedConfig,
  writeHookSwitchConfig,
  writeConfig,
  HUNCH_MANAGED_FILES,
  HUNCH_COMMIT_SUBJECT,
  gitTouchedFiles,
  parseMemoryLog,
  LINE_FORMAT,
  parseLine,
  attributeLine,
  boundedSpawn,
  boundedSpawnSync,
  safeOverlayTree,
  safeOverlayGitTreeListing,
  hunchTreeAttributesAreSafe,
  DIFF_TRUNCATED_LINE,
  diffContentGaps,
  analyzeDiff,
  summarizeDiff,
  normalizeInitiator,
  detectInitiator,
  currentInitiator,
  withInitiator,
  initiatorFromClient,
  initiatorChildEnv,
  assertInitiatorProvider,
  foreignRepoEnv,
  isGitRepo,
  gitWorktreeRoot,
  isGitRepoRoot,
  gitNullDevice,
  describePullFailure,
  pullRemoteTimeoutMs,
  sameFilesystemEntry,
  canonicalRemoteRepositoryIdentity,
  canonicalRemoteUrl,
  sameRemoteUrl,
  sameGitPublication,
  repositoryUsesRemote,
  mainWorktreeRoot,
  stableRepositoryName,
  lazyMemoryRepoProbe,
  commitAndPushHunch,
  gitCleanPaths,
  headFileContent,
  unreadableRecordFile,
  replacedHistory,
  hasRemote,
  unpushedMemory,
  teamPullIsFresh,
  pullHunchStatus,
  pullHunchStatusDetailed,
  syncExistingHunch,
  headSha,
  isolatedHeadSha,
  gitUntrackCached,
  gitTrackedPaths,
  revParse,
  hooksDir,
  gitCommonDir,
  checkoutCommonDir,
  commonDirCandidates,
  separateGitDirLink,
  claimSeparateGitDir,
  separateGitDirCandidate,
  isLinkedWorktree,
  worktreePaths,
  pathKnownToHistory,
  lastRemovalOf,
  gitUserName,
  gitUserEmail,
  currentBranch,
  checkedOutBranch,
  branchWork,
  onDefaultBranch,
  isDeployBranch,
  hasOwnChanges,
  hunchDirHasChanges,
  hunchDirChangedPaths,
  leavesConfigOut,
  hunchDirUnstagedDeletions,
  gitHeadUnsettled,
  gitMemoryLog,
  memoryMoveDiff,
  pushCurrentBranch,
  onlyHunchBlockDiffers,
  isGroundingPath,
  commitOnlyRefreshesGrounding,
  revertMemoryMove,
  commitMeta,
  commitMessages,
  commitsSaying,
  commitsOf,
  changedSince,
  firstParent,
  fileAtRef,
  headsAt,
  notebookChange,
  filesNaming,
  commitChanges,
  mergeRangeChanges,
  commitsCarrying,
  commitsExist,
  absentInCommit,
  isCompleteRepo,
  commitRepairStatus,
  commitRepairStatusAgainst,
  commitPatchIds,
  readGate,
  filesUnder,
  blobTexts,
  filesAtRev,
  commitDiff,
  linesAddedToDocs,
  commitThatAdded,
  whereMoved,
  docAge,
  hasOwnCommits,
  writtenByMe,
  fixedOrigins,
  linesWritten,
  firstCommitForFile,
  lastChangeDate,
  parallelLastChange,
  checkFreshnessRevision,
  earlierPaths,
  scopedLastChangeDates,
  fileGitMetrics,
  revExists,
  rangeFiles,
  rangeFilesOrNull,
  rangeCommits,
  asOfDate,
  logSince,
  trackedFiles,
  listedFiles,
  ownCommits,
  branchesContaining,
  branchCarrying,
  headCommitTime
};
