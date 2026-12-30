import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  noSuchFile,
  noSuchFileFor,
  whyLine
} from "./shared-EJ72Y2NY.js";
import {
  allDesigns,
  designHome,
  knownRepoDeps
} from "./shared-MTRI6C7I.js";
import {
  formatSearchHit,
  ruleStateTag
} from "./shared-GOUCFXYC.js";
import {
  recordFailure
} from "./shared-K2XIVTGI.js";
import {
  ADR_DIR_CANDIDATES,
  ADR_FILE_RE,
  looksLikeAdr,
  mapAdrCorpus
} from "./shared-ZTS53Z5N.js";
import {
  thinkingBehind
} from "./shared-22WB4ZCY.js";
import {
  buildMadrManifest,
  exportMadrCorpus,
  isRegenerableMadr,
  renderPublicHld,
  writeMadrManifest
} from "./shared-OBWRX67J.js";
import {
  DEFAULT_HLD_EXPORT,
  LOCKS_FILE,
  LOCK_KINDS,
  answerQuestion,
  approvalState,
  approveDraft,
  canonicalSource,
  draftPath,
  exportState,
  externalAnswersNote,
  fileSha,
  importHld,
  isHunchPath,
  lockFor,
  lockablePath,
  nextQuestion,
  openCount,
  readDraft,
  readLocks,
  reimportBlock,
  removeLock,
  setLock,
  sourceSha,
  verifyLocks,
  writeDraft
} from "./shared-LXRGFP7Q.js";
import {
  isPrivateHere,
  whyJson
} from "./shared-6BQ4QAJ6.js";
import {
  fail,
  gatePerson,
  keepLifecycle,
  publicFlushCommitsGrounding,
  pumpMemoryHomes,
  signsNew,
  staleBatched,
  storeFor,
  tokenSigns
} from "./shared-X3MMPR5S.js";
import {
  dependencyNote,
  flushCapture,
  heldNotice,
  missingScopeNote,
  patternProblem,
  scopeProblem,
  signerHere,
  splitGlobs
} from "./shared-5ZEG4VDU.js";
import {
  ELSEWHERE,
  carryImportedAdrReview,
  committedRecords,
  dim,
  memoryElsewhere,
  pendingImportedAdrReviews,
  refreshExistingGrounding
} from "./shared-O2ZQAVMB.js";
import {
  PRIVATE_IN_TEAM,
  WHY_RECORD_ID,
  formatWhyRecord,
  isStateKind
} from "./shared-GYDDFVFT.js";
import {
  deriveForbids,
  effectiveForbids
} from "./shared-5NCXN4AJ.js";
import {
  asOfDate,
  firstCommitForFile,
  gitUserName
} from "./shared-HWYFA3VJ.js";
import {
  standing
} from "./shared-PK2O4M3T.js";
import {
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  constraintId
} from "./shared-XYNG3PFX.js";
import {
  liveForTopic
} from "./shared-QBC67WMA.js";
import {
  findRoot,
  hunchPaths,
  inEveryFolder,
  realpathNorm,
  repoRelativeTarget,
  safeRepoScope,
  toPosixTarget
} from "./shared-RMPEXU5T.js";

// src/cli/recordCommands.ts
import { existsSync, statSync, readFileSync, readdirSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { join, relative, dirname, resolve, isAbsolute, sep, posix } from "node:path";
import { createInterface } from "node:readline/promises";
async function confirmHuman(question) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return false;
  const here = signerHere(findRoot());
  if (!here.may) throw new Error(`${here.why}; nothing was changed`);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(`${question} [y/N] `)).trim().toLowerCase();
    return answer === "y" || answer === "yes";
  } finally {
    rl.close();
  }
}
var approver = (root, given) => {
  const name = given ?? gitUserName(root);
  if (!name) throw new Error('your name is not known here. Set it with `git config --global user.name "Your Name"`, or add --reviewed-by "Your Name"');
  return name;
};
function hldTarget(file, root) {
  return canonicalSource(root, repoRelativeTarget(resolve(file), root));
}
function hldPlace(store, root, target) {
  const { dir, own } = designHome(store, root, target);
  return own ? `kept on this machine only (you work privately, or did when it was imported). To share it: hunch work share ${target}` : dir ? `${join(dir, draftPath(target).slice(".hunch/".length))} (kept with your memory, not in this repository)` : draftPath(target);
}
function saveHldDraft(store, root, draft) {
  const { dir, own } = designHome(store, root, draft.source);
  writeDraft(root, draft, dir);
  if (dir && !own) flushCapture(store, hunchPaths(root).hunch, true, "hunch: design answers");
}
function printHldWarnings(warnings, toStderr = false) {
  for (const w of warnings) (toStderr ? console.error : console.log)(`  \u26A0 ${w}`);
}
function printQuestion(q) {
  const state = q.answer ? q.answer.skipped ? "skipped" : `answered (${q.answer.via})` : "open";
  console.log(`  ${q.id} [${q.kind}] ${state}`);
  console.log(`    ${q.question}`);
  if (q.answer && !q.answer.skipped) console.log(`    \u2192 ${q.answer.text}`);
}
function registerRecordCommands(program) {
  program.command("why").description("Explain why a file, a function or a record is the way it is.").argument("<target>", "file path, symbol name, topic, or record id (dec_/con_/bug_/fnd_/cmp_)").option("--as-of <ref>", "time-travel: what was believed as of a commit/tag/branch (e.g. v0.7.0, HEAD~5)").option("--json", "print the same data as one JSON object").action(async (target, opts) => {
    const { store, root } = storeFor();
    const asOf = opts.asOf ? asOfDate(opts.asOf, root) : void 0;
    if (opts.asOf && !asOf) return fail(`could not resolve --as-of "${opts.asOf}" to a commit (need a git repo and a valid ref)`);
    const w = store.why(target, { asOf });
    if (!asOf && !w.byId?.record) w.decisions.unshift(...liveForTopic(store.told(store.allRecs("decisions")), target).filter((d) => !w.decisions.some((x) => x.id === d.id)));
    if (!asOf && store.isQuestion(target, w)) w.constraints = [];
    const shown = new Set([...w.decisions, ...w.constraints].map((r) => r.id));
    if (opts.json) {
      const stale = new Set((await staleBatched(store, root, shown)).map((x) => x.id));
      console.log(JSON.stringify(whyJson(target, w, stale, (id) => isPrivateHere(store, id)), null, 2));
      store.close();
      return;
    }
    const priv = (id) => isPrivateHere(store, id) ? " (private)" : "";
    if (w.byId?.record) {
      if (asOf) console.log(`Why "${target}" (as of ${opts.asOf} \u2014 ${asOf.slice(0, 10)}):
`);
      const [head = "", ...rest] = formatWhyRecord(w.byId);
      console.log([head + priv(w.byId.id), ...rest, ...w.byId.record.kind === "decision" && !asOf ? thinkingBehind(store, w.byId.id) : []].join("\n"));
      store.close();
      return;
    }
    const staleIds = new Set((await staleBatched(store, root, shown)).map((s) => s.id));
    const drift = (id) => staleIds.has(id) ? " (its file changed since)" : "";
    console.log(asOf ? `Why "${target}" (as of ${opts.asOf} \u2014 ${asOf.slice(0, 10)}):
` : `Why "${target}":
`);
    if (w.decisions.length) {
      console.log("DECISIONS:");
      for (const d of w.decisions) console.log(`  \u2022 ${d.id} [${standing(d)}]${priv(d.id)}${drift(d.id)} ${d.title}
      ${whyLine(d)} \u27E8${d.provenance.source}, ${d.provenance.confidence}\u27E9`);
    }
    if (w.constraints.length) {
      const typo = asOf ? null : noSuchFileFor(root, target, w);
      if (typo) console.log(`${typo} These rules hold for every file:
`);
      console.log("CONSTRAINTS (must not break):");
      for (const c of w.constraints) console.log(`  \u2022 ${c.id} [${c.severity}${ruleStateTag(c)}]${priv(c.id)}${drift(c.id)} ${c.statement}`);
    }
    if (w.bugs.length) {
      console.log("BUG HISTORY:");
      for (const b of w.bugs) console.log(`  \u2022 ${b.id} [${b.status}]${priv(b.id)} ${b.title} \u2014 ${b.root_cause}`);
    }
    if (!w.decisions.length && !w.constraints.length && !w.bugs.length) {
      const there = w.symbols.length > 0 || existsSync(join(root, target)), noFile = there ? null : noSuchFile(root, target);
      if (w.byId || !there && WHY_RECORD_ID.test(target)) {
        console.log(w.byId ? formatWhyRecord(w.byId).join("\n") : `No record ${target}. Search the memory with: hunch query <words>`);
        process.exitCode = 1;
      } else if (memoryElsewhere(root)) console.log(ELSEWHERE);
      else if (there || noFile) console.log(noFile ?? `Nothing is recorded about this ${existsSync(join(root, target)) ? statSync(join(root, target)).isDirectory() ? "folder" : "file" : "name"}.`);
      else {
        store.reindexIfMoved();
        const hits = store.rankedSearch(target, 5), record = store.toldRecords();
        console.log(hits.length ? "It names no file, symbol, topic or record. What the memory has on it:\n" : "Nothing in the memory matches it.");
        for (const h of hits) console.log(formatSearchHit(h, isStateKind(h.kind) || h.kind === "decisions" || h.kind === "constraints" ? record(h.ref) : void 0, isPrivateHere(store, h.ref)));
      }
    }
    if (w.symbols.length) console.log(`
SYMBOLS: ${w.symbols.map((s) => `${s.name} [fan-in ${s.metrics.fan_in}, churn ${s.metrics.churn_90d}]`).join(", ")}`);
    store.close();
  });
  program.command("fragile").description("List the parts of the code most likely to break.").option("--limit <n>", "how many", "15").action((opts) => {
    const { store } = storeFor();
    const nodes = store.fragility(Number(opts.limit));
    if (!nodes.length) {
      console.log("No fragility signal yet (index the repo and accumulate bug history first).");
    } else {
      console.log("Most fragile symbols (fragility = bugs \xD7 churn \xD7 centrality):\n");
      for (const n of nodes) console.log(`  ${n.score.toFixed(2)}  ${n.name}  ${dim(n.file)}
         ${n.evidence.join(" \xB7 ") || "\u2014"}`);
    }
    store.close();
  });
  program.command("record-bug").description("Save a bug from a failing test.").requiredOption("--test <id>", "failing test id/name").requiredOption("--message <msg>", "failure message / stack").option("--private", "keep the bug and its failure text in the private overlay; uses deterministic local synthesis").action(async (opts) => {
    const { store, root } = storeFor();
    if (opts.private && !store.readsPrivate) {
      store.close();
      return fail("--private needs HUNCH_PRIVATE_DIR set to a private store");
    }
    if (opts.private && store.refusesPrivate) {
      store.close();
      return fail(PRIVATE_IN_TEAM);
    }
    store.json.ensureDirs();
    const r = await recordFailure(store, root, { test: opts.test, message: opts.message }, { private: opts.private, byPerson: tokenSigns(store, opts.private) });
    store.reindex();
    pumpMemoryHomes(store, root, r.touchedHomes, `hunch: capture ${r.bug.id}`);
    console.log(`\u2713 recorded bug ${r.bug.id} via ${r.provider}: "${r.bug.title}"${opts.private ? " [private overlay; local-only synthesis]" : ""}`);
    if (r.bug.lineage.recurrence_of) console.log(`  \u21B3 recurrence of ${r.bug.lineage.recurrence_of}`);
    if (r.constraint && r.constraintKept) console.log(`  \u21B3 kept existing guard ${r.constraint.id} unchanged (${r.constraint.status})`);
    else if (r.constraint) console.log(`  \u21B3 promoted constraint ${r.constraint.id} [${r.constraint.severity}]: ${r.constraint.statement}`);
    store.close();
  });
  program.command("lock").description("Lock approved design files, so an assistant can't change them.").argument("<files...>", "repo-relative files to lock").option("--reviewed-by <name>", "who approves these exact contents (default: your name in Git)").option("--kind <kind>", `what the file is: ${LOCK_KINDS.join(" | ")}`, "hld").option("--note <text>", "optional note stored with the lock").action(async (files, opts) => {
    const root = findRoot();
    if (!LOCK_KINDS.includes(opts.kind)) return fail(`--kind must be one of ${LOCK_KINDS.join(", ")}`);
    const targets = files.map((f) => repoRelativeTarget(resolve(f), root));
    const bad = targets.filter((t) => !lockablePath(t) || !fileSha(root, t));
    if (bad.length) return fail(`not lockable (missing, outside the repo, a glob, or under .hunch/): ${bad.join(", ")}`);
    const reg = readLocks(root);
    if (reg.corrupt) return fail(`${LOCKS_FILE} is not a valid lock registry; restore it from git first`);
    const changes = targets.filter((t) => lockFor(reg.locks, t)?.sha256 !== fileSha(root, t));
    if (!changes.length) {
      console.log("\u2713 already locked with these exact contents \u2014 nothing to do");
      return;
    }
    const relocks = changes.filter((t) => lockFor(reg.locks, t)), by = approver(root, opts.reviewedBy);
    const question = `Approve and lock ${changes.length} file(s) as ${by}?${relocks.length ? ` (re-approves new contents of ${relocks.join(", ")})` : ""}
  ${changes.join("\n  ")}
Agents will be denied any change to them.`;
    if (!await confirmHuman(question)) return fail("not locked: `hunch lock` needs a human to confirm in an interactive terminal");
    for (const t of changes) {
      const { lock, previous } = setLock(root, t, { kind: opts.kind, approvedBy: by, note: opts.note });
      console.log(`\u2713 ${previous ? "re-approved" : "locked"} ${lock.path} (${lock.sha256.slice(0, 19)}\u2026)`);
    }
    console.log(`Commit ${LOCKS_FILE} so the lock applies to everyone.`);
  });
  program.command("unlock").description("Release a locked file.").argument("<file>", "repo-relative locked file").option("--reviewed-by <name>", "who releases the lock (default: your name in Git)").action(async (file, opts) => {
    const root = findRoot();
    const target = repoRelativeTarget(resolve(file), root);
    const reg = readLocks(root);
    if (reg.corrupt) return fail(`${LOCKS_FILE} is not a valid lock registry; restore it from git first`);
    const lock = lockFor(reg.locks, target);
    if (!lock) return fail(`${target} is not locked`);
    if (!await confirmHuman(`Unlock ${lock.path} (approved by ${lock.approved_by}) as ${approver(root, opts.reviewedBy)}? Agents will be able to change it.`)) {
      return fail("not unlocked: `hunch unlock` needs a human to confirm in an interactive terminal");
    }
    removeLock(root, lock.path);
    console.log(`\u2713 unlocked ${lock.path}. Commit ${LOCKS_FILE} before handing work back to an agent.`);
  });
  program.command("locks").description("List locked files and check that they are unchanged.").option("--check", "exit non-zero if any locked file changed, went missing, or the registry is invalid").option("--json", "machine-readable output").action((opts) => {
    const root = findRoot();
    const reg = readLocks(root);
    const problems = verifyLocks(root);
    if (opts.json) {
      console.log(JSON.stringify({ locks: reg.locks.map((l) => ({ ...l, status: problems.find((p) => p.path === l.path)?.kind ?? "ok" })), registry: reg.corrupt ? "invalid" : "ok" }, null, 2));
    } else if (reg.corrupt) {
      console.log(`\u2717 ${LOCKS_FILE} is not a valid lock registry`);
    } else if (!reg.locks.length) {
      console.log("No locked files. Lock an approved HLD with: hunch lock <file>");
    } else {
      for (const l of reg.locks) {
        const status = problems.find((p) => p.path === l.path)?.kind;
        console.log(`${status ? "\u2717" : "\u2713"} ${l.path}  [${l.kind}] approved by ${l.approved_by} ${l.approved_at.slice(0, 10)}${status ? `  \u2014 ${status.toUpperCase()}` : ""}`);
      }
    }
    if (opts.check && problems.length) process.exitCode = 1;
  });
  program.command("import-hld").description("Read a design document or diagram as a draft.").argument("<file>", "repo-relative HLD file").option("--dry-run", "parse and list the questions without writing the draft").option("--json", "print the draft as JSON").action(async (file, opts) => {
    const { store, root } = storeFor();
    try {
      const target = hldTarget(file, root);
      if (!target) return fail(`cannot import ${file}: give a repo-relative file outside .hunch/`);
      let previous = null;
      try {
        previous = readDraft(root, target, designHome(store, root, target).dir);
      } catch (e) {
        return fail(e.message);
      }
      let reopen = false;
      const block = reimportBlock(root, target, previous);
      if (block && !opts.dryRun) {
        if (block.kind === "registry-corrupt") return fail(block.message);
        if (!await confirmHuman(`${target} is ${block.kind === "approved" ? `approved by ${previous?.approved?.by ?? "unknown"}` : "locked"}. Reopen it for review? Its locks are released until it is approved again.`)) {
          return fail(`not reopened: ${block.message}`);
        }
        reopen = true;
      }
      const overlay = designHome(store, root, target).dir;
      const { draft, carried, parsed } = importHld(root, target, overlay ? store.recs("components") : store.json.loadAll("components"), { reopen: reopen || !!opts.dryRun, overlay });
      if (!opts.dryRun) {
        if (reopen) {
          removeLock(root, target);
          removeLock(root, draftPath(target));
        }
        saveHldDraft(store, root, draft);
      }
      if (opts.json) {
        printHldWarnings(parsed.warnings, true);
        console.log(JSON.stringify(draft, null, 2));
        return;
      }
      printHldWarnings(parsed.warnings);
      const open = openCount(draft);
      console.log(`\u2713 ${opts.dryRun ? "dry run: parsed" : "imported"} ${target} (${draft.format}): ${draft.nodes.length} component(s), ${draft.edges.length} connection(s), ${draft.questions.length} question(s)${carried ? `, ${carried} answer(s) carried over` : ""}`);
      if (opts.dryRun) {
        for (const q of draft.questions) printQuestion(q);
        return;
      }
      if (!draft.nodes.length && draft.format !== "markdown") console.log("  \u26A0 no components found in the diagram");
      const next = nextQuestion(draft);
      if (next) {
        console.log(`
${open} open question(s). Your coding assistant asks them one at a time (hunch_hld), or answer here:`);
        console.log(`  hunch hld-answer ${target} --question ${next.id} "<answer>"`);
        console.log(`  first: ${next.question}`);
      } else {
        console.log(`
No open questions. Review and approve: hunch hld-approve ${target}`);
      }
      console.log(`Draft: ${hldPlace(store, root, target)}`);
    } catch (e) {
      return fail(e.message);
    } finally {
      store.close();
    }
  });
  program.command("hld").description("Show imported designs and their open questions.").argument("[file]", "repo-relative HLD file (omit to list every draft)").option("--json", "machine-readable output").action((file, opts) => {
    const { store, root } = storeFor();
    try {
      if (!file) {
        const drafts = allDesigns(store, root);
        if (opts.json) {
          console.log(JSON.stringify(drafts.map(({ draft: d, home }) => ({ source: d.source, status: approvalState(root, d, home), questions: d.questions.length, open: openCount(d) })), null, 2));
          return;
        }
        if (!drafts.length) {
          console.log("No HLD drafts. Import one with: hunch import-hld <file>");
          return;
        }
        for (const { draft: d, home } of drafts) {
          const state2 = approvalState(root, d, home);
          const label = state2 === "unverified" ? "approval unverified" : state2;
          console.log(`${state2 === "approved" ? "\u2713" : state2 === "unverified" ? "\u26A0" : "\u2026"} ${d.source}  [${label}] ${openCount(d)}/${d.questions.length} open${state2 === "approved" && d.approved ? `  approved by ${d.approved.by} ${d.approved.at.slice(0, 10)}` : ""}`);
        }
        return;
      }
      const target = hldTarget(file, root);
      const draft = target ? readDraft(root, target, designHome(store, root, target).dir) : null;
      if (!draft) return fail(`no HLD draft for ${file}; import it with: hunch import-hld ${file}`);
      if (opts.json) {
        console.log(JSON.stringify(draft, null, 2));
        return;
      }
      const state = approvalState(root, draft, designHome(store, root, draft.source).dir);
      console.log(`${draft.source} \u2014 "${draft.title}" [${state === "unverified" ? "approval unverified" : state}] ${draft.nodes.length} component(s), ${draft.edges.length} connection(s), ${openCount(draft)}/${draft.questions.length} question(s) open`);
      for (const q of draft.questions) printQuestion(q);
    } catch (e) {
      return fail(e.message);
    } finally {
      store.close();
    }
  });
  program.command("hld-answer").description("Answer or skip one question about a design.").argument("<file>", "repo-relative HLD file").argument("[answer...]", "the answer text").requiredOption("--question <id>", "question id (q_\u2026), from `hunch hld <file>`").option("--skip", "skip this question (the human chose not to answer)").action((file, answer, opts) => {
    const questionId = opts.question;
    const { store, root } = storeFor();
    try {
      const target = hldTarget(file, root);
      const draft = target ? readDraft(root, target, designHome(store, root, target).dir) : null;
      if (!draft) return fail(`no HLD draft for ${file}; import it with: hunch import-hld ${file}`);
      if (!opts.skip && !answer.join(" ").trim()) return fail("give the answer text, or --skip");
      const block = reimportBlock(root, draft.source, draft);
      if (block) return fail(`${block.message} Answers cannot be recorded.`);
      const via = process.stdin.isTTY && process.stdout.isTTY ? "cli" : "agent";
      const next = answerQuestion(draft, questionId, { text: answer.join(" "), skip: !!opts.skip, via });
      saveHldDraft(store, root, next);
      const q = nextQuestion(next);
      console.log(`\u2713 ${opts.skip ? "skipped" : "answered"} ${questionId}; ${openCount(next)} open`);
      if (q) console.log(`  next: ${q.id} \u2014 ${q.question}`);
      else console.log(`  All answered. Review and approve: hunch hld-approve ${next.source}`);
    } catch (e) {
      return fail(e.message);
    } finally {
      store.close();
    }
  });
  program.command("hld-approve").description("Approve a design once every question is answered.").argument("<file>", "repo-relative HLD file").option("--reviewed-by <name>", "who approves the design (default: your name in Git)").action(async (file, opts) => {
    const { store, root } = storeFor();
    try {
      const target = hldTarget(file, root);
      const draft = target ? readDraft(root, target, designHome(store, root, target).dir) : null;
      if (!draft) return fail(`no HLD draft for ${file}; import it with: hunch import-hld ${file}`);
      if (draft.source !== target) return fail(`${draftPath(target)} belongs to ${draft.source}, not ${target}`);
      if (designHome(store, root, draft.source).own) return fail(`${draft.source} is private to you, and approving it locks the file for everyone. Share it first: hunch work share ${draft.source}`);
      if (readLocks(root).corrupt) return fail(`${LOCKS_FILE} is not a valid lock registry; restore it from git first`);
      const reviewedSha = sourceSha(root, draft.source), by = approver(root, opts.reviewedBy);
      const approved = approveDraft(draft, reviewedSha, by);
      console.log(`${draft.source} \u2014 "${draft.title}": ${draft.nodes.length} component(s), ${draft.edges.length} connection(s)`);
      for (const q of draft.questions) printQuestion(q);
      const agentAnswers = draft.questions.filter((q) => q.answer?.via === "agent").length;
      const question = `
Approve this design and its ${draft.questions.length} answer(s) as ${by}?${agentAnswers ? ` (${agentAnswers} answer(s) were recorded by your coding assistant; check they are what you said)` : ""}
Both ${draft.source} and ${draftPath(draft.source)} will be locked.`;
      if (!await confirmHuman(question)) return fail("not approved: `hunch hld-approve` needs a human to confirm in an interactive terminal");
      if (readLocks(root).corrupt) return fail(`${LOCKS_FILE} is not a valid lock registry; restore it from git first`);
      if (sourceSha(root, draft.source) !== reviewedSha) return fail(`${draft.source} changed while it was being reviewed; run hld-approve again`);
      const overlay = store.memoryOverlayDir;
      saveHldDraft(store, root, approved);
      setLock(root, draft.source, { kind: draft.format === "markdown" ? "hld" : "diagram", approvedBy: by, note: overlay ? externalAnswersNote(approved) : "approved HLD", expectSha: reviewedSha });
      if (overlay) removeLock(root, draftPath(draft.source));
      else setLock(root, draftPath(draft.source), { kind: "hld", approvedBy: by, note: `answers for ${draft.source}` });
      console.log(`\u2713 approved and locked ${draft.source}`);
      console.log(`Commit ${overlay ? "" : `${draftPath(draft.source)} and `}${LOCKS_FILE}, then run \`hunch export-hld\` to refresh the standard HLD.`);
    } catch (e) {
      return fail(e.message);
    } finally {
      store.close();
    }
  });
  program.command("export-hld").description("Write one design document from the memory.").argument("[file]", "repo-relative output file", DEFAULT_HLD_EXPORT).option("--check", "write nothing; exit non-zero if the file is missing, stale, or hand-edited").option("--dry-run", "print the document instead of writing it").option("--force", "overwrite a generated file that was edited by hand").action((file, opts) => {
    const { store, root } = storeFor();
    try {
      const target = safeRepoScope(toPosixTarget(file));
      const intoStore = (t) => {
        const rel = relative(realpathNorm(join(root, ".hunch")), realpathNorm(join(root, t)));
        return isHunchPath(t) || !rel || !(rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel));
      };
      if (!target || intoStore(target)) return fail(`cannot export to ${file}: give a repo-relative path outside .hunch/`);
      const fresh = renderPublicHld(store, root);
      if (opts.dryRun) {
        process.stdout.write(fresh);
        return;
      }
      const abs = join(root, target);
      const existing = existsSync(abs) ? readFileSync(abs, "utf8") : null;
      const state = exportState(existing, fresh);
      if (opts.check) {
        const msg = {
          fresh: `\u2713 ${target} matches the graph`,
          absent: `\u2717 ${target} does not exist \u2014 run \`hunch export-hld ${target}\``,
          stale: `\u2717 ${target} is behind the graph \u2014 run \`hunch export-hld ${target}\``,
          edited: `\u2717 ${target} was edited by hand \u2014 move the change into the graph, then \`hunch export-hld ${target} --force\``,
          foreign: `\u2717 ${target} is not a Hunch-generated HLD`
        };
        console.log(msg[state]);
        if (state !== "fresh") process.exitCode = 1;
        return;
      }
      if (state === "foreign") return fail(`${target} is a hand-written file (no hunch:generated marker); export to another path`);
      if (state === "edited" && !opts.force) return fail(`${target} was edited by hand since it was generated; move the change into the graph, or overwrite it with --force`);
      const canon = canonicalSource(root, target) ?? target;
      const held = readLocks(root).locks.find((l) => l.path === target || l.path === canon || (canonicalSource(root, l.path) ?? l.path) === canon);
      if (held) return fail(`${held.path} is locked; a human unlocks it first (hunch unlock ${held.path})`);
      if (state === "fresh") {
        console.log(`\u2713 ${target} already matches the graph`);
        return;
      }
      mkdirSync(dirname(abs), { recursive: true });
      writeFileAtomic(abs, fresh);
      console.log(`\u2713 ${state === "absent" ? "wrote" : "updated"} ${target}`);
    } finally {
      store.close();
    }
  });
  program.command("import-adr").description("Read existing decision documents into the memory.").argument("[dir]", "ADR directory (default: probe docs/adr, docs/decisions, doc/adr, adr, docs/architecture/decisions)").option("--dry-run", "parse and report what would be imported without writing").option("--private", "write imported decisions into the private overlay instead of the committed store").action((dirArg, opts) => {
    const { store, root } = storeFor();
    try {
      const dir = dirArg ? repoRelativeTarget(dirArg, root) : ADR_DIR_CANDIDATES.find((c) => existsSync(join(root, c)) && readdirSync(join(root, c)).some((f) => ADR_FILE_RE.test(f)));
      if (!dir || !existsSync(join(root, dir))) {
        return fail(dirArg ? `ADR directory not found: ${dirArg}` : `no ADR corpus found (probed: ${ADR_DIR_CANDIDATES.join(", ")})`);
      }
      if (!statSync(join(root, dir)).isDirectory()) return fail(`${dir} is a file, and import-adr reads a folder: hunch import-adr ${posix.dirname(dir)}`);
      const all = readdirSync(join(root, dir)).sort(), files = all.filter((f) => ADR_FILE_RE.test(f)), others = all.filter(looksLikeAdr);
      if (others.length) console.log(`  \u26A0 not read, because the name isn't like 0001-use-postgres.md: ${others.slice(0, 5).join(", ")}${others.length > 5 ? ` and ${others.length - 5} more` : ""}`);
      if (!files.length) return fail(`no NNNN-slug.md ADR files in ${dir}`);
      const sources = files.map((f) => {
        const relPath = `${dir}/${f}`;
        const sourceRevision = firstCommitForFile(relPath, root) || null;
        return {
          relPath,
          text: readFileSync(join(root, dir, f), "utf8"),
          sourceDate: sourceRevision ? asOfDate(sourceRevision, root) ?? null : null,
          sourceRevision
        };
      });
      const mapped = mapAdrCorpus(sources);
      for (const w of mapped.warnings) console.log(`  \u26A0 ${w}`);
      const known = store.keepsPersonal("decisions", !!opts.private) ? mapped.decisions.filter((d) => store.recsInHome("decisions", "public").concat(store.recsInHome("decisions", "private")).some((r) => r.id === d.id)) : [];
      if (!mapped.decisions.length) return fail(`nothing to import from ${dir}`);
      const decisions = mapped.decisions.filter((d) => !known.includes(d));
      if (known.length) console.log(`  \xB7 ${known.length} ADR(s) already in the memory everyone reads were left as they are, because you are working privately. To update them, a person runs \`hunch work shared\`, then import again.`);
      if (!decisions.length) return;
      const existing = store.recs("decisions").filter((d) => !decisions.some((n) => n.id === d.id));
      for (const d of decisions) {
        if (d.status !== "accepted" || !d.topic) continue;
        if (liveForTopic(existing, d.topic).length) {
          console.log(`  \u26A0 topic ${d.topic} already has a live decision in the graph \u2014 importing ${d.id} un-anchored`);
          d.topic = null;
        }
      }
      if (opts.dryRun) {
        for (const d of decisions) {
          const window = d.valid_to ? `${d.valid_from ?? "?"} \u2192 ${d.valid_to}` : "in force";
          console.log(`  ${d.id} [${d.status}] ${d.title} (${window})`);
        }
        console.log(`\u2713 dry run: ${decisions.length} ADR(s) parsed from ${dir}, nothing written`);
        return;
      }
      if (opts.private && store.refusesPrivate) return fail(PRIVATE_IN_TEAM);
      store.json.ensureDirs();
      let created = 0, updated = 0, unchanged = 0;
      for (let index = 0; index < decisions.length; index++) {
        const candidate = decisions[index];
        const previous = opts.private ? store.getRec("decisions", candidate.id) : store.json.get("decisions", candidate.id);
        const d = carryImportedAdrReview(previous, candidate);
        decisions[index] = d;
        if (!previous) created++;
        else if (isDeepStrictEqual(previous, d)) unchanged++;
        else updated++;
        store.putCapture("decisions", d, opts.private);
      }
      store.reindex();
      const home = store.captureHome(!!opts.private, "decisions");
      if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
      const flush = flushCapture(store, hunchPaths(root).hunch, !!opts.private, `hunch: import ${decisions.length} ADR(s) from ${dir}`, void 0, void 0, "decisions");
      const live = decisions.filter((d) => d.status === "accepted").length, proposed = decisions.filter((d) => d.status === "proposed").length;
      if (unchanged === decisions.length) console.log(`\u2713 nothing changed: the memory already has ${unchanged === 1 ? "the ADR" : `all ${unchanged} ADRs`} from ${dir}`);
      else console.log(`\u2713 imported ${decisions.length} ADR(s) from ${dir} (${[created && `${created} new`, updated && `${updated} updated`, unchanged && `${unchanged} unchanged`].filter(Boolean).join(", ")}; ${live} live, ${proposed ? `${proposed} proposed, ` : ""}${decisions.length - live - proposed} historical)${opts.private ? " [private overlay]" : ""}`);
      const pending = pendingImportedAdrReviews(decisions);
      if (pending.length) {
        console.log(`  ${pending.length} of them work as unsigned advice. To sign any: hunch signoff --all, or hunch review`);
      }
      if (flush === "pushed") console.log(`  \u21B3 ${store.unified ? "sent to the team: shared" : "private"} memory committed + pushed`);
      if (flush === "held" && unchanged < decisions.length) console.log(`  \u21B3 ${heldNotice(hunchPaths(root).hunch)}`);
    } finally {
      store.close();
    }
  });
  program.command("export-adr").description("Write the decisions out as documents.").argument("[dir]", "output directory (repo-relative)", "docs/adr").option("--dry-run", "render and report without writing").action((dirArg, opts) => {
    const { store, root } = storeFor();
    try {
      const dir = safeRepoScope(posix.normalize(repoRelativeTarget(dirArg, root)).replace(/\/$/, ""));
      if (!dir || dir === "." || isHunchPath(dir)) return fail(`cannot export to ${dirArg}: give a directory inside this repository, outside .hunch/`);
      const decisions = committedRecords(store, root)("decisions");
      if (!decisions.length) return fail("no public decisions to export");
      const { files, backstageAnnotation } = exportMadrCorpus(decisions, dir);
      const outDir = join(root, dir);
      const existingGenerated = /* @__PURE__ */ new Set();
      if (existsSync(outDir)) {
        for (const f of readdirSync(outDir)) {
          if (!f.endsWith(".md")) continue;
          const text = readFileSync(join(outDir, f), "utf8");
          if (isRegenerableMadr(text)) existingGenerated.add(f);
          else if (ADR_FILE_RE.test(f)) {
            return fail(`${dir} holds a hand-written ADR corpus (${f} has no hunch:generated marker) \u2014 export to a different directory (e.g. \`hunch export-adr docs/adr-generated\`), or import it first with \`hunch import-adr ${dir}\``);
          }
        }
      }
      const stale = [...existingGenerated].filter((f) => !files.some((n) => n.name === f));
      if (opts.dryRun) {
        console.log(`\u2713 dry run: would write ${files.length} ADR(s) to ${dir}${stale.length ? `, remove ${stale.length} stale generated file(s)` : ""}`);
        return;
      }
      mkdirSync(outDir, { recursive: true });
      for (const f of files) writeFileSync(join(outDir, f.name), f.text);
      for (const f of stale) rmSync(join(outDir, f));
      writeMadrManifest(root, buildMadrManifest(dir, files, (/* @__PURE__ */ new Date()).toISOString()));
      console.log(`\u2713 exported ${files.length} ADR(s) to ${dir}${stale.length ? `; removed ${stale.length} stale generated file(s)` : ""}`);
      console.log(`  \u21B3 Backstage: add to catalog-info.yaml metadata.annotations \u2192  ${backstageAnnotation}`);
    } finally {
      store.close();
    }
  });
  program.command("record-constraint").description("Write a rule, with a check if it can have one.").argument("<statement>", 'the invariant, e.g. "vectors are derived, never the source of truth"').option("--scope <globs>", "comma-separated path/glob(s) it applies to (e.g. src/store/**)", "").option("--severity <s>", "advisory | warning | blocking", "warning").option("--type <t>", "security | performance | correctness | architecture | compliance", "correctness").option("--rationale <text>", "why it must hold", "").option("--source-decision <id>", "decision id this derives from").option("--enforcement <e>", "advisory_v1 | ci | manual", "advisory_v1").option("--forbid-dep <names>", "comma-sep imports that BREAK the rule (parsed-import precise; e.g. lodash) \u2014 blocks the real violation, immune to staleness").option("--forbid-symbol <names>", "comma-sep identifier names that break the rule").option("--match <regex>", "textual line regex (lint-grade last resort; prefer --forbid-dep/--forbid-symbol)").option("--private", "write the invariant into the private overlay (local enforcement only; never included in public CI output)").action(async (statement, opts) => {
    const SEV = ["advisory", "warning", "blocking"];
    if (!SEV.includes(opts.severity)) return fail(`--severity must be one of: ${SEV.join(", ")}`);
    if (!statement.trim()) return fail("say what the rule is: the statement is empty");
    const scope = splitGlobs(opts.scope).map((g) => inEveryFolder(toPosixTarget(g)));
    const badScope = scopeProblem(scope);
    if (badScope) return fail(`--scope ${badScope}`);
    const badPattern = opts.match === void 0 ? null : patternProblem(opts.match);
    if (badPattern) return fail(`--match ${badPattern}`);
    const { store, root } = storeFor();
    if (opts.private && !store.readsPrivate) {
      store.close();
      return fail("--private needs HUNCH_PRIVATE_DIR set to a private store");
    }
    if (opts.private && store.refusesPrivate) {
      store.close();
      return fail(PRIVATE_IN_TEAM);
    }
    const home = store.captureHome(!!opts.private, "constraints");
    if (opts.sourceDecision) {
      const source = home === "private" ? store.getRec("decisions", opts.sourceDecision) : store.json.get("decisions", opts.sourceDecision);
      if (!source) {
        const existsInOtherHome = home === "public" && !!store.getPrivateRec("decisions", opts.sourceDecision);
        const location = existsInOtherHome ? "exists only in the private overlay" : home === "private" ? "does not exist in visible public or private memory" : "does not exist in the public home";
        store.close();
        return fail(`refusing to record ${home} constraint: source decision ${opts.sourceDecision} ${location}`);
      }
    }
    store.json.ensureDirs();
    const csv = (s) => s ? s.split(",").map((x) => x.trim()).filter(Boolean) : [];
    const deps = csv(opts.forbidDep), symbols = csv(opts.forbidSymbol);
    let forbids = deps.length || symbols.length ? { deps, symbols, patterns: [] } : null;
    let derived = false;
    if (!forbids && !opts.match) {
      const deps2 = knownRepoDeps(root);
      forbids = deriveForbids(statement, deps2.length ? deps2 : void 0);
      derived = !!forbids;
    }
    const newId = constraintId(statement);
    const prior = (opts.private ? store.getRec("constraints", newId) : store.json.get("constraints", newId)) ?? store.getPrivateRec("constraints", newId);
    let byPerson = false;
    if (prior) {
      if (!await gatePerson("re-record an existing rule", newId)) {
        store.close();
        return;
      }
      byPerson = true;
    } else {
      byPerson = await signsNew(store, "constraints", opts.private, "record a rule", newId);
    }
    const c = store.putCapture("constraints", {
      id: newId,
      type: opts.type,
      statement,
      scope,
      severity: opts.severity,
      enforcement: opts.enforcement,
      match: opts.match ?? null,
      forbids,
      rationale: opts.rationale,
      source_decision: opts.sourceDecision ?? null,
      violations: [],
      status: byPerson ? "active" : "draft",
      valid_from: (/* @__PURE__ */ new Date()).toISOString(),
      valid_to: null,
      provenance: byPerson ? { source: "human_confirmed", confidence: 1, evidence: [], last_verified: (/* @__PURE__ */ new Date()).toISOString() } : { source: "agent_recorded", confidence: 0.8, evidence: [] },
      ...keepLifecycle(prior)
    }, opts.private);
    store.reindex();
    if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
    const flush = flushCapture(store, hunchPaths(root).hunch, !!opts.private, `hunch: capture ${c.id}`, void 0, void 0, "constraints");
    if (!byPerson) console.log(`  \u21B3 recorded as a DRAFT (agent_recorded): a person must approve it with "hunch review --confirm ${c.id}" before it is enforced.`);
    if (byPerson && prior?.status === "draft") console.log(`  \u21B3 kept as draft: approve with \`hunch review --confirm ${c.id}\``);
    else if (byPerson && prior?.status === "retired") console.log("  \u21B3 kept retired");
    console.log(`\u2713 recorded ${c.severity} constraint ${c.id}: "${c.statement}" (scope: ${scope.join(", ") || "repo"})${opts.private ? " [private overlay]" : ""}`);
    for (const note of [c.forbids?.deps.length ? dependencyNote(scope) : null, missingScopeNote(root, scope)]) if (note) console.log(`  \u26A0 ${note}`);
    if (derived && c.forbids?.deps.length) console.log(`  \u21B3 matcher: forbids import of ${c.forbids.deps.join(", ")} (precise, immune to staleness)`);
    if (c.severity === "blocking" && !effectiveForbids(c)) {
      console.log(`  \u26A0 scope-only \u2014 agents and reviewers see this rule, but it can't stop a change by itself.`);
      console.log(`    To block the actual violation, add  --forbid-dep <pkg>  (or --forbid-symbol / --match).`);
    }
    if (flush === "pushed") console.log(`  \u21B3 ${store.unified ? "sent to the team: shared" : "private"} memory committed + pushed`);
    if (flush === "held") console.log(`  \u21B3 ${heldNotice(hunchPaths(root).hunch)}`);
    store.close();
  });
}

export {
  registerRecordCommands
};
