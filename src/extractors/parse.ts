/**
 * Deterministic tree-sitter parsing (no LLM). Extracts, per file:
 *   - symbols: functions, methods, classes, interfaces, types, arrow-fn consts
 *   - imports: module specifiers (for dependency edges)
 *   - calls:   callee names + byte offset (mapped to the enclosing symbol)
 *
 * Uses NATIVE tree-sitter (synchronous, prebuilt for Node 20 — see decision in
 * the commit history; web-tree-sitter's WASM grammars had an incompatible ABI).
 *
 * Language-specific grammar, query and builtin data lives in languages.ts; this
 * file is a generic engine over whichever LanguageSpec matches a file.
 */
import type TreeSitterParser from "tree-sitter";
import type { SyntaxNode } from "tree-sitter";
import type { Edge } from "../core/types.js";
import { languageFor, type LanguageSpec, type ParsedSymbolKind } from "./languages.js";
import { loadNativeTreeSitter } from "./nativeTreeSitter.js";

export type { ParsedSymbolKind } from "./languages.js";
/** Resolved on first parse, not at import: loading the native addons copies six
 *  `.node` files into a temp dir and dlopens them (~1.5s+ cold), which every CLI
 *  command and every editor hook would otherwise pay just for importing this
 *  module. loadNativeTreeSitter() memoizes the runtime itself. */
const parserRuntime = (): typeof TreeSitterParser => loadNativeTreeSitter().Parser;

export interface ParsedSymbol {
  name: string;
  kind: ParsedSymbolKind;
  startByte: number;
  endByte: number;
  loc: number;
  bodyText: string;
}
export interface ParsedCall {
  callee: string;
  atByte: number;
  endByte: number;
  /** true for `x.foo()` (property access), false for a direct `foo()` call. */
  member: boolean;
  /** For a member call on a plain identifier (`x.foo()`), that identifier. */
  qualifier?: string;
}
/** A local name bound by an import: a module object (`imported` null — `import *
 *  as ns`, `require()`, Go package alias) or one aliased member of a module. */
export interface ParsedBinding {
  local: string;
  module: string;
  imported: string | null;
}
/** A call whose target is pinned to one imported module (`ns.fn()`, aliased `g()`). */
export interface QualifiedCall {
  callee: string;
  module: string;
}
export interface ParsedRelation {
  target: string;
  atByte: number;
  endByte: number;
  edgeType: Edge["type"];
  label: string;
}
export interface ParsedFile {
  symbols: ParsedSymbol[];
  imports: string[];
  calls: ParsedCall[];
  /** Builtin-named member calls on a plain identifier (`pkg.New()`): kept out of
   *  `calls`, they resolve only through an import binding of that identifier. */
  builtinMemberCalls?: ParsedCall[];
  relations: ParsedRelation[];
  bindings: ParsedBinding[];
  namespace: string | null;
  parseable: boolean;
}

interface LangBundle {
  parser: TreeSitterParser;
  query: TreeSitterParser.Query;
  bindingQuery: TreeSitterParser.Query | null;
}
const cache = new Map<string, LangBundle>();

function bundleFor(spec: LanguageSpec): LangBundle {
  let b = cache.get(spec.grammarKey);
  if (!b) {
    const Parser = parserRuntime();
    const parser = new Parser();
    const grammar = spec.loadGrammar();
    parser.setLanguage(grammar as never);
    const query = new Parser.Query(grammar as never, spec.query);
    const bindingQuery = spec.bindingQuery ? new Parser.Query(grammar as never, spec.bindingQuery) : null;
    b = { parser, query, bindingQuery };
    cache.set(spec.grammarKey, b);
  }
  return b;
}

/** Per-spec templating markers with g/y stripped, so `.test()` is stateless.
 *  Built once per language spec rather than on every parseSource call. */
const statelessMarkers = new WeakMap<LanguageSpec, readonly RegExp[]>();
function templatingMarkersFor(spec: LanguageSpec): readonly RegExp[] {
  let markers = statelessMarkers.get(spec);
  if (!markers) {
    markers = (spec.templatingMarkers ?? []).map((re) => new RegExp(re.source, re.flags.replace(/[gy]/g, "")));
    statelessMarkers.set(spec, markers);
  }
  return markers;
}

const STR_QUOTES = /^['"`]|['"`]$/g;
/** Cap on stored symbol body text: enough context for review without bloating JSON records. */
export const MAX_BODY_TEXT_CHARS = 4000;

export function parseSource(file: string, source: string, opts: { throwOnParseError?: boolean } = {}): ParsedFile | null {
  const spec = languageFor(file);
  if (!spec) return null;
  // Templated text is not valid language text until rendered. Still parse, so real
  // anchors/symbols are extracted, but do not let the expected errors mark the file
  // unparseable. Severe templating may stop even the root document node from
  // forming; the fallback whole-file symbol below covers that case.
  const templated = (spec.alwaysTemplatedExtensions ?? []).some((ext) => file.endsWith(ext))
    || templatingMarkersFor(spec).some((re) => re.test(source));
  const { parser, query, bindingQuery } = bundleFor(spec);
  // The native binding caps its scratch buffer at 32 KB unless bufferSize is
  // given — without this, any source >= 32768 bytes throws "Invalid argument"
  // and would abort the whole index run. Guard with try/catch as a backstop.
  let tree;
  try {
    tree = parser.parse(source, undefined, { bufferSize: Math.max(32 * 1024, source.length * 2 + 1024) });
  } catch (error) {
    // Index scans need the underlying diagnostic for whole-language failures.
    // Other callers retain the historical best-effort null result.
    if (opts.throwOnParseError) throw error;
    return null;
  }
  let parseable = isParseable(tree.rootNode, spec);
  let usingRecoveredTree = false;
  if (!parseable && spec.parseErrorRecovery) {
    const recoveredSource = spec.parseErrorRecovery(source);
    // Offsets from the recovery tree are used against the original source below.
    // Refuse a misconfigured recovery rather than corrupt captured names/text.
    if (recoveredSource.length === source.length) {
      try {
        const recoveredTree = parser.parse(recoveredSource, undefined, { bufferSize: Math.max(32 * 1024, recoveredSource.length * 2 + 1024) });
        if (isParseable(recoveredTree.rootNode, spec)) {
          tree = recoveredTree;
          parseable = true;
          usingRecoveredTree = true;
        }
      } catch (error) {
        if (opts.throwOnParseError) throw error;
      }
    }
  }
  const symbols: ParsedSymbol[] = [];
  const imports: string[] = [];
  const calls: ParsedCall[] = [];
  const builtinMemberCalls: ParsedCall[] = [];
  const relations: ParsedRelation[] = [];
  const bindings: ParsedBinding[] = [];
  let namespace: string | null = null;
  const originalText = (node: SyntaxNode): string => usingRecoveredTree
    ? source.slice(node.startIndex, node.endIndex)
    : node.text;

  // group captures by their enclosing @*.def via a quick pass: we record names
  // keyed by the def node, then emit a symbol per def.
  const pendingDefs = new Map<number, { kind: ParsedSymbolKind; def: SyntaxNode; name?: string }>();
  // Enclosing def node id per emitted symbol (-1 at top level); internal to the
  // clause merge, which must never fold clauses of two different parents.
  const enclosingDef = new WeakMap<ParsedSymbol, number>();

  for (const cap of query.captures(tree.rootNode)) {
    const cname = cap.name;
    const node = cap.node;
    if (cname.endsWith(".def")) {
      // First classification wins: a node matched by several patterns keeps the
      // kind it received first (Python nested methods, Go struct/interface specs).
      if (!pendingDefs.has(node.id)) pendingDefs.set(node.id, { kind: spec.defKindOf[cname]!, def: node });
    } else if (Object.hasOwn(spec.nameToDef, cname)) {
      // name capture: find its parent def node id by walking up to the def type
      const defNode = ascendToDef(node, spec);
      if (defNode) {
        const existing = pendingDefs.get(defNode.id);
        if (existing) existing.name = originalText(node);
        else pendingDefs.set(defNode.id, { kind: spec.defKindOf[spec.nameToDef[cname]!]!, def: defNode, name: originalText(node) });
      }
      if (cname === "namespace.name") namespace = originalText(node);
    } else if (cname === "import.src") {
      imports.push(originalText(node).replace(STR_QUOTES, ""));
    } else if ((cname === "call.id" || cname === "call.member") && spec.isInertCall?.(node)) {
      continue;
    } else if (cname === "call.id") {
      const text = originalText(node);
      if (!spec.builtinFunctions?.has(text)) {
        calls.push({ callee: text, atByte: node.startIndex, endByte: node.endIndex, member: false });
      }
    } else if (cname === "call.member") {
      // skip builtin method names to avoid false edges to similarly-named symbols
      const text = originalText(node);
      const object = node.parent?.childForFieldName("object")
        ?? node.parent?.childForFieldName("operand")
        ?? (spec.memberCallsViaBindingsOnly ? node.parent?.childForFieldName("left") : null);
      const qualifier = object?.type === "identifier" || object?.type === "package_identifier" || object?.type === "alias"
        ? originalText(object)
        : undefined;
      const call = { callee: text, atByte: node.startIndex, endByte: node.endIndex, member: true, qualifier };
      if (spec.memberCallsViaBindingsOnly) {
        if (qualifier) builtinMemberCalls.push(call);
      } else if (!spec.builtinMethods.has(text)) calls.push(call);
      else if (qualifier) builtinMemberCalls.push(call);
    } else if (spec.relationKindOf?.[cname]) {
      const relation = spec.relationKindOf[cname]!;
      relations.push({
        target: originalText(node),
        atByte: node.startIndex,
        endByte: node.endIndex,
        edgeType: relation.edgeType,
        label: relation.label,
      });
    }
  }

  for (const match of bindingQuery?.matches(tree.rootNode) ?? []) {
    const text = (capture: string): string | null => {
      const node = match.captures.find((c) => c.name === capture)?.node;
      return node ? originalText(node) : null;
    };
    const src = text("bind.src")?.replace(STR_QUOTES, "");
    if (!src) continue;
    const imported = text("bind.name");
    if (imported) {
      const local = text("bind.local") ?? imported;
      // `from X import Y [as Z]`: Y may be a submodule or a member; record both
      // readings — only the one that resolves to a tracked file/symbol yields an edge.
      if (spec.joinSubmodule) bindings.push({ local, module: spec.joinSubmodule(src, imported), imported: null });
      bindings.push({ local, module: src, imported });
    } else {
      const local = text("bind.local") ?? spec.defaultBindingLocal?.(src) ?? null;
      if (local) bindings.push({ local, module: src, imported: null });
    }
  }

  for (const { kind, def, name } of pendingDefs.values()) {
    const symbolName = name ?? spec.fallbackDefName?.(file);
    if (!symbolName) continue;
    const loc = def.endPosition.row - def.startPosition.row + 1;
    const symbol: ParsedSymbol = {
      name: symbolName, kind,
      startByte: def.startIndex, endByte: def.endIndex, loc,
      bodyText: originalText(def).slice(0, MAX_BODY_TEXT_CHARS),
    };
    if (spec.mergeAdjacentClauses) enclosingDef.set(symbol, ascendToDef(def, spec)?.id ?? -1);
    symbols.push(symbol);
  }
  // Severe templating can stop the root node from forming; synthesize the whole-file symbol.
  if (templated && spec.fallbackDefName && !symbols.some((s) => s.kind === "file")) {
    symbols.push({
      name: spec.fallbackDefName(file), kind: "file",
      startByte: 0, endByte: source.length, loc: source.split("\n").length,
      bodyText: source.slice(0, MAX_BODY_TEXT_CHARS),
    });
  }
  symbols.sort((a, b) => a.startByte - b.startByte);
  if (spec.mergeAdjacentClauses) mergeAdjacentClauses(symbols, source, (symbol) => enclosingDef.get(symbol) ?? -1);
  return { symbols, imports, calls, builtinMemberCalls, relations, bindings, namespace, parseable: templated || parseable };
}

/** True when every ERROR/MISSING node in the tree sits in an ancestor shape this
 *  language declares as a known grammar limitation (LanguageSpec.toleratedErrorScopes).
 *
 *  This matters because `conform` is fail-CLOSED on scan completeness: one file
 *  reporting parseable:false rejects the WHOLE architectural-conformance scan, so a
 *  grammar false positive takes down the gate for the entire repo. Scoping the
 *  tolerance to a declared ancestor pair — rather than downgrading unparseable files
 *  to a warning — keeps the completeness guarantee intact for real syntax errors.
 *
 *  A tolerated ERROR's children are not visited: tree-sitter reports the same span
 *  again as a nested ERROR child, and the raw text inside a template literal cannot
 *  contain an independent error to hide. */
function isParseable(root: SyntaxNode, spec: LanguageSpec): boolean {
  if (!root.hasError) return true; // covers ERROR and MISSING; no walk needed
  const scopes = spec.toleratedErrorScopes ?? [];
  if (scopes.length === 0) return false;
  let ok = true;
  const visit = (node: SyntaxNode): void => {
    if (!ok) return;
    if (node.type === "ERROR" || node.isMissing) {
      if (!inToleratedScope(node, scopes)) ok = false;
      return;
    }
    for (let i = 0; i < node.childCount; i++) visit(node.child(i)!);
  };
  visit(root);
  return ok;
}

function inToleratedScope(node: SyntaxNode, scopes: NonNullable<LanguageSpec["toleratedErrorScopes"]>): boolean {
  for (let ancestor: SyntaxNode | null = node; ancestor; ancestor = ancestor.parent) {
    for (const scope of scopes) {
      if (ancestor.type === scope.node
        && ancestor.parent?.type === scope.parentIs
        && (!scope.textPattern || ancestor.text.search(scope.textPattern) !== -1)) return true;
    }
  }
  return false;
}

/** A stretch of source that is not code: a comment, or text (a string, template, JSX text).
 *  `code` spans are the expressions inside such text. Offsets are string indexes. */
export interface TextSpan { start: number; end: number; kind: "comment" | "text" | "code" }

const TEXT_NODES: Record<string, TextSpan["kind"]> = {
  comment: "comment",
  string: "text", template_string: "text", jsx_text: "text", raw_string_literal: "text", interpreted_string_literal: "text",
  encapsed_string: "text", heredoc: "text", nowdoc: "text", sigil: "text",
  template_substitution: "code", interpolation: "code",
};

/** Where `source` is comment or text, outermost first, or null when the grammar can't tell
 *  (no grammar for the file, a syntax error). A Python docstring counts as a comment. */
export function textSpans(file: string, source: string): TextSpan[] | null {
  const spec = languageFor(file);
  if (!spec || spec.id === "yaml") return null;
  try {
    const { parser } = bundleFor(spec);
    const root = parser.parse(source, undefined, { bufferSize: Math.max(32 * 1024, source.length * 2 + 1024) }).rootNode;
    if (!isParseable(root, spec)) return null;
    return root.descendantsOfType(Object.keys(TEXT_NODES)).map((n) => ({
      start: n.startIndex, end: n.endIndex,
      kind: n.type === "string" && n.parent?.type === "expression_statement" && spec.id === "python" ? "comment" as const : TEXT_NODES[n.type]!,
    })).sort((a, b) => a.start - b.start || b.end - a.end);
  } catch {
    return null;
  }
}

/** Nearest ancestor of `node` whose type is a definition type (and that passes
 *  the spec's isDefNode test, when it has one), or null. */
function ascendToDef(node: SyntaxNode, spec: LanguageSpec): SyntaxNode | null {
  let cur: SyntaxNode | null = node.parent;
  while (cur) {
    if (spec.defNodeTypes.has(cur.type) && (!spec.isDefNode || spec.isDefNode(cur))) return cur;
    cur = cur.parent;
  }
  return null;
}

/** Collapse runs of consecutive, non-overlapping symbols sharing name, kind and
 *  enclosing definition (Elixir function clauses) into one symbol spanning the
 *  whole run. `symbols` must already be sorted by start byte; it is rewritten in
 *  place. A symbol nested inside the previous one (overlapping range) is never
 *  merged into it, nor is a same-named function of another module that merely
 *  follows it in source order (a nested module's last `new` and its parent's). */
function mergeAdjacentClauses(symbols: ParsedSymbol[], source: string, parentOf: (symbol: ParsedSymbol) => number): void {
  const out: ParsedSymbol[] = [];
  // Parent of each `out` entry, kept beside it: a merged entry is a new object.
  const outParents: number[] = [];
  for (const sym of symbols) {
    const prev = out[out.length - 1];
    const parent = parentOf(sym);
    if (prev && prev.name === sym.name && prev.kind === sym.kind && sym.startByte >= prev.endByte
      && outParents[out.length - 1] === parent) {
      const endByte = Math.max(prev.endByte, sym.endByte);
      const text = source.slice(prev.startByte, endByte);
      out[out.length - 1] = {
        ...prev,
        endByte,
        loc: text.split("\n").length,
        bodyText: text.slice(0, MAX_BODY_TEXT_CHARS),
      };
    } else {
      out.push(sym);
      outParents.push(parent);
    }
  }
  symbols.splice(0, symbols.length, ...out);
}

/** Looks up the index in `symbols` of the narrowest symbol whose [startByte, endByte) range
 *  holds a position; on equal spans the earlier symbol wins. -1 when nothing encloses it.
 *  Prepared once per file: a generated one has tens of thousands of symbols and of calls. */
function innermostSymbols(symbols: ParsedSymbol[]): (at: number) => number {
  const edges = [...new Set(symbols.flatMap((sym) => [sym.startByte, sym.endByte]))].sort((a, b) => a - b);
  /** The last edge at or before `at`, or -1. */
  const slotOf = (at: number): number => {
    let low = 0;
    let high = edges.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (edges[mid]! <= at) low = mid + 1; else high = mid;
    }
    return low - 1;
  };
  const owner = new Int32Array(edges.length).fill(-1);
  // The narrowest symbol takes its slots first; `next` skips what is taken.
  const next = Int32Array.from({ length: edges.length + 1 }, (_, i) => i);
  const free = (slot: number): number => {
    let root = slot;
    while (next[root] !== root) root = next[root]!;
    while (next[slot] !== root) { const after = next[slot]!; next[slot] = root; slot = after; }
    return root;
  };
  const span = (i: number): number => symbols[i]!.endByte - symbols[i]!.startByte;
  for (const i of symbols.map((_, index) => index).sort((a, b) => span(a) - span(b) || a - b)) {
    const end = slotOf(symbols[i]!.endByte);
    for (let slot = free(slotOf(symbols[i]!.startByte)); slot < end; slot = free(slot)) { owner[slot] = i; next[slot] = slot + 1; }
  }
  return (at) => { const slot = slotOf(at); return slot < 0 ? -1 : owner[slot]!; };
}

/** Map each call site to the innermost symbol whose byte-range contains it.
 *  The result is keyed by the symbol's INDEX in `parsed.symbols`, not its start
 *  byte: two distinct symbols can share a start byte (a synthetic whole-file root
 *  beside others starting at byte 0), so callers must look symbols up in the same
 *  array order. Each value maps callee name -> memberOnly, true iff every
 *  occurrence of that callee inside the symbol was a member call, so the indexer
 *  can resolve member calls conservatively. */
export function attributeCalls(parsed: ParsedFile): Map<number, Map<string, boolean>> {
  const innermost = innermostSymbols(parsed.symbols);
  const out = new Map<number, Map<string, boolean>>();
  for (const call of parsed.calls) {
    const bestIndex = innermost(call.atByte);
    const best = bestIndex >= 0 ? parsed.symbols[bestIndex] : undefined;
    if (best && best.name !== call.callee) {
      let m = out.get(bestIndex);
      if (!m) { m = new Map(); out.set(bestIndex, m); }
      const prev = m.get(call.callee);
      m.set(call.callee, prev === undefined ? call.member : prev && call.member);
    }
  }
  return out;
}

/** Map each call bound to an imported module — `ns.fn()` through a module-object
 *  binding, or `g()` through an aliased member import — to the innermost symbol
 *  containing it (same index identity as attributeCalls). A local bound to two
 *  different modules is ambiguous and dropped: never guess a binding. */
export function attributeQualifiedCalls(parsed: ParsedFile): Map<number, QualifiedCall[]> {
  const innermost = innermostSymbols(parsed.symbols);
  const unique = (entries: Array<[string, QualifiedCall]>): Map<string, QualifiedCall | null> => {
    const out = new Map<string, QualifiedCall | null>();
    for (const [local, target] of entries) {
      const prev = out.get(local);
      out.set(local, prev === undefined || (prev && prev.module === target.module && prev.callee === target.callee) ? target : null);
    }
    return out;
  };
  const modules = unique(parsed.bindings.filter((b) => b.imported === null).map((b) => [b.local, { callee: "", module: b.module }]));
  const aliases = unique(parsed.bindings.filter((b) => b.imported !== null).map((b) => [b.local, { callee: b.imported!, module: b.module }]));
  const out = new Map<number, QualifiedCall[]>();
  if (modules.size === 0 && aliases.size === 0) return out;
  for (const call of [...parsed.calls, ...(parsed.builtinMemberCalls ?? [])]) {
    let target: QualifiedCall | null = null;
    if (call.member && call.qualifier) {
      const binding = modules.get(call.qualifier);
      if (binding) target = { callee: call.callee, module: binding.module };
    } else if (!call.member) {
      target = aliases.get(call.callee) ?? null;
    }
    if (!target) continue;
    const bestIndex = innermost(call.atByte);
    if (bestIndex < 0) continue;
    const list = out.get(bestIndex) ?? [];
    if (!list.some((t) => t.callee === target!.callee && t.module === target!.module)) list.push(target);
    out.set(bestIndex, list);
  }
  return out;
}

/** Map static semantic relationships (extends/implements/trait use) to the
 * innermost enclosing declaration using the same stable symbol-index identity
 * as call attribution. */
export function attributeRelations(parsed: ParsedFile): Map<number, ParsedRelation[]> {
  const innermost = innermostSymbols(parsed.symbols);
  const out = new Map<number, ParsedRelation[]>();
  for (const relation of parsed.relations) {
    const bestIndex = innermost(relation.atByte);
    if (bestIndex < 0) continue;
    const list = out.get(bestIndex) ?? [];
    list.push(relation);
    out.set(bestIndex, list);
  }
  return out;
}
