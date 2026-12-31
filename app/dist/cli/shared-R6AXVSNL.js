import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);

// src/extractors/headfile.ts
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
var SHA = /^[0-9a-f]{40,64}$/;
function ask(root, ...args) {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5e3 }).trim();
  } catch {
    return "";
  }
}
function gitDirs(root) {
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    const dot = join(dir, ".git");
    let own = "";
    try {
      own = resolve(dir, /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dot, "utf8"))[1]);
    } catch (e) {
      if (e.code === "EISDIR") own = dot;
    }
    if (own) {
      let common = own;
      try {
        common = resolve(own, readFileSync(join(own, "commondir"), "utf8").trim());
      } catch {
      }
      return { own, common };
    }
    if (dirname(dir) === dir) return null;
  }
}
function refSha(common, ref) {
  try {
    const sha = readFileSync(join(common, ref), "utf8").trim();
    if (SHA.test(sha)) return sha;
  } catch {
  }
  try {
    return new RegExp(`^([0-9a-f]{40,64}) ${ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m").exec(readFileSync(join(common, "packed-refs"), "utf8"))?.[1] ?? "";
  } catch {
    return "";
  }
}
function headOf(root) {
  const dirs = gitDirs(root);
  if (!dirs) return { branch: "", sha: "" };
  let raw = "";
  try {
    raw = readFileSync(join(dirs.own, "HEAD"), "utf8").trim();
  } catch {
  }
  if (SHA.test(raw)) return { branch: "", sha: raw };
  const ref = raw.startsWith("ref: refs/heads/") ? raw.slice(5) : "";
  if (!ref || ref === "refs/heads/.invalid") return { branch: ask(root, "symbolic-ref", "-q", "--short", "HEAD"), sha: ask(root, "rev-parse", "-q", "--verify", "HEAD") };
  return { branch: ref.slice("refs/heads/".length), sha: refSha(dirs.common, ref) };
}
function branchTip(root, branch) {
  const dirs = branch ? gitDirs(root) : null;
  return dirs ? refSha(dirs.common, `refs/heads/${branch}`) : "";
}

// src/extractors/gitAnswers.ts
import { createHash } from "node:crypto";
import { readFileSync as readFileSync2, readdirSync, realpathSync, statSync } from "node:fs";
import { join as join2 } from "node:path";
var SETTLED_MS = 100;
var MAX_ANSWERS = 1e3;
var REDIRECTS = ["GIT_DIR", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_NAMESPACE", "GIT_SHALLOW_FILE", "GIT_GRAFT_FILE", "GIT_REPLACE_REF_BASE", "GIT_NO_REPLACE_OBJECTS"];
var kept = null;
var open = null;
function markOf(root) {
  if (REDIRECTS.some((name) => process.env[name])) return "";
  let dirs = null;
  try {
    dirs = gitDirs(realpathSync.native(root));
  } catch {
  }
  if (!dirs) return "";
  const parts = Object.entries(process.env).filter(([name]) => name.startsWith("GIT_CONFIG")).map((e) => e.join("="));
  let newest = 0;
  const look = (path) => {
    const s = statSync(path, { throwIfNoEntry: false });
    parts.push(s ? `${s.mtimeMs}:${s.size}:${s.ino}` : "-");
    if (s) newest = Math.max(newest, s.mtimeMs);
    return !!s;
  };
  try {
    const head = readFileSync2(join2(dirs.own, "HEAD"), "utf8");
    parts.push(head);
    if (head.startsWith("ref: ")) look(join2(dirs.common, head.slice(5).trim()));
    if (!look(join2(dirs.own, "logs", "HEAD")) || statSync(join2(dirs.common, "reftable"), { throwIfNoEntry: false })) return "";
    for (const f of ["index", "config.worktree"]) look(join2(dirs.own, f));
    for (const f of ["packed-refs", "FETCH_HEAD", "config", "shallow", "info/grafts", "objects/pack", "objects/info/alternates"]) look(join2(dirs.common, f));
    if (dirs.own !== dirs.common) look(join2(dirs.own, "FETCH_HEAD"));
    const refs = (dir) => {
      look(dir);
      for (const e of readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) {
        parts.push(e.name);
        refs(join2(dir, e.name));
      }
    };
    refs(join2(dirs.common, "refs"));
    if (look(join2(dirs.common, "worktrees"))) for (const w of readdirSync(join2(dirs.common, "worktrees"))) look(join2(dirs.common, "worktrees", w, "logs", "HEAD"));
    if (dirs.own !== dirs.common) look(join2(dirs.common, "logs", "HEAD"));
  } catch {
    return "";
  }
  return Date.now() - newest < SETTLED_MS ? "" : parts.join("\n");
}
function whileGitStands(root, fn) {
  if (open?.root === root) return fn();
  const mark = markOf(root), before = open;
  if (mark && !(kept?.root === root && kept.mark === mark)) kept = { root, mark, answers: /* @__PURE__ */ new Map() };
  open = { root, answers: mark ? kept.answers : /* @__PURE__ */ new Map() };
  try {
    return fn();
  } finally {
    open = before;
  }
}
function refIsAbsent(root, ref) {
  try {
    const dirs = gitDirs(realpathSync.native(root));
    if (!dirs || !ref.startsWith("refs/") || statSync(join2(dirs.common, ref), { throwIfNoEntry: false })) return false;
    const packed = join2(dirs.common, "packed-refs");
    return !statSync(packed, { throwIfNoEntry: false }) || !readFileSync2(packed, "utf8").split(/\r?\n/).some((line) => line.endsWith(` ${ref}`));
  } catch {
    return false;
  }
}
function askedOnce(root, question, ask2) {
  if (open?.root !== root) return ask2();
  const { answers } = open, asked = question.join("\0"), key = asked.length > 500 ? createHash("sha256").update(asked).digest("hex") : asked;
  if (answers.has(key)) return answers.get(key);
  const answer = ask2();
  if (answers.size >= MAX_ANSWERS) answers.clear();
  if (answer !== void 0) answers.set(key, answer);
  return answer;
}

export {
  gitDirs,
  headOf,
  branchTip,
  whileGitStands,
  refIsAbsent,
  askedOnce
};
