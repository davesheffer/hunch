import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  unsign
} from "./shared-OTRI3L3S.js";
import {
  reviewJson
} from "./shared-AMNXUIOC.js";
import {
  TOPIC_ADVICE,
  mendLeftConflicts
} from "./shared-WFQ7OBE5.js";
import {
  openQuestions
} from "./shared-MTP6NU55.js";
import {
  selectProvider
} from "./shared-QWMTKMRR.js";
import {
  catchUpMoves,
  decisionMemoryHome,
  fail,
  gatePerson,
  publicFlushCommitsGrounding,
  pumpMemoryHome,
  pumpMemoryHomes,
  putDecisionInHome,
  runRepair,
  storeFor
} from "./shared-D5TVFYXA.js";
import {
  actionableEscalations,
  escalationHeadline,
  readDroppedRepairs,
  readPendingRepairs,
  withheldRewrites,
  writeDroppedRepairs,
  writePendingRepairs
} from "./shared-37MCPIMU.js";
import {
  draftDuplicateOf,
  isAcceptedDuplicateAnchor
} from "./shared-D6LIY247.js";
import {
  refreshLocalIndex
} from "./shared-IXJZYLEF.js";
import {
  commitMoves
} from "./shared-MAG6M62W.js";
import {
  READY_MIN_GROUNDED,
  isReady,
  isReviewDraft,
  parseSynth,
  partitionReview,
  replacedRules
} from "./shared-DKJH5257.js";
import {
  UNCONNECTED_LINE,
  applyImportedAdrReview,
  countersignConstraint,
  countersignDecision,
  dim,
  importedAdrReviewHash,
  importedAdrSourceHash,
  isImportedAdrDecision,
  pendingImportedAdrReviews,
  planBatchConfirm,
  refreshExistingGrounding,
  settleFindings,
  unconnectedTeam
} from "./shared-V35NNO2Y.js";
import {
  SEEN_BY_ALL
} from "./shared-W2V2XMCD.js";
import {
  JsonStore
} from "./shared-DE3B3LZT.js";
import {
  effectiveForbids
} from "./shared-5NCXN4AJ.js";
import {
  addDropped,
  branchLanding,
  commitRepairReviewHash,
  deadRewrites,
  firstFor,
  mergeRewrites,
  orphanedCommitDecisions,
  personalDir,
  pickRewrite,
  planCommitRepair,
  recordArrivedIn,
  recordedPatchId,
  repairDecisionCommit,
  resolveDefaultBranch,
  resolvedRewriteIds,
  settleLandings,
  trackedRecords,
  withheldForUnresolvableTo,
  withoutDropped,
  workingPrivately
} from "./shared-SBNEF27G.js";
import {
  LINE_FORMAT,
  attributeLine,
  commitPatchIds,
  commitRepairStatusAgainst,
  commitsCarrying,
  commitsExist,
  foreignRepoEnv,
  gitMemoryLog,
  headSha,
  isCompleteRepo,
  isGitRepo,
  memoryMoveDiff,
  mergeRangeChanges,
  parseLine,
  parseMemoryLog,
  pushCurrentBranch,
  revExists,
  revertMemoryMove
} from "./shared-HWYFA3VJ.js";
import {
  SCHEMA_VERSION,
  readManifest,
  writeManifest
} from "./shared-OCEYVUZF.js";
import {
  bareTitle
} from "./shared-PK2O4M3T.js";
import {
  isSafeBranchName
} from "./shared-HMA7YFDM.js";
import {
  HUNCH_VERSION
} from "./shared-KAUWAZWF.js";
import {
  armTripwires,
  isEmpty,
  tripwiresOf,
  watchLines
} from "./shared-6NCHS5IK.js";
import {
  isHumanConfirmed
} from "./shared-5TTIZPL7.js";
import {
  injectionReason,
  scanDecision,
  topicCollisions
} from "./shared-QBC67WMA.js";
import {
  findRoot,
  hunchPaths,
  hunchPathsForDir,
  isDir
} from "./shared-RMPEXU5T.js";

// src/cli/reviewCommands.ts
import { readFileSync as readFileSync2 } from "node:fs";
import { join as join2, resolve as resolve2 } from "node:path";

// src/extractors/featurelog.ts
import { execFileSync, spawnSync } from "node:child_process";
var SIDE_LINE_CAP = 500;
var SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
var MAX_OUTPUT = 64 * 1024 * 1024;
function env() {
  return { ...foreignRepoEnv(process.env), GIT_OPTIONAL_LOCKS: "0" };
}
function git(root, args, timeout = 6e4) {
  try {
    return execFileSync("git", ["-c", "core.quotePath=false", "-c", "log.showSignature=false", ...args], {
      cwd: root,
      encoding: "utf8",
      env: env(),
      maxBuffer: MAX_OUTPUT,
      timeout,
      stdio: ["ignore", "pipe", "ignore"]
    });
  } catch {
    return null;
  }
}
function isAncestor(root, a, b) {
  const r = spawnSync("git", ["merge-base", "--is-ancestor", a, b], { cwd: root, env: env(), timeout: 1e4, stdio: "ignore" });
  if (r.error || r.status === null) return null;
  return r.status === 0 ? true : r.status === 1 ? false : null;
}
function commitOf(root, rev) {
  const v = git(root, ["rev-parse", "--verify", "-q", "--end-of-options", `${rev}^{commit}`], 1e4)?.trim() ?? "";
  return SHA.test(v) ? v : null;
}
function lineOf(root, revs, cap, paths) {
  const raw = git(root, ["log", "--first-parent", "-m", "--no-color", "--name-status", `--format=${LINE_FORMAT}`, `--max-count=${cap + 1}`, ...revs, "--"]);
  if (raw === null) return null;
  let line = parseLine(raw, paths.prefix, paths.memoryDir);
  let boundary = null;
  if (paths.shallow) {
    const at = line.findIndex((c) => c.parents.length === 0);
    if (at !== -1) {
      boundary = line[at].shortSha;
      line = line.slice(0, at);
    }
  }
  return { line: line.slice(0, cap), truncated: line.length > cap, boundary };
}
function noteShallow(read, notes) {
  if (read.boundary) notes.push(`shallow clone: history before ${read.boundary} is not available; memory below it is not attributed`);
}
var landedAt = (groups, landed) => groups.map((g) => ({ ...g, landed: landed(g) }));
function firstParentLine(root, heads) {
  const out = git(root, ["rev-list", "--first-parent", ...heads]);
  return out === null ? null : out.split("\n").map((l) => l.trim()).filter((l) => SHA.test(l));
}
function landingMerge(root, defHead, tip) {
  const fp = firstParentLine(root, [defHead]);
  if (!fp?.length) return null;
  let lo = 0, hi = fp.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const has = isAncestor(root, tip, fp[mid]);
    if (has === null) return null;
    if (has) lo = mid;
    else hi = mid - 1;
  }
  return isAncestor(root, tip, fp[lo]) ? fp[lo] : null;
}
function landingOn(root, head, tip) {
  const merge = landingMerge(root, head, tip);
  const parents = merge ? git(root, ["rev-list", "--parents", "-n1", merge])?.trim().split(/\s+/).slice(1) ?? [] : [];
  if (!merge || parents.length < 2 || !SHA.test(parents[0]) || isAncestor(root, tip, parents[0]) !== false) return null;
  return { merge, first: parents[0] };
}
function defaultHeads(root, def) {
  const local = commitOf(root, `refs/heads/${def.name}`);
  return [.../* @__PURE__ */ new Set([def.head, ...local ? [local] : []])];
}
var MAX_NESTING = 4;
function sidesOf(ctx, c, exclude) {
  const key = [c.sha, ...exclude].join(" ");
  const known = ctx.sides.get(key);
  if (known) return known;
  const sides = [];
  for (let k = 1; k < c.parents.length; k++) {
    const side = lineOf(ctx.root, [c.parents[k], `^${c.parents[0]}`, ...c.parents.slice(1, k).map((p) => `^${p}`), ...exclude], SIDE_LINE_CAP, ctx.paths);
    if (!side) {
      ctx.notes.push(`${c.shortSha}: the merged side could not be read; it is treated as bringing nothing in`);
      sides.push([]);
      continue;
    }
    if (side.truncated) ctx.notes.push(`${c.shortSha}: only the newest ${SIDE_LINE_CAP} commits of the merged side were searched`);
    noteShallow(side, ctx.notes);
    sides.push(side.line);
  }
  ctx.sides.set(key, sides);
  return sides;
}
var owner = (ctx, exclude, depth) => (c) => c.parents.length >= 2 && (depth >= MAX_NESTING || sidesOf(ctx, c, exclude).some((s) => s.length > 0));
function withMergedSides(ctx, line, exclude, depth = 0) {
  const owns = owner(ctx, exclude, depth);
  const own = attributeLine(line, owns);
  const out = own.filter((g) => g.commit === null);
  for (const c of line) {
    const mine = own.find((g) => g.commit?.sha === c.sha);
    if (mine) out.push(mine);
    if (c.memoryOnly || !owns(c)) continue;
    if (depth >= MAX_NESTING) {
      ctx.notes.push(`${c.shortSha}: merges nested more than ${MAX_NESTING} deep were not expanded`);
      continue;
    }
    sidesOf(ctx, c, exclude).forEach((side, i) => {
      if (!side.length) return;
      const inner = [`^${c.parents[0]}`, ...c.parents.slice(1, i + 1).map((p) => `^${p}`), ...exclude];
      out.push(...landedAt(withMergedSides(ctx, side, inner, depth + 1), () => c.sha));
    });
  }
  return out;
}
function commitBase(root, sha) {
  const def = resolveDefaultBranch(root);
  if (!def) return { exclude: [], unsure: "no default branch resolved: a merge is read as landing whatever it brought in, a merge of the main line included" };
  const heads = defaultHeads(root, def);
  const fp = firstParentLine(root, heads);
  if (fp === null) return { exclude: [], unsure: `the history of ${def.ref} could not be read: a merge is read as landing whatever it brought in` };
  if (fp.includes(sha)) return { exclude: [], unsure: null };
  let contained = false;
  for (const h of heads) {
    if (isAncestor(root, sha, h) !== true) continue;
    contained = true;
    const l = landingOn(root, h, sha);
    if (l) return { exclude: [`^${l.first}`], unsure: null };
  }
  if (contained) return { exclude: [], unsure: `the merge that brought it into ${def.ref} was not found: a merge is read as landing whatever it brought in` };
  return { exclude: heads.map((h) => `^${h}`), unsure: null };
}
function forBranch(root, query, branch, tip, limit, paths) {
  const notes = [];
  const ctx = { root, paths, notes, sides: /* @__PURE__ */ new Map() };
  const result = (merged, groups2) => ({ query, kind: "branch", sha: tip, branch, merged, groups: groups2, notes });
  if (resolveDefaultBranch(root)?.name === branch) {
    const read2 = lineOf(root, [tip], limit, paths);
    if (!read2) throw new Error(`git could not read the history of ${branch}`);
    if (read2.truncated) notes.push(`only the newest ${limit} commits of ${branch} were searched (--limit)`);
    noteShallow(read2, notes);
    return result(null, withMergedSides(ctx, read2.line, []));
  }
  const landing = branchLanding(root, branch, tip);
  const def = landing.defaultBranch;
  const v = landing.verdict;
  if (v.status === "no-commits") {
    notes.push(`${branch} has no commits of its own on top of ${def?.ref ?? "the default branch"} (or was fast-forwarded into it); ask --for a commit instead`);
    return result(v, []);
  }
  let revs = [tip];
  let landed = () => null;
  let isLanded = v.status === "merged";
  const heads = def ? defaultHeads(root, def) : [];
  const contains = (h) => isAncestor(root, tip, h) === true;
  let localHead = def && v.status !== "merged" ? heads.find((h) => h !== def.head && contains(h)) : void 0;
  if (def && localHead && firstParentLine(root, [localHead])?.includes(tip)) {
    notes.push(`${branch} is on local ${def.name}'s own line with no merge commit to land it: it was fast-forwarded into ${def.name}, or created from it with nothing of its own (not pushed to ${def.ref} yet)`);
    localHead = void 0;
  }
  if (def && (v.status === "merged" && v.method === "ancestry" || localHead)) {
    const l = landingOn(root, localHead ?? def.head, tip);
    if (!l) {
      notes.push(`${branch} is in ${localHead ? `local ${def.name}` : def.ref}, but the merge commit that brought it in was not found; nothing is attributed`);
      return result(v, []);
    }
    if (localHead) notes.push(`${branch} landed on local ${def.name} at ${l.merge.slice(0, 7)}, not pushed to ${def.ref} yet`);
    revs = [tip, `^${l.first}`];
    landed = () => l.merge;
    isLanded = true;
  } else if (def) {
    revs = [tip, ...heads.filter((h) => !contains(h)).map((h) => `^${h}`)];
    if (landing.squash) {
      const squash = landing.squash;
      landed = () => squash;
    } else if (landing.rebase) {
      const copies = landing.rebase;
      landed = (g) => g.commit ? copies.get(g.commit.sha) ?? null : null;
    }
  } else {
    notes.push(`no default branch resolved, so the line runs back ${limit} commits (--limit) and may include history from before ${branch} forked, and a merge of the main line into it is read as landing it`);
  }
  const cap = def ? SIDE_LINE_CAP : limit;
  const read = lineOf(root, revs, cap, paths);
  if (!read) throw new Error(`git could not read the history of ${branch}`);
  if (read.truncated) notes.push(`only the newest ${cap} commits of ${branch} were searched`);
  noteShallow(read, notes);
  const groups = withMergedSides(ctx, read.line, revs.slice(1));
  const owns = owner(ctx, revs.slice(1), 0);
  if (isLanded && def && read.line.length && read.line.every((c) => !c.memoryOnly && c.parents.length >= 2 && !owns(c))) {
    notes.push(`nothing on ${branch}'s line is its own: it only synced ${def.name}, or its commits reached ${def.ref} earlier through another branch's landing; ask --for ${def.name} to see where that memory landed`);
  }
  return result(v, isLanded ? landedAt(groups, landed) : groups);
}
function forCommit(root, query, sha, limit, paths) {
  const notes = [];
  const base = commitBase(root, sha);
  const read = lineOf(root, [sha, ...base.exclude], limit, paths);
  if (!read?.line.length) throw new Error(`git could not read the history of ${query}`);
  const [head, ...rest] = read.line;
  const result = (groups) => ({ query, kind: "commit", sha, branch: null, merged: null, groups, notes });
  if (head.memoryOnly) {
    notes.push(`${head.shortSha} is a memory commit, not a feature commit; ask --for the branch it was made on to see where it belongs`);
    return result([]);
  }
  noteShallow(read, notes);
  const ctx = { root, paths, notes, sides: /* @__PURE__ */ new Map() };
  const owns = owner(ctx, base.exclude, 0);
  const transparent = (c) => c.parents.length >= 2 && !owns(c);
  if (transparent(head)) {
    notes.push(`${head.shortSha} brings in nothing new to this line (a sync merge); its memory belongs to the next code commit`);
    return result([]);
  }
  const end = rest.findIndex((c) => !c.memoryOnly && !transparent(c));
  if (end === -1 && read.truncated) notes.push(`no earlier code commit within ${limit} commits (--limit); older memory was not searched`);
  const segment = [head, ...end === -1 ? rest : rest.slice(0, end)];
  if (base.unsure && segment.some((c) => c.parents.length >= 2)) notes.push(base.unsure);
  return result(withMergedSides(ctx, segment, base.exclude));
}
function memoryFor(root, query, opts = {}) {
  const limit = opts.limit && opts.limit > 0 ? Math.floor(opts.limit) : 100;
  const prefix = git(root, ["rev-parse", "--show-prefix"], 1e4)?.trim() ?? "";
  const shallow = git(root, ["rev-parse", "--is-shallow-repository"], 1e4)?.trim() === "true";
  const paths = { prefix, memoryDir: `${prefix}.hunch/`, shallow };
  const pointer = query === "HEAD" || query === "@" || query.endsWith("/HEAD");
  if (!query.startsWith("-") && query !== "HEAD" && query !== "@") {
    const full = (git(root, ["rev-parse", "--symbolic-full-name", "--end-of-options", query], 1e4) ?? "").split(/\s+/).filter((l) => l && l !== "--end-of-options");
    const ref = full.length === 1 ? full[0] : "";
    const name = ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : ref.startsWith("refs/remotes/origin/") ? ref.slice("refs/remotes/origin/".length) : "";
    const tip = name && name !== "HEAD" ? commitOf(root, ref) : null;
    if (tip) return forBranch(root, query, name, tip, limit, paths);
    if (!ref && !pointer && isSafeBranchName(query)) {
      const remote = commitOf(root, `refs/remotes/origin/${query}`);
      if (remote) return forBranch(root, query, query, remote, limit, paths);
    }
  }
  const sha = query.startsWith("-") ? null : commitOf(root, query);
  if (!sha) throw new Error(`${JSON.stringify(query)} is not a branch or commit in this repository`);
  return forCommit(root, query, sha, limit, paths);
}

// src/core/autoreview.ts
var DEFAULT_MIN_REJECT_CONFIDENCE = 0.7;
function planAutoReview(drafts, allDecisions, verdicts, cfg = {}) {
  const minGrounded = cfg.minGrounded ?? READY_MIN_GROUNDED;
  const minReject = cfg.minRejectConfidence ?? DEFAULT_MIN_REJECT_CONFIDENCE;
  const plan = { accept: [], rejectDuplicate: [], rejectIrrelevant: [], keep: [] };
  for (const d of drafts) {
    const verdict = verdicts.get(d.id);
    const synth = parseSynth(d.provenance?.evidence);
    const grounded = synth.grounded;
    const base = { d, verdict, grounded };
    const injection = scanDecision(d);
    if (injection.length) {
      plan.keep.push({ ...base, action: "keep", reason: injectionReason(injection) });
      continue;
    }
    const detDup = draftDuplicateOf(d, allDecisions);
    if (detDup) {
      plan.rejectDuplicate.push({ ...base, action: "rejectDuplicate", reason: `near-duplicate of ${detDup.of.id} "${detDup.of.title}" (${Math.round(detDup.score * 100)}%)` });
      continue;
    }
    if (verdict?.duplicate_of && verdict.duplicate_of !== d.id && allDecisions.some((x) => x.id === verdict.duplicate_of && isAcceptedDuplicateAnchor(x))) {
      plan.rejectDuplicate.push({ ...base, action: "rejectDuplicate", reason: `harness: restates ${verdict.duplicate_of} \u2014 ${verdict.reason}` });
      continue;
    }
    if (verdict && !verdict.relevant && verdict.confidence >= minReject) {
      plan.rejectIrrelevant.push({ ...base, action: "rejectIrrelevant", reason: `harness: not relevant (conf ${verdict.confidence}) \u2014 ${verdict.reason}` });
      continue;
    }
    const ready = isReady(d, synth, minGrounded);
    if (ready && verdict?.relevant) {
      plan.accept.push({ ...base, action: "accept", reason: `verified + grounded ${grounded ?? "?"} \u2265 ${minGrounded}, harness-relevant \u2014 ${verdict.reason}` });
      continue;
    }
    const why = !verdict ? "not judged (no harness)" : !ready ? verdict.relevant ? "relevant but not Critic-verified/grounded \u2014 needs human confirm" : `irrelevant but low confidence (${verdict.confidence})` : "kept";
    plan.keep.push({ ...base, action: "keep", reason: why });
  }
  return plan;
}
function planMutations(plan) {
  return plan.accept.length + plan.rejectDuplicate.length + plan.rejectIrrelevant.length;
}

// src/integrations/sparse.ts
import { spawnSync as spawnSync2 } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
var git2 = (root, args, timeout = 1e4) => spawnSync2("git", ["-C", root, ...args], { encoding: "utf8", timeout, windowsHide: true, env: foreignRepoEnv(process.env) });
var FOLDERS = [".hunch", ".claude", ".codex", ".cursor", ".agents", ".windsurf", ".vscode"];
function hasSparseList(root) {
  for (let at = resolve(root); ; at = dirname(at)) {
    const dot = join(at, ".git");
    if (existsSync(dot)) {
      try {
        const dir = statSync(dot).isDirectory() ? dot : resolve(at, /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dot, "utf8"))[1]);
        return existsSync(join(dir, "info", "sparse-checkout"));
      } catch {
        return false;
      }
    }
    if (dirname(at) === at) return false;
  }
}
function foldersLeftOut(root) {
  if (!hasSparseList(root) || git2(root, ["config", "--bool", "core.sparseCheckout"]).stdout?.trim() !== "true") return [];
  const listed = git2(root, ["ls-files", "-t", "-z", "--", ...FOLDERS]).stdout ?? "";
  const out = new Set(listed.split("\0").filter((l) => l.startsWith("S ")).map((l) => l.slice(2).split("/")[0]));
  return out.has(".hunch") ? FOLDERS.filter((f) => out.has(f)) : [];
}
var isCone = (root) => git2(root, ["config", "--bool", "core.sparseCheckoutCone"]).stdout?.trim() === "true";
var addArgs = (root, folders) => ["sparse-checkout", "add", ...folders.map((f) => isCone(root) ? f : `/${f}/`)];
function leftOutLine(root) {
  const folders = foldersLeftOut(root);
  return folders.length ? `This project has a Hunch memory, but your sparse checkout leaves it out. To bring it in: git ${addArgs(root, folders).join(" ")}` : "";
}
function bringLeftOut(root, folders) {
  const r = git2(root, addArgs(root, folders), 12e4);
  return r.status === 0 && !foldersLeftOut(root).length;
}

// src/cli/reviewCommands.ts
function acceptDecision(store, d, home = decisionMemoryHome(store, d.id), arm = false) {
  const source = d.provenance.source.includes("llm_draft") ? "llm_draft+human_confirmed" : "human_confirmed";
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const next = arm ? armTripwires(d, now) : d;
  putDecisionInHome(store, { ...next, status: "accepted", provenance: { ...d.provenance, source, confidence: 0.95, last_verified: now } }, home);
  const armed = next.rejected_tripwires.filter((tw) => isHumanConfirmed(tw.provenance.source) && !isEmpty(tw.forbids)).length;
  return { source, armed, home };
}
function rejectDecision(store, d, home = decisionMemoryHome(store, d.id)) {
  if (d.status !== "proposed") throw new Error(`refusing to reject ${d.status} decision ${d.id}; review --reject only rejects proposed drafts`);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  putDecisionInHome(store, {
    ...d,
    status: "rejected",
    valid_to: d.valid_to ?? now,
    provenance: { ...d.provenance, last_verified: now }
  }, home);
  return home;
}
function printReviewItem(it) {
  const { d, synth } = it;
  const pruneNote = synth.pruned ? `  \xB7 Critic pruned ${synth.pruned} unsupported` : "";
  const synthLine = synth.raw ? `
      \u21B3 ${synth.raw}` : "";
  console.log(`  ${d.id} [${d.status}, ${d.provenance.source} ${d.provenance.confidence}]${pruneNote}
      ${d.title}
      ${d.decision.slice(0, 120)}${synthLine}`);
}
function printAutoEntry(e) {
  console.log(`  ${e.d.id}  ${e.d.title.slice(0, 66)}
      ${dim(e.reason)}`);
}
function printAutoReviewPlan(plan) {
  if (plan.accept.length) {
    console.log(`
\u2713 ACCEPT \u2014 verified, grounded, harness-relevant (${plan.accept.length}):`);
    plan.accept.forEach(printAutoEntry);
  }
  if (plan.rejectDuplicate.length) {
    console.log(`
\u2717 REJECT (duplicate) \u2014 restates an accepted record (${plan.rejectDuplicate.length}):`);
    plan.rejectDuplicate.forEach(printAutoEntry);
  }
  if (plan.rejectIrrelevant.length) {
    console.log(`
\u2717 REJECT (irrelevant) \u2014 harness judged not worth keeping (${plan.rejectIrrelevant.length}):`);
    plan.rejectIrrelevant.forEach(printAutoEntry);
  }
  if (plan.keep.length) {
    console.log(`
\u23F3 KEEP for human review (${plan.keep.length}):`);
    plan.keep.forEach(printAutoEntry);
  }
}
function registerReviewCommands(program) {
  program.command("review").description("Confirm, accept or drop one record by its id, or answer questions about imported documents.").option("--accept <id>", "promote a decision to accepted/human-confirmed (shows, then blocks, what would bring a rejected approach back)").option("--reject <id>", "reject a draft decision with a durable lifecycle tombstone").option("--confirm <id>", "countersign an agent-recorded decision (dec_\u2026) or correction (con_\u2026) as human-confirmed WITHOUT changing its status or content \u2014 the human act a capture token alone cannot stand in for").option("--confirm-file <file>", "countersign every dec_/con_ id listed in a file (- reads stdin) with one confirmation; records already signed are skipped, severities are kept").option("--unconfirm <id>", "take your countersign back: the decision (dec_\u2026) or correction (con_\u2026) is agent testimony again; status and content are untouched").option("--severity <s>", "with --confirm on a correction: the severity you grant (advisory | warning | blocking); with --unconfirm: the severity it goes back to (advisory | warning); default keeps its current severity, except blocking becomes warning").option("--json", "with --confirm or --unconfirm: print { changed, id, kind, home, before, after, flush } as one JSON object; with no action: print the review groups and draft rules as JSON").option("--approve-import <id>", "approve one exact imported ADR as human-confirmed authority").option("--decline-import <id>", "record that one exact imported ADR was reviewed and must stay advisory").option("--expected-source-hash <hash>", "exact sha256 source hash printed with the imported-ADR question").option("--expected-review-hash <hash>", "exact sha256 mapped-meaning hash printed with the imported-ADR question").option("--reviewed-by <label>", "credential-free human reviewer label for an imported-ADR answer").option("--accept-verified", "batch-accept every Critic-verified, well-grounded draft (>= --min-grounded)").option("--reject-duplicates", "batch-reject drafts that near-duplicate an accepted record (deterministic term+file similarity \u2014 hygiene, not judgment)").option("--min-grounded <n>", "grounded-ness threshold for the ready group / --accept-verified", String(READY_MIN_GROUNDED)).option("--private", "include local private/shared-overlay drafts; terminal output may contain private memory").action(async (opts) => {
    if (opts.confirm && !opts.unconfirm && !await gatePerson("approve a draft or countersign a record", opts.confirm)) return;
    if (opts.unconfirm && !opts.confirm && !await gatePerson("take back a countersign", opts.unconfirm)) return;
    const { store, root } = storeFor();
    const minGrounded = Number.isFinite(Number(opts.minGrounded)) ? Number(opts.minGrounded) : READY_MIN_GROUNDED;
    if (opts.private && !store.readsPrivate) {
      store.close();
      return fail("--private needs HUNCH_PRIVATE_DIR set to a private store");
    }
    if (store.memoryOverlayDir) opts.private = true;
    const actionCount = [opts.accept, opts.reject, opts.confirm, opts.confirmFile, opts.unconfirm, opts.approveImport, opts.declineImport, opts.acceptVerified, opts.rejectDuplicates].filter(Boolean).length;
    if (actionCount > 1) {
      store.close();
      return fail("choose exactly one review action at a time");
    }
    if (opts.severity && !opts.confirm && !opts.unconfirm) {
      store.close();
      return fail("--severity applies only with --confirm or --unconfirm on a correction");
    }
    if (opts.json && actionCount && !opts.confirm && !opts.unconfirm) {
      store.close();
      return fail("--json applies only with --confirm or --unconfirm, or with no action");
    }
    const decisions = () => opts.private ? store.allRecs("decisions") : store.json.loadAll("decisions");
    let publicGroundingChanged = false;
    const touchedHomes = /* @__PURE__ */ new Set();
    if (opts.approveImport || opts.declineImport) {
      const id = opts.approveImport ?? opts.declineImport;
      if (!await gatePerson(opts.approveImport ? "approve an imported ADR" : "decline an imported ADR", id)) {
        store.close();
        return;
      }
      if (!opts.expectedSourceHash || !opts.expectedReviewHash || !opts.reviewedBy) {
        store.close();
        return fail("an imported-ADR answer requires --expected-source-hash <hash>, --expected-review-hash <hash>, and --reviewed-by <label>");
      }
      const d = opts.private ? store.getRec("decisions", id) : store.json.get("decisions", id);
      if (!d) {
        store.close();
        return fail(`decision ${id} not found`);
      }
      try {
        const reviewed = applyImportedAdrReview(d, {
          disposition: opts.approveImport ? "approve" : "decline",
          expectedSourceHash: opts.expectedSourceHash,
          expectedReviewHash: opts.expectedReviewHash,
          reviewer: opts.reviewedBy
        });
        const home = opts.private ? decisionMemoryHome(store, id) : "public";
        putDecisionInHome(store, reviewed, home);
        touchedHomes.add(home);
        store.reindex();
        if (home === "public") {
          publicGroundingChanged = true;
          if (!publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
        }
        console.log(opts.approveImport ? `\u2713 approved ${id} for exact source ${opts.expectedSourceHash} (now human-confirmed authority)` : `\u2713 declined authority for ${id} at exact source ${opts.expectedSourceHash} (reviewed; remains advisory)`);
      } catch (error) {
        store.close();
        return fail(error instanceof Error ? error.message : String(error));
      }
    } else if (opts.confirmFile) {
      let listed;
      try {
        listed = readFileSync2(opts.confirmFile === "-" ? 0 : opts.confirmFile, "utf8");
      } catch (error) {
        store.close();
        return fail(`could not read ${opts.confirmFile}: ${error instanceof Error ? error.message : String(error)}`);
      }
      const batch = planBatchConfirm(listed, (kind, id) => opts.private ? store.getRec(kind, id) : store.json.get(kind, id));
      if (batch.signed.length) console.log(`\xB7 ${batch.signed.length} already signed, skipped`);
      for (const x of batch.skipped) console.log(`\xB7 ${x.id} skipped: ${x.why}`);
      if (!batch.ready.length) {
        store.close();
        console.log("Nothing left to sign.");
        return;
      }
      console.log(`
${batch.ready.length} to sign:`);
      for (const x of batch.ready) console.log(`  ${x.id}  ${x.label}`);
      if (!await gatePerson(`sign these ${batch.ready.length} record(s)`, `sign-${batch.ready.length}`, batch.ready.map((x) => x.id))) {
        store.close();
        return;
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const homes = /* @__PURE__ */ new Map();
      for (const x of batch.ready) {
        const home = !opts.private ? "public" : x.kind === "decisions" ? decisionMemoryHome(store, x.id) : store.getPrivateRec("constraints", x.id) ? "private" : "public";
        if (x.kind === "decisions") putDecisionInHome(store, countersignDecision(x.rec, now), home);
        else {
          const signed = countersignConstraint(x.rec, now);
          const next = signed.status === "draft" ? { ...signed, status: "active" } : signed;
          if (home === "private") store.putPrivate("constraints", next);
          else store.json.put("constraints", next);
        }
        homes.set(home, (homes.get(home) ?? 0) + 1);
      }
      store.reindex();
      if (homes.has("public") && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
      for (const [home, n] of homes) pumpMemoryHome(store, root, home, `hunch: confirm ${n} record(s)`);
      console.log(`\u2713 signed ${batch.ready.length} record(s)`);
    } else if (opts.confirm || opts.unconfirm) {
      const signing = !!opts.confirm;
      const id = opts.confirm ?? opts.unconfirm;
      const SEV = signing ? ["advisory", "warning", "blocking"] : ["advisory", "warning"];
      if (opts.severity && !SEV.includes(opts.severity)) {
        store.close();
        return fail(signing ? `--severity must be one of: ${SEV.join(", ")}` : `--unconfirm takes --severity ${SEV.join(" or ")}: an unconfirmed rule cannot block edits`);
      }
      const severity = opts.severity;
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const d = opts.private ? store.getRec("decisions", id) : store.json.get("decisions", id);
      const c = d ? void 0 : opts.private ? store.getRec("constraints", id) : store.json.get("constraints", id);
      if (!d && !c) {
        store.close();
        return fail(`no decision or constraint ${id} found${opts.private ? "" : " in the public home (add --private for overlay records)"}`);
      }
      if (!signing && !isHumanConfirmed((d ?? c).provenance.source)) {
        store.close();
        return fail(`${id} is not confirmed; there is no signature to take back`);
      }
      let home;
      let after;
      if (d) {
        if (severity) {
          store.close();
          return fail(`--severity applies only when ${signing ? "confirming" : "unconfirming"} a correction (con_\u2026), not a decision`);
        }
        if (isImportedAdrDecision(d)) {
          store.close();
          return fail(`imported ADR ${d.id} requires the hash-bound --approve-import flow shown by hunch review`);
        }
        home = opts.private ? decisionMemoryHome(store, d.id) : "public";
        after = signing ? countersignDecision(d, now) : unsign(d, false);
        putDecisionInHome(store, after, home);
        if (!opts.json) {
          console.log(signing ? `\u2713 confirmed decision ${id} as human_confirmed (status ${d.status} unchanged)` : `\u2713 unconfirmed decision ${id}: agent testimony again (status ${d.status} unchanged)`);
          const armed = d.rejected_tripwires.filter((tw) => isHumanConfirmed(tw.provenance.source)).length;
          if (!signing && armed) console.log(`  \u26A0 ${armed} rejected approach(es) a person confirmed are still blocked from coming back: unconfirming the decision doesn't change that.`);
        }
      } else {
        home = opts.private && store.getPrivateRec("constraints", id) ? "private" : "public";
        const signed = signing ? countersignConstraint(c, now, severity) : { ...unsign(c, false), severity: severity ?? (c.severity === "blocking" ? "warning" : c.severity) };
        const next = signing && signed.status === "draft" ? { ...signed, status: "active" } : signed;
        after = next;
        if (home === "private") store.putPrivate("constraints", next);
        else store.json.put("constraints", next);
        const repoWide = next.scope.length === 1 && next.scope[0] === "**";
        if (!opts.json && signing) {
          console.log(`\u2713 confirmed ${next.severity} constraint ${id} as human_confirmed (scope: ${next.scope.join(", ")})`);
          for (const old of replacedRules(store, id)) console.log(`  \u26A0 it was recorded to replace ${old.id} ("${old.statement}"), which still counts too. To end that one: hunch replace ${old.id} --with ${id} --reason "<why>"`);
          if (next.severity === "blocking" && repoWide && effectiveForbids(next)) console.log("  \u26A0 repo-wide blocking rule: at strict firmness it denies any edit that breaks it, and hunch check --strict fails.");
        } else if (!opts.json) {
          console.log(`\u2713 unconfirmed ${next.severity} constraint ${id}: agent testimony again (scope: ${next.scope.join(", ")})`);
        }
      }
      store.reindex();
      if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
      const flush = pumpMemoryHome(store, root, home, `hunch: ${signing ? "confirm" : "unconfirm"} ${id}`);
      if (opts.json) console.log(JSON.stringify({ changed: true, id, kind: d ? "decision" : "constraint", home, before: d ?? c, after, flush }));
    } else if (opts.accept) {
      const d = opts.private ? store.getRec("decisions", opts.accept) : store.json.get("decisions", opts.accept);
      if (d?.alternatives_rejected.length && !isImportedAdrDecision(d)) {
        console.log(`Accepting ${d.id} "${d.title}" also ${tripwiresOf(d).length ? "blocks a change that brings a rejected approach back" : "blocks nothing"}:`);
        for (const l of watchLines(d)) console.log(`  ${l}`);
      }
      if (!await gatePerson("accept a draft", opts.accept)) {
        store.close();
        return;
      }
      if (!d) {
        store.close();
        return fail(`decision ${opts.accept} not found`);
      }
      if (isImportedAdrDecision(d)) {
        store.close();
        return fail(`imported ADR ${d.id} requires the hash-bound --approve-import flow shown by hunch review`);
      }
      const { source, armed, home } = acceptDecision(store, d, opts.private ? decisionMemoryHome(store, d.id) : "public", true);
      touchedHomes.add(home);
      store.reindex();
      if (home === "public") {
        publicGroundingChanged = true;
        if (!publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
      }
      console.log(`\u2713 accepted ${opts.accept} (now ${source}, confidence 0.95${armed ? `, ${armed} rejected approach(es) now blocked from coming back` : ""})`);
    } else if (opts.reject) {
      if (!await gatePerson("reject a draft", opts.reject)) {
        store.close();
        return;
      }
      const d = opts.private ? store.getRec("decisions", opts.reject) : store.json.get("decisions", opts.reject);
      if (!d) {
        store.close();
        return fail(`decision ${opts.reject} not found`);
      }
      if (d.status !== "proposed") {
        store.close();
        return fail(`refusing to reject ${d.status} decision ${d.id}; review --reject only rejects proposed drafts`);
      }
      touchedHomes.add(rejectDecision(store, d, opts.private ? decisionMemoryHome(store, d.id) : "public"));
      store.reindex();
      console.log(`\u2713 rejected ${d.id} (lifecycle retained for history and team sync)`);
    } else if (opts.rejectDuplicates) {
      if (!await gatePerson("reject duplicate drafts", "reject-duplicates", decisions().filter((d) => d.status === "proposed").map((d) => d.id))) {
        store.close();
        return;
      }
      const all = decisions();
      const drafts = all.filter((d) => d.status === "proposed" && !d.provenance.source.includes("human_confirmed"));
      const dupes = drafts.map((d) => ({ d, m: draftDuplicateOf(d, all) })).filter((x) => !!x.m);
      if (!dupes.length) {
        console.log("\u2713 No near-duplicate drafts.");
      } else {
        let rejected = 0;
        for (const { d, m } of dupes) {
          touchedHomes.add(rejectDecision(store, d, opts.private ? decisionMemoryHome(store, d.id) : "public"));
          rejected++;
          console.log(`  \u2717 ${d.id} \u2014 "${d.title}"
      duplicate of ${m.of.id} \u2014 "${m.of.title}" (${Math.round(m.score * 100)}%)`);
        }
        store.reindex();
        console.log(`
\u2713 Rejected ${rejected} duplicate draft(s). Accepted records untouched.`);
      }
    } else if (opts.acceptVerified) {
      if (!await gatePerson("accept verified drafts", "accept-verified", decisions().filter((d) => d.status === "proposed").map((d) => d.id))) {
        store.close();
        return;
      }
      const proposed = decisions().filter((d) => d.status === "proposed");
      const { ready: verified } = partitionReview(proposed, minGrounded);
      const ready = verified.filter((it) => {
        const hits = scanDecision(it.d);
        if (hits.length) console.log(`  \u26A0 skipped ${it.d.id} \u2014 ${injectionReason(hits)} (hunch review --accept ${it.d.id} after reading it)`);
        return !hits.length;
      });
      if (!ready.length) {
        console.log(`\u2713 No Critic-verified drafts at grounded \u2265 ${minGrounded} to batch-accept.`);
      } else {
        let armedTotal = 0;
        for (const it of ready) {
          const accepted = acceptDecision(store, it.d, opts.private ? decisionMemoryHome(store, it.d.id) : "public");
          touchedHomes.add(accepted.home);
          if (accepted.home === "public") publicGroundingChanged = true;
          armedTotal += accepted.armed;
        }
        store.reindex();
        if (publicGroundingChanged && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
        console.log(`\u2713 accepted ${ready.length} verified draft(s). What they rejected goes on as a warning${armedTotal ? ` (${armedTotal} confirmed before still block)` : ""}; to block it, look at one with hunch review --accept <id>.`);
        for (const it of ready) console.log(`   ${it.d.id}  grounded=${it.synth.grounded ?? "?"}  ${it.d.title}`);
      }
    } else {
      const allDecisions = decisions();
      const imported = pendingImportedAdrReviews(allDecisions);
      const told = new Map(store.told(allDecisions).map((d) => [d.id, d]));
      const drafts = allDecisions.filter((d) => isReviewDraft(d) && told.get(d.id).status === "proposed").map((d) => ({ ...d, title: told.get(d.id).title }));
      const { ready, scrutiny } = partitionReview(drafts, minGrounded);
      const draftRules = (opts.private ? store.allRecs("constraints") : store.recs("constraints")).filter((c) => c.status === "draft");
      if (opts.json) {
        console.log(JSON.stringify(reviewJson({ imported, ready, scrutiny, rules: draftRules, minGrounded }), null, 2));
      } else if (!ready.length && !scrutiny.length && !imported.length) {
        console.log(`\u2713 No ${draftRules.length ? "decision " : ""}drafts awaiting review.`);
      } else {
        if (imported.length) {
          const d = imported[0];
          const sourceHash = importedAdrSourceHash(d);
          const reviewHash = importedAdrReviewHash(d);
          console.log(`\u2696 ${imported.length} imported live ADR(s) need a human answer (one at a time):
`);
          console.log(`  ${d.id}  ${d.title}`);
          console.log(`      ${d.related_files[0] ?? "source unknown"}  source ${sourceHash}  review ${reviewHash}`);
          console.log(`      ${d.decision.slice(0, 180)}`);
          console.log("\n  Approve as human-confirmed authority, or decline and keep advisory?");
          console.log(`  Approve: hunch review --approve-import ${d.id} --expected-source-hash ${sourceHash} --expected-review-hash ${reviewHash} --reviewed-by <you>`);
          console.log(`  Decline: hunch review --decline-import ${d.id} --expected-source-hash ${sourceHash} --expected-review-hash ${reviewHash} --reviewed-by <you>
`);
        }
        if (ready.length) {
          console.log(`\u2713 ${ready.length} ready to confirm \u2014 Critic-verified, grounded \u2265 ${minGrounded} (best first):
`);
          for (const it of ready) printReviewItem(it);
          console.log(`
   Batch-confirm all: hunch review --accept-verified
`);
        }
        if (scrutiny.length) {
          console.log(`\u26A0 ${scrutiny.length} need scrutiny \u2014 unverified / low-grounded (lowest confidence first):
`);
          const all = decisions();
          let dupCount = 0;
          for (const it of scrutiny) {
            printReviewItem(it);
            const m = draftDuplicateOf(all.find((d) => d.id === it.d.id) ?? it.d, all);
            if (m) {
              dupCount++;
              console.log(`      \u26A0 likely DUPLICATE of ${m.of.id} \u2014 "${m.of.title}" (${Math.round(m.score * 100)}%)`);
            }
          }
          if (dupCount) console.log(`
   Batch-reject the ${dupCount} duplicate(s): hunch review --reject-duplicates`);
        }
        console.log(`
Accept: hunch review --accept <id>   Reject: hunch review --reject <id>   Confirm (sign, keep status): hunch review --confirm <id>`);
      }
      if (draftRules.length && !opts.json) console.log(`${draftRules.length} draft rule(s) only warn until you sign them: hunch signoff --all`);
    }
    if (touchedHomes.size) pumpMemoryHomes(store, root, touchedHomes, "hunch: review decision lifecycle");
    store.close();
  });
  program.command("auto-review").description("Let your assistant sort old drafts.").option("--apply", "execute the plan (accept/reject) only after a complete requested harness batch; person-only, since accepting confirms drafts. Without it, print the plan and change nothing.").option("--min-grounded <n>", "grounded-ness threshold for the auto-accept gate", String(READY_MIN_GROUNDED)).option("--min-reject-confidence <n>", "minimum harness confidence to DELETE an irrelevant draft (else kept for a human)", "0.7").option("--no-llm", "skip the harness judgment (dedup + grounding only \u2014 no relevance deletion)").option("--private", "include local private/shared-overlay drafts; private drafts are never sent to an LLM judge").action(async (opts) => {
    const { store, root } = storeFor();
    try {
      if (opts.private && !store.readsPrivate) return fail("--private needs HUNCH_PRIVATE_DIR set to a private store");
      const minGrounded = Number.isFinite(Number(opts.minGrounded)) ? Number(opts.minGrounded) : READY_MIN_GROUNDED;
      const minRejectConfidence = Number.isFinite(Number(opts.minRejectConfidence)) ? Number(opts.minRejectConfidence) : 0.7;
      const all = opts.private ? store.allRecs("decisions") : store.json.loadAll("decisions");
      const drafts = all.filter(isReviewDraft);
      if (!drafts.length) {
        console.log("\u2713 No drafts to auto-review.");
        return;
      }
      const verdicts = /* @__PURE__ */ new Map();
      const judgmentRequested = opts.llm !== false && !opts.private;
      const judgmentFailures = [];
      if (judgmentRequested) {
        const provider = await selectProvider({ root });
        if (provider.judgeDraft) {
          const existing = all.filter(isAcceptedDuplicateAnchor).map((d) => ({ id: d.id, title: d.title, decision: d.decision }));
          console.log(`Judging ${drafts.length} draft(s) via ${provider.name} (subscription)\u2026`);
          for (const d of drafts) {
            try {
              verdicts.set(d.id, await provider.judgeDraft(d, existing.filter((e) => e.id !== d.id)));
            } catch (e) {
              const error = (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").trim();
              judgmentFailures.push({ id: d.id, error: error.slice(0, 240) || "unknown provider failure" });
            }
          }
        } else {
          console.log(dim("No LLM synthesis provider available \u2014 relevance judgment skipped (dedup + grounding only)."));
          judgmentFailures.push(...drafts.map((d) => ({ id: d.id, error: "no subscription relevance judge available" })));
        }
      } else if (opts.private && opts.llm !== false) {
        console.log(dim("Private review stays local \u2014 harness judgment skipped (dedup + grounding only)."));
      }
      const plan = planAutoReview(drafts, all, verdicts, { minGrounded, minRejectConfidence });
      printAutoReviewPlan(plan);
      if (judgmentRequested) {
        const coverage = `${verdicts.size}/${drafts.length} judged`;
        if (judgmentFailures.length) {
          console.error(`
\u26A0 Incomplete harness batch: ${coverage}; ${judgmentFailures.length} failure(s).`);
          for (const failure of judgmentFailures.slice(0, 5)) console.error(`   ${failure.id}: ${failure.error}`);
          if (judgmentFailures.length > 5) console.error(`   \u2026 ${judgmentFailures.length - 5} more failure(s)`);
        } else {
          console.log(`
\u2713 Harness batch complete: ${coverage}.`);
        }
      }
      if (!opts.apply) {
        const n = planMutations(plan);
        console.log(`
${dim(`Dry run \u2014 nothing changed. Re-run with --apply to ${n ? `apply ${n} change(s)` : "confirm (no changes)"}.`)}`);
        return;
      }
      if (judgmentRequested && judgmentFailures.length) {
        fail(`incomplete harness batch (${verdicts.size}/${drafts.length} judged); no changes applied. Re-run when the provider is healthy, or explicitly choose deterministic-only triage with --no-llm --apply.`);
        return;
      }
      if (planMutations(plan) && !await gatePerson("apply an auto-review plan (accept/reject drafts)", "auto-review", [...plan.accept, ...plan.rejectDuplicate, ...plan.rejectIrrelevant].map((e) => e.d.id))) return;
      let accepted = 0, rejected = 0, armedTotal = 0, publicAccepted = false;
      const touchedHomes = /* @__PURE__ */ new Set();
      for (const e of plan.accept) {
        const result = acceptDecision(store, e.d, opts.private ? decisionMemoryHome(store, e.d.id) : "public");
        touchedHomes.add(result.home);
        if (result.home === "public") publicAccepted = true;
        armedTotal += result.armed;
        accepted++;
      }
      for (const e of [...plan.rejectDuplicate, ...plan.rejectIrrelevant]) {
        touchedHomes.add(rejectDecision(store, e.d, opts.private ? decisionMemoryHome(store, e.d.id) : "public"));
        rejected++;
      }
      if (accepted || rejected) {
        store.reindex();
        if (publicAccepted && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
        pumpMemoryHomes(store, root, touchedHomes, "hunch: auto-review decision lifecycle");
      }
      console.log(`
\u2713 auto-review applied: ${accepted} accepted${armedTotal ? ` (${armedTotal} rejected approach(es) confirmed before still block)` : ""}, ${rejected} rejected, ${plan.keep.length} kept for review.`);
    } finally {
      store.close();
    }
  });
  program.command("mcp").description("Start the tools for an assistant. Your assistant runs this.").option("--root <dir>", "serve exactly this store or served partition and ignore the client's workspace roots and cwd hints").action(async (opts) => {
    const { startServer } = await import("./shared-I25DHACM.js");
    if (opts.root) {
      const pinned = resolve2(opts.root);
      if (!isDir(join2(pinned, ".hunch"))) throw new Error(`--root ${pinned} has no .hunch/ store`);
      await startServer(pinned, { pinned: true });
      return;
    }
    const here = findRoot();
    const away = unconnectedTeam(here) ? UNCONNECTED_LINE : leftOutLine(here);
    if (away) {
      const [{ McpServer }, { StdioServerTransport }] = await Promise.all([import("./shared-3NHDEBWI.js"), import("./shared-4QHV64D4.js")]);
      console.error(`[hunch-mcp] ${away}`);
      const idle = new McpServer({ name: "hunch", version: HUNCH_VERSION }, { instructions: away, capabilities: { tools: {} } });
      idle.server.setRequestHandler((await import("./shared-CNXCP7W3.js")).ListToolsRequestSchema, () => ({ tools: [] }));
      await idle.connect(new StdioServerTransport());
      return;
    }
    await startServer(process.cwd());
  });
  program.command("migrate").description("Bring the records to the current format.").action(() => {
    const { root, store } = storeFor();
    const paths = store.unified && store.privateDir ? hunchPathsForDir(store.privateDir) : hunchPaths(root);
    const target = store.unified ? new JsonStore(paths) : store.json;
    const from = readManifest(paths).schema_version;
    if (from > SCHEMA_VERSION) {
      store.close();
      return fail(`.hunch/ is schema v${from}, newer than this hunch (v${SCHEMA_VERSION}). Upgrade hunch.`);
    }
    if (from === SCHEMA_VERSION) {
      writeManifest(paths, SCHEMA_VERSION);
      pumpMemoryHome(store, root, store.unified ? "private" : "public", `hunch: stamp schema v${SCHEMA_VERSION}`);
      console.log(`\u2713 Already at schema v${SCHEMA_VERSION} \u2014 nothing to migrate.`);
      store.close();
      return;
    }
    const res = target.persistMigration();
    writeManifest(paths, res.version);
    store.reindex();
    pumpMemoryHome(store, root, store.unified ? "private" : "public", `hunch: migrate schema v${from} to v${res.version}`);
    console.log(`\u2713 Migrated v${from} \u2192 v${res.version}: ${res.migrated} record(s) upgraded.`);
    if (res.skipped) {
      console.warn(`\u26A0 ${res.skipped} record(s) could not be migrated. They are preserved on disk in their old shape under .hunch/ for manual recovery; the schema stays at v${res.version}, so re-running \`hunch migrate\` after a fix completes the migration to v${SCHEMA_VERSION}.`);
    }
    if (res.invalid) {
      console.warn(`\u26A0 ${res.invalid} record(s) are invalid or unreadable and no pending migration applies to them. They were left untouched under .hunch/; fix them by hand.`);
    }
    store.close();
  });
  program.command("reconcile-topics", { hidden: true }).description("Find topics with two current decisions. `hunch drift` does this now.").action(() => {
    console.error("hunch reconcile-topics is part of `hunch drift` now; put that in its place.");
    const { store } = storeFor();
    try {
      const collisions = topicCollisions(store.told());
      if (collisions.size === 0) {
        console.log("\u2713 No topic collisions \u2014 every topic has at most one live decision.");
        return;
      }
      console.error(`\u26A0 ${collisions.size} topic(s) have more than one live decision \u2014 the graph cannot say which is current. Resolve each (supersede one, or split the topic):
`);
      for (const [topic, decs] of collisions) {
        console.error(`  topic "${topic}":`);
        for (const d of decs) console.error(`    - ${d.id} \u2014 "${bareTitle(d.title)}" (${d.status})`);
      }
      console.error(`
${TOPIC_ADVICE}`);
      process.exitCode = 1;
    } finally {
      store.close();
    }
  });
  program.command("escalations").description("List what only a person can decide now.").option("--json", "emit the escalation entries as JSON (the VS Code panel's data source)").action(async (opts) => {
    const { store, root } = storeFor();
    try {
      const items = await openQuestions(store, root);
      const actionable = actionableEscalations(items);
      if (opts.json) {
        console.log(JSON.stringify(items));
        if (actionable.length) process.exitCode = 1;
        return;
      }
      if (!items.length) {
        console.log("\u2713 Nothing needs your decision: the memory does not contradict itself.");
        return;
      }
      console.log(`${escalationHeadline(items, "cli")}
`);
      for (const e of items) {
        console.log(`  ${e.actionable === false ? "\xB7" : "\u2696"} ${e.question}`);
        console.log(`      ${dim(e.detail)}`);
        console.log(`      ${dim("\u2192 " + e.resolution)}
`);
      }
      process.exitCode = actionable.length ? 1 : 0;
    } finally {
      store.close();
    }
  });
  program.command("log").description("Show every change to the memory, newest first.").option("--json", "emit the moves as JSON for tooling").option("-n, --limit <n>", "max moves to show", "100").option("--diff <sha>", "print one move's .hunch/ diff (the click-through), instead of the list").option("--for <commit|branch>", "group the memory by the feature commit it led to, for one commit or branch (--limit caps the commits searched on the default branch or below a commit; feature branches are searched back to where they fork, up to 500 commits)").action((opts) => {
    const root = findRoot();
    if (!isGitRepo(root)) return fail("not a git repo \u2014 the memory timeline needs git history.");
    if (opts.diff) {
      process.stdout.write(memoryMoveDiff(opts.diff, root));
      return;
    }
    const limit = Number.isFinite(Number(opts.limit)) ? Number(opts.limit) : 100;
    const icon = { capture: "\u271A", adopt: "\u2713", supersede: "\u21BB", prune: "\u2717", repair: "\u{1F527}", edit: "\u2022" };
    const line = (m, indent = "") => {
      const ids = [...m.decisionIds, ...m.otherIds].slice(0, 4).join(",");
      return `${indent}${m.date.slice(0, 10)}  ${icon[m.kind]} ${m.kind.padEnd(9)} ${m.shortSha}  ${m.subject.slice(0, 60)}${ids ? "  " + dim(ids) : ""}`;
    };
    if (opts.for !== void 0) {
      let r;
      try {
        r = memoryFor(root, opts.for, { limit });
      } catch (e) {
        return fail(e.message);
      }
      if (opts.json) {
        console.log(JSON.stringify(r));
        return;
      }
      const v = r.merged;
      const how = !v ? "" : v.status === "merged" ? ` \u2014 merged (${v.method}${v.pr ? `, PR #${v.pr}` : ""})` : ` \u2014 ${v.status}`;
      console.log(`${r.kind === "branch" ? r.branch : r.sha.slice(0, 12)}${how}`);
      if (!r.groups.length) console.log(dim("  No memory attributed."));
      for (const g of r.groups) {
        const landed = g.landed ? dim(`  \u2192 landed ${g.landed.slice(0, 7)}`) : "";
        console.log(g.commit ? `  \u25CF ${g.commit.shortSha}  ${g.commit.subject.slice(0, 60)}${landed}` : `  \u25CB after the last code commit${g.landed ? "" : " (in progress)"}${landed}`);
        for (const m of g.moves) console.log(line(m, "      "));
      }
      for (const note of r.notes) console.log(dim(`  note: ${note}`));
      return;
    }
    const moves = parseMemoryLog(gitMemoryLog(root, limit));
    if (opts.json) {
      console.log(JSON.stringify(moves));
      return;
    }
    if (!moves.length) {
      console.log("No memory moves yet \u2014 nothing has changed .hunch/.");
      return;
    }
    for (const m of moves) console.log(line(m));
  });
  program.command("repair").description("Follow renamed files after a commit.").argument("[sha]", "commit whose renames to heal (default: HEAD)").option("--apply", "rewrite the bindings (auto-commits each touched store as a `repair` move)").action((sha, opts) => {
    const { store, root } = storeFor();
    try {
      if (!isGitRepo(root)) return fail("repair needs a git repo.");
      if (sha && !revExists(sha, root)) return fail(`no commit "${sha}" in this repository`);
      const res = runRepair(store, root, commitMoves(sha ?? headSha(root), root), !!opts.apply);
      if (!res) {
        console.log("\u2713 Nothing to repair \u2014 the commit renamed nothing that memory names.");
        return;
      }
      const total = res.plan.rewrites.length + res.policyRewrites.length;
      console.log(`${res.applied ? "\u2713 Repaired" : "Would repair"} ${total} binding(s):`);
      for (const r of res.plan.rewrites) console.log(`  ${r.id}  ${r.field}: ${r.grows ? "also" : `${r.from} \u2192`} ${r.to}`);
      for (const r of res.policyRewrites) console.log(`  ${r.id}  ${r.field}: ${r.from} \u2192 ${r.to}`);
      if (res.policyRewrites.length && res.applied) console.log(dim("\nRepaired policies need a fresh proof \u2014 they ask via `hunch escalations`."));
      if (!res.applied) console.log(dim("\nDry run \u2014 nothing changed. Re-run with --apply."));
    } finally {
      store.close();
    }
  });
  program.command("repair-provenance").description("Reconnect decisions to commits after a squash merge.").option("--apply", "apply the reviewed queued candidates (requires --expect; does not scan for new matches)").option("--expect <hash>", "exact queue review hash printed by the preview or escalation; required for --apply/--drop").option("--only <dec_id>", "with --apply, rewrite only this decision id; everything else stays queued untouched").option("--drop <dec_id>", "reject the queued match for this decision id without applying it; tombstoned so an identical future match for the same still-orphaned commit does not resurface (a genuinely different candidate still can)").option("--from-hook", "invoked by the git post-merge hook").option("--quiet", "minimal output").option("--range <old..new>", "commit range to scan for replacement commits (default ORIG_HEAD..HEAD)").action((opts) => {
    const { store, root } = storeFor();
    try {
      if (!isGitRepo(root)) {
        if (!opts.fromHook) fail("repair-provenance needs a git repo.");
        return;
      }
      if (opts.fromHook) {
        try {
          refreshLocalIndex(store, root, { force: true });
        } catch {
        }
      }
      let oldRef = "ORIG_HEAD";
      let newRef = "HEAD";
      if (opts.range) {
        const parts = opts.range.split("..");
        if (parts.length !== 2 || !parts[0] || !parts[1]) {
          if (!opts.fromHook) fail(`--range must look like "old..new"`);
          return;
        }
        oldRef = parts[0];
        newRef = parts[1];
      }
      const rangeResolves = revExists(oldRef, root) && revExists(newRef, root);
      if (!rangeResolves && opts.range) {
        if (!opts.fromHook) fail(`range "${oldRef}..${newRef}" does not resolve in this repository`);
        return;
      }
      if (opts.fromHook) {
        const { homes: homes2 } = settleLandings(store, root);
        if (!store.workingPrivately) try {
          for (const home of catchUpMoves(store, root).homes) homes2.add(home);
        } catch {
        }
        try {
          for (const home of mendLeftConflicts(store).homes) homes2.add(home);
        } catch {
        }
        try {
          if (settleFindings(store, root, ["private"]).settled.length) {
            homes2.add("private");
            store.reindex();
          }
        } catch {
        }
        if (homes2.size) pumpMemoryHomes(store, root, homes2, "hunch: note where branch work went");
      }
      const decisions = store.recs("decisions");
      let queue = readPendingRepairs(root);
      const saveQueue = (next) => {
        queue = next;
        writePendingRepairs(root, queue);
      };
      let dropped = readDroppedRepairs(root);
      const saveDropped = (next) => {
        dropped = next;
        writeDroppedRepairs(root, dropped);
      };
      if (opts.apply || opts.drop) {
        const reviewed = withoutDropped(queue, dropped);
        const expected = commitRepairReviewHash(reviewed, withheldRewrites(root, reviewed));
        if (!opts.expect || opts.expect !== expected) {
          const target = opts.drop ?? opts.only;
          const gone = !!opts.expect && (target ? !reviewed.some((r) => r.id === target) : reviewed.length === 0);
          if (gone) {
            return fail(`repair review is stale: ${target ? `"${target}" is not` : "nothing is"} in the repair queue any more \u2014 already applied, dropped or pruned by an earlier run or another session. Nothing changed; run hunch repair-provenance to see the current queue.`);
          }
          return fail("repair review is missing or stale; run hunch repair-provenance and use its --expect hash to review the current queue.");
        }
        if (opts.fromHook) return fail("the post-merge hook may only detect repairs, never approve them.");
      }
      const activeQueue = withoutDropped(queue, dropped);
      const activeSet = new Set(activeQueue);
      const swept = queue.filter((r) => !activeSet.has(r));
      const onlySwept = !!opts.only && swept.some((r) => r.id === opts.only);
      if (swept.length) {
        saveQueue(activeQueue);
        if (!opts.quiet) console.log(`Swept ${swept.length} already-rejected match${swept.length === 1 ? "" : "es"} from the queue: ${swept.map((r) => r.id).join(", ")}`);
      }
      const dead = deadRewrites(queue, decisions);
      const onlyPruned = !!opts.only && dead.some((r) => r.id === opts.only);
      if (dead.length) {
        const deadSet = new Set(dead);
        saveQueue(queue.filter((r) => !deadSet.has(r)));
        if (!opts.quiet) console.log(`Pruned ${dead.length} dead queue ${dead.length === 1 ? "entry" : "entries"} (decision moved on, has no commit on record, or was superseded/rejected): ${dead.map((r) => r.id).join(", ")}`);
      }
      const candidates = rangeResolves && !opts.apply && !opts.drop ? mergeRangeChanges(oldRef, newRef, root) : [];
      const statusMemo = /* @__PURE__ */ new Map();
      const taggedShas = new Set(decisions.filter((d) => d.commit && recordedPatchId(d) !== null).map((d) => d.commit));
      const statusOf = (sha) => statusMemo.get(sha) ?? statusMemo.set(sha, commitRepairStatusAgainst(sha, [newRef, "HEAD"], root, { probeMissing: taggedShas.has(sha) })).get(sha);
      const orphaned = candidates.length ? orphanedCommitDecisions(decisions, statusOf) : [];
      const tip = !rangeResolves || commitRepairStatusAgainst(newRef, ["HEAD"], root) === "current" ? "HEAD" : newRef;
      const carryMemo = /* @__PURE__ */ new Map();
      const carrying = (sha) => {
        if (!carryMemo.has(sha)) carryMemo.set(sha, commitsCarrying(sha, tip, root));
        return carryMemo.get(sha);
      };
      const patchIds = orphaned.length ? commitPatchIds([...orphaned.map((d) => d.commit), ...candidates.map((c) => c.sha)], root) : /* @__PURE__ */ new Map();
      const freshPlan = candidates.length ? planCommitRepair(orphaned, candidates, (sha) => patchIds.get(sha) ?? null, (d) => statusOf(d.commit) === "missing", carrying) : { rewrites: [], records: [] };
      let freshMatches = withoutDropped(freshPlan.rewrites, dropped);
      if (freshMatches.length && (opts.fromHook || !opts.range)) {
        const tracked = trackedRecords(root, freshMatches.map((r) => r.id));
        const same = (r) => {
          const from = patchIds.get(r.from) ?? recordedPatchId(firstFor(decisions, r.id));
          return !!from && from === patchIds.get(r.to);
        };
        const inPublic = (id) => tracked.has(id) && decisionMemoryHome(store, id) === "public";
        const settled = freshMatches.filter((r) => inPublic(r.id) && (same(r) || recordArrivedIn(root, r.id).startsWith(r.to)));
        const write = opts.fromHook && !store.workingPrivately ? freshMatches.filter((r) => !inPublic(r.id) && same(r)) : [];
        const touched = /* @__PURE__ */ new Set();
        for (const r of write) {
          const d = firstFor(decisions, r.id);
          touched.add(decisionMemoryHome(store, r.id));
          store.putWhereItLives("decisions", repairDecisionCommit(d, { rewrites: [r], records: [r.id] }, isCompleteRepo(root) ? patchIds.get(r.to) ?? null : null));
        }
        if (touched.size) pumpMemoryHomes(store, root, touched, `hunch: repair ${write.length} commit reference(s) after a merge`);
        const done = /* @__PURE__ */ new Set([...settled, ...write]);
        freshMatches = freshMatches.filter((r) => !done.has(r));
      }
      if (freshMatches.length) saveQueue(mergeRewrites(freshMatches, queue));
      const sameSha = (a, b) => a.startsWith(b) || b.startsWith(a);
      const doubts = [...freshPlan.unsure ?? []];
      const contentAgrees = /* @__PURE__ */ new Set();
      if (!opts.fromHook && !opts.drop && queue.length) {
        const here = commitsExist(queue.map((r) => r.to), root);
        const ids = commitPatchIds(queue.flatMap((r) => [r.from, r.to]), root);
        const checked = queue.map((r) => {
          const d = firstFor(decisions, r.id);
          if (!d || here && !here.has(r.to)) return { was: r, now: r };
          const from = ids.get(r.from) ?? recordedPatchId(d);
          if (from && from === ids.get(r.to)) return { was: r, now: r };
          const fits = carrying(r.from);
          if (!fits) return { was: r, now: r };
          const [fit] = fits;
          if (fits.length !== 1 || !fit) {
            if (!doubts.some((x) => x.id === r.id)) doubts.push({ id: r.id, from: r.from, fits });
            return { was: r, now: null };
          }
          const now = sameSha(fit, r.to) ? r : { id: r.id, from: r.from, to: fit };
          contentAgrees.add(now);
          return { was: r, now };
        });
        const wrong = checked.filter((c) => c.now !== c.was);
        if (opts.apply && wrong.some((c) => !opts.only || c.was.id === opts.only)) {
          return fail(`the proposed commit does not carry the change of ${wrong.map((c) => c.was.id).join(", ")}. Nothing changed; run hunch repair-provenance to see the corrected list.`);
        }
        if (!opts.apply && wrong.length) saveQueue(withoutDropped(checked.flatMap((c) => c.now ?? []), dropped));
      }
      if (!opts.quiet && !opts.apply) for (const x of doubts.filter((d) => !opts.only || d.id === opts.only)) {
        console.log(`Not sure about ${x.id} (${x.from}): ${!x.fits ? "git could not compare the commits here" : x.fits.length ? `${x.fits.length} commits carry its change (${x.fits.join(", ")})` : "no commit here carries most of its change"}, so none was picked.`);
      }
      if (opts.drop) {
        const before = queue.length;
        const target = firstFor(queue, opts.drop);
        saveQueue(queue.filter((r) => r !== target));
        if (target) {
          saveDropped(addDropped([{ id: target.id, from: target.from, to: target.to }], dropped));
          saveQueue(withoutDropped(queue, dropped));
        }
        if (!opts.quiet) {
          if (queue.length === before && !target) console.log(`Nothing queued or matched for "${opts.drop}" to drop.`);
          else console.log(`Dropped "${opts.drop}" from the queue \u2014 the same match won't resurface on its own; a genuinely different candidate for this decision still can.`);
        }
        if (!opts.apply) return;
      }
      if (!queue.length) {
        if (!opts.quiet) console.log(doubts.length ? "Nothing to repair by itself." : "\u2713 Nothing to repair \u2014 no orphaned commit reference matched unambiguously, and nothing queued from an earlier run.");
        return;
      }
      const toApply = opts.only ? queue.filter((r) => r.id === opts.only) : queue;
      if (opts.only && !toApply.length) {
        if (onlySwept) {
          if (!opts.quiet) console.log(`"${opts.only}" was already rejected via --drop \u2014 nothing left to do.`);
          return;
        }
        if (onlyPruned) {
          if (!opts.quiet) console.log(`"${opts.only}" was pruned earlier in this run \u2014 nothing left to do.`);
          return;
        }
        if (doubts.some((x) => x.id === opts.only)) return;
        if (!opts.fromHook) fail(`no queued or matched entry for "${opts.only}"`);
        return;
      }
      const visibleIds = new Set(decisions.map((d) => d.id));
      const { applicable, withheld } = withheldForUnresolvableTo(toApply, commitsExist(toApply.map((r) => r.to), root));
      const applicableSet = new Set(applicable);
      const withheldSet = new Set(withheld);
      const plan = { rewrites: applicable, records: [...new Set(applicable.map((r) => r.id))] };
      const isChosen = (r) => pickRewrite(plan, r.id) === r;
      const stayReason = (r) => !visibleIds.has(r.id) ? "invisible" : withheldSet.has(r) ? "withheld" : applicableSet.has(r) && !isChosen(r) ? "duplicate" : null;
      const staysQueued = (r) => stayReason(r) !== null;
      if (!opts.apply) {
        if (!opts.quiet) {
          const stayingCount = toApply.filter(staysQueued).length;
          console.log(stayingCount > 0 ? `Would repair ${toApply.length - stayingCount} of ${toApply.length} listed:` : `Would repair ${toApply.length} commit reference(s):`);
          const previewPatchIds = commitPatchIds(toApply.flatMap((r) => [r.from, r.to]), root);
          for (const r of toApply) {
            const reason = stayReason(r);
            const recorded = firstFor(decisions, r.id);
            const fromPatch = previewPatchIds.get(r.from) ?? (recorded ? recordedPatchId(recorded) : null);
            const samePatch = !!fromPatch && fromPatch === previewPatchIds.get(r.to);
            const label = reason === "invisible" ? "not visible this run \u2014 --apply would leave it queued" : reason === "withheld" ? "proposed replacement commit doesn't resolve in this repository \u2014 --apply would leave it queued" : reason === "duplicate" ? "another queued entry for this same decision would be applied instead \u2014 --apply would leave this one queued" : samePatch ? "same patch-id: identical change" : contentAgrees.has(r) ? "the only commit that carries this change" : "file match only \u2014 the changes could not be compared; check the diff before applying";
            console.log(`  ${r.id}  ${r.from} \u2192 ${r.to}${label ? `  (${label})` : ""}`);
          }
          const reviewHash = commitRepairReviewHash(queue, withheldRewrites(root, queue));
          const only = opts.only ? ` --only ${opts.only}` : "";
          console.log(dim(`
Dry run \u2014 no decision was rewritten. Review this queue, then run hunch repair-provenance --apply${only} --expect ${reviewHash}.`));
          for (const id of new Set(toApply.map((r) => r.id))) {
            console.log(dim(`Reject: hunch repair-provenance --drop ${id} --expect ${reviewHash}`));
          }
        }
        return;
      }
      const homes = /* @__PURE__ */ new Set();
      const appliedIds = /* @__PURE__ */ new Set();
      const toPatchIds = isCompleteRepo(root) ? commitPatchIds(plan.rewrites.map((r) => r.to), root) : /* @__PURE__ */ new Map();
      for (const d of decisions) {
        const healed = repairDecisionCommit(d, plan, toPatchIds.get(pickRewrite(plan, d.id)?.to ?? "") ?? null);
        if (healed === d) continue;
        const home = decisionMemoryHome(store, d.id);
        store.putWhereItLives("decisions", healed);
        homes.add(home);
        appliedIds.add(d.id);
      }
      const resolved = resolvedRewriteIds(applicable, decisions);
      const keep = (r) => staysQueued(r) || !resolved.has(r.id);
      saveQueue(queue.filter(keep));
      if (!appliedIds.size) {
        const invisibleIds = toApply.filter((r) => stayReason(r) === "invisible").map((r) => r.id);
        const withheldIds = toApply.filter((r) => stayReason(r) === "withheld").map((r) => r.id);
        if (!opts.quiet) {
          if (invisibleIds.length) {
            console.log(`Nothing applied \u2014 none of the targeted decision(s) are visible this run (branch checkout, or a private overlay not mounted?): ${invisibleIds.join(", ")}. Left queued for a run where they are \u2014 or \`hunch repair-provenance --drop <dec_id>\` if a decision is gone for good.`);
          }
          if (withheldIds.length) {
            const subject = withheldIds.length === 1 ? "an entry whose proposed replacement commit doesn't" : "entries whose proposed replacement commits don't";
            console.log(`${invisibleIds.length ? "Also nothing" : "Nothing"} applied for ${subject} resolve in this repository: ${withheldIds.join(", ")}. Left queued \u2014 this won't self-heal on its own; \`hunch repair-provenance --drop <dec_id>\` to reject it.`);
          }
        }
        return;
      }
      store.reindex();
      const rangeLabel = opts.range ? `${oldRef}..${newRef}` : "reviewed queue";
      pumpMemoryHomes(store, root, homes, `hunch: repair ${appliedIds.size} commit reference(s) after squash-merge (${rangeLabel})`);
      if (!opts.quiet) {
        console.log(`\u2713 Repaired ${appliedIds.size} commit reference(s):`);
        for (const r of applicable) {
          if (appliedIds.has(r.id) && isChosen(r)) console.log(`  ${r.id}  ${r.from} \u2192 ${r.to}`);
        }
        const left = toApply.filter(keep);
        const plural = (n) => n === 1 ? "entry" : "entries";
        const invisibleLeft = left.filter((r) => stayReason(r) === "invisible");
        const withheldLeft = left.filter((r) => stayReason(r) === "withheld");
        const duplicateLeft = left.filter((r) => stayReason(r) === "duplicate");
        if (invisibleLeft.length) {
          console.log(`
${invisibleLeft.length} ${plural(invisibleLeft.length)} not visible this run, left queued: ${invisibleLeft.map((r) => r.id).join(", ")} \u2014 or \`hunch repair-provenance --drop <dec_id>\` if a decision is gone for good.`);
        }
        if (withheldLeft.length) {
          console.log(`
${withheldLeft.length} ${plural(withheldLeft.length)} left queued \u2014 the proposed replacement commit doesn't resolve in this repository: ${withheldLeft.map((r) => r.id).join(", ")} \u2014 \`hunch repair-provenance --drop <dec_id>\` to reject it.`);
        }
        if (duplicateLeft.length) {
          console.log(`
${duplicateLeft.length} ${plural(duplicateLeft.length)} left queued \u2014 a sibling entry for the same decision was applied instead (only the first queued match per decision is ever applied): ${duplicateLeft.map((r) => `${r.id} (${r.to})`).join(", ")}`);
        }
      }
    } catch (err) {
      if (!opts.fromHook) throw err;
    } finally {
      store.close();
    }
  });
  program.command("revert-move <sha>").description("Undo one memory commit.").action((sha) => {
    const root = findRoot();
    if (!isGitRepo(root)) return fail("not a git repo.");
    if (workingPrivately(personalDir(root))) return fail(SEEN_BY_ALL);
    if (!revertMemoryMove(sha, root)) {
      return fail(`refused to revert ${sha}: require a reachable, non-merge, append-only Hunch JSON/grounding commit and a clean checkout/index; conflicts are aborted. Nothing changed.`);
    }
    console.log(`\u2713 reverted memory move ${sha} (local; not pushed).`);
  });
  program.command("push").description("Push the current branch, memory included.").action(() => {
    const root = findRoot();
    if (!isGitRepo(root)) return fail("not a git repo.");
    if (!pushCurrentBranch(root)) return fail("push failed \u2014 no upstream, offline, or nothing to push.");
    console.log("\u2713 pushed the current branch to its remote.");
  });
  program.command("footprint").description("Show how much text Hunch adds to your assistant's conversation.").option("--json", "emit the report (hunch.footprint/1) as JSON").option("--target <file>", "file to measure the hunch_context result for (default: the file most decisions cite)").action(async (opts) => {
    const { measureFootprint } = await import("./shared-7N2F24DN.js");
    const report = await measureFootprint(findRoot(), { target: opts.target });
    if (opts.json) return console.log(JSON.stringify(report, null, 2));
    const width = Math.max(...report.surfaces.map((s) => s.id.length));
    for (const s of report.surfaces) console.log(`${s.id.padEnd(width)}  ${String(s.chars).padStart(7)}  ~${s.est_tokens}`);
    console.log("\nNot measured in-process:");
    for (const u of report.unmeasured) console.log(`\xB7 ${u}`);
    console.log(dim("\nTokens estimated as characters / 4, not a tokenizer."));
  });
}

export {
  foldersLeftOut,
  leftOutLine,
  bringLeftOut,
  registerReviewCommands
};
