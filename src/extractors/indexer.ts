/**
 * The indexer (DESIGN.md §4 "File changes" row, and `hunch index`).
 * Deterministic, no LLM: walk the repo, parse every registered source file into symbols,
 * resolve a best-effort call graph + import dependency graph, derive components
 * from the directory layout, and compute churn / fan-in / fan-out metrics.
 *
 * `scanRepo` derives Symbol/Edge/Component records without mutating the store.
 * `indexRepo` persists that exact scan into the JSON source of truth; its caller
 * then runs HunchStore.reindex() to refresh the SQLite index.
 */
import { readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import type { HunchStore } from "../store/hunchStore.js";
import { IndexTooLargeError } from "../store/jsonStore.js";
import { clearGraphFailure, noteGraphFailure } from "../core/graphStatus.js";
import { parseAhead, PARSE_AHEAD_FILES } from "./parseAhead.js";
import { openParseCache, type ParseCache } from "./parseCache.js";
import { parseSource, attributeCalls, attributeQualifiedCalls, attributeRelations, MAX_BODY_TEXT_CHARS, type ParsedRelation, type QualifiedCall } from "./parse.js";
import { isParserLoadError } from "./nativeTreeSitter.js";
import { extractHelmDirectives } from "./helm.js";
import { extractK8sManifest, extractKustomization, isKustomizationFile, kustomizeNamespaces, namespacesCompatible, type K8sManifestDocument, type KustomizationInfo, type ManifestNameRef } from "./k8sManifest.js";
import { symbolId, componentId, edgeId, sha1 } from "../core/ids.js";
import { supersedesEdge } from "../core/edges.js";
import { indexIsLocal } from "../core/config.js";
import { hunchPaths } from "../core/paths.js";
import { externalImportNodeId, externalPackage, importingFileId } from "../core/externalImports.js";
import { passedOn, workspacePackages } from "./packageEntry.js";
import { resolveRelativeImport } from "../core/relativeImports.js";
import { compareCodeUnits } from "../core/canonicalOrder.js";
import { extracted, inferred, type Symbol, type Edge, type Component, type EntityFor } from "../core/types.js";
import { isGitRepo, fileGitMetrics, revExists } from "./git.js";
import { languageFor } from "./languages.js";
import { analyzeElixirFile, elixirExpandAt, elixirImportsIn, parseElixirDirective, type ElixirFileAnalysis } from "./elixir.js";
import {
  composerPsr4Mappings,
  phpExternalSpecifier,
  resolvePhpImportTargets,
  resolvePhpReference,
  type PhpPsr4Mapping,
} from "./php.js";
import {
  assertCleanAuxiliarySources,
  assertCleanIndexedCode,
  repoAuxiliarySource,
  repoSourceInventory,
  type RepoScanSource,
  type RepoScanSourceIdentity,
  type RepoSourceIssue,
} from "./repoSource.js";

export interface IndexResult {
  files: number;
  symbols: number;
  edges: number;
  components: number;
  /** Files that could not be parsed (read error / oversized / extraction error). */
  skipped: number;
  coverage: Array<{
    language: string;
    eligible: number;
    parsed: number;
    skipped: number;
    reasons: Record<string, number>;
  }>;
}

export interface RepoScan {
  result: IndexResult;
  symbols: Symbol[];
  edges: Edge[];
  components: Component[];
  source: RepoScanSourceIdentity & { content_hash: string };
  issues: RepoSourceIssue[];
}

export interface ScanRepoOptions {
  churn?: boolean;
  /** false: do not read git's history. Every symbol then has an empty `last_changed` and no churn. For
   * readers of the graph's shape only: rules and policies never look at either. */
  history?: false;
  source?: RepoScanSource;
  /** false: parse every file now, whatever an earlier scan on this machine kept. */
  parseCache?: boolean;
}

export interface IndexRepoOptions {
  churn?: boolean;
  /** Explicit immutable source for setup paths that must never persist checkout
   * bytes. Normal durable refreshes should use requireClean instead. */
  source?: RepoScanSource;
  /** Production publication paths set this to prove graph bytes came only from
   * committed code. Library fixtures and disposable replay checkouts opt in. */
  requireClean?: boolean;
  /** Authoritative replay/proof paths cannot represent a partial graph. Reject
   * every read, path, mode, or parse issue before writing derived JSON. */
  requireComplete?: boolean;
  /** Refresh only the symbols and edges, never the tracked components: for the background
   *  refresh of a local (gitignored) graph, which must not dirty the checkout. */
  graphOnly?: boolean;
}

/** Read-only policy evaluators must never turn an omitted source file into a
 * false satisfied receipt. Call this after scanRepo when the consumer cannot
 * represent partial-graph uncertainty directly. */
export function assertCompleteRepoScan(scan: RepoScan): void {
  if (!scan.issues.length) return;
  const sample = scan.issues.slice(0, 5)
    .map((issue) => `${issue.path} [${issue.code}]`)
    .join(", ");
  const more = scan.issues.length > 5 ? ` (+${scan.issues.length - 5} more)` : "";
  throw new Error(`incomplete semantic source scan rejected ${scan.issues.length} file(s): ${sample}${more}`);
}

/** The languages of which not one file could be parsed. */
const unreadLanguages = (result: Pick<IndexResult, "coverage">): IndexResult["coverage"] =>
  result.coverage.filter((item) => item.eligible > 0 && item.reasons.parse_failed === item.eligible);

/** One line per language left out of the graph because none of its files could be parsed. */
export function describeUnreadLanguages(result: Pick<IndexResult, "coverage">): string[] {
  return unreadLanguages(result).map((item) =>
    `${item.language} is not in the code graph: ${item.eligible === 1 ? "its only file could not" : `none of its ${item.eligible} files could`} be parsed (syntax errors). Everything else is.`);
}

/** The refusal of assertNoTotalParseFailure: fixing a source file is enough to get past it. */
export class LanguageUnreadableError extends Error {
  constructor(message: string) { super(message); this.name = "LanguageUnreadableError"; }
}

/** Valid source per language. A grammar that can't read this is what is broken. */
const SOUND: Record<string, readonly (readonly [file: string, source: string])[]> = {
  typescript: [
    ["a.ts", "export interface A { x: number }\nexport class B<T> implements A { x = 1; async go(n: T): Promise<T> { return n; } }\nexport const f = (a: A): number => a.x ?? 0;\n"],
    ["a.tsx", "export const F = (p: { n: string }) => <div className=\"a\">{p.n}</div>;\n"],
  ],
  python: [["a.py", "import os\n\nclass A:\n    def go(self, n: int = 1) -> str:\n        return f\"{n}\"\n"]],
  go: [["a.go", "package a\n\nimport \"fmt\"\n\ntype A struct{ N int }\n\nfunc (a *A) Go() string { return fmt.Sprint(a.N) }\n"]],
  php: [["a.php", "<?php\nnamespace A;\nclass B { public function go(int $n): string { return (string) $n; } }\n"]],
  yaml: [["a.yaml", "a:\n  - b: 1\n    c: \"d\"\n"]],
  elixir: [["a.ex", "defmodule A do\n  def go(n), do: n + 1\nend\n"]],
};
const grammarReads = (language: string): boolean => {
  const samples = SOUND[language] ?? [];
  return samples.length > 0 && samples.every(([file, source]) => {
    try { return !!parseSource(file, source, { throwOnParseError: true })?.parseable; }
    catch (error) { if (isParserLoadError(error)) throw error; return false; }
  });
};
/** So many broken files at once say more about the parser than about the files. */
const FEW_FILES = 3;

/** A whole-language failure can be a broken grammar, not a set of bad files.
 * Refuse the entire publication so cross-language edges and curated components
 * remain consistent with the previous symbols. A language the stored graph holds
 * nothing of has nothing to lose: it is left out and the rest is published. So is one of very few
 * files while its grammar reads valid source and other files were read: then the files are what is
 * broken (#759). Read-only
 * scans retain coverage and issues for diagnostics; a valid empty scan is still publishable. */
export function assertNoTotalParseFailure(scan: { result: Pick<IndexResult, "coverage">; issues: RepoSourceIssue[] }, store: HunchStore): void {
  let failed = unreadLanguages(scan.result);
  if (!failed.length) return;
  const stored = new Set<string>();
  eachStored(store, "symbols", (symbol) => {
    const language = languageFor(symbol.file)?.id;
    if (language) stored.add(language);
  }, () => stored.clear());
  // With nothing readable at all, the new graph would be an empty one.
  const readsSome = scan.result.coverage.some((item) => item.parsed > 0);
  failed = failed.filter((item) => stored.has(item.language) && !(readsSome && item.eligible <= FEW_FILES && grammarReads(item.language)));
  if (!failed.length) return;
  const details = failed.map((item) => {
    const first = scan.issues.find((issue) =>
      issue.code === "parse_failed" && languageFor(issue.path)?.id === item.language);
    return `${item.language}: all ${item.eligible} eligible file(s) failed to parse; ${first?.detail ?? "unknown parse failure"}`;
  });
  throw new LanguageUnreadableError(`index refused — ${details.join("; ")}. Previous graph preserved.`);
}

/** The same refusal without a scan: each language is read only until one of its files parses. */
export function assertParserReads(store: HunchStore, root: string): void {
  const read = new Set<string>();
  const failed = new Map<string, RepoSourceIssue[]>();
  for (const file of repoSourceInventory(root).entries) {
    const language = languageFor(file.path)?.id;
    if (!language || read.has(language)) continue;
    const { absent, source } = file.read();
    if (absent) continue;
    let detail = `${file.path} contains syntax errors`;
    try {
      // A file that can't be read says nothing about the parser.
      if (source === null || parseSource(file.path, source, { throwOnParseError: true })?.parseable) { read.add(language); failed.delete(language); continue; }
    } catch (error) {
      if (isParserLoadError(error)) throw error;
      detail = `${file.path} could not be parsed: ${error instanceof Error ? error.message : String(error)}`;
    }
    failed.set(language, [...(failed.get(language) ?? []), { path: file.path, code: "parse_failed", detail }]);
  }
  const coverage = [...failed].map(([language, { length }]) => ({ language, eligible: length, parsed: 0, skipped: length, reasons: { parse_failed: length } }));
  assertNoTotalParseFailure({ result: { coverage }, issues: [...failed.values()].flat() }, store);
}

/** Derive the current repository graph without writing JSON or rebuilding SQLite.
 * Read-only gates use this so checking changed code can never rewrite or publish
 * the durable graph merely by inspecting it. Existing public graph records remain
 * inputs for the same churn/component enrichment semantics as a persisted index. */
export function scanRepo(store: HunchStore, root: string, opts: ScanRepoOptions = {}): RepoScan {
  const answers: ParseAnswers = { cache: opts.parseCache === false ? null : openParseCache(root) };
  try {
    return scanWith(answers, store, root, opts);
  } finally {
    answers.cache?.close();
  }
}

/** Where this scan finds parsed files; replaced when the rest is parsed ahead without a cache. */
interface ParseAnswers { cache: ParseCache | null }

function scanWith(answers: ParseAnswers, store: HunchStore, root: string, opts: ScanRepoOptions): RepoScan {
  const inventory = repoSourceInventory(root, opts.source);
  const files = inventory.entries;
  const useGit = isGitRepo(root);
  const issues: RepoSourceIssue[] = [];
  const sourceFingerprint: Array<{ path: string; mode: string; content: string }> = [];
  const coverage = new Map<string, { language: string; eligible: number; parsed: number; skipped: number; reasons: Record<string, number> }>();
  const noteCoverage = (path: string, field: "eligible" | "parsed", amount = 1) => {
    const language = languageFor(path)?.id;
    if (!language) return;
    const current = coverage.get(language) ?? { language, eligible: 0, parsed: 0, skipped: 0, reasons: {} };
    current[field] += amount;
    coverage.set(language, current);
  };
  const noteSkip = (path: string, code: RepoSourceIssue["code"]) => {
    const language = languageFor(path)?.id;
    if (!language) return;
    const current = coverage.get(language) ?? { language, eligible: 0, parsed: 0, skipped: 0, reasons: {} };
    current.skipped++;
    current.reasons[code] = (current.reasons[code] ?? 0) + 1;
    coverage.set(language, current);
  };

  let phpPsr4: PhpPsr4Mapping[] = [];
  if (files.some((file) => languageFor(file.path)?.id === "php")) {
    const composer = repoAuxiliarySource(root, opts.source, "composer.json");
    if (!composer.absent) {
      if (composer.source === null) {
        issues.push(composer.issue ?? { path: "composer.json", code: "read_failed", detail: "composer.json could not be read" });
        sourceFingerprint.push({ path: "composer.json", mode: composer.mode, content: composer.contentHash ?? `skipped:${composer.issue?.code ?? "read_failed"}` });
      } else {
        sourceFingerprint.push({ path: "composer.json", mode: composer.mode, content: composer.contentHash! });
        try {
          phpPsr4 = composerPsr4Mappings(JSON.parse(composer.source));
        } catch {
          issues.push({ path: "composer.json", code: "parse_failed", detail: "composer.json is not valid JSON; PHP PSR-4 resolution is incomplete" });
        }
      }
    }
  }

  // Fast scans intentionally skip the expensive 90-day history walk. Zero is
  // not a fresh measurement, though: overwriting a previously measured value
  // makes full and fast scans ping-pong symbols/index.json and can create an
  // endless stream of memory-only commits. Churn is file-level, so retain the
  // latest durable value for every still-indexed file; genuinely new files use
  // the conservative zero default until the next full scan.
  const preservedChurn = new Map<string, number>();
  if (opts.churn === false && opts.history !== false) {
    eachStored(store, "symbols", (symbol) => {
      preservedChurn.set(symbol.file, Math.max(preservedChurn.get(symbol.file) ?? 0, symbol.metrics.churn_90d));
    }, () => preservedChurn.clear());
  }

  // ---- pass 1: parse files -> symbols, remember per-file calls & imports ----
  const symbols: Symbol[] = [];
  const nameIndex = new Map<string, string[]>(); // symbol name -> [symbol ids]
  const fileSymbols = new Map<string, string[]>(); // file -> symbol ids (in-file resolution)
  const fileSymbolIndexId = new Map<string, Map<number, string>>(); // file -> (symbol index -> symbol id)
  const perFileCalls: Array<{ file: string; bySym: Map<number, Map<string, boolean>>; qualified: Map<number, QualifiedCall[]> }> = [];
  const perFileImports: Array<{ file: string; imports: string[] }> = [];
  const perFileRelations: Array<{ file: string; bySym: Map<number, ParsedRelation[]> }> = [];
  // `namespace` on all four: a Kubernetes reference only resolves WITHIN a
  // namespace, so a same-named resource in a different one is a different
  // resource (issue #297). null means UNKNOWN (absent/templated/empty), which
  // matches anything -- see namespacesCompatible. All four are in-memory
  // resolution scratch, never persisted: the edges they produce keep their
  // existing shape.
  const k8sResourceIndex: Array<{ symbolId: string; scope: string; kind: string; nameKey: string; namespace: string | null }> = [];
  const k8sReferenceCandidates: Array<{ fromSymbolId: string; scope: string; refKind: string; nameKey: string; namespace: string | null; reason: string }> = [];
  const k8sSelectors: Array<{ symbolId: string; scope: string; namespace: string | null; selector: Record<string, string> }> = [];
  const k8sWorkloadLabels: Array<{ symbolId: string; scope: string; namespace: string | null; labels: Record<string, string> }> = [];
  const goPackageOf = new Map<string, string>(); // directory and package clause
  const passesOn = new Map<string, string[]>(); // file -> modules whose names it hands on as its own
  const phpNamespaces = new Map<string, string | null>();
  const phpUseDeclarations = new Map<string, string[]>();
  // Elixir: per-file module scopes/aliases, every module symbol by full name, and
  // every function symbol by `<owning module symbol id>\0<name>` (source order).
  const elixirFiles = new Map<string, ElixirFileAnalysis>();
  const elixirModules = new Map<string, string[]>();
  const elixirFunctions = new Map<string, string[]>();
  // Batched per-file git metrics (churn + last commit) in TWO `git log` spawns
  // total, instead of two per file — the dominant cost of indexing a large repo.
  const rels = files.map((file) => file.path);
  // Helm template `include`s are release/chart scoped, not file scoped: every YAML
  // file in a chart implicitly "imports" its sibling chart files.
  const chartRootOf = nearestChartRoot(rels);
  const chartYamlFiles = new Map<string, string[]>();
  for (const path of rels) {
    if (languageFor(path)?.id !== "yaml") continue;
    const chart = chartRootOf(path);
    if (chart === null) continue;
    pushInto(chartYamlFiles, chart, path);
  }
  const gitMeta = useGit && opts.history !== false ? fileGitMetrics(root, rels, opts.churn === false ? 0 : 90) : null;
  let skipped = 0;
  // Kustomize namespace transformers must be known before any manifest is
  // extracted, so kustomization files are read up front (their reads are
  // reused by the main loop below, not repeated).
  const preRead = new Map<string, ReturnType<(typeof files)[number]["read"]>>();
  const kustomizations = new Map<string, KustomizationInfo>();
  for (const file of files) {
    if (!isKustomizationFile(file.path)) continue;
    const read = file.read();
    preRead.set(file.path, read);
    if (!read.absent && read.source !== null) {
      const dir = posix.dirname(file.path);
      kustomizations.set(dir === "." ? "" : dir, extractKustomization(read.source));
    }
  }
  const kustomizeNamespaceFor = kustomizeNamespaces(kustomizations, new Set(rels));

  let parsedHere = 0;
  let handedOver = false;
  for (const [index, file] of files.entries()) {
    const rel = file.path;
    const read = preRead.get(rel) ?? file.read();
    if (read.absent) {
      sourceFingerprint.push({ path: rel, mode: read.mode, content: "absent" });
      continue;
    }
    noteCoverage(rel, "eligible");
    if (read.source === null) {
      skipped++;
      const issue = read.issue ?? { path: rel, code: "read_failed" as const, detail: `${rel} could not be read` };
      issues.push(issue);
      noteSkip(rel, issue.code);
      sourceFingerprint.push({ path: rel, mode: read.mode, content: read.contentHash ?? `skipped:${issue.code}` });
      continue;
    }
    const src = read.source;
    sourceFingerprint.push({ path: rel, mode: read.mode, content: read.contentHash! });
    // one bad/oversized file must never abort the whole index run
    let parsed;
    try {
      const parse = () => { parsedHere++; return parseSource(rel, src, { throwOnParseError: true }); };
      parsed = answers.cache ? answers.cache.parsed(rel, src, parse) : parse();
      if (parsedHere >= PARSE_AHEAD_FILES && !handedOver && files.length - index > PARSE_AHEAD_FILES) {
        handedOver = true;
        answers.cache = parseAhead(answers.cache, root, opts.source, rel);
      }
    } catch (error) {
      // …but a dead PARSER is not a bad file. The native addons load on first
      // parse, so a broken load (unwritable TMPDIR, missing prebuild, an addon
      // preloaded past the isolation guard) surfaces here and would mark every
      // file parse_failed, after which indexRepo replaces symbols/edges/
      // components with empty arrays and exits 0 — the whole graph silently
      // wiped. Rethrow so the scan dies before its first store write, the way
      // the import-time load did.
      if (isParserLoadError(error)) throw error;
      skipped++;
      issues.push({ path: rel, code: "parse_failed", detail: `${rel} could not be parsed: ${error instanceof Error ? error.message : String(error)}` });
      noteSkip(rel, "parse_failed");
      continue;
    }
    if (!parsed) {
      skipped++;
      issues.push({ path: rel, code: "parse_failed", detail: `${rel} has no supported parser` });
      noteSkip(rel, "parse_failed");
      continue;
    }
    if (!parsed.parseable) {
      skipped++;
      issues.push({ path: rel, code: "parse_failed", detail: `${rel} contains syntax errors and cannot prove a complete semantic graph` });
      noteSkip(rel, "parse_failed");
      continue;
    }
    noteCoverage(rel, "parsed");

    // Explicit null check: a chart rooted at the repo root has scope "", which is valid.
    const chartRoot = languageFor(rel)?.id === "yaml" ? chartRootOf(rel) : null;
    if (chartRoot !== null) {
      const helm = extractHelmDirectives(src);
      parsed.symbols = [
        ...parsed.symbols,
        ...helm.symbols.map((h) => ({
          name: h.name, kind: h.kind, startByte: h.startChar, endByte: h.endChar, loc: h.loc, bodyText: h.bodyText,
        })),
      ].sort((a, b) => a.startByte - b.startByte);
      parsed.calls = [
        ...parsed.calls,
        ...helm.calls.map((c) => ({ callee: c.callee, atByte: c.atChar, endByte: c.endChar, member: c.member })),
      ];
    }
    // K8s extraction runs for every YAML file, chart or not.
    let k8sDocs: K8sManifestDocument[] = [];
    // Tracked by object identity, not start byte: a Helm define and a K8s doc
    // symbol can both start at byte 0.
    const k8sSymbolObjects = new Set<object>();
    // Identity name a K8s symbol's id is derived from when its kind/name is
    // NOT unique in this file (issue #382). Absent for the common unique case,
    // so that id is exactly what it always was; a same-kind/name pair in
    // different namespaces gets kind/name@namespace for EVERY member, never a
    // document-order ordinal, so reordering documents can't rename them. The
    // file path is already in every symbol id, so the same resource repeated
    // across overlay dirs is distinct by path without any extra disambiguator.
    const k8sIdNames = new Map<object, string>();
    if (languageFor(rel)?.id === "yaml") {
      k8sDocs = kustomizeNamespaceFor.has(rel)
        ? extractK8sManifest(src, { namespace: kustomizeNamespaceFor.get(rel)! })
        : extractK8sManifest(src);
      const resourceDocs = k8sDocs
        .filter((d): d is K8sManifestDocument & { resource: NonNullable<K8sManifestDocument["resource"]> } => d.resource !== null);
      const nameCounts = new Map<string, number>();
      for (const d of resourceDocs) {
        const name = `${d.resource.kind}/${displayNameText(d.resource.name)}`;
        nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
      }
      const k8sSymbols = resourceDocs
        // The manifest extractor reports char indices (*Char); they land in the shared
        // startByte/endByte fields, same as the Helm merge above.
        .map((d) => {
          const sym = {
            name: `${d.resource.kind}/${displayNameText(d.resource.name)}`,
            kind: "variable" as const,
            startByte: d.resource.startChar,
            endByte: d.resource.endChar,
            loc: src.slice(d.resource.startChar, d.resource.endChar).split("\n").length,
            bodyText: src.slice(d.resource.startChar, d.resource.endChar).slice(0, MAX_BODY_TEXT_CHARS),
          };
          if ((nameCounts.get(sym.name) ?? 0) > 1) k8sIdNames.set(sym, `${sym.name}@${d.resource.namespace ?? ""}`);
          return sym;
        });
      for (const sym of k8sSymbols) k8sSymbolObjects.add(sym);
      parsed.symbols = [...parsed.symbols, ...k8sSymbols].sort((a, b) => a.startByte - b.startByte);
    }

    const m = gitMeta?.get(rel);
    const churn = opts.churn === false || opts.history === false ? (preservedChurn.get(rel) ?? 0) : (m?.churn ?? 0);
    const last = m?.lastCommit ?? "";

    const idsInFile: string[] = [];
    const indexToId = new Map<number, string>(); // symbol index -> id
    const idCounts = new Map<string, number>(); // disambiguate same (file,name,kind)
    const k8sIdByStart = new Map<number, string>(); // K8s resource start offset -> symbol id
    for (const [index, ps] of parsed.symbols.entries()) {
      const base = symbolId(rel, k8sIdNames.get(ps) ?? ps.name, ps.kind);
      const n = idCounts.get(base) ?? 0;
      idCounts.set(base, n + 1);
      // parse() returns symbols sorted by start byte, so the ordinal is stable
      // (for K8s resources it is only reached by two documents with the SAME
      // kind, namespace and name in one file -- indistinguishable by identity)
      const id = n === 0 ? base : `${base}_${n}`;
      idsInFile.push(id);
      indexToId.set(index, id);
      pushInto(nameIndex, ps.name, id);
      symbols.push({
        id, file: rel, name: ps.name, kind: ps.kind,
        signature_hash: sha1(ps.bodyText).slice(0, 16),
        calls: [], called_by: [],
        metrics: { loc: ps.loc, churn_90d: churn, bug_count: 0, fan_in: 0, fan_out: 0 },
        last_changed: last,
      });
      if (k8sSymbolObjects.has(ps)) k8sIdByStart.set(ps.startByte, id);
    }
    for (const doc of k8sDocs) {
      if (!doc.resource) continue;
      const fromId = k8sIdByStart.get(doc.resource.startChar);
      if (!fromId) continue;
      // Chart scope when inside a chart, else the file itself.
      const scope = chartRoot ?? rel;
      const namespace = doc.resource.namespace;
      k8sResourceIndex.push({ symbolId: fromId, scope, kind: doc.resource.kind, nameKey: nameKeyText(doc.resource.name), namespace });
      for (const ref of doc.references) {
        k8sReferenceCandidates.push({
          fromSymbolId: fromId, scope, refKind: ref.refKind, nameKey: nameKeyText(ref.name), namespace: ref.namespace,
          reason: `${doc.resource.kind}/${displayNameText(doc.resource.name)} references ${ref.refKind}/${displayNameText(ref.name)}`,
        });
      }
      if (doc.selector) k8sSelectors.push({ symbolId: fromId, scope, namespace, selector: doc.selector });
      if (doc.labels) k8sWorkloadLabels.push({ symbolId: fromId, scope, namespace, labels: doc.labels });
    }
    fileSymbols.set(rel, idsInFile);
    const goPackage = rel.endsWith(".go") ? /^package\s+(\w+)/m.exec(src)?.[1] : undefined;
    if (goPackage) goPackageOf.set(rel, `${posix.dirname(rel)}\0${goPackage}`);
    const onward = passedOn(rel, src);
    if (onward.length) passesOn.set(rel, onward);
    fileSymbolIndexId.set(rel, indexToId);
    const elixirAnalysis = languageFor(rel)?.id === "elixir" ? analyzeElixirFile(parsed) : null;
    perFileCalls.push({
      file: rel,
      bySym: attributeCalls(parsed),
      // Elixir remote calls arrive with their module already expanded where the
      // call is written (aliases are positional, which a binding map cannot be).
      qualified: elixirAnalysis ? elixirAnalysis.remoteCalls : attributeQualifiedCalls(parsed),
    });
    perFileRelations.push({ file: rel, bySym: attributeRelations(parsed) });
    if (elixirAnalysis) {
      const analysis = elixirAnalysis;
      elixirFiles.set(rel, analysis);
      for (const [index, fqn] of analysis.moduleFqn) if (fqn) pushInto(elixirModules, fqn, indexToId.get(index)!);
      for (const [index, ps] of parsed.symbols.entries()) {
        const owner = analysis.owner[index] ?? -1;
        if (ps.kind !== "function" || owner < 0) continue;
        pushInto(elixirFunctions, `${indexToId.get(owner)!}\0${ps.name}`, indexToId.get(index)!);
      }
      // Directives carry no file specifier; record the modules they name, which
      // resolveImportTargets maps to the defining file.
      perFileImports.push({ file: rel, imports: analysis.referencedModules });
    } else perFileImports.push({ file: rel, imports: parsed.imports });
    if (languageFor(rel)?.id === "php") {
      phpNamespaces.set(rel, parsed.namespace);
      phpUseDeclarations.set(rel, parsed.imports.filter((capture) => /^\s*use\b/i.test(capture)));
    }
  }

  const byId = new Map(symbols.map((s) => [s.id, s]));
  // Import resolution is language-aware; the call-resolution gate and the pass-3
  // depends_on derivation share it.
  const pyRoots = [...fileSymbols.keys()].some((f) => f.startsWith("src/")) ? ["", "src"] : [""];
  const goModule = readGoModulePath(root);
  const trackedFiles = new Set(fileSymbols.keys());
  const goPackages = goFilesByDir(fileSymbols.keys());
  const goFilesOf = (spec: string): string[] => goPackages.get(goPackageDir(spec, goModule)) ?? [];
  // A module defined more than once (duplicated across apps or test support) is
  // ambiguous: no edge rather than a guess.
  const elixirModuleId = (fqn: string | null): string | null => {
    const ids = fqn ? elixirModules.get(fqn) : undefined;
    return ids?.length === 1 ? ids[0]! : null;
  };
  // Any clause group of `name` in the module: Elixir dispatches Mod.name to it.
  const elixirFunction = (moduleSymbolId: string | null, name: string): string | null =>
    moduleSymbolId ? elixirFunctions.get(`${moduleSymbolId}\0${name}`)?.[0] ?? null : null;
  const resolveImportTargets =(file: string, spec: string): string[] => {
    const langId = languageFor(file)?.id;
    if (langId === "elixir") {
      const id = elixirModuleId(spec);
      const target = id ? byId.get(id)?.file : undefined;
      return target ? [target] : [];
    }
    if (langId === "python") return [resolvePythonImport(file, spec, fileSymbols, pyRoots)].filter((target): target is string => !!target);
    if (langId === "go") return goFilesOf(spec).slice(0, 1);
    if (langId === "php") {
      return resolvePhpImportTargets(
        file,
        spec,
        phpNamespaces.get(file) ?? null,
        phpUseDeclarations.get(file) ?? [],
        phpPsr4,
        trackedFiles,
      );
    }
    return [resolveImport(file, spec, trackedFiles)].filter((target): target is string => !!target);
  };
  const importedFiles = new Map<string, Set<string>>(perFileImports.map(({ file, imports }) => {
    const targets = new Set(imports.flatMap((specifier) => resolveImportTargets(file, specifier)));
    if (languageFor(file)?.id === "yaml") {
      const chart = chartRootOf(file);
      if (chart !== null) for (const sibling of chartYamlFiles.get(chart) ?? []) if (sibling !== file) targets.add(sibling);
    }
    return [file, targets] as const;
  }));

  // The files a module's names may really be defined in: a package of this repository by its name, and the files an index
  // passes on.
  const packages = workspacePackages(root, trackedFiles);
  const behind = (file: string, module: string): Set<string> => {
    const seen = new Set<string>();
    let next = resolveImportTargets(file, module);
    if (!next.length) next = packages(module);
    for (let depth = 0; depth < 4 && next.length; depth++) {
      const fresh = next.filter((f) => !seen.has(f));
      for (const f of fresh) seen.add(f);
      next = fresh.flatMap((f) => (passesOn.get(f) ?? []).flatMap((spec) => resolveImportTargets(f, spec)));
    }
    return seen;
  };

  // ---- pass 2: resolve calls -> symbol-level edges -------------------------
  const edges: Edge[] = [];
  const edgeSeen = new Set<string>();
  const addEdge = (e: Edge) => {
    if (edgeSeen.has(e.id)) return;
    edgeSeen.add(e.id);
    edges.push(e);
  };

  for (const { file, bySym, qualified } of perFileCalls) {
    const edgeType = languageFor(file)?.referenceEdgeType ?? "calls";
    const indexToId = fileSymbolIndexId.get(file) ?? new Map<number, string>();
    for (const [callerIndex, callees] of bySym) {
      const callerId = indexToId.get(callerIndex);
      if (!callerId) continue;
      const callerName = byId.get(callerId)?.name ?? "?";
      for (const [calleeName, memberOnly] of callees) {
        let resolvedName = calleeName;
        const candidates = new Set(importedFiles.get(file) ?? []);
        const elixir = elixirFiles.get(file);
        if (elixir) {
          const calleeId = resolveElixirLocalCall(elixir, indexToId, callerIndex, calleeName, elixirModuleId, elixirFunction);
          if (!calleeId || calleeId === callerId) continue;
          addEdge({
            schema: "hunch.edge/1",
            id: edgeId(callerId, calleeId, edgeType),
            from: callerId, to: calleeId, type: edgeType,
            reason: `${callerName} ${edgeType} ${calleeName}`, strength: 0.8,
            provenance: extracted(0.8, [file]),
            environment: null,
            metadata: {},
          });
          continue;
        }
        if (languageFor(file)?.id === "php") {
          const reference = resolvePhpReference(
            calleeName,
            phpNamespaces.get(file) ?? null,
            phpUseDeclarations.get(file) ?? [],
            phpPsr4,
            trackedFiles,
          );
          resolvedName = reference.symbolName;
          for (const target of reference.files) candidates.add(target);
        }
        // A bare Go name is the package's own, whichever file holds it, and never a method. Several are one per platform.
        const own = goPackageOf.get(file);
        if (own && !memberOnly) {
          const named = (nameIndex.get(calleeName) ?? []).map((id) => byId.get(id)!).filter((s) => s.kind !== "method" && goPackageOf.get(s.file) === own);
          const here = named.filter((s) => s.file === file);
          for (const { id: calleeId } of here.length ? here : named) {
            if (calleeId === callerId) continue;
            addEdge({
              schema: "hunch.edge/1",
              id: edgeId(callerId, calleeId, edgeType),
              from: callerId, to: calleeId, type: edgeType,
              reason: `${callerName} ${edgeType} ${calleeName}`, strength: 0.8,
              provenance: extracted(0.8, [file]),
              environment: null,
              metadata: {},
            });
          }
          continue;
        }
        const calleeId = resolveName(resolvedName, file, candidates, nameIndex, byId);
        if (!calleeId || calleeId === callerId) continue;
        // A member call `x.foo()` only yields an edge when `foo` resolves to a
        // method or a same-file symbol — not a coincidentally-named top-level fn.
        if (memberOnly) {
          const sym = byId.get(calleeId);
          if (!sym || (sym.kind !== "method" && sym.file !== file)) continue;
        }
        addEdge({
          schema: "hunch.edge/1",
          id: edgeId(callerId, calleeId, edgeType),
          from: callerId, to: calleeId, type: edgeType,
          reason: `${callerName} ${edgeType} ${calleeName}`, strength: 0.8,
          provenance: extracted(0.8, [file]),
          environment: null,
          metadata: {},
        });
      }
    }
    // Calls pinned to one imported module (`ns.fn()`, aliased `g()`): the member
    // gate above drops them, so resolve the name ONLY inside that module's files —
    // a unique match there is the binding; zero or several -> no edge.
    // A module binding exposes top-level exports, so `U.helper()` prefers a function
    // `helper` over a same-named class method `Foo.helper`; a sole method match still
    // binds, since `module.exports = { helper() {} }` parses as a method too.
    const moduleFiles = new Map<string, Set<string>>(); // resolve each module once per file
    const furtherFiles = new Map<string, Set<string>>();
    for (const [callerIndex, targets] of qualified) {
      const callerId = indexToId.get(callerIndex);
      if (!callerId) continue;
      const callerName = byId.get(callerId)?.name ?? "?";
      for (const { callee, module } of targets) {
        const elixir = elixirFiles.get(file);
        if (elixir) {
          // Remote call `Mod.fun()`, `module` already expanded at the call site:
          // bind to that one module's function, never a same-named one elsewhere.
          const calleeId = elixirFunction(elixirModuleId(module), callee);
          if (!calleeId || calleeId === callerId) continue;
          addEdge({
            schema: "hunch.edge/1",
            id: edgeId(callerId, calleeId, edgeType),
            from: callerId, to: calleeId, type: edgeType,
            reason: `${callerName} ${edgeType} ${module}.${callee}`, strength: 0.8,
            provenance: extracted(0.8, [file]),
            environment: null,
            metadata: {},
          });
          continue;
        }
        let files = moduleFiles.get(module);
        if (!files) {
          const targets = languageFor(file)?.id === "go" ? goFilesOf(module) : resolveImportTargets(file, module);
          moduleFiles.set(module, files = new Set(targets));
        }
        const within = (files: ReadonlySet<string>): string[] => (nameIndex.get(callee) ?? []).filter((id) => {
          const sym = byId.get(id);
          return !!sym && files.has(sym.file);
        });
        let inModule = within(files);
        if (!inModule.length && nameIndex.has(callee) && languageFor(file)?.id !== "go") {
          if (!furtherFiles.has(module)) furtherFiles.set(module, behind(file, module));
          inModule = within(furtherFiles.get(module)!);
        }
        const nonMethods = inModule.filter((id) => byId.get(id)!.kind !== "method");
        const matches = nonMethods.length > 0 ? nonMethods : inModule;
        if (matches.length !== 1 || matches[0] === callerId) continue;
        const calleeId = matches[0]!;
        addEdge({
          schema: "hunch.edge/1",
          id: edgeId(callerId, calleeId, edgeType),
          from: callerId, to: calleeId, type: edgeType,
          reason: `${callerName} ${edgeType} ${callee}`, strength: 0.8,
          provenance: extracted(0.8, [file]),
          environment: null,
          metadata: {},
        });
      }
    }
  }

  // ---- pass 2b: K8s cross-resource references, phase 1 (name-keyed) ----------
  // A dedicated resolver instead of resolveName: names alone ignore the Kubernetes
  // kind (a ConfigMap and a Secret sharing a name must not conflate), while the
  // ambiguity contract stays the same -- zero or two-plus matches yield no edge.
  //
  // Namespace is a FILTER applied to the candidate list, not part of the key
  // (issue #297): an unknown namespace on either side must still match, which
  // a key can't express. Filtering before the uniqueness check -- rather than
  // after picking a single candidate -- is what makes "ref in a, candidates in
  // a and b" resolve to a instead of declining as ambiguous, while "ref in a,
  // candidates in a and unknown" correctly stays ambiguous.
  const kindNameIndex = new Map<string, typeof k8sResourceIndex>();
  for (const r of k8sResourceIndex) {
    const key = `${r.scope}:${r.kind}:${r.nameKey}`;
    pushInto(kindNameIndex, key, r);
  }
  for (const ref of k8sReferenceCandidates) {
    const byName = kindNameIndex.get(`${ref.scope}:${ref.refKind}:${ref.nameKey}`) ?? [];
    const candidates = byName.filter((c) => namespacesCompatible(ref.namespace, c.namespace));
    if (candidates.length !== 1) continue; // zero = absent, two-plus = ambiguous; never guess
    const toId = candidates[0]!.symbolId;
    if (toId === ref.fromSymbolId) continue;
    addEdge({
      schema: "hunch.edge/1",
      id: edgeId(ref.fromSymbolId, toId, "references"),
      from: ref.fromSymbolId, to: toId, type: "references",
      reason: ref.reason, strength: 0.7,
      provenance: extracted(0.7, [ref.scope]),
      environment: null,
      metadata: {},
    });
  }

  // Phase 2 (label selector): a Service's selector is a SUBSET match against
  // workloads' pod-template labels within the same scope. Only literal values get
  // here (filtered upstream). There is deliberately no ambiguity guard: a Service
  // fronting several workloads is normal, so fan-out is correct.
  const selectorsByScope = new Map<string, typeof k8sSelectors>();
  for (const sel of k8sSelectors) pushInto(selectorsByScope, sel.scope, sel);
  const workloadsByScope = new Map<string, typeof k8sWorkloadLabels>();
  for (const w of k8sWorkloadLabels) pushInto(workloadsByScope, w.scope, w);
  for (const [scope, selectors] of selectorsByScope) {
    const workloads = workloadsByScope.get(scope) ?? [];
    for (const svc of selectors) {
      for (const wl of workloads) {
        if (svc.symbolId === wl.symbolId) continue;
        // A Service only ever selects pods in its OWN namespace -- a
        // label-identical workload next door is a different workload (issue
        // #297). Unknown on either side still matches, same rule as Phase 1.
        if (!namespacesCompatible(svc.namespace, wl.namespace)) continue;
        if (!Object.entries(svc.selector).every(([key, value]) => Object.hasOwn(wl.labels, key) && wl.labels[key] === value)) continue;
        addEdge({
          schema: "hunch.edge/1",
          id: edgeId(svc.symbolId, wl.symbolId, "references"),
          from: svc.symbolId, to: wl.symbolId, type: "references",
          reason: "Service selector matches workload pod-template labels", strength: 0.6,
          provenance: extracted(0.6, [scope]),
          environment: null,
          metadata: {},
        });
      }
    }
  }

  // PHP's static type relationships use the same symbol graph and conservative
  // resolver as calls. Ambiguous or dynamic targets produce no edge.
  for (const { file, bySym } of perFileRelations) {
    const indexToId = fileSymbolIndexId.get(file) ?? new Map<number, string>();
    for (const [sourceIndex, relations] of bySym) {
      const sourceId = indexToId.get(sourceIndex);
      if (!sourceId) continue;
      const sourceName = byId.get(sourceId)?.name ?? "?";
      const elixir = elixirFiles.get(file);
      if (elixir) {
        // alias/import/require/use, `%Mod{}` and `@behaviour Mod` reference the
        // named module's symbol. A module referencing itself adds nothing.
        const ownModule = indexToId.get(elixir.owner[sourceIndex] ?? -1);
        for (const relation of relations) {
          const fqns = parseElixirDirective(relation.target)
            ? elixir.directiveTargets.get(relation.atByte) ?? []
            : [elixirExpandAt(elixir, relation.atByte, relation.target)].filter((fqn): fqn is string => !!fqn);
          for (const fqn of fqns) {
            const targetId = elixirModuleId(fqn);
            if (!targetId || targetId === sourceId || targetId === ownModule) continue;
            addEdge({
              schema: "hunch.edge/1",
              id: edgeId(sourceId, targetId, relation.edgeType),
              from: sourceId,
              to: targetId,
              type: relation.edgeType,
              reason: `${sourceName} ${relation.label} ${fqn}`,
              strength: 1,
              provenance: extracted(1, [file]),
              environment: null,
              metadata: { elixir_relation: relation.label },
            });
          }
        }
        continue;
      }
      for (const relation of relations) {
        const resolved = resolvePhpReference(
          relation.target,
          phpNamespaces.get(file) ?? null,
          phpUseDeclarations.get(file) ?? [],
          phpPsr4,
          trackedFiles,
        );
        const candidates = new Set(importedFiles.get(file) ?? []);
        for (const target of resolved.files) candidates.add(target);
        const targetId = resolveName(resolved.symbolName, file, candidates, nameIndex, byId);
        if (!targetId || targetId === sourceId) continue;
        addEdge({
          schema: "hunch.edge/1",
          id: edgeId(sourceId, targetId, relation.edgeType),
          from: sourceId,
          to: targetId,
          type: relation.edgeType,
          reason: `${sourceName} ${relation.label} ${resolved.symbolName}`,
          strength: 1,
          provenance: extracted(1, [file]),
          environment: null,
          metadata: { php_relation: relation.label },
        });
      }
    }
  }

  // Fan-in/fan-out come from resolved call and reference edges only.
  const CALL_LIKE_EDGES = new Set<Edge["type"]>(["calls", "references"]);
  for (const e of edges) {
    if (!CALL_LIKE_EDGES.has(e.type)) continue;
    const from = byId.get(e.from);
    const to = byId.get(e.to);
    if (from) {
      from.metrics.fan_out++;
      from.calls.push(e.to);
    }
    if (to) {
      to.metrics.fan_in++;
      to.called_by.push(e.from);
    }
  }

  // ---- pass 3: components from directory layout + import dep edges ----------
  const components = deriveComponents(symbols);
  const fileToComponent = new Map<string, string>();
  for (const c of components) for (const f of c._files) fileToComponent.set(f, c.id);

  for (const { file, imports } of perFileImports) {
    const fromCmp = fileToComponent.get(file);
    if (!fromCmp) continue;
    for (const spec of imports) {
      const targets = resolveImportTargets(file, spec);
      if (targets.length) {
        for (const target of targets) {
        const toCmp = fileToComponent.get(target);
        if (!toCmp || toCmp === fromCmp) continue;
        addEdge({
          schema: "hunch.edge/1",
          id: edgeId(fromCmp, toCmp, "depends_on"),
          from: fromCmp, to: toCmp, type: "depends_on",
          reason: `${file} imports ${target}`, strength: 0.6,
          provenance: extracted(0.9, [`${file}:imports:${spec}`]),
          environment: null,
          metadata: {},
        });
        }
        continue;
      }
      // An unresolved Elixir module (GenServer, Ecto.Schema, a dependency) has no
      // package specifier to name: the module-to-package map lives in mix deps.
      const langId = languageFor(file)?.id;
      const externalSpecifier = langId === "php" ? phpExternalSpecifier(spec) : langId === "elixir" ? null : spec;
      const dependency = externalSpecifier ? externalPackage(externalSpecifier) : null;
      const external = externalSpecifier ? externalImportNodeId(externalSpecifier) : null;
      if (!dependency || !external || !fileSymbols.get(file)?.length) continue;
      const importer = importingFileId(file);
      addEdge({
        schema: "hunch.edge/1",
        id: edgeId(importer, external, "imports"),
        from: importer, to: external, type: "imports",
        reason: `${file} imports external package ${dependency}`, strength: 1,
        provenance: extracted(1, [`${file}:imports:${spec}`]),
        environment: null,
        metadata: {},
      });
    }
  }

  // Components are derived-but-ENRICHED records: layout facts (paths, kind, name)
  // come from this scan, while curation/synthesis (responsibility, owners, status,
  // fragility from raiseFragility, upgraded provenance) lives only on the stored
  // record and must survive a reindex. Timestamps are preserved so an unchanged
  // component is byte-identical — reindexing must not churn git.
  const prior = new Map(store.json.loadAll("components").map((c) => [c.id, c] as const));
  const stamp = (c: Component): string => JSON.stringify({ ...c, created_at: "", updated_at: "" });
  const compsOut: Component[] = components.map(({ _files, ...draft }) => {
    const prev = prior.get(draft.id);
    if (!prev) return draft;
    const merged: Component = {
      ...draft,
      responsibility: prev.responsibility || draft.responsibility,
      owners: prev.owners.length ? prev.owners : draft.owners,
      status: prev.status,
      fragility: Math.max(prev.fragility, draft.fragility),
      provenance: prev.provenance.source !== "inferred" ? prev.provenance : draft.provenance,
      created_at: prev.created_at,
      updated_at: prev.updated_at,
    };
    return stamp(merged) === stamp(prev) ? prev : { ...merged, updated_at: draft.updated_at };
  });
  return {
    result: {
      files: files.length,
      symbols: symbols.length,
      edges: edges.length,
      components: compsOut.length,
      skipped,
      coverage: [...coverage.values()].sort((left, right) => compareCodeUnits(left.language, right.language)),
    },
    symbols,
    edges,
    components: compsOut,
    source: { ...inventory.identity, content_hash: sha1(JSON.stringify(sourceFingerprint)) },
    issues,
  };
}

/** True for an edge this indexer produced: the scan re-derives exactly these on
 *  every pass, so they — and only they — are safe to replace wholesale. */
export function isExtractorEdge(edge: Edge): boolean {
  return edge.schema === "hunch.edge/1" && edge.provenance.source === "extracted";
}

/** Merge a fresh scan into the stored edge set. A scan can only re-derive what
 *  it extracted; `supersedes` edges (written by the store) and human-reviewed
 *  resource relationships (from before 2.4.0) have no other source, so replacing the whole index
 *  with the scan deleted them on every `hunch index` (issue #288). Non-extractor
 *  edges are carried forward in their stored order and win an id collision:
 *  a reviewed or store-written fact outranks a re-derivable one. */
export function mergeScannedEdges(stored: Edge[], scanned: Edge[]): Edge[] {
  const carried = stored.filter((edge) => !isExtractorEdge(edge));
  const carriedIds = new Set(carried.map((edge) => edge.id));
  return [...carried, ...scanned.filter((edge) => !carriedIds.has(edge.id))];
}

/** Every stored record of an index kind; not kept in memory when the index is large. */
function eachStored<K extends "symbols" | "edges">(store: HunchStore, kind: K, each: (record: EntityFor[K]) => void, restart: () => void): void {
  if (store.json.isLargeIndex(kind)) store.json.visitIndex(kind, each, restart);
  else for (const record of store.json.loadAll(kind)) each(record);
}

/** The stored edges a scan cannot derive again (see mergeScannedEdges), plus, for a local
 *  graph, any `supersedes` edge a decision implies but the index lacks. A local (gitignored)
 *  graph starts empty on every clone, and only the machine that recorded a supersession ever
 *  wrote its edge; the decision itself is committed and says the same. */
function carriedEdges(store: HunchStore, local: boolean): Edge[] {
  const implied = new Map<string, Edge>();
  if (local) for (const old of store.json.loadAll("decisions")) {
    if (!old.superseded_by) continue;
    const edge = supersedesEdge(old.superseded_by, old.id);
    implied.set(edge.id, edge);
  }
  const stored: Edge[] = [];
  const present = new Set<string>();
  eachStored(store, "edges", (edge) => {
    if (implied.has(edge.id)) present.add(edge.id);
    if (!isExtractorEdge(edge)) stored.push(edge);
  }, () => { stored.length = 0; present.clear(); });
  return [...stored, ...[...implied.values()].filter((edge) => !present.has(edge.id))];
}

/** Persist one pure scan into the Git-native source of truth. */
export function indexRepo(store: HunchStore, root: string, opts: IndexRepoOptions = {}): IndexResult {
  store.sweepLeftovers();
  if (opts.requireClean) {
    assertCleanIndexedCode(root);
    assertCleanAuxiliarySources(root, ["composer.json"]);
  }
  // A clean preflight followed by a filesystem read still has a TOCTOU seam.
  // Durable Git-backed publication therefore derives from immutable HEAD blobs;
  // unborn and non-Git repositories retain the historical safe-filesystem path.
  const source = opts.requireClean && isGitRepo(root) && revExists("HEAD", root)
    ? { kind: "commit" as const, ref: "HEAD" }
    : opts.source;
  const scan = scanRepo(store, root, { churn: opts.churn, source });
  assertNoTotalParseFailure(scan, store);
  if (opts.requireComplete) assertCompleteRepoScan(scan);
  try {
    // The larger file first: when it does not fit, nothing was replaced yet.
    store.json.replaceAll("edges", mergeScannedEdges(carriedEdges(store, indexIsLocal(hunchPaths(root))), scan.edges));
    store.json.replaceAll("symbols", scan.symbols);
  } catch (error) {
    if (!(error instanceof IndexTooLargeError)) throw error;
    const reason = `its code graph is larger than Hunch can store (${scan.symbols.length} symbols, ${scan.edges.length} links)`;
    noteGraphFailure(root, reason);
    throw new Error(`the project was not indexed: ${reason}. Decisions, rules and past bugs work without it.`, { cause: error });
  }
  clearGraphFailure(root);
  if (!opts.graphOnly) {
    // A part of the project whose files can't be read right now is still there, with what people wrote about it.
    const fresh = new Set(scan.components.map((c) => c.id));
    const unread = new Set(scan.issues.filter((i) => i.code === "parse_failed").map((i) => componentId(componentDir(i.path))));
    const kept = store.json.loadAll("components").filter((c) => !fresh.has(c.id) && unread.has(c.id));
    store.json.replaceAll("components", [...scan.components, ...kept]);
  }
  return scan.result;
}

// ---- helpers --------------------------------------------------------------

function pushInto<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** Build a lookup from a tracked file to the root directory of its nearest Helm
 *  chart ("" = repo root), or null. A directory is a chart root when
 *  `<dir>/Chart.yaml` is tracked; nested subcharts resolve to their OWN root. This
 *  is a conservative approximation of Helm's release-global template namespace
 *  (issue #42): a parent including a subchart define is missed, never wrongly linked. */
export function nearestChartRoot(tracked: readonly string[]): (file: string) => string | null {
  const trackedSet = new Set(tracked);
  const memo = new Map<string, string | null>();
  const rootOf = (dir: string): string | null => {
    if (memo.has(dir)) return memo.get(dir)!;
    let result: string | null;
    if (trackedSet.has(dir === "" ? "Chart.yaml" : `${dir}/Chart.yaml`)) result = dir;
    else if (dir === "") result = null;
    else {
      const parent = posix.dirname(dir);
      // dirname is a fixed point at the filesystem root ("/"): stop, no chart found.
      result = parent === dir ? null : rootOf(parent === "." ? "" : parent);
    }
    memo.set(dir, result);
    return result;
  };
  return (file) => {
    const dir = posix.dirname(toPosix(file));
    return rootOf(dir === "." ? "" : dir);
  };
}

/** Human-readable form of a manifest name: a literal's value, or a template's raw
 *  source text (never evaluated). */
function displayNameText(ref: ManifestNameRef): string {
  return ref.form === "literal" ? ref.value : ref.sourceText;
}

/** Resolution key for a manifest name. The `L:`/`T:` prefix keeps a literal from
 *  ever colliding with a template whose source text reads the same. */
function nameKeyText(ref: ManifestNameRef): string {
  return ref.form === "literal" ? `L:${ref.value}` : `T:${ref.sourceText}`;
}

/** Resolve a callee name to a symbol id: prefer same-file, otherwise require a
 * unique symbol in a statically imported local file. A unique repository-wide
 * name is not evidence of a binding: callback parameters and built-ins often
 * share names with unrelated exported symbols. */
function resolveName(
  name: string,
  file: string,
  importedFiles: Set<string>,
  nameIndex: Map<string, string[]>,
  byId: Map<string, Symbol>,
): string | null {
  const candidates = nameIndex.get(name);
  if (!candidates || candidates.length === 0) return null;
  const sameFile = candidates.filter((id) => byId.get(id)?.file === file);
  if (sameFile.length === 1) return sameFile[0]!;
  if (sameFile.length > 1) return null; // ambiguous within the file — don't guess
  const imported = candidates.filter((id) => importedFiles.has(byId.get(id)?.file ?? ""));
  return imported.length === 1 ? imported[0]! : null;
}

/** Resolve an unqualified Elixir call `name(...)` made inside symbol
 *  `callerIndex`: the caller's own module first (any clause group of `name`), then
 *  modules imported in the caller's scope whose `only:`/`except:` admit `name`;
 *  exactly one of those may define it, else no edge. `use` is deliberately not
 *  followed: what `__using__` injects is not static. */
function resolveElixirLocalCall(
  analysis: ElixirFileAnalysis,
  indexToId: Map<number, string>,
  callerIndex: number,
  name: string,
  moduleId: (fqn: string | null) => string | null,
  functionIn: (moduleSymbolId: string | null, name: string) => string | null,
): string | null {
  const owner = analysis.owner[callerIndex] ?? -1;
  const own = owner >= 0 ? functionIn(indexToId.get(owner) ?? null, name) : null;
  if (own) return own;
  const imported = new Set(elixirImportsIn(analysis, callerIndex)
    .filter(({ only, except }) => (!only || only.has(name)) && !except.has(name))
    .map(({ module }) => functionIn(moduleId(module), name))
    .filter((id): id is string => !!id));
  return imported.size === 1 ? [...imported][0]! : null;
}

/** Resolve a relative import specifier to a concrete tracked file path. */
function resolveImport(fromFile: string, spec: string, trackedFiles: ReadonlySet<string>): string | null {
  return resolveRelativeImport(fromFile, spec, trackedFiles).path;
}

/** `<modulePath>.py`, else `<modulePath>/__init__.py`, whichever is tracked. */
function pythonModuleFile(modulePath: string, fileSymbols: Map<string, string[]>): string | null {
  for (const candidate of [`${modulePath}.py`, `${modulePath}/__init__.py`]) {
    if (fileSymbols.has(candidate)) return candidate;
  }
  return null;
}

/** Resolve a Python import spec to a tracked file. An absolute spec is tried under
 *  each of `pyRoots` in order; a relative one starts at the importing file's
 *  directory (one dot) and climbs one directory per extra dot, failing if that
 *  passes above the repo root. No sys.path emulation. */
function resolvePythonImport(fromFile: string, spec: string, fileSymbols: Map<string, string[]>, pyRoots: string[]): string | null {
  if (!spec.startsWith(".")) {
    const path = spec.split(".").join("/");
    for (const root of pyRoots) {
      const found = pythonModuleFile(root ? `${root}/${path}` : path, fileSymbols);
      if (found) return found;
    }
    return null;
  }
  const tail = spec.replace(/^\.+/, "");
  const level = spec.length - tail.length;
  let base = toPosix(dirname(fromFile)); // "." is the repo root
  for (let i = 1; i < level; i++) {
    if (base === ".") return null;
    base = posix.dirname(base);
  }
  if (!tail) {
    const init = base === "." ? "__init__.py" : `${base}/__init__.py`;
    return fileSymbols.has(init) ? init : null;
  }
  const path = tail.split(".").join("/");
  return pythonModuleFile(base === "." ? path : `${base}/${path}`, fileSymbols);
}

/** The `module` path declared in the repo's go.mod, or null. A resolution HINT
 *  only (it widens depends_on edge coverage); reading it best-effort from the
 *  filesystem never gates a scan. */
function readGoModulePath(root: string): string | null {
  try {
    const match = /^module\s+(\S+)/m.exec(readFileSync(join(root, "go.mod"), "utf8"));
    return match ? match[1]! : null;
  } catch {
    return null;
  }
}

/** Resolve a Go import path to its package's tracked .go files, sorted. Sibling to
 *  resolvePythonImport(): an in-module import is the go.mod module path plus the
 *  package directory, so strip the declared module prefix and look the directory
 *  up exactly ("" = repo root); with no go.mod, try the path as a repo-relative
 *  directory. Anything else (stdlib, external modules) resolves to none — no
 *  suffix guessing, a wrong depends_on edge is worse than a missing one. A Go
 *  import names a PACKAGE (directory): its first file identifies the component
 *  for a depends_on edge, and a package-qualified call may land in any of them. */
function goPackageDir(spec: string, goModule: string | null): string {
  const dir = goModule && spec === goModule ? "" : goModule && spec.startsWith(`${goModule}/`) ? spec.slice(goModule.length + 1) : spec;
  return dir === "" ? "." : dir;
}

/** The .go files of each directory: read once, however many packages are imported. */
function goFilesByDir(files: Iterable<string>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const f of files) if (f.endsWith(".go")) pushInto(out, toPosix(dirname(f)), f);
  for (const list of out.values()) list.sort(compareCodeUnits);
  return out;
}

interface ComponentDraft extends Component {
  _files: string[];
}

/** Derive components from the directory layout: the directory immediately under
 *  `src/` (or the top-level dir) groups files into a module component. */
function deriveComponents(symbols: Symbol[]): ComponentDraft[] {
  const groups = new Map<string, Set<string>>(); // dir key -> files
  for (const s of symbols) {
    const key = componentDir(s.file);
    (groups.get(key) ?? groups.set(key, new Set()).get(key)!).add(s.file);
  }
  const now = new Date().toISOString();
  const out: ComponentDraft[] = [];
  for (const [dir, fileSet] of groups) {
    const name = dir.split("/").filter(Boolean).pop() ?? dir;
    // The root group lists its files exactly: a `./**` glob would match everything,
    // and a lone `*` breaks prefix-based ownership (empty prefix) -- issue #34.
    // Consequence: a NEW root file is not owned until the next reindex.
    const paths = dir === "."
      ? [...fileSet].sort(compareCodeUnits)
      : [`${dir.replace(/\/+$/, "")}/**`];
    out.push({
      id: componentId(dir),
      kind: "module",
      name: capitalize(name),
      responsibility: "",
      paths,
      status: "active",
      owners: [],
      fragility: 0,
      provenance: inferred(0.5, [dir]),
      created_at: now,
      updated_at: now,
      _files: [...fileSet],
    });
  }
  return out;
}

function componentDir(file: string): string {
  const parts = file.split("/");
  if (parts[0] === "src" && parts.length > 2) return `src/${parts[1]}`;
  if (parts.length > 1) return parts[0]!;
  return ".";
}

function capitalize(s: string): string {
  return s.length ? s[0]!.toUpperCase() + s.slice(1) : s;
}

function toPosix(p: string): string {
  return p.split(/[\\/]/).join(posix.sep);
}
