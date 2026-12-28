import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  advertisedTeamRemoteContract,
  applyImportedAdrReview,
  countersignConstraint,
  countersignDecision,
  hookCacheDir,
  importedAdrReviewHash,
  importedAdrSourceHash,
  isAgentTestimony,
  isImportedAdrDecision,
  isPendingImportedAdrReview,
  refreshCommittableGrounding,
  refreshExistingGrounding,
  sessionFiles
} from "./shared-V35NNO2Y.js";
import {
  OPT_OUT_FILE,
  isOptedOut
} from "./shared-RICVYU4C.js";
import {
  repoIdOf
} from "./shared-W2V2XMCD.js";
import {
  JsonStore,
  createdAfterLock,
  ownerInstance,
  selfStartToken,
  storeArtifactPath
} from "./shared-DE3B3LZT.js";
import {
  WANTS_BLOCKING,
  effectiveForbids,
  stripHostBlocks,
  stripQuotedText
} from "./shared-5NCXN4AJ.js";
import {
  GIT_ASK_TIMEOUT_MS,
  SET_UP_HERE_SH,
  eolLengthAt,
  normalizeEol
} from "./shared-Y6B7FAW5.js";
import {
  DETACHED,
  KeptRecords,
  aboutAny,
  branchTip,
  currentSha,
  gitDirs,
  headOf,
  keptHere,
  recordFiles,
  unmergedTag
} from "./shared-SBNEF27G.js";
import {
  checkedOutBranch,
  checkoutCommonDir,
  commitAndPushHunch,
  commitRepairStatus,
  foreignRepoEnv,
  gitCommonDir,
  gitHeadUnsettled,
  gitUserEmail,
  holdsEveryWrite,
  hooksDir,
  hunchDirChangedPaths,
  hunchDirHasChanges,
  hunchDirUnstagedDeletions,
  initiatorChildEnv,
  isCompleteRepo,
  isDeployBranch,
  isLinkedWorktree,
  lazyMemoryRepoProbe,
  leavesConfigOut,
  mainWorktreeRoot,
  onDefaultBranch,
  readApprovers,
  readAutoCommitPolicy,
  readConfig,
  sameFilesystemEntry,
  unreadableRecordFile,
  worktreePaths,
  writeConfig
} from "./shared-HWYFA3VJ.js";
import {
  mayApprove,
  notAnApprover,
  signingAs,
  whoApproves
} from "./shared-OCEYVUZF.js";
import {
  replacedBy
} from "./shared-PK2O4M3T.js";
import {
  ConstraintSchema,
  DecisionSchema,
  lockIsTaken,
  takeCaptureWrites,
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  HUNCH_NPX_PACKAGE_SPEC,
  HUNCH_PACKAGE_NAME
} from "./shared-KAUWAZWF.js";
import {
  armTripwires,
  tripwiresOf,
  watchLines
} from "./shared-6NCHS5IK.js";
import {
  isHumanConfirmed,
  proseWithoutSecrets
} from "./shared-5TTIZPL7.js";
import {
  captureConflicts,
  injectionReason,
  isInForce,
  isLive,
  scanDecision,
  scanInstructionLike
} from "./shared-QBC67WMA.js";
import {
  braceProblem,
  hunchPaths,
  included,
  isExclusion,
  safeScopeEntry,
  scopeWords,
  toPosixTarget
} from "./shared-RMPEXU5T.js";

// src/integrations/hooks.ts
import { readFileSync, writeFileSync, existsSync, chmodSync, mkdirSync, realpathSync, accessSync, constants, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, isAbsolute, dirname, basename, relative, resolve } from "node:path";
import { homedir } from "node:os";
var PARTIAL_FOLD = "hunch-partial-fold";
var MARK = "# >>> hunch post-commit >>>";
var ENDMARK = "# <<< hunch post-commit <<<";
var GIT_CONTEXT = { checkoutType: "$3", portable: false };
var PRE_COMMIT_CONTEXT = { checkoutType: "$PRE_COMMIT_CHECKOUT_TYPE", portable: true };
var LEFTHOOK_CONTEXT = { checkoutType: "{3}", portable: true };
var LOCAL_ONLY_LINE = "  export HUNCH_SYNTH_PROVIDER=deterministic";
var LOCAL_ONLY_RE = /^\s*export HUNCH_SYNTH_PROVIDER=["']?deterministic["']?\s*$/m;
var LOCAL_ONLY_LABEL = "HUNCH_SYNTH_PROVIDER=deterministic";
function block(invocation, opts = {}, keep) {
  const priv = opts.private || keep?.flags.includes("--private") ? " --private" : "";
  const commit = opts.commit || keep?.flags.includes("--commit") ? " --commit" : "";
  return [
    MARK,
    // `git commit <paths>` commits from an index of its own; what the fold added there is brought
    // into the real one, or Git would show it as deleted.
    `if [ -f "$(git rev-parse --git-dir 2>/dev/null)/${PARTIAL_FOLD}" ]; then`,
    `  HUNCH_PARTIAL="$(git rev-parse --git-dir)/${PARTIAL_FOLD}"`,
    '  git --literal-pathspecs reset -q --pathspec-from-file="$HUNCH_PARTIAL" >/dev/null 2>&1 && rm -f "$HUNCH_PARTIAL"',
    "fi",
    `if [ -z "$HUNCH_SYNC" ] && ${SET_UP_HERE_SH}; then`,
    "  export HUNCH_SYNC=1",
    // Named here, before the work goes to the background: by the time it starts, a checkout or
    // the next commit may have moved HEAD.
    '  HUNCH_COMMIT="$(git rev-parse -q --verify HEAD 2>/dev/null)"',
    '  HUNCH_COMMIT_BRANCH="$(git symbolic-ref -q --short HEAD 2>/dev/null)"',
    "  export HUNCH_COMMIT HUNCH_COMMIT_BRANCH",
    // A split-private capture must not make a storage-private promise and then
    // ship the commit diff to a subscription CLI. Shared overlays are a separate
    // team policy, so only the explicit local-only mode forces deterministic.
    ...opts.localOnly || keep?.localOnly ? [LOCAL_ONLY_LINE] : [],
    // A rebase, or a cherry-pick of several commits, runs this hook for each one. The first call
    // waits for Git to finish (its folder, and the mark in it, go then) and the others do nothing.
    '  HUNCH_DURING="$(git rev-parse --git-dir 2>/dev/null)"',
    '  if [ -d "$HUNCH_DURING/rebase-merge" ]; then HUNCH_DURING="$HUNCH_DURING/rebase-merge"',
    '  elif [ -d "$HUNCH_DURING/rebase-apply" ]; then HUNCH_DURING="$HUNCH_DURING/rebase-apply"',
    '  elif [ -d "$HUNCH_DURING/sequencer" ]; then HUNCH_DURING="$HUNCH_DURING/sequencer"',
    '  else HUNCH_DURING=""; fi',
    '  if [ -z "$HUNCH_DURING" ]; then',
    // The whole group lets go of Git's output: whoever reads that waits until the last holder is gone.
    `    ( ${invocation} sync --from-hook --quiet${priv}${commit} || true ) >/dev/null 2>&1 </dev/null &`,
    '  elif mkdir "$HUNCH_DURING/hunch-waits" 2>/dev/null; then',
    "    (",
    "      HUNCH_LEFT=60",
    '      while [ -d "$HUNCH_DURING" ] && [ "$HUNCH_LEFT" -gt 0 ]; do sleep 1; HUNCH_LEFT=$((HUNCH_LEFT - 1)); done',
    // Stopped at a conflict: the next commit of the rebase waits again.
    '      if [ -d "$HUNCH_DURING" ]; then rmdir "$HUNCH_DURING/hunch-waits"; exit 0; fi',
    '      HUNCH_COMMIT="$(git rev-parse -q --verify HEAD)"',
    '      HUNCH_COMMIT_BRANCH="$(git symbolic-ref -q --short HEAD)"',
    `      ${invocation} sync --from-hook --quiet${priv}${commit} || true`,
    "    ) >/dev/null 2>&1 </dev/null &",
    "  fi",
    // Deliberately NO workspace-ledger snapshot here (docs/workspace-ledger.md): a commit
    // changes HEAD, not which branches and worktrees exist — post-checkout covers that, and
    // a ledger read publishes a fresh observation when someone actually asks. Snapshotting
    // per commit would add git work (up to a patch-id walk) to the most frequent operation
    // there is, and its backgrounded child outliving `git commit` is what held a Windows
    // clone directory open and broke team-matrix-e2e's teardown with EBUSY.
    "fi",
    ENDMARK
  ].join("\n");
}
function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
var PORTABLE_HOOK_INVOCATION = `npx -y --package=${HUNCH_NPX_PACKAGE_SPEC} hunch`;
var EXIT_LINE = /^(?:exec|exit)(?:\s|;|$)/;
var INDENTED_EXIT_LINE = /^\s*(?:exec|exit)(?:\s|;|$)/;
var BLOCK_OPEN = /^(?:if|case|for|while|until|select)\b|\{\s*$/;
var BLOCK_CLOSE = /^(?:fi|esac|done)\b|^\}|[;\s](?:fi|esac|done|\})\s*;?\s*$/;
function terminalExitLine(content) {
  const lines2 = normalizeEol(content).split("\n");
  let depth = 0;
  for (const raw of lines2) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    if (depth === 0 && EXIT_LINE.test(line)) return line;
    depth = Math.max(0, depth + (BLOCK_OPEN.test(line) ? 1 : 0) - (BLOCK_CLOSE.test(line) ? 1 : 0));
  }
  const meaningful = lines2.filter((l) => l.trim() !== "" && !/^\s*#/.test(l));
  const last = meaningful.at(-1);
  if (last === void 0 || !/^fi\s*(?:;|$)/.test(last)) return null;
  const start = meaningful.slice(0, -1).findLastIndex((l) => /^if\s/.test(l));
  if (start < 0) return null;
  const branches = [];
  let current = [];
  let hasElse = false;
  for (const line of meaningful.slice(start + 1, -1)) {
    if (/^elif\s/.test(line) || /^else\s*(?:;|$)/.test(line)) {
      if (/^else/.test(line)) hasElse = true;
      branches.push(current);
      current = [];
      continue;
    }
    current.push(line);
  }
  branches.push(current);
  if (!hasElse) return null;
  const allExit = branches.every((b) => {
    const tail = b.filter((l) => !/^\s*then\s*$/.test(l)).at(-1);
    return tail !== void 0 && INDENTED_EXIT_LINE.test(tail);
  });
  return allExit ? last.trim() : null;
}
var SHELLS = /* @__PURE__ */ new Set(["sh", "bash", "dash", "ash", "zsh", "ksh", "ksh93", "mksh", "yash", "posh", "rbash", "busybox"]);
function foreignHookLanguage(text) {
  if (text.includes("\0")) return "a compiled program";
  const words2 = /^#!\s*(.+)/.exec(text)?.[1]?.trim().split(/\s+/);
  if (!words2) return null;
  const program = base(words2[0]) === "env" ? words2.slice(1).find((w) => !w.startsWith("-") && !w.includes("=")) : words2[0];
  return !program || SHELLS.has(base(program)) ? null : `a ${base(program)} script`;
}
function readText(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}
function markerState(file, mark) {
  const text = readText(file);
  if (text === null) return "absent";
  const at = text.indexOf(mark);
  if (at < 0) return "absent";
  return terminalExitLine(text.slice(0, at)) ? "unreachable" : "reachable";
}
function realish(p) {
  try {
    return realpathSync.native(p);
  } catch {
    return resolve(p);
  }
}
function isInside(parent, child) {
  const norm = (p) => process.platform === "win32" ? realish(p).toLowerCase() : realish(p);
  const rel = relative(norm(parent), norm(child));
  return rel === "" || !rel.startsWith("..") && !isAbsolute(rel);
}
function gitRun(args, cwd) {
  const p = spawnSync("git", args, { cwd, encoding: "utf8", timeout: GIT_ASK_TIMEOUT_MS, env: initiatorChildEnv(), stdio: ["ignore", "pipe", "ignore"] });
  return { status: p.status, stdout: (p.stdout ?? "").trim() };
}
function isPreCommitFrameworkHook(text) {
  return /File generated by pre-commit/i.test(text) || /-m\s*pre_commit\b/.test(text) || /^\s*exec\s+pre-commit\b/m.test(text);
}
function lefthookConfigs(top) {
  const names = ["lefthook.yml", "lefthook.yaml", ".lefthook.yml", ".lefthook.yaml", ".config/lefthook.yml", ".config/lefthook.yaml", "lefthook-local.yml", "lefthook-local.yaml", ".lefthook-local.yml", ".lefthook-local.yaml"];
  const found = names.map((n) => join(top, n)).filter((p) => existsSync(p));
  return found.length ? found : [join(top, "lefthook-local.yml")];
}
function lefthookHas(file, id) {
  return new RegExp(`^[^#\\n]*\\b${escapeRe(id)}(?![\\w-])`, "m").test(readText(file) ?? "");
}
function resolveHookTarget(root, hookName, mark) {
  const dir = hooksDir(root);
  const abs = isAbsolute(dir) ? dir : join(root, dir);
  const hookPath = join(abs, hookName);
  const slashed = abs.replace(/\\/g, "/").replace(/\/+$/, "");
  const huskyH = readText(join(abs, "h"));
  if (slashed.endsWith(".husky/_") || huskyH !== null && /husky/.test(huskyH)) {
    return {
      hookName,
      hookPath,
      manager: "husky",
      ownerFile: join(dirname(abs), hookName),
      reason: "husky v9 runs every hook through .husky/_/h, which exits before any appended line (and regenerates .husky/_ on install)"
    };
  }
  const common = gitCommonDir(root);
  const insideGitDir = common !== "" && isInside(common, abs);
  if (insideGitDir && huskyWaits(root)) {
    return {
      hookName,
      hookPath,
      manager: "husky",
      ownerFile: join(root, ".husky", hookName),
      reason: "husky takes over Git's hooks at the next install of this project's packages"
    };
  }
  if (!insideGitDir) {
    const top = gitRun(["rev-parse", "--show-toplevel"], root).stdout;
    if (top && isInside(top, abs)) {
      const rel = relative(realish(top), realish(abs)).replace(/\\/g, "/") || ".";
      const tracked = gitRun(["ls-files", "--", rel], top).stdout !== "";
      const ignored = gitRun(["check-ignore", "-q", "--", `${rel}/${hookName}`], top).status;
      const committable = tracked || ignored === 1 || ignored === null;
      if (committable) {
        const legacy = basename(abs) === ".husky";
        return {
          hookName,
          hookPath,
          ownerFile: hookPath,
          manager: legacy ? "husky-legacy" : "tracked-hooks-path",
          reason: `${rel}/ is ${tracked ? "tracked by git" : "inside the work tree and not ignored"}${legacy ? " (husky \u22648)" : ""} \u2014 Hunch will not write this machine's CLI path into a committed hook`
        };
      }
    }
  }
  const text = readText(hookPath);
  if (text !== null && isPreCommitFrameworkHook(text)) {
    const config = /--config=(\S+?)["')\s]/.exec(text)?.[1] ?? ".pre-commit-config.yaml";
    const top = gitRun(["rev-parse", "--show-toplevel"], root).stdout || root;
    return {
      hookName,
      hookPath,
      manager: "pre-commit",
      ownerFile: isAbsolute(config) ? config : join(top, config),
      reason: `the pre-commit framework generated ${hookName}; it ends in exec, so an appended block never runs (and \`pre-commit install\` rewrites the file)`
    };
  }
  if (text !== null && !text.includes(mark) && /lefthook"?\s+run\s/.test(text)) {
    const configs = lefthookConfigs(gitRun(["rev-parse", "--show-toplevel"], root).stdout || root);
    return {
      hookName,
      hookPath,
      manager: "lefthook",
      ownerFile: configs.find((f) => lefthookHas(f, preCommitId(mark))) ?? configs[0],
      reason: `lefthook generated ${hookName} and rewrites it on every \`lefthook install\``
    };
  }
  const language = text === null ? null : foreignHookLanguage(text);
  if (language) {
    return { hookName, hookPath, manager: "not-shell", ownerFile: hookPath, reason: `your ${hookName} hook is ${language}, and Hunch's shell lines would break it` };
  }
  if (text !== null) {
    const at = text.indexOf(mark);
    const terminal = terminalExitLine(at >= 0 ? text.slice(0, at) : text);
    if (terminal) {
      return {
        hookName,
        hookPath,
        manager: "exec-exit",
        ownerFile: hookPath,
        reason: `${hookName} ends in \`${terminal}\`, so a block after it never runs`
      };
    }
  }
  return { hookName, hookPath, manager: "none", ownerFile: hookPath };
}
function huskyWaits(root) {
  if (!existsSync(join(root, ".husky"))) return false;
  try {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    return "husky" in { ...pkg.dependencies, ...pkg.devDependencies };
  } catch {
    return false;
  }
}
function preCommitId(mark) {
  return {
    [MARK]: "hunch-post-commit",
    [PRE_MARK]: "hunch-pre-commit",
    [GROUNDING_MERGE_MARK]: "hunch-post-merge-grounding",
    [REPAIR_MERGE_MARK]: "hunch-post-merge-repair-provenance",
    [CHECKOUT_MARK]: "hunch-post-checkout"
  }[mark] ?? "hunch";
}
var ENV_ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=\S*$/;
var UNQUOTED_META = /[;|&$`<>()]/;
var LAUNCHER_EXT = /\.(?:exe|cmd|bat|ps1)$/;
var HUNCH_ENTRY = /\/cli\/index\.(?:js|ts)$/;
function shellWords(s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '"' || c === "'") {
      const end = s.indexOf(c, i + 1);
      if (end < 0) return null;
      const raw = s.slice(i, end + 1);
      if (c === '"') {
        if (/[$`]/.test(raw)) return null;
        try {
          out.push(JSON.parse(raw));
        } catch {
          return null;
        }
      } else out.push(raw.slice(1, -1));
      i = end + 1;
      continue;
    }
    let j = i;
    while (j < s.length && !/\s/.test(s[j])) j++;
    const word = s.slice(i, j);
    if (UNQUOTED_META.test(word)) return null;
    out.push(word);
    i = j;
  }
  return out;
}
function base(tok) {
  return (tok.split(/[\\/]/).at(-1) ?? "").toLowerCase().replace(LAUNCHER_EXT, "");
}
function isAbs(tok) {
  return isAbsolute(tok) || /^[A-Za-z]:[\\/]/.test(tok);
}
function isPathish(tok) {
  return tok.includes("/") || tok.includes("\\") || isAbs(tok);
}
function pathExists(tok, root) {
  const path = tok === "~" ? homedir() : tok.startsWith("~/") ? join(homedir(), tok.slice(2)) : tok;
  return existsSync(isAbs(path) ? path : resolve(root, path));
}
var NOT_OURS = "not a command Hunch writes";
var GONE = "does not exist";
function programFiles(invocation) {
  return (shellWords(invocation) ?? []).filter(isAbs);
}
function hookInvocationHealth(command, root) {
  let rest = command.trim().replace(/^\(\s*/, "");
  for (; ; ) {
    const m = /^(\S+)\s+/.exec(rest);
    if (!m || !ENV_ASSIGN.test(m[1])) break;
    rest = rest.slice(m[0].length);
  }
  const invocation = rest.trim();
  const bad = (reason) => ({ ok: false, invocation, reason });
  const toks = shellWords(invocation);
  if (toks === null || toks.length === 0) return bad(NOT_OURS);
  const [head, ...rest2] = toks;
  const missing = (tok) => `${tok} ${GONE}`;
  const runtime = () => {
    if (isPathish(head) && !pathExists(head, root)) return bad(missing(head));
    const scripts = rest2.filter((t) => !t.startsWith("-"));
    if (scripts.length === 0) return bad(NOT_OURS);
    const gone = scripts.find((t) => !pathExists(t, root));
    return gone === void 0 ? { ok: true, invocation } : bad(missing(gone));
  };
  switch (base(head)) {
    case "hunch":
      if (rest2.length > 0) return bad(NOT_OURS);
      if (isPathish(head) && !pathExists(head, root)) return bad(missing(head));
      return { ok: true, invocation };
    case "node":
      return rest2.length === 0 ? bad(NOT_OURS) : runtime();
    case "npx":
    case "pnpm":
    case "yarn":
    case "bunx":
    case "npm":
    case "env": {
      const args = rest2.filter((t) => !t.startsWith("-"));
      const last = args.at(-1);
      if (last !== void 0 && (base(last) === "hunch" || /^@davesheffer\/hunch(?:@\S+)?$/.test(last))) return { ok: true, invocation };
      const tsx = args.indexOf("tsx");
      if (tsx >= 0 && args.length === tsx + 2) {
        return pathExists(args[tsx + 1], root) ? { ok: true, invocation } : bad(missing(args[tsx + 1]));
      }
      return bad(NOT_OURS);
    }
    default:
      return isAbs(head) && rest2.length > 0 && HUNCH_ENTRY.test(rest2.at(-1).replace(/\\/g, "/")) ? runtime() : bad(NOT_OURS);
  }
}
function blockSubcommand(mark) {
  return {
    [MARK]: { re: /(?:^|\s)sync\s+--from-hook\b/, words: "sync --from-hook" },
    [PRE_MARK]: { re: /(?:^|\s)check\s+--staged\b/, words: "check --staged" },
    [GROUNDING_MERGE_MARK]: { re: /(?:^|\s)grounding\s+--refresh\b/, words: "grounding --refresh" },
    [REPAIR_MERGE_MARK]: { re: /(?:^|\s)repair-provenance\b/, words: "repair-provenance" },
    [CHECKOUT_MARK]: { re: /(?:^|\s)workspaces\s+snapshot\b/, words: "workspaces snapshot" }
  }[mark] ?? { re: /(?:^|\s)hunch\b/, words: "hunch" };
}
var BLOCK_FLAGS = ["--private", "--commit", "--strict"];
function blockFlags(line) {
  return BLOCK_FLAGS.filter((f) => new RegExp(`(?:^|\\s)${escapeRe(f)}(?=\\s|$)`).test(line));
}
function builtFlags(blk, mark, liveRoot) {
  const { re } = blockSubcommand(mark);
  const found = /* @__PURE__ */ new Set();
  for (const line of normalizeEol(blk).split("\n")) {
    if (line.trim().startsWith("#")) continue;
    const m = re.exec(line);
    if (!m) continue;
    if (liveRoot !== void 0 && !hookInvocationHealth(line.slice(0, m.index), liveRoot).ok) continue;
    for (const f of blockFlags(line.slice(m.index))) found.add(f);
  }
  return BLOCK_FLAGS.filter((f) => found.has(f));
}
function ownBlockText(cur, mark, blockRe) {
  const m = blockRe.exec(cur);
  if (m) return m[0];
  const lines2 = cur.slice(cur.indexOf(mark)).split("\n");
  const stop = lines2.findIndex((l, i) => i > 0 && /^# (?:<<<|>>>) hunch /.test(l));
  return (stop < 0 ? lines2 : lines2.slice(0, stop)).join("\n");
}
function inspectBlock(file, mark, root) {
  const { re, words: words2 } = blockSubcommand(mark);
  const text = readText(file) ?? "";
  const at = text.indexOf(mark);
  const body = at < 0 ? [] : normalizeEol(text.slice(at)).split("\n").slice(1);
  let first = null;
  for (const line of body) {
    if (/^# <<< hunch /.test(line)) break;
    if (line.trim().startsWith("#")) continue;
    const m = re.exec(line);
    if (!m) continue;
    const health = { ...hookInvocationHealth(line.slice(0, m.index), root), flags: blockFlags(line.slice(m.index)) };
    if (health.ok) return health;
    first ??= health;
  }
  return first ?? { ok: false, invocation: "", reason: `the block has no \`hunch ${words2}\` command`, flags: [] };
}
function blockInfo(t, mark, root) {
  const inHook = markerState(t.hookPath, mark);
  const live = (file) => {
    const health = inspectBlock(file, mark, root);
    return health.ok ? { state: "installed", invocation: health.invocation, flags: health.flags, file } : { state: "stale", invocation: health.invocation, staleReason: health.reason, flags: health.flags, file };
  };
  switch (t.manager) {
    case "none":
      return inHook === "reachable" ? live(t.hookPath) : { state: inHook === "unreachable" ? "unreachable" : "missing", file: t.hookPath };
    case "husky":
      if (markerState(t.ownerFile, mark) === "reachable") return live(t.ownerFile);
      if (markerState(t.ownerFile, mark) === "unreachable" || inHook !== "absent") return { state: "unreachable", file: t.hookPath };
      return { state: "missing", file: t.ownerFile };
    case "pre-commit": {
      const config = readText(t.ownerFile);
      if (config !== null && new RegExp(`\\bid:\\s*["']?${escapeRe(preCommitId(mark))}["']?\\s*$`, "m").test(config)) return { state: "installed", file: t.ownerFile };
      const legacy = `${t.hookPath}.legacy`;
      if (markerState(legacy, mark) === "reachable") return live(legacy);
      return inHook !== "absent" ? { state: "unreachable", file: t.hookPath } : { state: "missing", file: t.ownerFile };
    }
    case "lefthook":
      return { state: lefthookHas(t.ownerFile, preCommitId(mark)) ? "installed" : "missing", file: t.ownerFile };
    case "not-shell":
      return { state: inHook === "absent" ? "missing" : "unreachable", file: t.hookPath };
    default:
      return inHook === "reachable" ? live(t.hookPath) : { state: inHook === "unreachable" ? "unreachable" : "missing", file: t.hookPath };
  }
}
function stripMarkers(blk) {
  return blk.split("\n").filter((l) => !/^# (?:>>>|<<<) hunch /.test(l)).join("\n");
}
function snippetFor(t, mark, build, localInvocation) {
  if (t.manager === "pre-commit") {
    const script = stripMarkers(build(PORTABLE_HOOK_INVOCATION, PRE_COMMIT_CONTEXT));
    return [
      `# under \`repos:\` in ${basename(t.ownerFile)} (and run \`pre-commit install --hook-type ${t.hookName}\`)`,
      "- repo: local",
      "  hooks:",
      `    - id: ${preCommitId(mark)}`,
      `      name: hunch ${t.hookName}`,
      "      entry: sh",
      `      args: ["-c", ${JSON.stringify(script)}]`,
      "      language: system",
      `      stages: [${t.hookName}]`,
      "      always_run: true",
      "      pass_filenames: false",
      // The framework hides what a passing hook says, and warnings pass.
      ...t.hookName === "pre-commit" ? ["      verbose: true"] : []
    ].join("\n");
  }
  if (t.manager === "lefthook") {
    return [
      `# under \`${t.hookName}:\` in ${basename(t.ownerFile)}`,
      "  commands:",
      `    ${preCommitId(mark)}:`,
      "      run: |",
      ...stripMarkers(build(PORTABLE_HOOK_INVOCATION, LEFTHOOK_CONTEXT)).split("\n").map((l) => `        ${l}`)
    ].join("\n");
  }
  if (t.manager === "exec-exit") {
    return `# insert ABOVE the final exec/exit in ${t.hookName}
${build(localInvocation, GIT_CONTEXT)}`;
  }
  if (t.manager === "not-shell") {
    const own = `${t.hookName}.own`;
    return `# rename ${t.hookName} to ${own}, then save this as ${t.hookName} (executable)
#!/bin/sh
"$(dirname "$0")/${own}" "$@" || exit $?
${build(localInvocation, GIT_CONTEXT)}`;
  }
  return build(PORTABLE_HOOK_INVOCATION, { ...GIT_CONTEXT, portable: true });
}
function worktreeTops(root) {
  const out = gitRun(["worktree", "list", "--porcelain"], root).stdout;
  if (!out) return { linked: [], count: 0, main: null };
  const entries = normalizeEol(out).split(/\n\s*\n/).map((e) => e.split("\n"));
  const parsed = entries.map((lines2) => ({
    path: lines2.find((l) => l.startsWith("worktree "))?.slice("worktree ".length) ?? "",
    bare: lines2.some((l) => l.trim() === "bare")
  })).filter((e) => e.path !== "");
  const first = parsed[0];
  return {
    linked: parsed.slice(1).filter((e) => !e.bare).map((e) => e.path),
    count: parsed.filter((e) => !e.bare).length,
    main: first && !first.bare ? first.path : null
  };
}
function worktreeBound(invocation, tops) {
  const toks = shellWords(invocation);
  if (toks === null) return null;
  const norm = (p) => process.platform === "win32" ? resolve(p).toLowerCase() : resolve(p);
  const textuallyInside = (top, tok) => {
    const rel = relative(norm(top), norm(tok));
    return rel === "" || !rel.startsWith("..") && !isAbsolute(rel);
  };
  for (const top of tops) {
    if (toks.some((t) => isAbs(t) && (textuallyInside(top, t) || isInside(top, t)))) return top;
  }
  return null;
}
function managedBlocks() {
  return [
    ["post-commit", MARK],
    ["pre-commit", PRE_MARK],
    ["post-merge", GROUNDING_MERGE_MARK],
    ["post-merge", REPAIR_MERGE_MARK],
    ["post-checkout", CHECKOUT_MARK]
  ];
}
function sharedInvocationFor(root, mark, invocation, own) {
  const tops = worktreeTops(root).linked;
  if (tops.length === 0 || !worktreeBound(invocation, tops)) return null;
  if (own.state === "installed") {
    return own.invocation && !worktreeBound(own.invocation, tops) ? { invocation: own.invocation, own: true, flags: own.flags ?? [] } : null;
  }
  for (const [hookName, m] of managedBlocks()) {
    if (m === mark) continue;
    const info = blockInfo(resolveHookTarget(root, hookName, m), m, root);
    if (info.state === "installed" && info.invocation && !worktreeBound(info.invocation, tops)) {
      return { invocation: info.invocation, own: false, flags: own.flags ?? [] };
    }
  }
  return null;
}
function installManagedBlock(root, hookName, mark, end, build, invocation) {
  const main = mainWorktreeRoot(root);
  if (isOptedOut(main)) return { path: resolve(root, hooksDir(root), hookName), action: "opted-out", reason: `${join(main, OPT_OUT_FILE)} opts this repository out` };
  const t = resolveHookTarget(root, hookName, mark);
  if (t.manager !== "none") {
    const repaired = t.manager === "not-shell" && repairForeignHooks(root, hookName).length > 0;
    const info2 = blockInfo(t, mark, root);
    if (info2.state === "installed") return { path: t.ownerFile, action: "unchanged", manager: t.manager };
    return {
      path: t.ownerFile,
      action: t.manager === "exec-exit" || t.manager === "not-shell" ? "unreachable" : "managed-elsewhere",
      manager: t.manager,
      // A stale block IS reachable — the manager's file already carries one, it
      // just cannot run. Saying "a hook manager owns this hook" would send the
      // user looking for a block that is right there (issue #315).
      reason: info2.state === "stale" ? `the Hunch block in ${basename(info2.file)} is stale (${info2.staleReason ?? "its command is not a Hunch launcher"}) \u2014 replace it with the snippet below` : repaired ? `${t.reason}; the lines an earlier release put in it are removed` : t.reason,
      snippet: snippetFor(t, mark, build, invocation),
      ...info2.state === "stale" ? { stale: true } : {}
    };
  }
  const info = blockInfo(t, mark, root);
  const shared = sharedInvocationFor(root, mark, invocation, info);
  const blk = build(shared?.invocation ?? invocation, GIT_CONTEXT);
  const hookPath = t.hookPath;
  const cur = existsSync(hookPath) ? readFileSync(hookPath, "utf8") : null;
  const blockRe = new RegExp(`${escapeRe(mark)}[\\s\\S]*?${escapeRe(end)}`);
  const own = cur?.includes(mark) ? ownBlockText(cur, mark, blockRe) : "";
  const lost = shared && !shared.own ? [...shared.flags.filter((f) => !builtFlags(blk, mark).includes(f)), ...LOCAL_ONLY_RE.test(own) && !LOCAL_ONLY_RE.test(blk) ? [LOCAL_ONLY_LABEL] : []] : [];
  const sharedNote = shared ? { sharedInvocation: shared.invocation, ...lost.length > 0 ? { droppedFlags: lost } : {} } : {};
  const barred = notWritable(dirname(hookPath));
  if (barred) return { path: hookPath, action: "unreachable", reason: `Git's hooks can't be kept in ${dirname(hookPath)} (${barred})` };
  if (cur === null) {
    writeFileSync(hookPath, `#!/bin/sh
${blk}
`);
    chmodSync(hookPath, 493);
    return { path: hookPath, action: "created", ...sharedNote };
  }
  if (cur.includes(mark)) {
    const closed = blockRe.test(cur);
    let next = blk;
    let note = sharedNote;
    if (shared?.own) {
      const carried = builtFlags(own, mark, root);
      const asked = builtFlags(blk, mark);
      const keepsLocalOnly = LOCAL_ONLY_RE.test(own);
      const kept = [...carried.filter((f) => !asked.includes(f)), ...keepsLocalOnly && !LOCAL_ONLY_RE.test(blk) ? [LOCAL_ONLY_LABEL] : []];
      const added = [...asked.filter((f) => !carried.includes(f)), ...!keepsLocalOnly && LOCAL_ONLY_RE.test(blk) ? [LOCAL_ONLY_LABEL] : []];
      const keptNote = { ...sharedNote, ...kept.length > 0 ? { keptFlags: kept } : {} };
      if (added.length === 0) return { path: hookPath, action: "kept-shared", ...keptNote };
      next = build(shared.invocation, GIT_CONTEXT, { flags: carried, localOnly: keepsLocalOnly });
      note = { ...keptNote, addedFlags: added };
    }
    if (!closed) {
      return {
        path: hookPath,
        action: "unreachable",
        reason: `the Hunch block in ${basename(hookPath)} has no closing \`${end}\` line, so it cannot be updated in place \u2014 replace it with the snippet below`,
        snippet: next,
        stale: true,
        live: true
      };
    }
    const updated = cur.replace(blockRe, () => next);
    if (updated === cur) return { path: hookPath, action: "unchanged", ...sharedNote };
    writeFileSync(hookPath, updated);
    chmodSync(hookPath, 493);
    return { path: hookPath, action: "updated", ...note };
  }
  const appended = cur.endsWith("\n") ? `${cur}${blk}
` : `${cur}
${blk}
`;
  writeFileSync(hookPath, appended);
  chmodSync(hookPath, 493);
  return { path: hookPath, action: "appended", ...sharedNote };
}
function notWritable(dir) {
  try {
    mkdirSync(dir, { recursive: true });
    accessSync(dir, constants.W_OK);
    return statSync(dir).isDirectory() ? null : "not a folder";
  } catch (e) {
    return e.code ?? "not writable";
  }
}
function isHunchRepoRoot(root) {
  try {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    return pkg.name === HUNCH_PACKAGE_NAME;
  } catch {
    return false;
  }
}
function selfBuildInvocation(root, invocation) {
  const main = mainWorktreeRoot(root);
  if (!isHunchRepoRoot(main)) return invocation;
  const entry = join(main, "src", "cli", "index.ts");
  const tsx = join(main, "node_modules", "tsx", "dist", "cli.mjs");
  if (!existsSync(entry) || !existsSync(tsx)) return invocation;
  return `${JSON.stringify(process.execPath)} ${JSON.stringify(tsx)} ${JSON.stringify(entry)}`;
}
function installPostCommitHook(root, invocation, opts = {}) {
  return installManagedBlock(root, "post-commit", MARK, ENDMARK, (inv, ctx, keep) => block(ctx.portable ? inv : selfBuildInvocation(root, inv), opts, keep), invocation);
}
var PRE_MARK = "# >>> hunch pre-commit (constraint guard) >>>";
var PRE_END = "# <<< hunch pre-commit <<<";
function installPreCommitHook(root, invocation, strict = false) {
  const build = (inv, ctx, keep) => {
    const on = strict || keep?.flags.includes("--strict");
    const cmd = `${inv} check --staged${on ? " --strict" : ""}`;
    const fold = `if [ -z "$HUNCH_FOLDED$HUNCH_SYNC" ] && [ -f .hunch-cache/held-captures.json ] && grep -q '"next-commit"' .hunch/config.json 2>/dev/null; then ${inv} fold-held --quiet || true; fi`;
    const alone = ctx.checkoutType !== GIT_CONTEXT.checkoutType;
    const needs = programFiles(inv), there = needs.map((f) => `[ -e ${JSON.stringify(f)} ]`).join(" && ");
    const run = [...on ? [`${cmd} || exit $?`, "HUNCH_FOLDED=1"] : [`${cmd} && HUNCH_FOLDED=1 || true`], "unset HUNCH_WITH_HELD", fold];
    return [
      PRE_MARK,
      ...alone ? [] : ["hunch_before=$?"],
      `if ${SET_UP_HERE_SH}; then`,
      ...there ? [`if ${there}; then`] : [],
      "export HUNCH_WITH_HELD=1",
      ...run,
      ...there ? ["else", '  echo "Hunch did not check this commit: the Node or the Hunch its hook runs is gone. Your next assistant session or \\`hunch init\\` repairs that." >&2', "fi"] : [],
      "fi",
      ...alone ? [] : ['[ "$hunch_before" -eq 0 ] || ! :'],
      PRE_END
    ].join("\n");
  };
  return installManagedBlock(root, "pre-commit", PRE_MARK, PRE_END, build, invocation);
}
var GROUNDING_MERGE_MARK = "# >>> hunch post-merge >>>";
var GROUNDING_MERGE_END = "# <<< hunch post-merge <<<";
var REPAIR_MERGE_MARK = "# >>> hunch post-merge (repair-provenance) >>>";
var REPAIR_MERGE_END = "# <<< hunch post-merge (repair-provenance) <<<";
function groundingMergeBlock(invocation) {
  return [
    GROUNDING_MERGE_MARK,
    `if [ -z "$HUNCH_SYNC" ] && ${SET_UP_HERE_SH}; then`,
    "  if ! git diff --quiet ORIG_HEAD HEAD -- .hunch 2>/dev/null; then",
    `    ( HUNCH_SYNC=1 ${invocation} grounding --refresh 2>/dev/null || true )`,
    "  fi",
    "fi",
    GROUNDING_MERGE_END
  ].join("\n");
}
function repairProvenanceMergeBlock(invocation) {
  return [
    REPAIR_MERGE_MARK,
    `if [ -z "$HUNCH_MERGE_SYNC" ] && ${SET_UP_HERE_SH}; then`,
    "  export HUNCH_MERGE_SYNC=1",
    // Detect-and-queue only, never --apply: the file-overlap match is not strong
    // enough to trust an unattended write to shared memory. A human confirms the
    // queue (.hunch/pending-commit-repairs.json) with `repair-provenance --apply`.
    `  ( ${invocation} repair-provenance --from-hook --quiet || true ) >/dev/null 2>&1 </dev/null &`,
    "fi",
    REPAIR_MERGE_END
  ].join("\n");
}
var ACTION_RANK = { created: 3, appended: 2, updated: 2, unchanged: 1, "kept-shared": 1, "managed-elsewhere": 0, unreachable: 0, "opted-out": 0 };
var writes = (h) => h.action !== "managed-elsewhere" && h.action !== "unreachable" && h.action !== "opted-out";
function installPostMergeHook(root, invocation) {
  const grounding = installManagedBlock(root, "post-merge", GROUNDING_MERGE_MARK, GROUNDING_MERGE_END, (inv, ctx) => groundingMergeBlock(ctx.portable ? inv : selfBuildInvocation(root, inv)), invocation);
  const repair = installManagedBlock(root, "post-merge", REPAIR_MERGE_MARK, REPAIR_MERGE_END, repairProvenanceMergeBlock, invocation);
  if (grounding.action === "opted-out") return grounding;
  if (!writes(grounding) && !writes(repair)) {
    if (!grounding.snippet) return grounding;
    return { ...grounding, snippet: `${grounding.snippet}
${stripComment(repair.snippet ?? "", grounding.manager)}` };
  }
  if (!writes(grounding)) return grounding;
  if (!writes(repair)) return repair;
  const picked = ACTION_RANK[repair.action] >= ACTION_RANK[grounding.action] ? repair : grounding;
  const other = picked === repair ? grounding : repair;
  return {
    ...picked,
    ...picked.sharedInvocation ?? other.sharedInvocation ? { sharedInvocation: picked.sharedInvocation ?? other.sharedInvocation } : {},
    ...picked.keptFlags ?? other.keptFlags ? { keptFlags: picked.keptFlags ?? other.keptFlags } : {},
    ...picked.droppedFlags ?? other.droppedFlags ? { droppedFlags: picked.droppedFlags ?? other.droppedFlags } : {}
  };
}
function stripComment(snippet, manager) {
  if (manager === "not-shell") return snippet.split("\n").slice(3).join("\n");
  if (manager === "lefthook") return snippet.split("\n").slice(2).join("\n");
  if (manager !== "pre-commit" && manager !== "exec-exit") return snippet;
  return snippet.split("\n").filter((l, i) => !(i === 0 && l.startsWith("# "))).join("\n");
}
var CHECKOUT_MARK = "# >>> hunch post-checkout (workspace ledger) >>>";
var CHECKOUT_END = "# <<< hunch post-checkout (workspace ledger) <<<";
function checkoutBlock(invocation, ctx = GIT_CONTEXT) {
  return [
    CHECKOUT_MARK,
    `if [ -z "$HUNCH_SYNC" ] && [ "${ctx.checkoutType}" = "1" ] && ${SET_UP_HERE_SH}; then`,
    // Records that wait for a commit of the branch just left. Put aside before git returns, so that
    // the next `git add -A` can't meet them here.
    `  if grep -q '\\.json"' .hunch-cache/held-captures.json 2>/dev/null; then ${invocation} fold-held --stow >/dev/null 2>&1 || true; fi`,
    `  ( HUNCH_SYNC=1 ${invocation} workspaces snapshot --quiet || true ) >/dev/null 2>&1 </dev/null &`,
    `elif [ -z "$HUNCH_SYNC" ] && [ "${ctx.checkoutType}" = "1" ] && grep -q '\\.json"' .hunch-cache/held-captures.json 2>/dev/null; then`,
    `  ${invocation} fold-held --stow >/dev/null 2>&1 || true`,
    "fi",
    CHECKOUT_END
  ].join("\n");
}
function installPostCheckoutHook(root, invocation) {
  return installManagedBlock(root, "post-checkout", CHECKOUT_MARK, CHECKOUT_END, checkoutBlock, invocation);
}
function reportEntry(root, hookName, marks) {
  const states = marks.map((mark) => {
    const t = resolveHookTarget(root, hookName, mark);
    return { t, ...blockInfo(t, mark, root) };
  });
  const unreachable = states.find((s) => s.state === "unreachable");
  const stale = states.find((s) => s.state === "stale");
  const pick = unreachable ?? stale ?? states.find((s) => s.state === "missing") ?? states[0];
  if (!pick) throw new Error("reportEntry needs at least one marker");
  const state = unreachable ? "unreachable" : stale ? "stale" : states.every((s) => s.state === "installed") ? "installed" : "missing";
  const invocation = [...new Set(states.map((s) => s.invocation).filter((i) => !!i))].join(" \xB7 ");
  const flags = BLOCK_FLAGS.filter((f) => states.some((s) => s.flags?.includes(f)));
  return {
    state,
    manager: pick.t.manager,
    path: state === "unreachable" && pick.t.manager !== "husky" ? pick.t.hookPath : state === "stale" ? pick.file : pick.t.ownerFile,
    ...state === "unreachable" ? { reason: pick.t.reason } : state === "stale" ? { reason: pick.staleReason } : {},
    ...invocation ? { invocation } : {},
    ...flags.length ? { flags } : {}
  };
}
function hookReport(root) {
  return {
    postCommit: reportEntry(root, "post-commit", [MARK]),
    preCommit: reportEntry(root, "pre-commit", [PRE_MARK]),
    postMerge: reportEntry(root, "post-merge", [GROUNDING_MERGE_MARK, REPAIR_MERGE_MARK]),
    postCheckout: reportEntry(root, "post-checkout", [CHECKOUT_MARK])
  };
}
function preCommitFoldMissing(root) {
  try {
    const t = resolveHookTarget(root, "pre-commit", PRE_MARK);
    if (blockInfo(t, PRE_MARK, root).state === "stale") return true;
    const text = [t.ownerFile, t.hookPath].map((p) => existsSync(p) ? readText(p) : null).filter((x) => x !== null).join("\n");
    return !/\bfold-held\b/.test(text);
  } catch {
    return false;
  }
}
function takesPartialFold(root) {
  try {
    const t = resolveHookTarget(root, "post-commit", MARK);
    return blockInfo(t, MARK, root).state === "installed" && [t.ownerFile, t.hookPath].some((p) => readText(p)?.includes(PARTIAL_FOLD));
  } catch {
    return false;
  }
}
function strictGuardSoftened(file) {
  return /--strict\s*\|\|\s*true\b/.test(readText(file) ?? "");
}
function hookStatus(root) {
  const r = hookReport(root);
  return {
    postCommit: r.postCommit.state === "installed",
    preCommit: r.preCommit.state === "installed",
    postMerge: r.postMerge.state === "installed",
    postCheckout: r.postCheckout.state === "installed"
  };
}
function planHookRemoval(root) {
  const ends = {
    [MARK]: ENDMARK,
    [PRE_MARK]: PRE_END,
    [GROUNDING_MERGE_MARK]: GROUNDING_MERGE_END,
    [REPAIR_MERGE_MARK]: REPAIR_MERGE_END,
    [CHECKOUT_MARK]: CHECKOUT_END
  };
  const byHook = /* @__PURE__ */ new Map();
  for (const [hookName, mark] of managedBlocks()) byHook.set(hookName, [...byHook.get(hookName) ?? [], mark]);
  const out = [];
  for (const [hookName, marks] of byHook) {
    const t = resolveHookTarget(root, hookName, marks[0]);
    if (t.manager !== "none" && t.manager !== "exec-exit" && t.manager !== "not-shell") {
      const owner = readText(t.ownerFile);
      const inConfig = t.manager === "pre-commit" || t.manager === "lefthook";
      if (owner !== null && marks.some((m) => owner.includes(m) || inConfig && owner.includes(preCommitId(m)))) {
        out.push({ path: t.ownerFile, hookName, reason: `${t.manager} owns this hook; remove the Hunch block from it by hand` });
      }
      continue;
    }
    const cur = readText(t.hookPath);
    if (cur === null || !marks.some((m) => cur.includes(m))) continue;
    let next = cur;
    let damaged = false;
    for (const mark of marks) {
      if (!next.includes(mark)) continue;
      const m = new RegExp(`${escapeRe(mark)}[\\s\\S]*?${escapeRe(ends[mark])}`).exec(next);
      if (!m) {
        damaged = true;
        continue;
      }
      const end = m.index + m[0].length;
      next = next.slice(0, m.index) + next.slice(end + eolLengthAt(next, end));
    }
    if (damaged) {
      out.push({ path: t.hookPath, hookName, reason: "a Hunch block here has no closing marker; remove it by hand" });
      continue;
    }
    const body = normalizeEol(next).split("\n").filter((l, i) => !(i === 0 && l.startsWith("#!")));
    out.push({ path: t.hookPath, hookName, next: body.every((l) => l.trim() === "") ? null : next });
  }
  return out;
}
function repairForeignHooks(root, only) {
  const repaired = [];
  for (const h of planHookRemoval(root)) {
    const language = foreignHookLanguage(readText(h.path) ?? "");
    if (!language || !h.next || only !== void 0 && h.hookName !== only) continue;
    writeFileSync(h.path, h.next);
    repaired.push(`${h.hookName} (it is ${language}: took out the lines that broke it; \`hunch init\` prints how to add them)`);
  }
  return repaired;
}
function machineHooksDir(root) {
  const dir = resolve(root, hooksDir(root));
  const common = gitCommonDir(root);
  const top = gitRun(["rev-parse", "--show-toplevel"], root).stdout;
  return common && top && !isInside(common, dir) && !isInside(top, dir) ? dir : null;
}
function machineHooksLine(root) {
  const dir = machineHooksDir(root);
  return dir ? [`  \u26A0 your git hooks folder (core.hooksPath: ${dir}) is shared with other repositories; Hunch's hooks there do nothing in one where Hunch isn't set up`] : [];
}
function hookInvocationLines(report2, running) {
  const named = [["post-commit", report2.postCommit], ["post-merge", report2.postMerge], ["pre-commit", report2.preCommit], ["post-checkout", report2.postCheckout]].filter(([, e]) => e.invocation && (e.state === "installed" || e.state === "stale"));
  const grouped = /* @__PURE__ */ new Map();
  for (const [name, e] of named) grouped.set(e.invocation, [...grouped.get(e.invocation) ?? [], name]);
  return [...grouped].map(([inv, names]) => `${names.join(", ")} \u2192 ${inv}${running && inv !== running ? ` (differs from the running Hunch: ${running})` : ""}`);
}
var KEPT_HOW = " \u2014 to change its options, re-run `hunch init` with a Hunch that is not inside a linked worktree (a global install, or the main checkout's)";
function formatHookInstall(root, label, h, detail = "") {
  if (h.action === "kept-shared") {
    const flags = h.keptFlags?.length ? ` with ${h.keptFlags.join(" ")}` : "";
    const how = h.keptFlags?.length ? KEPT_HOW : "";
    return [`  \u2713 ${label} kept \u2014 the shared hook keeps running ${h.sharedInvocation}${flags} (not re-pointed at this worktree)${how}`];
  }
  if (h.action === "opted-out") return [`  - ${label} skipped \u2014 ${h.reason}`];
  if (writes(h)) {
    const opts = [h.addedFlags?.length ? `added ${h.addedFlags.join(" ")}` : "", h.keptFlags?.length ? `kept its existing ${h.keptFlags.join(" ")}` : ""].filter(Boolean).join(", ");
    const union = opts ? ` \u2014 ${opts} (a worktree re-run adds options, never removes them)${h.keptFlags?.length ? KEPT_HOW : ""}` : "";
    const said = h.keptFlags?.length ? "" : detail;
    const lost = h.droppedFlags?.length ? ` \u2014 the previous block's ${h.droppedFlags.join(" ")} was not carried over; re-run with the option to restore it` : "";
    if (h.sharedInvocation) return [`  \u2713 ${label} ${h.action}${said} \u2014 runs the repo's shared Hunch (${h.sharedInvocation}), not this worktree's${union}${lost}`];
    return [`  \u2713 ${label} ${h.action}${detail}${lost}`];
  }
  const shown = isInside(root, h.path) ? relative(realish(root), realish(h.path)).replace(/\\/g, "/") : h.path;
  return [
    `  \u26A0 ${label} NOT ${h.live ? "updated" : "installed"} \u2014 ${h.reason ?? "a hook manager owns this hook"}`,
    // A stale block is already there and the reason said to replace it; anything
    // else is missing and has to be added.
    ...h.snippet ? [`    ${h.stale ? "replace the Hunch block in" : "add this to"} ${shown} yourself:`, ...h.snippet.split("\n").map((l) => `      ${l}`)] : []
  ];
}
function sharedHooksNote(root, installs) {
  const { linked, count } = worktreeTops(root);
  if (linked.length === 0) return [];
  const d = hooksDir(root);
  const dir = isAbsolute(d) ? d : join(root, d);
  const common = gitCommonDir(root);
  const top = gitRun(["rev-parse", "--show-toplevel"], root).stdout;
  const dirShared = common !== "" && isInside(common, dir) || top !== "" && !isInside(top, dir);
  if (dirShared) {
    const bound = [];
    const tops = /* @__PURE__ */ new Set();
    for (const [hookName, m] of managedBlocks()) {
      const info = blockInfo(resolveHookTarget(root, hookName, m), m, root);
      const at = info.invocation ? worktreeBound(info.invocation, linked) : null;
      if (!at) continue;
      tops.add(at);
      if (!bound.includes(hookName)) bound.push(hookName);
    }
    if (bound.length > 0) {
      const one = bound.length === 1;
      const where = tops.size > 1 ? `linked worktrees (${[...tops][0]})` : `a linked worktree (${[...tops][0]})`;
      return [`  \u26A0 shared hooks dir (${dir}) \u2014 ${bound.join(", ")} run${one ? "s" : ""} Hunch from inside ${where}; removing that worktree breaks ${one ? "it" : "them"} for every checkout of this repo \u2014 install Hunch globally or in the main checkout, then re-run \`hunch init\` with it to re-point ${one ? "it" : "them"}`];
    }
  }
  if (!isLinkedWorktree(root)) return [];
  const wrote = installs.some((h) => writes(h));
  if (!dirShared || !wrote) return ["  \u2713 linked worktree \u2014 sharing the repo's memory"];
  if (installs.some((h) => h.sharedInvocation)) {
    return [`  \u2713 linked worktree \u2014 sharing the repo's memory; the hooks dir is shared by ${count} worktrees (${dir}) and keeps running the repo's Hunch, not this worktree's`];
  }
  return [`  \u2713 linked worktree \u2014 sharing the repo's hooks + memory (hooks dir is shared by ${count} worktrees: ${dir})`];
}
function refreshGitHooks(root, invocation) {
  const changed = repairForeignHooks(root);
  if (isLinkedWorktree(root)) return changed;
  const report2 = hookReport(root);
  const run = (entry) => {
    const gone = entry.state === "stale" && (entry.reason?.endsWith(GONE) ?? false);
    if (entry.state !== "installed" && !gone || entry.manager !== "none") return null;
    if (gone) return invocation;
    if (!entry.invocation || entry.invocation.includes(" \xB7 ")) return invocation;
    return /[\\/]_npx[\\/]|@davesheffer\/hunch@\d/.test(entry.invocation) ? invocation : entry.invocation;
  };
  const has = (entry, flag) => entry.flags?.includes(flag) ?? false;
  const text = (entry) => readText(entry.path) ?? "";
  const done = (name, h) => {
    if (h.action === "updated") changed.push(name);
  };
  const pc = run(report2.postCommit), pre = run(report2.preCommit), pm = run(report2.postMerge), co = run(report2.postCheckout);
  if (pc) done("post-commit", installPostCommitHook(root, pc, { private: has(report2.postCommit, "--private"), commit: has(report2.postCommit, "--commit"), localOnly: LOCAL_ONLY_RE.test(text(report2.postCommit)) }));
  if (pre && !strictGuardSoftened(report2.preCommit.path)) done("pre-commit", installPreCommitHook(root, pre, has(report2.preCommit, "--strict")));
  if (pm) done("post-merge", installPostMergeHook(root, pm));
  if (co) done("post-checkout", installPostCheckoutHook(root, co));
  return changed;
}

// src/integrations/memoryOwner.ts
import { execFileSync } from "node:child_process";
import { existsSync as existsSync2, mkdirSync as mkdirSync2, readdirSync, readFileSync as readFileSync2 } from "node:fs";
import { join as join2 } from "node:path";
var ownersDir = (hunchDir) => join2(hunchDir, "projects");
function owners(hunchDir) {
  let names;
  try {
    names = readdirSync(ownersDir(hunchDir)).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  return names.flatMap((name) => {
    try {
      const o = JSON.parse(readFileSync2(join2(ownersDir(hunchDir), name), "utf8"));
      return typeof o.id === "string" ? [{ id: o.id, first_commits: Array.isArray(o.first_commits) ? o.first_commits.filter((c) => typeof c === "string") : [] }] : [];
    } catch {
      return [];
    }
  });
}
function firstCommits(root) {
  if (!isCompleteRepo(root)) return [];
  try {
    return execFileSync("git", ["-C", root, "rev-list", "--max-parents=0", "HEAD"], { encoding: "utf8", env: foreignRepoEnv(process.env), stdio: ["ignore", "pipe", "ignore"], timeout: 1e4 }).split("\n").filter(Boolean).sort();
  } catch {
    return [];
  }
}
var connectedTo = (root, hunchDir) => {
  const common = checkoutCommonDir(root);
  try {
    const { privateDir } = JSON.parse(readFileSync2(join2(common, "hunch", "local.json"), "utf8"));
    return typeof privateDir === "string" && sameFilesystemEntry(privateDir, hunchDir);
  } catch {
    return false;
  }
};
var holdsRecords = (hunchDir) => ["decisions", "constraints", "bugs", "findings"].some((kind) => {
  try {
    return readdirSync(join2(hunchDir, kind)).some((n) => n.endsWith(".json"));
  } catch {
    return false;
  }
});
function memoryFits(root, hunchDir) {
  const known = owners(hunchDir), id = repoIdOf(root);
  if (connectedTo(root, hunchDir) || known.some((o) => o.id === id)) return {};
  if (!known.length) return holdsRecords(hunchDir) && !id ? { warn: "this memory already holds records. If they are another project's, use a repository or folder of its own for each project" } : {};
  const first = firstCommits(root), same = known.find((o) => o.first_commits.some((c) => first.includes(c)));
  if (same) {
    if (!id) writeConfig(hunchPaths(root), { repo_id: same.id });
    return {};
  }
  if (!id && !first.length) return {};
  return { refused: "this is the memory of another project. Two projects in one memory would be told each other's reasons, so use a repository or folder of its own for each project" };
}
function aboutThisProject(root, hunchDir) {
  const named = /* @__PURE__ */ new Set();
  for (const [kind, field] of [["decisions", "related_files"], ["bugs", "affected_files"], ["constraints", "scope"], ["findings", "affected_files"]]) {
    let files = [];
    try {
      files = readdirSync(join2(hunchDir, kind)).filter((n) => n.endsWith(".json")).slice(0, 200);
    } catch {
    }
    for (const f of files) {
      try {
        const list = JSON.parse(readFileSync2(join2(hunchDir, kind, f), "utf8"))[field];
        for (const path of Array.isArray(list) ? list : []) if (typeof path === "string" && path && !/[*?{[!]|^\/|\.\./.test(path)) named.add(path);
      } catch {
      }
    }
  }
  return [...named].filter((path) => existsSync2(join2(root, path))).length * 2 >= named.size;
}
function claimMemory(root, hunchDir) {
  try {
    if (existsSync2(ownersDir(hunchDir)) || !holdsRecords(hunchDir)) return;
    const id = repoIdOf(root);
    if (!id || !aboutThisProject(root, hunchDir)) return;
    mkdirSync2(ownersDir(hunchDir), { recursive: true });
    writeFileAtomic(join2(ownersDir(hunchDir), `${id}.json`), `${JSON.stringify({ id, first_commits: firstCommits(root) }, null, 2)}
`);
  } catch {
  }
}

// src/core/chatNotes.ts
import { appendFileSync, closeSync, constants as constants2, fstatSync, lstatSync, mkdirSync as mkdirSync3, openSync, readFileSync as readFileSync3, unlinkSync, writeFileSync as writeFileSync2 } from "node:fs";
import { join as join3 } from "node:path";
var FILE = "chat.jsonl";
var MAX_SAID = 2e3;
var MAX_ASKED = 1200;
var CHAT_MAX_CHARS = 8e3;
var MAX_FILE_BYTES = 1024 * 1024;
var MAX_AGE_MS = 3 * 24 * 36e5;
var withoutSecrets = (text) => proseWithoutSecrets(text, void 0, true);
var ownWords = (prompt) => stripHostBlocks(prompt).replace(/<pasted_content\b[^>]*>[\s\S]*?(?:<\/pasted_content>|$)/gi, " [pasted text] ").replace(/```[\s\S]*?(?:```|$)/g, " [code] ").trim();
var chatFile = (root) => storeArtifactPath(join3(root, ".hunch"), "local", FILE);
function noteChat(root, entry) {
  let fd;
  try {
    const said = withoutSecrets(ownWords(entry.said));
    if (!entry.session || !new RegExp("\\p{L}", "u").test(said) || said.startsWith("/")) return;
    const hunchDir = join3(root, ".hunch");
    if (!lstatSync(hunchDir).isDirectory()) return;
    mkdirSync3(storeArtifactPath(hunchDir, "local"), { recursive: true });
    try {
      writeFileSync2(storeArtifactPath(hunchDir, "local", ".gitignore"), "*\n", { flag: "wx" });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
    const line = { at: Date.now(), session: entry.session, branch: entry.branch, asked: withoutSecrets(entry.asked).trim().slice(-MAX_ASKED), said: said.slice(0, MAX_SAID) };
    fd = openSync(chatFile(root), constants2.O_WRONLY | constants2.O_APPEND | constants2.O_CREAT | (constants2.O_NOFOLLOW ?? 0), 384);
    const st = fstatSync(fd);
    if (!st.isFile() || st.nlink > 1 || st.size > MAX_FILE_BYTES) return;
    appendFileSync(fd, `${JSON.stringify(line)}
`);
  } catch {
  } finally {
    if (fd !== void 0) closeSync(fd);
  }
}
function readChat(root) {
  try {
    const file = chatFile(root);
    if (lstatSync(file).size > MAX_FILE_BYTES * 2) return [];
    return readFileSync3(file, "utf8").split("\n").flatMap((line) => {
      try {
        const e = JSON.parse(line);
        return typeof e?.at === "number" && [e.session, e.branch, e.asked, e.said].every((v) => typeof v === "string") ? [e] : [];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}
function chatFor(root, files, branch, now = Date.now()) {
  const entries = readChat(root).filter((e) => e.at <= now && now - e.at < MAX_AGE_MS && e.branch === branch);
  const sessions = [...new Set(entries.map((e) => e.session))];
  const edited = sessions.filter((s) => sessionFiles(s).some((f) => files.includes(f)));
  const used = edited.length ? edited : sessions.length === 1 ? sessions : [];
  const kept = [];
  let size = 0;
  for (const e of entries.filter((x) => used.includes(x.session)).reverse()) {
    const text = `${e.asked ? `ASSISTANT: ${e.asked}
` : ""}PERSON: ${e.said}`;
    if (size + text.length > CHAT_MAX_CHARS) break;
    kept.unshift(text);
    size += text.length;
  }
  return kept.length ? { text: kept.join("\n\n"), entries: kept.length, sessions: used, until: now } : null;
}
function lastChat(root, branch, session, now = Date.now()) {
  const earlier = readChat(root).filter((e) => e.at <= now && now - e.at < MAX_AGE_MS && e.branch === branch && e.session !== session);
  return earlier.filter((e) => e.session === earlier.at(-1).session).slice(-2).map(({ asked, said }) => ({ asked, said }));
}
function dropChat(root) {
  try {
    unlinkSync(chatFile(root));
  } catch {
  }
}
function forgetChat(root, read3, now = Date.now()) {
  try {
    const all = readChat(root);
    const left = all.filter((e) => now - e.at < MAX_AGE_MS && !(read3 && e.at <= read3.until && read3.sessions.includes(e.session)));
    if (left.length === all.length) return;
    if (left.length) writeFileAtomic(chatFile(root), left.map((e) => `${JSON.stringify(e)}
`).join(""));
    else unlinkSync(chatFile(root));
  } catch {
  }
}

// src/integrations/sharedRoute.ts
import { dirname as dirname2 } from "node:path";
var pinnedSharedRoutes = /* @__PURE__ */ new WeakMap();
function pinSharedRemote(store, remote) {
  pinnedSharedRoutes.set(store, remote);
}
function sharedRemoteFor(store) {
  if (store.mode !== "shared" || !store.privateDir) return void 0;
  return pinnedSharedRoutes.get(store) ?? advertisedTeamRemoteContract(store.publicRoot, dirname2(store.privateDir));
}

// src/core/saveNudge.ts
import { createHash } from "node:crypto";
import { mkdirSync as mkdirSync4, readFileSync as readFileSync4, realpathSync as realpathSync2, statSync as statSync2, writeFileSync as writeFileSync3 } from "node:fs";
import { join as join4 } from "node:path";
var THINKING_TOOL = "hunch_record_finding(thinking)";
var MIN_MESSAGES = 5;
var MIN_LETTERS = 300;
var PAUSE_MS = 15 * 6e4;
var LONG_MESSAGES = 12;
var MIN_MESSAGE_LETTERS = 12;
var EMPTY = { messages: 0, letters: 0, started: 0, last: 0, unheeded: 0 };
var stretchFile = (session) => join4(hookCacheDir(), `talk-${session.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80)}.json`);
function savedFile(root) {
  let real = root;
  try {
    real = realpathSync2(root);
  } catch {
  }
  return join4(hookCacheDir(), `saved-${createHash("sha256").update(real.toLowerCase()).digest("hex").slice(0, 16)}`);
}
function read(session) {
  try {
    const raw = JSON.parse(readFileSync4(stretchFile(session), "utf8"));
    const n = (v) => typeof v === "number" && Number.isFinite(v) ? v : 0;
    return { messages: n(raw.messages), letters: n(raw.letters), started: n(raw.started), last: n(raw.last), unheeded: n(raw.unheeded) };
  } catch {
    return EMPTY;
  }
}
function write(session, s) {
  try {
    mkdirSync4(hookCacheDir(), { recursive: true });
    writeFileSync3(stretchFile(session), JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}
function noteSaved(root) {
  try {
    mkdirSync4(hookCacheDir(), { recursive: true });
    writeFileSync3(savedFile(root), "");
  } catch {
  }
}
function talkEndedUnsaved(session, root, text, lastCommitAt, now = Date.now()) {
  if (!session) return false;
  let s = read(session);
  let savedAt = 0;
  try {
    savedAt = statSync2(savedFile(root)).mtimeMs;
  } catch {
  }
  if (s.messages && savedAt >= s.started) s = EMPTY;
  const patience = 2 ** Math.min(s.unheeded, 6);
  const ended = text === null || now - s.last >= PAUSE_MS || s.messages >= LONG_MESSAGES * patience;
  let ask = ended && s.messages >= MIN_MESSAGES * patience && s.letters >= MIN_LETTERS * patience;
  if (ask && lastCommitAt() >= Math.floor(s.started / 1e3) * 1e3) {
    ask = false;
    s = EMPTY;
  }
  if (ask) s = { ...EMPTY, unheeded: s.unheeded + 1 };
  const letters = text === null ? 0 : (ownWords(text).match(/[\p{L}\p{N}]/gu) ?? []).length;
  if (letters >= MIN_MESSAGE_LETTERS) s = { ...s, messages: s.messages + 1, letters: s.letters + letters, started: s.started || now };
  if (text !== null) s = { ...s, last: now };
  return write(session, s) && ask;
}
var saveNudge = (where) => `Nothing from the conversation so far is saved in Hunch. If part of it is worth having next time, save one short summary along with your next reply: settled by the user \u2192 hunch_record_decision; found out \u2192 hunch_record_finding; still being weighed \u2192 ${THINKING_TOOL}. Fold related points into one record, and update the record if there already is one. If nothing is worth keeping, go on without a word about this. It goes to ${where}; tell the user in a few words what you saved and where.`;

// src/integrations/sync.ts
import { createHash as createHash2, randomBytes } from "node:crypto";
import { execFileSync as execFileSync3, spawnSync as spawnSync2 } from "node:child_process";
import { closeSync as closeSync2, existsSync as existsSync3, mkdirSync as mkdirSync5, openSync as openSync2, readFileSync as readFileSync5, realpathSync as realpathSync3, renameSync, rmSync, statSync as statSync3, writeSync } from "node:fs";
import { basename as basename2, dirname as dirname3, isAbsolute as isAbsolute2, join as join5, relative as relative2, resolve as resolve2, sep } from "node:path";

// src/integrations/commitStyle.ts
import { execFileSync as execFileSync2 } from "node:child_process";
var SAMPLE = 200;
var ENOUGH = 20;
var ENVIRONMENT = /^(?:qa|demo|test|sandbox|preview|heroku|gh-pages|deploy(?:ment)?)$/i;
function lines(root, ...args) {
  try {
    return execFileSync2("git", ["-C", root, ...args], { encoding: "utf8", env: foreignRepoEnv(process.env), stdio: ["ignore", "pipe", "ignore"], timeout: 2e4, maxBuffer: 32 * 1024 * 1024 }).split("\n").filter(Boolean);
  } catch {
    return [];
  }
}
function mainline(root) {
  const [remote] = lines(root, "symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD");
  if (remote) return remote;
  return ["main", "master"].find((b) => lines(root, "rev-parse", "-q", "--verify", `refs/heads/${b}`).length) ?? (checkedOutBranch(root) || "HEAD");
}
function suggestCommitStyle(root) {
  const main = mainline(root);
  const landed = lines(root, "log", main, "--first-parent", `-${SAMPLE}`, "--format=%P%x1f%s").map((l) => l.split("")).filter(([, subject]) => !/^hunch\b/.test(subject));
  const exclude = [...new Set(lines(root, "for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes").map((r) => r.replace(/^refs\/(?:heads|remotes\/[^/]+)\//, "")))].filter((b) => ENVIRONMENT.test(b) && !isDeployBranch(b)).sort();
  if (landed.length < ENOUGH) return { style: "next-commit", why: "there isn't enough history to tell how you work, so Hunch adds no commits of its own", exclude };
  const reviewed = landed.filter(([parents, subject]) => parents.includes(" ") || /\(#\d+\)$/.test(subject)).length;
  const share = `${reviewed} of the last ${landed.length} changes on ${main}`;
  return reviewed * 2 >= landed.length ? { style: "milestones", why: `${share} came in through a branch, so one memory commit can close each piece of work`, exclude } : { style: "next-commit", why: `${landed.length - reviewed} of the last ${landed.length} changes were committed straight to ${main}, so memory rides your own commits`, exclude };
}
var styleSetting = (style, exclude) => style === "next-commit" ? "next-commit" : exclude.length ? { milestones: exclude.map((b) => `!${b}`) } : "milestones";

// src/integrations/sync.ts
function flushMemoryHome(store, publicHunchDir, home, message, remoteOverride) {
  const named = message.split("\n", 1)[0].match(/\b(?:dec|bug|con|fnd|rb|tht)_\w+/g);
  if (named?.length && named.every((id) => store.isPersonalId(id))) return null;
  if (home === "private") {
    if (!store.privateAutoCommit || !store.privateDir) return null;
    claimMemory(store.publicRoot, store.privateDir);
    return commitAndPushHunch(store.privateDir, message, {
      push: true,
      protectedRepoRoot: store.publicRoot,
      remote: remoteOverride ?? sharedRemoteFor(store)
    });
  }
  if (!store.autoCommit) return null;
  if (holdsOnDefaultBranch(publicHunchDir)) return heldOrNothing(publicHunchDir);
  takeCaptureWrites(publicHunchDir);
  restoreForCommit(publicHunchDir);
  const grounding = refreshCommittableGrounding(dirname3(publicHunchDir), store);
  return commitAndPushHunch(publicHunchDir, message, { push: false, alsoStage: grounding });
}
function flushMemoryHomes(store, publicHunchDir, homes, message, remoteOverride) {
  const results = {};
  for (const home of new Set(homes)) {
    results[home] = flushMemoryHome(store, publicHunchDir, home, message, remoteOverride);
  }
  return results;
}
function flushCapture(store, publicHunchDir, isPrivate, message, remoteOverride, observe, kind, facts) {
  return flushStore(store, publicHunchDir, isPrivate, message, remoteOverride, observe, true, kind, facts);
}
function flushStateWrite(store, publicHunchDir, isPrivate, message, remoteOverride) {
  const base2 = () => flushStore(store, publicHunchDir, isPrivate, message, remoteOverride, void 0, false);
  if (store.captureHome(isPrivate, null) !== "public" || !store.autoCommit) return base2();
  if (holdsEveryWrite(readAutoCommitPolicy(publicHunchDir))) {
    recordHeldCaptures(publicHunchDir);
    return null;
  }
  const held = readHeldCaptures(publicHunchDir);
  if (Object.keys(held).length === 0) return base2();
  if (publicCommitHold(publicHunchDir) === null) return base2();
  takeCaptureWrites(publicHunchDir);
  return commitAndPushHunch(publicHunchDir, message, {
    push: false,
    holdBack: {
      entries: held,
      groundingIfNoneHeld: () => refreshCommittableGrounding(dirname3(publicHunchDir), store),
      onResult: (still) => {
        withHeldLock(publicHunchDir, () => writeHeldCaptures(publicHunchDir, Object.fromEntries(still.filter((path) => path in held).map((path) => [path, held[path]]))));
      }
    }
  });
}
function heldCapturesFile(publicHunchDir) {
  return join5(dirname3(publicHunchDir), ".hunch-cache", "held-captures.json");
}
var stringMap = (value) => value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).filter((entry) => typeof entry[1] === "string")) : {};
function readHeldFile(publicHunchDir) {
  try {
    const parsed = JSON.parse(readFileSync5(heldCapturesFile(publicHunchDir), "utf8"));
    const entries = parsed?.entries;
    if (parsed?.version !== 1 || !entries || typeof entries !== "object" || Array.isArray(entries)) return { entries: {}, staged: {} };
    return { entries: stringMap(entries), staged: stringMap(parsed.staged) };
  } catch {
    return { entries: {}, staged: {} };
  }
}
function readHeldCaptures(publicHunchDir) {
  return readHeldFile(publicHunchDir).entries;
}
function writeHeldCaptures(publicHunchDir, entries, staged) {
  const file = heldCapturesFile(publicHunchDir);
  try {
    if (Object.keys(entries).length === 0) {
      rmSync(file, { force: true });
      return;
    }
    const keptStaged = Object.fromEntries(Object.entries(staged ?? readHeldFile(publicHunchDir).staged).filter(([path]) => path in entries));
    mkdirSync5(dirname3(file), { recursive: true });
    const byPath = (record) => Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));
    writeFileAtomic(file, JSON.stringify({ version: 1, entries: byPath(entries), ...Object.keys(keptStaged).length ? { staged: byPath(keptStaged) } : {} }, null, 2) + "\n");
  } catch {
  }
}
function heldHashOf(publicHunchDir, relPath) {
  try {
    return createHash2("sha256").update(readFileSync5(join5(publicHunchDir, relPath))).digest("hex");
  } catch {
    return "deleted";
  }
}
function recordHeldCaptures(publicHunchDir) {
  let dirty = null;
  try {
    const writes2 = takeCaptureWrites(publicHunchDir).filter((path) => path !== "manifest.json");
    const nextCommit = holdsEveryWrite(readAutoCommitPolicy(publicHunchDir));
    if (!nextCommit && writes2.length === 0) return null;
    withHeldLock(publicHunchDir, () => {
      const changed = hunchDirChangedPaths(publicHunchDir);
      if (changed === null) return;
      if (changed.all.includes("config.json") && leavesConfigOut(publicHunchDir)) changed.all = changed.all.filter((path) => path !== "config.json");
      dirty = new Set(changed.all);
      if (nextCommit) {
        const all = {};
        for (const path of changed.all) {
          const hash = heldHashOf(publicHunchDir, path);
          if (hash !== "deleted" && !unreadableRecordFile(join5(publicHunchDir, path))) all[path] = hash;
        }
        writeHeldCaptures(publicHunchDir, all);
        return;
      }
      const entries = {};
      for (const [path, hash] of Object.entries(readHeldCaptures(publicHunchDir))) if (changed.untracked.has(path)) entries[path] = hash;
      const touchesTracked = writes2.some((path) => dirty.has(path) && !changed.untracked.has(path));
      if (!touchesTracked) {
        for (const path of writes2) if (changed.untracked.has(path)) entries[path] = heldHashOf(publicHunchDir, path);
      }
      writeHeldCaptures(publicHunchDir, entries);
    });
  } catch {
  }
  return dirty;
}
var HELD_LOCK_WAIT_MS = 2e3;
var HELD_LOCK_STALE_MS = 3e4;
var HELD_LOCK_MAX_AGE_MS = 10 * 6e4;
var heldLockWaiter = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
function readHeldLockOwner(lock) {
  try {
    const parsed = JSON.parse(readFileSync5(lock, "utf8"));
    return parsed && typeof parsed.pid === "number" && typeof parsed.at === "string" && typeof parsed.nonce === "string" ? parsed : null;
  } catch {
    return null;
  }
}
function heldPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}
function heldLockStale(lock) {
  let age;
  try {
    age = Date.now() - statSync3(lock).mtimeMs;
  } catch {
    return false;
  }
  const owner = readHeldLockOwner(lock);
  if (!owner) return age > HELD_LOCK_STALE_MS;
  if (owner.pid === process.pid) return age > HELD_LOCK_MAX_AGE_MS;
  const instance = ownerInstance(owner.start, owner.pid);
  if (instance === "recycled") return true;
  if (instance === "same") return false;
  if (instance === "unprobeable") return age > HELD_LOCK_STALE_MS;
  if (!heldPidAlive(owner.pid)) return true;
  if (age > HELD_LOCK_MAX_AGE_MS) return true;
  return age > HELD_LOCK_STALE_MS && createdAfterLock(owner);
}
function breakStaleLock(lock) {
  const gate = `${lock}.break`;
  let fd;
  try {
    fd = openSync2(gate, "wx");
  } catch {
    try {
      if (Date.now() - statSync3(gate).mtimeMs > HELD_LOCK_STALE_MS) rmSync(gate, { force: true });
    } catch {
    }
    return;
  }
  try {
    if (!heldLockStale(lock)) return;
    const aside = `${lock}.stale-${randomBytes(6).toString("hex")}`;
    try {
      renameSync(lock, aside);
    } catch {
      return;
    }
    try {
      rmSync(aside, { force: true });
    } catch {
    }
  } finally {
    try {
      closeSync2(fd);
    } catch {
    }
    try {
      rmSync(gate, { force: true });
    } catch {
    }
  }
}
function withHeldLock(publicHunchDir, fn) {
  const lock = heldCapturesFile(publicHunchDir) + ".lock";
  const nonce = randomBytes(8).toString("hex");
  let fd = null;
  try {
    mkdirSync5(dirname3(lock), { recursive: true });
    const deadline = Date.now() + HELD_LOCK_WAIT_MS;
    for (; ; ) {
      try {
        fd = openSync2(lock, "wx");
        try {
          writeSync(fd, JSON.stringify({ pid: process.pid, at: (/* @__PURE__ */ new Date()).toISOString(), nonce, start: selfStartToken() ?? void 0 }));
        } catch {
        }
        break;
      } catch (error) {
        if (!lockIsTaken(error)) return false;
        if (heldLockStale(lock)) {
          if (Date.now() >= deadline) return false;
          breakStaleLock(lock);
          Atomics.wait(heldLockWaiter, 0, 0, 25);
          continue;
        }
        if (Date.now() >= deadline) return false;
        Atomics.wait(heldLockWaiter, 0, 0, 25);
      }
    }
  } catch {
    return false;
  }
  try {
    fn();
    return true;
  } catch {
    return true;
  } finally {
    try {
      closeSync2(fd);
    } catch {
    }
    try {
      if (readHeldLockOwner(lock)?.nonce === nonce) rmSync(lock, { force: true });
    } catch {
    }
  }
}
var EMPTY_BLOB_OID = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391";
var FOLD_GIT_TIMEOUT_MS = 2e4;
var sha1Blob = (bytes) => createHash2("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
var sha256Of = (bytes) => createHash2("sha256").update(bytes).digest("hex");
var chunksOf = (items, size = 100) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, i * size + size));
function foldGit(dir, env, args, input) {
  try {
    return execFileSync3("git", ["-C", dir, "--literal-pathspecs", "-c", "gc.auto=0", "-c", "core.quotePath=false", ...args], { env, input, stdio: [input === void 0 ? "ignore" : "pipe", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024, timeout: FOLD_GIT_TIMEOUT_MS });
  } catch {
    return null;
  }
}
function indexOids(dir, env, paths, modes) {
  const out = /* @__PURE__ */ new Map();
  for (const chunk of chunksOf(paths)) {
    const raw = foldGit(dir, env, ["ls-files", "-s", "-z", "--", ...chunk]);
    if (raw === null) return null;
    for (const rec of raw.toString("utf8").split("\0").filter(Boolean)) {
      const tab = rec.indexOf("	");
      const [mode, oid, stage] = rec.slice(0, tab).split(" ");
      const path = rec.slice(tab + 1).replace(/\\/g, "/");
      if (stage === "0") modes?.set(path, `${mode} ${oid}`);
      out.set(path, stage === "0" ? oid : "conflict");
    }
  }
  return out;
}
function intentToAddPaths(dir, env, paths) {
  const out = /* @__PURE__ */ new Set();
  for (const chunk of chunksOf(paths)) {
    const raw = foldGit(dir, env, ["diff", "--no-ext-diff", "--no-renames", "--name-only", "--relative", "-z", "--diff-filter=A", "--", ...chunk]);
    if (raw === null) return null;
    for (const p of raw.toString("utf8").split("\0").filter(Boolean)) out.add(p);
  }
  return out;
}
function headOids(dir, env, paths) {
  const out = /* @__PURE__ */ new Map();
  for (const chunk of chunksOf(paths)) {
    const raw = foldGit(dir, env, ["ls-tree", "-r", "-z", "HEAD", "--", ...chunk]);
    if (raw === null) return null;
    for (const rec of raw.toString("utf8").split("\0").filter(Boolean)) {
      const tab = rec.indexOf("	");
      const [, , oid] = rec.slice(0, tab).split(" ");
      out.set(rec.slice(tab + 1).replace(/\\/g, "/"), oid);
    }
  }
  return out;
}
function worktreeBytes(publicHunchDir, relPath) {
  try {
    return readFileSync5(join5(publicHunchDir, relPath));
  } catch {
    return null;
  }
}
function settledHeld(publicHunchDir, env, held) {
  const paths = Object.keys(held);
  const head = headOids(publicHunchDir, env, paths);
  if (head === null) return null;
  const index = indexOids(publicHunchDir, env, paths);
  const done = /* @__PURE__ */ new Set();
  const stashed = paths.some((p) => worktreeBytes(publicHunchDir, p) === null) ? stashedFiles(publicHunchDir, env) : /* @__PURE__ */ new Set();
  for (const path of paths) {
    const recorded = held[path];
    if (recorded === "deleted") {
      done.add(path);
      continue;
    }
    const oid = head.get(path);
    const wt = worktreeBytes(publicHunchDir, path);
    if (oid === void 0) {
      if (wt === null && index && !index.has(path) && !stashed.has(path)) done.add(path);
      continue;
    }
    if (wt && sha256Of(wt) === recorded && sha1Blob(wt) === oid) {
      done.add(path);
      continue;
    }
    const blob = foldGit(publicHunchDir, env, ["cat-file", "blob", oid]);
    if (blob && sha256Of(blob) === recorded) done.add(path);
  }
  return done;
}
function ignoredHeld(dir, env, paths) {
  try {
    const r = spawnSync2("git", ["-C", dir, "check-ignore", "-z", "--stdin"], { env, input: paths.join("\0") + "\0", timeout: FOLD_GIT_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
    if (r.error || r.status !== 0 && r.status !== 1) return null;
    return new Set(r.stdout.toString("utf8").split("\0").filter(Boolean).map((p) => p.replace(/\\/g, "/")));
  } catch {
    return null;
  }
}
function reconcileHeldCaptures(publicHunchDir) {
  try {
    if (!holdsEveryWrite(readAutoCommitPolicy(publicHunchDir))) return;
    withHeldLock(publicHunchDir, () => {
      const held = readHeldCaptures(publicHunchDir);
      if (Object.keys(held).length === 0) return;
      const done = settledHeld(publicHunchDir, foreignRepoEnv(process.env), held);
      if (!done || done.size === 0) return;
      writeHeldCaptures(publicHunchDir, Object.fromEntries(Object.entries(held).filter(([path]) => !done.has(path))));
    });
  } catch {
  }
}
function inNextCommitMode(publicHunchDir) {
  try {
    return holdsEveryWrite(readAutoCommitPolicy(publicHunchDir));
  } catch {
    return false;
  }
}
function ridesAlong(publicHunchDir, env, paths, kept) {
  const root = dirname3(publicHunchDir);
  const head = headOf(root);
  const text = new Map(paths.map((path) => [path, worktreeBytes(publicHunchDir, path)?.toString("utf8") ?? kept?.read(path)?.text ?? ""]));
  const once = (fn) => {
    let v;
    return () => (v ??= { is: fn() }).is;
  };
  const tracked = once(() => headOids(publicHunchDir, env, [...paths]));
  const staged = once(() => (foldGit(root, env, ["diff", "--cached", "--name-only", "--no-renames", "--relative", "-z"])?.toString("utf8") ?? "").split("\0").filter((f) => f && !f.startsWith(".hunch/")));
  const reviewed = once(() => suggestCommitStyle(root).style === "milestones");
  const has = (ref) => commitRepairStatus(ref, "HEAD", root, { probeMissing: false }) === "current";
  const wasHere = (path, made) => !!foldGit(publicHunchDir, env, ["--literal-pathspecs", "log", "-1", `--since=${Math.floor(made.made / 1e3) - 60}`, "--diff-filter=D", "--no-renames", "--format=%H", "HEAD", "--", path])?.toString("utf8").trim();
  const rides = (path) => {
    const said = SAID.has(path.split("/")[0]);
    let rec = {};
    try {
      rec = JSON.parse(text.get(path));
    } catch {
      return true;
    }
    const made = kept?.read(path);
    if (path.startsWith("decisions/") && typeof rec.commit === "string") {
      const evidence = Array.isArray(rec.provenance?.evidence) ? rec.provenance.evidence.filter((e) => typeof e === "string") : [];
      const branch = evidence.find((e) => e.startsWith("branch:"))?.slice(7) ?? (evidence.includes(`unmerged:${DETACHED}`) ? "" : made?.branch);
      if (branch === void 0 || branch && branch === head.branch) return true;
      return commitRepairStatus(currentSha(root, rec.commit), "HEAD", root, { probeMissing: false }) !== "orphaned";
    }
    if (!said || !made || made.branch === head.branch || tracked()?.has(path)) return true;
    if (!made.branch) return has(made.at);
    const tip = branchTip(root, made.branch);
    if (!tip || tip !== made.at && has(tip)) return true;
    return aboutAny(recordFiles(rec), staged()) || onlyDefault(root, made.branch) && has(made.at) && reviewed() || wasHere(path, made);
  };
  const go = new Set(paths.filter(rides));
  const idOf = (path) => path.slice(path.indexOf("/") + 1, -".json".length);
  const names = (path, other) => path !== other && text.get(path).includes(`"${idOf(other)}"`);
  for (let again = go.size < paths.length; again; ) {
    again = false;
    for (const wait of paths.filter((p) => !go.has(p))) if ([...go].some((p) => !tracked()?.has(p) && names(p, wait))) {
      go.add(wait);
      again = true;
    }
  }
  for (const wait of paths.filter((p) => !go.has(p))) for (const p of [...go]) if (tracked()?.has(p) && names(p, wait)) go.delete(p);
  return go;
}
var onlyDefault = (root, branch) => unmergedTag(root, branch).length === 0;
function keptStore(publicHunchDir) {
  const paths = hunchPaths(dirname3(publicHunchDir));
  const kept = KeptRecords.open(paths.root, paths.hunch);
  if (!kept) return null;
  const json = new JsonStore(paths);
  json.attachKept(kept);
  return { json, kept };
}
function stashedFiles(publicHunchDir, env) {
  const dirs = gitDirs(dirname3(publicHunchDir));
  if (!dirs || !existsSync3(join5(dirs.common, "logs", "refs", "stash"))) return /* @__PURE__ */ new Set();
  const lines2 = (args, by) => (foldGit(publicHunchDir, env, args)?.toString("utf8") ?? "").split(by).filter(Boolean);
  const recent = lines2(["log", "-g", "-n5", "--format=%ct %P", "refs/stash", "--"], "\n").map((l) => l.split(" ")).filter(([at]) => Date.now() / 1e3 - Number(at) < 86400);
  return new Set(recent.flatMap(([, , , untracked]) => untracked ? lines2(["ls-tree", "-r", "-z", "--name-only", untracked], "\0") : []));
}
function restoreHere(publicHunchDir, env, store) {
  let missing = [...store.json.keptHere().keys()];
  if (!missing.length) return [];
  const stashed = stashedFiles(publicHunchDir, env);
  missing = missing.filter((p) => !stashed.has(p));
  if (!missing.length) return [];
  const ignored = ignoredHeld(publicHunchDir, env, missing);
  if (!ignored) return [];
  const go = ridesAlong(publicHunchDir, env, missing.filter((p) => !ignored.has(p)), store.kept);
  return store.json.restoreKept([...go]);
}
function restoreForCommit(publicHunchDir) {
  try {
    const store = keptStore(publicHunchDir);
    if (store) restoreHere(publicHunchDir, foreignRepoEnv(process.env), store);
  } catch {
  }
}
function stowWaiting(publicHunchDir) {
  try {
    const root = dirname3(publicHunchDir);
    const dirs = gitDirs(root);
    const store = keptStore(publicHunchDir);
    if (!dirs || !store) return;
    const without = !["manifest.json", "config.json", "team.json"].some((f) => existsSync3(join5(publicHunchDir, f)));
    if (!without && readAutoCommitPolicy(publicHunchDir).kind !== "next-commit") return;
    const untracked = [...hunchDirChangedPaths(publicHunchDir)?.untracked ?? []].filter((p) => SAID.has(p.split("/")[0]));
    const safe = untracked.flatMap((p) => {
      const e = store.kept.read(p);
      return e && e.text === worktreeBytes(publicHunchDir, p)?.toString("utf8") ? [e] : [];
    });
    if (!safe.length) return;
    const told = without ? null : keptHere(root, publicHunchDir, headOf(root), safe);
    const stay = without || dirs.own !== dirs.common ? null : ridesAlong(publicHunchDir, foreignRepoEnv(process.env), safe.map((e) => e.path), store.kept);
    const ofACommit = (e) => {
      try {
        return e.path.startsWith("decisions/") && typeof JSON.parse(e.text).commit === "string";
      } catch {
        return false;
      }
    };
    for (const e of safe) if (!told || (stay ? !stay.has(e.path) && (told.has(e.path) || ofACommit(e)) : told.has(e.path))) rmSync(join5(publicHunchDir, e.path), { force: true });
  } catch {
  }
}
function stowElsewhere(publicHunchDir, paths) {
  try {
    const root = realpathSync3(dirname3(publicHunchDir));
    const dirs = gitDirs(root);
    if (!dirs || !existsSync3(join5(dirs.common, "worktrees"))) return;
    const tops = worktreePaths(root).map((top) => {
      try {
        return realpathSync3(top);
      } catch {
        return "";
      }
    }).filter(Boolean);
    const inside = (top) => root === top || root.startsWith(top + sep);
    const mine = tops.filter(inside).sort((a, b) => b.length - a.length)[0];
    if (!mine) return;
    for (const top of tops) {
      if (top === mine) continue;
      const other = join5(top, relative2(mine, root));
      const dir = join5(other, ".hunch");
      const waiting = paths.filter((p) => SAID.has(p.split("/")[0]) && existsSync3(join5(dir, p)));
      if (!waiting.length || readAutoCommitPolicy(dir).kind !== "next-commit") continue;
      const index = foldGit(dir, foreignRepoEnv(process.env), ["--literal-pathspecs", "ls-files", "-z", "--", ...waiting]);
      const kept = keptStore(dir)?.kept;
      if (index === null || !kept) continue;
      const tracked = new Set(index.toString("utf8").split("\0"));
      const safe = waiting.filter((p) => !tracked.has(p)).flatMap((p) => {
        const e = kept.read(p);
        return e && e.text === worktreeBytes(dir, p)?.toString("utf8") ? [e] : [];
      });
      const told = keptHere(other, dir, headOf(other), safe);
      for (const e of safe) if (told.has(e.path)) rmSync(join5(dir, e.path), { force: true });
    }
  } catch {
  }
}
function foldsMemory(publicHunchDir) {
  if (readAutoCommitPolicy(publicHunchDir).kind !== "next-commit" || process.env.HUNCH_SYNC) return false;
  return gitHeadUnsettled(dirname3(publicHunchDir)) === null && !basename2(process.env.GIT_INDEX_FILE ?? "").startsWith("next-index");
}
function commitsSomething(publicHunchDir) {
  const env = foreignRepoEnv(process.env);
  if (process.env.GIT_INDEX_FILE) env.GIT_INDEX_FILE = resolve2(process.cwd(), process.env.GIT_INDEX_FILE);
  return foldGit(publicHunchDir, env, ["diff-index", "--cached", "--quiet", "HEAD", "--"]) === null;
}
function foldHeldCaptures(publicHunchDir) {
  const none = (reason = null) => ({ staged: [], reason });
  try {
    if (readAutoCommitPolicy(publicHunchDir).kind !== "next-commit") return none();
    if (process.env.HUNCH_SYNC) return none();
    const store = keptStore(publicHunchDir);
    if (Object.keys(readHeldCaptures(publicHunchDir)).length === 0 && !store?.json.keptHere().size) return none();
    if (gitHeadUnsettled(dirname3(publicHunchDir)) !== null) return none();
    const indexFile = process.env.GIT_INDEX_FILE;
    const partial = !!indexFile && basename2(indexFile).startsWith("next-index");
    if (partial && !takesPartialFold(dirname3(publicHunchDir))) return none("partial commit: held Hunch records not folded; they fold into your next full commit");
    const env = foreignRepoEnv(process.env);
    if (indexFile) env.GIT_INDEX_FILE = isAbsolute2(indexFile) ? indexFile : resolve2(process.cwd(), indexFile);
    let result = none();
    let restored = [];
    const locked = withHeldLock(publicHunchDir, () => {
      let { entries: held, staged: ownStaged } = readHeldFile(publicHunchDir);
      if ("config.json" in held && leavesConfigOut(publicHunchDir)) {
        const { "config.json": _, ...records } = held;
        writeHeldCaptures(publicHunchDir, held = records);
      }
      restored = store ? restoreHere(publicHunchDir, env, store) : [];
      if (restored.length) writeHeldCaptures(publicHunchDir, held = { ...held, ...Object.fromEntries(restored.map((path) => [path, heldHashOf(publicHunchDir, path)])) });
      const done = settledHeld(publicHunchDir, env, held);
      if (done && done.size > 0) {
        held = Object.fromEntries(Object.entries(held).filter(([path]) => !done.has(path)));
        writeHeldCaptures(publicHunchDir, held);
      }
      const absent = Object.keys(held).filter((path) => worktreeBytes(publicHunchDir, path) === null);
      const stashed = absent.length ? stashedFiles(publicHunchDir, env) : /* @__PURE__ */ new Set();
      const all = Object.keys(held).filter((path) => !stashed.has(path) || !absent.includes(path));
      if (all.length === 0) return;
      const notices = [];
      const deletions = hunchDirUnstagedDeletions(publicHunchDir);
      if (deletions && deletions.length > 0) notices.push(`${deletions.length} tracked .hunch/ deletion(s) not folded: restore them or commit the deletion yourself`);
      let paths = all;
      const escaping = paths.find((path) => isAbsolute2(path) || /^[a-zA-Z]:/.test(path) || path.includes("\\") || path.split("/").includes(".."));
      if (escaping !== void 0) {
        result = none(`held .hunch/ files not staged: ${escaping} is outside .hunch/`);
        return;
      }
      const ignored = ignoredHeld(publicHunchDir, env, paths);
      if (!ignored) {
        result = none("held .hunch/ files not staged: git could not report ignore rules");
        return;
      }
      if (ignored.size > 0) {
        notices.push(`${ignored.size} saved record file(s) stay out of this commit and on this machine: Git ignores them now, because the memory moved out of this repository. \`hunch sync\` takes them along`);
        held = Object.fromEntries(Object.entries(held).filter(([path]) => !ignored.has(path)));
        writeHeldCaptures(publicHunchDir, held);
        paths = paths.filter((path) => !ignored.has(path));
      }
      const riding = ridesAlong(publicHunchDir, env, paths, store?.kept ?? null);
      paths = paths.filter((path) => riding.has(path));
      const notice = notices.length ? { notice: notices.join("; ") } : {};
      if (paths.length === 0) {
        result = { ...none(), ...notice };
        return;
      }
      const head = headOids(publicHunchDir, env, paths);
      const preFold = /* @__PURE__ */ new Map();
      const index = indexOids(publicHunchDir, env, paths, preFold);
      if (!head || !index) {
        result = none("held .hunch/ files not staged: git could not report the index");
        return;
      }
      const intentToAdd = intentToAddPaths(publicHunchDir, env, paths);
      if (!intentToAdd) {
        result = none("held .hunch/ files not staged: git could not report the index");
        return;
      }
      for (const path of paths) {
        const recorded = held[path];
        const wt = worktreeBytes(publicHunchDir, path);
        if (wt === null || sha256Of(wt) !== recorded) {
          result = none(`.hunch/${path} was changed after Hunch saved it, so what is waiting stays out of this commit and goes along with the next one`);
          return;
        }
        let idx = index.get(path);
        if (idx === EMPTY_BLOB_OID && head.get(path) === void 0 && intentToAdd?.has(path)) idx = void 0;
        if (idx === "conflict" || idx !== head.get(path) && idx !== sha1Blob(wt) && !(ownStaged[path] !== void 0 && idx === ownStaged[path])) {
          result = none(`held .hunch/ files not staged: ${path} already has different staged content`);
          return;
        }
      }
      const rollback = (reason) => {
        const toHead = [], toAbsent = [], toIntent = [];
        for (const path of paths) {
          if (intentToAdd.has(path)) toIntent.push(path);
          else if (!preFold.has(path)) toAbsent.push(path);
          else if (preFold.get(path).split(" ")[1] === head.get(path)) toHead.push(path);
        }
        let failed = 0;
        for (const chunk of chunksOf(toHead)) if (foldGit(publicHunchDir, env, ["reset", "-q", "--", ...chunk]) === null) failed += chunk.length;
        for (const chunk of chunksOf([...toAbsent, ...toIntent])) if (foldGit(publicHunchDir, env, ["rm", "--cached", "-q", "--ignore-unmatch", "--", ...chunk]) === null) failed += chunk.length;
        for (const chunk of chunksOf(toIntent)) if (foldGit(publicHunchDir, env, ["add", "-N", "--", ...chunk]) === null) failed += chunk.length;
        result = none(failed ? `${reason}; index restore failed for ${failed} path(s)` : reason);
      };
      if (partial) {
        const prefix = foldGit(publicHunchDir, env, ["rev-parse", "--show-prefix"])?.toString("utf8").trim();
        if (!prefix) {
          result = none("held .hunch/ files not staged: git could not name their folder");
          return;
        }
        writeFileAtomic(join5(dirname3(env.GIT_INDEX_FILE), PARTIAL_FOLD), `${paths.map((path) => prefix + path).join("\n")}
`);
      }
      for (const chunk of chunksOf(paths)) {
        if (foldGit(publicHunchDir, env, ["-c", "core.autocrlf=false", "add", "--", ...chunk]) === null) {
          rollback("held .hunch/ files not staged: git add failed");
          return;
        }
      }
      const after = indexOids(publicHunchDir, env, paths);
      const newStaged = {};
      if (after) for (const path of paths) {
        const oid = after.get(path);
        if (!oid || oid === "conflict") continue;
        const before = index.get(path);
        if (oid !== before || ownStaged[path] !== void 0 && before === ownStaged[path]) newStaged[path] = oid;
      }
      writeHeldCaptures(publicHunchDir, held, newStaged);
      result = { staged: paths, reason: null, ...notice };
    });
    if (result.staged.length) stowElsewhere(publicHunchDir, result.staged);
    for (const path of restored) if (!result.staged.includes(path)) rmSync(join5(publicHunchDir, path), { force: true });
    return locked ? result : none("held .hunch/ files not staged: the held list is busy");
  } catch (error) {
    return none(`held .hunch/ files not staged: ${error instanceof Error ? error.message : String(error)}`);
  }
}
var SAID = /* @__PURE__ */ new Set(["decisions", "findings", "constraints", "bugs", "runbooks", "thoughts"]);
function flushStore(store, publicHunchDir, isPrivate, message, remoteOverride, observe, holdOnDefaultBranch, kind, facts) {
  if (kind && SAID.has(kind)) noteSaved(dirname3(publicHunchDir));
  if (store.keepsPersonal(kind ?? null, isPrivate)) return null;
  if (store.captureHome(isPrivate, kind ?? null) === "private") {
    if (store.privateAutoCommit && store.privateDir) {
      claimMemory(store.publicRoot, store.privateDir);
      return commitAndPushHunch(store.privateDir, message, {
        push: true,
        observe,
        protectedRepoRoot: store.publicRoot,
        remote: remoteOverride ?? sharedRemoteFor(store)
      });
    }
    return null;
  }
  if (!store.autoCommit) return null;
  const probe = facts?.probe ?? lazyMemoryRepoProbe(publicHunchDir);
  if (holdOnDefaultBranch && holdsOnDefaultBranch(publicHunchDir)) return heldOrNothing(publicHunchDir);
  takeCaptureWrites(publicHunchDir);
  restoreForCommit(publicHunchDir);
  const grounding = refreshCommittableGrounding(dirname3(publicHunchDir), store);
  return commitAndPushHunch(publicHunchDir, message, { push: false, alsoStage: grounding, observe, facts: { ...facts, probe } });
}
var HELD_ON_DEFAULT_BRANCH = 'not auto-committed: the default branch is checked out \u2014 your next commit that adds .hunch/ carries it (to restore auto-commit there, set "autoCommitDefaultBranch": true in .hunch/local.json)';
function heldOrNothing(publicHunchDir) {
  const dirty = recordHeldCaptures(publicHunchDir);
  return (dirty ? dirty.size > 0 : hunchDirHasChanges(publicHunchDir)) ? "held" : null;
}
function holdsOnDefaultBranch(publicHunchDir) {
  return publicCommitHold(publicHunchDir) !== null;
}
function publicCommitHold(publicHunchDir) {
  const policy = readAutoCommitPolicy(publicHunchDir);
  const stays = "the record stays in .hunch/ for you to commit";
  switch (policy.kind) {
    case "off":
      return `not auto-committed: .hunch/config.json sets "auto_commit": false \u2014 ${stays}`;
    case "invalid":
      return `not auto-committed: ${policy.problem} \u2014 ${stays}`;
    case "next-commit":
      return "goes along with your next commit";
    case "milestones":
      return "not committed yet: Hunch commits memory once, when this operation is finished (or run hunch milestone)";
    case "branches": {
      const branch = checkedOutBranch(dirname3(publicHunchDir));
      if (branch && policy.branches.includes(branch)) return null;
      const listed = policy.branches.length ? policy.branches.join(", ") : "none";
      const where = branch ? `branch "${branch}" is not listed in` : "HEAD is detached, and commits follow only";
      return `not auto-committed: ${where} auto_commit.branches in .hunch/config.json (${listed}) \u2014 ${stays}`;
    }
    case "default":
      return publicBranchHold(publicHunchDir);
  }
}
function publicBranchHold(publicHunchDir) {
  const root = dirname3(publicHunchDir);
  const stays = "the record stays in .hunch/ for you to commit";
  if (onDefaultBranch(root)) return defaultBranchCommitsAllowed(publicHunchDir) ? null : HELD_ON_DEFAULT_BRANCH;
  const branch = checkedOutBranch(root);
  if (!branch) return `not auto-committed: HEAD is detached, so a commit would belong to no branch \u2014 ${stays}`;
  if (isDeployBranch(branch)) return `not auto-committed: "${branch}" is a deployment branch \u2014 ${stays} (to allow it, list the branch in auto_commit.branches in .hunch/config.json)`;
  return null;
}
function heldNotice(publicHunchDir) {
  if (inNextCommitMode(publicHunchDir) && preCommitFoldMissing(dirname3(publicHunchDir))) return "waiting in .hunch/: no Git hook of Hunch's carries it here, so it goes along with the next commit your assistant makes, not with one made by hand";
  return publicCommitHold(publicHunchDir) ?? HELD_ON_DEFAULT_BRANCH;
}
function defaultBranchCommitsAllowed(publicHunchDir) {
  if (process.env.HUNCH_AUTO_COMMIT_DEFAULT_BRANCH === "1") return true;
  try {
    const raw = readFileSync5(join5(publicHunchDir, "local.json"), "utf8");
    const local = JSON.parse(raw.startsWith("\uFEFF") ? raw.slice(1) : raw);
    return !!local && typeof local === "object" && local.autoCommitDefaultBranch === true;
  } catch {
    return false;
  }
}

// src/core/premises.ts
var clip = (s, n = 90) => s.length > n ? s.slice(0, n - 1).trimEnd() + "\u2026" : s;
function validRel(p) {
  return !!p && !p.startsWith("/") && !/^[A-Za-z]:[\\/]/.test(p) && !p.split(/[\\/]/).includes("..");
}
function checkPath(claim, rel, wantExists, env, under) {
  if (!validRel(rel)) {
    return { claim, holds: false, reason: `unevaluable: path must be repo-relative ("${rel}") \u2014 fix the premise record` };
  }
  const exists = env.exists(rel);
  if (wantExists) {
    return exists ? { claim, holds: true, reason: `"${rel}" still exists` } : { claim, holds: false, reason: `"${rel}" no longer exists` };
  }
  if (under !== void 0) {
    if (!validRel(under)) {
      return { claim, holds: false, reason: `unevaluable: under must be repo-relative ("${under}") \u2014 fix the premise record` };
    }
    if (!env.exists(under)) {
      return { claim, holds: false, reason: `unevaluable: the anchor "${under}" no longer exists, so "${rel}" being absent proves nothing \u2014 re-anchor or supersede` };
    }
  }
  return exists ? { claim, holds: false, reason: `"${rel}" now exists` } : { claim, holds: true, reason: `"${rel}" still absent${under ? ` under "${under}"` : ""} (a mistyped path also reads as absent \u2014 confirm it on re-attest)` };
}
function checkOne(p, env) {
  if (!Number.isFinite(Date.parse(env.now))) {
    return { claim: p.claim, holds: false, reason: `unevaluable: caller supplied a non-ISO clock ("${env.now}")` };
  }
  if (p.path_absent !== void 0) return checkPath(p.claim, p.path_absent, false, env, p.under);
  if (p.path_exists !== void 0) return checkPath(p.claim, p.path_exists, true, env);
  if (p.review_by !== void 0) {
    const due = Date.parse(p.review_by);
    if (!Number.isFinite(due)) {
      return { claim: p.claim, holds: false, reason: `unevaluable: review_by is not a date ("${p.review_by}") \u2014 fix the premise record` };
    }
    if (Date.parse(env.now) > due) {
      const attested = p.attested ? ` (last attested ${p.attested.slice(0, 10)})` : "";
      return { claim: p.claim, holds: false, reason: `attestation expired ${p.review_by.slice(0, 10)}${attested} \u2014 needs a human re-attest` };
    }
    return { claim: p.claim, holds: true, reason: `attested until ${p.review_by.slice(0, 10)}` };
  }
  return { claim: p.claim, holds: true, reason: "documented only (no check attached)" };
}
var DAY_MS = 864e5;
var spanDays = (p, since) => {
  const days = Math.round((Date.parse(p.review_by ?? "") - Date.parse(p.attested ?? since)) / DAY_MS);
  return Number.isFinite(days) ? Math.min(365, Math.max(30, days)) : 180;
};
function stillRight(d, env) {
  const verdicts = evaluatePremises(d, env), gone = [], spans = [];
  const premises = (d.premises ?? []).map((p, n) => {
    if (verdicts[n].holds) return p;
    if (p.review_by === void 0) {
      gone.push(p.claim);
      return { claim: p.claim, attested: env.now };
    }
    const days = spanDays(p, d.date);
    spans.push(days);
    return { ...p, review_by: new Date(Date.parse(env.now) + days * DAY_MS).toISOString().slice(0, 10), attested: env.now };
  });
  return { premises, gone, days: spans.length ? Math.min(...spans) : null };
}
function evaluatePremises(d, env) {
  return (d.premises ?? []).map((p) => checkOne(p, env));
}
function premiseEscalations(decisions, env) {
  const out = [];
  for (const d of decisions) {
    if (!isLive(d) || !d.premises?.length) continue;
    const dead = evaluatePremises(d, env).filter((v) => !v.holds);
    if (!dead.length) continue;
    const rejected = d.alternatives_rejected.length;
    out.push({
      kind: "premise-stale",
      topic: d.topic ?? d.id,
      decisionIds: [d.id],
      question: `Decision "${clip(d.title)}" (${d.id}) rests on ${dead.length} premise(s) that no longer hold \u2014 is it still right?`,
      detail: dead.map((v) => `"${clip(v.claim, 80)}" \u2014 ${v.reason}`).join("  \xB7  ") + (rejected ? `  \xB7  ${rejected} rejected alternative(s) on record \u2014 reopening them is your call, and keeping the decision for consistency is a valid answer` : ""),
      resolution: `say in chat whether it is still right (hunch_signoff(action:"show", id:"${d.id}") puts the question), or run hunch signoff ${d.id} in a terminal: apply keeps it, archive ends it, change rewords it. It is UNCHANGED until you decide.`
    });
  }
  return out;
}

// src/core/lifecycle.ts
import { appendFileSync as appendFileSync2, closeSync as closeSync3, constants as constants3, fstatSync as fstatSync2, lstatSync as lstatSync2, mkdirSync as mkdirSync6, openSync as openSync3, readdirSync as readdirSync2, readFileSync as readFileSync6, renameSync as renameSync2, rmdirSync, unlinkSync as unlinkSync2, writeFileSync as writeFileSync4 } from "node:fs";
import { randomBytes as randomBytes2 } from "node:crypto";
import { basename as basename3, dirname as dirname4, join as join6 } from "node:path";
function retireRecord(con, now, extra = {}) {
  return { ...con, ...extra, status: "retired", valid_to: now, ...con.status === "draft" || con.status === "active" ? { retired_from: con.status } : {} };
}
function find(store, id) {
  const c = store.recs("constraints").find((r) => r.id === id);
  if (!c) throw new Error(`no such rule: ${id}`);
  return c;
}
function displayState(c) {
  if (c.status === "retired") return "retired";
  if (c.status === "draft") return "draft";
  return c.challenge ? "challenged" : "active";
}
function challengeRule(store, id, o) {
  const c = find(store, id);
  if (c.status === "retired") throw new Error(`${id} is retired; nothing to challenge`);
  if (c.challenge) throw new Error(`${id} is already challenged (${c.challenge.reason}); the existing challenge is kept. A person can clear it with: hunch challenge clear ${id} --reason "<why>"`);
  const reason = (o.reason ?? "").trim();
  if (!reason) throw new Error("a challenge needs a non-empty reason");
  return store.putWhereItLives("constraints", {
    ...c,
    challenge: { reason, by_session: o.by_session ?? null, by_run: o.by_run ?? null, at: (/* @__PURE__ */ new Date()).toISOString() }
  });
}
function replacedRules(store, id) {
  return store.allRecs("constraints").filter((c) => c.id !== id && c.status !== "retired" && !c.valid_to && replacedBy(c) === id && !(store.workingPrivately && !store.isPersonal("constraints", c.id)) && !(store.getPrivateRec("constraints", c.id) && store.json.get("constraints", c.id)));
}
var supersededNote = (c, by, now, reason = "") => `${c.rationale ? `${c.rationale}
` : ""}Superseded by ${by} ${now}${reason ? `: ${reason}` : ""}`;
function clearChallenge(store, id, o) {
  const c = find(store, id);
  if (!c.challenge) throw new Error(`${id} has no open challenge`);
  const reason = (o.reason ?? "").trim();
  const note = `Challenge cleared ${(/* @__PURE__ */ new Date()).toISOString()}${reason ? `: ${reason}` : ""}`;
  return store.putWhereItLives("constraints", { ...c, challenge: null, rationale: c.rationale ? `${c.rationale}
${note}` : note });
}
var SUPERSEDED_RE = /Superseded by (con_[A-Za-z0-9_]+)/;
function replaceRule(store, oldId, newId, o = {}) {
  if (oldId === newId) throw new Error("a rule cannot replace itself");
  const old = find(store, oldId), next = find(store, newId);
  if (old.status === "retired") throw new Error(`${oldId} is already retired`);
  if (next.status === "retired") throw new Error(`${newId} is retired and cannot replace ${oldId}`);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const reason = o.reason?.trim();
  let nextSaved = next.status === "draft" ? store.putWhereItLives("constraints", { ...next, status: "active", replaces: oldId }) : next;
  try {
    const oldSaved = store.putWhereItLives("constraints", {
      ...retireRecord(old, now, { rationale: supersededNote(old, newId, now, reason) })
    });
    for (const o2 of store.recs("constraints")) if (o2.id !== newId && o2.replaces === oldId) {
      try {
        store.putWhereItLives("constraints", { ...o2, replaces: void 0 });
      } catch {
      }
    }
    if (nextSaved.replaces === oldId) {
      try {
        nextSaved = store.putWhereItLives("constraints", { ...nextSaved, replaces: void 0 });
      } catch {
      }
    }
    return { old: oldSaved, next: nextSaved };
  } catch (e) {
    throw new Error(`replace ${displayId(oldId)} -> ${displayId(newId)} is incomplete: ${displayId(newId)} is active and ${displayId(oldId)} is still active (both enforced). Finish with: ${finishReplaceHint(oldId, newId)} (cause: ${e.message})`);
  }
}
function isShellSafeId(id) {
  return /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(id);
}
function displayId(id) {
  return JSON.stringify(id).replace(
    /[\u007f-\u009f\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
    (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")
  );
}
function finishReplaceHint(oldId, newId) {
  return isShellSafeId(oldId) && isShellSafeId(newId) ? `hunch replace ${oldId} --with ${newId} --reason "<why>"` : `hunch replace <old> --with <new> (ids ${displayId(oldId)} and ${displayId(newId)} contain characters that are unsafe to paste)`;
}
function pendingReplaces(store) {
  const recs = store.recs("constraints");
  return recs.filter((n) => n.status === "active" && n.replaces).filter((n) => n.replaces !== n.id && recs.some((o) => o.id === n.replaces && o.status !== "retired")).map((n) => ({ old: n.replaces, next: n.id }));
}
function sourceDecision(store, c) {
  return c.source_decision ? store.recs("decisions").find((d) => d.id === c.source_decision) : void 0;
}
function ruleView(store, c) {
  const dec = sourceDecision(store, c);
  return {
    id: c.id,
    statement: c.statement,
    severity: c.severity,
    scope: c.scope,
    status: displayState(c),
    challenge: c.challenge ?? null,
    source_decision: c.source_decision ?? null,
    source_session: c.source_session ?? null,
    source_run: c.source_run ?? null,
    why: dec ? { id: dec.id, title: dec.title } : null,
    superseded_by: c.status === "retired" ? SUPERSEDED_RE.exec(c.rationale ?? "")?.[1] ?? null : null,
    valid_from: c.valid_from ?? null,
    valid_to: c.valid_to ?? null
  };
}
function ruleDetail(store, id) {
  const c = find(store, id);
  const dec = sourceDecision(store, c);
  return {
    ...ruleView(store, c),
    why_detail: dec ? {
      id: dec.id,
      title: dec.title,
      rationale: dec.decision && dec.context ? `${dec.decision}
${dec.context}` : dec.decision || dec.context || "",
      rejected: (dec.alternatives_rejected ?? []).map((option) => ({ option, reason: "" }))
    } : null
  };
}
var ruleLogLimits = { maxBytes: 4 * 1024 * 1024 };
function lstatOrNull(path) {
  try {
    return lstatSync2(path);
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}
var LOCK_STALE_MS = 1e4;
function removeAny(path) {
  try {
    unlinkSync2(path);
  } catch {
    try {
      rmdirSync(path);
    } catch {
    }
  }
}
function createLock(lock, token) {
  let fd;
  try {
    fd = openSync3(lock, "wx");
    writeFileSync4(fd, token);
    return true;
  } catch {
    return fd !== void 0;
  } finally {
    if (fd !== void 0) {
      try {
        closeSync3(fd);
      } catch {
      }
    }
  }
}
function sweepOrphans(lock, file) {
  try {
    const dir = dirname4(file), base2 = basename3(file);
    for (const n of readdirSync2(dir)) {
      const p = join6(dir, n);
      const isRot = n.startsWith(base2 + ".") && n.endsWith(".rot"), isStale = n.startsWith(basename3(lock) + ".") && n.endsWith(".stale");
      if (!isRot && !isStale) continue;
      const st = lstatOrNull(p);
      if (!st || Date.now() - st.mtimeMs < LOCK_STALE_MS) continue;
      if (isRot && st.isFile()) {
        appendFileSync2(file, readFileSync6(p));
        unlinkSync2(p);
      } else removeAny(p);
    }
  } catch {
  }
}
function releaseLock(lock, token) {
  const drop = (path) => {
    try {
      if (readFileSync6(path, "utf8") !== token) return false;
      unlinkSync2(path);
      return true;
    } catch {
      return false;
    }
  };
  if (drop(lock)) return;
  try {
    const dir = dirname4(lock);
    for (const name of readdirSync2(dir)) if (name.startsWith(`${basename3(lock)}.`) && name.endsWith(".stale") && drop(join6(dir, name))) return;
  } catch {
  }
  drop(lock);
}
function rotateLocked(hunchDir, file) {
  const token = `${process.pid}-${randomBytes2(8).toString("hex")}`;
  let lock, held = false;
  try {
    lock = join6(storeArtifactPath(hunchDir, "local"), "rule-checks.jsonl.lock");
    held = createLock(lock, token);
    if (!held) {
      const ls = lstatOrNull(lock);
      if (!ls) return;
      const age = Date.now() - ls.mtimeMs;
      const unsafe = !ls.isFile() || ls.nlink > 1;
      if (!unsafe && age > -5e3 && age < LOCK_STALE_MS) return;
      const away = `${lock}.${token}.stale`;
      try {
        renameSync2(lock, away);
      } catch {
        return;
      }
      const moved = lstatOrNull(away);
      const movedStale = !!moved && (!moved.isFile() || moved.nlink > 1 || Date.now() - moved.mtimeMs >= LOCK_STALE_MS || Date.now() - moved.mtimeMs < -5e3);
      if (!moved || !movedStale) {
        try {
          if (!lstatOrNull(lock)) renameSync2(away, lock);
          else removeAny(away);
        } catch {
        }
        return;
      }
      removeAny(away);
      held = createLock(lock, token);
      if (!held) return;
    }
    sweepOrphans(lock, file);
    const st = lstatOrNull(file);
    if (!st || !st.isFile() || st.size < ruleLogLimits.maxBytes) return;
    const old = storeArtifactPath(hunchDir, "local", "rule-checks.jsonl.1");
    const oldSt = lstatOrNull(old);
    if (oldSt && !oldSt.isFile()) return;
    const rot = `${file}.${token}.rot`;
    try {
      renameSync2(file, rot);
    } catch {
      return;
    }
    const mv = lstatOrNull(rot);
    const restore = () => {
      try {
        appendFileSync2(file, readFileSync6(rot));
        unlinkSync2(rot);
      } catch {
      }
    };
    if (!mv || !mv.isFile() || mv.size < ruleLogLimits.maxBytes) {
      restore();
      return;
    }
    try {
      renameSync2(rot, old);
    } catch (e) {
      const code = e.code, old2 = lstatOrNull(old);
      if (!oldSt || code !== "EPERM" && code !== "EBUSY" || !old2 || old2.ino !== oldSt.ino) {
        restore();
        return;
      }
      try {
        unlinkSync2(old);
        renameSync2(rot, old);
      } catch {
        restore();
      }
    }
  } catch {
  } finally {
    if (held && lock) releaseLock(lock, token);
  }
}
function appendRuleLog(root, entry) {
  let fd;
  try {
    const hunchDir = join6(root, ".hunch");
    storeArtifactPath(hunchDir);
    const dir = storeArtifactPath(hunchDir, "local");
    if (!lstatOrNull(dir)) mkdirSync6(dir, { recursive: true });
    const ign = storeArtifactPath(hunchDir, "local", ".gitignore");
    if (!lstatOrNull(ign)) {
      try {
        writeFileSync4(ign, "*\n", { flag: "wx" });
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
      }
    }
    const file = storeArtifactPath(hunchDir, "local", "rule-checks.jsonl");
    try {
      const st = lstatOrNull(file);
      if (st && st.isFile() && st.size >= ruleLogLimits.maxBytes) rotateLocked(hunchDir, file);
    } catch {
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      fd = openSync3(file, constants3.O_WRONLY | constants3.O_APPEND | constants3.O_CREAT | constants3.O_NOFOLLOW);
      const opened = fstatSync2(fd);
      let current = null;
      try {
        current = lstatOrNull(file);
      } catch {
      }
      if (!opened.isFile() || opened.nlink > 1) return;
      if (current && opened.dev === current.dev && opened.ino === current.ino) {
        try {
          appendFileSync2(fd, (Array.isArray(entry) ? entry : [entry]).map((e) => JSON.stringify(e) + "\n").join(""));
          return;
        } catch {
        }
      }
      closeSync3(fd);
      fd = void 0;
    }
  } catch {
  } finally {
    if (fd !== void 0) {
      try {
        closeSync3(fd);
      } catch {
      }
    }
  }
}
function currentRunContext(evtSessionId) {
  return {
    session_id: evtSessionId || process.env.CLAUDE_SESSION_ID || null,
    run_id: process.env.HUNCH_RUN_ID || null
  };
}

// src/core/ruleInput.ts
import { existsSync as existsSync4 } from "node:fs";
import { join as join7 } from "node:path";
var onlyExclusions = (scope) => scope.length && !included(scope).length ? `${scope.map((g) => `"${g}"`).join(", ")} only leaves files out; also say what the rule covers, e.g. "src/**, ${scope[0]}"` : null;
function scopeProblem(scope) {
  if (!scope.length) return 'say which files the rule covers, e.g. "src/**", or "**" for the whole repository';
  const only = onlyExclusions(scope);
  if (only) return only;
  for (const entry of scope) {
    const g = isExclusion(entry) ? entry.slice(1).trim() : entry;
    if (!g || isExclusion(g)) return `"${entry}": write a file or folder after one "!", e.g. "!src/old/**"`;
    if (braceProblem(g)) return `"${g}": the braces don't match up; write e.g. "src/{api,web}/**"`;
    if (/^(?:\/|[a-z]:)/i.test(g) || g.split("/").includes("..")) return `"${g}": use a path inside the repository, e.g. "src/**"`;
  }
  return null;
}
function patternProblem(source) {
  if (!source.trim()) return "the pattern is empty";
  try {
    return new RegExp(source).test("") ? `"${source}" matches every line` : null;
  } catch (e) {
    return `"${source}" is not a valid regular expression (${e.message.replace(/^Invalid regular expression: /, "")})`;
  }
}
function splitGlobs(list) {
  const out = [""];
  let depth = 0;
  for (const ch of list) {
    if (ch === "{") depth++;
    if (ch === "}") depth--;
    if (ch === "," && depth <= 0) out.push("");
    else out[out.length - 1] += ch;
  }
  return out.map((g) => g.trim()).filter(Boolean);
}
var IMPORTS_READ = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)\b/i;
function dependencyNote(scope) {
  const typed = scope.filter((g) => /\.[a-z0-9{][^/]*$/i.test(g));
  return typed.length && typed.length === scope.length && !typed.some((g) => IMPORTS_READ.test(g) || /\.\{[^}]*\b[cm]?[jt]sx?\b/i.test(g)) ? "--forbid-dep reads JavaScript and TypeScript imports only, so it can't check these files; use --match with a line of code, e.g. --match '^import requests'" : null;
}
function missingScopeNote(root, scope) {
  const missing = included(scope).filter((g) => {
    const fixed = g.split(/[*?{]/)[0].replace(/[^/]*$/, (last) => /[*?{]/.test(g) ? "" : last);
    return fixed && !existsSync4(join7(root, fixed));
  });
  return missing.length ? `nothing is at ${missing.join(", ")} yet, so the rule covers no file until there is` : null;
}

// src/core/reviewqueue.ts
function parseSynth(evidence) {
  const line = (evidence ?? []).find((e) => e.startsWith("synth:"));
  if (!line) return {};
  const body = line.slice("synth:".length).trim();
  const num = (k) => {
    const m = new RegExp(`\\b${k}=(-?[0-9]*\\.?[0-9]+)`).exec(body);
    return m ? Number(m[1]) : void 0;
  };
  const str = (k) => {
    const m = new RegExp(`\\b${k}=([A-Za-z0-9_.\\-]+)`).exec(body);
    return m ? m[1] : void 0;
  };
  return {
    raw: body,
    provider: str("provider"),
    grounded: num("grounded"),
    samples: num("samples"),
    agreement: num("agreement"),
    pruned: num("pruned"),
    verify: str("verify")
  };
}
var READY_MIN_GROUNDED = 0.7;
function isReviewDraft(d) {
  return d.status === "proposed" && !d.provenance.source.includes("human_confirmed") && !d.provenance.source.split("+").includes("agent_recorded");
}
function isReady(d, synth, minGrounded = READY_MIN_GROUNDED) {
  return d.provenance.source.includes("verified") && (synth.grounded ?? 0) >= minGrounded;
}
function partitionReview(drafts, minGrounded = READY_MIN_GROUNDED) {
  const items = drafts.map((d) => ({
    d,
    synth: parseSynth(d.provenance.evidence),
    verified: d.provenance.source.includes("verified")
  }));
  const ready = items.filter((it) => isReady(it.d, it.synth, minGrounded)).sort((a, b) => (b.synth.grounded ?? 0) - (a.synth.grounded ?? 0));
  const scrutiny = items.filter((it) => !isReady(it.d, it.synth, minGrounded)).sort((a, b) => a.d.provenance.confidence - b.d.provenance.confidence);
  return { ready, scrutiny };
}

// src/core/signoff.ts
import { createHash as createHash3 } from "node:crypto";
import { existsSync as existsSync5, mkdirSync as mkdirSync7, readFileSync as readFileSync7 } from "node:fs";
import { dirname as dirname5, join as join8 } from "node:path";
var VERDICTS = ["apply", "discard", "change", "archive"];
var wantsBlocking = (c) => c.severity !== "blocking" && !isHumanConfirmed(c.provenance.source) && c.provenance.evidence.includes(WANTS_BLOCKING);
var isNeeded = (item) => item.reason === "stale-decision" || item.kind === "constraint" && (item.record.severity === "blocking" || wantsBlocking(item.record));
var ORDER = ["challenged-rule", "draft-rule", "unsigned-rule", "imported-adr", "draft-decision", "unsigned-decision"];
var SEVERITY_ORDER = { blocking: 0, warning: 1, advisory: 2 };
function signoffReason(rec) {
  if (rec.kind === "constraint") {
    const c = rec.record;
    if (c.status === "retired" || c.valid_to) return null;
    if (c.status === "draft") return "draft-rule";
    if (c.challenge) return "challenged-rule";
    return isHumanConfirmed(c.provenance.source) ? null : "unsigned-rule";
  }
  const d = rec.record;
  if (isPendingImportedAdrReview(d)) return "imported-adr";
  if (isImportedAdrDecision(d)) return null;
  if (isReviewDraft(d)) return "draft-decision";
  return isAgentTestimony(d.provenance.source) && (d.status === "proposed" || isInForce(d)) ? "unsigned-decision" : null;
}
function manageReason(rec) {
  const waiting = signoffReason(rec);
  if (waiting) return waiting;
  if (rec.kind === "constraint") return rec.record.status === "retired" || rec.record.valid_to ? "closed-rule" : "signed-rule";
  if (isImportedAdrDecision(rec.record)) return null;
  return isInForce(rec.record) ? "signed-decision" : "closed-decision";
}
function signoffQueue(records) {
  const out = [];
  const add = (rec) => {
    const reason = signoffReason(rec);
    if (reason) out.push({ ...rec, reason });
  };
  for (const record of records.constraints) add({ kind: "constraint", record });
  for (const record of records.decisions) add({ kind: "decision", record });
  const weight = (i) => i.kind === "constraint" ? SEVERITY_ORDER[i.record.severity] : i.record.alternatives_rejected.length ? 0 : 1;
  return out.sort((a, b) => ORDER.indexOf(a.reason) - ORDER.indexOf(b.reason) || weight(a) - weight(b) || a.record.id.localeCompare(b.record.id));
}
var refuse = (reason) => ({ ok: false, reason });
function revised(rec, rev) {
  if (!rev || !Object.values(rev).some((v) => v !== void 0)) return { ok: true, value: rec };
  for (const k of ["title", "text"]) if (rev[k] !== void 0 && !rev[k].trim()) return refuse(`${k} can't be empty`);
  if (rec.kind === "decision") {
    if (isImportedAdrDecision(rec.record)) return refuse("this decision comes from an ADR file: change the file and import it again");
    if (rev.rationale !== void 0 || rev.scope !== void 0 || rev.severity !== void 0 || rev.forbids !== void 0) return refuse("a decision takes title, text and context; rationale, scope, severity and forbids belong to a rule");
    const next2 = DecisionSchema.safeParse({
      ...rec.record,
      ...rev.title !== void 0 ? { title: rev.title.trim() } : {},
      ...rev.text !== void 0 ? { decision: rev.text.trim() } : {},
      ...rev.context !== void 0 ? { context: rev.context } : {}
    });
    return next2.success ? { ok: true, value: { kind: "decision", record: next2.data } } : refuse(next2.error.issues[0]?.message ?? "invalid decision");
  }
  if (rev.title !== void 0 || rev.context !== void 0) return refuse("a rule has no title or context: use text, rationale, scope, severity or forbids");
  const scope = [];
  for (const raw of rev.scope ?? []) {
    const safe = safeScopeEntry(toPosixTarget(raw.trim()));
    if (!safe) return refuse(`"${raw}" must be a path or glob inside the repository`);
    if (!scope.includes(safe)) scope.push(safe);
  }
  if (rev.scope !== void 0 && !scope.length) return refuse("a rule needs at least one path or glob");
  const uncovered = onlyExclusions(scope);
  if (uncovered) return refuse(uncovered);
  for (const p of rev.forbids?.patterns ?? []) {
    try {
      new RegExp(p);
    } catch {
      return refuse(`"${p}" is not a valid pattern`);
    }
  }
  const forbids = rev.forbids === void 0 ? void 0 : { deps: rev.forbids.deps ?? [], symbols: rev.forbids.symbols ?? [], patterns: rev.forbids.patterns ?? [] };
  const next = ConstraintSchema.safeParse({
    ...rec.record,
    ...rev.text !== void 0 ? { statement: rev.text.trim() } : {},
    ...rev.rationale !== void 0 ? { rationale: rev.rationale } : {},
    ...rev.scope !== void 0 ? { scope } : {},
    ...rev.severity !== void 0 ? { severity: rev.severity } : {},
    // A new content check replaces the old one, the legacy `match` line included.
    ...forbids !== void 0 ? { forbids, match: null } : {}
  });
  return next.success ? { ok: true, value: { kind: "constraint", record: next.data } } : refuse(next.error.issues[0]?.message ?? "invalid rule");
}
var canonical = (v) => {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.entries(v).filter(([, x]) => x !== void 0).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
};
function twinFollows(rec) {
  if (rec.kind !== "constraint" || !rec.twin) return false;
  const terms = (c) => canonical([c.statement, c.rationale, [...c.scope].sort(), c.severity, c.status, c.valid_to ?? null, c.challenge ?? null, effectiveForbids(c)]);
  return terms(rec.record) === terms(rec.twin);
}
var beside = (item) => ({
  ...item.replaces?.length ? { replaces: item.replaces.map((c) => ({ id: c.id, says: c.statement, severity: c.severity })) } : {},
  ...item.stale ? { stale: item.stale.why } : {}
});
function questionHash(rec, rev) {
  return createHash3("sha256").update(canonical({ record: rec.record, revision: rev ?? null, twin: rec.twin, ...beside(rec) })).digest("hex");
}
var REASON_TEXT = {
  "draft-rule": "a draft rule: it is only mentioned until you apply it",
  "challenged-rule": "a rule someone disputes: it stays in force until you answer",
  "unsigned-rule": "a rule nobody signed: it is advice until you apply it",
  "imported-adr": "a decision read from an ADR file: it is advice until you apply it",
  "draft-decision": "a decision Hunch drafted by itself",
  "unsigned-decision": "a decision an agent recorded: it is advice either way",
  "signed-rule": "a rule already in force",
  "signed-decision": "a decision already in force",
  "closed-rule": "a retired rule, kept as history: applying it brings it back",
  "closed-decision": "a closed decision, kept as history: applying it brings it back",
  "stale-decision": "a decision in force whose reason may be gone: it stays as it is until you answer"
};
function ruleEffect(c, stops = true) {
  const f = effectiveForbids(c);
  if (c.severity !== "blocking") return c.severity === "warning" ? "Hunch warns when these files are edited. It never stops the edit." : "Hunch mentions it when these files are edited.";
  if (!f) return "Hunch shows it before these files are edited. It has no content check, so Hunch can't tell a good edit from a bad one and won't stop one. Say what breaking it looks like and it can.";
  const what = [f.deps.length ? `importing ${f.deps.join(", ")}` : "", f.symbols.length ? `adding ${f.symbols.join(", ")}` : "", f.patterns.length ? `a line matching ${f.patterns.map((p) => `/${p}/`).join(", ")}` : ""].filter(Boolean).join(", or ");
  return stops ? `Hunch stops an edit that breaks it: ${what}. Other edits go through.` : `Hunch warns about an edit that breaks it: ${what}. The strict commit and CI check fails on it; the edit itself is stopped only with enforcement set to strict.`;
}
function pointedQuestion(item, now) {
  if (item.stale) return "Is it still right? Apply keeps it, archive ends it.";
  if (item.reason === "closed-rule" || item.reason === "closed-decision") return "What changed since it was closed?";
  if (now.kind === "decision") {
    if (now.record.alternatives_rejected.length) return "Is what was rejected still the wrong choice today?";
    return now.record.status === "proposed" ? "Do you still intend to do this?" : "Is this still how it should work?";
  }
  const c = now.record;
  if (item.reason === "challenged-rule") return "Is the objection right, or should the rule stand?";
  if (c.scope.some((s) => s === "**" || s === "**/*")) return "Does this really hold for every file, or only for part of the repository?";
  if (c.severity === "blocking" && !effectiveForbids(c)) return "What would an edit that breaks this rule look like? With an answer, Hunch can stop just that.";
  return "When would you want someone to be allowed to break this?";
}
function signoffBrief(item, rev, opts = {}) {
  const applied = revised(item, rev);
  const now = applied.ok ? applied.value : item;
  const L = [];
  const line = (label, value) => {
    if (value?.trim()) L.push(`${label}: ${value.replace(/\s+/g, " ").trim()}`);
  };
  L.push(`Sign-off ${item.record.id}${rev ? " (redrafted)" : ""} - ${REASON_TEXT[item.reason]}`);
  if (now.kind === "constraint") {
    const c = now.record, was = item.record;
    line("Says", c.statement);
    if (rev?.text !== void 0) line("Before", was.statement);
    line("Why", c.rationale || "no reason was recorded");
    if (c.challenge) line("Objection", c.challenge.reason);
    for (const old of item.replaces ?? []) line("Replaces", `${old.id} "${old.statement}". Applying this one ends that one`);
    line("Covers", scopeWords(c.scope) || "the whole repository");
    line("Strength", `${c.severity}${c.severity !== was.severity ? ` (was ${was.severity})` : ""}`);
    line("If applied", ruleEffect(c, opts.stops));
    if (wantsBlocking(c)) line("Asked for", 'blocking. A plain apply keeps it a reminder; say "apply as blocking" to let it block');
    if (item.twin) line("Public copy", twinFollows(item) ? "gets the same change, so these words are public" : "says something else, so it stays as it is");
    if (c.source_decision) line("Comes from", c.source_decision);
  } else {
    const d = now.record, was = item.record;
    line("Decided", `${d.title}${d.decision && d.decision !== d.title ? ` - ${d.decision}` : ""}`);
    if (opts.standing?.endsWith(` ${was.title}`)) line("Stands", opts.standing.slice(0, -was.title.length));
    if (rev?.text !== void 0 || rev?.title !== void 0) line("Before", `${was.title} - ${was.decision}`);
    line("Why", d.context || "no context was recorded");
    if (d.alternatives_rejected.length) line("Rejected", d.alternatives_rejected.join(" | "));
    if (d.consequences.length) line("Follows from it", d.consequences.join(" | "));
    line("Replaces", d.supersedes);
    line("Replaced by", d.superseded_by);
    line("Covers", d.related_files.join(", "));
    line("No longer holds", item.stale?.why.join(" | "));
    line("If applied", item.stale ? `it stays in force as it is.${item.stale.days ? ` Hunch asks again in about ${item.stale.days} days.` : ""}` : d.status === "proposed" && item.reason === "unsigned-decision" ? "it is signed as planned work; it stays planned until it ships." : "it is signed as how this project works. Signing a decision never blocks an edit by itself.");
    if (d.alternatives_rejected.length && !CLOSED.has(item.reason) && item.reason !== "imported-adr") {
      const watched = tripwiresOf(d);
      line("Hunch notices", watched.length ? watchLines(d).join(" | ") : "nothing: none of the rejected options can be checked automatically");
      if (watched.some((tw) => !isHumanConfirmed(tw.provenance.source))) line("To block these", 'say "apply as blocking". A plain apply keeps them a warning');
    }
  }
  const hits = now.kind === "constraint" ? [...scanInstructionLike(now.record.statement, "statement"), ...scanInstructionLike(now.record.rationale, "rationale")] : scanDecision(now.record);
  if (hits.length) line("Careful", injectionReason(hits));
  if (opts.dependents) line("Reach", `${opts.dependents} other file(s) depend on what it covers`);
  line("Worth asking", pointedQuestion(item, now));
  if (opts.remaining !== void 0) line("After this", opts.remaining ? `${opts.remaining} more need you` : "nothing else needs you");
  return L.join("\n");
}
var APPLY = /^(?:yes[, ]+)?(?:apply|approve|sign|restore|bring back)(?: (?:it|this))?(?: (con_\w+|dec_\w+))?(?: as (advisory|warning|blocking))?[.!]?$/i;
var CLOSE = /^(discard|reject|archive|retire|stale|mark(?: (?:it|this))?(?: as)? stale)(?: (?:it|this))?(?: (con_\w+|dec_\w+))?(?:\s*[:,-]\s*(\S[\s\S]*)|\s+(because\s\S[\s\S]*))?[.!]?$/i;
var CHANGE = /^(?:change|reword)(?![\w])(?: it)?(?: (con_\w+|dec_\w+))?(?:\s*[:,-]?\s*(\S[\s\S]*))?$/i;
var APPLY_BUT = /^(?:yes[, ]+)?(?:apply|approve)(?: (?:it|this))?(?: (con_\w+|dec_\w+))?,? but (\S[\s\S]*)$/i;
var askCode = (hash) => hash.slice(0, 4);
var askLine = (id, hash) => `${id} (${askCode(hash)}) - apply, discard, change or archive?`;
function endsWithAsk(text, id, hash) {
  const last = (text.trimEnd().split("\n").pop() ?? "").replace(/[*_`]{0,3}$/, "");
  return idsIn(last).length === 1 && idsIn(last)[0] === id && last.includes(`(${askCode(hash)})`) && /\bapply, discard, change or archive\?/i.test(last);
}
function askedAtEnd(text) {
  const last = (text.trimEnd().split("\n").pop() ?? "").replace(/[*_`]{0,3}$/, "");
  const one = /\b((?:con|dec)_\w+) \(([0-9a-f]{4})\) - apply, discard, change or archive\?$/i.exec(last);
  if (one) return { id: one[1], code: one[2].toLowerCase(), line: one[0] };
  const plan = /\bplan \(([0-9a-f]{4})\) - apply or change\?$/i.exec(last);
  return plan ? { code: plan[1].toLowerCase(), line: plan[0] } : null;
}
function parseAnswer(text) {
  const t = text.trim().replace(/^[*`]+|[*`]+$/g, "").replace(/^(con_\w+|dec_\w+)[:,]?\s+(apply|approve|sign|restore|discard|reject|archive|retire|stale|change|reword)\b/i, "$2 $1").replace(/^mark (con_\w+|dec_\w+)(?: as)? stale\b/i, "stale $1");
  let m = APPLY.exec(t);
  if (m) return { verdict: "apply", ...m[1] ? { id: m[1] } : {}, ...m[2] ? { severity: m[2].toLowerCase() } : {} };
  m = CLOSE.exec(t);
  if (m) {
    const note = (m[3] ?? m[4])?.trim();
    return { verdict: /^(?:discard|reject)$/i.test(m[1]) ? "discard" : "archive", ...m[2] ? { id: m[2] } : {}, ...note ? { note } : {} };
  }
  m = APPLY_BUT.exec(t) ?? CHANGE.exec(t);
  if (m) return { verdict: "change", ...m[1] ? { id: m[1] } : {}, ...m[2]?.trim() ? { note: m[2].trim() } : {} };
  return null;
}
var PLAN_MAX = 25;
var planHash = (steps) => createHash3("sha256").update(canonical(steps.map(({ item, step }) => ({ record: item.record, step, twin: item.twin, ...beside(item) })))).digest("hex");
var planLine = (hash) => `plan (${askCode(hash)}) - apply or change?`;
var endsWithPlan = (text, hash) => (text.trimEnd().split("\n").pop() ?? "").replace(/[*_`]{0,3}$/, "").toLowerCase().endsWith(planLine(hash));
function planBrief(steps, stops) {
  const flat = (v) => v.replace(/\s+/g, " ").trim();
  return steps.map(({ item, step }, n) => {
    const drafted = revised(item, step.revision);
    const now = drafted.ok ? drafted.value : item;
    const says = now.kind === "constraint" ? now.record.statement : now.record.title;
    const back = item.reason === "closed-rule" || item.reason === "closed-decision";
    const verb = step.verdict === "apply" ? back ? "bring back" : step.revision ? "reword and apply" : "apply" : step.verdict;
    const L = [`${n + 1}. ${verb} ${item.record.id}: ${flat(says)}`];
    if (step.revision) {
      if (item.kind === "constraint" && step.revision.text !== void 0) L.push(`   Before: ${flat(item.record.statement)}`);
      if (now.kind === "decision") L.push(`   Decided: ${flat(now.record.decision)}`);
    }
    if (step.verdict === "apply" && now.kind === "constraint") L.push(`   ${now.record.severity}, covers ${scopeWords(now.record.scope) || "the whole repository"}. ${ruleEffect(now.record, stops)}`);
    if (step.verdict === "apply") for (const old of item.replaces ?? []) L.push(`   Replaces ${old.id}: ${flat(old.statement)}. That one stops applying.`);
    if (item.stale) L.push(`   No longer holds: ${flat(item.stale.why.join(" | "))}`);
    if (step.verdict !== "apply" && item.kind === "constraint" && isHumanConfirmed(item.record.provenance.source)) L.push("   You signed this rule; it stops applying.");
    if (item.twin) L.push(twinFollows(item) ? "   The public copy gets the same change." : "   The public copy says something else, so it stays as it is.");
    if (step.note) L.push(`   Why: ${flat(step.note)}`);
    return L.join("\n");
  }).join("\n");
}
var PLAN_APPLY = /^(?:yes[, ]+)?(?:apply|approve)(?: (?:it|this|all|everything|(?:the )?plan))?(?: \(?([0-9a-f]{4})\)?)?(?:,? (?:except|without|but not|but skip)((?:[\s,]+(?:and\s+)?(?:con|dec)_\w+)+))?[.!]?$/i;
var PLAN_OTHER = /^(change|discard|cancel)(?: (?:it|this|(?:the )?plan))?(?: \(?([0-9a-f]{4})\)?)?(?:\s*[:,-]?\s*(\S[\s\S]*))?$/i;
function parsePlanAnswer(text) {
  const t = text.trim().replace(/^[*`]+|[*`]+$/g, "");
  let m = PLAN_APPLY.exec(t);
  if (m) return { verdict: "apply", ...m[1] ? { code: m[1].toLowerCase() } : {}, except: idsIn(m[2] ?? "") };
  m = APPLY_BUT.exec(t);
  if (m) return { verdict: "change", note: m[2].trim() };
  m = PLAN_OTHER.exec(t);
  if (!m) return null;
  const verdict = m[1].toLowerCase() === "change" ? "change" : "discard";
  if (verdict === "discard" && m[3]) return null;
  return { verdict, ...m[2] ? { code: m[2].toLowerCase() } : {}, ...m[3]?.trim() ? { note: m[3].trim() } : {} };
}
function planAloud(steps) {
  const flat = (v) => v.replace(/\s+/g, " ").trim().replace(/[.!]+$/, "");
  return steps.map(({ item, step }, n) => {
    const drafted = revised(item, step.revision);
    const now = drafted.ok ? drafted.value : item;
    const says = flat(now.kind === "constraint" ? now.record.statement : now.record.title);
    const does = step.verdict !== "apply" ? "This one goes" : now.kind === "decision" ? "This informs, it never blocks" : now.record.severity !== "blocking" ? "This only reminds" : effectiveForbids(now.record) ? "This blocks work that breaks it" : "This is a blocking rule, with no check yet that could stop an edit";
    const ends = step.verdict === "apply" ? (item.replaces ?? []).map((old) => ` It ends the rule "${flat(old.statement)}".`).join("") : "";
    return `Number ${n + 1}: ${says}. ${does}.${ends}`;
  }).join(" ");
}
function touchesBlocking(item, rev) {
  if (item.kind !== "constraint") return false;
  return item.record.severity === "blocking" || rev?.severity === "blocking" || item.twin?.severity === "blocking" || !!item.replaces?.some((c) => c.severity === "blocking");
}
var CLOSED = /* @__PURE__ */ new Set(["closed-rule", "closed-decision"]);
function spokenVerdict(verb, item, proposed, rev) {
  const id = item.record.id;
  if (verb === "leave") return { ok: true, value: null };
  if (verb === "go") return { ok: true, value: proposed };
  if (proposed !== "apply") return { ok: true, value: verb === "keep" ? null : proposed };
  if (item.reason === "closed-rule" || item.reason === "closed-decision") return refuse(`${id} is closed now, so "${verb}" could mean bring it back or leave it closed`);
  if (rev && !item.reason.startsWith("draft-")) return refuse(`${id} was reworded, so "${verb}" could mean the old words or the new ones`);
  if (verb === "drop" && (item.reason.startsWith("signed-") || item.stale && isHumanConfirmed(item.record.provenance.source))) return refuse(`${id} was signed before, so say whether it was wrong (discard) or is outdated (archive)`);
  return { ok: true, value: verb === "keep" ? "apply" : "discard" };
}
function answerInPrompt(prompt) {
  return prompt ? parseAnswer(stripQuotedText(stripHostBlocks(prompt))) : null;
}
var stripForUndo = (prompt) => stripQuotedText(stripHostBlocks(prompt)).trim();
var UNDO_RE = /^undo (?:the |my )?(?:last )?sign[- ]?off[.!]?$/i;
function idsIn(text) {
  return [...new Set([...text.matchAll(/(?<![A-Za-z0-9_])(?:con|dec)_[A-Za-z0-9_]+/g)].map((m) => m[0]))];
}
var MAX_PLANS = 20;
var QUESTION_TTL_MS = 12 * 60 * 60 * 1e3;
var stateFile = (root) => join8(root, ".hunch-cache", "signoff.json");
function loadSignoff(root, now = Date.now()) {
  try {
    const raw = JSON.parse(readFileSync7(stateFile(root), "utf8"));
    const open = {};
    for (const [id, q] of Object.entries(raw.open ?? {})) {
      if (typeof q?.hash === "string" && typeof q.at === "string" && now - Date.parse(q.at) <= QUESTION_TTL_MS) open[id] = q;
    }
    const plans = {};
    for (const p of [...Object.values(raw.plans ?? {}), ...raw.plan ? [raw.plan] : []].slice(-MAX_PLANS)) {
      if (typeof p?.hash === "string" && Array.isArray(p.steps) && now - Date.parse(p.at) <= QUESTION_TTL_MS) plans[askCode(p.hash)] = p;
    }
    return { open, plans, ...Array.isArray(raw.told) ? { told: raw.told.slice(-MAX_PLANS) } : {}, ...Array.isArray(raw.last) ? { last: raw.last } : {} };
  } catch {
    return { open: {}, plans: {} };
  }
}
var signoffUsed = (root) => existsSync5(stateFile(root));
function saveSignoff(root, state) {
  mkdirSync7(dirname5(stateFile(root)), { recursive: true });
  writeFileAtomic(stateFile(root), JSON.stringify(state, null, 2) + "\n");
}
var noted = (text, note) => text ? `${text}
${note}` : note;
var withWords = (record, said, now) => said ? { ...record, provenance: { ...record.provenance, evidence: [...record.provenance.evidence, `said at sign-off ${now}: "${said.replace(/\s+/g, " ").trim()}"`] } } : record;
function resolveVerdict(item, answer, rev, now) {
  const { verdict } = answer;
  if (verdict === "change") return refuse("change writes nothing");
  if (answer.severity && item.kind !== "constraint" && (answer.severity !== "blocking" || verdict !== "apply" || CLOSED.has(item.reason) || item.reason === "imported-adr")) return refuse("only a rule has a strength");
  if (verdict === "apply") {
    const drafted = revised(item, rev);
    if (!drafted.ok) return drafted;
    const rec = drafted.value;
    if (rec.kind === "constraint") {
      const signed2 = withWords(countersignConstraint(rec.record, now, answer.severity), answer.said, now);
      const challenge = rec.record.challenge;
      return { ok: true, value: { kind: "constraint", record: {
        ...signed2,
        status: "active",
        ...item.reason === "closed-rule" ? { valid_to: null, retired_from: void 0 } : {},
        ...challenge ? { challenge: null, rationale: noted(signed2.rationale, `Challenge cleared ${now}: ${challenge.reason}`) } : {}
      } } };
    }
    if (item.reason === "imported-adr") return adr(rec.record, "approve", now);
    if (answer.severity && !tripwiresOf(rec.record).length) return refuse(`nothing this decision rejected can be checked automatically, so it can't block; apply it without "as blocking"`);
    const signed = withWords(countersignDecision(answer.severity ? armTripwires(rec.record, now) : rec.record, now), answer.said, now);
    if (item.reason === "closed-decision") return { ok: true, value: { kind: "decision", record: { ...signed, status: "accepted", valid_to: null, superseded_by: null } } };
    if (item.stale) return { ok: true, value: { kind: "decision", record: { ...signed, premises: item.stale.premises, ...item.stale.gone.length ? { context: noted(signed.context, `Still right at sign-off ${now}, although this no longer holds: ${item.stale.gone.join(" | ")}`) } : {} } } };
    return { ok: true, value: { kind: "decision", record: item.reason === "draft-decision" ? { ...signed, status: "accepted" } : signed } };
  }
  if (item.reason === "closed-rule" || item.reason === "closed-decision") return refuse(`${item.record.id} is already closed`);
  const why = `${verdict === "discard" ? "Discarded" : "Archived"} at sign-off ${now}${answer.note ? `: ${answer.note}` : ""}`;
  if (item.kind === "constraint") return { ok: true, value: { kind: "constraint", record: retireRecord(item.record, now, { rationale: noted(item.record.rationale, why), provenance: { ...item.record.provenance, last_verified: now } }) } };
  if (item.reason === "imported-adr") {
    if (verdict === "discard") return adr(item.record, "decline", now);
    return refuse("this decision comes from an ADR file: mark the file superseded or deprecated and import it again");
  }
  return { ok: true, value: { kind: "decision", record: {
    ...item.record,
    status: verdict === "discard" ? "rejected" : "superseded",
    valid_to: item.record.valid_to ?? now,
    context: noted(item.record.context, why),
    provenance: { ...item.record.provenance, last_verified: now }
  } } };
}
function adr(d, disposition, now) {
  try {
    return { ok: true, value: { kind: "decision", record: applyImportedAdrReview(d, { disposition, expectedSourceHash: importedAdrSourceHash(d) ?? "", expectedReviewHash: importedAdrReviewHash(d), reviewer: "sign-off", reviewedAt: now }) } };
  } catch (e) {
    return refuse(e instanceof Error ? e.message : String(e));
  }
}
function storedTerms(rec) {
  if (rec.kind !== "constraint") return "";
  const f = effectiveForbids(rec.record);
  const check = f ? [...f.deps, ...f.symbols, ...f.patterns.map((p) => `/${p}/`)].join(", ") : "none";
  return ` Covers: ${scopeWords(rec.record.scope) || "the whole repository"}. Content check: ${check}.`;
}
function outcomeLine(rec, verdict) {
  const says = rec.kind === "constraint" ? rec.record.statement : rec.record.title;
  const text = says.length > 220 ? `${says.slice(0, 219)}\u2026` : says;
  const did = rec.kind === "decision" && verdict === "discard" && isImportedAdrDecision(rec.record) ? "kept as advice, not signed" : verdict === "apply" ? rec.kind === "constraint" ? `applied as ${rec.record.severity}` : `applied${rec.kind === "decision" && rec.record.rejected_tripwires.some((tw) => isHumanConfirmed(tw.provenance.source)) ? ", and a change that brings a rejected option back is now blocked" : ""}` : verdict === "discard" ? "discarded" : "archived";
  return `${rec.record.id} ${did}: "${text}"`;
}

// src/integrations/approval.ts
function signerHere(root) {
  const approvers = readApprovers(hunchPaths(root));
  if (!approvers) return { may: true, email: null };
  const email = gitUserEmail(root).toLowerCase();
  return mayApprove(approvers, email) ? { may: true, email } : { may: false, why: notAnApprover(approvers, email), who: approvers.list.length ? whoApproves(approvers) : "a list of approvers that can be read" };
}

// src/integrations/signoffSession.ts
import { existsSync as existsSync6 } from "node:fs";
import { join as join9 } from "node:path";

// src/core/spokenAnswer.ts
var VERBS = {};
var words = (verb, list) => {
  for (const w of list.split(" ")) VERBS[w] = verb;
};
words("go", "yes yeah yep apply approve \u05DB\u05DF \u05EA\u05D0\u05E9\u05E8 \u05EA\u05D0\u05E9\u05E8\u05D9 \u05DC\u05D0\u05E9\u05E8 \u05DE\u05D0\u05E9\u05E8 \u05DE\u05D0\u05E9\u05E8\u05EA");
words("keep", "keep \u05EA\u05E9\u05D0\u05D9\u05E8 \u05EA\u05E9\u05D0\u05D9\u05E8\u05D9 \u05DC\u05D4\u05E9\u05D0\u05D9\u05E8 \u05EA\u05E9\u05DE\u05D5\u05E8 \u05EA\u05E9\u05DE\u05E8\u05D9 \u05DC\u05E9\u05DE\u05D5\u05E8");
words("drop", "drop discard remove delete reject \u05EA\u05DE\u05D7\u05E7 \u05EA\u05DE\u05D7\u05E7\u05D9 \u05DC\u05DE\u05D7\u05D5\u05E7 \u05EA\u05D5\u05E8\u05D9\u05D3 \u05EA\u05D5\u05E8\u05D9\u05D3\u05D9 \u05DC\u05D4\u05D5\u05E8\u05D9\u05D3 \u05EA\u05D6\u05E8\u05D5\u05E7 \u05EA\u05D6\u05E8\u05E7\u05D9 \u05DC\u05D6\u05E8\u05D5\u05E7");
words("leave", "leave skip no not \u05DC\u05D0 \u05EA\u05D3\u05DC\u05D2 \u05EA\u05D3\u05DC\u05D2\u05D9 \u05DC\u05D3\u05DC\u05D2");
var YES = /* @__PURE__ */ new Set(["yes", "yeah", "yep", "\u05DB\u05DF"]);
var ORDINALS = {};
[
  ["first", "1st", "\u05E8\u05D0\u05E9\u05D5\u05DF", "\u05E8\u05D0\u05E9\u05D5\u05E0\u05D4"],
  ["second", "2nd", "\u05E9\u05E0\u05D9", "\u05E9\u05E0\u05D9\u05D9\u05D4", "\u05E9\u05E0\u05D9\u05D4"],
  ["third", "3rd", "\u05E9\u05DC\u05D9\u05E9\u05D9", "\u05E9\u05DC\u05D9\u05E9\u05D9\u05EA"],
  ["fourth", "4th", "\u05E8\u05D1\u05D9\u05E2\u05D9", "\u05E8\u05D1\u05D9\u05E2\u05D9\u05EA"],
  ["fifth", "5th", "\u05D7\u05DE\u05D9\u05E9\u05D9", "\u05D7\u05DE\u05D9\u05E9\u05D9\u05EA"],
  ["sixth", "6th", "\u05E9\u05D9\u05E9\u05D9", "\u05E9\u05D9\u05E9\u05D9\u05EA"],
  ["seventh", "7th", "\u05E9\u05D1\u05D9\u05E2\u05D9", "\u05E9\u05D1\u05D9\u05E2\u05D9\u05EA"],
  ["eighth", "8th", "\u05E9\u05DE\u05D9\u05E0\u05D9", "\u05E9\u05DE\u05D9\u05E0\u05D9\u05EA"],
  ["ninth", "9th", "\u05EA\u05E9\u05D9\u05E2\u05D9", "\u05EA\u05E9\u05D9\u05E2\u05D9\u05EA"],
  ["tenth", "10th", "\u05E2\u05E9\u05D9\u05E8\u05D9", "\u05E2\u05E9\u05D9\u05E8\u05D9\u05EA"]
].forEach((list, i) => {
  for (const w of list) ORDINALS[w] = i + 1;
});
var CARDINALS = {};
[["one", "\u05D0\u05D7\u05EA", "\u05D0\u05D7\u05D3"], ["two", "\u05E9\u05EA\u05D9\u05D9\u05DD", "\u05E9\u05E0\u05D9\u05D9\u05DD"], ["three", "\u05E9\u05DC\u05D5\u05E9"], ["four", "\u05D0\u05E8\u05D1\u05E2"], ["five", "\u05D7\u05DE\u05E9"], ["six", "\u05E9\u05E9"], ["seven", "\u05E9\u05D1\u05E2"], ["eight", "\u05E9\u05DE\u05D5\u05E0\u05D4"], ["nine", "\u05EA\u05E9\u05E2"], ["ten", "\u05E2\u05E9\u05E8"]].forEach((list, i) => {
  for (const w of list) CARDINALS[w] = i + 1;
});
var REFS = {
  last: "last",
  \u05D0\u05D7\u05E8\u05D5\u05DF: "last",
  \u05D0\u05D7\u05E8\u05D5\u05E0\u05D4: "last",
  all: "all",
  everything: "all",
  \u05D4\u05DB\u05DC: "all",
  \u05D4\u05DB\u05D5\u05DC: "all",
  \u05DB\u05D5\u05DC\u05DD: "all",
  \u05DB\u05D5\u05DC\u05DF: "all",
  both: "both",
  \u05E9\u05E0\u05D9\u05D4\u05DD: "both",
  \u05E9\u05EA\u05D9\u05D4\u05DF: "both",
  rest: "rest",
  \u05D4\u05E9\u05D0\u05E8: "rest",
  \u05D4\u05D9\u05EA\u05E8: "rest",
  it: "it",
  this: "it",
  \u05D0\u05D5\u05EA\u05D5: "it",
  \u05D0\u05D5\u05EA\u05D4: "it"
};
var FILLER = /* @__PURE__ */ new Set(["please", "and", "but", "then", "to", "\u05D0\u05EA", "\u05D1\u05D1\u05E7\u05E9\u05D4", "\u05D0\u05D1\u05DC"]);
var EXCEPT = /* @__PURE__ */ new Set(["except", "\u05D7\u05D5\u05E5"]);
function tokenOf(w) {
  if (VERBS[w]) return { verb: VERBS[w], ...YES.has(w) ? { bare: true } : {} };
  if (ORDINALS[w]) return { ref: ORDINALS[w] };
  if (REFS[w]) return { ref: REFS[w] };
  if (EXCEPT.has(w)) return { except: true };
  if (w === "number" || w === "rule" || w === "\u05DE\u05E1\u05E4\u05E8" || w === "\u05DB\u05DC\u05DC") return { word: "number" };
  if (w === "one") return { word: "one" };
  if (w === "the") return { word: "the" };
  const n = CARDINALS[w] ?? (/^\d{1,2}$/.test(w) ? Number(w) : 0);
  return n ? { count: n } : null;
}
function read2(w) {
  const plain = tokenOf(w);
  if (plain || !/^[א-ת]/.test(w)) return plain;
  for (const cut of [/^ו/, /^ה/, /^וה/, /^מה/, /^מ/]) {
    const t = cut.test(w) ? tokenOf(w.replace(cut, "")) : null;
    if (t && (cut.source === "^\u05D5" || "ref" in t)) return t;
  }
  return null;
}
function parseSpoken(text, count, one = false) {
  if (count < 1 || text.length > 300 || /[?？]/.test(text)) return null;
  const raw = text.toLowerCase().replace(/[\u0591-\u05c7]/g, "").split(/[\s,.;:!،–—-]+/).filter(Boolean);
  const tokens = [];
  for (const [i, w] of raw.entries()) {
    const past = tokens.at(-1), ahead = raw[i + 1];
    if (w === "but" && past && ahead && !VERBS[ahead]) {
      if ("ref" in past && past.ref === "all") {
        tokens.push({ except: true });
        continue;
      }
      if (tokens.length === 1 && "bare" in past) return null;
    }
    if (FILLER.has(w)) continue;
    const t = read2(w);
    if (!t) return null;
    tokens.push(t);
  }
  const flat = [];
  let numbered = false;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const next = tokens[i + 1];
    if ("verb" in t || "except" in t) {
      flat.push(t);
      numbered = false;
      continue;
    }
    if ("word" in t) {
      if (t.word === "the") {
        if (!next || !("ref" in next || "word" in next && next.word === "number")) return null;
        continue;
      }
      if (t.word === "number") {
        numbered = true;
        if (!next || !("count" in next || "word" in next && next.word === "one")) {
          if (!(next === void 0 && i > 0 && "ref" in tokens[i - 1])) return null;
        }
        continue;
      }
      const before = tokens[i - 1];
      if (numbered) flat.push({ refs: [1] });
      else if (!before || !("ref" in before) || typeof before.ref !== "number" && before.ref !== "last") return null;
      continue;
    }
    if ("count" in t) {
      if (!numbered) return null;
      flat.push({ refs: [t.count] });
      continue;
    }
    numbered = false;
    if (t.ref === "it") {
      if (!one) return null;
      flat.push({ refs: [1] });
    } else if (t.ref === "both") {
      if (count !== 2) return null;
      flat.push({ refs: "all" });
    } else if (t.ref === "all" || t.ref === "rest") flat.push({ refs: t.ref });
    else flat.push({ refs: [t.ref === "last" ? count : t.ref] });
  }
  const [lead, then, ...named] = flat;
  if (lead && "bare" in lead && then && ("except" in then || "verb" in then && then.verb === "leave" && !("bare" in then))) {
    if (!named.length || !named.every((f) => "refs" in f && typeof f.refs !== "string")) return null;
    flat.splice(1, 1, { refs: "all" }, { except: true });
  }
  while (flat.length > 1 && "bare" in flat[0] && "verb" in flat[1]) flat.shift();
  const first = flat[0];
  if (!first) return null;
  const out = /* @__PURE__ */ new Map();
  if (flat.length === 1) {
    if (!("verb" in first)) return null;
    for (let n = 1; n <= count; n++) out.set(n, first.verb);
    return out;
  }
  const groups = [];
  if ("verb" in first) {
    let excluding = false;
    for (const f of flat) {
      if ("verb" in f) {
        groups.push({ verb: f.verb, refs: [], except: [] });
        excluding = false;
        continue;
      }
      const g = groups.at(-1);
      if ("except" in f) {
        if (excluding || g.refs.length !== 1 || g.refs[0] !== "all") return null;
        excluding = true;
        continue;
      }
      if (excluding) {
        if (typeof f.refs === "string") return null;
        g.except.push(...f.refs);
      } else g.refs.push(f.refs);
    }
    if (excluding && !groups.at(-1).except.length) return null;
  } else {
    let refs = [];
    for (const f of flat) {
      if ("except" in f) return null;
      if ("refs" in f) refs.push(f.refs);
      else {
        groups.push({ verb: f.verb, refs, except: [] });
        refs = [];
      }
    }
    if (refs.length) return null;
  }
  const set = (n, verb) => {
    if (n < 1 || n > count || out.has(n)) return false;
    out.set(n, verb);
    return true;
  };
  let rest;
  for (const g of groups) {
    if (!g.refs.length) return null;
    for (const r of g.refs) {
      if (r === "rest") {
        if (rest) return null;
        rest = g.verb;
      } else if (r === "all") {
        for (let n = 1; n <= count; n++) if (!g.except.includes(n) && !set(n, g.verb)) return null;
        if (g.except.some((n) => n < 1 || n > count)) return null;
      } else for (const n of r) if (!set(n, g.verb)) return null;
    }
  }
  if (rest) {
    for (let n = 1; n <= count; n++) if (!out.has(n)) out.set(n, rest);
  }
  return out.size ? out : null;
}
var ANSWER_WORDS = new Set("yes yeah yep yup ok okay okey sure fine good great agreed agree correct right exactly lgtm no nope nah not now never maybe later both all everything them first second third fourth fifth last rest except ja jawohl nein alles beide oui non d'accord tout s\xED si claro vale todo todos no s\xEC va bene tutto sim n\xE3o tudo tak nie \u0434\u0430 \u043D\u0435\u0442 \u0432\u0441\u0435 \u0445\u043E\u0440\u043E\u0448\u043E \u043B\u0430\u0434\u043D\u043E \u05DB\u05DF \u05DC\u05D0 \u05D1\u05E1\u05D3\u05E8 \u05D0\u05D5\u05E7\u05D9 \u05D4\u05DB\u05DC \u05DB\u05D5\u05DC\u05DD \u05E9\u05E0\u05D9\u05D4\u05DD \u05D0\u05D7\u05E8 \u05DE\u05D0\u05D5\u05D7\u05E8 \u05E1\u05D1\u05D1\u05D4".split(" "));
var SMALL_WORDS = new Set("the a an one ones two three and but is are was it that this those these of to me for i you we".split(" "));
var LEADS = /^(?:yes|yeah|yep|yup|ok|okay|sure|agreed|agree|correct|exactly|lgtm|no|nope|nah|ja|nein|oui|sí|да|нет|כן|לא|אוקי|בסדר)$/;
var WORK_WORDS = new Set("add build change check clean commit continue create debug deploy explain find fix help implement install let let's list look make merge move now open please push put read refactor rename run show start stop test thanks thank update use write what why how where when who which can could would".split(" "));
function maybeMeantAsAnswer(text) {
  const said = text.trim().toLowerCase();
  const all = said.split(/[\s,.;:!،–—]+/).filter(Boolean);
  if (!all.length || said.includes("\n") || /[?？/\\`{}<>()=]|\w\.\w/.test(said)) return null;
  if (/^(?:go ahead|do it|do that|sounds good|looks good|that's right|please do)\b/.test(said) && all.length <= 8) return "sure";
  if (LEADS.test(all[0])) return all.some((w) => WORK_WORDS.has(w)) ? "maybe" : "sure";
  if (all.some((w) => ANSWER_WORDS.has(w)) && all.every((w) => ANSWER_WORDS.has(w) || SMALL_WORDS.has(w) || read2(w))) return "sure";
  if (WORK_WORDS.has(all[0])) return null;
  return all.length <= 2 ? "maybe" : null;
}
var SPOKEN_UNDO = /^(?:undo (?:that|it|this)|take (?:that|it) back|תבטלי? את זה|בטלי? את זה)[.!]?$/i;

// src/integrations/signoffSession.ts
var premiseEnv = (store) => ({ now: (/* @__PURE__ */ new Date()).toISOString(), exists: (p) => existsSync6(join9(store.paths.root, p)) });
function withBeside(store, item) {
  if (item.kind === "constraint") {
    const replaces = replacedRules(store, item.record.id);
    return replaces.length ? { ...item, replaces } : item;
  }
  if (item.reason !== "signed-decision" && item.reason !== "unsigned-decision" || !isLive(item.record) || !item.record.premises?.length) return item;
  const env = premiseEnv(store);
  const why = evaluatePremises(item.record, env).filter((v) => !v.holds).map((v) => `${v.claim}: ${v.reason.replace(/^attestation expired (\S+).*$/, "due for another look since $1")}`);
  return why.length ? { ...item, reason: "stale-decision", stale: { why, ...stillRight(item.record, env) } } : item;
}
function notTheirs(store, ids) {
  const here = signerHere(store.paths.root);
  return here.may || !ids.some((id) => !isPrivateRecord(store, id)) ? null : here.why;
}
var signerName = (root) => {
  const here = signerHere(root);
  return here.may ? here.email : null;
};
function pendingSignoffs(store) {
  const decisions = store.allRecs("decisions");
  const told = new Map(store.told(decisions).map((d) => [d.id, d]));
  const asked = new Set(premiseEscalations(store.told(), premiseEnv(store)).flatMap((e) => e.decisionIds));
  const stale = decisions.filter((d) => asked.has(d.id)).flatMap((record) => {
    const reason = manageReason({ kind: "decision", record });
    const item = reason && withBeside(store, { kind: "decision", record, reason });
    return item?.stale ? [item] : [];
  });
  const isStale = new Set(stale.map((i) => i.record.id));
  const all = [...stale, ...signoffQueue({ constraints: store.allRecs("constraints"), decisions: decisions.filter((d) => !isLive(d) || !/^(?:superseded|rejected)$/.test(told.get(d.id).status)) }).filter((i) => !isStale.has(i.record.id))];
  const here = all.length ? signerHere(store.paths.root) : null;
  const queue = here && !here.may ? all.filter((i) => isPrivateRecord(store, i.record.id)) : all;
  const items = queue === all ? [] : all.filter((i) => isNeeded(i) && !queue.includes(i));
  return {
    ...here && !here.may && items.length ? { elsewhere: { items, who: here.who } } : {},
    needed: queue.filter(isNeeded),
    optional: queue.filter((i) => !isNeeded(i)),
    title: (i) => i.kind === "constraint" ? i.record.statement : told.get(i.record.id)?.title ?? i.record.title
  };
}
function find2(store, id) {
  if (id.startsWith("con_")) {
    const record = store.getRec("constraints", id);
    const twin = record && store.getPrivateRec("constraints", id) ? store.json.get("constraints", id) : void 0;
    return record ? { kind: "constraint", record, ...twin ? { twin } : {} } : null;
  }
  if (id.startsWith("dec_")) {
    const record = store.getRec("decisions", id);
    return record ? { kind: "decision", record } : null;
  }
  return null;
}
function itemFor(store, id) {
  const rec = find2(store, id);
  if (!rec) return { ok: false, reason: `${id} was not found` };
  const reason = manageReason(rec);
  return reason ? { ok: true, value: withBeside(store, { ...rec, reason }) } : { ok: false, reason: `${id} comes from an ADR file: change the file and import it again` };
}
function isPrivateRecord(store, id) {
  if (store.isPersonalId(id)) return true;
  if (store.unified || !store.getPrivateRec(id.startsWith("con_") ? "constraints" : "decisions", id)) return false;
  const rec = find2(store, id);
  return !rec || !twinFollows(rec);
}
function findMemory(store, about) {
  const words2 = [...new Set(about.toLowerCase().split(/[^\p{L}\p{N}_./-]+/u).filter((w) => w.length > 1))];
  const rows = [];
  const add = (rec) => {
    const reason = manageReason(rec);
    const text = rec.kind === "constraint" ? rec.record.statement : rec.record.title;
    const main = `${rec.record.id} ${text} ${rec.kind === "decision" ? rec.record.topic ?? "" : ""}`.toLowerCase();
    const rest = (rec.kind === "constraint" ? `${rec.record.rationale} ${rec.record.scope.join(" ")}` : `${rec.record.decision} ${rec.record.context} ${rec.record.related_files.join(" ")}`).toLowerCase();
    const score = words2.reduce((n, w) => n + (main.includes(w) ? 3 : rest.includes(w) ? 1 : 0), 0);
    if (!score) return;
    const closed = reason === "closed-rule" || reason === "closed-decision";
    rows.push({ id: rec.record.id, state: closed ? "closed" : `${rec.kind === "constraint" ? `${rec.record.severity} rule` : rec.record.status}, ${isHumanConfirmed(rec.record.provenance.source) ? "signed" : "not signed"}${isPrivateRecord(store, rec.record.id) ? ", private" : ""}`, text, score, closed });
  };
  for (const record of store.allRecs("constraints")) add({ kind: "constraint", record });
  for (const record of store.allRecs("decisions")) add({ kind: "decision", record });
  return rows.sort((a, b) => b.score - a.score || Number(a.closed) - Number(b.closed) || a.id.localeCompare(b.id)).map(({ id, state, text }) => ({ id, state, text }));
}
function dependents(store, item) {
  const files = (item.kind === "constraint" ? item.record.scope : item.record.related_files).filter((f) => !/[*?[\]{}]/.test(f)).slice(0, 5);
  try {
    return new Set(files.flatMap((f) => store.blastRadiusFiles(f).map((b) => b.file))).size;
  } catch {
    return 0;
  }
}
function openSignoff(store, root, opts = {}) {
  const { needed, optional, title } = pendingSignoffs(store);
  let item;
  if (opts.id) {
    const found = itemFor(store, opts.id);
    if (!found.ok) return found;
    item = found.value;
  } else {
    const next = [...needed, ...opts.optional ? optional : []].find((i) => !opts.skip?.includes(i.record.id));
    const found = next && itemFor(store, next.record.id);
    item = found?.ok ? found.value : next;
  }
  if (!item) return { ok: true, value: null };
  const theirs = notTheirs(store, [item.record.id]);
  if (theirs) return { ok: false, reason: `${theirs}, so ${item.record.id} stays as it is and waits for them` };
  const state = loadSignoff(root);
  const id = item.record.id;
  if (opts.revision) {
    const check = revised(item, opts.revision);
    if (!check.ok) return check;
  }
  const kept = state.open[id];
  const revision = opts.revision ? { ...kept?.revision, ...opts.revision } : kept && kept.hash === questionHash(item, kept.revision) ? kept.revision : void 0;
  const hash = questionHash(item, revision);
  state.open[id] = { hash, at: (/* @__PURE__ */ new Date()).toISOString(), ...revision ? { revision } : {} };
  saveSignoff(root, state);
  const remaining = needed.filter((i) => i.record.id !== id && !opts.skip?.includes(i.record.id)).length;
  return { ok: true, value: { item, hash, brief: signoffBrief(item, revision, { standing: title(item), dependents: dependents(store, item), remaining, stops: readConfig(hunchPaths(root)).firmness === "strict" }) } };
}
var homeOf = (store, rec) => store.getPrivateRec(rec.kind === "constraint" ? "constraints" : "decisions", rec.record.id) ? "private" : "public";
function put(store, rec, also = {}) {
  const home = homeOf(store, rec);
  const others = (also.beside ?? []).map((c) => {
    store.putWhereItLives("constraints", c);
    return homeOf(store, { kind: "constraint", record: c });
  });
  if (rec.kind === "constraint") {
    store.putWhereItLives("constraints", rec.record);
    if (also.twin) store.json.put("constraints", also.twin);
  } else {
    store.putWhereItLives("decisions", rec.record);
    if (also.closes) {
      if (home === "private") store.supersedePrivate(also.closes, rec.record);
      else store.supersede(also.closes, rec.record);
    }
    if (also.reopens) store.putWhereItLives("decisions", also.reopens);
  }
  return [home, ...others, ...also.twin && home === "private" ? ["public"] : []];
}
function finish(store, root, homes, message) {
  store.reindexIfMoved();
  const hunchDir = hunchPaths(root).hunch;
  if (homes.has("public") && !store.autoCommit && !inNextCommitMode(hunchDir)) refreshExistingGrounding(root, store);
  let pending = "";
  for (const home of homes) {
    const flushed = flushMemoryHome(store, hunchDir, home, message);
    if (home === "public" && flushed !== "committed" && flushed !== "pushed") pending = flushed === "held" ? heldNotice(hunchDir) : "it is saved in .hunch/ but not committed yet";
  }
  return pending;
}
function topicClash(store, d, home, leaving, successor) {
  const newer = successor && !leaving.has(successor) ? store.getRec("decisions", successor) : void 0;
  if (newer && isLive(newer)) return { ok: false, reason: `${newer.id} replaced ${d.id} and still stands: archive that one first` };
  const closes = d.supersedes && !leaving.has(d.supersedes) && store.decisionInStore(d.supersedes, home === "private") ? d.supersedes : void 0;
  const others = d.topic ? captureConflicts(store.isPersonal("decisions", d.id) ? store.personalRecs("decisions") : store.recsInHome("decisions", home), d.topic, d.id, closes ?? null).filter((o) => !leaving.has(o.id)) : [];
  return others.length ? { ok: false, reason: `${others.map((o) => o.id).join(", ")} already decides "${d.topic}": archive it first, or discard this one` } : { ok: true, value: closes };
}
function prepare(store, todo, now, spared = []) {
  const theirs = notTheirs(store, todo.flatMap((t) => [t.item.record.id, ...(t.item.replaces ?? []).map((c) => c.id)]));
  if (theirs) return { ok: false, reason: `${theirs}, so nothing was signed and it waits for them` };
  const leaving = new Set(todo.filter((t) => t.answer.verdict !== "apply").map((t) => t.item.record.id));
  const topics = /* @__PURE__ */ new Map();
  const out = [];
  const verdicts = new Map(todo.map((t) => [t.item.record.id, t.answer.verdict]));
  const settled = /* @__PURE__ */ new Set();
  for (const t of todo) {
    const beside2 = [];
    for (const old of t.item.replaces ?? []) {
      const own = verdicts.get(old.id);
      if (t.answer.verdict === "apply" && own === "apply") return { ok: false, reason: `${t.item.record.id} replaces ${old.id}: only one can stand` };
      if (own || spared.includes(old.id) || settled.has(old.id)) continue;
      settled.add(old.id);
      beside2.push(t.answer.verdict === "apply" ? retireRecord(old, now, { rationale: supersededNote(old, t.item.record.id, now) }) : { ...old, challenge: null });
    }
    const next = resolveVerdict(t.item, t.answer, t.revision, now);
    if (!next.ok) return next;
    let closes;
    if (next.value.kind === "decision" && t.item.kind === "decision" && isLive(next.value.record) && !isLive(t.item.record)) {
      const clash = topicClash(store, next.value.record, homeOf(store, next.value), leaving, t.item.record.superseded_by);
      if (!clash.ok) return clash;
      closes = clash.value;
      const topic = next.value.record.topic;
      const twin2 = topic ? topics.get(topic) : void 0;
      if (twin2) return { ok: false, reason: `${twin2} and ${t.item.record.id} both decide "${topic}": only one can stand` };
      if (topic) topics.set(topic, t.item.record.id);
    }
    let twin;
    if (t.item.kind === "constraint" && t.item.twin && twinFollows(t.item)) {
      const same = { kind: "constraint", record: t.item.twin };
      const both = resolveVerdict({ ...same, reason: manageReason(same) ?? t.item.reason }, t.answer, t.revision, now);
      if (!both.ok) return both;
      if (both.value.kind === "constraint") twin = both.value.record;
    }
    out.push({ ...t, next: next.value, ...closes ? { closes } : {}, ...twin ? { twin } : {}, ...beside2.length ? { beside: beside2 } : {} });
  }
  return { ok: true, value: out };
}
function carryOut(store, root, state, ready, message) {
  const homes = /* @__PURE__ */ new Set();
  const closed = /* @__PURE__ */ new Map();
  const name = signerName(root);
  for (const r of ready) {
    const was = r.closes ? store.getRec("decisions", r.closes) : void 0;
    if (was) closed.set(r.item.record.id, was);
    for (const home of signingAs(name, () => put(store, r.next, { closes: r.closes, twin: r.twin, beside: r.beside }))) homes.add(home);
    if (r.item.kind === "constraint" && r.item.record.challenge && r.answer.verdict === "apply") {
      const ctx = currentRunContext();
      try {
        appendRuleLog(root, { kind: "challenge_clear", at: (/* @__PURE__ */ new Date()).toISOString(), rule_id: r.item.record.id, reason: "kept at sign-off", session_id: ctx.session_id, run_id: ctx.run_id });
      } catch {
      }
    }
  }
  const pending = finish(store, root, homes, message);
  const lines2 = [];
  state.last = [];
  for (const r of ready) {
    const id = r.item.record.id;
    const stored = find2(store, id);
    const replaced = closed.get(id);
    delete state.open[id];
    state.last.push({
      id,
      before: r.item.record,
      after_hash: questionHash(stored),
      ...replaced ? { closed: replaced } : {},
      ...r.twin && r.item.twin ? { twin: r.item.twin } : {},
      ...r.beside ? { beside: r.beside.map((c) => ({ before: r.item.replaces.find((o) => o.id === c.id), after_hash: questionHash(find2(store, c.id)) })) } : {}
    });
    const ended = r.answer.verdict === "apply" && r.beside ? `. It replaces ${r.beside.map((c) => `${c.id} ("${c.statement}")`).join(", ")}` : "";
    const again = r.answer.verdict === "apply" && r.item.stale?.days ? `. Hunch asks again in about ${r.item.stale.days} days` : "";
    lines2.push(`${outcomeLine(stored, r.answer.verdict)}${replaced ? `. It replaces ${replaced.id}` : ""}${ended}${again}${r.twin ? ". The public copy too" : r.item.twin ? ". The public copy was not changed, because it says something else" : ""}`);
  }
  saveSignoff(root, state);
  return { lines: lines2, pending };
}
function settleSignoff(store, root, id, answer, askedHash) {
  const state = loadSignoff(root);
  const question = state.open[id];
  if (!question) return { ok: false, reason: `no open question about ${id}` };
  if (askedHash && askedHash !== question.hash) return { ok: false, reason: `${id} was redrafted while you were answering, so it has to be asked again` };
  const found = itemFor(store, id);
  if (!found.ok) return found;
  const item = found.value;
  if (questionHash(item, question.revision) !== question.hash) {
    delete state.open[id];
    saveSignoff(root, state);
    return { ok: false, reason: `${id} changed after the question was asked, so it has to be asked again` };
  }
  if (answer.verdict === "change") {
    if (question.revision) state.open[id] = { ...question, hash: "withdrawn" };
    else delete state.open[id];
    saveSignoff(root, state);
    return { ok: true, value: { id, changed: false, line: `${id} not applied: you want it changed`, ...answer.note ? { note: answer.note } : {} } };
  }
  const ready = prepare(store, [{ item, answer, revision: question.revision }], (/* @__PURE__ */ new Date()).toISOString());
  if (!ready.ok) return ready;
  const done = carryOut(store, root, state, ready.value, `hunch: ${answer.verdict === "apply" ? "confirm" : "remove"} ${id}`);
  return { ok: true, value: { id, changed: true, line: done.lines[0], detail: `${answer.verdict === "apply" && question.revision ? storedTerms(find2(store, id)) : ""}${done.pending ? ` Note: ${done.pending}.` : ""}` } };
}
function planTodo(store, steps) {
  const out = [];
  for (const step of steps) {
    const found = itemFor(store, step.id);
    if (!found.ok) return found;
    if (out.some((o) => o.item.record.id === step.id)) return { ok: false, reason: `${step.id} is in the plan twice` };
    out.push({ item: found.value, step });
  }
  return { ok: true, value: out };
}
var planned = ({ item, step }) => ({ item, answer: { verdict: step.verdict, ...step.note ? { note: step.note } : {} }, revision: step.revision });
function openPlan(store, root, steps, by = currentRunContext().session_id ?? String(process.pid)) {
  if (!steps.length) return { ok: false, reason: "a plan needs at least one step" };
  if (steps.length > PLAN_MAX) return { ok: false, reason: `a plan holds at most ${PLAN_MAX} steps, so that it can be read before it is answered` };
  const state = loadSignoff(root);
  const drafted = steps.map((s) => {
    const revision = s.verdict === "apply" ? state.open[s.id]?.revision : void 0;
    return { ...s, ...revision ? { revision } : {} };
  });
  const todo = planTodo(store, drafted);
  if (!todo.ok) return todo;
  const check = prepare(store, todo.value.map(planned), (/* @__PURE__ */ new Date()).toISOString());
  if (!check.ok) return check;
  const hash = planHash(todo.value);
  for (const [code, p] of Object.entries(state.plans)) if (p.by === by) delete state.plans[code];
  state.plans[askCode(hash)] = { hash, at: (/* @__PURE__ */ new Date()).toISOString(), steps: drafted, by };
  saveSignoff(root, state);
  return { ok: true, value: { hash, aloud: planAloud(todo.value), brief: planBrief(todo.value, readConfig(hunchPaths(root)).firmness === "strict") } };
}
function settlePlan(store, root, answer, askedHash) {
  const state = loadSignoff(root);
  const plan = state.plans[askCode(askedHash)];
  if (!plan || plan.hash !== askedHash) return { ok: false, reason: "the plan was rewritten since, so it has to be shown again" };
  delete state.plans[askCode(askedHash)];
  if (answer.verdict !== "apply") {
    saveSignoff(root, state);
    return { ok: true, value: { changed: false, lines: [answer.verdict === "change" ? "the plan was not applied: you want it changed" : "the plan was dropped"], detail: "", ...answer.note ? { note: answer.note } : {} } };
  }
  const todo = planTodo(store, plan.steps);
  if (!todo.ok) return todo;
  if (planHash(todo.value) !== plan.hash) {
    saveSignoff(root, state);
    return { ok: false, reason: "a record in the plan changed after it was shown, so it has to be shown again" };
  }
  const stray = answer.except.filter((id) => !plan.steps.some((s) => s.id === id));
  if (stray.length) return { ok: false, reason: `${stray.join(", ")} is not in the plan` };
  const rest = todo.value.filter((t) => !answer.except.includes(t.item.record.id));
  if (!rest.length) return { ok: false, reason: "that leaves nothing in the plan" };
  const ready = prepare(store, rest.map(planned), (/* @__PURE__ */ new Date()).toISOString(), answer.except);
  if (!ready.ok) return ready;
  const done = carryOut(store, root, state, ready.value, `hunch: sign-off of ${rest.length} record(s)

${rest.map((t) => `${t.step.verdict} ${t.item.record.id}`).join("\n")}`);
  return { ok: true, value: { changed: true, lines: done.lines, detail: done.pending ? ` Note: ${done.pending}.` : "" } };
}
function settleSpoken(store, root, plan, verbs, said) {
  const state = loadSignoff(root);
  const drop = () => {
    delete state.plans[askCode(plan.hash)];
  };
  const no = (reason) => reportPlan({ ok: false, reason });
  const todo = planTodo(store, plan.steps);
  if (!todo.ok) return no(todo.reason);
  if (planHash(todo.value) !== plan.hash) {
    drop();
    saveSignoff(root, state);
    return no("a record in the plan changed after it was shown, so it has to be shown again");
  }
  const now = [];
  const firm = [];
  const left = [];
  for (const [n, { item, step }] of todo.value.entries()) {
    const verb = verbs.get(n + 1);
    const meant = verb ? spokenVerdict(verb, item, step.verdict, step.revision) : { ok: true, value: null };
    if (!meant.ok) return no(meant.reason);
    if (!meant.value) {
      left.push(item.record.id);
      continue;
    }
    if (touchesBlocking(item, step.revision)) {
      firm.push({ id: step.id, verdict: meant.value, ...step.note && meant.value === step.verdict ? { note: step.note } : {} });
      continue;
    }
    const note = meant.value === "apply" ? void 0 : [step.note, `"${said}"`].filter(Boolean).join(" - ");
    now.push({ item, answer: { verdict: meant.value, said, ...note ? { note } : {} }, ...meant.value === "apply" && step.revision ? { revision: step.revision } : {} });
  }
  const ready = prepare(store, now, (/* @__PURE__ */ new Date()).toISOString(), [...left, ...firm.map((s) => s.id)]);
  if (!ready.ok) return no(ready.reason);
  drop();
  const done = now.length ? carryOut(store, root, state, ready.value, `hunch: sign-off of ${now.length} record(s)

${now.map((t) => `${t.answer.verdict} ${t.item.record.id}`).join("\n")}`) : { lines: [], pending: "" };
  if (!now.length) saveSignoff(root, state);
  const lines2 = [...done.lines, ...left.length ? [`left as ${left.length === 1 ? "it was" : "they were"}: ${left.join(", ")}`] : []];
  const detail = done.pending ? `Note: ${done.pending}.` : "";
  const settled = lines2.length ? `Hunch ${now.length ? "recorded" : "changed nothing"}:
${lines2.map((l) => `- ${l}`).join("\n")}${detail ? `
${detail}` : ""}` : "";
  const undo = now.length ? '\nSay "undo sign-off", or "undo that" right away, to take it back.' : "";
  if (!firm.length) return { context: `Hunch plan: ${settled || "nothing changed"}
Say so in a line or two and name the records by id, then go back to what the user was doing.`, notice: `${settled}${undo}` };
  const again = openPlan(store, root, firm, plan.by);
  if (!again.ok) return { context: `Hunch plan: ${settled}
The blocking part could not be asked: ${again.reason}. Tell the user.`, notice: `${settled}${undo}
Hunch: not asked, ${again.reason}.` };
  return {
    context: `Hunch plan: ${settled || "nothing recorded yet"}
Blocking rules need one clear confirmation, so they are NOT recorded:
${again.value.brief}
Read this back: ${again.value.aloud}
Then ask with a menu whose question contains "plan (${askCode(again.value.hash)})" and whose options are exactly Apply, Change. Without a menu, end your message with exactly: ${planLine(again.value.hash)}`,
    notice: `${settled}${undo}${settled ? "\n" : ""}Hunch: ${firm.length === 1 ? "a blocking rule still needs" : `${firm.length} blocking rules still need`} one tap, or the word apply.`
  };
}
function settleSpokenOne(store, root, id, verb, said) {
  const question = loadSignoff(root).open[id];
  const found = itemFor(store, id);
  if (!found.ok) return report(found);
  if (touchesBlocking(found.value, question.revision)) {
    return {
      context: `Hunch sign-off: nothing was recorded. ${id} is about blocking, so everyday words aren't enough. Ask with a menu whose question contains "${id} (${askCode(question.hash)})" and whose options are exactly Apply, Discard, Change, Archive. Without a menu, end with its question line again.`,
      notice: `Hunch: ${id} is a blocking rule, so it needs one tap or the exact word: apply, discard, change or archive.`
    };
  }
  const meant = spokenVerdict(verb, found.value, "apply", question.revision);
  if (!meant.ok) return report(meant);
  if (!meant.value) return { context: `Hunch sign-off: ${id} was left as it was. Nothing was written.`, notice: `Hunch: ${id} was left as it was.` };
  return report(settleSignoff(store, root, id, { verdict: meant.value, said, ...meant.value === "apply" ? {} : { note: `"${said}"` } }, question.hash));
}
function undoSignoff(store, root) {
  const state = loadSignoff(root);
  const last = state.last;
  if (!last?.length) return { ok: false, reason: "there is no sign-off to undo" };
  const ids = last.map((e) => e.id);
  const theirs = notTheirs(store, ids);
  if (theirs) return { ok: false, reason: theirs };
  const back = [];
  for (const entry of last) {
    const current = find2(store, entry.id);
    if (!current || questionHash(current) !== entry.after_hash) return { ok: false, reason: `${entry.id} changed since, so ${ids.length > 1 ? "nothing was undone" : "it was left alone"}` };
    const moved = entry.beside?.find((b) => {
      const now = find2(store, b.before.id);
      return !now || questionHash(now) !== b.after_hash;
    });
    if (moved) return { ok: false, reason: `${moved.before.id} changed since, so ${ids.length > 1 ? "nothing was undone" : "it was left alone"}` };
    const before = current.kind === "constraint" ? { kind: "constraint", record: entry.before } : { kind: "decision", record: entry.before };
    if (before.kind === "decision" && isLive(before.record) && current.kind === "decision" && !isLive(current.record)) {
      const clash = topicClash(store, before.record, homeOf(store, before), new Set(ids));
      if (!clash.ok) return clash;
    }
    back.push({ rec: before, ...entry.closed ? { reopens: entry.closed } : {}, ...entry.twin ? { twin: entry.twin } : {}, ...entry.beside ? { beside: entry.beside.map((b) => b.before) } : {} });
  }
  const homes = signingAs(signerName(root), () => new Set(back.flatMap((b) => put(store, b.rec, { reopens: b.reopens, twin: b.twin, beside: b.beside }))));
  finish(store, root, homes, ids.length === 1 ? `hunch: restore ${ids[0]}` : `hunch: undo sign-off of ${ids.length} record(s)`);
  delete state.last;
  saveSignoff(root, state);
  return { ok: true, value: { id: ids[0], changed: true, line: `${ids.join(", ")} ${ids.length === 1 ? "is back as it was" : "are back as they were"} before you answered` } };
}
var report = (r, undone = false) => {
  if (!r.ok) return { context: `Hunch sign-off: NOT recorded. ${r.reason}. Tell the user, and ask again if they want to.`, notice: `Hunch: not recorded. ${r.reason}.` };
  if (!r.value.changed) {
    return {
      context: `Hunch sign-off: ${r.value.line}.${r.value.note ? ` Their words: "${r.value.note}".` : " Ask what should change."} Redraft it with hunch_signoff(action:"revise", id:"${r.value.id}", revision:{\u2026}), show them the new version and ask again. Nothing is written until they say apply.`,
      notice: `Hunch: ${r.value.line}. Nothing was written.`
    };
  }
  return {
    context: `Hunch sign-off: recorded, ${r.value.line}.${r.value.detail ?? ""} Say so in one line, then go on with hunch_signoff(action:"next") if the user is in a sign-off session, or back to their work if not.`,
    notice: `Hunch: ${r.value.line}.${r.value.detail ?? ""}${undone ? "" : ' Say "undo sign-off" to take it back.'}`
  };
};
var reportPlan = (r) => {
  if (!r.ok) return { context: `Hunch plan: NOT recorded. ${r.reason}. Nothing was changed. Tell the user, and lay out a new plan if they want one.`, notice: `Hunch: not recorded. ${r.reason}.` };
  const { lines: lines2, changed, note, detail } = r.value;
  if (!changed) return { context: `Hunch plan: ${lines2[0]}.${note ? ` Their words: "${note}". Write a new plan with that and show it.` : " Ask what should be different."} Nothing was written.`, notice: `Hunch: ${lines2[0]}. Nothing was written.` };
  return {
    context: `Hunch plan: recorded.
${lines2.map((l) => `- ${l}`).join("\n")}
${detail.trim()}${detail ? " " : ""}Say so in a line or two, then go back to what the user was doing.`,
    notice: `Hunch recorded:
${lines2.map((l) => `- ${l}`).join("\n")}${detail ? `
${detail.trim()}` : ""}
Say "undo sign-off" to take all of it back.`
  };
};
var VERDICT_FIRST = /^\W*(?:yes[, ]+)?(?:(?:apply|approve|discard|reject|archive|retire|keep|drop)\b|(?:תשאירי?|תמחקי?|תאשרי?)(?![א-ת]))/i;
function unanswered(root, state, said, last) {
  const asked = askedAtEnd(last);
  if (!asked) return null;
  const hash = asked.id ? state.open[asked.id]?.hash : state.plans[asked.code]?.hash;
  const answered = !!(parseAnswer(said) ?? parsePlanAnswer(said) ?? (asked.id ? parseSpoken(said, 1, true) : parseSpoken(said, PLAN_MAX)));
  const meant = answered ? "sure" : maybeMeantAsAnswer(said);
  if (!meant) return null;
  if (meant === "maybe") {
    if (state.told?.includes(asked.line)) return null;
    saveSignoff(root, { ...state, told: [...state.told ?? [], asked.line] });
  }
  const show = asked.id ? `hunch_signoff(action:"show", id:"${asked.id}")` : "a new plan";
  if (!hash || askCode(hash) !== asked.code) {
    return {
      context: `Hunch sign-off: nothing was recorded. The question your last message ended with is no longer open: it was answered, changed, or is older than 12 hours. If the user's reply was an answer to it, tell them so and ask again with ${show}. Never take the reply as a yes yourself.`,
      notice: answered ? "Hunch: nothing was recorded, because that question is no longer open. Your assistant can ask it again." : ""
    };
  }
  return {
    context: `Hunch sign-off: nothing was recorded. Your last message ended with a sign-off question, and the user's reply is not an answer Hunch can read. If it was meant as one, tell them in a line that it didn't count, ask what they mean, and end that message with: ${asked.line}
Never take the reply as a yes yourself. If they went on with something else, don't mention this.`,
    notice: ""
  };
}
function answerFromPrompt(openStore, root, prompt, lastAssistantText, hasTranscript = true) {
  if (!signoffUsed(root)) return null;
  const state = loadSignoff(root);
  const said = prompt ? stripForUndo(prompt) : "";
  let text;
  const last = () => text ??= lastAssistantText();
  if (UNDO_RE.test(said)) return state.last ? report(undoSignoff(openStore(), root), true) : null;
  if (hasTranscript && state.last?.length && SPOKEN_UNDO.test(said) && idsIn(last()).some((id) => state.last.some((e) => e.id === id))) return report(undoSignoff(openStore(), root), true);
  if (!said) return null;
  const open = Object.keys(state.open);
  if (Object.keys(state.plans).length) {
    const reply = parsePlanAnswer(said);
    const plan = hasTranscript ? Object.values(state.plans).find((p) => endsWithPlan(last(), p.hash)) : reply?.code ? state.plans[reply.code] : void 0;
    if (plan && reply && (!reply.code || reply.code === askCode(plan.hash))) return reportPlan(settlePlan(openStore(), root, reply, plan.hash));
    const spoken2 = plan && hasTranscript ? parseSpoken(said, plan.steps.length) : null;
    if (spoken2) return settleSpoken(openStore(), root, plan, spoken2, said);
    if (plan && hasTranscript && VERDICT_FIRST.test(said)) return { context: "Hunch plan: nothing was recorded, because the reply says more than apply. Ask what they mean, or write a new plan with their changes.", notice: 'Hunch: nothing was recorded. To answer, say apply, "keep the first, drop the second", or change: what should be different.' };
  }
  const answer = open.length ? answerInPrompt(prompt) : null;
  const nothing = (context, notice) => ({ context: `Hunch sign-off: nothing was recorded. ${context}`, notice: `Hunch: nothing was recorded. ${notice}` });
  if (!hasTranscript) {
    if (answer?.id) return open.includes(answer.id) ? report(settleSignoff(openStore(), root, answer.id, answer)) : null;
    return answer && answer.verdict !== "change" && !answer.note ? { context: `Hunch sign-off: the user said "${answer.verdict}" and nothing was recorded, because this client doesn't show Hunch what it answers. If they meant a sign-off, ask them to name the record: "${answer.verdict} ${open[0]}". Otherwise ignore this.`, notice: "" } : null;
  }
  const asked = open.find((id) => endsWithAsk(last(), id, state.open[id].hash));
  if (asked && answer && (!answer.id || answer.id === asked)) return report(settleSignoff(openStore(), root, asked, answer));
  const spoken = asked && !answer ? parseSpoken(said, 1, true)?.get(1) : void 0;
  if (asked && spoken) return settleSpokenOne(openStore(), root, asked, spoken, said);
  if (asked && !answer && VERDICT_FIRST.test(said)) return nothing(`The user's reply about ${asked} starts with a verdict but says more, so it isn't a clear answer. Ask what they mean.`, `To answer, send just one word: apply, discard, change or archive.`);
  if (answer?.id && open.includes(answer.id)) return nothing(`The user answered about ${answer.id}, but your last message didn't end with its current question. Show it with hunch_signoff(action:"show", id:"${answer.id}") and ask again.`, `${answer.id} has to be shown first.`);
  const named = idsIn(last()).filter((id) => open.includes(id));
  if (!named.length || !answer || answer.verdict === "change" || answer.note) return unanswered(root, state, said, last());
  return {
    context: `Hunch sign-off: the user said "${answer.verdict}" and nothing was recorded. If they meant ${named.join(" or ")}, end your message with the exact question line for one record, for example "${askLine(named[0], state.open[named[0]].hash)}". Otherwise ignore this.`,
    notice: ""
  };
}
function answersFromMenu(openStore, root, picks) {
  const replies = [];
  for (const pick of picks) {
    const state = loadSignoff(root);
    const plan = Object.values(state.plans).find((p) => pick.question.includes(`plan (${askCode(p.hash)})`));
    if (plan && pick.options.map((o) => o.trim().toLowerCase()).sort().join() === "apply,change") {
      const reply = parsePlanAnswer(pick.answer);
      if (reply) {
        replies.push(reportPlan(settlePlan(openStore(), root, reply, plan.hash)));
        continue;
      }
    }
    const named = idsIn(pick.question);
    const id = named.length === 1 ? named[0] : "";
    const question = state.open[id];
    const answer = parseAnswer(pick.answer);
    const options = pick.options.map((o) => o.trim().toLowerCase()).sort().join();
    if (!question || options !== [...VERDICTS].sort().join() || !answer || answer.id && answer.id !== id) continue;
    if (!pick.question.includes(`(${askCode(question.hash)})`)) {
      replies.push(report({ ok: false, reason: `${id} was redrafted since this menu was written` }));
      continue;
    }
    replies.push(report(settleSignoff(openStore(), root, id, answer)));
  }
  return replies.length ? { context: replies.map((r) => r.context).join("\n"), notice: replies.map((r) => r.notice).filter(Boolean).join("\n") } : null;
}

export {
  isInside,
  gitRun,
  programFiles,
  worktreeTops,
  installPostCommitHook,
  installPreCommitHook,
  installPostMergeHook,
  installPostCheckoutHook,
  hookReport,
  preCommitFoldMissing,
  strictGuardSoftened,
  hookStatus,
  planHookRemoval,
  machineHooksDir,
  machineHooksLine,
  hookInvocationLines,
  formatHookInstall,
  sharedHooksNote,
  refreshGitHooks,
  memoryFits,
  claimMemory,
  noteChat,
  chatFor,
  lastChat,
  dropChat,
  forgetChat,
  talkEndedUnsaved,
  saveNudge,
  suggestCommitStyle,
  styleSetting,
  pinSharedRemote,
  sharedRemoteFor,
  flushMemoryHome,
  flushMemoryHomes,
  flushCapture,
  flushStateWrite,
  recordHeldCaptures,
  reconcileHeldCaptures,
  inNextCommitMode,
  stowWaiting,
  foldsMemory,
  commitsSomething,
  foldHeldCaptures,
  holdsOnDefaultBranch,
  publicBranchHold,
  heldNotice,
  defaultBranchCommitsAllowed,
  evaluatePremises,
  premiseEscalations,
  retireRecord,
  displayState,
  challengeRule,
  replacedRules,
  clearChallenge,
  replaceRule,
  displayId,
  finishReplaceHint,
  pendingReplaces,
  ruleView,
  ruleDetail,
  appendRuleLog,
  currentRunContext,
  onlyExclusions,
  scopeProblem,
  patternProblem,
  splitGlobs,
  dependencyNote,
  missingScopeNote,
  parseSynth,
  READY_MIN_GROUNDED,
  isReviewDraft,
  isReady,
  partitionReview,
  VERDICTS,
  isNeeded,
  askCode,
  askLine,
  parseAnswer,
  planLine,
  signerHere,
  notTheirs,
  signerName,
  pendingSignoffs,
  isPrivateRecord,
  findMemory,
  openSignoff,
  settleSignoff,
  openPlan,
  undoSignoff,
  answerFromPrompt,
  answersFromMenu
};
