import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  checkConformance
} from "./shared-RRYXMRNN.js";
import {
  extractJson,
  selectProvider
} from "./shared-QWMTKMRR.js";
import {
  fail,
  gatePerson,
  keepLifecycle,
  publicFlushCommitsGrounding,
  pumpMemoryHome,
  signsNew,
  storeFor
} from "./shared-D5TVFYXA.js";
import {
  flushCapture,
  heldNotice,
  onlyExclusions,
  scopeProblem,
  splitGlobs
} from "./shared-DKJH5257.js";
import {
  assertCompleteRepoScan,
  scanRepo
} from "./shared-FDEP3WEQ.js";
import {
  dim,
  markdownExampleRanges,
  refreshExistingGrounding
} from "./shared-V35NNO2Y.js";
import {
  PRIVATE_IN_TEAM,
  selectEmbedder
} from "./shared-W2V2XMCD.js";
import {
  effectiveForbids
} from "./shared-5NCXN4AJ.js";
import {
  normalizeEol
} from "./shared-Y6B7FAW5.js";
import {
  HUNCH_COMMIT_SUBJECT,
  HUNCH_MANAGED_FILES,
  rangeCommits,
  rangeFiles,
  revExists,
  trackedFiles
} from "./shared-HWYFA3VJ.js";
import {
  createRepoFileReader
} from "./shared-OCEYVUZF.js";
import {
  isCredentialFreeText,
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  constraintId,
  decisionId,
  runbookId
} from "./shared-XYNG3PFX.js";
import {
  hunchPaths,
  realpathNorm,
  repoRelativeTarget,
  toPosixTarget
} from "./shared-RMPEXU5T.js";

// src/cli/deriveCommands.ts
import { existsSync as existsSync2 } from "node:fs";
import { join as join3, isAbsolute } from "node:path";

// src/core/runbookDraft.ts
var FULLY_MANAGED = /* @__PURE__ */ new Set([".cursor/rules/hunch.mdc", ".windsurf/rules/hunch.md"]);
var STORE_SEGMENTS = /* @__PURE__ */ new Set([".hunch", ".hunch-cache"]);
var norm = (p) => p.replace(/\\/g, "/").replace(/^\.\//, "");
var isStore = (p) => STORE_SEGMENTS.has(norm(p).split("/")[0]);
function runbookDraft(commits, rangeFiles2) {
  const steps = [];
  const workDocs = /* @__PURE__ */ new Set();
  for (const c of commits) {
    if (HUNCH_COMMIT_SUBJECT.test(c.subject)) continue;
    const files2 = c.files.map(norm);
    const touchesStore = files2.some(isStore);
    const work = files2.filter((f) => !isStore(f) && !FULLY_MANAGED.has(f) && !(touchesStore && HUNCH_MANAGED_FILES.has(f)));
    if (files2.length && !work.length) continue;
    if (c.subject.trim()) steps.push(c.subject);
    for (const f of work) if (HUNCH_MANAGED_FILES.has(f)) workDocs.add(f);
  }
  const files = rangeFiles2.filter((raw) => {
    const f = norm(raw);
    if (isStore(f) || FULLY_MANAGED.has(f)) return false;
    return !HUNCH_MANAGED_FILES.has(f) || workDocs.has(f);
  });
  return { steps, files };
}

// src/extractors/comments.ts
import { readdirSync } from "node:fs";
import { join } from "node:path";
var EXTS = [
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  ".go",
  ".rb",
  ".java",
  ".rs",
  ".php",
  ".cs",
  ".kt",
  ".swift",
  ".scala",
  ".c",
  ".h",
  ".cc",
  ".cpp",
  ".hpp",
  ".sql",
  ".sh",
  ".ex",
  ".exs"
];
var SKIP = /* @__PURE__ */ new Set(["node_modules", ".git", ".hunch", ".hunch-private", "dist", "build", "out", "vendor", ".next"]);
var TAG = /(?:\/\/|#|\*|--|<!--|;)\s*hunch-(why|rule)\s*:\s*(.+?)\s*(?:\*\/|-->|$)/i;
function sourceFiles(root) {
  const tracked = trackedFiles(root, EXTS);
  if (tracked.length) return tracked;
  const out = [];
  const walk = (dir, rel, depth) => {
    if (depth > 8) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIP.has(e.name)) walk(join(dir, e.name), r, depth + 1);
      } else if (e.isFile() && EXTS.some((x) => e.name.endsWith(x))) {
        out.push(r);
      }
    }
  };
  walk(root, "", 0);
  return out;
}
function extractInlineIntent(root) {
  const out = [];
  const readSourceFile = createRepoFileReader(root);
  for (const rel of sourceFiles(root)) {
    const content = readSourceFile(rel);
    if (content === null) continue;
    if (!content.includes("hunch-")) continue;
    const file = toPosixTarget(rel);
    const lines = content.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const m = TAG.exec(lines[i]);
      if (m) out.push({ kind: m[1].toLowerCase(), text: m[2].trim(), file, line: i + 1 });
    }
  }
  return out;
}

// src/extractors/docRules.ts
import { createHash } from "node:crypto";
var MARKER = /<!--\s*hunch:rule\b([^\n]*?)-->/g;
var MARKER_OPEN = /<!--\s*hunch:rule\b/g;
var ATTR = /([a-z]+)=("[^"]*"|\S+)/g;
var SEVERITIES = ["advisory", "warning", "blocking"];
var TYPES = ["security", "performance", "correctness", "architecture", "compliance"];
var KEY = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
var DOC_RULE_SOURCE = "human_confirmed+imported:doc-rule";
var HASH_PREFIX = "doc-rule-hash:";
var DOC_PREFIX = "doc-rule-source:";
var KEY_PREFIX = "doc-rule-key:";
function parseDocRules(raw, file) {
  const text = normalizeEol(raw).replace(/^﻿/, "");
  const { ranges: skip, unclosed } = markdownExampleRanges(text);
  const rules = [];
  const issues = [];
  MARKER.lastIndex = 0;
  let m;
  let hidden = 0;
  const consumed = [];
  while (m = MARKER.exec(text)) {
    const at = m.index;
    consumed.push([at, at + m[0].length]);
    if (unclosed && at > unclosed.start) hidden++;
    if (skip.some(([s, e]) => at >= s && at <= e)) continue;
    const line = text.slice(0, at).split("\n").length;
    const issue = (detail) => issues.push({ file, line, detail });
    if (m[1].includes("<!--")) {
      issue("malformed marker: a second `<!--` before the closing `-->`");
      continue;
    }
    const attrs = /* @__PURE__ */ new Map();
    ATTR.lastIndex = 0;
    let a;
    while (a = ATTR.exec(m[1])) attrs.set(a[1].toLowerCase(), a[2].replace(/^"|"$/g, ""));
    const unknown = [...attrs.keys()].filter((k) => !["scope", "severity", "type", "id"].includes(k));
    if (unknown.length) {
      issue(`unknown attribute(s): ${unknown.join(", ")}`);
      continue;
    }
    const scope = splitGlobs(attrs.get("scope") ?? "");
    if (!scope.length) {
      issue("missing scope=<glob>[,<glob>]");
      continue;
    }
    const unusable = scopeProblem(scope);
    if (unusable) {
      issue(`scope ${unusable}`);
      continue;
    }
    const severity = attrs.get("severity") ?? "warning";
    if (!SEVERITIES.includes(severity)) {
      issue(`severity must be one of ${SEVERITIES.join("|")}`);
      continue;
    }
    const type = attrs.get("type") ?? "correctness";
    if (!TYPES.includes(type)) {
      issue(`type must be one of ${TYPES.join("|")}`);
      continue;
    }
    const key = attrs.get("id") ?? null;
    if (key !== null && !KEY.test(key)) {
      issue("id must be 1-64 chars of [A-Za-z0-9._-]");
      continue;
    }
    const statement = paragraphAfter(text, at + m[0].length);
    if (!statement) {
      issue("no paragraph follows the marker");
      continue;
    }
    if (statement.startsWith("<")) {
      issue("statement looks like raw HTML");
      continue;
    }
    rules.push({ file, line, key, statement, scope, severity, type });
  }
  MARKER_OPEN.lastIndex = 0;
  while (m = MARKER_OPEN.exec(text)) {
    const at = m.index;
    if (consumed.some(([s, e]) => at >= s && at < e) || skip.some(([s, e]) => at >= s && at <= e)) continue;
    issues.push({ file, line: text.slice(0, at).split("\n").length, detail: "unterminated hunch:rule marker (no closing `-->` on the same line)" });
  }
  if (unclosed && hidden) issues.push({ file, line: unclosed.line, detail: `unclosed code fence hides ${hidden} hunch:rule marker(s) below it` });
  return { rules, issues };
}
function withoutMarkedRules(raw, file) {
  const text = normalizeEol(raw).replace(/^﻿/, "");
  const lines = text.split("\n");
  for (const rule of parseDocRules(text, file).rules) {
    let i = rule.line - 1;
    const inline = !!markerRemainder(lines[i].slice(lines[i].indexOf("-->", lines[i].indexOf("hunch:rule")) + 3));
    lines[i] = "";
    i++;
    if (!inline) while (i < lines.length && !unquote(lines[i])) i++;
    for (; i < lines.length; i++) {
      const l = unquote(lines[i]);
      if (!l || endsParagraph(l)) break;
      lines[i] = "";
    }
  }
  return lines.join("\n");
}
var unquote = (line) => line.trim().replace(/^(?:>\s*)+/, "");
var endsParagraph = (l) => /^#{1,6}\s/.test(l) || /^<!--\s*hunch:/.test(l) || /^(?:`{3,}|~{3,})/.test(l) || /^<\/[a-z]/i.test(l);
var markerRemainder = (rest) => rest.replace(/<!--\s*hunch:[\s\S]*$/, "").trim();
function paragraphAfter(text, from) {
  const lines = text.slice(from).split("\n");
  const out = [];
  const first = markerRemainder(lines[0]);
  if (first) out.push(first);
  let i = 1;
  if (!out.length) while (i < lines.length && !unquote(lines[i])) i++;
  for (; i < lines.length; i++) {
    const l = unquote(lines[i]);
    if (!l || endsParagraph(l)) break;
    out.push(l);
  }
  return out.join(" ").replace(/^(?:[-*+]|\d+[.)])\s+/, "").replace(/\s+/g, " ").trim();
}
function docRuleId(rule) {
  return constraintId(rule.key ? `doc-rule:${rule.key}` : `doc-rule:${rule.file}:${rule.statement}`);
}
function docRuleHash(rule) {
  const canonical = JSON.stringify({ statement: rule.statement, scope: rule.scope, severity: rule.severity, type: rule.type });
  return `sha256:${createHash("sha256").update(canonical).digest("hex")}`;
}
function isDocRuleConstraint(c) {
  return c.provenance.source.split("+").includes("imported:doc-rule");
}
function recordedDocRuleHash(c) {
  return c.provenance.evidence.find((e) => e.startsWith(HASH_PREFIX))?.slice(HASH_PREFIX.length) ?? null;
}
function recordedDocRuleSource(c) {
  return c.provenance.evidence.find((e) => e.startsWith(DOC_PREFIX))?.slice(DOC_PREFIX.length) ?? null;
}
function recordedDocRuleKey(c) {
  return c.provenance.evidence.find((e) => e.startsWith(KEY_PREFIX))?.slice(KEY_PREFIX.length) ?? null;
}
function docRuleToConstraint(rule, prev, now) {
  return {
    id: docRuleId(rule),
    type: rule.type,
    statement: rule.statement,
    scope: rule.scope,
    severity: rule.severity,
    enforcement: "advisory_v1",
    match: null,
    forbids: null,
    rationale: `Derived from a hunch:rule marker in ${rule.file}:${rule.line}. The graph owns this rule; the doc is its source.`,
    source_decision: null,
    violations: prev?.violations ?? [],
    status: "active",
    valid_from: prev?.valid_from ?? now,
    valid_to: null,
    provenance: {
      source: DOC_RULE_SOURCE,
      confidence: 0.9,
      evidence: [`${rule.file}:${rule.line}`, `${DOC_PREFIX}${rule.file}`, `${HASH_PREFIX}${docRuleHash(rule)}`, ...rule.key ? [`${KEY_PREFIX}${rule.key}`] : []]
    }
  };
}
function planDocRules(parsed, existing, covers, otherHomeIds, now) {
  const plan = { create: [], held: [], moved: [], changed: [], orphaned: [], malformed: [], conflicts: [], unchanged: [], issues: [...parsed.issues] };
  const byId = new Map(existing.map((c) => [c.id, c]));
  const seen = /* @__PURE__ */ new Map();
  for (const rule of parsed.rules) {
    const id = docRuleId(rule);
    const dup = seen.get(id);
    if (dup) {
      plan.issues.push({ file: rule.file, line: rule.line, detail: `duplicate rule \u2014 same id as ${dup.file}:${dup.line}${rule.key ? ` (id=${rule.key})` : ""}` });
      continue;
    }
    seen.set(id, rule);
    const prev = byId.get(id);
    if (!prev && otherHomeIds.has(id)) {
      plan.conflicts.push({ rule, existing: null, reason: `id ${id} already exists in the other memory home; pick a different id=` });
      continue;
    }
    if (prev && !isDocRuleConstraint(prev)) {
      plan.conflicts.push({ rule, existing: prev, reason: `id collides with non-doc constraint ${prev.id}; pick a different id=` });
      continue;
    }
    if (!prev) {
      plan.create.push({ rule, next: docRuleToConstraint(rule, void 0, now) });
      continue;
    }
    if (prev.status === "retired") {
      plan.unchanged.push(rule);
      continue;
    }
    const fresh = docRuleToConstraint(rule, prev, now);
    if (recordedDocRuleHash(prev) !== docRuleHash(rule)) {
      const { statement, scope, severity, type, rationale, provenance } = fresh;
      plan.changed.push({ rule, prev, next: { ...prev, statement, scope, severity, type, rationale, provenance, status: prev.status, valid_to: null } });
    } else if (!prev.provenance.evidence.includes(`${rule.file}:${rule.line}`)) {
      const evidence = fresh.provenance.evidence.filter((e) => !e.startsWith(HASH_PREFIX)).concat(
        prev.provenance.evidence.filter((e) => e.startsWith(HASH_PREFIX))
      );
      plan.moved.push({ rule, next: { ...prev, provenance: { ...prev.provenance, evidence } }, from: recordedDocRuleSource(prev) });
    } else {
      plan.unchanged.push(rule);
    }
  }
  for (const c of existing) {
    if (c.status === "retired" || !isDocRuleConstraint(c) || seen.has(c.id)) continue;
    const src = recordedDocRuleSource(c);
    if (!src || !covers(src)) continue;
    (parsed.issues.some((i) => i.file === src) ? plan.malformed : plan.orphaned).push(c);
  }
  const editedDocs = new Set(plan.orphaned.filter((c) => !recordedDocRuleKey(c)).map((c) => recordedDocRuleSource(c)));
  const orphanHashes = new Set(plan.orphaned.map(recordedDocRuleHash));
  if (editedDocs.size || orphanHashes.size) {
    const held = plan.create.filter((x) => !x.rule.key && (editedDocs.has(x.rule.file) || orphanHashes.has(docRuleHash(x.rule))));
    plan.create = plan.create.filter((x) => !held.includes(x));
    plan.held = held;
  }
  return plan;
}
function docRulePlanIsDirty(plan) {
  return !!(plan.create.length || plan.held.length || plan.changed.length || plan.orphaned.length || plan.malformed.length || plan.conflicts.length || plan.issues.length);
}

// src/core/docRuleProposals.ts
import { createHash as createHash2 } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join as join2 } from "node:path";
var PROPOSAL_QUEUE = "pending-doc-rules.json";
var DOC_PROPOSAL_SOURCE = "human_confirmed+imported:doc-proposal";
var TYPES2 = ["security", "performance", "correctness", "architecture", "compliance"];
var MAX_DOC_CHARS = 24e3;
var MAX_PROPOSALS_PER_DOC = 12;
var squash = (s) => s.replace(/\s+/g, " ").trim();
function proposalHash(p) {
  const canonical = JSON.stringify({ id: p.id, file: p.file, statement: p.statement, quote: p.quote, scope: p.scope, severity: p.severity, type: p.type, provider: p.provider, proposedAt: p.proposedAt });
  return `sha256:${createHash2("sha256").update(canonical).digest("hex")}`;
}
function proposalId(file, statement) {
  return constraintId(`doc-proposal:${file}:${statement}`);
}
function proposalPrompt(file, text) {
  return [
    `You are reading the project document ${file}. List the enforceable engineering rules it STATES \u2014 invariants a code change could violate (e.g. "UI code must not import the billing client").`,
    "Only rules the document explicitly states; no inferred best practices, no rules about the document itself, no process steps that no code change can break.",
    'Reply with ONE JSON object and nothing else: {"rules":[{"statement":"<one-sentence rule>","quote":"<exact sentence copied verbatim from the document>","scope":["<repo-relative glob>"],"severity":"advisory|warning","type":"security|performance|correctness|architecture|compliance"}]}',
    'Use {"rules":[]} when the document states no such rule. Scope globs must name the code the rule governs (e.g. "src/ui/**"); never "**" unless the document says the rule is repo-wide.',
    "",
    "<document>",
    text.length > MAX_DOC_CHARS ? text.slice(0, MAX_DOC_CHARS) : text,
    "</document>"
  ].join("\n");
}
var SAFE_GLOB = /^(?![/\\])(?![A-Za-z]:)(?!.*\.\.(?:\/|$))[^\s<>|"]{1,200}$/;
function validateProposals(raw, doc, meta) {
  const proposals = [];
  const rejected = [];
  const rules = raw && Array.isArray(raw.rules) ? raw.rules : null;
  if (!rules) return { proposals, rejected: ['model reply had no {"rules": [...]} object'] };
  const haystack = squash(doc.text);
  for (const r of rules.slice(0, MAX_PROPOSALS_PER_DOC)) {
    if (!r || typeof r !== "object") {
      rejected.push("non-object entry");
      continue;
    }
    const o = r;
    const statement = typeof o.statement === "string" ? squash(o.statement) : "";
    const quote = typeof o.quote === "string" ? squash(o.quote) : "";
    if (!statement || statement.length > 400) {
      rejected.push(`bad statement: ${statement.slice(0, 60)}`);
      continue;
    }
    if (quote && (quote.length < 20 || quote.split(" ").length < 4)) {
      rejected.push(`quote too short to ground: ${statement.slice(0, 80)}`);
      continue;
    }
    if (!quote || !haystack.includes(quote)) {
      rejected.push(`quote not found verbatim in ${doc.file}: ${statement.slice(0, 80)}`);
      continue;
    }
    if (!isCredentialFreeText(statement) || !isCredentialFreeText(quote)) {
      rejected.push("credential-like text");
      continue;
    }
    const scope = Array.isArray(o.scope) ? o.scope.filter((g) => typeof g === "string").map((g) => g.trim()).filter(Boolean) : [];
    if (!scope.length || !scope.every((g) => SAFE_GLOB.test(g.replace(/^!/, ""))) || onlyExclusions(scope)) {
      rejected.push(`bad scope for: ${statement.slice(0, 80)}`);
      continue;
    }
    const severity = o.severity === "advisory" ? "advisory" : "warning";
    const type = TYPES2.includes(o.type) ? o.type : "correctness";
    const id = proposalId(doc.file, statement);
    const base = { id, file: doc.file, statement, quote, scope, severity, type, provider: meta.provider, proposedAt: meta.now };
    proposals.push({ ...base, scope: [...scope], hash: proposalHash(base) });
  }
  return { proposals, rejected };
}
var queuePath = (hunchDir) => join2(hunchDir, PROPOSAL_QUEUE);
function isProposal(v) {
  if (!v || typeof v !== "object") return false;
  const p = v;
  return ["id", "file", "statement", "quote", "provider", "proposedAt", "hash"].every((k) => typeof p[k] === "string") && Array.isArray(p.scope) && (p.severity === "advisory" || p.severity === "warning") && typeof p.type === "string";
}
function readProposalQueue(hunchDir) {
  const file = queuePath(hunchDir);
  if (!existsSync(file)) return { pending: [], dropped: [] };
  try {
    const raw = JSON.parse(readFileSync(file, "utf8"));
    return {
      pending: Array.isArray(raw.pending) ? raw.pending.filter(isProposal) : [],
      dropped: Array.isArray(raw.dropped) ? raw.dropped.filter((d) => typeof d === "string") : []
    };
  } catch {
    return { pending: [], dropped: [] };
  }
}
function writeProposalQueue(hunchDir, q) {
  writeFileAtomic(queuePath(hunchDir), JSON.stringify(q, null, 2) + "\n");
}
function enqueueProposals(q, fresh, existing) {
  const known = /* @__PURE__ */ new Set([...q.pending.map((p) => p.id), ...q.dropped, ...existing.map((c) => c.id)]);
  const statements = new Set(existing.filter((c) => c.status !== "retired").map((c) => squash(c.statement).toLowerCase()));
  const added = fresh.filter((p) => {
    if (known.has(p.id) || statements.has(p.statement.toLowerCase())) return false;
    known.add(p.id);
    return true;
  });
  return { queue: { ...q, pending: [...q.pending, ...added] }, added };
}
function acceptProposal(p, expectedHash, docText, now) {
  if (p.hash !== expectedHash || proposalHash(p) !== p.hash) throw new Error(`proposal ${p.id} does not match --expect ${expectedHash}; re-read it with \`hunch derive-rules --proposals\``);
  if (docText === null) throw new Error(`${p.file} is gone; re-propose from the current docs`);
  if (!squash(docText).includes(p.quote)) throw new Error(`${p.file} no longer says "${p.quote.slice(0, 80)}"; re-propose from the current doc`);
  return {
    id: p.id,
    type: p.type,
    statement: p.statement,
    scope: p.scope,
    severity: p.severity,
    enforcement: "advisory_v1",
    match: null,
    forbids: null,
    rationale: `Proposed by ${p.provider} from ${p.file} and accepted by a human. Source sentence: "${p.quote}"`,
    source_decision: null,
    violations: [],
    status: "active",
    valid_from: now,
    valid_to: null,
    provenance: { source: DOC_PROPOSAL_SOURCE, confidence: 0.85, evidence: [p.file, `doc-rule-source:${p.file}`, p.hash], last_verified: now }
  };
}

// src/cli/deriveCommands.ts
function registerDeriveCommands(program) {
  program.command("runbook").description("Save the steps of a recurring task from commits, or find one.").argument("[range]", "commit range for capture: <base>..<head>, or <base> (\u2192 <base>..HEAD)").option("--task <task>", "the recurring task this runbook answers (capture mode)").option("--find <query>", "look up the runbooks that best match a task/intent (scoped retrieval)").option("--semantic", "use semantic retrieval for --find (requires `hunch embed`)").option("--private", "capture into the private overlay (HUNCH_PRIVATE_DIR), not the committed repo").action(async (range, opts) => {
    const { store, root } = storeFor();
    if (opts.find) {
      store.reindexIfMoved();
      const emb = opts.semantic ? await selectEmbedder() : void 0;
      const hits = await store.searchRunbooks(opts.find, 5, { embedder: emb });
      if (!hits.length) console.log(`No runbook matches "${opts.find}".`);
      else {
        console.log(`Runbooks for "${opts.find}":
`);
        for (const h of hits) console.log(`\u2022 ${h.ref} \u2014 ${h.title}
    ${h.snippet}`);
      }
      store.close();
      return;
    }
    if (!range || !opts.task) {
      store.close();
      return fail("capture needs a <range> and --task (or use --find <query> to look up)");
    }
    if (opts.private && !store.readsPrivate) {
      store.close();
      return fail("--private needs HUNCH_PRIVATE_DIR set to a private store");
    }
    if (opts.private && store.refusesPrivate) {
      store.close();
      return fail(PRIVATE_IN_TEAM);
    }
    const [base, head = "HEAD"] = range.split("..");
    if (!base || !revExists(base, root)) {
      store.close();
      return fail(`base ref "${base ?? ""}" not found (range: ${range})`);
    }
    const commits = rangeCommits(base, root, head);
    const { steps, files } = runbookDraft(commits, rangeFiles(base, root, head));
    if (!steps.length && !files.length) {
      store.close();
      return fail(commits.length ? `range ${range} only holds Hunch's own capture commits and files; nothing to draft` : `no commits or changes in range ${range}`);
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const rec = {
      id: runbookId(opts.task),
      task: opts.task,
      trigger: [opts.task],
      steps,
      // already oldest-first (chronological procedure)
      files,
      gotchas: [],
      outcome: "",
      source_range: range,
      valid_from: now,
      valid_to: null,
      // Deterministic draft (commit subjects + changed files); advisory, low-confidence.
      // Refine steps/gotchas by hand. LLM enrichment is a later tier.
      provenance: { source: "extracted", confidence: 0.5, evidence: [range] },
      date: now
    };
    const home = store.captureHome(!!opts.private, "runbooks");
    store.putCapture("runbooks", rec, opts.private);
    store.reindex();
    pumpMemoryHome(store, root, home, `hunch: capture runbook ${rec.id}`);
    console.log(`\u2713 runbook ${rec.id} \u2014 "${rec.task}"  (${rec.steps.length} steps, ${rec.files.length} files)${opts.private ? " [private overlay]" : ""}`);
    console.log(dim("  advisory, deterministic draft \u2014 refine the steps/gotchas; surfaced via `hunch query` and MCP."));
    store.close();
  });
  program.command("capture-comments").description("Turn `hunch-why:` and `hunch-rule:` comments in code into records.").option("--private", "write captured records into the private overlay (HUNCH_PRIVATE_DIR)").action(async (opts) => {
    const { store, root } = storeFor();
    if (opts.private && !store.readsPrivate) {
      store.close();
      return fail("--private needs HUNCH_PRIVATE_DIR set to a private store");
    }
    if (opts.private && store.refusesPrivate) {
      store.close();
      return fail(PRIVATE_IN_TEAM);
    }
    const intents = extractInlineIntent(root);
    const byPerson = intents.some((i) => i.kind !== "why") ? await signsNew(store, "constraints", opts.private, "capture rules from comments", "capture-comments") : false;
    let heldBack = 0;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const homeOf = (kind) => store.captureHome(!!opts.private, kind);
    let dec = 0, con = 0;
    for (const it of intents) {
      const ev = [`${it.file}:${it.line}`];
      if (it.kind === "why") {
        const id = decisionId(`inline:${it.file}:${it.text}`);
        const prev = store.recsInHome("decisions", homeOf("decisions")).find((d) => d.id === id);
        const rec = {
          id,
          title: it.text,
          topic: prev?.topic ?? null,
          status: "accepted",
          context: `Captured from an inline hunch-why comment (${it.file}:${it.line}).`,
          decision: it.text,
          consequences: [],
          alternatives_rejected: [],
          rejected_tripwires: [],
          related_components: [],
          related_files: [it.file],
          supersedes: null,
          superseded_by: null,
          caused_by_bug: null,
          commit: null,
          valid_from: prev?.valid_from ?? now,
          valid_to: null,
          retired: { symbols: [], deps: [] },
          // Anyone, an assistant included, can write a comment: only a person at the terminal signs it.
          provenance: byPerson || prev?.provenance.source.split("+").includes("human_confirmed") ? { source: "human_confirmed", confidence: 0.9, evidence: ev } : { source: "agent_recorded", confidence: 0.75, evidence: ev },
          date: prev?.date ?? now
        };
        store.putCapture("decisions", rec, opts.private);
        dec++;
      } else {
        const id = constraintId(`inline:${it.file}:${it.text}`);
        const prev = store.recsInHome("constraints", homeOf("constraints")).find((c) => c.id === id);
        if (prev && !byPerson) {
          heldBack++;
          continue;
        }
        const rec = {
          id,
          type: "correctness",
          statement: it.text,
          scope: [it.file],
          // Advisory by default — an inline rule never auto-blocks a build; raise severity
          // deliberately if you want enforcement. Keeps day-one zero false-positive rage.
          severity: "warning",
          enforcement: "advisory_v1",
          match: null,
          forbids: null,
          rationale: `Captured from an inline hunch-rule comment (${it.file}:${it.line}).`,
          source_decision: null,
          violations: [],
          status: byPerson ? "active" : "draft",
          valid_from: prev?.valid_from ?? now,
          valid_to: null,
          provenance: byPerson ? { source: "human_confirmed", confidence: 0.9, evidence: ev } : { source: "agent_recorded", confidence: 0.75, evidence: ev },
          ...keepLifecycle(prev)
        };
        store.putCapture("constraints", rec, opts.private);
        con++;
      }
    }
    store.reindex();
    let flush = null;
    if (dec || con) {
      const message = `hunch: capture ${dec + con} inline intent(s)`;
      if (dec && con && homeOf("decisions") !== homeOf("constraints")) {
        const flushes = [
          flushCapture(store, hunchPaths(root).hunch, !!opts.private, message, void 0, void 0, "decisions"),
          flushCapture(store, hunchPaths(root).hunch, !!opts.private, message, void 0, void 0, "constraints")
        ];
        flush = flushes.includes("held") ? "held" : flushes[0] ?? flushes[1] ?? null;
      } else {
        flush = flushCapture(store, hunchPaths(root).hunch, !!opts.private, message, void 0, void 0, dec ? "decisions" : "constraints");
      }
    }
    if (!intents.length) console.log("No `hunch-why:` / `hunch-rule:` comments found.");
    else console.log(`\u2713 captured ${dec} decision(s) + ${con} constraint(s) from inline comments${opts.private ? " [private overlay]" : ""}`);
    if (con && !byPerson) console.log(`  \u21B3 rules from comments were recorded as DRAFTS (agent_recorded): a person must approve each with "hunch review --confirm <id>" before it is enforced.`);
    if (heldBack) console.log(`  \u21B3 ${heldBack} existing rule(s) left unchanged: only a person can re-capture a rule that already exists.`);
    if (flush === "held") console.log(`  \u21B3 ${heldNotice(hunchPaths(root).hunch)}`);
    store.close();
  });
  program.command("derive-rules").description("Read rules out of marked paragraphs in your documents.").argument("[path]", "markdown file or directory to scan (default: every tracked .md file)").option("--dry-run", "report what would change without writing").option("--check", "write nothing; exit 1 when docs and graph disagree (new, edited, or removed markers; malformed markers) \u2014 for CI").option("--accept-changes", "also apply rules whose paragraph or attributes changed since import").option("--private", "write derived rules into the private overlay (HUNCH_PRIVATE_DIR)").option("--propose", "ask your subscription coding-assistant CLI to draft rules from UNMARKED prose in <path>; drafts are queued for review, never applied").option("--proposals", "list queued rule proposals").option("--accept <id>", "accept one queued proposal as an active constraint (requires --expect)").option("--expect <hash>", "exact proposal hash printed with the proposal").option("--drop <id>", "drop one queued proposal; it is not proposed again").action(async (pathArg, opts) => {
    const { store, root } = storeFor();
    try {
      if (opts.private && !store.readsPrivate) return fail("--private needs HUNCH_PRIVATE_DIR set to a private store");
      if (opts.private && store.refusesPrivate) return fail(PRIVATE_IN_TEAM);
      const modes = [opts.propose, opts.proposals, opts.accept, opts.drop, opts.check].filter(Boolean).length;
      if (modes > 1) return fail("choose one of --propose, --proposals, --accept, --drop, --check");
      if (opts.propose && opts.dryRun) return fail("--dry-run cannot be combined with --propose: drafting still bills your subscription, and proposals never apply until you --accept them");
      if (opts.expect && !opts.accept) return fail("--expect only applies to --accept <id>");
      if (opts.acceptChanges && modes) return fail("--accept-changes cannot be combined with --check, --propose, --proposals, --accept, or --drop");
      if (pathArg && (opts.proposals || opts.accept || opts.drop)) return fail("--proposals, --accept, and --drop work on the queue, not a <path>");
      const hunchDir = hunchPaths(root).hunch;
      const printProposal = (p) => {
        console.log(`  ${p.id} [${p.severity}] ${p.file} \u2014 ${p.statement}  (scope: ${p.scope.join(", ")})`);
        console.log(dim(`      \u201C${p.quote}\u201D`));
        console.log(dim(`      accept: hunch derive-rules --accept ${p.id} --expect ${p.hash}${opts.private ? " --private" : ""}   drop: hunch derive-rules --drop ${p.id}`));
      };
      if (opts.proposals || opts.accept || opts.drop) {
        const q = readProposalQueue(hunchDir);
        if (opts.proposals) {
          if (!q.pending.length) console.log("No queued rule proposals.");
          else {
            console.log(`${q.pending.length} queued rule proposal(s):`);
            q.pending.forEach(printProposal);
          }
          return;
        }
        const id = opts.accept ?? opts.drop;
        const p = q.pending.find((x) => x.id === id);
        if (!p) return fail(`no queued proposal ${id} (see \`hunch derive-rules --proposals\`)`);
        const rest = { ...q, pending: q.pending.filter((x) => x.id !== id) };
        if (opts.drop) {
          if (!await gatePerson("drop a rule proposal", id)) return;
          writeProposalQueue(hunchDir, { ...rest, dropped: [...rest.dropped, id] });
          console.log(`\u2713 dropped proposal ${id}`);
          return;
        }
        if (!opts.expect) return fail("--accept requires --expect <hash> (printed with the proposal)");
        if (!await gatePerson("accept a rule proposal", id)) return;
        let rec;
        try {
          rec = acceptProposal(p, opts.expect, createRepoFileReader(root)(p.file), (/* @__PURE__ */ new Date()).toISOString());
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error));
        }
        if (store.getRec("constraints", rec.id)) return fail(`constraint ${rec.id} already exists`);
        store.putCapture("constraints", rec, opts.private);
        writeProposalQueue(hunchDir, rest);
        store.reindex();
        if (store.captureHome(!!opts.private, "constraints") === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
        const flush2 = flushCapture(store, hunchDir, !!opts.private, `hunch: accept doc rule proposal ${rec.id}`, void 0, void 0, "constraints");
        console.log(`\u2713 accepted ${rec.id} [${rec.severity}] as an active constraint (scope: ${rec.scope.join(", ")})${opts.private ? " [private overlay]" : ""}`);
        if (flush2 === "held") console.log(`  \u21B3 ${heldNotice(hunchDir)}`);
        return;
      }
      let target = pathArg ? toPosixTarget(repoRelativeTarget(pathArg, root)).replace(/\/+$/, "") : "";
      if (target === "." || target && (isAbsolute(target) || /^[A-Za-z]:/.test(target)) && toPosixTarget(realpathNorm(target)).replace(/\/+$/, "") === toPosixTarget(realpathNorm(root)).replace(/\/+$/, "")) target = "";
      if (opts.propose && !target) return fail("--propose needs an explicit <path> (a doc or docs directory)");
      if (target && !existsSync2(join3(root, target))) return fail(`path not found: ${pathArg}`);
      const docs = trackedFiles(root, [".md"]).map(toPosixTarget).filter((f) => !f.startsWith(".hunch/") && (!target || f === target || f.startsWith(`${target}/`))).sort();
      if (target && !docs.length) return fail(`no tracked markdown under ${target} (derive-rules reads git-tracked docs only)`);
      const read = createRepoFileReader(root);
      if (opts.propose) {
        const provider = await selectProvider({ root });
        if (!provider.draftProse) return fail(`--propose needs a coding-assistant subscription CLI (selected: ${provider.name}); pick one with \`hunch provider <name>\``);
        const now = (/* @__PURE__ */ new Date()).toISOString();
        let q = readProposalQueue(hunchDir);
        const fresh = [];
        for (const f of docs) {
          const text = read(f);
          if (!text?.trim()) continue;
          let reply;
          try {
            reply = await provider.draftProse(proposalPrompt(f, withoutMarkedRules(text, f)));
          } catch (error) {
            console.log(`  \u26A0 ${f}: ${provider.name} failed \u2014 ${error instanceof Error ? error.message : String(error)}`);
            continue;
          }
          const { proposals, rejected } = validateProposals(extractJson(reply), { file: f, text }, { provider: provider.name, now });
          for (const r of rejected) console.log(dim(`  \u2717 dropped: ${r}`));
          fresh.push(...proposals);
        }
        const { queue, added } = enqueueProposals(q, fresh, store.recs("constraints"));
        q = queue;
        if (!opts.dryRun && added.length) writeProposalQueue(hunchDir, q);
        if (!added.length) console.log(`No new rule proposals from ${docs.length} doc(s).`);
        else {
          console.log(`${opts.dryRun ? "dry run: " : ""}${added.length} new rule proposal(s) from ${docs.length} doc(s) via ${provider.name} \u2014 none are active until you accept them:`);
          added.forEach(printProposal);
        }
        return;
      }
      const rules = [];
      const issues = [];
      for (const f of docs) {
        const text = read(f);
        if (text === null || !text.includes("hunch:rule")) continue;
        const r = parseDocRules(text, f);
        rules.push(...r.rules);
        issues.push(...r.issues);
      }
      const home = store.captureHome(!!opts.private, "constraints");
      const otherHome = store.captureHome(!opts.private, "constraints");
      const otherHomeIds = new Set(otherHome === home ? [] : store.recsInHome("constraints", otherHome).map((c) => c.id));
      const covers = (src) => !target || src === target || src.startsWith(`${target}/`);
      const plan = planDocRules({ rules, issues }, store.recsInHome("constraints", home), covers, otherHomeIds, (/* @__PURE__ */ new Date()).toISOString());
      for (const i of plan.issues) console.log(`  \u26A0 ${i.file}:${i.line} \u2014 ${i.detail}`);
      for (const { rule, next } of plan.create) console.log(`  + ${next.id} [${next.severity}] ${rule.file}:${rule.line} \u2014 ${next.statement}  (scope: ${next.scope.join(", ")})`);
      for (const { rule, next } of plan.held) {
        const vanished = plan.orphaned.filter((c) => !recordedDocRuleKey(c) && recordedDocRuleSource(c) === rule.file).map((c) => c.id).join(", ");
        const renamedFrom = plan.orphaned.find((c) => recordedDocRuleHash(c) === docRuleHash(rule));
        const src = renamedFrom && recordedDocRuleSource(renamedFrom);
        if (src && src !== rule.file) console.log(`  ~ ${next.id} ${rule.file}:${rule.line} probably renamed from ${src} (same rule text as orphaned ${renamedFrom.id}) \u2014 add id=<key> to track it, or run with --accept-changes to add it and then retire the old one`);
        else console.log(`  ~ ${next.id} ${rule.file}:${rule.line} new rule while ${vanished} vanished from the same doc \u2014 likely an edit; add id=<key> to track it, or run with --accept-changes to add it`);
      }
      for (const { rule, next, from } of plan.moved) console.log(`  \u2192 ${next.id} source moved${from && from !== rule.file ? ` from ${from}` : ""} to ${rule.file}:${rule.line}`);
      for (const { rule, next, prev } of plan.changed) {
        console.log(`  ~ ${next.id} ${rule.file}:${rule.line} changed since import${opts.acceptChanges ? "" : " \u2014 run with --accept-changes to apply"}`);
        if (prev.statement !== next.statement) console.log(dim(`      was: ${prev.statement}
      now: ${next.statement}`));
        if (prev.severity !== next.severity) console.log(dim(`      severity: ${prev.severity} \u2192 ${next.severity}`));
        if (prev.scope.join(",") !== next.scope.join(",")) console.log(dim(`      scope: ${prev.scope.join(",")} \u2192 ${next.scope.join(",")}`));
        if (prev.type !== next.type) console.log(dim(`      type: ${prev.type} \u2192 ${next.type}`));
      }
      for (const c of plan.orphaned) console.log(`  ? ${c.id} marker gone from its doc \u2014 retire with \`hunch remove ${c.id}\` or restore the marker: ${c.statement}`);
      for (const c of plan.malformed) console.log(`  ? ${c.id} marker present but malformed (see issue above) \u2014 fix the marker: ${c.statement}`);
      for (const { rule, reason } of plan.conflicts) console.log(`  \u2717 ${rule.file}:${rule.line} ${reason}`);
      const dirty = docRulePlanIsDirty(plan);
      if (opts.check) {
        if (dirty) {
          process.exitCode = 1;
          console.log(`\u2717 docs and graph disagree: ${plan.create.length} new, ${plan.held.length} held, ${plan.changed.length} changed, ${plan.orphaned.length} orphaned, ${plan.malformed.length} malformed-source, ${plan.conflicts.length} conflict(s), ${plan.issues.length} malformed \u2014 run \`hunch derive-rules\``);
        } else console.log(`\u2713 ${rules.length} doc rule(s) in sync with the graph`);
        return;
      }
      if (!rules.length && !plan.orphaned.length && !plan.issues.length) {
        console.log("No `<!-- hunch:rule \u2026 -->` markers found in the documents Git tracks. A new document counts after `git add`.");
        return;
      }
      const writes = [
        ...plan.create.map((x) => x.next),
        ...plan.moved.map((x) => x.next),
        ...opts.acceptChanges ? [...plan.held, ...plan.changed].map((x) => x.next) : []
      ];
      if (opts.dryRun) {
        console.log(`\u2713 dry run: ${writes.length} write(s) planned, nothing written`);
        return;
      }
      if (opts.acceptChanges) {
        for (const x of plan.changed) if (!await gatePerson("edit a rule", x.next.id)) return;
      }
      const needsPerson = plan.create.length > 0 || plan.moved.length > 0 || opts.acceptChanges && plan.held.length > 0;
      const byPerson = needsPerson ? await signsNew(store, "constraints", opts.private, "derive rules from docs", "derive-rules") : false;
      const written = /* @__PURE__ */ new Set();
      let drafted = 0;
      for (const rec of writes) {
        try {
          const prev = store.recsInHome("constraints", home).find((c) => c.id === rec.id);
          let out = { ...rec, ...keepLifecycle(prev) };
          if (!byPerson && !(opts.acceptChanges && plan.changed.some((x) => x.next.id === rec.id))) {
            out = prev ? { ...out, provenance: { ...out.provenance, source: prev.provenance.source, confidence: prev.provenance.confidence } } : { ...out, status: "draft", provenance: { ...out.provenance, source: "agent_recorded+imported:doc-rule", confidence: 0.75 } };
            if (!prev) drafted++;
          }
          store.putCapture("constraints", out, opts.private);
          written.add(rec.id);
        } catch (error) {
          console.log(`  \u2717 ${rec.id}: ${error instanceof Error ? error.message : String(error)}`);
          process.exitCode = 1;
        }
      }
      if (plan.conflicts.length || plan.issues.length) process.exitCode = 1;
      if (written.size) {
        store.reindex();
        if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
      }
      const flush = written.size ? flushCapture(store, hunchPaths(root).hunch, !!opts.private, `hunch: derive ${written.size} rule(s) from docs`, void 0, void 0, "constraints") : null;
      const applied = opts.acceptChanges ? plan.changed.filter((x) => written.has(x.next.id)).length : 0;
      const created = plan.create.filter((x) => written.has(x.next.id)).length + (opts.acceptChanges ? plan.held.filter((x) => written.has(x.next.id)).length : 0);
      console.log(`\u2713 ${created} new, ${applied} updated, ${plan.moved.length} moved, ${plan.unchanged.length} unchanged${opts.private ? " [private overlay]" : ""}`);
      if (drafted) console.log(`  \u21B3 ${drafted} new rule(s) recorded as DRAFTS (agent_recorded): a person must approve each with "hunch review --confirm <id>" before it is enforced.`);
      if (plan.changed.length > applied || !opts.acceptChanges && plan.held.length || plan.orphaned.length || plan.malformed.length || plan.conflicts.length) console.log(dim("  pending items above need a human call; nothing was applied for them."));
      if (writes.some((c) => c.severity === "blocking" && c.scope.includes("**") && effectiveForbids(c))) console.log("  \u26A0 repo-wide blocking rule: at strict firmness it denies any edit that breaks it, and hunch check --strict fails.");
      if (flush === "held") console.log(`  \u21B3 ${heldNotice(hunchPaths(root).hunch)}`);
    } finally {
      store.close();
    }
  });
  program.command("conform").description("Check that the code still keeps the structure you decided on.").option("--strict", "exit non-zero if any invariant is violated (use as a CI gate)").option("--add <title>", 'record an architectural invariant instead of checking, e.g. --add "controllers never touch the DB directly"').option("--assert <kind>", "calls | not-calls | imports | not-imports | exists  (with --add)").option("--subject <sym>", "the symbol/file:name the invariant is about  (with --add)").option("--object <sym>", "the symbol it must reach (calls/imports) or must NOT reach (not-calls/not-imports)  (with --add)").option("--transitive", "evaluate reachability transitively, not just direct edges  (with --add)").option("--why <text>", "why it holds \u2014 the rationale, surfaced in the block receipt  (with --add)").option("--bug <id>", "the bug id this invariant prevents recurring \u2014 surfaced in the receipt  (with --add)").action(async (opts) => {
    const { store, root } = storeFor();
    if (opts.add) {
      const ASSERTS = ["calls", "not-calls", "imports", "not-imports", "exists"];
      if (!opts.assert || !ASSERTS.includes(opts.assert)) return fail(`--assert must be one of: ${ASSERTS.join(", ")}`);
      if (!opts.subject) return fail("--subject is required with --add");
      if (opts.assert !== "exists" && !opts.object) return fail(`--object is required for --assert ${opts.assert}`);
      const decision = decisionId(`conform:${opts.add}:${opts.subject}:${opts.object ?? ""}`);
      let byPerson = false;
      if (store.getRec("decisions", decision)) {
        if (!await gatePerson("re-record an existing rule", decision)) {
          store.close();
          return;
        }
        byPerson = true;
      } else byPerson = await signsNew(store, "decisions", false, "record an architecture rule", decision);
      store.json.ensureDirs();
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const arrow = opts.assert.startsWith("not-") ? "\u219B" : "\u2192";
      const home = store.captureHome(false, "decisions");
      const d = store.putCapture("decisions", {
        id: decision,
        title: opts.add,
        status: byPerson ? "accepted" : "proposed",
        context: opts.why ?? "",
        decision: `Architectural invariant: ${opts.subject} ${opts.assert}${opts.object ? ` ${opts.object}` : ""}.`,
        caused_by_bug: opts.bug ?? null,
        conformance: [{ assert: opts.assert, subject: opts.subject, object: opts.assert === "exists" ? void 0 : opts.object, transitive: !!opts.transitive }],
        provenance: byPerson ? { source: "human_confirmed", confidence: 1, evidence: [], last_verified: now } : { source: "agent_recorded", confidence: 0.75, evidence: [] },
        date: now,
        valid_from: now
      });
      store.reindex();
      if (home === "public" && !publicFlushCommitsGrounding(store, root)) refreshExistingGrounding(root, store);
      pumpMemoryHome(store, root, home, `hunch: record architectural invariant ${d.id}`);
      console.log(`\u2713 recorded architectural invariant ${d.id}: "${d.title}"`);
      console.log(`  ${opts.subject} ${arrow} ${opts.object ?? ""}${opts.transitive ? " (transitive)" : ""}   [${opts.assert}]`);
      if (!byPerson) console.log(`  \u21B3 recorded as a DRAFT: a person must approve it with "hunch review --accept ${d.id}" before it can fail a check.`);
      try {
        const scan = scanRepo(store, root, { churn: false, source: { kind: "working" } });
        assertCompleteRepoScan(scan);
        for (const r of checkConformance(store, { graph: scan, decisions: [d] })) {
          if (!r.satisfied || r.detail.includes("not found in the graph")) console.log(`  \u26A0 ${r.satisfied ? "check the names" : "the code does not match it today"}: ${r.detail}`);
        }
      } catch (error) {
        console.log(`  \u26A0 not checked against the code yet: ${error.message}`);
      }
      console.log(`  enforce on every change:  hunch conform --strict   (wire into CI alongside hunch ci)`);
      store.close();
      return;
    }
    try {
      const scan = scanRepo(store, root, { churn: false, source: { kind: "working" } });
      assertCompleteRepoScan(scan);
      const results = checkConformance(store, { graph: scan });
      if (!results.length) {
        console.log("No architectural invariants recorded yet.");
        console.log(dim('  Record one:  hunch conform --add "controllers never touch the DB directly" --assert not-calls --subject OrdersController --object dbQuery'));
        return;
      }
      const violations = results.filter((r) => !r.satisfied && !r.draft);
      console.log(`Architectural conformance: ${results.filter((r) => r.satisfied).length}/${results.length} invariants satisfied
`);
      for (const r of results) {
        console.log(`  ${r.satisfied ? "\u2705" : r.draft ? "\u26A0" : "\u26D4"} ${r.decision} \u2014 "${r.title}"${r.draft ? " (draft: nobody signed it yet)" : ""}`);
        console.log(`     ${r.assert} ${r.subject}${r.object ? ` \u2192 ${r.object}` : ""}: ${r.detail}`);
        if (!r.satisfied) {
          const dec = store.json.get("decisions", r.decision);
          if (dec?.context) console.log(`       \u21B3 why: ${dec.context}`);
          if (dec?.caused_by_bug) console.log(`       \u21B3 prevents recurrence of: ${dec.caused_by_bug}`);
        }
      }
      if (violations.length) {
        console.log(`
\u26D4 ${violations.length} architectural invariant(s) the code no longer satisfies \u2014 an AI change drifted from the recorded architecture.`);
        if (opts.strict) process.exitCode = 1;
      } else if (results.some((r) => !r.satisfied)) {
        console.log(`
\u26A0 no signed invariant is broken, but the code does not match ${results.filter((r) => !r.satisfied).length} draft(s) above. A person signs or drops a draft with \`hunch review\`.`);
      } else {
        console.log(`
\u2705 the code satisfies every recorded architectural invariant.`);
      }
    } catch (error) {
      fail(error.message);
    } finally {
      store.close();
    }
  });
}

export {
  registerDeriveCommands
};
