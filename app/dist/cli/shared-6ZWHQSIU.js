import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  applyPrune,
  confirmPrune,
  localChangeRows,
  pruneConfirmQuestion,
  prunePlanFor,
  recordWorkspaceSnapshot,
  renderBranchTable,
  renderPrunePlan,
  renderWorktreeTable,
  workspaceLedgerView
} from "./shared-Q3UXDLEV.js";
import {
  formatSearchHit
} from "./shared-GOUCFXYC.js";
import {
  verdict
} from "./shared-P3G3BAQZ.js";
import {
  WorktreeStays,
  forgetSaved,
  grouped,
  installFolders,
  planRemoval,
  removeWorktree,
  restoreSaved,
  savedRecords
} from "./shared-RLYVDSCO.js";
import {
  scanWorktreesAsync
} from "./shared-FNOQPQ3X.js";
import {
  moveToOverlay,
  refreshGroundingAfterMove
} from "./shared-7QEJQ6OQ.js";
import {
  isPrivateHere
} from "./shared-6BQ4QAJ6.js";
import {
  CHANGES_DIR
} from "./shared-VPXFSU32.js";
import {
  EXIT_PERSON_REQUIRED,
  fail,
  pumpMemoryHome,
  requirePerson,
  storeFor,
  unknownPublicKindsWarning,
  unreadablePolicyLine
} from "./shared-X3MMPR5S.js";
import {
  refreshLocalIndex
} from "./shared-5P5VKGZ7.js";
import {
  clearTrackedStore,
  openTeamStore
} from "./shared-PZD2KZNQ.js";
import {
  stowWaiting
} from "./shared-5ZEG4VDU.js";
import {
  indexRepo
} from "./shared-72E6SGAB.js";
import {
  ensureSharedOverlayPointer,
  groundingRefreshSuppressed
} from "./shared-O2ZQAVMB.js";
import {
  HunchStore,
  isStateKind,
  labelLeaksIdentity,
  loadOrCreateMachine,
  machineFile,
  removeRepoProfile,
  repoIdForgetConflict,
  repoIdOf,
  repoProfileKey,
  resolveRepoProfile,
  selectEmbedder,
  setMachineLabel
} from "./shared-GYDDFVFT.js";
import {
  JsonStore,
  MAX_JSON_INDEX_BYTES,
  MAX_JSON_RECORD_BYTES
} from "./shared-EVSZWU4K.js";
import {
  effectiveForbids,
  liveSelectionRecords,
  selectForTask
} from "./shared-5NCXN4AJ.js";
import {
  describePolicyNotCommitted,
  policyNotCommitted
} from "./shared-Y6B7FAW5.js";
import {
  fileAtRef,
  gitCommonDir,
  gitTrackedPaths,
  isGitRepo,
  memoryConfigTextProblem,
  memoryPolicy,
  memoryPolicyProblem,
  parseConfigText,
  rangeFilesOrNull,
  readConfig,
  revExists,
  worktreePaths
} from "./shared-HWYFA3VJ.js";
import {
  migrateRaw
} from "./shared-OCEYVUZF.js";
import {
  ENTITY_KINDS,
  SCHEMAS,
  branchRows,
  publicWorkspaceRemovalRecipe,
  sameCanonical,
  worktreeRows,
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  compareCodeUnits
} from "./shared-XYNG3PFX.js";
import {
  external_exports
} from "./shared-77NZ7UWF.js";
import {
  isParserLoadError
} from "./shared-TOJPP3YW.js";
import {
  captureConflicts,
  isLive
} from "./shared-QBC67WMA.js";
import {
  findRoot,
  hunchPaths,
  included,
  scopeCovers
} from "./shared-RMPEXU5T.js";

// src/cli/memoryCommands.ts
import { existsSync as existsSync3, readFileSync as readFileSync2 } from "node:fs";
import { spawnSync } from "node:child_process";
import { join as join2, resolve as resolve3 } from "node:path";

// src/cli/worktreeRemoveCommand.ts
import { existsSync } from "node:fs";
import { resolve } from "node:path";
async function person(action, id) {
  const r = await requirePerson(action, id);
  if (r.ok) return true;
  console.error(`error: ${r.message}
Nothing was changed.`);
  process.exitCode = EXIT_PERSON_REQUIRED;
  return false;
}
var inGit = (root) => isGitRepo(root) || !!gitCommonDir(root);
var list = (title, lines) => {
  if (lines.length) {
    console.log(`
${title}`);
    for (const l of lines) console.log(`  ${l}`);
  }
};
function preview(plan) {
  console.log(`${plan.home}  (${plan.branch || "no branch"} at ${plan.at.slice(0, 8)})`);
  list("Records no commit has. Each is saved in Git's common folder first:", plan.records.filter((r) => r.state === "new").map((r) => r.path));
  list("Committed files Hunch changed since. The changed version is saved too:", plan.records.filter((r) => r.state !== "new").map((r) => `${r.path}${r.state === "deleted" ? " (deleted there)" : ""}`));
  list("Ignored files that are not Hunch's. Git deletes them for good, and nothing saves them:", grouped(plan.ignored));
  list("Goes too, and can be installed again:", installFolders(plan.installed));
}
async function removeWorktreeCommand(path, opts) {
  const root = findRoot();
  if (!inGit(root)) return fail("`hunch worktree remove` needs a git repo");
  try {
    const plan = planRemoval(root, resolve(path));
    preview(plan);
    if (plan.refusals.length) {
      list("It stays, because:", plan.refusals);
      process.exitCode = 1;
      return;
    }
    const changed = plan.records.filter((r) => r.state !== "new").length;
    const ask = [plan.ignored.length ? `delete ${plan.ignored.length} ignored file(s) that nothing saves` : "", changed ? `take back ${changed} change(s) of Hunch's to committed files` : ""].filter(Boolean).join(" and ");
    if (opts.dryRun) {
      console.log(`
Dry run: nothing was changed.${ask ? ` A person has to agree to ${ask}.` : ""}`);
      return;
    }
    if (ask && !await person(`remove this worktree, ${ask}`, plan.branch || plan.at.slice(0, 8))) return;
    removeWorktree(plan);
    console.log(`
\u2713 worktree removed; ${plan.branch ? `the branch ${plan.branch} is still there` : "its commit is still on a branch"}`);
    const saved = savedRecords(root).records.filter((r) => r.worktree === plan.home).length;
    if (existsSync(plan.home)) console.log(`  \u26A0 Something was written to ${plan.home} in the meantime. It was left alone.`);
    if (saved) console.log(`  ${saved} record(s) saved from it. To see them or bring one back: hunch worktree records`);
  } catch (error) {
    if (!(error instanceof WorktreeStays)) throw error;
    fail(error.message);
  }
}
var line = (r) => `${r.id}  ${r.path}${r.state === "new" ? "" : ` (${r.state} there)`}  ${r.branch || "no branch"} at ${r.at.slice(0, 8)}  ${new Date(r.saved).toISOString().slice(0, 16).replace("T", " ")}`;
async function worktreeRecordsCommand(opts) {
  const root = findRoot();
  if (!inGit(root)) return fail("`hunch worktree records` needs a git repo");
  if ([opts.show, opts.restore, opts.forget].filter(Boolean).length > 1) return fail("--show, --restore and --forget go one at a time");
  try {
    const { records, unreadable } = savedRecords(root);
    for (const f of unreadable) console.error(`\u26A0 this copy can't be read, and was left alone: ${f}`);
    const ids = opts.restore ?? opts.forget ?? (opts.show ? [opts.show] : []);
    const picked = ids.map((id) => ({ id, record: records.find((r) => r.id === id) }));
    const missing = picked.filter((p) => !p.record).map((p) => p.id);
    if (missing.length) return fail(`no saved record ${missing.join(", ")}. Nothing was changed; \`hunch worktree records\` lists them.`);
    const chosen = picked.map((p) => p.record);
    if (opts.show) {
      process.stdout.write(chosen[0].data);
      return;
    }
    if (opts.restore) {
      for (const r of chosen) {
        try {
          console.log(restoreSaved(root, r) === "written" ? `\u2713 ${r.path} is back` : `\u2713 ${r.path} is here already, the same`);
        } catch (error) {
          if (!(error instanceof WorktreeStays)) throw error;
          fail(error.message);
        }
      }
      return;
    }
    if (opts.forget) {
      for (const r of chosen) console.log(`  ${line(r)}`);
      if (!await person(`delete ${chosen.length} saved record(s) for good`, `forget-${chosen.length}`)) return;
      for (const r of chosen) forgetSaved(root, r.id);
      console.log(`\u2713 ${chosen.length} saved record(s) deleted`);
      return;
    }
    if (!records.length) {
      console.log("No records were saved from removed worktrees.");
      return;
    }
    for (const r of records) console.log(line(r));
  } catch (error) {
    if (!(error instanceof WorktreeStays)) throw error;
    fail(error.message);
  }
}

// src/store/strays.ts
import { createHash } from "node:crypto";
import { existsSync as existsSync2, lstatSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { basename, join, resolve as resolve2 } from "node:path";
function physical(path) {
  try {
    const real = realpathSync.native(path);
    return process.platform === "win32" ? real.toLowerCase() : real;
  } catch {
    return null;
  }
}
function idOf(value) {
  const id = value && typeof value === "object" ? value.id : void 0;
  return typeof id === "string" ? id : null;
}
function findStrays(store, root) {
  if (store.memoryPolicyProblem) return { home: null, refused: store.memoryPolicyProblem, strays: [] };
  if (!store.privateDir) return { home: null, strays: [] };
  const home = store.privateDir;
  const overlay = physical(home);
  const kinds = ENTITY_KINDS.filter((kind) => {
    try {
      return store.captureHome(false, kind) === "private";
    } catch {
      return false;
    }
  });
  if (!kinds.length) return { home, strays: [] };
  const checkouts = [];
  const seen = /* @__PURE__ */ new Set();
  for (const candidate of [root, ...worktreePaths(root)]) {
    const checkout = resolve2(candidate);
    const key = physical(checkout);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if (overlay && physical(join(checkout, ".hunch")) === overlay) continue;
    checkouts.push(checkout);
  }
  const strays = [];
  let tracked = 0;
  for (const checkout of checkouts) {
    if (!existsSync2(join(checkout, ".hunch"))) continue;
    const trackedFiles = new Set(gitTrackedPaths(checkout, [".hunch"]).map((rel) => pathKey(join(checkout, rel))));
    let json;
    try {
      json = new JsonStore(hunchPaths(checkout));
    } catch (error) {
      strays.push({ checkout, kind: kinds[0], id: null, status: "invalid", source: join(checkout, ".hunch"), note: `could not open: ${error.message}` });
      continue;
    }
    for (const kind of kinds) {
      try {
        const isRoot = checkout === resolve2(root);
        const count = scanKind(store, json, checkout, kind, strays, trackedFiles, isRoot);
        if (isRoot) tracked += count;
      } catch (error) {
        strays.push({ checkout, kind, id: null, status: "invalid", source: join(checkout, ".hunch", kind), note: `could not read: ${error.message}` });
      }
    }
  }
  const kindOrder = (kind) => ENTITY_KINDS.indexOf(kind);
  strays.sort((a, b) => compareCodeUnits(a.checkout, b.checkout) || kindOrder(a.kind) - kindOrder(b.kind) || compareCodeUnits(a.id ?? "", b.id ?? "") || compareCodeUnits(a.source, b.source));
  return { home, strays, tracked };
}
var V4_NULLABLE = ["source_session", "source_run", "challenge"];
function withoutV4Nulls(record) {
  if (typeof record !== "object" || record === null) return record;
  const copy = { ...record };
  for (const key of V4_NULLABLE) if (copy[key] === null) delete copy[key];
  return copy;
}
var sameRecord = (a, b) => sameCanonical(withoutV4Nulls(a), withoutV4Nulls(b));
var pathKey = (path) => process.platform === "win32" ? resolve2(path).toLowerCase() : resolve2(path);
function scanKind(store, json, checkout, kind, strays, trackedFiles, isRoot) {
  const isTracked = (file) => trackedFiles.has(pathKey(file));
  const loaded = json.loadAll(kind);
  const firstById = /* @__PURE__ */ new Map();
  for (const record of loaded) {
    const id = record.id;
    if (!firstById.has(id)) firstById.set(id, record);
  }
  const single = json.isSingleFileKind(kind);
  const all = json.rawRecordFiles(kind);
  for (const { file, error } of all) {
    if (error !== void 0 && !isTracked(file)) strays.push({ checkout, kind, id: null, status: "invalid", source: file, note: `could not read: ${error}` });
  }
  const files = all.filter((f) => f.error === void 0);
  const indexFile = files[0]?.file ?? join(checkout, ".hunch", kind, "index.json");
  const fileById = /* @__PURE__ */ new Map();
  if (!single) {
    for (const { file, text } of files) {
      let id;
      try {
        id = idOf(JSON.parse(text));
      } catch {
        id = null;
      }
      if (id === null) continue;
      if (basename(file) === `${id}.json` || !fileById.has(id)) fileById.set(id, file);
    }
  }
  const sourceOf = (id) => single ? indexFile : fileById.get(id) ?? join(checkout, ".hunch", kind, `${id}.json`);
  const trackedCount = all.filter((f) => isTracked(f.file)).length;
  if (single && isTracked(indexFile)) return trackedCount;
  for (const [id, record] of firstById) {
    if (isTracked(sourceOf(id))) continue;
    const publicCopy = store.json.get(kind, id);
    if (publicCopy && !isRoot) {
      if (!sameRecord(publicCopy, record)) strays.push({ checkout, kind, id, status: "differs", source: sourceOf(id), note: "differs from the repo's public copy" });
      continue;
    }
    const existing = store.overlayRec(kind, id);
    if (existing) {
      if (!sameRecord(existing, record)) strays.push({ checkout, kind, id, status: "differs", source: sourceOf(id) });
      continue;
    }
    let unreadable;
    try {
      unreadable = store.hasPrivateRecordFile(kind, id);
    } catch {
      unreadable = true;
    }
    strays.push(unreadable ? { checkout, kind, id, status: "differs", source: sourceOf(id), note: store.hasPrivateTombstone(kind, id) ? "overlay holds a merge tombstone (deleted by merge); remove it to restore" : "overlay file unreadable" } : { checkout, kind, id, status: "missing", source: sourceOf(id), record });
  }
  if (single) {
    if (all.some((f) => f.error !== void 0)) return trackedCount;
    let skipped;
    try {
      skipped = json.rawRecordCount(kind) > loaded.length;
    } catch {
      skipped = true;
    }
    if (skipped) strays.push({ checkout, kind, id: null, status: "invalid", source: indexFile, note: "the index holds entries the loader skipped" });
    return trackedCount;
  }
  const version = json.schemaVersion();
  for (const { file, text } of files) {
    if (isTracked(file)) continue;
    if (firstById.has(basename(file).slice(0, -".json".length))) continue;
    let raw;
    try {
      raw = JSON.parse(text);
    } catch {
      raw = void 0;
    }
    const id = idOf(raw);
    if (id !== null && firstById.has(id)) {
      const parsed = SCHEMAS[kind].safeParse(migrateRaw(kind, raw, version));
      if (parsed.success && sameRecord(parsed.data, firstById.get(id))) continue;
    }
    strays.push({ checkout, kind, id, status: "invalid", source: file, note: "the loader could not read this file" });
  }
  return trackedCount;
}
function importStrays(store, scan) {
  const result = { imported: [], quarantined: [], failed: [] };
  for (const stray of scan.strays) {
    try {
      if (stray.status === "missing" && stray.id !== null) {
        const existing = store.overlayRec(stray.kind, stray.id);
        let present = !!existing;
        if (!present) {
          try {
            present = store.hasPrivateRecordFile(stray.kind, stray.id);
          } catch {
            present = true;
          }
        }
        if (!present && liveTopicConflict(store, stray)) {
          result.quarantined.push({ stray, file: quarantine(store, stray, "collision") });
          continue;
        }
        if (!present) {
          store.putPrivate(stray.kind, stray.record, { asIs: true });
          result.imported.push(stray);
          continue;
        }
        if (existing && sameRecord(existing, stray.record)) {
          result.imported.push(stray);
          continue;
        }
      }
      result.quarantined.push({ stray, file: quarantine(store, stray) });
    } catch (error) {
      result.failed.push({ stray, error: error.message });
    }
  }
  return result;
}
function liveTopicConflict(store, stray) {
  if (stray.kind !== "decisions") return false;
  const d = stray.record;
  if (!d.topic || !isLive(d)) return false;
  return captureConflicts(store.recs("decisions"), d.topic, d.id, null).length > 0;
}
function quarantine(store, stray, as) {
  if (!store.privateDir) throw new Error("no overlay is configured to quarantine into");
  const stat = lstatSync(stray.source);
  const maxBytes = store.json.isSingleFileKind(stray.kind) ? MAX_JSON_INDEX_BYTES : MAX_JSON_RECORD_BYTES;
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > maxBytes) {
    throw new Error(`${stray.source} is not a plain file the store would read; inspect it by hand`);
  }
  const bytes = readFileSync(stray.source);
  const slug = basename(stray.checkout).replace(/[^A-Za-z0-9._-]/g, "_") || "checkout";
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
  const status = as ?? (stray.status === "missing" ? "differs" : stray.status);
  const dir = join(store.privateDir, "strays", status, stray.kind);
  const file = join(dir, `${slug}-${hash}-${basename(stray.source)}`);
  if (existsSync2(file)) {
    if (readFileSync(file).equals(bytes)) return file;
    throw new Error(`refusing to overwrite ${file}: it holds different bytes`);
  }
  mkdirSync(dir, { recursive: true });
  writeFileAtomic(file, bytes);
  return file;
}

// src/eval/harness.ts
async function evaluateRetrieval(store, cases, opts = {}) {
  const k = opts.k ?? 10;
  const perCase = [];
  for (const c of cases) {
    const hits = opts.kind ? await store.searchScoped(c.query, opts.kind, k, { embedder: opts.embedder }) : await store.hybridSearch(c.query, k, {
      embedder: opts.embedder,
      graphWeight: opts.graphWeight,
      graphDepth: opts.graphDepth,
      graphNodeCap: opts.graphNodeCap,
      graphTokenCap: opts.graphTokenCap
    });
    const top = hits.slice(0, k).map((h) => h.ref);
    const expected = new Set(c.expected);
    let found = 0;
    let rr = 0;
    top.forEach((ref, i) => {
      if (!expected.has(ref)) return;
      found++;
      if (rr === 0) rr = 1 / (i + 1);
    });
    perCase.push({
      query: c.query,
      expected: c.expected.length,
      found,
      recall: c.expected.length ? found / c.expected.length : 0,
      rr
    });
  }
  const n = perCase.length || 1;
  return {
    n: perCase.length,
    k,
    recallAtK: perCase.reduce((s, r) => s + r.recall, 0) / n,
    mrr: perCase.reduce((s, r) => s + r.rr, 0) / n,
    hitRate: perCase.reduce((s, r) => s + (r.found > 0 ? 1 : 0), 0) / n,
    perCase
  };
}
async function evaluateTraversalLift(store, cases, opts = {}) {
  const oneHop = await evaluateRetrieval(store, cases, { ...opts, graphDepth: 1 });
  const bounded = await evaluateRetrieval(store, cases, opts);
  return {
    oneHop,
    bounded,
    recallDelta: bounded.recallAtK - oneHop.recallAtK,
    mrrDelta: bounded.mrr - oneHop.mrr
  };
}
function loadGoldenSet(raw) {
  const data = JSON.parse(raw);
  if (!Array.isArray(data)) throw new Error("golden set must be a JSON array of { query, expected[] }");
  return data.map((c, i) => {
    if (!c || typeof c.query !== "string" || !Array.isArray(c.expected))
      throw new Error(`golden case ${i} must be { query: string, expected: string[] }`);
    return { query: c.query, expected: c.expected.map(String), note: typeof c.note === "string" ? c.note : void 0 };
  });
}

// src/eval/guards.ts
var surfaced = (v) => v === "block" || v === "warn";
var matches = (expect, got) => expect === "catch" ? surfaced(got) : got === expect;
function loadGuardCases(json) {
  const raw = JSON.parse(json);
  if (!Array.isArray(raw)) throw new Error("expected a JSON array of guard cases");
  return raw.map((c, i) => {
    const x = c;
    if (!x || typeof x.name !== "string" || !Array.isArray(x.files) || !["block", "warn", "pass", "catch"].includes(x.expect)) {
      throw new Error(`case ${i}: need { name, files: [..], expect: "block"|"warn"|"pass"|"catch", diff? }`);
    }
    return { name: x.name, files: x.files, diff: typeof x.diff === "string" ? x.diff : "", expect: x.expect };
  });
}
function evalGuards(store, cases) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const perCase = cases.map((c) => {
    const got = verdict(store.buildCheckReport(c.files, c.diff ?? "", { strict: true, lastChange: () => now }));
    return { name: c.name, expect: c.expect, got, ok: matches(c.expect, got) };
  });
  const shouldSurface = cases.filter((c) => c.expect !== "pass").length;
  const shouldPass = cases.length - shouldSurface;
  return {
    total: cases.length,
    shouldSurface,
    surfaced: perCase.filter((p) => p.expect !== "pass" && surfaced(p.got)).length,
    hardBlocked: perCase.filter((p) => p.expect !== "pass" && p.got === "block").length,
    shouldPass,
    falsePositives: perCase.filter((p) => p.expect === "pass" && surfaced(p.got)).length,
    accuracy: perCase.length ? perCase.filter((p) => p.ok).length / perCase.length : 0,
    perCase
  };
}
function generateGuardCases(store) {
  const cases = [];
  const blocking = store.recs("constraints").filter((c) => c.status === "active" && c.severity === "blocking" && c.scope.length && isVouched(c.provenance?.source));
  for (const c of blocking) {
    const file = pathForGlob(included(c.scope)[0] ?? c.scope[0]);
    const line2 = violatingLine(c);
    if (line2) {
      cases.push({ name: `BLOCK \xB7 ${c.statement.slice(0, 56)}`, files: [file], diff: addLineDiff(file, line2), expect: "block" });
    } else {
      cases.push({ name: `CATCH \xB7 ${c.statement.slice(0, 56)}`, files: [file], expect: "catch" });
    }
  }
  for (const p of ["docs/__eval__notes.md", "scripts/__eval__.txt", ".github/__eval__.yml"]) {
    if (!blocking.some((c) => scopeCovers(p, c.scope))) {
      cases.push({ name: `PASS \xB7 unrelated ${p}`, files: [p], expect: "pass" });
    }
  }
  return cases;
}
function violatingLine(c) {
  const f = effectiveForbids(c);
  if (f?.deps.length) return `import _x from "${f.deps[0]}";`;
  if (f?.symbols.length) return `const _v = ${f.symbols[0]}();`;
  return null;
}
function addLineDiff(file, line2) {
  return `diff --git a/${file} b/${file}
--- a/${file}
+++ b/${file}
@@ -1,1 +1,2 @@
 const __base = 1;
+${line2}
`;
}
var isVouched = (source) => !!source && (source.includes("human_confirmed") || source === "derived");
function pathForGlob(glob) {
  if (!/[*]/.test(glob)) return glob;
  let p = glob.replace(/\*\*/g, "x").replace(/\*/g, "x").replace(/\/+/g, "/").replace(/\/$/, "");
  if (!/\.[a-z0-9]+$/i.test(p)) p += "/__eval__.ts";
  return p.replace(/^\.?\//, "");
}

// src/eval/grounding.ts
function scoreGroundingCase(delivered, c) {
  const out = [...new Set(delivered)];
  const eligible = new Set(c.eligible);
  const tp = out.filter((id) => eligible.has(id)).length;
  const missed = [...eligible].filter((id) => !out.includes(id));
  const judged = c.allowed !== "any";
  const accept = /* @__PURE__ */ new Set([...eligible, ...judged ? c.allowed ?? [] : []]);
  const falsePositives = judged ? out.filter((id) => !accept.has(id)) : [];
  return {
    name: c.name,
    delivered: out,
    tp,
    fp: judged ? falsePositives.length : null,
    fn: missed.length,
    precision: judged ? out.length ? (out.length - falsePositives.length) / out.length : 1 : null,
    recall: eligible.size ? tp / eligible.size : null,
    false_positives: falsePositives,
    missed
  };
}
function aggregateGrounding(scores) {
  let delivered = 0, accepted = 0, eligible = 0, found = 0, precisionCases = 0, recallCases = 0;
  for (const s of scores) {
    if (s.fp !== null) {
      precisionCases++;
      delivered += s.delivered.length;
      accepted += s.delivered.length - s.fp;
    }
    if (s.recall !== null) {
      recallCases++;
      eligible += s.tp + s.fn;
      found += s.tp;
    }
  }
  return {
    cases: scores.length,
    precision_cases: precisionCases,
    recall_cases: recallCases,
    precision: delivered ? accepted / delivered : 1,
    recall: eligible ? found / eligible : 1
  };
}
function evaluateGroundingSelection(records, cases, opts = {}) {
  const scores = cases.map((c) => scoreGroundingCase(selectForTask(records, c.prompt, opts).qualifying, c));
  return { cases: scores, aggregate: aggregateGrounding(scores) };
}
var GroundingCaseSchema = external_exports.object({
  name: external_exports.string().min(1),
  prompt: external_exports.string().min(1),
  eligible: external_exports.array(external_exports.string()),
  allowed: external_exports.union([external_exports.array(external_exports.string()), external_exports.literal("any")]).optional()
}).strict();
function loadGroundingCases(json) {
  const parsed = external_exports.array(GroundingCaseSchema).safeParse(JSON.parse(json));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`invalid grounding case at ${issue.path.join(".") || "(root)"}: ${issue.message}`);
  }
  const seen = /* @__PURE__ */ new Set();
  for (const c of parsed.data) {
    if (seen.has(c.name)) throw new Error(`duplicate grounding case name "${c.name}"`);
    seen.add(c.name);
  }
  return parsed.data;
}

// src/cli/memoryCommands.ts
var CONSTITUTION_DIRS = ["policies", "proofs", "plans", "evidence", "corpora", "dispositions", "shadow"];
function reportMigratedGrounding(root, docs, moved) {
  if (docs.changed.length) console.log(`grounding docs updated (commit them with the deletions): ${docs.changed.join(", ")}`);
  else if (moved) console.log("grounding docs: none changed");
  const refresh = groundingRefreshSuppressed(root) ? "remove those rule lines by hand (Hunch does not refresh docs in a linked worktree whose .hunch/ is not tracked)" : "run `hunch grounding --refresh --force`";
  for (const { doc, error } of docs.failed) console.log(`\u26D4 ${doc} could not be updated and may still show private records: ${error}. Finish: fix that, then ${refresh}`);
  for (const { doc, ids, outside } of docs.published) {
    console.log(`\u26D4 ${doc} STILL PUBLISHES private record(s): ${ids.join(", ")}. Finish: ${outside ? "remove those rule lines by hand (they are outside Hunch's block)" : refresh}`);
  }
  if (!docs.generated) console.log("\u26A0 generated wiki pages and exports were not checked for private records (git grep failed)");
  else if (docs.generated.length) console.log(`\u26A0 generated files that may still show private records: ${docs.generated.join(", ")}. Regenerate them with \`hunch wiki --heal\`, \`hunch export-adr\` or \`hunch export-hld\``);
  return docs.failed.length > 0 || docs.published.length > 0;
}
function registerMemoryCommands(program) {
  const memoryPolicyCmd = program.command("memory-policy").description("See which records live in this repository and which live outside it.");
  memoryPolicyCmd.command("status").description("Show where records go now.").action(() => {
    const root = findRoot();
    const store = new HunchStore(hunchPaths(root)), policy = store.memoryPolicy;
    const remembered = policy.home === "overlay" && readConfig(hunchPaths(root)).memory === void 0;
    const problem = memoryPolicyProblem(hunchPaths(root));
    if (problem) {
      console.log(unreadablePolicyLine(problem));
      process.exitCode = 1;
    } else console.log(policy.home === "overlay" ? `memory policy: home=overlay; public kinds: ${[...policy.publicKinds].join(", ")}${remembered ? " (kept by this clone; this branch's .hunch/config.json doesn't say it)" : ""}` : "memory policy: home=repo");
    if (policy.unknownKinds.length) console.log(unknownPublicKindsWarning(policy.unknownKinds));
    const notCommitted = problem ? null : policyNotCommitted(root);
    if (notCommitted) console.log(describePolicyNotCommitted(notCommitted));
    try {
      console.log(store.privateDir ? `overlay:       ${store.privateDir} (${store.mode}; source: ${store.overlaySource})` : "overlay:       none configured");
    } finally {
      store.close();
    }
    const { entry: profile, conflict } = resolveRepoProfile(root);
    const repoId = repoIdOf(root);
    const identity = [repoProfileKey(root), repoId && `repo id ${repoId}`].filter(Boolean).join(" / ");
    console.log(profile ? `profile:       ${profile.privateDir} (${profile.mode}, auto-commit ${profile.autoCommit ? "on" : "off"}${profile.updated_at ? `, updated ${profile.updated_at}` : ""})` : `profile:       none for ${identity || "this checkout (no origin remote, no repo_id)"}`);
    if (conflict) console.log(`profile:       \u26A0 ${conflict}`);
  });
  memoryPolicyCmd.command("check").description("Fail when a branch adds a record that belongs outside this repository.").option("--base <ref>", "the ref the branch is compared against", "origin/main").action((opts) => {
    const root = findRoot();
    if (!revExists(opts.base, root)) return fail(`base ref "${opts.base}" not found \u2014 fetch it before running the memory policy check`);
    const headProblem = memoryPolicyProblem(hunchPaths(root));
    if (headProblem) return fail(`${headProblem}, so the memory policy cannot be judged \u2014 fix the file`);
    let baseConfig = {};
    const baseText = fileAtRef(opts.base, ".hunch/config.json", root);
    if (baseText) {
      const baseProblem = memoryConfigTextProblem(baseText);
      if (baseProblem) {
        console.log(`\u26A0 base ${opts.base}: ${baseProblem}; judging it as home=overlay`);
        baseConfig = { memory: { home: "overlay" } };
      } else baseConfig = parseConfigText(baseText);
    }
    const changed = rangeFilesOrNull(opts.base, root);
    if (changed === null) return fail(`cannot diff ${opts.base}...HEAD (no merge base?) \u2014 fetch full history before running the memory policy check`);
    const artifactProblems = changed.flatMap((path) => {
      const parts = path.split("/");
      if (parts[0] !== ".hunch" || parts.length < 3 || !CONSTITUTION_DIRS.includes(parts[1]) || !path.endsWith(".json")) return [];
      let record;
      try {
        record = parseConfigText(fileAtRef("HEAD", path, root) ?? "");
      } catch {
        return [`${path} (not readable JSON)`];
      }
      const dataClass = record && typeof record === "object" ? record.data_class : void 0;
      return dataClass === "public" ? [] : [`${path} (data_class ${dataClass === void 0 ? "missing" : JSON.stringify(dataClass)})`];
    });
    if (artifactProblems.length) {
      console.log(`\u26D4 memory policy: ${artifactProblems.length} constitution artifact(s) committed public without data_class "public" since ${opts.base}:`);
      for (const problem of artifactProblems) console.log(`  ${problem}`);
      console.log('Fix: move them to the private overlay (data_class private/secret lives there), or declare data_class "public" if they are meant to be public.');
      process.exitCode = 1;
    }
    const policies = [memoryPolicy(readConfig(hunchPaths(root))), memoryPolicy(baseConfig)].filter((p) => p.home === "overlay");
    if (!policies.length) {
      console.log("no overlay memory policy");
      return;
    }
    const policy = { home: "overlay", publicKinds: new Set([...policies[0].publicKinds].filter((k) => policies.every((p) => p.publicKinds.has(k)))) };
    const kinds = [...ENTITY_KINDS, CHANGES_DIR];
    const offending = changed.filter((path) => {
      const parts = path.split("/");
      return parts[0] === ".hunch" && parts.length >= 2 && kinds.includes(parts[1]) && !policy.publicKinds.has(parts[1]);
    });
    if (!offending.length) {
      console.log(`\u2713 memory policy: no overlay-homed record added or modified in the public store since ${opts.base}`);
      return;
    }
    console.log(`\u26D4 memory policy: ${offending.length} public record(s) of overlay-homed kinds added or modified since ${opts.base}:`);
    for (const path of offending) console.log(`  ${path}`);
    console.log(`The policy in .hunch/config.json homes every kind except ${[...policy.publicKinds].join(", ")} in the overlay, so these must not be committed here.`);
    console.log("Fix: capture them through the overlay, or move them with `hunch memory-policy migrate` and commit the deletions.");
    process.exitCode = 1;
  });
  memoryPolicyCmd.command("migrate").description("Move such records to their place.").option("--dry-run", "list what would move and write nothing").action((opts) => {
    const root = findRoot();
    const store = new HunchStore(hunchPaths(root));
    try {
      if (store.memoryPolicy.home !== "overlay") {
        console.log("no overlay memory policy \u2014 nothing to migrate");
        return;
      }
      if (!store.privateDir) {
        return fail("Refused: memory-policy migrate needs an overlay to move records into, and none is configured. Configure one with `hunch private <dir>`, `hunch shared --repo <url>`, or HUNCH_PRIVATE_DIR; nothing was moved.");
      }
      const { moved, conflicts, leftovers, skipped } = moveToOverlay(store, { dryRun: opts.dryRun, log: (line2) => console.log(line2) });
      console.log(opts.dryRun ? `${moved.length} record(s) would move to ${store.privateDir}; nothing was written` : `${moved.length} record(s) moved to ${store.privateDir}; review, then commit the public deletions (and the overlay)`);
      if (conflicts) console.log(`\u26D4 ${conflicts} conflicting record(s) were not moved`);
      if (leftovers) console.log(`\u26D4 ${leftovers} record(s) still have a public copy in a misnamed file`);
      if (skipped) console.log(`\u26D4 ${skipped} public file(s) the loader skipped stay public`);
      const docsUnfinished = !opts.dryRun && reportMigratedGrounding(root, refreshGroundingAfterMove(root, store, moved.length > 0), moved.length > 0);
      if (conflicts || leftovers || skipped || docsUnfinished) process.exitCode = 1;
    } finally {
      store.close();
    }
  });
  memoryPolicyCmd.command("strays").description("List records left behind in this copy or a worktree.").option("--import", "copy missing records into the overlay; quarantine differing or unreadable files under <overlay>/strays/ for a human").action((opts) => {
    const root = findRoot();
    const store = new HunchStore(hunchPaths(root));
    try {
      if (store.memoryPolicyProblem) return fail(`refused: ${store.memoryPolicyProblem}`);
      if (store.memoryPolicy.home !== "overlay") {
        console.log("no overlay memory policy \u2014 nothing is overlay-homed");
        return;
      }
      if (!store.privateDir) {
        return fail("Refused: the memory policy homes records in an overlay, but no overlay is configured. Configure one with `hunch private <dir>`, `hunch shared --repo <url>`, or HUNCH_PRIVATE_DIR.");
      }
      const scan = findStrays(store, root);
      if (scan.refused) return fail(`refused: ${scan.refused}`);
      for (const s of scan.strays) {
        console.log(`\u2022 [${s.status}] ${s.kind} ${s.id ?? "(no id)"}  ${s.source}${s.note ? ` \u2014 ${s.note}` : ""}`);
      }
      if (!scan.strays.length) console.log(`no strays \u2014 every overlay-homed record in this repo's checkouts is in ${scan.home}`);
      if (scan.tracked) console.log(`${scan.tracked} committed record(s) of overlay-homed kinds \u2014 hunch memory-policy migrate moves them`);
      if (!opts.import || !scan.strays.length) return;
      const result = importStrays(store, scan);
      for (const q of result.quarantined) console.log(`  quarantined ${q.stray.kind} ${q.stray.id ?? "(no id)"} \u2192 ${q.file}`);
      for (const x of result.failed) console.error(`  \u26D4 ${x.stray.kind} ${x.stray.id ?? "(no id)"}: ${x.error}`);
      console.log(`imported ${result.imported.length}, quarantined ${result.quarantined.length}, failed ${result.failed.length}`);
      if (result.failed.length) process.exitCode = 1;
    } finally {
      store.close();
    }
  });
  memoryPolicyCmd.command("forget").description("Forget where this machine keeps the memory of this project.").action(() => {
    const root = findRoot();
    const key = repoProfileKey(root);
    const refused = repoIdForgetConflict(root);
    if (removeRepoProfile(root)) {
      console.log(`removed the machine profile entry for ${key || "this checkout's repo_id"}`);
      if (refused) console.error(`\u26A0 kept ${refused}`);
    } else if (refused) {
      console.error(`refused: ${refused}`);
      process.exitCode = 1;
    } else console.log(`no profile entry for ${key || "this checkout (no origin remote)"}`);
  });
  const worktreeCmd = program.command("worktree <path>").description("Create a git worktree that already has the project's memory.").option("-b, --branch <name>", "create the worktree on a NEW branch").option("--no-share", "don't register the overlay at the git common dir (the worktree won't see private memory)").option("--no-index", "don't build the new worktree's code graph (skip if you'll index later)").action((path, opts) => {
    const root = findRoot();
    if (!isGitRepo(root)) return fail("`hunch worktree` needs a git repo");
    const dest = resolve3(root, path);
    if (existsSync3(dest)) return fail(`path already exists: ${dest}`);
    const rootStore = openTeamStore(root).store;
    const overlay = rootStore.privateDir;
    const autoCommit = rootStore.privateAutoCommit;
    const overlayMode = rootStore.mode === "shared" ? "shared" : "private";
    rootStore.close();
    clearTrackedStore();
    const r = spawnSync("git", ["-C", root, "worktree", "add", ...opts.branch ? ["-b", opts.branch] : [], dest], { stdio: "inherit" });
    if (r.status !== 0) return fail("git worktree add failed");
    let shareNote;
    if (!opts.share) {
      shareNote = `  \xB7 --no-share \u2014 the worktree will NOT see private memory`;
    } else if (overlay && ensureSharedOverlayPointer(root, overlay, autoCommit, overlayMode, true)) {
      shareNote = `  \u2713 memory shared via the git common dir \u2014 this worktree sees the same decisions / bugs / constraints`;
    } else if (overlay) {
      shareNote = `  \xB7 could not register the shared overlay pointer (no git common dir?)`;
    } else {
      shareNote = "  \u2713 the memory is part of this repository, so the worktree has what its branch has committed";
    }
    let indexNote = "";
    if (opts.index !== false) {
      const wstore = openTeamStore(dest).store;
      try {
        wstore.json.ensureDirs();
        if (wstore.json.loadAll("symbols").length === 0) {
          const res = indexRepo(wstore, dest, { source: { kind: "commit", ref: "HEAD" } });
          wstore.reindex();
          indexNote = `
  \u2713 indexed ${res.files} file(s) \u2192 ${res.symbols} symbols \u2014 blast-radius ready (code graph isn't committed here)`;
        } else {
          wstore.reindex();
          indexNote = `
  \u2713 code graph present in the checkout \u2014 blast-radius ready`;
        }
      } catch (error) {
        if (!isParserLoadError(error)) throw error;
        indexNote = `
  \xB7 code graph skipped \u2014 ${error.message}
    (the worktree is ready; run \`hunch index\` there once the parser loads)`;
      } finally {
        wstore.close();
        clearTrackedStore();
      }
    }
    let ledgerNote = "";
    try {
      const lstore = openTeamStore(root).store;
      try {
        const out = recordWorkspaceSnapshot(lstore, root);
        if (out.status === "written") ledgerNote = `
  \u2713 workspace ledger updated (${out.record.worktrees.length} worktree(s) on this machine \u2192 ${out.home === "private" ? "overlay" : "public .hunch/"})`;
      } finally {
        lstore.close();
        clearTrackedStore();
      }
    } catch {
    }
    console.log(
      `\u2713 worktree created \u2192 ${dest}${opts.branch ? ` (new branch ${opts.branch})` : ""}
${shareNote}${indexNote}${ledgerNote}
  hooks + MCP server are shared (worktree-aware) \u2014 open your assistant in the new worktree to start.
  (needs \`hunch\` installed globally; a worktree has no node_modules of its own)`
    );
  });
  worktreeCmd.command("remove <path>").description("Remove a worktree and keep the memory that no commit has. Shows what goes, and asks before anything of yours does.").option("--dry-run", "show what would happen; change nothing").action((path, opts) => removeWorktreeCommand(path, opts));
  worktreeCmd.command("records").description("List the records saved from removed worktrees.").option("--show <id>", "print one of them").option("--restore <ids...>", "bring them back into this checkout, never over another version").option("--forget <ids...>", "delete these copies for good. Shows them and asks first").action((opts) => worktreeRecordsCommand(opts));
  const workspacesCmd = program.command("workspaces").description("See which worktrees are open on which machine.");
  workspacesCmd.command("list", { isDefault: true }).description("List the worktrees on every machine.").option("--machine <label>", "only this machine").option("--branch <name>", "only worktrees on this branch").option("--fetch", "run `git fetch --prune` first (network; off by default)").option("--json", "emit the rows as JSON").action(async (opts) => {
    const { store, root } = storeFor();
    try {
      if (!isGitRepo(root)) return fail("`hunch workspaces` needs a git repo");
      const view = workspaceLedgerView(store, root, { fetch: opts.fetch, localChanges: true, scans: await scanWorktreesAsync(root) });
      let rows = worktreeRows(view.records, { staleAfterDays: view.config.stale_after_days });
      if (opts.machine) rows = rows.filter((r) => r.machine === opts.machine);
      if (opts.branch) rows = rows.filter((r) => r.branch === opts.branch);
      if (opts.json) return console.log(JSON.stringify({ machine: view.machine.label, worktrees: rows, local_changes: localChangeRows(view.local), same_branch: view.local?.sameBranch ?? [] }, null, 2));
      console.log(renderWorktreeTable(view, rows));
    } finally {
      store.close();
    }
  });
  workspacesCmd.command("snapshot").description("Record this machine's worktrees and branches.").option("--fetch", "run `git fetch --prune` first (network; off by default)").option("--dry-run", "print the record that WOULD be written and write nothing").option("--json", "print the record as JSON").option("--quiet", "no output on success (for hooks)").action((opts) => {
    const { store, root } = storeFor();
    try {
      if (!isGitRepo(root)) return fail("`hunch workspaces snapshot` needs a git repo");
      if (!opts.dryRun) stowWaiting(hunchPaths(root).hunch);
      if (!opts.dryRun) {
        try {
          refreshLocalIndex(store, root);
        } catch {
        }
      }
      const out = recordWorkspaceSnapshot(store, root, { fetch: opts.fetch, dryRun: opts.dryRun });
      const record = out.status === "off" || out.status === "private" ? null : out.record;
      if (opts.json || opts.dryRun && record) console.log(JSON.stringify(record, null, 2));
      const say = opts.json ? console.error : console.log;
      if (opts.quiet || out.status === "dry-run") return;
      switch (out.status) {
        case "private":
          return say("Working privately (hunch work): this machine's branches stay on it, nothing recorded.");
        case "off":
          return say('workspaces.publish is "off" in .hunch/config.json \u2014 nothing recorded.');
        case "no-home":
          say("No memory overlay is configured, so this machine's record is not written (queries read this machine live).");
          say("  \xB7 run `hunch private` or `hunch shared --repo <url>` to sync workspaces across machines");
          return say(`  \xB7 or set .hunch/config.json {"workspaces":{"publish_public":true}} to commit it into this repo's .hunch/`);
        case "unchanged":
          return say(`\u2713 unchanged since ${out.previous.observed_at} (${out.record.id}) \u2014 nothing written`);
        case "deferred":
          return say(out.reason === "detached-head" ? "deferred: HEAD is detached \u2014 the next checkout or ledger read records this machine" : "deferred: a git operation is in progress \u2014 the next checkout or ledger read records this machine");
        case "collision":
          return fail(`not written: ${out.reason}
  the stale copy lives in this repo's .hunch/ \u2014 remove it by hand, then snapshot again:
${publicWorkspaceRemovalRecipe(out.record.id, out.record.machine.label)}`);
        case "written":
          return say(`\u2713 recorded ${out.record.worktrees.length} worktree(s), ${out.record.branches.length} branch(es) as ${out.record.machine.label} (${out.record.id}, publish=${out.record.publish}) \u2192 ${out.home === "private" ? "overlay" : "public .hunch/"}${out.flushed ? `, ${out.flushed}` : ""}`);
      }
    } finally {
      store.close();
    }
  });
  workspacesCmd.command("prune").description("List branches and worktrees that are safe to delete.").option("--apply", "execute this machine's commands (asks for confirmation; --yes in a non-interactive shell)").option("--yes", "skip the confirmation prompt (required with --apply when stdin is not a terminal)").option("--fetch", "run `git fetch --prune` first (network; off by default)").option("--json", "emit the plan (and results) as JSON").action(async (opts) => {
    const { store, root } = storeFor();
    try {
      if (!isGitRepo(root)) return fail("`hunch workspaces prune` needs a git repo");
      const view = workspaceLedgerView(store, root, { fetch: opts.fetch, scans: await scanWorktreesAsync(root) });
      const plan = prunePlanFor(view, root);
      if (!opts.apply) {
        if (opts.json) return console.log(JSON.stringify({ machine: view.machine.label, plan }, null, 2));
        console.log(renderPrunePlan(view, plan));
        return console.log(plan.local.length ? "\n(dry run \u2014 `hunch workspaces prune --apply` runs this machine's commands after confirmation)" : "\n(dry run \u2014 nothing to apply on this machine)");
      }
      if (!plan.local.length) {
        if (opts.json) return console.log(JSON.stringify({ machine: view.machine.label, plan, results: [] }, null, 2));
        console.log(renderPrunePlan(view, plan));
        return console.log("\nnothing to apply on this machine");
      }
      if (!opts.json) console.log(renderPrunePlan(view, plan));
      if (!opts.yes) {
        const ok = await confirmPrune(pruneConfirmQuestion(view, plan));
        if (!ok) return fail(process.stdin.isTTY ? "not confirmed \u2014 nothing was deleted" : "refusing to apply without confirmation: stdin is not a terminal; pass --yes to confirm explicitly");
      }
      const results = applyPrune(root, plan.local);
      let recorded;
      try {
        recorded = recordWorkspaceSnapshot(store, root).status;
      } catch (error) {
        recorded = `failed: ${error.message}`;
      }
      if (opts.json) return console.log(JSON.stringify({ machine: view.machine.label, plan, results, recorded }, null, 2));
      console.log("");
      for (const r of results) console.log(`  ${r.outcome === "deleted" ? "\u2713" : r.outcome === "skipped" ? "\u2013" : "\u2717"} ${r.step.branch}: ${r.detail}`);
      const failed = results.filter((r) => r.outcome === "failed").length;
      const skipped = results.filter((r) => r.outcome === "skipped").length;
      const ledger = recorded === "written" ? " \xB7 ledger updated" : recorded === "unchanged" || recorded === "no-home" || recorded === "off" ? "" : recorded === "deferred" ? " \xB7 ledger deferred (git operation in progress or detached HEAD)" : ` \xB7 ledger not updated (${recorded})`;
      console.log(`
${results.length - failed - skipped} deleted, ${skipped ? `${skipped} skipped (nothing changed), ` : ""}${failed} refused by git${ledger}`);
      if (failed || skipped) process.exitCode = 1;
    } finally {
      store.close();
    }
  });
  workspacesCmd.command("label [label]").description("Show or set this machine's name.").action((label) => {
    const identity = label ? setMachineLabel(label) : loadOrCreateMachine();
    console.log(`${identity.label}  (${identity.id}, ${machineFile()})`);
    const leak = labelLeaksIdentity(identity.label);
    if (leak) console.log(`  \u26A0 the label equals this machine's ${leak}; in a shared store every teammate sees it`);
  });
  workspacesCmd.command("forget <machine>").description("Remove a machine you no longer use.").action((machine) => {
    const { store, root } = storeFor();
    try {
      const victims = store.recs("workspaces").filter((r) => r.machine.label === machine || r.machine.id === machine || r.id === machine);
      if (!victims.length) return fail(`no workspace record for "${machine}" \u2014 \`hunch workspaces\` lists the machines in memory`);
      const overlay = victims.filter((v) => store.getPrivateRec("workspaces", v.id));
      const refused = victims.filter((v) => !store.getPrivateRec("workspaces", v.id));
      for (const v of overlay) store.deleteWhereItLives("workspaces", v.id);
      if (overlay.length) {
        pumpMemoryHome(store, root, "private", `hunch: forget workspace ${machine}`);
        console.log(`\u2713 forgot ${overlay.length} record(s) for ${machine}`);
      }
      for (const v of refused) {
        console.log(
          `refused: ${v.id} (${v.machine.label}) lives in this repo's .hunch/ \u2014 Hunch publication is additive and never stages a deletion, so it is removed by hand:
` + publicWorkspaceRemovalRecipe(v.id, v.machine.label)
        );
      }
      if (refused.length && !overlay.length) process.exitCode = 1;
    } finally {
      store.close();
    }
  });
  program.command("branches").description("List every branch: merged, pushed, or with unsaved changes.").option("--merged", "only branches proven merged").option("--unpushed", "only branches with no upstream").option("--stale <days>", "only branches whose last commit is older than N days").option("--machine <label>", "only branches present on this machine").option("--fetch", "run `git fetch --prune` first (network; off by default)").option("--json", "emit the rows as JSON").action(async (opts) => {
    const { store, root } = storeFor();
    try {
      if (!isGitRepo(root)) return fail("`hunch branches` needs a git repo");
      const view = workspaceLedgerView(store, root, { fetch: opts.fetch, scans: await scanWorktreesAsync(root) });
      const now = /* @__PURE__ */ new Date();
      let rows = branchRows(view.records, { staleAfterDays: view.config.stale_after_days, now });
      if (opts.merged) rows = rows.filter((r) => r.merged.status === "merged");
      if (opts.unpushed) rows = rows.filter((r) => r.upstream === null);
      if (opts.machine) rows = rows.filter((r) => r.machines.includes(opts.machine));
      if (opts.stale) {
        const days = Number(opts.stale);
        if (!Number.isFinite(days) || days < 0) return fail("--stale takes a number of days");
        rows = rows.filter((r) => !r.last_commit_at || now.getTime() - Date.parse(r.last_commit_at) > days * 864e5);
      }
      if (opts.json) return console.log(JSON.stringify({ machine: view.machine.label, branches: rows }, null, 2));
      console.log(renderBranchTable(view, rows));
    } finally {
      store.close();
    }
  });
  program.command("query").description("Search the memory and the code by words.").argument("<question...>", "what to search for").option("--semantic", "blend in local semantic search (requires `hunch embed`)").action(async (parts, opts) => {
    const { store } = storeFor();
    store.reindexIfMoved();
    const q = parts.join(" ");
    let hits;
    let how = "";
    if (opts.semantic) {
      const emb = await selectEmbedder();
      if (!store.semanticReady(emb)) {
        console.log("\xB7 semantic search isn't enabled yet \u2014 run `hunch embed` (using keyword search for now).\n");
        hits = store.rankedSearch(q, 12);
      } else {
        hits = await store.hybridSearch(q, 12, { embedder: emb });
        how = " (semantic + keyword)";
      }
    } else {
      hits = store.rankedSearch(q, 12);
    }
    if (!hits.length) {
      console.log(`No matches for "${q}".`);
    } else {
      console.log(`Top matches for "${q}"${how}:
`);
      const record = store.toldRecords();
      for (const h of hits) console.log(formatSearchHit(h, isStateKind(h.kind) || h.kind === "decisions" || h.kind === "constraints" ? record(h.ref) : void 0, isPrivateHere(store, h.ref)));
    }
    store.close();
  });
  program.command("eval").description("Measure search quality on your own list of questions.").option("--file <path>", "golden set JSON \u2014 retrieval: [{ query, expected }]; guards: [{ name, files, expect }]; grounding: [{ name, prompt, eligible, allowed? }]").option("--guards", "score the GUARDS instead of retrieval: did the gate block the bad changes and pass the good ones?").option("--grounding", "score what the prompt hook DELIVERS per task: precision (delivered records that belong) and recall (needed records delivered)").option("--generate", "with --guards: scaffold a starter golden set from the live graph (and run it)").option("--k <n>", "top-k cutoff", "10").option("--semantic", "also blend the semantic stream (requires `hunch embed`; default is deterministic FTS + graph)").option("--kind <kind>", "restrict scoring to one record kind (e.g. runbooks) \u2014 scoped retrieval").action(async (opts) => {
    const { store, root } = storeFor();
    store.reindexIfMoved();
    if (opts.grounding) {
      if (opts.guards) {
        store.close();
        return fail("--grounding and --guards are separate evals; pass one");
      }
      if (!opts.file) {
        store.close();
        return fail("grounding eval needs --file <golden.json>");
      }
      let gcases;
      try {
        gcases = loadGroundingCases(readFileSync2(opts.file, "utf8"));
      } catch (e) {
        store.close();
        return fail(`grounding eval: ${e.message}`);
      }
      if (!gcases.length) {
        store.close();
        return fail("golden set is empty");
      }
      const r = evaluateGroundingSelection(liveSelectionRecords({
        decisions: store.recs("decisions"),
        bugs: store.recs("bugs"),
        constraints: store.recs("constraints"),
        findings: store.recs("findings")
      }), gcases, { root, pathExists: (p) => existsSync3(join2(root, p)) });
      const a = r.aggregate;
      const pct2 = (x) => `${(x * 100).toFixed(1)}%`;
      console.log(`Grounding eval over ${a.cases} case(s) \u2014 what the prompt hook delivers for each task
`);
      console.log(`  PRECISION  ${pct2(a.precision).padStart(6)}  over ${a.precision_cases} judged case(s) \u2014 delivered records that belong`);
      console.log(`  RECALL     ${pct2(a.recall).padStart(6)}  over ${a.recall_cases} case(s) \u2014 needed records delivered
`);
      const off2 = r.cases.filter((c) => c.missed.length || c.false_positives.length);
      if (off2.length) {
        console.log(`  ${off2.length} case(s) to review (curate the case, or tune the selector):`);
        for (const c of off2.slice(0, 12)) {
          const parts = [c.missed.length ? `missed ${c.missed.join(", ")}` : "", c.false_positives.length ? `unexpected ${c.false_positives.join(", ")}` : ""].filter(Boolean);
          console.log(`    \xB7 ${c.name} \u2014 ${parts.join("; ")}`);
        }
        if (off2.length > 12) console.log(`    \u2026 +${off2.length - 12} more`);
      } else {
        console.log(`  \u2713 every case delivered exactly its eligible records.`);
      }
      store.close();
      return;
    }
    if (opts.guards) {
      if (!opts.generate && !opts.file) {
        store.close();
        return fail("guard eval needs --file <golden.json> or --generate");
      }
      let gcases;
      try {
        gcases = opts.generate ? generateGuardCases(store) : loadGuardCases(readFileSync2(opts.file, "utf8"));
      } catch (e) {
        store.close();
        return fail(`guard eval: ${e.message}`);
      }
      if (!gcases.length) {
        store.close();
        return fail("no guard cases \u2014 `--generate` needs vouched blocking constraints in the graph, or pass --file");
      }
      if (opts.generate && opts.file) writeFileAtomic(opts.file, JSON.stringify(gcases, null, 2) + "\n");
      const r = evalGuards(store, gcases);
      const pct2 = (n, d) => d ? `${(n / d * 100).toFixed(0)}%` : "\u2014";
      console.log(`Guard eval over ${r.total} case(s) \u2014 does the gate catch bad changes and stay quiet on good ones?
`);
      console.log(`  CAUGHT          ${r.surfaced}/${r.shouldSurface} changes to guarded code surfaced   (${pct2(r.surfaced, r.shouldSurface)})  \u2014 nothing slips silently through`);
      console.log(`     \u2514 of those   ${r.hardBlocked} hard-block the merge, ${r.surfaced - r.hardBlocked} warn   \u2014 stale/low-confidence rules warn; re-verify to harden`);
      console.log(`  FALSE-POSITIVE  ${r.falsePositives}/${r.shouldPass} unrelated changes flagged           (${pct2(r.falsePositives, r.shouldPass)} \u2014 lower is safer to enable)`);
      console.log(`  ACCURACY        ${(r.accuracy * 100).toFixed(0)}% exact verdict match
`);
      const wrong = r.perCase.filter((p) => !p.ok);
      if (wrong.length) {
        console.log(`  ${wrong.length} mismatch(es) to review (relabel a generated case, or fix a guard):`);
        for (const w of wrong.slice(0, 12)) console.log(`    \xB7 ${w.name} \u2014 expected ${w.expect}, got ${w.got}`);
      } else {
        console.log(`  \u2713 every case matched its expected verdict.`);
      }
      store.close();
      return;
    }
    if (!opts.file) {
      store.close();
      return fail("retrieval eval needs --file <golden.json> (or use --guards)");
    }
    let cases;
    try {
      cases = loadGoldenSet(readFileSync2(opts.file, "utf8"));
    } catch (e) {
      store.close();
      return fail(`could not load golden set: ${e.message}`);
    }
    if (!cases.length) {
      store.close();
      return fail("golden set is empty");
    }
    const k = Math.max(1, parseInt(opts.k, 10) || 10);
    const embedder = opts.semantic ? await selectEmbedder() : void 0;
    const evalOpts = { k, embedder, kind: opts.kind };
    const off = await evaluateRetrieval(store, cases, { ...evalOpts, graphWeight: 0 });
    const traversal = await evaluateTraversalLift(store, cases, evalOpts);
    const pct = (x) => `${(x * 100).toFixed(1)}%`;
    const dpt = (x) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}pt`;
    const dnum = (x) => `${x >= 0 ? "+" : ""}${x.toFixed(3)}`;
    console.log(`Eval over ${cases.length} case(s), k=${k}${opts.semantic ? " (semantic + graph + FTS)" : " (FTS + graph)"}
`);
    console.log(`                Recall@${k}    MRR      hit-rate`);
    console.log(`  graph OFF     ${pct(off.recallAtK).padStart(7)}    ${off.mrr.toFixed(3)}    ${pct(off.hitRate)}`);
    console.log(`  graph 1-HOP   ${pct(traversal.oneHop.recallAtK).padStart(7)}    ${traversal.oneHop.mrr.toFixed(3)}    ${pct(traversal.oneHop.hitRate)}`);
    console.log(`  graph BOUNDED ${pct(traversal.bounded.recallAtK).padStart(7)}    ${traversal.bounded.mrr.toFixed(3)}    ${pct(traversal.bounded.hitRate)}`);
    console.log(`  graph LIFT    ${dpt(traversal.bounded.recallAtK - off.recallAtK).padStart(7)}    ${dnum(traversal.bounded.mrr - off.mrr)}`);
    console.log(`  depth LIFT    ${dpt(traversal.recallDelta).padStart(7)}    ${dnum(traversal.mrrDelta)}`);
    const misses = traversal.bounded.perCase.filter((c) => c.found === 0);
    if (misses.length) {
      console.log(`
  ${misses.length} case(s) with no expected hit \u2014 curate or tune:`);
      for (const m of misses.slice(0, 10)) console.log(`    \xB7 "${m.query}"`);
    }
    store.close();
  });
}

export {
  findStrays,
  registerMemoryCommands
};
