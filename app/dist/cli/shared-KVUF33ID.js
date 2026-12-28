import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  renewClaudeHooks,
  syncCommit
} from "./shared-PPUY3WLT.js";
import {
  answeredAbove,
  many,
  toSign
} from "./shared-DKJBVZ5F.js";
import {
  moveCameBack,
  refreshGroundingAfterMove
} from "./shared-FQ3OTNTD.js";
import {
  notEnglish
} from "./shared-5DJM2IQG.js";
import {
  cloneHooksLine
} from "./shared-NSP7UFHP.js";
import {
  collisionText,
  computeDrift,
  followAdrs
} from "./shared-FLCCQ3LE.js";
import {
  refreshExportsAfterMove,
  refreshHlds,
  refreshMadrCorpus
} from "./shared-J435OLVR.js";
import {
  moveDraftsToOverlay
} from "./shared-LXRGFP7Q.js";
import {
  DRIFT_PLAIN,
  mendLeftConflicts,
  mergeRecordsById
} from "./shared-WFQ7OBE5.js";
import {
  EXIT_PERSON_REQUIRED,
  catchUpMoves,
  fail,
  overlayAnchor,
  parseSamples,
  readOverlaySetupLocal,
  requirePerson,
  runRepair,
  storeFor
} from "./shared-D5TVFYXA.js";
import {
  hooksWaitForLines,
  memoryStranded,
  refreshLocalIndex
} from "./shared-IXJZYLEF.js";
import {
  clearTrackedStore,
  openTeamStore
} from "./shared-ASKKHYNL.js";
import {
  commitMoves
} from "./shared-MAG6M62W.js";
import {
  replacedHistoryNote
} from "./shared-B3HB2GBZ.js";
import {
  claimMemory,
  flushMemoryHomes,
  formatHookInstall,
  heldNotice,
  holdsOnDefaultBranch,
  inNextCommitMode,
  installPostCheckoutHook,
  installPostCommitHook,
  installPostMergeHook,
  machineHooksLine,
  memoryFits,
  pendingSignoffs,
  reconcileHeldCaptures,
  recordHeldCaptures,
  refreshGitHooks,
  sharedRemoteFor,
  stowWaiting
} from "./shared-DKJH5257.js";
import {
  assistantNeeds,
  hooksToRenew
} from "./shared-VBI4RFF3.js";
import {
  ELSEWHERE,
  boundedTeamGitEnv,
  cloneValidatedTeamOverlay,
  ensureSharedOverlayPointer,
  explicitTeamRemoteContract,
  installMergeDriver,
  isImportedAdrDecision,
  isTeamStoreTrusted,
  memoryElsewhere,
  migrateCommand,
  readTeamConfig,
  refreshCommittableGrounding,
  refreshExistingGrounding,
  regenerateGrounding,
  resolveInvocation,
  safeGitUrl,
  safeTeamRef,
  settleFindings,
  settleWithNextCommit,
  settledLine,
  teamRemoteContract,
  teamTrustFile,
  trustTeamStore,
  writeTeamConfig
} from "./shared-V35NNO2Y.js";
import {
  movePolicyArtifactsToPrivate
} from "./shared-ZD627AQI.js";
import {
  HunchStore,
  PRIVATE_IN_TEAM,
  ensureRepoId,
  repoProfileFile,
  writeRepoProfileOrWarn
} from "./shared-W2V2XMCD.js";
import {
  JsonStore
} from "./shared-DE3B3LZT.js";
import {
  GIT_ASK_TIMEOUT_MS,
  HUNCH_MEMORY_DIRS,
  branchHasHunch,
  describeGitignoreUpgrade,
  ensureGitignore,
  ignoreHunchMemory,
  publishHunchMemory,
  upgradeManagedGitignore
} from "./shared-Y6B7FAW5.js";
import {
  KEPT_KINDS,
  KeptRecords,
  aboutAny,
  commonDir,
  git,
  headOf,
  learnRewrites,
  madeTogether,
  personalDir,
  recordFiles,
  recordedPatchId,
  sameCommit,
  settleLandings,
  standingReverts,
  undoneHere,
  workingPrivately
} from "./shared-SBNEF27G.js";
import {
  boundedSpawnSync,
  branchesContaining,
  canonicalRemoteUrl,
  checkoutCommonDir,
  commitAndPushHunch,
  commitPatchIds,
  configNeeds,
  currentBranch,
  describePullFailure,
  foreignRepoEnv,
  gitTrackedPaths,
  gitUntrackCached,
  hasRemote,
  headSha,
  hooksDir,
  isCompleteRepo,
  isGitRepo,
  isGitRepoRoot,
  isLinkedWorktree,
  isolatedHeadSha,
  memoryPolicy,
  ownCommits,
  pullHunchStatus,
  pullHunchStatusDetailed,
  rangeCommits,
  readConfig,
  repositoryUsesRemote,
  revExists,
  revParse,
  sameGitPublication,
  sameRemoteUrl,
  savingStopped,
  separateGitDirCandidate,
  separateGitDirLink,
  syncExistingHunch,
  unpushedMemory,
  writeConfig
} from "./shared-HWYFA3VJ.js";
import {
  ENTITY_KINDS,
  cannotWriteIn,
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  decisionId
} from "./shared-XYNG3PFX.js";
import {
  carriedByPlugin
} from "./shared-KAUWAZWF.js";
import {
  isParserLoadError
} from "./shared-TOJPP3YW.js";
import {
  isLive,
  topicCollisions
} from "./shared-QBC67WMA.js";
import {
  findRoot,
  hunchPaths,
  hunchPathsForDir,
  realpathNorm,
  toPosixTarget
} from "./shared-RMPEXU5T.js";

// src/cli/syncCommands.ts
import { chmodSync, existsSync as existsSync3, lstatSync, readFileSync as readFileSync2, readdirSync as readdirSync2, readlinkSync, mkdirSync as mkdirSync2, mkdtempSync, rmSync, rmdirSync, symlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join as join4, relative as relative2, dirname as dirname2, basename as basename2, resolve as resolve2, isAbsolute } from "node:path";
import { tmpdir } from "node:os";

// src/cli/putInOrder.ts
import { basename, relative } from "node:path";

// src/extractors/revertedAway.ts
import { existsSync } from "node:fs";
import { join } from "node:path";
var RECORD = new RegExp(`^\\.hunch/(${KEPT_KINDS.join("|")})/([^/]+)\\.json$`);
var RECENT_MS = 30 * 864e5;
var nameOf = (r) => String(r.title ?? r.statement ?? r.text ?? "").replace(/\s+/g, " ").slice(0, 100);
function bringBackReverted(store, root) {
  const back = [], name = [];
  const head = headOf(root);
  if (!head.sha || !head.branch || store.unified || store.workingPrivately) return { back, name };
  const seen = /* @__PURE__ */ new Set();
  let decisions = null;
  for (const r of standingReverts(root)) {
    const gone = r.files.filter((f) => RECORD.test(f) && !seen.has(f) && !existsSync(join(root, f)));
    if (!gone.length) continue;
    const code = r.files.filter((f) => !f.startsWith(".hunch/"));
    const last = /* @__PURE__ */ new Map();
    for (const row of git(["--literal-pathspecs", "log", "--diff-filter=D", "--no-renames", "-m", "--first-parent", "--relative", "--name-only", "--format=%x1e%H", `${r.by}^..HEAD`, "--", ...gone], root).split("")) {
      const [sha = "", ...files2] = row.split("\n").filter(Boolean);
      for (const f of files2) if (!last.has(f)) last.set(f, sha);
    }
    let version = 0;
    for (const file2 of gone) {
      seen.add(file2);
      const [, kind, id] = RECORD.exec(file2);
      if (last.get(file2) !== r.by || store.getRec(kind, id)) continue;
      const text = git(["show", `${r.by}^:./${file2}`], root);
      let rec;
      try {
        rec = JSON.parse(text);
      } catch {
        continue;
      }
      if (typeof rec.commit === "string" && [...undoneHere(root).keys()].some((sha) => sameCommit(sha, rec.commit))) continue;
      const about = recordFiles(rec), label = `${id} "${nameOf(rec)}"`;
      if (about.length && !aboutAny(about, code)) {
        decisions ??= store.recs("decisions");
        if (decisions.some((d) => d.supersedes === id || kind === "decisions" && isLive(rec) && !!rec.topic && d.topic === rec.topic && isLive(d))) continue;
        version ||= versionAt(r.by, root);
        if (store.json.adoptKept({ path: `${kind}/${id}.json`, branch: head.branch, at: head.sha, made: Date.now(), version, text })) {
          back.push(label);
          continue;
        }
      }
      const rule = kind === "constraints" && rec.status !== "retired";
      if ((rule || !about.length) && Date.now() - Date.parse(r.at) < RECENT_MS) name.push(`${label}: git checkout ${r.by.slice(0, 7)}^ -- ${file2}`);
    }
  }
  return { back, name };
}
function versionAt(revert, root) {
  try {
    return Number(JSON.parse(git(["show", `${revert}^:./.hunch/manifest.json`], root)).schema_version) || 1;
  } catch {
    return 1;
  }
}

// src/integrations/lostEnglish.ts
import { execFileSync } from "node:child_process";
var words = (r) => JSON.stringify("statement" in r ? [r.statement] : [r.title, r.decision ?? ""]);
function git2(dir, args) {
  try {
    return execFileSync("git", ["-C", dir, "-c", "core.quotePath=false", ...args], { encoding: "utf8", env: foreignRepoEnv(process.env), stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024, timeout: 15e3 });
  } catch {
    return "";
  }
}
function bringBackEnglish(store, publicHunchDir) {
  const done = { count: 0, homes: /* @__PURE__ */ new Set() };
  for (const [home, dir] of [["public", publicHunchDir], ["private", store.privateDir]]) {
    if (!dir) continue;
    const records = ["decisions", "constraints"].flatMap((kind) => store.recsInHome(kind, home).map((r) => ({ kind, r })));
    if (!records.some(({ r }) => r.english || notEnglish("statement" in r ? r.statement : `${r.title}. ${r.decision}`))) continue;
    const without = new Map(records.filter(({ r }) => !r.english).map((x) => [`${x.kind}/${x.r.id}.json`, x]));
    if (!without.size) continue;
    for (const line of git2(dir, ["log", "--no-renames", "--raw", "--no-abbrev", "--relative", "--format=", "-S", '"english":', "HEAD", "--", "decisions", "constraints"]).split("\n")) {
      const [, before, after, path] = /^:\d+ \d+ (\w+) (\w+) \w+\t(.+)$/.exec(line) ?? [];
      const lost = path ? without.get(path) : void 0;
      if (!lost) continue;
      for (const oid of [after, before]) {
        if (/^0+$/.test(oid)) continue;
        try {
          const old = JSON.parse(git2(dir, ["cat-file", "blob", oid]));
          if (typeof old.english !== "string" || !old.english.trim() || words(old) !== words(lost.r)) continue;
          store.putWhereItLives(lost.kind, { ...lost.r, english: old.english });
          without.delete(path);
          done.count++;
          done.homes.add(home);
          break;
        } catch {
        }
      }
    }
  }
  return done;
}

// src/synthesis/catchup.ts
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join as join2 } from "node:path";
var MAX_CATCH_UP = 10;
var SETTLE_MS = 10 * 6e4;
var KEEP = 400;
var file = (root) => join2(root, ".hunch-cache", "captured-commits.json");
function read(root) {
  try {
    const list = JSON.parse(readFileSync(file(root), "utf8"));
    return Array.isArray(list) ? list.filter((x) => typeof x === "string") : null;
  } catch {
    return null;
  }
}
function markCaptured(root, shas) {
  try {
    const all = [.../* @__PURE__ */ new Set([...read(root) ?? ownCommits(root).map((c) => c.sha), ...shas])];
    mkdirSync(dirname(file(root)), { recursive: true });
    writeFileAtomic(file(root), JSON.stringify(all.slice(-KEEP)) + "\n");
  } catch {
  }
}
function missedCommits(root, now = Date.now()) {
  const seen = read(root);
  if (!seen) return [];
  const known = new Set(seen);
  const own = ownCommits(root);
  const replaced = new Set(own.flatMap((c) => c.amended ?? []));
  return own.filter((c) => !known.has(c.sha) && !replaced.has(c.sha) && now - c.at > SETTLE_MS).slice(0, MAX_CATCH_UP).filter((c) => branchesContaining(c.sha, root).length > 0).reverse();
}

// src/cli/putInOrder.ts
async function putInOrder(store, root, { pulled, why = "" }, followMoves) {
  const did = [], failed = [], notes = [];
  const attempt = async (what, step) => {
    try {
      await step();
    } catch (e) {
      failed.push(`${what}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    }
  };
  const paths = hunchPaths(root);
  if (cannotWriteIn(paths.hunch)) return `\u{1F9E0} hunch sync in ${basename(root)}

  \u26A0 Nothing can be written in this folder, so nothing was put in order. What is remembered can still be read.`;
  const stopped = !!savingStopped(paths);
  const alone = store.workingPrivately || stopped, git3 = isGitRepo(root), homes = /* @__PURE__ */ new Set();
  const theirs = store.mode === "private" ? "your private memory's repository" : "your team";
  if (pulled === "updated") did.push(store.mode === "private" ? "Got what you saved on another computer" : "Got your team's latest memory");
  if (git3 && !alone) await attempt("Your latest commits", async () => {
    const missed = missedCommits(root);
    let saved = 0;
    for (const c of missed) {
      const r = await syncCommit(store, root, c.sha, { private: store.unified, localOnly: true, from: { branch: c.branch } });
      if (r.status === "written") {
        saved++;
        homes.add(r.home === "private" ? "private" : "public");
      }
    }
    if (missed.length) markCaptured(root, missed.map((c) => c.sha));
    if (saved) did.push(`Added ${many(saved, "commit")} that ${saved === 1 ? "was" : "were"} not in the memory yet`);
  });
  if (git3) await attempt("Git hooks", () => {
    if (!carriedByPlugin() && cloneHooksLine(root, () => store)) {
      did.push("Added Hunch's Git hooks to this copy: what is saved here goes along with your commits");
      return;
    }
    if (isLinkedWorktree(root) || carriedByPlugin()) return;
    const fixed = refreshGitHooks(root, resolveInvocation().shell);
    if (fixed.length) did.push(`Brought Hunch's Git hooks up to date: ${fixed.join(", ")}`);
  });
  await attempt("Claude Code's hooks", () => {
    const changed = renewClaudeHooks(root);
    if (changed.length) did.push(`Fitted Hunch's hooks to your version of Claude Code: ${changed.join(", ")}`);
  });
  if (!stopped) await attempt("Records with two versions in them", () => {
    const { mended, homes: touched } = mendLeftConflicts(store);
    for (const home of touched) homes.add(home);
    if (mended.length) did.push(`Put ${many(mended.length, "record")} together that a Git merge had left with two versions in it: ${listed(mended)}`);
  });
  if (git3 && !alone) await attempt("English lines", () => {
    const back = bringBackEnglish(store, paths.hunch);
    for (const home of back.homes) homes.add(home);
    if (back.count) did.push(`Brought back the English line of ${many(back.count, "record")}, which an older Hunch had dropped`);
  });
  let cameBack = null;
  if (!stopped) await attempt("Records an older branch brought back", () => {
    const back = moveCameBack(store, root);
    if (back?.did) {
      did.push(back.did);
      homes.add("private");
    }
    cameBack = back?.needs ?? null;
  });
  if (git3 && !alone) await attempt("Records a revert took along", () => {
    const { back, name } = bringBackReverted(store, root);
    if (back.length) did.push(`Brought back ${many(back.length, "record")} a revert deleted along the way: ${listed(back)}`);
    if (name.length) notes.push(`A revert also deleted ${listed(name)}. If it still holds, that command brings it back`);
  });
  if (git3 && !alone) await attempt("Moved files", () => {
    const moved = followMoves();
    for (const home of moved.homes) homes.add(home);
    if (moved.count) did.push(`Corrected ${many(moved.count, "file name")} after a move`);
  });
  if (git3 && !alone) await attempt("Findings", () => {
    const { settled, homes: touched } = settleFindings(store, root);
    for (const home of touched) homes.add(home);
    did.push(...settled.map(settledLine));
  });
  if (!alone) await attempt("Imported decision documents", () => {
    const followed = followAdrs(store, root);
    for (const home of followed.homes) homes.add(home);
    did.push(...followed.did);
  });
  await attempt("The search index", () => {
    try {
      if (refreshLocalIndex(store, root, { force: true })) return;
    } catch (e) {
      if (!isParserLoadError(e)) throw e;
    }
    store.reindexIfMoved();
  });
  if (!stopped) await attempt("Generated documents", () => {
    const refreshed = refreshExistingGrounding(root, store, { asked: "text" });
    if (refreshed.length) did.push(`Updated ${refreshed.join(", ")}${inNextCommitMode(paths.hunch) ? " for you to commit" : ""}`);
    const adr = refreshMadrCorpus(store.json.loadAll("decisions"), root, (/* @__PURE__ */ new Date()).toISOString());
    if (adr && (adr.written || adr.removed)) did.push(`Updated the decision documents in ${adr.dir}/`);
    const hld = store.graphMissing() ? [] : refreshHlds(store, root).changed;
    if (hld.length) did.push(`Updated ${hld.join(", ")}`);
  });
  await attempt("Saving", () => {
    if (store.autoCommit && homes.size) flushMemoryHomes(store, paths.hunch, homes, "hunch: put memory in order");
    const waiting = store.privateDir && !store.workingPrivately ? unpushedMemory(store.privateDir) : 0;
    if (pulled === "failed") failed.push(`${store.mode === "private" ? "Your private memory's repository" : "Your team's memory"} could not be reached, so newer records may be missing here${waiting ? ` and ${many(waiting, "saved change")} ${waiting === 1 ? "waits" : "wait"} to be sent. Hunch keeps trying` : ""}${why ? ` (${why})` : ""}`);
    if (!waiting || pulled === "failed") return;
    const sent = syncExistingHunch(store.privateDir, root, void 0, sharedRemoteFor(store));
    if (sent === "failed") failed.push(`${many(waiting, "saved change")} could not be sent to ${theirs}. Hunch keeps trying`);
    else did.push(`Sent ${many(waiting, "saved change")} to ${theirs}`);
  });
  const drift = computeDrift(store, root), left = plainly(drift.findings);
  const forAssistant = left.length > 0;
  for (const [topic, both] of topicCollisions(store.told())) left.push(`${collisionText(topic, both)}. Tell your assistant which one stands`);
  left.unshift(...configNeeds(paths));
  const byHand = hooksWaitForLines(root);
  if (byHand) left.push(`Hunch doesn't run at your commits yet, because another tool runs this project's Git hooks: hunch init prints the lines to add to ${relative(root, byHand.path)}`);
  else if (memoryStranded(root)) left.push("New memory goes along only with your assistant's commits, not with yours: hunch init adds the Git hook, or prints the lines for your hook manager");
  const behind = assistantNeeds(root);
  left.push(...behind.map((n) => n[0].toUpperCase() + n.slice(1)));
  const older = behind.some((n) => n.endsWith("hunch update")) ? [] : hooksToRenew(root).map((name) => ({ cursor: "Cursor", vscode: "Copilot", antigravity: "Antigravity" })[name]);
  if (older.length) left.push(`${older.join(" and ")} ${older.length === 1 ? "doesn't" : "don't"} tell this version everything it listens to: hunch update`);
  if (cameBack) left.push(cameBack);
  const broken = store.damagedFiles();
  const sign = toSign(pendingSignoffs(store).needed);
  const lines = [
    `\u{1F9E0} hunch sync in ${basename(root)}`,
    "",
    ...did.map((d) => `  \u2713 ${d}`),
    ...failed.map((f) => `  \u26A0 ${f}`),
    ...withoutEnglish(store),
    ...notes.map((n) => `  \xB7 ${n}`),
    ...drift.early.length ? [`  \xB7 ${notHereYet(drift.early.length)}`] : []
  ];
  const away = memoryElsewhere(root);
  if (!left.length && !sign && !away && !broken.length) return [...lines, `  \u2713 ${failed.length ? "Nothing else needs you" : did.length ? "Everything else is in order" : "Everything is in order"}`].join("\n");
  if (did.length || failed.length) lines.push("");
  lines.push("  Needs you:");
  if (away) lines.push(`  \u2022 ${ELSEWHERE}`);
  if (broken.length) lines.push(
    `  \u2022 ${many(broken.length, "saved record")} can't be read and ${broken.length === 1 ? "is" : "are"} not used: hunch doctor says how to get ${broken.length === 1 ? "it" : "them"} back`,
    ...broken.slice(0, 5).map((b) => `      ${basename(b.file)}: ${b.why}`),
    ...broken.length > 5 ? [`      and ${broken.length - 5} more`] : []
  );
  for (const l of left) lines.push(`  \u2022 ${l}`);
  if (sign) lines.push(`  \u2022 ${sign} to sign. Tell your assistant: "what needs my sign-off?"`);
  if (forAssistant) lines.push("", '  Tell your assistant: "fix what hunch drift lists".');
  return lines.join("\n");
}
function withoutEnglish(store) {
  const ids = [
    ...store.told().filter((d) => d.status === "accepted" && !d.english && !isImportedAdrDecision(d) && notEnglish(`${d.title}. ${d.decision}`)),
    ...store.recs("constraints").filter((c) => c.status === "active" && !c.english && notEnglish(c.statement))
  ].map((r) => r.id);
  return ids.length ? [`  \xB7 ${many(ids.length, "memory has", "memories have")} no line in English, so work in English can miss ${ids.length === 1 ? "it" : "them"}. Your assistant adds one with hunch edit <id> --english "<one line>": ${ids.slice(0, 10).join(", ")}${ids.length > 10 ? ` and ${ids.length - 10} more` : ""}`] : [];
}
var listed = (all) => all.slice(0, 3).join("; ") + (all.length > 3 ? `; and ${all.length - 3} more` : "");
var notHereYet = (n) => `${many(n, "saved record is", "saved records are")} about code that hasn't reached this copy yet`;
function plainly(findings) {
  const out = [];
  for (const kind of new Set(findings.map((f) => f.kind))) {
    const these = findings.filter((f) => f.kind === kind);
    out.push(these.length === 1 ? `${DRIFT_PLAIN[kind]}: ${these[0].id}, ${these[0].detail}` : [`${DRIFT_PLAIN[kind]} (${these.length}):`, ...these.slice(0, 3).map((f) => `      ${f.id}: ${f.detail}`), ...these.length > 3 ? [`      and ${these.length - 3} more`] : []].join("\n"));
  }
  return out;
}

// src/synthesis/syncrange.ts
import { execFileSync as execFileSync2 } from "node:child_process";
function rangeCommits2(range, cwd, max) {
  if (range.includes("...")) throw new Error(`invalid range "${range}": use a..b; symmetric ranges a...b are not supported`);
  if (!range.includes("..") || range.startsWith("-") || /[\s\0]/.test(range) || range.split("..").every((side) => !side)) {
    throw new Error(`invalid range "${range}": expected <a>..<b> (no leading "-", no whitespace)`);
  }
  const run = (args) => {
    try {
      return execFileSync2("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 3e4 });
    } catch (e) {
      const stderr = e.stderr?.toString().trim();
      throw new Error(`cannot resolve range ${range}: ${stderr || e.message}`);
    }
  };
  for (const side of range.split("..")) {
    if (!side) continue;
    try {
      execFileSync2("git", ["rev-parse", "--verify", "--quiet", `${side}^{commit}`], { cwd, stdio: "ignore", timeout: 1e4 });
    } catch {
      throw new Error(`invalid range "${range}": ${side} is not a commit`);
    }
  }
  const total = Number(run(["rev-list", "--count", "--no-merges", range, "--"]).trim()) || 0;
  const shas = run(["rev-list", "--topo-order", "--reverse", "--no-merges", `--max-count=${max}`, range, "--"]).split("\n").map((s) => s.trim()).filter((s) => /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(s));
  return { shas, total };
}
function isAncestor(a, b, cwd) {
  try {
    execFileSync2("git", ["merge-base", "--is-ancestor", a, b], { cwd, stdio: "ignore", timeout: 5e3 });
    return true;
  } catch {
    return false;
  }
}
function related(a, b, cwd) {
  return !!a && (isAncestor(a, b, cwd) || isAncestor(b, a, cwd));
}
async function syncRange(store, root, commits, opts) {
  const { shas, total } = commits;
  const owners = [];
  const ids = /* @__PURE__ */ new Set();
  const remember = (e) => {
    if (ids.has(e.id)) return;
    ids.add(e.id);
    owners.push(e);
  };
  for (const d of store.recs("decisions")) remember({ id: d.id, commit: d.commit });
  const ownersOf = (sha) => {
    const lower = sha.toLowerCase();
    const own = decisionId(sha);
    return owners.filter((e) => e.id === own || !!e.commit && e.commit.length >= 7 && lower.startsWith(e.commit.toLowerCase()));
  };
  const patchIds = shas.length && isCompleteRepo(root) ? commitPatchIds(shas, root) : /* @__PURE__ */ new Map();
  const byPatch = /* @__PURE__ */ new Map();
  const rememberPatch = (p, entry) => {
    const list = byPatch.get(p);
    if (!list) byPatch.set(p, [entry]);
    else if (!list.some((e) => e.id === entry.id)) list.push(entry);
  };
  if (patchIds.size) {
    for (const d of store.recs("decisions")) {
      const p = recordedPatchId(d);
      if (p) rememberPatch(p, { id: d.id, commit: d.commit });
    }
  }
  const syncOpts = {
    force: opts.force,
    private: opts.private,
    localOnly: opts.localOnly,
    deep: opts.deep,
    verify: opts.verify,
    samples: opts.samples
  };
  let captureHome = null;
  try {
    captureHome = store.captureHome(!!opts.private, "decisions");
  } catch {
    captureHome = null;
  }
  const otherHomeOnly = (id) => {
    if (!captureHome) return null;
    const inPrivate = !!store.getPrivateRec("decisions", id);
    const inPublic = !!store.json.get("decisions", id);
    if (captureHome === "public" && inPrivate && !inPublic) return "private";
    if (captureHome === "private" && inPublic && !inPrivate) return "public";
    return null;
  };
  const results = [];
  for (const sha of shas) {
    const owned = ownersOf(sha);
    let result;
    const patchId = owned.length ? void 0 : patchIds.get(sha);
    const entries = patchId ? byPatch.get(patchId) ?? [] : [];
    const duplicate = entries.length > 0 && !entries.some((e) => related(e.commit, sha, root));
    const ownHome = owned.some((e) => e.id === decisionId(sha)) ? otherHomeOnly(decisionId(sha)) : null;
    if (ownHome) {
      result = { status: "skipped", reason: `already captured by ${decisionId(sha)} in the ${ownHome} store` };
    } else if (owned.some((e) => e.id === decisionId(sha))) {
      result = await syncCommit(store, root, sha, syncOpts);
    } else if (owned.length) {
      result = { status: "skipped", reason: `already captured by ${owned[0].id}` };
    } else if (duplicate) {
      const orig = entries[0];
      result = orig.commit && isAncestor(orig.commit, "HEAD", root) ? { status: "skipped", reason: `cherry-picked duplicate of ${orig.id} (same patch-id)` } : { status: "skipped", reason: `rebased duplicate of ${orig.id} (same patch-id; run \`hunch repair-provenance\` to re-point it)` };
    } else {
      result = await syncCommit(store, root, sha, syncOpts);
    }
    if (result.status === "written" && result.decision) {
      remember({ id: result.decision.id, commit: result.decision.commit });
      const p = recordedPatchId(result.decision);
      if (p) rememberPatch(p, { id: result.decision.id, commit: result.decision.commit });
    }
    results.push({ sha, result });
    opts.onCommit?.(sha, result);
  }
  return { total, shas, results };
}

// src/store/privateMigrate.ts
function movePublicMemoryToPrivate(pub, priv) {
  priv.ensureDirs();
  const moved = {};
  let total = 0;
  for (const kind of ENTITY_KINDS) {
    const pubRecs = pub.loadAll(kind);
    const rawCount = pub.rawRecordCount(kind);
    if (rawCount !== pubRecs.length) {
      throw new Error(
        `refusing to migrate ${kind}: ${rawCount - pubRecs.length} on-disk record(s) failed to load (see the warnings above) and would be deleted without ever reaching the overlay. Fix or remove them, then re-run \`hunch private --migrate\`.`
      );
    }
    if (pubRecs.length === 0) continue;
    const privRecs = priv.loadAll(kind);
    const privRawCount = priv.rawRecordCount(kind);
    if (privRawCount !== privRecs.length) {
      throw new Error(
        `refusing to migrate ${kind}: ${privRawCount - privRecs.length} overlay record(s) failed to load (see the warnings above) and would be deleted from the overlay by the merge. Fix or remove them (or update Hunch if they come from a newer version), then re-run \`hunch private --migrate\`.`
      );
    }
    const merged = mergeRecordsById([], privRecs, pubRecs);
    priv.replaceAll(kind, merged);
    moved[kind] = pubRecs.length;
    total += pubRecs.length;
  }
  return { moved, total };
}

// src/cli/overlayPreview.ts
import { existsSync as existsSync2, readdirSync } from "node:fs";
import { join as join3, resolve } from "node:path";
var DERIVED = /* @__PURE__ */ new Set(["edges", "symbols"]);
var files = (dir) => {
  try {
    return readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith(".json")).length;
  } catch {
    return 0;
  }
};
var movesRecordsOut = (root, mode) => mode === "private" && readConfig(hunchPaths(root)).memory === void 0 && !workingPrivately(personalDir(root));
function overlayPreview(root, mode, opts) {
  const paths = hunchPaths(root), common = commonDir(root);
  const pointers = [join3(paths.hunch, "local.json"), ...common ? [join3(common, "hunch", "local.json")] : []];
  const [connected] = pointers.map(readOverlaySetupLocal).filter((p) => typeof p.privateDir === "string");
  const store = connected ? resolve(root, String(connected.privateDir)) : null;
  const target = join3(overlayAnchor(root), ".hunch-private", ".hunch");
  const kinds = [.../* @__PURE__ */ new Set([...ENTITY_KINDS, ...HUNCH_MEMORY_DIRS.map((d) => d.replace(/^\.hunch\//, ""))])].filter((k) => !DERIVED.has(k));
  const counts = kinds.map((kind) => [kind, files(join3(paths.hunch, kind))]).filter(([, n]) => n > 0);
  const total = counts.reduce((n, [, c]) => n + c, 0), list = counts.map(([kind, n]) => `${n} ${kind}`).join(", ");
  const moves = movesRecordsOut(root, mode) ? total : 0;
  const home = memoryPolicy(readConfig(paths)).home;
  const other = store !== null && realpathNorm(store) !== realpathNorm(target);
  return {
    moves,
    lines: [
      "Now:",
      store ? `  \xB7 connected to a ${connected.mode === "shared" ? "shared" : "private"} memory: ${store}${existsSync2(store) ? hasRemote(store) ? "" : " (only on this machine: it has no remote)" : " (the folder is missing)"}` : "  \xB7 no memory outside this repository is connected",
      `  \xB7 ${total ? `${total} record(s) in this repository: ${list}` : "no records in this repository"}`,
      `  \xB7 new records are saved ${home === "overlay" || connected?.mode === "shared" ? "outside this repository" : store ? "in this repository, except what is marked private and what is learned from commits" : "in this repository"}`,
      `Setting up a ${mode} memory here would:`,
      `  \xB7 ${existsSync2(target) ? "use" : "make"} ${target}${other ? ", in place of the one connected now" : ""}`,
      ...moves ? [`  \xB7 move all ${moves} record(s) there and take them out of this repository's Git`, "  \xB7 write .gitignore, .hunch/config.json and the assistants' instruction files to match"] : mode === "private" ? [] : ["  \xB7 save every new record there"],
      ...opts.hook ? [`  \xB7 change Hunch's Git hooks, so what is learned from commits is saved there${opts.autoCommit ? " and committed" : ""}`] : [],
      ...mode === "private" && moves ? ["  \xB7 to connect it and leave the records here: hunch private --keep-public"] : []
    ]
  };
}

// src/cli/syncCommands.ts
function canonicalSharedRef(repoRoot) {
  const env = boundedTeamGitEnv();
  const refs = spawnSync("git", ["-C", repoRoot, "for-each-ref", "--format=%(refname)", "refs/remotes/origin"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env
  });
  const branches = refs.status === 0 ? refs.stdout.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && line !== "refs/remotes/origin/HEAD") : [];
  if (branches.length === 1) {
    return safeTeamRef(branches[0].replace(/^refs\/remotes\/origin\//, "refs/heads/"));
  }
  if (branches.length > 1) return null;
  const current = spawnSync("git", ["-C", repoRoot, "symbolic-ref", "--quiet", "--short", "HEAD"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env
  });
  return current.status === 0 ? safeTeamRef(`refs/heads/${current.stdout.trim()}`) : null;
}
function discoverSharedRemote(remoteUrl) {
  if (!safeGitUrl(remoteUrl)) return null;
  const probe = mkdtempSync(join4(tmpdir(), "hunch-shared-probe-"));
  const hooksDir2 = join4(probe, "hooks");
  mkdirSync2(hooksDir2);
  try {
    const configured = spawnSync("git", ["-C", probe, "config", "--includes", "--show-scope", "--null", "--list"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env: boundedTeamGitEnv()
    });
    if (configured.status !== 0) return null;
    const fields = configured.stdout.split("\0").filter(Boolean);
    if (fields.length % 2 !== 0) return null;
    for (let i = 1; i < fields.length; i += 2) {
      const entry = fields[i];
      const newline = entry.indexOf("\n");
      if (newline < 1) return null;
      const key = entry.slice(0, newline).toLowerCase();
      const prefix = entry.slice(newline + 1);
      if (prefix && (/^url\..*\.insteadof$/.test(key) || /^url\..*\.pushinsteadof$/.test(key)) && remoteUrl.startsWith(prefix)) return null;
    }
    const listed2 = boundedSpawnSync("git", [
      "-C",
      probe,
      "-c",
      `core.hooksPath=${hooksDir2}`,
      "ls-remote",
      "--refs",
      "--heads",
      "--upload-pack=git-upload-pack",
      remoteUrl
    ], {
      env: boundedTeamGitEnv(),
      timeout: 15e3
    });
    if (listed2.status !== 0) return null;
    const refs = [];
    for (const line of listed2.stdout.split(/\r?\n/).filter(Boolean)) {
      const match = line.match(/^[0-9a-f]{40,64}\t(refs\/heads\/.+)$/i);
      if (!match) return null;
      const ref = safeTeamRef(match[1]);
      if (!ref) return null;
      refs.push(ref);
    }
    if (refs.length > 1) return null;
    return refs.length === 1 ? { ref: refs[0], empty: false } : { ref: null, empty: true };
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
}
function configureExistingValidatedOverlay(destRoot, codeRoot, requestedRemote, hasOrigin) {
  const env = boundedTeamGitEnv();
  let addedOrigin = false;
  const rollback = () => {
    if (addedOrigin) spawnSync("git", ["-C", destRoot, "remote", "remove", "origin"], { stdio: "ignore", env });
  };
  if (!hasOrigin) {
    const added = spawnSync("git", ["-C", destRoot, "remote", "add", "origin", requestedRemote], { stdio: "ignore", env });
    if (added.status !== 0) return null;
    addedOrigin = true;
  }
  if (sameGitPublication(destRoot, codeRoot)) {
    rollback();
    return null;
  }
  const provisionalRef = canonicalSharedRef(destRoot);
  if (!provisionalRef || !explicitTeamRemoteContract(destRoot, requestedRemote, destRoot, provisionalRef)) {
    rollback();
    return null;
  }
  const discovered = discoverSharedRemote(requestedRemote);
  const ref = discovered?.ref ?? (discovered?.empty ? provisionalRef : null);
  if (!discovered || !ref) {
    rollback();
    return null;
  }
  const contract = explicitTeamRemoteContract(destRoot, requestedRemote, destRoot, ref);
  if (!contract) {
    rollback();
    return null;
  }
  const hunchDir = join4(destRoot, ".hunch");
  mkdirSync2(hunchDir, { recursive: true });
  if (discovered.empty) {
    if (isolatedHeadSha(destRoot)) {
      const synced = syncExistingHunch(hunchDir, codeRoot, 15e3, contract);
      if (synced !== "pushed" && synced !== "current") {
        rollback();
        return null;
      }
    }
  } else {
    const pulled = pullHunchStatus(hunchDir, {
      remote: contract,
      allowUnrelatedHistories: true,
      waitForLockMs: 5e3
      // a save of a moment ago may still be on its way
    });
    if (pulled !== "updated" && pulled !== "current") {
      rollback();
      return null;
    }
    const synced = syncExistingHunch(hunchDir, codeRoot, 15e3, contract);
    if (synced !== "pushed" && synced !== "current") {
      rollback();
      return null;
    }
  }
  if (!contract.verify()) {
    rollback();
    return null;
  }
  return { ref, empty: discovered.empty };
}
function setupPathSnapshot(path) {
  try {
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) return { kind: "symlink", target: readlinkSync(path) };
    if (stat.isFile()) return { kind: "file", contents: readFileSync2(path, "utf8"), mode: stat.mode & 511 };
    return { kind: "other" };
  } catch (error) {
    if (error.code === "ENOENT") return { kind: "missing" };
    throw error;
  }
}
function sameSetupPathSnapshot(a, b) {
  if (a.kind !== b.kind) return false;
  if (a.kind === "file" && b.kind === "file") return a.contents === b.contents && a.mode === b.mode;
  if (a.kind === "symlink" && b.kind === "symlink") return a.target === b.target;
  return true;
}
function restoreSetupPath(path, before) {
  const current = setupPathSnapshot(path);
  if (sameSetupPathSnapshot(current, before)) return;
  if (current.kind === "other") return;
  if (current.kind !== "missing") rmSync(path, { force: true });
  if (before.kind === "file") {
    writeFileAtomic(path, before.contents);
    chmodSync(path, before.mode);
  } else if (before.kind === "symlink") {
    symlinkSync(before.target, path);
  }
}
function beginFreshOverlaySetup(root, dest, existingLocal, includeHook) {
  const localFile = join4(hunchPaths(root).hunch, "local.json");
  const teamFile = join4(hunchPaths(root).hunch, "team.json");
  const codeGitignore = join4(root, ".gitignore");
  const commonDir2 = checkoutCommonDir(root) || separateGitDirCandidate(root)?.gitDir || "";
  const sharedPointer = commonDir2 ? join4(commonDir2, "hunch", "local.json") : "";
  const backLink = commonDir2 ? separateGitDirLink(commonDir2) : "";
  const configuredHooks = includeHook ? hooksDir(root) : "";
  const hookDir = configuredHooks ? isAbsolute(configuredHooks) ? configuredHooks : join4(root, configuredHooks) : "";
  const hookFiles = hookDir ? [join4(hookDir, "post-commit"), join4(hookDir, "post-merge")] : [];
  const profileFile = repoProfileFile();
  const configFile = hunchPaths(root).config;
  const paths = [localFile, codeGitignore, teamFile, profileFile, configFile, ...sharedPointer ? [sharedPointer, backLink] : [], ...hookFiles];
  const snapshots = new Map(paths.map((path) => [path, setupPathSnapshot(path)]));
  const parentExisted = new Map([
    [dirname2(localFile), existsSync3(dirname2(localFile))],
    ...sharedPointer ? [[dirname2(sharedPointer), existsSync3(dirname2(sharedPointer))]] : [],
    ...hookDir ? [[hookDir, existsSync3(hookDir)]] : []
  ]);
  const touched = [];
  let ownsOverlay = false;
  const mark = (path) => {
    if (path && !touched.includes(path)) touched.push(path);
  };
  return {
    existingLocal,
    markOverlayCreated: () => {
      ownsOverlay = true;
    },
    markLocalWrite: () => mark(localFile),
    markGitignoreWrite: () => mark(codeGitignore),
    markTeamWrite: () => mark(teamFile),
    markSharedPointerWrite: () => {
      mark(backLink);
      mark(sharedPointer);
    },
    markProfileWrite: () => mark(profileFile),
    markConfigWrite: () => mark(configFile),
    markHookWrite: () => {
      for (const f of hookFiles) mark(f);
    },
    // Migration is a one-way ownership handoff. Once public records have been
    // durably copied into this clone, a later setup failure may restore routing
    // files but must not delete the clone that now holds their surviving copy.
    preserveOverlayOnRollback: () => {
      ownsOverlay = false;
    },
    rollback: () => {
      for (const path of [...touched].reverse()) {
        const before = snapshots.get(path);
        if (!before) continue;
        try {
          restoreSetupPath(path, before);
        } catch {
        }
      }
      if (ownsOverlay) rmSync(dest, { recursive: true, force: true });
      for (const [dir, existed] of [...parentExisted].reverse()) {
        if (!existed) {
          try {
            rmdirSync(dir);
          } catch {
          }
        }
      }
    }
  };
}
function trustAdvertisedTeamStore(root, dir, opts) {
  if (dir || opts.repo || opts.sync || opts.migrate) {
    return fail("--trust takes no directory and cannot be combined with --repo, --sync, or --migrate");
  }
  if (process.env.HUNCH_PRIVATE_DIR?.trim()) {
    return fail("HUNCH_PRIVATE_DIR is set, so .hunch/team.json is bypassed; unset it before trusting the team store");
  }
  const team = readTeamConfig(root);
  if (!team) {
    return fail(existsSync3(join4(hunchPaths(root).hunch, "team.json")) ? ".hunch/team.json is invalid or unsafe; refusing to trust it" : "no .hunch/team.json in this repository; nothing to trust");
  }
  const priorTrust = isTeamStoreTrusted(root, team);
  const commonDir2 = checkoutCommonDir(root) || separateGitDirCandidate(root)?.gitDir || "";
  const routing = [
    join4(hunchPaths(root).hunch, "local.json"),
    ...commonDir2 ? [join4(commonDir2, "hunch", "local.json"), separateGitDirLink(commonDir2)] : []
  ];
  const routingBefore = routing.map((path) => [path, setupPathSnapshot(path)]);
  const undoTrust = trustTeamStore(root, team);
  let opened;
  try {
    opened = openTeamStore(root);
  } catch (error) {
    let reverted = true;
    for (const [path, before2] of routingBefore) {
      try {
        restoreSetupPath(path, before2);
      } catch {
        reverted = false;
      }
    }
    try {
      undoTrust();
    } catch {
      reverted = false;
    }
    const stillConsented = reverted && isTeamStoreTrusted(root, team);
    return fail(
      `could not connect to the team store: ${error instanceof Error ? error.message : String(error)}
` + (stillConsented ? priorTrust ? `  \xB7 this checkout's earlier trust entry is kept (${teamTrustFile()})
` : `  \xB7 trust for this checkout was recorded by another process meanwhile (${teamTrustFile()})
` : reverted ? `  \xB7 trust was NOT recorded for this checkout (${teamTrustFile()} and its store pointers are unchanged)
` : `  \xB7 trust could not be fully rolled back: remove this checkout's entry from ${teamTrustFile()} and its .hunch/local.json store pointer
`) + "  \xB7 retry: `hunch shared --trust` once the store is reachable"
    );
  }
  console.log(`\u2713 trusted the team memory store on this machine \u2192 ${team.shared_repo}`);
  const { store, teamWired } = opened;
  console.log(teamWired ? `  \u2713 connected to the team's shared memory store \u2192 ${teamWired}` : `  \xB7 already connected \u2192 ${store.privateDir}`);
  const before = teamWired && revParse("@{upstream}", root) ? rangeCommits("@{upstream}", root).length : 0;
  if (before && !savingStopped(hunchPaths(root))) {
    console.log(`  \xB7 adding ${before} commit(s) you made before this to the memory:`);
    store.close();
    spawnSync(process.execPath, [...process.execArgv, process.argv[1], "sync", "--range", "@{upstream}..HEAD"], { cwd: root, stdio: ["ignore", "inherit", "inherit"] });
  }
  console.log("  \xB7 restart your assistant in this repository so it reads the memory");
}
function leftInCode(paths) {
  const pub = new JsonStore(paths);
  return ["decisions", "bugs", "constraints", "findings"].reduce((n, kind) => n + pub.loadAll(kind).length, 0);
}
function overlayDirIn(named) {
  return basename2(realpathNorm(named)) === ".hunch" || existsSync3(join4(named, "manifest.json")) || existsSync3(join4(named, "decisions")) ? named : join4(named, ".hunch");
}
function overlayUnfit(root, hunchDir, named) {
  const code = realpathNorm(root), store = realpathNorm(hunchDir), around = dirname2(store);
  const holds = (outer, inner) => {
    const r = relative2(outer, inner);
    return !r || !r.startsWith("..") && !isAbsolute(r);
  };
  const elsewhere = `Choose a folder outside this repository, or run \`hunch private\` for the ignored .hunch-private/ folder in it.`;
  if (holds(store, code) || named && realpathNorm(resolve2(root, named)) === code) return `${named ?? hunchDir} is this code repository, or holds it: memory saved there would be published with the code. ${elsewhere}`;
  if (existsSync3(around) && isGitRepoRoot(around) && around !== code) return null;
  if (holds(around, code)) return `${around} holds this code repository, so it can't become the memory's own Git repository. ${elsewhere}`;
  if (holds(code, around) && basename2(around) !== ".hunch-private" && spawnSync("git", ["-C", root, "check-ignore", "-q", "--", around], { stdio: "ignore", env: foreignRepoEnv(process.env), timeout: GIT_ASK_TIMEOUT_MS }).status !== 0) {
    return `${around} is inside this code repository and Git does not ignore it, so memory saved there would be published with the code. ${elsewhere}`;
  }
  if (!named || overlayDirIn(resolve2(root, named)) !== resolve2(root, named) || !existsSync3(around)) return null;
  const others = readdirSync2(around).filter((f) => f !== basename2(store));
  return others.length ? `The memory needs a Git repository of its own around ${store}, but ${around} holds other files. Name an empty or new folder instead.` : null;
}
async function overlayCommand(dir, opts, mode) {
  if (!dir && !opts.repo && !opts.sync && !opts.migrate && !opts.keepPublic && !opts.trust) {
    const root = findRoot();
    if (existsSync3(join4(overlayAnchor(root), ".hunch-private", ".hunch")) || !readTeamConfig(root)) {
      let lines;
      try {
        ({ lines } = overlayPreview(root, mode, opts));
      } catch (error) {
        return fail(`${error.message}. Nothing was changed: .hunch/local.json or .hunch/config.json can't be read.`);
      }
      console.log(lines.join("\n"));
      const person = await requirePerson(`set up a ${mode} memory for this project`, mode);
      if (!person.ok) {
        console.error(`error: ${person.message} Nothing was changed.`);
        process.exitCode = EXIT_PERSON_REQUIRED;
        return;
      }
    }
  }
  configureOverlay(dir, opts, mode);
}
function configureOverlay(dir, opts, mode) {
  let freshSetup = null;
  let setupComplete = false;
  try {
    const root = findRoot();
    const paths = hunchPaths(root);
    const commandName = mode === "private" ? "private" : "shared";
    if (opts.trust) return trustAdvertisedTeamStore(root, dir, opts);
    if (opts.keepPublic && opts.migrate) return fail("--keep-public leaves the memory here and --migrate moves it out: choose one");
    if (opts.repo && !safeGitUrl(opts.repo)) {
      return fail(`refusing to attach the overlay: the ${mode} remote must be a safe Git URL or absolute local path without embedded credentials`);
    }
    if ((opts.sync || opts.migrate) && workingPrivately(personalDir(root))) {
      return fail(`this clone is working privately, so nothing is sent or moved. A person first runs \`hunch work shared\`, then \`hunch ${commandName} --${opts.sync ? "sync" : "migrate"}\`.`);
    }
    if (opts.sync) {
      const s = openTeamStore(root).store;
      const target = s.privateDir;
      const remote = target ? sharedRemoteFor(s) : void 0;
      s.close();
      clearTrackedStore();
      if (!target) return fail(`no overlay configured \u2014 run \`hunch ${commandName}\` first`);
      const commitResult = commitAndPushHunch(target, "hunch: sync overlay memory", {
        push: true,
        protectedRepoRoot: root,
        remote
      });
      if (commitResult === "pushed") console.log(`\u2713 committed + pushed overlay store \u2192 ${target}`);
      else {
        const syncResult = syncExistingHunch(target, root, void 0, remote);
        if (syncResult === "pushed") console.log(`\u2713 pushed existing overlay memory \u2192 ${target}`);
        else if (syncResult === "current") console.log(`\xB7 overlay memory is already current \u2192 ${target}`);
        else {
          console.log(commitResult === "committed" ? `\u2713 committed overlay store locally; push did not complete \u2192 ${target}` : `\xB7 overlay sync did not complete \u2192 ${target}`);
          const replaced = replacedHistoryNote(target, mode);
          if (replaced) console.error(`\u26A0 ${replaced}`);
          if (hasRemote(target)) process.exitCode = 1;
        }
      }
      return;
    }
    let hunchDir;
    let selectedSharedRef = null;
    const anchor = overlayAnchor(root);
    if (opts.repo) {
      const dest = join4(anchor, ".hunch-private");
      const requestedRemote = canonicalRemoteUrl(opts.repo, process.cwd());
      if (!requestedRemote || repositoryUsesRemote(root, requestedRemote) || repositoryUsesRemote(root, opts.repo, dest)) {
        return fail("the private/shared overlay remote must be different from every remote configured for the code repository and from the code repository itself");
      }
      if (!existsSync3(dest)) {
        const localFile2 = join4(paths.hunch, "local.json");
        let existingLocal2;
        try {
          existingLocal2 = readOverlaySetupLocal(localFile2);
        } catch {
          return fail(`refusing to overwrite malformed local configuration: ${localFile2}`);
        }
        freshSetup = beginFreshOverlaySetup(root, dest, existingLocal2, opts.hook);
        const cloned = cloneValidatedTeamOverlay(requestedRemote, process.cwd(), dest, { timeoutMs: 15e3 });
        if (!cloned) {
          return fail(`could not clone and validate exactly one safe ${mode} overlay branch (or an empty repository) at ${opts.repo}`);
        }
        freshSetup.markOverlayCreated();
        selectedSharedRef = cloned.sharedRef;
      } else {
        const destRoot2 = realpathNorm(dest);
        const overlayEnv = boundedTeamGitEnv();
        if (!isGitRepoRoot(destRoot2)) spawnSync("git", ["init", "-q", destRoot2], { stdio: "ignore", env: overlayEnv });
        if (!isGitRepoRoot(destRoot2) || sameGitPublication(destRoot2, root)) {
          return fail(`refusing to attach the overlay remote: ${dest} is not a standalone Git repository distinct from the code repository`);
        }
        const cur = spawnSync("git", ["-C", dest, "remote", "get-url", "origin"], { encoding: "utf8", env: overlayEnv });
        const existingUrl = cur.status === 0 ? cur.stdout.trim() : "";
        if (existingUrl && sameRemoteUrl(existingUrl, destRoot2, requestedRemote, destRoot2)) {
          const configured = configureExistingValidatedOverlay(destRoot2, root, requestedRemote, true);
          if (!configured) {
            return fail(`could not prove and converge ${dest} with the exact ${mode} URL and canonical branch at ${opts.repo}`);
          }
          selectedSharedRef = configured.ref;
          console.log(`  \xB7 ${dest} already tracks ${opts.repo} \u2014 safely refreshed the latest memory`);
        } else if (!existingUrl) {
          const configured = configureExistingValidatedOverlay(destRoot2, root, requestedRemote, false);
          if (!configured) {
            return fail(`could not attach ${dest}: the exact ${mode} URL, transport, and canonical branch could not be proved`);
          }
          selectedSharedRef = configured.ref;
          console.log(configured.empty ? `  \xB7 attached the existing local store ${dest} to the empty remote ${opts.repo}` : `  \xB7 attached the existing local store ${dest} to ${opts.repo} (merged + pushed)`);
        } else {
          return fail(
            `${dest} already tracks a DIFFERENT remote:
    current: ${existingUrl}
    requested: ${opts.repo}
Refusing to silently re-point your memory. Move that directory aside, or pass an explicit dir: \`hunch ${commandName} <dir> --repo <url>\`.`
          );
        }
      }
      const destRoot = realpathNorm(dest);
      if (!isGitRepoRoot(destRoot) || sameGitPublication(destRoot, root)) {
        return fail(`refusing to use the overlay clone: ${dest} is not a standalone Git repository distinct from the code repository`);
      }
      hunchDir = join4(dest, ".hunch");
    } else {
      hunchDir = dir ? overlayDirIn(resolve2(root, dir)) : join4(anchor, ".hunch-private", ".hunch");
      const team = dir || existsSync3(hunchDir) ? null : readTeamConfig(root);
      if (team) return fail(`this repository already has a shared memory (${team.shared_repo}). To join it, run \`hunch shared --trust\`; to keep your work to yourself after that, \`hunch work private\`.`);
    }
    const unfit = opts.repo ? null : overlayUnfit(root, hunchDir, dir);
    if (realpathNorm(hunchDir) === realpathNorm(paths.hunch) && !(unfit && dir && realpathNorm(resolve2(root, dir)) === realpathNorm(root))) {
      return fail("the private/shared overlay must not resolve to the public .hunch directory");
    }
    if (unfit) return fail(unfit);
    const fits = memoryFits(root, hunchDir);
    if (fits.refused) return fail(`${opts.repo ?? hunchDir}: ${fits.refused}`);
    mkdirSync2(dirname2(hunchDir), { recursive: true });
    new JsonStore(hunchPathsForDir(hunchDir)).ensureDirs();
    const inv = resolveInvocation();
    const overlayRoot = dirname2(realpathNorm(hunchDir));
    if (!isGitRepoRoot(overlayRoot)) spawnSync("git", ["init", "-q", overlayRoot], {
      stdio: "ignore",
      env: boundedTeamGitEnv()
    });
    if (!isGitRepoRoot(overlayRoot) || sameGitPublication(overlayRoot, root)) {
      return fail("the private/shared overlay must be a standalone Git repository distinct from the code repository");
    }
    installMergeDriver(overlayRoot, inv.own);
    ensureGitignore(overlayRoot);
    mkdirSync2(paths.hunch, { recursive: true });
    const rel = relative2(root, hunchDir);
    const stored = rel && !rel.startsWith("..") && !isAbsolute(rel) ? toPosixTarget(rel) : hunchDir;
    const localFile = join4(paths.hunch, "local.json");
    let existingLocal;
    try {
      existingLocal = freshSetup?.existingLocal ?? readOverlaySetupLocal(localFile);
    } catch {
      return fail(`refusing to overwrite malformed local configuration: ${localFile}`);
    }
    freshSetup?.markLocalWrite();
    writeFileAtomic(localFile, JSON.stringify({ ...existingLocal, privateDir: stored, autoCommit: !!opts.autoCommit, mode }, null, 2) + "\n");
    freshSetup?.markGitignoreWrite();
    ensureGitignore(root);
    let teamNote = "";
    let setupSharedRemote = null;
    if (mode === "shared" && opts.repo) {
      const sharedRef = selectedSharedRef ?? canonicalSharedRef(overlayRoot);
      if (!sharedRef) return fail("could not select one canonical branch for the shared memory repository");
      freshSetup?.markTeamWrite();
      writeTeamConfig(root, { shared_repo: opts.repo, shared_ref: sharedRef });
      const published = readTeamConfig(root);
      if (published) trustTeamStore(root, published);
      setupSharedRemote = teamRemoteContract(root, overlayRoot);
      if (!setupSharedRemote) {
        return fail("the shared overlay route could not be bound to this clone after setup");
      }
      teamNote = "  \u2713 published .hunch/team.json (commit it) \u2014 teammates, worktrees, and agents auto-connect\n";
    }
    let worktreeNote = "";
    freshSetup?.markSharedPointerWrite();
    if (ensureSharedOverlayPointer(root, hunchDir, !!opts.autoCommit, mode, true)) {
      worktreeNote = "  \u2713 registered in the git common dir \u2014 shared by every worktree of this repo, on any branch\n";
      freshSetup?.markConfigWrite();
      worktreeNote += repoIdNote(root);
      if (fits.warn) worktreeNote += `  \u26A0 ${fits.warn}
`;
      freshSetup?.markProfileWrite();
      writeRepoProfileOrWarn(root, { privateDir: resolve2(hunchDir), mode, autoCommit: !!opts.autoCommit });
    } else {
      worktreeNote = "  \u26A0 could not register the overlay in this checkout's git common dir, so Hunch will not use .hunch/local.json here; set HUNCH_PRIVATE_DIR to this overlay instead\n";
    }
    let hookNote = "";
    if (opts.hook && isGitRepo(root)) {
      freshSetup?.markHookWrite();
      const h = installPostCommitHook(root, inv.shell, { private: true, commit: opts.autoCommit, localOnly: mode === "private" });
      const note = (lines) => lines.map((l) => `${l}
`).join("");
      hookNote = note(formatHookInstall(root, "post-commit hook", h, ` \u2014 captured decisions route here${opts.autoCommit ? " (auto-commit+push on)" : ""}`));
      const pm = installPostMergeHook(root, inv.shell);
      hookNote += note(formatHookInstall(root, "post-merge hook", pm, " (squash-merge provenance repair + re-syncs grounding docs after a merge that brought memory in)"));
      const pc = installPostCheckoutHook(root, inv.shell);
      hookNote += note(formatHookInstall(root, "post-checkout hook", pc, " (workspace ledger: this machine's branches + worktrees sync through the overlay)"));
      hookNote += note(machineHooksLine(root));
    }
    const moveAll = !!opts.migrate || !opts.keepPublic && movesRecordsOut(root, mode);
    let migrateNote = "";
    const keptOut = () => {
      const now = new HunchStore(paths);
      try {
        return now.memoryPolicy.home === "overlay";
      } finally {
        now.close();
      }
    };
    if (opts.keepPublic && keptOut()) {
      writeConfig(paths, { memory: { home: "repo" } });
      ensureSharedOverlayPointer(root, hunchDir, !!opts.autoCommit, mode);
      publishHunchMemory(root);
      migrateNote = `  \u2713 new records are saved in this repository again. Commit .hunch/config.json and .gitignore
  \xB7 what moved out before stays in ${hunchDir}, and your assistant still reads it
`;
    } else if (moveAll) {
      const real = realpathNorm(hunchDir);
      const pub = new JsonStore(paths);
      pub.attachKept(KeptRecords.open(root, paths.hunch));
      const priv = new JsonStore(hunchPathsForDir(real));
      const res = movePublicMemoryToPrivate(pub, priv);
      freshSetup?.preserveOverlayOnRollback();
      const constitutionMoved = movePolicyArtifactsToPrivate(paths.hunch, real);
      const designsMoved = moveDraftsToOverlay(root, real);
      for (const kind of ENTITY_KINDS) pub.dropAll(kind);
      if (process.env.HUNCH_TEST_FAIL_OVERLAY_MIGRATION_AFTER_PUBLIC_DROP === "1") {
        throw new Error("injected late overlay migration failure after public memory drop");
      }
      const wasPublished = isGitRepo(root) && gitTrackedPaths(root, HUNCH_MEMORY_DIRS).length > 0;
      if (isGitRepo(root)) gitUntrackCached(root, HUNCH_MEMORY_DIRS);
      ignoreHunchMemory(root);
      if (memoryPolicy(readConfig(paths)).home !== "overlay") writeConfig(paths, { memory: { home: "overlay", public_kinds: [] } });
      ensureSharedOverlayPointer(root, hunchDir, !!opts.autoCommit, mode);
      const gstore = new HunchStore(paths);
      const grounding = opts.migrate ? regenerateGrounding(root, gstore) : refreshExistingGrounding(root, gstore, { asked: true });
      const documents = refreshExportsAfterMove(gstore, root);
      const telling = refreshGroundingAfterMove(root, gstore, false);
      const leftDocs = [.../* @__PURE__ */ new Set([...documents.kept, ...telling.generated ?? [], ...telling.published.map((p) => p.doc), ...telling.failed.map((f) => f.doc)])];
      gstore.close();
      claimMemory(root, real);
      const migrationCommit = !opts.migrate && !opts.autoCommit ? null : commitAndPushHunch(real, "hunch: absorb public memory into private overlay", {
        push: true,
        protectedRepoRoot: root,
        remote: setupSharedRemote ?? void 0
      });
      const breakdownParts = Object.entries(res.moved).map(([k, n]) => `${n} ${k}`);
      if (constitutionMoved.policies) breakdownParts.push(`${constitutionMoved.policies} policies`);
      if (constitutionMoved.proofs) breakdownParts.push(`${constitutionMoved.proofs} proofs`);
      if (constitutionMoved.plans) breakdownParts.push(`${constitutionMoved.plans} proof plans`);
      if (constitutionMoved.evidence) breakdownParts.push(`${constitutionMoved.evidence} evidence events`);
      if (constitutionMoved.corpora) breakdownParts.push(`${constitutionMoved.corpora} proof corpora`);
      if (constitutionMoved.dispositions) breakdownParts.push(`${constitutionMoved.dispositions} history dispositions`);
      if (constitutionMoved.shadow) breakdownParts.push(`${constitutionMoved.shadow} shadow records`);
      if (designsMoved) breakdownParts.push(`${designsMoved} design draft(s)`);
      const breakdown = breakdownParts.join(", ") || "0 records";
      migrateNote = `  \u2713 migrated public memory \u2192 overlay (${breakdown}); public store emptied
  \u2713 untracked + gitignored the .hunch memory tree \u2014 this repo is now CODE-ONLY
  \u2713 every new record goes to the overlay from now on (memory.home in .hunch/config.json, commit it)
` + (grounding.length ? `  \u2713 regenerated ${grounding.length} grounding file(s) (CLAUDE.md, AGENTS.md, \u2026) \u2014 no public memory shown
` : "") + (migrationCommit === "pushed" ? "  \u2713 committed + pushed the private overlay\n" : migrationCommit === "committed" ? `  \u2713 committed the private overlay locally${hasRemote(overlayRoot) ? "; push did not complete" : ""}
` : "  \u26A0 private overlay files remain local; no memory commit was created\n") + (wasPublished ? "  \u26A0 what was already committed here stays readable in this repository's git history; Hunch does not rewrite history\n" : "") + (documents.changed.length ? `  \u2713 ${documents.changed.join(", ")} written again without what moved
` : "") + (leftDocs.length ? `  \u26D4 still tell${leftDocs.length === 1 ? "s" : ""} what moved: ${leftDocs.join(", ")}. Remove it there before you commit
` : "") + `  next: review, then commit the PUBLIC repo:
      git add -A && git commit -m "chore: move engineering memory to a private overlay" && git push
`;
    } else {
      const upgraded = describeGitignoreUpgrade(upgradeManagedGitignore(root));
      if (upgraded.length) migrateNote = upgraded.map((line) => `  \u2713 ${line}
`).join("");
      const left = mode === "shared" && memoryPolicy(readConfig(paths)).home !== "overlay" ? leftInCode(paths) : 0;
      if (left) migrateNote += `  \u26A0 ${left} older record(s) stay committed in THIS repository. They are still read, but a new decision can't replace one of them there.
    Move them to the shared memory: ${migrateCommand(root)}
`;
    }
    if (teamNote && !opts.migrate) {
      const gstore = new HunchStore(paths);
      try {
        const docs = refreshExistingGrounding(root, gstore, { asked: true });
        if (docs.length) teamNote += `  \u2713 ${docs.join(", ")} now say${docs.length === 1 ? "s" : ""} the memory is kept outside this repository (commit too)
`;
      } finally {
        gstore.close();
      }
    }
    const lead = mode === "private" ? `\u2713 private overlay enabled \u2192 ${hunchDir}
` : `\u2713 shared overlay enabled \u2192 ${hunchDir}
`;
    const tail = mode === "private" && memoryPolicy(readConfig(paths)).home === "overlay" ? "  every record routes to the overlay; none is written to this repository.\n  override per-shell with HUNCH_PRIVATE_DIR; CI / public PR comments stay public-only." : mode === "private" ? "  \u26A0 only commit captures and records marked private go to the overlay. Any other record is still committed in THIS repository.\n    To keep all of it out of this repository: hunch private --migrate\n  record sensitive items with private:true (any hunch_record_* tool)\n  override per-shell with HUNCH_PRIVATE_DIR; CI / public PR comments stay public-only." : "  UNIFIED: every capture (decisions, bugs, constraints, runbooks) routes HERE \u2014 one source of truth\n  across branches, worktrees, teammates, and agents. Override per-shell with HUNCH_PRIVATE_DIR if needed.";
    console.log(
      lead + "  \u2713 recorded in .hunch/local.json (gitignored) \u2014 auto-detected, no env var or shell-profile edit\n" + worktreeNote + teamNote + hookNote + migrateNote + tail
    );
    setupComplete = true;
  } finally {
    if (freshSetup && !setupComplete) freshSetup.rollback();
  }
}
function repoIdNote(root) {
  try {
    return ensureRepoId(root).minted ? "  \u2713 recorded repo_id in .hunch/config.json (commit it) \u2014 clones without a network origin find this overlay too\n" : "";
  } catch (error) {
    return `  \u26A0 ${error.message}; clones without a network origin will not find this overlay
`;
  }
}
function registerSyncCommands(program) {
  program.command("sync").description("Put memory, documents and team in order, and say what needs you. With a commit or an option it saves a decision from a commit; the git hook does that for you.").argument("[sha]", "save a decision from this commit").option("--from-hook", "invoked by the git hook").option("--quiet", "minimal output").option("--force", "re-synthesize even if a decision already exists for the commit").option("--private", "write the synthesized decision into the configured overlay (HUNCH_PRIVATE_DIR), not the public store").option("--overlay", "alias of --private").option("--commit", "after a capture, also git add+commit the repo the decision landed in (default: follows auto-commit, ON unless opted out) \u2014 the overlay is also pushed; the public .hunch/ rides your next push").option("--no-commit", "skip the auto-commit for this capture even when auto-commit is on").option("--deep", "Deep Synthesis: sample the initiating provider repeatedly; never switch accounts").option("--verify", "Critic pass: audit the draft against its commit, prune unsupported alternatives/consequences, down-weight weak grounding (extra provider call; advisory)").option("--samples <n>", "sample the initiating provider n times and reconcile (default 2 under --deep)").option("--range <a..b>", "capture every non-merge commit in a range (e.g. ORIG_HEAD..HEAD after a pull or server-side merge); deterministic drafts unless --synthesize").option("--max <n>", "with --range: capture at most the newest n commits (default 20, max 500)").option("--synthesize", "with --range: use the configured synthesis provider, like plain sync").action(async (sha, opts) => {
    const quietFail = (msg) => {
      if (opts.quiet) process.exitCode = 1;
      else fail(msg);
    };
    if (!sha && !Object.keys(opts).length) {
      if (answeredAbove(findRoot(), ["sync"])) return;
      const { store: store2, root: root2, teamPullStatus, teamPullDetail } = storeFor({ requireFreshTeamMemory: true });
      try {
        const own = store2.mode === "private" && store2.privateDir && !store2.workingPrivately && hasRemote(store2.privateDir) ? pullHunchStatusDetailed(store2.privateDir, { waitForLockMs: 5e3 }) : null;
        const detail = own?.detail ?? teamPullDetail;
        console.log(await putInOrder(store2, root2, { pulled: own?.status ?? teamPullStatus, why: detail && describePullFailure(detail) }, () => catchUpMoves(store2, root2)));
      } finally {
        store2.close();
      }
      return;
    }
    if (opts.range !== void 0 && sha) return quietFail("pass either a [sha] or --range, not both");
    if (opts.range === void 0 && (opts.max !== void 0 || opts.synthesize)) return quietFail("--max/--synthesize need --range");
    if (opts.range !== void 0 && !opts.synthesize && (opts.deep || opts.verify)) return quietFail("--deep/--verify need --synthesize with --range");
    if (opts.range !== void 0 && !opts.synthesize && opts.samples !== void 0) return quietFail("--samples needs --synthesize with --range");
    let max = 20;
    if (opts.max !== void 0) {
      max = /^\d+$/.test(opts.max) ? Number(opts.max) : NaN;
      if (!Number.isInteger(max) || max < 1 || max > 500) return quietFail(`--max must be a positive integer up to 500 (got "${opts.max}")`);
    }
    if (sha && !opts.fromHook && isGitRepo(findRoot()) && !revExists(sha, findRoot())) return quietFail(`no commit "${sha}" in this repository`);
    let rangeShas = null;
    if (opts.range !== void 0) {
      const gitRoot = findRoot();
      if (!isGitRepo(gitRoot)) return quietFail("sync needs a git repo");
      try {
        rangeShas = rangeCommits2(opts.range, gitRoot, max);
      } catch (e) {
        return quietFail(e.message);
      }
      if (!rangeShas.total) {
        if (!opts.quiet) console.log(`Range ${opts.range}: no commits.`);
        return;
      }
    }
    const { store, root } = storeFor();
    if (!isGitRepo(root)) return opts.quiet ? void 0 : fail("sync needs a git repo");
    const toOverlay = !!(opts.private || opts.overlay || store.unified);
    if (opts.private && !opts.fromHook && store.refusesPrivate) {
      store.close();
      return quietFail(PRIVATE_IN_TEAM);
    }
    if (toOverlay && !store.hasPrivate) {
      store.close();
      return opts.quiet ? void 0 : fail("--private/--overlay needs HUNCH_PRIVATE_DIR set to an overlay store");
    }
    if (!opts.fromHook || branchHasHunch(root)) store.json.ensureDirs();
    if (opts.fromHook) {
      reconcileHeldCaptures(hunchPaths(root).hunch);
      try {
        learnRewrites(root);
        store.json.refreshKept();
      } catch {
      }
    }
    const hooked = opts.fromHook && !sha && !!process.env.HUNCH_COMMIT;
    const made = { branch: hooked ? process.env.HUNCH_COMMIT_BRANCH ?? "" : currentBranch(root) };
    const target = sha || (hooked ? process.env.HUNCH_COMMIT : headSha(root));
    let publicRepairTouched = false;
    let privateRepairTouched = false;
    let repairedBindings = 0;
    let landedHere = "";
    if (opts.fromHook) {
      try {
        const settled = settleLandings(store, root, { sha: revParse(target, root), branch: made.branch });
        publicRepairTouched = settled.homes.has("public");
        privateRepairTouched = settled.homes.has("private");
        landedHere = [...settled.landed].find(([, to]) => to === target)?.[0] ?? "";
      } catch {
      }
    }
    const alone = store.workingPrivately;
    if (!rangeShas && !alone) {
      try {
        const repaired = runRepair(store, root, commitMoves(target, root), true, { commitMode: "deferred" });
        if (repaired?.applied) {
          publicRepairTouched ||= repaired.publicTouched;
          privateRepairTouched ||= repaired.privateTouched;
          repairedBindings = repaired.plan.rewrites.length + repaired.policyRewrites.length;
          if (!opts.quiet) console.log(`  \u21B3 repaired ${repairedBindings} memory binding(s) after rename`);
        }
        if (opts.fromHook) {
          const caught = catchUpMoves(store, root);
          publicRepairTouched ||= caught.homes.has("public");
          privateRepairTouched ||= caught.homes.has("private");
          repairedBindings += caught.count;
        }
      } catch {
      }
    }
    let findingsSettled = 0;
    if (!alone) try {
      const later = !!opts.fromHook && inNextCommitMode(hunchPaths(root).hunch);
      const { settled, homes } = settleFindings(store, root, later ? ["private"] : void 0);
      if (later) settleWithNextCommit(store, root);
      publicRepairTouched ||= homes.has("public");
      privateRepairTouched ||= homes.has("private");
      findingsSettled = settled.length;
      if (!opts.quiet) for (const s of settled) console.log(`  \u21B3 ${settledLine(s)}`);
      if (settled.length) store.reindex();
    } catch {
    }
    let results;
    if (opts.range !== void 0 && rangeShas) {
      const ranged = await syncRange(store, root, rangeShas, {
        force: opts.force,
        private: toOverlay,
        localOnly: !opts.synthesize || toOverlay && store.mode === "private",
        deep: opts.deep,
        verify: opts.verify,
        samples: parseSamples(opts.samples),
        onCommit: (commitSha, out) => {
          if (opts.quiet) return;
          if (out.status === "written") console.log(`  \u2713 ${commitSha.slice(0, 8)} ${(out.decision?.title ?? "").slice(0, 64)}`);
          if (out.status === "written" && out.fallbackReason) console.log(`    \u26A0 heuristic draft instead: ${out.fallbackReason}`);
          else if (out.status !== "written") console.log(`  \xB7 ${commitSha.slice(0, 8)} skipped: ${out.reason}`);
        }
      });
      results = ranged.results.map((x) => x.result);
      if (!opts.quiet) {
        if (ranged.total > ranged.shas.length) console.log(`  \u21B3 ${ranged.total - ranged.shas.length} older commit(s) not captured (raise --max)`);
        const w = results.filter((x) => x.status === "written").length;
        console.log(`Range ${opts.range}: ${w} captured, ${results.length - w} skipped.`);
      }
      if (results.some((x) => x.status === "written")) store.reindex();
    } else {
      const capture = {
        force: opts.force,
        private: toOverlay,
        // A split-private overlay is sensitive/local by definition. A shared store
        // is an explicit team policy and may keep its configured synthesis provider.
        localOnly: toOverlay && store.mode === "private",
        deep: opts.deep,
        verify: opts.verify,
        samples: parseSamples(opts.samples)
      };
      const r = landedHere ? { status: "skipped", reason: `this commit is branch ${landedHere}, squashed: its decisions are already recorded` } : await syncCommit(store, root, target, { ...capture, ...opts.fromHook ? { from: made } : {} });
      results = [r];
      if (opts.fromHook) {
        const missed = missedCommits(root).filter((c) => c.sha !== target);
        for (const picked of madeTogether(root, target)) if (!missed.some((c) => c.sha === picked)) missed.push({ sha: picked, branch: made.branch ?? "", at: 0, amended: null });
        for (const c of missed) {
          try {
            results.push(await syncCommit(store, root, c.sha, { private: toOverlay, localOnly: true, from: { branch: c.branch } }));
          } catch {
          }
        }
        markCaptured(root, [target, ...missed.map((c) => c.sha)]);
        if (r.status !== "written" && results.some((x) => x.status === "written")) store.reindex();
      }
      if (r.status === "written") {
        store.reindex();
        if (!opts.quiet) console.log(`\u2713 captured decision ${r.decision?.id} via ${r.provider}: "${r.decision?.title}"`);
        if (!opts.quiet && r.fallbackReason) console.log(`  \u26A0 heuristic draft instead: ${r.fallbackReason}`);
      } else if (!opts.quiet) {
        console.log(`\xB7 skipped: ${r.reason}`);
      }
    }
    const doCommit = opts.commit ?? store.autoCommit;
    const written = results.filter((x) => x.status === "written");
    const captureMessage = (home) => home.length === 1 ? `hunch: capture ${home[0].decision?.id ?? "decision"}` : `hunch: capture ${home.length} decisions`;
    try {
      const refreshed = refreshMadrCorpus(store.json.loadAll("decisions"), root, (/* @__PURE__ */ new Date()).toISOString());
      if (refreshed && !opts.quiet && (refreshed.written || refreshed.removed || refreshed.skippedEdited.length)) {
        const skipped = refreshed.skippedEdited.length ? `, ${refreshed.skippedEdited.length} hand-edited file(s) left alone` : "";
        console.log(`  \u21B3 ADR corpus refreshed: ${refreshed.written} written, ${refreshed.removed} removed${skipped} (${refreshed.dir}/)`);
      }
    } catch (e) {
      if (!opts.quiet) console.log(`  \u21B3 ADR corpus refresh skipped safely: ${e.message}`);
    }
    if (opts.fromHook) {
      try {
        refreshLocalIndex(store, root, { force: true, components: true });
      } catch {
      }
    }
    const writtenPublic = written.filter((x) => x.home !== "private");
    const writtenPrivate = written.filter((x) => x.home === "private" && !store.keepsPersonal("decisions"));
    const publicCapture = writtenPublic.length > 0;
    const privateCapture = writtenPrivate.length > 0;
    const publicNeedsFlush = publicCapture || publicRepairTouched;
    const publicHeld = doCommit && publicNeedsFlush && (opts.fromHook || opts.commit === void 0) && holdsOnDefaultBranch(hunchPaths(root).hunch);
    const hookInNextCommit = !!opts.fromHook && inNextCommitMode(hunchPaths(root).hunch);
    const groundingToStage = publicNeedsFlush && !publicHeld && !hookInNextCommit ? refreshCommittableGrounding(root, store) : [];
    if (!opts.fromHook && (written.length > 0 || publicRepairTouched)) {
      const healed = refreshExistingGrounding(root, store);
      const refreshed = [.../* @__PURE__ */ new Set([...groundingToStage.map((file2) => relative2(root, file2)), ...healed])];
      if (refreshed.length && !opts.quiet) console.log(`  \u21B3 grounding refreshed: ${refreshed.join(", ")}`);
    }
    if (doCommit) {
      const privateNeedsFlush = privateCapture || privateRepairTouched;
      if (publicHeld) recordHeldCaptures(hunchPaths(root).hunch);
      if (publicHeld && !opts.quiet) console.log(`  \u21B3 ${heldNotice(hunchPaths(root).hunch)}`);
      const publicResult = publicNeedsFlush && !publicHeld ? commitAndPushHunch(
        hunchPaths(root).hunch,
        publicCapture ? captureMessage(writtenPublic) : repairedBindings ? `hunch: repair ${repairedBindings} binding(s) after rename` : findingsSettled ? "hunch: settle what a commit fixed" : "hunch: note where branch work went",
        { push: false, alsoStage: groundingToStage, identityOf: opts.fromHook ? target || void 0 : void 0 }
      ) : null;
      const privateResult = privateNeedsFlush && store.privateDir ? commitAndPushHunch(
        store.privateDir,
        privateCapture ? captureMessage(writtenPrivate) : repairedBindings ? `hunch: repair ${repairedBindings} binding(s) after rename` : findingsSettled ? "hunch: settle what a commit fixed" : "hunch: note where branch work went",
        {
          push: true,
          protectedRepoRoot: root,
          remote: sharedRemoteFor(store)
        }
      ) : null;
      if (!opts.quiet) {
        for (const [group, captureResult, commitTarget, isPrivate] of [
          [writtenPrivate, privateResult, store.privateDir, true],
          [writtenPublic, publicResult, hunchPaths(root).hunch, false]
        ]) {
          if (!group.length || !captureResult || !commitTarget) continue;
          const what = group.length === 1 ? group[0].decision?.id : `${group.length} decisions`;
          console.log(`  \u21B3 ${captureResult === "pushed" ? "committed + pushed" : "committed"} ${what} (${commitTarget}${isPrivate ? "" : " \u2014 rides your next push"})`);
        }
      }
    }
    if (opts.fromHook) stowWaiting(hunchPaths(root).hunch);
    store.close();
  });
  program.command("private [dir]").description("Keep the memory outside this repository. Without a folder or an option it shows what would change, and asks you.").option("--repo <url>", "clone a private git repo to use as the store (into ./.hunch-private)").option("--no-hook", "don't switch the post-commit hook to private sync").option("--no-auto-commit", "DON'T auto commit+push the overlay after each capture (default: ON \u2014 fully automated two-way sync, never push by hand)").option("--sync", "flush the configured private store now (git add+commit+push) \u2014 catches records made via MCP between commits").option("--keep-public", "leave the memory in this repository: only commit captures and records marked private go to the overlay").option("--migrate", "move the memory out even where .hunch/config.json says what stays public (without that setting it is moved anyway)").action((dir, opts) => overlayCommand(dir, opts, "private"));
  program.command("shared [dir]").description("Keep the project's memory in one repository the whole team uses. Without a folder or an option it shows what would change, and asks you.").option("--repo <url>", "clone a git repo to use as the shared memory store (into ./.hunch-private)").option("--no-hook", "don't switch the post-commit hook to overlay sync").option("--no-auto-commit", "DON'T auto commit+push the overlay after each capture (default: ON \u2014 fully automated two-way sync)").option("--sync", "flush the configured overlay store now (git add+commit+push)").option("--migrate", "ONE-TIME: move this repo's EXISTING public .hunch memory into the shared overlay, then make the public repo code-only").option("--trust", "trust the shared store advertised in the committed .hunch/team.json on this machine, then connect to it").action((dir, opts) => overlayCommand(dir, opts, "shared"));
}

export {
  notHereYet,
  registerSyncCommands
};
