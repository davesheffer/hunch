import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  knownRepoDeps,
  ownDesigns,
  shareDesign
} from "./shared-MTRI6C7I.js";
import {
  runHookCommand
} from "./shared-VGPYYO6L.js";
import {
  pipelineEnabled
} from "./shared-VXL4V4VZ.js";
import {
  readEvents,
  runDailyCheck
} from "./shared-FLCCQ3LE.js";
import {
  editRecord,
  fileLink,
  kindOfId,
  linkRecord,
  removeRecord,
  restoreRecord,
  unsign
} from "./shared-OTRI3L3S.js";
import {
  SYNTH_PREFERENCES,
  normalizeProviderName,
  readSynthesisPreference,
  resolveSynthesisProvider,
  writeSynthesisPreference
} from "./shared-QWMTKMRR.js";
import {
  EXIT_PERSON_REQUIRED,
  brokenRecords,
  decisionMemoryHome,
  fail,
  gatePerson,
  heldByAll,
  personTokenVerified,
  publicFlushCommitsGrounding,
  pumpMemoryHome,
  pumpMemoryHomes,
  putDecisionInHome,
  requirePerson,
  signsNew,
  staleBatched,
  storeFor,
  unpushedLine
} from "./shared-D5TVFYXA.js";
import {
  mayReplace,
  takesRejected
} from "./shared-D6LIY247.js";
import {
  teamRefresh
} from "./shared-ASKKHYNL.js";
import {
  rulesWithoutFiles
} from "./shared-MAG6M62W.js";
import {
  READY_MIN_GROUNDED,
  appendRuleLog,
  challengeRule,
  clearChallenge,
  currentRunContext,
  dropChat,
  flushCapture,
  isReviewDraft,
  missingScopeNote,
  notTheirs,
  partitionReview,
  pendingSignoffs,
  preCommitFoldMissing,
  replaceRule,
  replacedRules,
  ruleDetail,
  ruleView,
  scopeProblem,
  signerHere,
  signerName
} from "./shared-DKJH5257.js";
import {
  confirmCommand,
  dim,
  docEchoNote,
  endpointLeftOut,
  machineMade,
  refreshExistingGrounding,
  resign,
  withHumanSignature,
  withoutHumanSignature
} from "./shared-V35NNO2Y.js";
import {
  HOOK_SWITCH_ENV,
  HOOK_SWITCH_NAMES,
  hookConfigProblems,
  hookSwitch,
  ignoredHookSwitchValues,
  parseHookSwitch
} from "./shared-MP4WVL64.js";
import {
  HunchStore,
  SEEN_BY_ALL
} from "./shared-W2V2XMCD.js";
import {
  buildCorrectionConstraint,
  effectiveForbids,
  sameRule
} from "./shared-5NCXN4AJ.js";
import {
  reportActivity
} from "./shared-FRKHFOPJ.js";
import {
  servedSummary
} from "./shared-VDWQ7ZAE.js";
import {
  personalDir,
  privateSince,
  startWorkingPrivately,
  stopWorkingPrivately
} from "./shared-SBNEF27G.js";
import {
  FIRMNESS_LEVELS,
  firmnessHere,
  foreignRepoEnv,
  hunchDirHasChanges,
  isFirmness,
  isGitRepo,
  lastChangeDate,
  readAutoCommitPolicy,
  readConfig,
  readSharedConfig,
  writeConfig,
  writeFirmnessHere,
  writeHookSwitchConfig
} from "./shared-HWYFA3VJ.js";
import {
  signAs
} from "./shared-OCEYVUZF.js";
import {
  isDisputed
} from "./shared-PK2O4M3T.js";
import {
  constraintId,
  decisionId,
  findingId
} from "./shared-XYNG3PFX.js";
import {
  watchLines
} from "./shared-6NCHS5IK.js";
import {
  isHumanConfirmed,
  leftOutNote,
  recordWithoutSecrets
} from "./shared-5TTIZPL7.js";
import {
  captureConflicts
} from "./shared-QBC67WMA.js";
import {
  findRoot,
  hunchPaths,
  hunchPathsForDir
} from "./shared-RMPEXU5T.js";

// src/cli/ruleCommands.ts
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { basename, resolve } from "node:path";

// src/core/adoptedDrafts.ts
var ADOPTED = "adopted in bulk ";
var UNADOPTED = "adoption taken back ";
var adoptedNote = (now) => `${ADOPTED}${now}`;
var HANDLED = /^(?:edited|relinked|restored) \d{4}-\d\d-\d\dT/;
var changedSince = (d) => {
  const note = d.provenance.evidence.find((e) => e.startsWith(ADOPTED));
  return !!note && !!d.provenance.last_verified && d.provenance.last_verified !== note.slice(ADOPTED.length);
};
var changedInHistory = (subjects) => new Set([...subjects.matchAll(/^hunch: (?:edit|link|restore) (dec_\w+)/gm)].map((m) => m[1]));
function mayGoBackToDraft(d, replaces, changed = /* @__PURE__ */ new Set()) {
  return d.status === "accepted" && machineMade(d) && !d.superseded_by && !d.valid_to && !d.topic && !d.supersedes && !replaces.has(d.id) && !changed.has(d.id) && !changedSince(d) && !d.provenance.evidence.some((e) => HANDLED.test(e));
}
var replacers = (all) => new Set(all.flatMap((d) => d.superseded_by ? [d.superseded_by] : []));
var knownAdopted = (d) => d.provenance.evidence.some((e) => e.startsWith(ADOPTED));
function backToDraft(d, now) {
  return { ...d, status: "proposed", provenance: { ...d.provenance, last_verified: now, evidence: [...d.provenance.evidence.filter((e) => !e.startsWith(ADOPTED)), `${UNADOPTED}${now}`] } };
}

// src/cli/workCommand.ts
var KINDS = ["decisions", "findings", "constraints", "bugs", "runbooks", "thoughts"];
var kept = (store) => [...KINDS.flatMap((kind) => store.personalRecs(kind).map((r) => {
  const x = r;
  return { kind, id: x.id, text: x.title ?? x.statement ?? x.task ?? x.question ?? "" };
})), ...ownDesigns(store).map((d) => ({ kind: "design", id: d.source, text: `design "${d.title}" and its answers` }))];
function workLine(store, root) {
  const n = kept(store).length;
  const count = `${n} private record${n === 1 ? "" : "s"} on this machine`;
  if (!store.workingPrivately) return n ? `memory: shared; ${count} (hunch work)` : null;
  const since = privateSince(personalDir(root))?.slice(0, 10);
  return `memory: WORKING PRIVATELY${since ? ` since ${since}` : ""}, nothing new is shared; ${count} (hunch work)`;
}
var asDraft = (rec) => {
  const bare = unsign(rec, false);
  return "statement" in bare ? { ...bare, status: "draft" } : { ...bare, rejected_tripwires: bare.rejected_tripwires.map((tw) => ({ ...tw, provenance: { ...tw.provenance, source: withoutHumanSignature(tw.provenance.source) } })) };
};
var share = (store, root, id) => {
  const found = kept(store).find((r) => r.id === id);
  if (!found) throw new Error(`no private record ${id} on this machine (hunch work lists them)`);
  if (found.kind === "design") {
    shareDesign(store, root, id);
    const sent = store.memoryOverlayDir ? flushCapture(store, hunchPaths(root).hunch, true, "hunch: design answers") : null;
    return `\u2713 ${id} and its answers are shared: ${sent === "pushed" ? "sent to the team's memory" : store.memoryOverlayDir ? "in the team's memory, sent with the next sync" : "in .hunch/, they travel with your next push"}.`;
  }
  let closes = null;
  if (found.kind === "decisions") {
    const d = store.personalRecs("decisions").find((x) => x.id === id);
    const home2 = store.captureHome(false, "decisions");
    closes = d.supersedes && store.decisionInStore(d.supersedes, home2 === "private") ? d.supersedes : null;
    const live = d.topic && d.status === "accepted" ? captureConflicts(store.recs("decisions"), d.topic, id, closes) : [];
    if (live.length) throw new Error(`the team already has a live decision on "${d.topic}": ${live.map((x) => x.id).join(", ")}. Record a new decision that replaces it instead`);
  }
  const here = signerHere(root), signs = found.kind === "constraints" || found.kind === "decisions";
  const waits = !here.may && signs && isHumanConfirmed(store.personalRecs(found.kind).find((r) => r.id === id).provenance.source);
  if (here.may && signs) signAs(here.email);
  let { record, home } = store.sharePersonal(found.kind, id);
  if (waits) record = store.putWhereItLives(found.kind, asDraft(record));
  if (closes) {
    if (home === "private") store.supersedePrivate(closes, record);
    else store.supersede(closes, record);
  }
  const others = kept(store).filter((r) => JSON.stringify(record).includes(r.id)).map((r) => r.id);
  store.reindex();
  const flushed = flushCapture(store, hunchPaths(root).hunch, false, `hunch: capture ${id}`, void 0, void 0, found.kind);
  return `\u2713 ${id} is shared: ${flushed === "pushed" ? "sent to the team's memory" : home === "private" ? "in the team's memory, sent with the next sync" : "in .hunch/, it travels with your next push"}.` + (waits ? `
  Your signature doesn't count for the others: ${here.why}. It waits for them as a draft.` : "") + (others.length ? `
  It mentions ${others.join(", ")}, which stay private: others see the id, not the record.` : "");
};
function registerWorkCommand(program) {
  program.command("work").description("Work privately for a while, or share again. `hunch work private` starts it, `hunch work shared` ends it, `hunch work share <id>` shares one record.").argument("[action]", "private | shared | share").argument("[id]", "with share: the private record, or the design file, to share").action(async (action, id) => {
    const root = findRoot();
    const fail2 = (m, code = 1) => {
      console.error(`\u2717 ${m}`);
      process.exitCode = code;
    };
    let store = null;
    try {
      if (action === "private") {
        startWorkingPrivately(root);
        console.log("\u2713 Working privately in this clone and its worktrees. New records stay on this machine; what was already shared stays shared.\n  Back to shared: hunch work shared");
        return;
      }
      if (action === "shared") {
        store = new HunchStore(hunchPaths(root));
        if (!store.workingPrivately) return void console.log("\u2713 Already shared.");
        const person = await requirePerson("share new records again", "shared");
        if (!person.ok) return fail2(person.message, EXIT_PERSON_REQUIRED);
        stopWorkingPrivately(root);
        const n = kept(store).length;
        console.log(`\u2713 New records are shared again. Nothing you recorded privately was published${n ? `: ${n} record${n === 1 ? " stays" : "s stay"} on this machine.
  Share one on purpose: hunch work share <id>   (hunch work lists them)` : "."}`);
        return;
      }
      store = new HunchStore(hunchPaths(root));
      if (action === "share") {
        if (!id) return fail2("name the record: hunch work share <id>");
        const person = await requirePerson("share a private record", id);
        if (!person.ok) return fail2(person.message, EXIT_PERSON_REQUIRED);
        return void console.log(share(store, root, id));
      }
      if (action !== void 0) return fail2("use: hunch work [private | shared | share <id>]");
      console.log(workLine(store, root) ?? "memory: shared (the default). Work privately: hunch work private");
      const list = kept(store);
      for (const r of list.slice(0, 30)) console.log(`  ${r.id}  ${r.text.slice(0, 90)}`);
      if (list.length > 30) console.log(`  and ${list.length - 30} more`);
    } catch (e) {
      fail2(e instanceof Error ? e.message : String(e));
    } finally {
      store?.close();
    }
  });
}

// src/core/stats.ts
function isLocked(c) {
  const src = c.provenance?.source;
  const vouched = !!src && (src.includes("human_confirmed") || src === "derived");
  return c.status === "active" && c.severity === "blocking" && vouched;
}
function eventMs(e) {
  const t = Date.parse(e.at);
  return Number.isNaN(t) ? 0 : t;
}
function tallyReturn(events, decById, bugById) {
  let caught = 0, drifts = 0, reprevented = 0, vetoes = 0;
  for (const e of events) {
    if (e.kind === "constraint" || e.kind === "veto" || e.kind === "conformance") caught++;
    if (e.kind === "veto") vetoes++;
    if (e.kind === "drift") drifts++;
    if (e.decision) {
      const d = decById.get(e.decision);
      const bug = d?.caused_by_bug ? bugById.get(d.caused_by_bug) : void 0;
      if (bug && bug.status === "regressed") reprevented++;
    }
  }
  return { violations_caught: caught, drifts_flagged: drifts, bugs_reprevented: reprevented, vetoes_fired: vetoes };
}
function computeStats(input) {
  const { decisions, constraints, bugs, componentIds, events } = input;
  const byStatus = (recs, s) => recs.filter((r) => r.status === s).length;
  const activeConstraints = constraints.filter((c) => c.status === "active");
  const locked = activeConstraints.filter(isLocked).length;
  const compSet = new Set(componentIds);
  const touched = /* @__PURE__ */ new Set();
  for (const d of decisions) for (const c of d.related_components) if (compSet.has(c)) touched.add(c);
  const componentsTotal = componentIds.length;
  const pct = componentsTotal ? touched.size / componentsTotal : 0;
  const decById = new Map(decisions.map((d) => [d.id, d]));
  const bugById = new Map(bugs.map((b) => [b.id, b]));
  const inWindow = events.filter((e) => eventMs(e) >= input.windowStart);
  const lifetime = tallyReturn(events, decById, bugById);
  const windowReturn = tallyReturn(inWindow, decById, bugById);
  const rulesRecorded = locked;
  const catchesLifetime = lifetime.violations_caught;
  return {
    schema: "hunch.stats/1",
    generated_at: new Date(input.now).toISOString(),
    window: { since: input.windowLabel, from: new Date(input.windowStart).toISOString(), to: new Date(input.now).toISOString() },
    stock: {
      decisions: {
        total: decisions.length,
        accepted: byStatus(decisions, "accepted"),
        superseded: byStatus(decisions, "superseded"),
        proposed: byStatus(decisions, "proposed"),
        rejected: byStatus(decisions, "rejected"),
        disputed: decisions.filter(isDisputed).length
      },
      invariants: { total: activeConstraints.length, locked, advisory: activeConstraints.length - locked, stale: input.staleConstraints },
      components: componentsTotal,
      bugs: {
        total: bugs.length,
        open: byStatus(bugs, "open"),
        investigating: byStatus(bugs, "investigating"),
        fixed: byStatus(bugs, "fixed"),
        regressed: byStatus(bugs, "regressed")
      },
      runbooks: input.runbooksCount,
      coverage: { components_with_decision: touched.size, components_total: componentsTotal, pct: Math.round(pct * 100) / 100 }
    },
    return: { window: windowReturn, lifetime },
    compounding: {
      rules_recorded: rulesRecorded,
      catches_lifetime: catchesLifetime,
      payback_ratio: rulesRecorded ? Math.round(catchesLifetime / rulesRecorded * 10) / 10 : 0
    }
  };
}
function formatStats(s) {
  const L = [];
  const pct = Math.round(s.stock.coverage.pct * 100);
  L.push(`
\u{1F9E0} Hunch \u2014 engineering-memory stats
`);
  L.push(`  STOCK (accumulated)`);
  L.push(`    decisions:  ${s.stock.decisions.total}  (${s.stock.decisions.accepted} accepted${s.stock.decisions.disputed ? `, ${s.stock.decisions.disputed} of them UNRESOLVED` : ""} \xB7 ${s.stock.decisions.proposed} proposed \xB7 ${s.stock.decisions.superseded} superseded)`);
  L.push(`    invariants: ${s.stock.invariants.total}  (${s.stock.invariants.locked} locked \xB7 ${s.stock.invariants.advisory} advisory${s.stock.invariants.stale ? ` \xB7 ${s.stock.invariants.stale} stale` : ""})`);
  L.push(`    components: ${s.stock.components}   \xB7   bugs: ${s.stock.bugs.total}   \xB7   runbooks: ${s.stock.runbooks}`);
  L.push(`    coverage:   ${pct}% of components explained by \u22651 decision  (${s.stock.coverage.components_with_decision}/${s.stock.coverage.components_total})`);
  L.push(`
  RETURN (what the stock caught)`);
  const r = s.return.lifetime, w = s.return.window;
  L.push(`    this ${s.window.since}:  ${w.violations_caught} caught \xB7 ${w.drifts_flagged} drift \xB7 ${w.bugs_reprevented} re-prevented`);
  L.push(`    lifetime:    ${r.violations_caught} caught \xB7 ${r.bugs_reprevented} re-prevented`);
  L.push(`
  COMPOUNDING`);
  if (s.compounding.rules_recorded && s.compounding.catches_lifetime) {
    L.push(`    ${s.compounding.rules_recorded} locked rule(s) \u2192 ${s.compounding.catches_lifetime} catch(es)  \xB7  each rule pays back ${s.compounding.payback_ratio}\xD7`);
  } else {
    L.push(`    ${s.compounding.rules_recorded} locked rule(s), ${s.compounding.catches_lifetime} catch(es) so far \u2014 the catch-log grows as the gate fires (nothing to inflate).`);
  }
  L.push("");
  return L.join("\n");
}

// src/core/memoryNew.ts
var NEW_KINDS = ["decision", "constraint", "finding"];
var isNewKind = (v) => NEW_KINDS.includes(v);
var REMOVED = /* @__PURE__ */ new Set(["rejected", "superseded", "retired", "stale", "resolved"]);
var refuse = (reason) => ({ ok: false, reason });
var FIELDS = {
  decision: /* @__PURE__ */ new Set(["title", "text", "context", "rejected", "feature", "supersedes", "files", "components", "status"]),
  constraint: /* @__PURE__ */ new Set(["text", "rationale", "files", "severity"]),
  finding: /* @__PURE__ */ new Set(["title", "text", "evidence", "files", "severity"])
};
var FLAG = {
  title: "--title",
  text: "--text",
  context: "--context",
  rationale: "--rationale",
  rejected: "--rejected",
  evidence: "--evidence",
  feature: "--feature",
  supersedes: "--supersedes",
  files: "--file",
  components: "--component",
  severity: "--severity",
  status: "--status"
};
var lines = (v) => (v ?? []).map((x) => x.trim()).filter(Boolean);
function newRecord(kind, input, ctx) {
  const given = Object.keys(input).filter((k) => {
    const v = input[k];
    return Array.isArray(v) ? v.length > 0 : v !== void 0;
  });
  const misplaced = given.filter((k) => !FIELDS[kind].has(k));
  if (misplaced.length) return refuse(`${misplaced.map((k) => FLAG[k]).join(", ")} ${misplaced.length > 1 ? "don't" : "doesn't"} apply to a new ${kind}`);
  const text = input.text.trim();
  if (!text) return refuse("--text can't be empty");
  const title = input.title?.trim() ?? "";
  if (kind !== "constraint" && !title) return refuse(`a ${kind} needs a --title`);
  const { now } = ctx;
  const files = lines(input.files);
  let rec;
  const replaced = input.supersedes === void 0 ? void 0 : ctx.decisions.find((d) => d.id === input.supersedes.trim());
  if (input.supersedes !== void 0) {
    if (!replaced) return refuse(`--supersedes: decision "${input.supersedes}" not found`);
    if (replaced.superseded_by) return refuse(`--supersedes: ${replaced.id} was already replaced by ${replaced.superseded_by}`);
    if (input.status === "proposed") return refuse("a proposed decision replaces nothing yet: leave out --supersedes or --status proposed");
  }
  if (kind === "decision") {
    const status = input.status ?? "accepted";
    if (status !== "proposed" && status !== "accepted") return refuse(`--status for a new decision must be proposed or accepted, not "${status}"`);
    rec = {
      id: decisionId(`manual:${title}`),
      title,
      topic: null,
      status,
      context: input.context?.trim() ?? "",
      decision: text,
      consequences: [],
      alternatives_rejected: lines(input.rejected),
      rejected_tripwires: [],
      premises: [],
      related_components: [],
      related_files: [],
      supersedes: replaced?.id ?? null,
      superseded_by: null,
      caused_by_bug: null,
      commit: null,
      valid_from: now,
      valid_to: null,
      retired: { symbols: [], deps: [] },
      provenance: { source: "agent_recorded", confidence: 0.75, evidence: [], last_verified: now },
      date: now
    };
  } else if (kind === "constraint") {
    const severity = input.severity ?? "warning";
    if (severity === "blocking") return refuse(`a new constraint can't block edits yet \u2014 add it as warning, then run hunch review --confirm ${constraintId(text)} --severity blocking`);
    const special = files.filter((f) => /^!|[{}]/.test(f));
    const unusable = special.length ? scopeProblem(special.length < files.length ? ["**", ...special] : special) : null;
    if (unusable) return refuse(`--file ${unusable}`);
    if (severity !== "advisory" && severity !== "warning") return refuse(`--severity for a new constraint must be advisory or warning, not "${severity}"`);
    rec = buildCorrectionConstraint({
      rule: text,
      severity,
      rationale: input.rationale?.trim() ?? "",
      root: ctx.root,
      knownDeps: ctx.knownDeps,
      applies_to_all: !files.length,
      vouched: false
    }, now);
    if (!ctx.byPerson) rec.status = "draft";
  } else {
    const severity = input.severity ?? "medium";
    if (!["low", "medium", "high", "critical"].includes(severity)) return refuse(`--severity for a finding must be low, medium, high or critical, not "${severity}"`);
    const evidence = lines(input.evidence);
    rec = {
      id: findingId(title),
      title,
      observation: text,
      evidence,
      method: null,
      severity,
      triage: "open",
      affected_files: [],
      affected_symbols: [],
      violates_constraint: null,
      spawned_decision: null,
      observed_at: now,
      resolved_commit: null,
      provenance: { source: "agent_recorded", confidence: 0.75, evidence, last_verified: now }
    };
  }
  const taken = ctx.existing(kind, rec.id);
  if (taken) {
    const name = taken.title ?? taken.statement ?? rec.id;
    if (REMOVED.has(taken.status ?? "") || REMOVED.has(taken.triage ?? "")) {
      return refuse(`${rec.id} already exists ("${name}") but was removed \u2014 bring it back with hunch restore ${rec.id}`);
    }
    return refuse(`${rec.id} already exists ("${name}") \u2014 edit it instead of adding it again`);
  }
  if (ctx.unreadable(kind, rec.id)) return refuse(`a file for ${rec.id} exists but can't be read \u2014 repair it (hunch doctor) before adding this again`);
  const components = lines(input.components);
  const feature = input.feature?.trim() ?? replaced?.topic ?? void 0;
  if (input.feature !== void 0 && !feature) return refuse("--feature can't be empty");
  if (!files.length && !components.length && !feature) return { ok: true, record: rec, changed: true };
  const change = {
    feature,
    addFiles: files,
    addComponents: components,
    // A constraint scoped to files is no longer repo-wide — unless a file (as linked: ./** is **) is the whole repo.
    removeFiles: kind === "constraint" && !files.some((f) => {
      const l = fileLink(f, ctx.home, true);
      return l.ok && l.link === "**";
    }) ? ["**"] : [],
    knownComponents: ctx.knownComponents,
    decisions: ctx.decisions.filter((d) => d !== replaced),
    isNew: true,
    home: ctx.home
  };
  const linked = linkRecord(kind, rec, change, now);
  if (!linked.ok) return linked;
  const out = linked.record;
  if (kind === "decision") out.provenance = { ...out.provenance, evidence: [...out.related_files] };
  return { ok: true, record: out, changed: true };
}

// src/cli/ruleCommands.ts
var ownSubjects = (dir) => isGitRepo(dir) ? execFileSync("git", ["log", "--all", "--format=%s", "--grep=^hunch: "], { cwd: dir, env: foreignRepoEnv(process.env), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 256 * 1024 * 1024, windowsHide: true }) : "";
var withNote = (record, did, reason) => reason?.trim() || did !== "removed" && "decision" in record && machineMade(record) ? { ...record, provenance: { ...record.provenance, evidence: [...record.provenance.evidence, `${did} ${(/* @__PURE__ */ new Date()).toISOString()}: ${(reason ?? "").replace(/\s+/g, " ").trim()}`.replace(/: $/, "")] } } : record;
var notCommitted = (home) => `saved, but not committed: git was busy, or other staged work or a stray file blocked the auto-commit. Check git status${home === "private" ? " in the memory overlay repo" : ""}, then commit it yourself. A later memory change tries again.`;
function commitFailed(store, root, home, flush) {
  if (flush !== null) return false;
  if (home === "private") return store.privateAutoCommit && !!store.privateDir && hunchDirHasChanges(store.privateDir);
  return store.autoCommit && hunchDirHasChanges(hunchPaths(root).hunch);
}
async function runMemoryMove(verb, id, opts, transform) {
  const target = kindOfId(id);
  if (!target) return fail(`"${id}" is not a memory id \u2014 expected a dec_, con_, bug_ or fnd_ prefix`);
  const { store, root } = storeFor();
  try {
    const existing = store.getRec(target.collection, id);
    if (!existing) return fail(`${target.kind} "${id}" not found`);
    if (heldByAll(store, target.collection, id)) return fail(SEEN_BY_ALL);
    const byPerson = target.collection === "constraints" ? true : verb === "edit" && personTokenVerified() && !notTheirs(store, [id]);
    const findable = opts.english !== void 0 && !existing.english;
    if (target.collection === "constraints" && !findable && !await gatePerson(verb === "edit" ? "edit a rule (a signature on it stays, now on your new text)" : `${verb} a rule`, id)) return;
    const home = target.collection === "decisions" ? decisionMemoryHome(store, id) : store.getPrivateRec(target.collection, id) ? "private" : "public";
    const result = transform(target.kind, existing, store, (/* @__PURE__ */ new Date()).toISOString(), home);
    if (!result.ok) return fail(result.reason);
    if (!result.changed) {
      if (opts.json) console.log(JSON.stringify({ changed: false, id, kind: target.kind, home, before: existing, after: existing, flush: null }));
      else console.log(`${id} unchanged \u2014 nothing to write.`);
      return;
    }
    if (verb === "restore" && target.collection === "decisions" && result.record.status === "accepted" && machineMade(result.record)) {
      if (!await gatePerson("bring a draft back as accepted, with your signature on it (--status proposed brings it back as a draft)", id)) return;
      result.record = { ...result.record, provenance: { ...result.record.provenance, source: withHumanSignature(result.record.provenance.source), confidence: 0.95 } };
    }
    const wasSigned = isHumanConfirmed(existing.provenance.source);
    if (byPerson && target.collection !== "constraints") signAs(signerName(root));
    if (verb === "edit" && byPerson && wasSigned && !isHumanConfirmed(result.record.provenance.source)) {
      result.record = resign(target.kind, existing, result.record);
    }
    const after = store.putWhereItLives(target.collection, withNote(result.record, { edit: "edited", link: "relinked", remove: "removed", restore: "restored" }[verb], opts.reason));
    if (verb === "remove" && target.collection === "constraints") for (const old of replacedRules(store, id)) store.putWhereItLives("constraints", { ...old, challenge: null });
    store.reindex();
    if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
    const flush = pumpMemoryHome(store, root, home, `hunch: ${verb} ${id}${opts.reason ? `

${opts.reason}` : ""}`);
    const uncommitted = commitFailed(store, root, home, flush);
    if (opts.json) {
      console.log(JSON.stringify({ changed: true, id, kind: target.kind, home, before: existing, after, flush, uncommitted }));
      return;
    }
    console.log(`\u2713 ${id} ${verb === "edit" ? "edited" : verb === "link" ? "relinked" : verb === "remove" ? "removed (retired, not deleted)" : "restored"}.`);
    if (wasSigned && !isHumanConfirmed(after.provenance.source)) console.log(`  \u26A0 The person's signature came off, because the words changed. To sign the new text: hunch review --confirm ${id}${home === "private" ? " --private" : ""}`);
    if (target.collection === "constraints") publicCopyNote(store, id);
    if (verb === "remove" && target.collection === "decisions") {
      const gone = after, note = docEchoNote(root, gone, gone.superseded_by ? store.getRec("decisions", gone.superseded_by) ?? null : null).trim();
      if (note) console.log(note);
    }
    if (uncommitted) console.log(`  \u26A0 ${notCommitted(home)}`);
  } finally {
    store.close();
  }
}
var collectOption = (value, previous) => [...previous, value];
function publicCopyNote(store, id) {
  if (!store.getPrivateRec("constraints", id) || !store.json.get("constraints", id)) return;
  console.log(`  \u26A0 Only the private copy of ${id} changed. Its public copy, the one CI reads, is as it was.`);
}
function runRuleMove(verb, id, reason, mutate, logKind) {
  const { store, root } = storeFor();
  try {
    const result = mutate(store);
    if (logKind) {
      const ctx = currentRunContext();
      appendRuleLog(root, { kind: logKind, at: (/* @__PURE__ */ new Date()).toISOString(), rule_id: id, reason, session_id: ctx.session_id, run_id: ctx.run_id });
    }
    store.reindex();
    const home = store.getPrivateRec("constraints", id) ? "private" : "public";
    if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
    pumpMemoryHome(store, root, home, `hunch: ${verb} ${id}

${reason}`);
    console.log(`\u2713 ${verb} ${id}`);
    publicCopyNote(store, id);
    void result;
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
  } finally {
    store.close();
  }
}
function parseStatsSince(value) {
  const match = /^(\d+)\s*([mhdw])$/.exec(value.trim());
  if (!match) throw new Error(`--since takes a number and a unit, like 7d, 24h or 2w (got "${value}")`);
  const units = { m: 6e4, h: 36e5, d: 864e5, w: 7 * 864e5 };
  const unit = match[2];
  return { ms: Number(match[1]) * units[unit], label: `${match[1]}${unit}` };
}
async function undoAdoption(store, root, opts) {
  const all = opts.private ? store.allRecs("decisions") : store.json.loadAll("decisions");
  let subjects;
  try {
    subjects = [hunchPaths(root).root, opts.private ? store.privateDir : ""].filter(Boolean).map((dir) => ownSubjects(dir)).join("\n");
  } catch {
    return fail("git could not say which decisions somebody changed by hand, so nothing was changed. Run it again.");
  }
  const byHand = changedInHistory(subjects);
  const mayGo = (d) => mayGoBackToDraft(d, replaces, byHand);
  const replaces = replacers(all), byId = new Map(all.map((d) => [d.id, d]));
  const unknown = [...opts.only ?? [], ...opts.keep ?? []].filter((id) => !byId.has(id));
  if (unknown.length) return fail(`no such decision here: ${unknown.join(", ")}. Nothing was changed.`);
  const refused = (opts.only ?? []).filter((id) => byId.get(id).status !== "proposed" && !mayGo(byId.get(id)));
  if (refused.length) return fail(`${refused.join(", ")}: a person confirmed it, somebody recorded or changed it on purpose, or it is no longer in force. Nothing was changed.`);
  const back = all.filter((d) => mayGo(d) && !heldByAll(store, "decisions", d.id) && !opts.keep?.includes(d.id) && (!opts.only || opts.only.includes(d.id)));
  if (!back.length) {
    console.log("\u2713 Nothing to take back: no accepted decision here was written by a capture alone.");
    return;
  }
  const known = back.filter(knownAdopted), other = back.filter((d) => !knownAdopted(d));
  console.log(`${opts.dryRun ? "Would make" : "This makes"} ${back.length} accepted decision(s) drafts again. A person confirmed none of them:`);
  const list = (title, ds) => {
    if (ds.length) {
      console.log(`
${title}`);
      for (const d of ds) console.log(`  ${d.id}  ${d.title}`);
    }
  };
  list("Accepted by `hunch adopt-drafts`:", known);
  list("Accepted before Hunch 2.5 noted how, by `hunch adopt-drafts` or when they were captured. Hunch can't tell which:", other);
  console.log("\nTo leave some accepted: --keep <ids...>. A decision you confirmed or recorded yourself is never in this list.");
  if (other.length) console.log("One you changed by hand before 2.5 is left out only where Hunch made a commit for that change, so look through the list.");
  if (opts.dryRun) {
    console.log(dim("Dry run \u2014 nothing changed."));
    return;
  }
  if (!await gatePerson(`make these ${back.length} accepted decision(s) drafts again`, `undo-${back.length}`, back.map((d) => d.id))) return;
  const now = (/* @__PURE__ */ new Date()).toISOString(), homes = /* @__PURE__ */ new Set();
  let changed = 0;
  for (const shown of back) {
    const d = opts.private ? store.getRec("decisions", shown.id) : store.json.get("decisions", shown.id);
    if (!d || JSON.stringify(d) !== JSON.stringify(shown)) {
      console.log(`  \u26A0 ${shown.id} changed in the meantime and was left alone.`);
      continue;
    }
    const home = opts.private ? decisionMemoryHome(store, d.id) : "public";
    homes.add(home);
    putDecisionInHome(store, backToDraft(d, now), home);
    changed++;
  }
  store.reindex();
  pumpMemoryHomes(store, root, homes, "hunch: take back adopted drafts");
  console.log(`\u2713 ${changed} decision(s) wait for you as drafts again. One by one: hunch review --accept <id>, or --reject <id>.`);
}
function registerRuleCommands(program) {
  program.command("edit").description("Change the text of a record.").argument("<id>", "record id (dec_*, con_*, bug_*, fnd_*)").option("--title <text>", "new title (decision, bug, finding)").option("--text <text>", "new decision / statement / symptom / observation").option("--context <text>", "new context (decisions only)").option("--rationale <text>", "new rationale (constraints only)").option("--english <line>", "for a decision or rule in another language: one line in English, so that work in English finds it").option("--keep-current", "two people changed it at once: keep the text as it is and drop the other").option("--json", "print { changed, id, kind, home, before, after, flush } as one JSON object").action(async (id, opts) => {
    return runMemoryMove("edit", id, opts, (kind, rec, _store, now) => editRecord(kind, rec, opts, now));
  });
  program.command("link").description("Connect a record to files, parts of the code or a topic.").argument("<id>", "record id (dec_*, con_*, bug_*, fnd_*)").option("--feature <topic>", "set the decision's topic (one live decision per topic)").option("--clear-feature", "unset the decision's topic").option("--add-file <path>", "link a file (repeatable)", collectOption, []).option("--remove-file <path>", "unlink a file (repeatable)", collectOption, []).option("--add-component <cmp_id>", "link a component (decisions only; repeatable)", collectOption, []).option("--remove-component <cmp_id>", "unlink a component (decisions only; repeatable)", collectOption, []).option("--json", "print { changed, id, kind, home, before, after, flush } as one JSON object").action(async (id, opts) => {
    return runMemoryMove("link", id, opts, (kind, rec, store, now, home) => linkRecord(kind, rec, {
      feature: opts.feature,
      clearFeature: opts.clearFeature,
      addFiles: opts.addFile,
      removeFiles: opts.removeFile,
      addComponents: opts.addComponent,
      removeComponents: opts.removeComponent,
      knownComponents: new Set(store.recs("components").map((c) => c.id)),
      decisions: store.recs("decisions"),
      home
    }, now));
  });
  program.command("remove").description("Retire a record. It stays in the history.").argument("<id>", "record id (dec_*, con_*, fnd_*)").option("--reason <text>", "why \u2014 kept on the record and in the commit's text").option("--superseded-by <dec_id>", "decisions only: record the live decision that already says it replaces this one").option("--json", "print { changed, id, kind, home, before, after, flush } as one JSON object").action(async (id, opts) => {
    return runMemoryMove("remove", id, opts, (kind, rec, store, now, home) => removeRecord(kind, rec, now, {
      supersededBy: opts.supersededBy,
      successor: opts.supersededBy === void 0 ? void 0 : store.decisionInStore(opts.supersededBy, home === "private")
    }));
  });
  program.command("rules").description("List the rules and the state each one is in.").option("--status <state>", "only rules in this state: draft|active|challenged|retired").option("--json", "print a JSON array of rule views").action((opts) => {
    if (opts.status && !["draft", "active", "challenged", "retired"].includes(opts.status)) return fail("--status must be one of: draft, active, challenged, retired");
    const { store } = storeFor();
    try {
      const views = store.allRecs("constraints").map((c) => ruleView(store, c)).filter((v) => !opts.status || v.status === opts.status);
      if (opts.json) {
        console.log(JSON.stringify(views));
        return;
      }
      if (!views.length) {
        console.log("no rules");
        return;
      }
      for (const v of views) console.log(`${v.id}  ${v.status.padEnd(10)} ${v.severity.padEnd(9)} ${v.scope.join(",")}  ${v.statement}`);
    } finally {
      store.close();
    }
  });
  const ruleCmd = program.command("rule").description("Look at one rule.");
  ruleCmd.command("show").description("Show a rule with the decision behind it.").argument("<id>", "constraint id (con_*)").option("--json", "print the rule detail as JSON").action((id, opts) => {
    const { store } = storeFor();
    try {
      const d = ruleDetail(store, id);
      if (opts.json) {
        console.log(JSON.stringify(d));
        return;
      }
      console.log(`${d.id}  ${d.status}  ${d.severity}
${d.statement}
scope: ${d.scope.join(", ")}`);
      if (d.challenge) console.log(`challenged: ${d.challenge.reason}`);
      if (d.why_detail) console.log(`why: ${d.why_detail.id} ${d.why_detail.title}`);
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    } finally {
      store.close();
    }
  });
  program.command("challenge").description("Dispute a rule. It stays in force until a person decides.").argument("<id>", "constraint id (con_*), or `clear` followed by the id").argument("[clearId]", "the constraint id when the first argument is `clear`").option("--reason <text>", "why the rule looks wrong (or, with clear, why it stands)").action(async (first, second, opts) => {
    if (!opts.reason?.trim()) return fail("--reason <text> is required");
    const reason = opts.reason;
    if (first === "clear") {
      if (!second) return fail("usage: hunch challenge clear <id> --reason <text>");
      if (!await gatePerson("clear a challenge", second)) return;
      runRuleMove("challenge clear", second, reason, (store) => clearChallenge(store, second, { reason }), "challenge_clear");
      return;
    }
    const ctx = currentRunContext();
    runRuleMove("challenge", first, reason, (store) => challengeRule(store, first, { reason, by_session: ctx.session_id, by_run: ctx.run_id }), "challenge");
  });
  program.command("replace").description("Retire a rule in favour of another one.").argument("<old>", "constraint id being replaced").requiredOption("--with <new>", "constraint id that replaces it").requiredOption("--reason <text>", "why").action(async (oldId, opts) => {
    if (!await gatePerson("replace a rule", oldId)) return;
    runRuleMove("replace", oldId, opts.reason, (store) => replaceRule(store, oldId, opts.with, { reason: opts.reason }));
  });
  program.command("restore").description("Bring a retired record back.").argument("<id>", "record id (dec_*, con_*, fnd_*)").option("--status <status>", "decision: proposed|accepted (default: the status before remove); finding: open|accepted-risk|scheduled (default open)").option("--clear-superseded-by", "decisions only: also forget who replaced it, undoing `remove --superseded-by`").option("--json", "print { changed, id, kind, home, before, after, flush } as one JSON object").action(async (id, opts) => {
    return runMemoryMove("restore", id, opts, (kind, rec, store, now) => restoreRecord(kind, rec, { status: opts.status, decisions: store.recs("decisions"), clearSupersededBy: opts.clearSupersededBy }, now));
  });
  program.command("new").description("Add a decision, a rule or a finding by hand.").argument("<kind>", `what to add: ${NEW_KINDS.join(" | ")}`).option("--title <text>", "title (decision, finding)").option("--text <text>", "the decision / statement / observation").option("--context <text>", "why it came up (decisions only)").option("--rationale <text>", "why it must hold (constraints only)").option("--rejected <text>", "an alternative the decision rejected (repeatable)", collectOption, []).option("--evidence <text>", "what showed it: a command and its output (findings only; repeatable)", collectOption, []).option("--feature <topic>", "the decision's topic (one live decision per topic)").option("--supersedes <dec_id>", "the decision this one replaces; it takes over that one's topic").option("--file <path>", "a file or glob it concerns; a constraint without one applies repo-wide (repeatable)", collectOption, []).option("--component <cmp_id>", "a component it concerns (decisions only; repeatable)", collectOption, []).option("--severity <s>", "constraint: advisory | warning (blocking is granted on confirm); finding: low | medium | high | critical").option("--status <status>", "decision: accepted (default) | proposed").option("--json", "print { changed, id, kind, home, before, after, flush } as one JSON object").action(async (kind, opts) => {
    if (!isNewKind(kind)) return fail(`"${kind}" can't be added \u2014 choose ${NEW_KINDS.join(", ")}`);
    if (opts.text === void 0) return fail("--text is required");
    const leftOut = /* @__PURE__ */ new Set();
    const text = recordWithoutSecrets(opts.text, leftOut);
    opts = recordWithoutSecrets(opts, leftOut);
    if (leftOut.size) console.error(leftOutNote(leftOut));
    const collection = `${kind}s`;
    const { store, root } = storeFor();
    try {
      const home = store.captureHome(false, collection);
      const byPerson = kind === "constraint" ? await signsNew(store, "constraints", false, "add a rule", constraintId(text)) : false;
      const said = kind === "constraint" ? sameRule(store.allRecs("constraints"), text) : void 0;
      if (said) return fail(`${said.id} already exists ("${said.statement}") \u2014 edit it instead of adding it again`);
      if (opts.supersedes && heldByAll(store, "decisions", opts.supersedes)) return fail(SEEN_BY_ALL);
      if (opts.supersedes && store.getRec("decisions", opts.supersedes) && !store.decisionInStore(opts.supersedes, home === "private")) {
        return fail(`"${opts.supersedes}" is not in the ${home} memory this decision goes to, so it can't be replaced from here`);
      }
      const result = newRecord(kind, {
        title: opts.title,
        text,
        context: opts.context,
        rationale: opts.rationale,
        rejected: opts.rejected,
        evidence: opts.evidence,
        feature: opts.feature,
        supersedes: opts.supersedes,
        files: opts.file,
        components: opts.component,
        severity: opts.severity,
        status: opts.status
      }, {
        now: (/* @__PURE__ */ new Date()).toISOString(),
        root,
        knownDeps: kind === "constraint" ? knownRepoDeps(root) : void 0,
        knownComponents: new Set(store.recs("components").map((c) => c.id)),
        decisions: store.recs("decisions"),
        home,
        byPerson,
        existing: (_k, id) => store.getRec(collection, id) ?? store.json.get(collection, id) ?? store.getPrivateRec(collection, id),
        unreadable: (_k, id) => store.json.hasRecordFile(collection, id) || store.hasPrivateRecordFile(collection, id)
      });
      if (!result.ok) return fail(result.reason);
      store.json.ensureDirs();
      const after = store.createCapture(collection, result.record);
      if (!after) return fail(`${result.record.id} was just added by another run \u2014 edit it instead of adding it again`);
      const closed = !opts.supersedes ? null : home === "private" ? store.supersedePrivate(opts.supersedes, after) : store.supersede(opts.supersedes, after);
      store.reindex();
      if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
      const flush = pumpMemoryHome(store, root, home, `hunch: capture ${after.id}`);
      const uncommitted = commitFailed(store, root, home, flush);
      if (opts.json) {
        console.log(JSON.stringify({ changed: true, id: after.id, kind, home, before: null, after, flush, uncommitted }));
        return;
      }
      if (kind === "constraint" && !byPerson) console.log(`\u2713 added constraint ${after.id}, recorded as a DRAFT: it warns, and is enforced once a person signs it: ${confirmCommand(after.id, { private: home === "private" })}`);
      else if (kind === "finding") console.log(`\u2713 added finding ${after.id}`);
      else console.log(`\u2713 added ${kind} ${after.id} (unconfirmed). To sign it as yours: ${confirmCommand(after.id, { private: home === "private" })}`);
      const nowhere = kind === "constraint" ? missingScopeNote(root, after.scope) : null;
      if (nowhere) console.log(`  \u26A0 ${nowhere}`);
      const gone = kind === "constraint" ? [] : opts.file.filter((f) => !/[*?[{]/.test(f) && !existsSync(resolve(root, f)));
      if (gone.length) console.log(`  \u26A0 there is no ${gone.join(" or ")} here yet; if that is a typing error: hunch edit ${after.id} --remove-file ${gone[0]}`);
      if (closed) console.log(`\u2713 ${closed.id} superseded by ${after.id}.${docEchoNote(root, closed, after)}`);
      if (kind === "decision") for (const l of watchLines(after)) console.log(`  watching for ${l}`);
      if (kind === "decision") {
        const others = store.recsInHome("decisions", home), taken = takesRejected(after, others);
        const older = taken.length ? taken.map((x) => x.of) : mayReplace(after, others);
        for (const { of, option } of taken) console.log(`  \u26A0 ${of.id} "${of.title}" turned this down: ${option}`);
        if (older.length) console.log(`  Does it replace ${older.map((d) => `${d.id} "${d.title}"`).join(" or ")}? Then: hunch supersede ${older[0].id} --by ${after.id}. If both stand, do nothing.`);
      }
      if (uncommitted) console.log(`  \u26A0 ${notCommitted(home)}`);
      const waiting = home === "private" && flush === "committed" ? unpushedLine(store) : "";
      if (waiting) console.log(`  \u26A0 ${waiting}`);
    } finally {
      store.close();
    }
  });
  program.command("firmness").description("Show or set how firmly Hunch acts before an edit.").argument("[level]", "off | advisory | firm | strict (omit to print the current level)").option("--here", "only for this copy of the project on this machine; nothing the team shares changes").option("--json", "print the current level + choices as JSON (for the VS Code switch)").action((level, opts) => {
    const paths = hunchPaths(findRoot());
    if (!level) {
      if (opts.json) {
        console.log(JSON.stringify({ firmness: readConfig(paths).firmness, levels: FIRMNESS_LEVELS }));
        return;
      }
      console.log(`firmness: ${readConfig(paths).firmness}${firmnessHere(paths) ? ` (this copy only; the project's is ${readSharedConfig(paths).firmness})` : ""}`);
      console.log(`levels:   ${FIRMNESS_LEVELS.join(" | ")}  (set with: hunch firmness <level>)`);
      return;
    }
    if (!isFirmness(level)) {
      return fail(`firmness must be one of: ${FIRMNESS_LEVELS.join(", ")}`);
    }
    const now = "(takes effect on the next agent edit \u2014 no restart needed)";
    try {
      if (opts.here) {
        writeFirmnessHere(paths, level === readSharedConfig(paths).firmness ? null : level);
        console.log(`\u2713 firmness set to ${level} in this copy of the project only ${now}.`);
        return;
      }
      writeConfig(paths, { firmness: level }, "person");
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
    console.log(`\u2713 firmness set to ${level} ${now}.`);
    console.log(`  It holds for everybody once you commit .hunch/config.json; Hunch won't. For this copy only: hunch firmness ${level} --here`);
    const here = firmnessHere(paths);
    if (here && here !== level) console.log(`  \u26A0 this copy stays at ${here}, set with --here. To follow the project: hunch firmness ${level} --here`);
  });
  program.command("switches").description("Show or set the small switches for what Hunch does in a conversation.").argument("[name]", HOOK_SWITCH_NAMES.join(" | ")).argument("[value]", "on | off | default (lean_grounding also: preserve)").option("--json", "print every switch with its value and source as JSON").action((name, value, opts) => {
    const root = findRoot();
    const paths = hunchPaths(root);
    const show = () => {
      const rows = HOOK_SWITCH_NAMES.map((n2) => ({ name: n2, env: HOOK_SWITCH_ENV[n2], ...hookSwitch(n2, root), ignored: ignoredHookSwitchValues(n2, root) }));
      const problems = hookConfigProblems(root);
      if (opts.json) {
        console.log(JSON.stringify({ switches: rows, problems }));
        return;
      }
      for (const p of problems) console.log(`\u26A0 ${p}`);
      for (const r of rows) {
        const shown = r.name === "lean_grounding" && r.source === "default" ? "auto" : r.value === true ? "on" : r.value === false ? "off" : r.value;
        const note = r.name === "lean_grounding" && r.source === "default" ? "; lean for new blocks, existing blocks keep their form" : r.name === "loop" && r.value === true && !pipelineEnabled() ? "; inactive: HUNCH_PIPELINE=0 disables the pipeline" : "";
        console.log(`${r.name.padEnd(15)} ${String(shown).padEnd(9)} (${r.source === "env" ? `env ${r.env}` : r.source === "config" ? ".hunch/config.json" : "default"}${note})`);
        for (const bad of r.ignored) console.log(`  \u26A0 ignored unrecognized value ${bad}; use on/off${r.name === "lean_grounding" ? "/preserve" : ""}`);
      }
    };
    if (!name) {
      show();
      return;
    }
    if (!HOOK_SWITCH_NAMES.includes(name)) return fail(`switch must be one of: ${HOOK_SWITCH_NAMES.join(", ")}`);
    const n = name;
    if (value === void 0) return fail(`give a value: on | off | default${n === "lean_grounding" ? " | preserve" : ""}`);
    const clear = value.trim().toLowerCase() === "default";
    const parsed = clear ? void 0 : parseHookSwitch(n, value);
    if (!clear && parsed === void 0) return fail(`value must be on, off or default${n === "lean_grounding" ? ", or preserve" : ""}`);
    try {
      writeHookSwitchConfig(paths, n, clear ? void 0 : parsed);
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
    console.log(`\u2713 ${n} ${clear ? "reset to the default" : `set to ${value.trim().toLowerCase()}`} in .hunch/config.json (it holds for everybody once you commit it; Hunch won't).`);
    if (n === "chat_notes" && hookSwitch(n, root).value !== true) dropChat(root);
    if (hookSwitch(n, root).source === "env") console.log(`  note: ${HOOK_SWITCH_ENV[n]} is set in this environment and overrides the config here.`);
    if (n === "lean_grounding") console.log("  run `hunch grounding --refresh` to rewrite the grounding blocks; MCP instructions change on the next server start.");
  });
  program.command("provider").description("Show or choose which assistant on this machine may help write drafts. Applies to this machine only.").argument("[name]", `auto | ${SYNTH_PREFERENCES.filter((p) => p !== "auto").join(" | ")} (omit to inspect)`).action(async (value) => {
    const root = findRoot();
    if (value != null) {
      const trimmed = value.trim();
      const preference = normalizeProviderName(trimmed) || trimmed;
      if (!SYNTH_PREFERENCES.includes(preference)) {
        return fail(`provider must be one of: ${SYNTH_PREFERENCES.join(", ")}`);
      }
      try {
        writeSynthesisPreference(root, preference);
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error));
      }
      console.log(`\u2713 local synthesis preference set to ${preference} (gitignored; it never changes a teammate's billing choice).`);
    }
    const resolution = await resolveSynthesisProvider({ root });
    const envValue = normalizeProviderName((process.env.HUNCH_SYNTH_PROVIDER ?? "").trim()) || void 0;
    const local = readSynthesisPreference(root);
    const hasValidEnv = !!envValue && SYNTH_PREFERENCES.includes(envValue);
    console.log(`selected:    ${resolution.provider.name} (${resolution.source})`);
    console.log(`preference:  ${hasValidEnv ? `environment: ${envValue}` : `local: ${local}`}`);
    if (envValue && !hasValidEnv) console.log(dim(`HUNCH_SYNTH_PROVIDER=${envValue} is unknown and is being ignored.`));
    if ((hasValidEnv ? envValue : local) === "openai-compat" && endpointLeftOut) console.log(dim(endpointLeftOut));
    console.log("available:");
    for (const status of resolution.statuses) {
      const billing = status.subscription ? ` \u2014 ${status.subscription}` : "";
      console.log(`  ${status.available ? "\u2713" : "\xB7"} ${status.name}: ${status.label}${billing}`);
    }
    if (resolution.source === "ambiguous") {
      const choices = resolution.statuses.filter((s) => s.name !== "deterministic" && s.available).map((s) => `hunch provider ${s.name}`);
      console.log(dim("Multiple LLM providers are available, so Hunch uses the free deterministic fallback rather than guessing which subscription or endpoint to use."));
      console.log(`choose one:  ${choices.join("  or  ")}`);
    } else if (resolution.source === "unavailable-preference") {
      console.log(dim(`Your ${resolution.preference} preference is not available; Hunch is using the local deterministic fallback.`));
    }
  });
  program.command("status").description("Show what is enforced, what waits for you and what went out of date.").action(async () => {
    const { store, root } = storeFor();
    const firmness = readConfig(hunchPaths(root)).firmness;
    const vouchedSrc = (s) => !!s && (s.includes("human_confirmed") || s === "derived");
    const blocking = store.recs("constraints").filter((c) => c.status === "active" && c.severity === "blocking" && vouchedSrc(c.provenance?.source));
    const precise = blocking.filter((c) => !!effectiveForbids(c));
    const scopeOnly = blocking.filter((c) => !effectiveForbids(c));
    const drafts = store.inUseRecs("decisions").filter(isReviewDraft);
    const { ready, scrutiny } = partitionReview(drafts, READY_MIN_GROUNDED);
    const stale = (await staleBatched(store, root)).filter((s) => s.kind === "constraint");
    const fnote = {
      off: "not enforcing \u2014 `hunch firmness advisory` to start",
      advisory: "surfaces context to the agent; never blocks",
      firm: "surfaces + warns on a violating edit",
      strict: "edit-time DENY + CI guard \u2014 the teeth are on"
    };
    console.log(`
Hunch \u2014 enforcement status (${basename(root)})
`);
    console.log(`  ${reportActivity(root)}
`);
    const work = workLine(store, root);
    if (work) console.log(`  ${work}`);
    const waiting = unpushedLine(store);
    if (waiting) console.log(`  \u26A0 ${waiting}
`);
    for (const b of brokenRecords(store)) console.log(`  \u26A0 ${b.what}. ${b.todo}
`);
    console.log(`  firmness: ${firmness}   \u2190 ${fnote[firmness] ?? ""}
`);
    console.log(blocking.length ? `  \u2713 ARMED        ${blocking.length} confirmed blocking invariant(s) \u2014 held against every assistant` : "  \xB7 ARMED        no signed blocking rule yet");
    const empty = isGitRepo(root) ? rulesWithoutFiles(store, root) : [];
    if (empty.length) console.log(`  \u26A0 ${empty.length} rule(s) cover no file any more: ${empty.slice(0, 5).join(", ")}   \u2192 hunch drift`);
    if (blocking.length) {
      console.log(`       ${precise.length} precise (block the actual violation, immune to staleness)`);
      console.log(`       ${scopeOnly.length} scope-only (shown, never blocks)${scopeOnly.length ? "  \u2192 harden with --forbid-dep" : ""}`);
    }
    if (ready.length || scrutiny.length) {
      console.log(`
  \u23F3 TO CONFIRM   ${ready.length} ready \xB7 ${scrutiny.length} need scrutiny   \u2192 hunch review${ready.length ? " --accept-verified" : ""}`);
    }
    const toSign = pendingSignoffs(store).needed.length;
    if (toSign) console.log(`
  \u270E TO SIGN      ${toSign} waiting for you   \u2192 hunch signoff`);
    if (stale.length) {
      console.log(`
  \u267B STALE        ${stale.length} rule(s) whose guarded code moved since last verified   \u2192 re-confirm to keep the teeth`);
    }
    if (firmness !== "strict" && precise.length) {
      console.log(`
  \u26A1 ${precise.length} precise rule(s) are armed but firmness is "${firmness}" \u2014 set \`hunch firmness strict\` to hard-block them.`);
    }
    if (readAutoCommitPolicy(hunchPaths(root).hunch).kind === "next-commit" && isGitRepo(root) && preCommitFoldMissing(root)) {
      console.log('\n  \u26A0 auto_commit is "next-commit" but the pre-commit hook has no fold-held line (or there is no pre-commit hook): held .hunch/ records never reach your commits \u2192 hunch init');
    }
    console.log("");
    store.close();
  });
  program.command("stats").description("Show how much memory there is and what it caught.").option("--json", "emit the hunch.stats/1 machine contract").option("--since <duration>", "recent return window (7d, 24h, 2w)", "7d").option("--private", "include the local private/shared overlay").action((opts) => {
    const { store, root } = storeFor();
    try {
      if (opts.private && !store.readsPrivate) return fail("--private needs a configured private/shared overlay");
      const load = (kind) => opts.private ? store.allRecs(kind) : store.inUseRecs(kind);
      const events = readEvents(hunchPaths(root));
      if (store.privateDir && (opts.private || store.memoryOverlayDir)) events.push(...readEvents(hunchPathsForDir(store.privateDir)));
      const since = parseStatsSince(opts.since);
      const now = Date.now();
      const constraints = load("constraints");
      const staleConstraints = constraints.filter((constraint) => {
        const verified = constraint.provenance.last_verified;
        if (!verified || Number.isNaN(Date.parse(verified))) return false;
        return constraint.scope.some((file) => {
          const changed = lastChangeDate(file, root);
          return !!changed && Date.parse(changed) > Date.parse(verified);
        });
      }).length;
      const stats = computeStats({
        decisions: store.told(load("decisions")),
        constraints,
        bugs: load("bugs"),
        componentIds: load("components").map((component) => component.id),
        runbooksCount: load("runbooks").length,
        events,
        staleConstraints,
        now,
        windowStart: now - since.ms,
        windowLabel: since.label
      });
      console.log(opts.json ? JSON.stringify(stats, null, 2) : formatStats(stats));
    } finally {
      store.close();
    }
  });
  program.command("served").description("Show which records reached an assistant, and which never did.").option("--json", "emit the raw ledger summary").action((opts) => {
    const { store, root } = storeFor();
    try {
      const summary = servedSummary(root);
      if (opts.json) {
        console.log(JSON.stringify(summary, null, 2));
        return;
      }
      if (!summary.total) {
        console.log("No delivery receipts yet \u2014 they accrue as the pre-edit hook and subagent grounding fire on this machine.");
        return;
      }
      console.log(`
Hunch \u2014 delivery receipts (this machine)
`);
      console.log(`  ${summary.total} deliveries \xB7 ${summary.distinct_records} distinct record(s) \xB7 ${summary.distinct_sessions} session(s) \xB7 ${summary.first_at?.slice(0, 10)} \u2192 ${summary.last_at?.slice(0, 10)}
`);
      const titleOf = (row) => {
        if (row.kind === "decisions") return store.recs("decisions").find((r) => r.id === row.record_id)?.title ?? row.record_id;
        if (row.kind === "constraints") return store.recs("constraints").find((r) => r.id === row.record_id)?.statement.slice(0, 70) ?? row.record_id;
        return row.record_id;
      };
      console.log("  Most delivered:");
      for (const row of summary.rows.slice(0, 10)) {
        const delivery = row.best_rank == null ? "" : ` \xB7 best rank ${row.best_rank}`;
        const cost = row.average_token_cost == null ? "" : ` \xB7 ~${row.average_token_cost} tokens`;
        console.log(`    ${String(row.serves).padStart(4)}\xD7 (+${row.refreshes} still-current) ${row.record_id}${delivery}${cost} \u2014 ${titleOf(row)}`);
      }
      const servedIds = new Set(summary.rows.map((r) => r.record_id));
      const neverServed = [
        ...store.recs("constraints").filter((c) => c.status !== "retired" && !servedIds.has(c.id)).map((c) => c.id),
        ...store.recs("decisions").filter((d) => d.status === "accepted" && !d.superseded_by && !servedIds.has(d.id)).map((d) => d.id)
      ];
      console.log(`
  Never delivered on this machine: ${neverServed.length} in-force record(s)${neverServed.length ? ` \u2014 compact candidates start here (${neverServed.slice(0, 5).join(", ")}${neverServed.length > 5 ? ", \u2026" : ""})` : ""}`);
      console.log(`  Prevented violations live in \`hunch stats\` (events ledger); receipts here are the delivery half.
`);
    } finally {
      store.close();
    }
  });
  program.command("team-refresh", { hidden: true }).description("Internal: pull the shared team memory once (background worker; silent, always exits 0).").action(() => {
    teamRefresh(findRoot());
  });
  program.command("daily-check", { hidden: true }).description("Internal: look for text that still follows a replaced decision (background worker).").action(() => {
    const { store, root } = storeFor();
    try {
      runDailyCheck(store, root);
    } finally {
      store.close();
    }
  });
  program.command("hook").description("Answer an assistant's event. Your assistant runs this.").option("--provider <provider>", "hook event dialect: claude | vscode | cursor | windsurf | antigravity", "claude").action(async (opts) => {
    await runHookCommand(opts);
  });
  program.command("adopt-drafts").description("Accept every waiting draft at once, as advice. Asks you first.").option("--dry-run", "list what would be adopted; change nothing").option("--private", "include local private/shared-overlay drafts").option("--undo", "the other way: make accepted decisions that no person confirmed drafts again. Shows them and asks first").option("--only <ids...>", "with --undo: only these decisions").option("--keep <ids...>", "with --undo: leave these decisions accepted").action(async (opts) => {
    if (!opts.undo && (opts.only || opts.keep)) return fail("--only and --keep go with --undo");
    const { store, root } = storeFor();
    try {
      if (opts.private && !store.readsPrivate) return fail("--private needs HUNCH_PRIVATE_DIR set to a private store");
      if (store.memoryOverlayDir) opts.private = true;
      if (opts.undo) return await undoAdoption(store, root, opts);
      const all = opts.private ? store.allRecs("decisions") : store.json.loadAll("decisions");
      const drafts = all.filter(isReviewDraft);
      if (!drafts.length) {
        console.log("\u2713 No drafts are waiting for you.");
        return;
      }
      if (opts.dryRun) {
        console.log(`Would adopt ${drafts.length} draft(s) as advice (they still never block):`);
        for (const d of drafts) console.log(`  ${d.id}  [${d.provenance.source} ${d.provenance.confidence}]  ${d.title}`);
        console.log(`
${dim("Dry run \u2014 nothing changed. Re-run without --dry-run to adopt. Roadmap intent? Re-declare it with hunch_record_decision(status:proposed).")}`);
        return;
      }
      for (const d of drafts) console.log(`  ${d.id}  ${d.title}`);
      if (!await gatePerson(`accept these ${drafts.length} draft(s)`, `adopt-${drafts.length}`, drafts.map((d) => d.id))) return;
      let adopted = 0;
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const touchedHomes = /* @__PURE__ */ new Set();
      for (const d of drafts) {
        const home = opts.private ? decisionMemoryHome(store, d.id) : "public";
        touchedHomes.add(home);
        putDecisionInHome(store, { ...d, status: "accepted", provenance: { ...d.provenance, last_verified: now, evidence: [...d.provenance.evidence, adoptedNote(now)] } }, home);
        adopted++;
      }
      store.reindex();
      pumpMemoryHomes(store, root, touchedHomes, "hunch: adopt advisory decisions");
      console.log(`\u2713 Adopted ${adopted} draft(s) as advice. None of them can block an edit until you confirm it by itself.`);
    } finally {
      store.close();
    }
  });
}

export {
  workLine,
  registerWorkCommand,
  registerRuleCommands
};
