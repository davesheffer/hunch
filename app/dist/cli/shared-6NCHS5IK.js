import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  isTestFile,
  languageFor,
  loadNativeTreeSitter
} from "./shared-TOJPP3YW.js";
import {
  isHumanConfirmed
} from "./shared-5TTIZPL7.js";
import {
  expandBraces,
  included,
  pathMatchesGlob,
  safeRepoScope,
  scopeCovers,
  toPosixTarget
} from "./shared-RMPEXU5T.js";

// src/extractors/parse.ts
var parserRuntime = () => loadNativeTreeSitter().Parser;
var cache = /* @__PURE__ */ new Map();
function bundleFor(spec) {
  let b = cache.get(spec.grammarKey);
  if (!b) {
    const Parser = parserRuntime();
    const parser = new Parser();
    const grammar = spec.loadGrammar();
    parser.setLanguage(grammar);
    const query = new Parser.Query(grammar, spec.query);
    const bindingQuery = spec.bindingQuery ? new Parser.Query(grammar, spec.bindingQuery) : null;
    b = { parser, query, bindingQuery };
    cache.set(spec.grammarKey, b);
  }
  return b;
}
var statelessMarkers = /* @__PURE__ */ new WeakMap();
function templatingMarkersFor(spec) {
  let markers = statelessMarkers.get(spec);
  if (!markers) {
    markers = (spec.templatingMarkers ?? []).map((re) => new RegExp(re.source, re.flags.replace(/[gy]/g, "")));
    statelessMarkers.set(spec, markers);
  }
  return markers;
}
var STR_QUOTES = /^['"`]|['"`]$/g;
var MAX_BODY_TEXT_CHARS = 4e3;
function parseSource(file, source, opts = {}) {
  const spec = languageFor(file);
  if (!spec) return null;
  const templated = (spec.alwaysTemplatedExtensions ?? []).some((ext2) => file.endsWith(ext2)) || templatingMarkersFor(spec).some((re) => re.test(source));
  const { parser, query, bindingQuery } = bundleFor(spec);
  let tree;
  try {
    tree = parser.parse(source, void 0, { bufferSize: Math.max(32 * 1024, source.length * 2 + 1024) });
  } catch (error) {
    if (opts.throwOnParseError) throw error;
    return null;
  }
  let parseable = isParseable(tree.rootNode, spec);
  let usingRecoveredTree = false;
  if (!parseable && spec.parseErrorRecovery) {
    const recoveredSource = spec.parseErrorRecovery(source);
    if (recoveredSource.length === source.length) {
      try {
        const recoveredTree = parser.parse(recoveredSource, void 0, { bufferSize: Math.max(32 * 1024, recoveredSource.length * 2 + 1024) });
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
  const symbols = [];
  const imports = [];
  const calls = [];
  const builtinMemberCalls = [];
  const relations = [];
  const bindings = [];
  let namespace = null;
  const originalText = (node) => usingRecoveredTree ? source.slice(node.startIndex, node.endIndex) : node.text;
  const pendingDefs = /* @__PURE__ */ new Map();
  const enclosingDef = /* @__PURE__ */ new WeakMap();
  for (const cap of query.captures(tree.rootNode)) {
    const cname = cap.name;
    const node = cap.node;
    if (cname.endsWith(".def")) {
      if (!pendingDefs.has(node.id)) pendingDefs.set(node.id, { kind: spec.defKindOf[cname], def: node });
    } else if (Object.hasOwn(spec.nameToDef, cname)) {
      const defNode = ascendToDef(node, spec);
      if (defNode) {
        const existing = pendingDefs.get(defNode.id);
        if (existing) existing.name = originalText(node);
        else pendingDefs.set(defNode.id, { kind: spec.defKindOf[spec.nameToDef[cname]], def: defNode, name: originalText(node) });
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
      const text = originalText(node);
      const object = node.parent?.childForFieldName("object") ?? node.parent?.childForFieldName("operand") ?? (spec.memberCallsViaBindingsOnly ? node.parent?.childForFieldName("left") : null);
      const qualifier = object?.type === "identifier" || object?.type === "package_identifier" || object?.type === "alias" ? originalText(object) : void 0;
      const call = { callee: text, atByte: node.startIndex, endByte: node.endIndex, member: true, qualifier };
      if (spec.memberCallsViaBindingsOnly) {
        if (qualifier) builtinMemberCalls.push(call);
      } else if (!spec.builtinMethods.has(text)) calls.push(call);
      else if (qualifier) builtinMemberCalls.push(call);
    } else if (spec.relationKindOf?.[cname]) {
      const relation = spec.relationKindOf[cname];
      relations.push({
        target: originalText(node),
        atByte: node.startIndex,
        endByte: node.endIndex,
        edgeType: relation.edgeType,
        label: relation.label
      });
    }
  }
  for (const match of bindingQuery?.matches(tree.rootNode) ?? []) {
    const text = (capture) => {
      const node = match.captures.find((c) => c.name === capture)?.node;
      return node ? originalText(node) : null;
    };
    const src = text("bind.src")?.replace(STR_QUOTES, "");
    if (!src) continue;
    const imported = text("bind.name");
    if (imported) {
      const local = text("bind.local") ?? imported;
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
    const symbol = {
      name: symbolName,
      kind,
      startByte: def.startIndex,
      endByte: def.endIndex,
      loc,
      bodyText: originalText(def).slice(0, MAX_BODY_TEXT_CHARS)
    };
    if (spec.mergeAdjacentClauses) enclosingDef.set(symbol, ascendToDef(def, spec)?.id ?? -1);
    symbols.push(symbol);
  }
  if (templated && spec.fallbackDefName && !symbols.some((s) => s.kind === "file")) {
    symbols.push({
      name: spec.fallbackDefName(file),
      kind: "file",
      startByte: 0,
      endByte: source.length,
      loc: source.split("\n").length,
      bodyText: source.slice(0, MAX_BODY_TEXT_CHARS)
    });
  }
  symbols.sort((a, b) => a.startByte - b.startByte);
  if (spec.mergeAdjacentClauses) mergeAdjacentClauses(symbols, source, (symbol) => enclosingDef.get(symbol) ?? -1);
  return { symbols, imports, calls, builtinMemberCalls, relations, bindings, namespace, parseable: templated || parseable };
}
function isParseable(root, spec) {
  if (!root.hasError) return true;
  const scopes = spec.toleratedErrorScopes ?? [];
  if (scopes.length === 0) return false;
  let ok = true;
  const visit = (node) => {
    if (!ok) return;
    if (node.type === "ERROR" || node.isMissing) {
      if (!inToleratedScope(node, scopes)) ok = false;
      return;
    }
    for (let i = 0; i < node.childCount; i++) visit(node.child(i));
  };
  visit(root);
  return ok;
}
function inToleratedScope(node, scopes) {
  for (let ancestor = node; ancestor; ancestor = ancestor.parent) {
    for (const scope of scopes) {
      if (ancestor.type === scope.node && ancestor.parent?.type === scope.parentIs && (!scope.textPattern || ancestor.text.search(scope.textPattern) !== -1)) return true;
    }
  }
  return false;
}
var TEXT_NODES = {
  comment: "comment",
  string: "text",
  template_string: "text",
  jsx_text: "text",
  raw_string_literal: "text",
  interpreted_string_literal: "text",
  encapsed_string: "text",
  heredoc: "text",
  nowdoc: "text",
  sigil: "text",
  template_substitution: "code",
  interpolation: "code"
};
function textSpans(file, source) {
  const spec = languageFor(file);
  if (!spec || spec.id === "yaml") return null;
  try {
    const { parser } = bundleFor(spec);
    const root = parser.parse(source, void 0, { bufferSize: Math.max(32 * 1024, source.length * 2 + 1024) }).rootNode;
    if (!isParseable(root, spec)) return null;
    return root.descendantsOfType(Object.keys(TEXT_NODES)).map((n) => ({
      start: n.startIndex,
      end: n.endIndex,
      kind: n.type === "string" && n.parent?.type === "expression_statement" && spec.id === "python" ? "comment" : TEXT_NODES[n.type]
    })).sort((a, b) => a.start - b.start || b.end - a.end);
  } catch {
    return null;
  }
}
function ascendToDef(node, spec) {
  let cur = node.parent;
  while (cur) {
    if (spec.defNodeTypes.has(cur.type) && (!spec.isDefNode || spec.isDefNode(cur))) return cur;
    cur = cur.parent;
  }
  return null;
}
function mergeAdjacentClauses(symbols, source, parentOf) {
  const out = [];
  const outParents = [];
  for (const sym of symbols) {
    const prev = out[out.length - 1];
    const parent = parentOf(sym);
    if (prev && prev.name === sym.name && prev.kind === sym.kind && sym.startByte >= prev.endByte && outParents[out.length - 1] === parent) {
      const endByte = Math.max(prev.endByte, sym.endByte);
      const text = source.slice(prev.startByte, endByte);
      out[out.length - 1] = {
        ...prev,
        endByte,
        loc: text.split("\n").length,
        bodyText: text.slice(0, MAX_BODY_TEXT_CHARS)
      };
    } else {
      out.push(sym);
      outParents.push(parent);
    }
  }
  symbols.splice(0, symbols.length, ...out);
}
function innermostSymbols(symbols) {
  const edges = [...new Set(symbols.flatMap((sym) => [sym.startByte, sym.endByte]))].sort((a, b) => a - b);
  const slotOf = (at) => {
    let low = 0;
    let high = edges.length;
    while (low < high) {
      const mid = low + high >> 1;
      if (edges[mid] <= at) low = mid + 1;
      else high = mid;
    }
    return low - 1;
  };
  const owner = new Int32Array(edges.length).fill(-1);
  const next = Int32Array.from({ length: edges.length + 1 }, (_, i) => i);
  const free = (slot) => {
    let root = slot;
    while (next[root] !== root) root = next[root];
    while (next[slot] !== root) {
      const after = next[slot];
      next[slot] = root;
      slot = after;
    }
    return root;
  };
  const span = (i) => symbols[i].endByte - symbols[i].startByte;
  for (const i of symbols.map((_, index2) => index2).sort((a, b) => span(a) - span(b) || a - b)) {
    const end = slotOf(symbols[i].endByte);
    for (let slot = free(slotOf(symbols[i].startByte)); slot < end; slot = free(slot)) {
      owner[slot] = i;
      next[slot] = slot + 1;
    }
  }
  return (at) => {
    const slot = slotOf(at);
    return slot < 0 ? -1 : owner[slot];
  };
}
function attributeCalls(parsed) {
  const innermost = innermostSymbols(parsed.symbols);
  const out = /* @__PURE__ */ new Map();
  for (const call of parsed.calls) {
    const bestIndex = innermost(call.atByte);
    const best = bestIndex >= 0 ? parsed.symbols[bestIndex] : void 0;
    if (best && best.name !== call.callee) {
      let m = out.get(bestIndex);
      if (!m) {
        m = /* @__PURE__ */ new Map();
        out.set(bestIndex, m);
      }
      const prev = m.get(call.callee);
      m.set(call.callee, prev === void 0 ? call.member : prev && call.member);
    }
  }
  return out;
}
function attributeQualifiedCalls(parsed) {
  const innermost = innermostSymbols(parsed.symbols);
  const unique = (entries) => {
    const out2 = /* @__PURE__ */ new Map();
    for (const [local, target] of entries) {
      const prev = out2.get(local);
      out2.set(local, prev === void 0 || prev && prev.module === target.module && prev.callee === target.callee ? target : null);
    }
    return out2;
  };
  const modules = unique(parsed.bindings.filter((b) => b.imported === null).map((b) => [b.local, { callee: "", module: b.module }]));
  const aliases = unique(parsed.bindings.filter((b) => b.imported !== null).map((b) => [b.local, { callee: b.imported, module: b.module }]));
  const out = /* @__PURE__ */ new Map();
  if (modules.size === 0 && aliases.size === 0) return out;
  for (const call of [...parsed.calls, ...parsed.builtinMemberCalls ?? []]) {
    let target = null;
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
    if (!list.some((t) => t.callee === target.callee && t.module === target.module)) list.push(target);
    out.set(bestIndex, list);
  }
  return out;
}
function attributeRelations(parsed) {
  const innermost = innermostSymbols(parsed.symbols);
  const out = /* @__PURE__ */ new Map();
  for (const relation of parsed.relations) {
    const bestIndex = innermost(relation.atByte);
    if (bestIndex < 0) continue;
    const list = out.get(bestIndex) ?? [];
    list.push(relation);
    out.set(bestIndex, list);
  }
  return out;
}

// src/core/codeView.ts
var PROSE = /\.(?:md|mdx|markdown|txt|rst|adoc)$/i;
var isProse = (file) => PROSE.test(file);
var namesProse = (glob) => /\.(?:md|mdx|markdown|txt|rst|adoc)\b/i.test(glob) || /(?:^|\/)(?:docs?|documentation|wiki|adrs?)\//i.test(glob);
var HASH = /(?:\.(?:py|pyi|rb|sh|bash|zsh|ya?ml|toml|tf|tofu|hcl|pl|r|exs?|conf|ini|cfg|properties|dockerfile|service|timer|socket|cron|mk)|(?:^|\/)(?:Dockerfile|Containerfile|Makefile|Justfile|crontab|\.env)[^/]*)$/i;
var HCL = /\.(?:tf|tofu|hcl)$/i;
var TEMPLATE = /\.(?:j2|tpl|tmpl|template)$/i;
var DASH = /\.(?:sql|lua|hs)$/i;
var SCANNED = /\.(?:java|c|h|cc|cpp|hpp|cs|kt|kts|swift|scala|dart)$/i;
function lineCode(line, file = "") {
  if (HASH.test(file.replace(TEMPLATE, ""))) {
    if (HCL.test(file)) line = line.replace(/\/\*.*?\*\//g, "");
    if (/^\s*#/.test(line) || HCL.test(file) && /^\s*\/\//.test(line)) return "";
    const at = line.search(/\s#\s/);
    return at >= 0 && balanced(line.slice(0, at)) ? line.slice(0, at) : line;
  }
  const l = line.replace(/\/\*.*?\*\//g, "").replace(/<!--.*?-->/g, "").replace(/^\s*\*\//, "");
  if (/^\s*(?:\/\/|\/\*|\*(?:\s|$))/.test(l)) return "";
  if (DASH.test(file)) {
    const at = l.search(/(?:^|\s)--/);
    if (at >= 0 && balanced(l.slice(0, at))) return l.slice(0, at);
  }
  return l.replace(/\s+\/\/.*$/, "");
}
var balanced = (s) => (s.match(/"/g)?.length ?? 0) % 2 === 0 && (s.match(/'/g)?.length ?? 0) % 2 === 0;
var blank = (s) => s.replace(/[^\n]/g, " ");
var lines = (s) => s.split(/\r?\n/).map((l) => l.trimEnd());
function codeView(file, source) {
  if (isProse(file)) {
    const all = lines(source);
    return { code: all, text: all };
  }
  const spans = SCANNED.test(file) ? scanComments(source) : textSpans(file, source);
  if (!spans) {
    const each = lines(source).map((l) => lineCode(l, file));
    return { code: each, text: each };
  }
  let code2 = source, text = source;
  const put = (s, at, by) => s.slice(0, at) + by + s.slice(at + by.length);
  for (const { start, end, kind } of spans) {
    const was = source.slice(start, end);
    if (kind === "comment") {
      code2 = put(code2, start, blank(was));
      text = put(text, start, blank(was));
    } else if (kind === "code") code2 = put(code2, start, was);
    else if (was.length > 1) {
      const inner = was.slice(1, -1);
      const edge = (c) => c === "`" ? '"' : c;
      code2 = put(code2, start, was.includes("\n") ? blank(was) : edge(was[0]) + inner.replace(/["'`]/g, " ") + edge(was.at(-1)));
    }
  }
  return { code: lines(code2), text: lines(text) };
}
function scanComments(source) {
  if (/"""|@"|R"/.test(source)) return null;
  const out = [];
  const token2 = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
  for (let m = token2.exec(source); m; m = token2.exec(source)) {
    if (m[0].startsWith("/")) out.push({ start: m.index, end: m.index + m[0].length, kind: "comment" });
  }
  return out;
}

// src/core/changeContent.ts
var OWN_STATE = /(?:^|\/)\.hunch(?:-cache)?\//;
var toggles = (l) => count(l, "/*") !== count(l, "*/") || count(l, "<!--") !== count(l, "-->") || count(l, "`") % 2 === 1 || count(l, '"""') % 2 === 1 || count(l, "'''") % 2 === 1;
var count = (s, part) => {
  let n = 0;
  for (let i = s.indexOf(part); i >= 0; i = s.indexOf(part, i + part.length)) n++;
  return n;
};
var IMPORT = /(?<![\w$.])(?:(?:import|require)\s*\(\s*|(?:import|from|require)\s*)(["'])([^"'\n]+)\1/g;
var LINE_IMPORT = /(?:^\s*import\b[^'"]*|^\s*export\b[^'"]*\bfrom\s*|^\s*\}?\s*from\s+|\b(?:require|import)\(\s*)['"]([^'"]+)['"]/;
var patterns = /* @__PURE__ */ new Map();
function pattern(p) {
  let re = patterns.get(p);
  if (re === void 0) {
    try {
      re = new RegExp(p);
    } catch {
      re = null;
    }
    patterns.set(p, re);
  }
  return re;
}
var wholeWord = (s) => pattern(`\\b${escape(s)}\\b`);
var escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var squash = (l) => l.replace(/\s+/g, "");
var satisfies = (spec, dep) => spec === dep || spec.startsWith(`${dep}/`);
function annotated(lines2) {
  const out = [];
  lines2.forEach((l, i) => {
    if (/^[\s+]*except\b[^#]*:\s*$/.test(l) && lines2[i + 1]?.trim()) out.push(`${l.trimEnd()} ${lines2[i + 1].trim()}`);
    if (/^[\s+]*@[A-Za-z][\w.]*(?:\([^()]*\))?\s*$/.test(l) && lines2[i + 1]?.trim()) out.push(`${l.trimEnd()} ${lines2[i + 1].trim()}`);
  });
  return out;
}
var DIRECTIVE = /@ts-|go:build|\+build|go:generate|eslint-|type\s*:?(?:\\s\*?|\s)*:?(?:\\s\*?|\s)*ignore|\bnoqa\b|\bnolint\b|\bnosec\b|NOSONAR|pylint|rubocop|phpstan-|psalm-|phpcs|noinspection|prettier-ignore|stylelint-|(?:istanbul|c8|v8) ignore|pragma:? no/i;
function breaks(f, view, alone, used = false, raw) {
  const out = [];
  if (used) {
    const at = view.code.findIndex((l) => /^\s*#\[cfg\(test\)\]/.test(l));
    if (at >= 0) view = { code: view.code.slice(0, at), text: view.text.slice(0, at) };
  }
  if (f.deps.length) {
    const specs2 = alone ? view.code.flatMap((l) => LINE_IMPORT.exec(l)?.[1] ?? []) : [...view.code.join("\n").matchAll(IMPORT)].map((m) => m[2]);
    for (const spec of specs2) if (f.deps.some((d) => satisfies(spec, d))) out.push({ tier: "dep", key: `d ${spec}`, evidence: `+import ${spec}` });
  }
  for (const s of f.symbols) {
    const re = used ? pattern(/^[a-z]+$/.test(s) ? `(?<![\\w$.])${s}\\s*\\(` : `(?<![\\w$])${escape(s)}(?![\\w$])`) : wholeWord(s);
    for (const l of used ? view.code.map(usedCode) : view.code) if (re.test(l)) out.push({ tier: "symbol", key: `s ${s} ${squash(l)}`, evidence: `+${s}` });
  }
  for (const p of f.patterns) {
    const re = pattern(p);
    const lines2 = raw && DIRECTIVE.test(p) ? raw : used ? [...view.text, ...annotated(view.text)] : view.text;
    if (re) {
      for (const l of lines2) if (re.test(l)) out.push({ tier: "pattern", key: `p ${p} ${squash(l)}`, line: squash(l), raw: l, evidence: `/${p}/ matched: ${l.trim().slice(0, 80)}` });
    }
  }
  return out;
}
var usedCode = (l) => l.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""').replace(/>[^<>{}=;()]*</g, "><").replace(/^\s*\w+(?:[ ,]+[\w']+){2,}[.!?]?\s*$/, "");
function mayBreak(f, lines2, file) {
  const deps = f.deps.length ? pattern(`["'\`](?:${f.deps.map(escape).join("|")})(?:/[^"'\`]*)?["'\`]`) : null;
  const words = f.symbols.map(wholeWord);
  const pats = f.patterns.map(pattern);
  return (pats.length ? [...lines2, ...annotated(lines2)] : lines2).some((l) => deps?.test(l) || words.some((re) => re.test(l)) || pats.some((re) => re && (re.test(l) || re.test(lineCode(l, file)) || re.test(l.trimEnd()))));
}
function without(a, b) {
  if (!a.length || !b.length) return a;
  const n = /* @__PURE__ */ new Map();
  for (const { key } of b) n.set(key, (n.get(key) ?? 0) + 1);
  return a.filter(({ key }) => {
    const left = n.get(key) ?? 0;
    if (left) n.set(key, left - 1);
    return !left;
  });
}
function judgesProse(f, scope) {
  return included(scope).some((g) => expandBraces(g).some(namesProse)) || !f.deps.length && !f.symbols.length && !f.patterns.some((p) => /[\w$](?:\\s[*+?]?|\\b)*\\\(/.test(p));
}
var ChangeContent = class {
  constructor(changes, texts) {
    this.changes = changes;
    this.texts = texts;
  }
  changes;
  texts;
  views = /* @__PURE__ */ new Map();
  /** The files of this change that break the rule, with what breaks it, and the covered files
   *  nobody could judge. `scope` empty: the rule covers every file. `used`: an identifier counts
   *  only where code uses it, not inside a string or the text of a page. */
  judge(f, scope, files, used = false, excused) {
    const prose = judgesProse(f, scope);
    const covers = (file) => !OWN_STATE.test(file) && (prose || !isProse(file)) && (!scope.length || scopeCovers(file, scope));
    const moved = (c) => !!c.copied || !!c.from && !covers(c.from);
    const suspects = [];
    for (const file of files) {
      const c = this.changes.get(file);
      if (!c || !covers(file)) continue;
      if (mayBreak(f, c.added, file) || this.texts && (c.hidden || moved(c) || c.added.some(toggles) || c.removed.some(toggles))) suspects.push(c);
    }
    if (!suspects.length) return { broken: [], unseen: [] };
    const after = this.texts?.after(suspects.map((c) => c.file));
    const near = suspects.filter((c) => !moved(c));
    const before = this.texts?.before(near.map((c) => c.from ?? c.file));
    const unseen = [];
    let gained = suspects.flatMap((c) => {
      const now = after?.get(c.file);
      if (c.hidden) {
        if (now === null) unseen.push(c.file);
        if (!now || now.slice(0, 8e3).includes("\0")) return [];
      }
      const was = moved(c) ? "" : before?.get(c.from ?? c.file);
      return [{ file: c.file, items: this.gain(f, c, was, now, false, used).filter((i) => !i.raw || !excused?.(i.raw)) }];
    }).filter((g) => g.items.length);
    if (gained.length) {
      const left = [...this.changes.values()].filter((c) => !c.copied && covers(c.from ?? c.file) && mayBreak(f, c.removed, c.file));
      const were = left.length ? this.texts?.before(left.map((c) => c.from ?? c.file)) : void 0;
      const are = left.length ? this.texts?.after(left.map((c) => c.file)) : void 0;
      let lost = left.flatMap((c) => this.gain(f, { ...c, added: c.removed, removed: c.added }, covers(c.file) ? are?.get(c.file) : "", were?.get(c.from ?? c.file), true, used));
      gained = gained.map(({ file, items }) => {
        const rest = without(items, lost);
        lost = without(lost, items);
        return { file, items: rest };
      }).filter((g) => g.items.length);
    }
    return { broken: gained.map(({ file, items }) => ({ file, match: strongest(items) })), unseen };
  }
  /** What `now` breaks that `was` did not. */
  gain(f, c, was, now, reversed = false, used = false) {
    if (typeof was === "string" && typeof now === "string") {
      const items = (text, side2) => mayBreak(f, text.split(/\r?\n/), c.file) ? breaks(f, this.view(c.file, text, side2), false, used, text.split(/\r?\n/)) : [];
      const [here, there] = reversed ? ["was", "now"] : ["now", "was"];
      const found2 = items(now, here);
      if (!found2.length) return found2;
      const old = items(was, there);
      if (!old.length) return found2;
      return [...without(found2, old), ...this.copies(found2, old, () => [this.view(c.file, now, here).text, this.view(c.file, was, there).text])];
    }
    const alone = (lines2) => {
      const code2 = isProse(c.file) ? lines2 : lines2.map((l) => lineCode(l, c.file));
      return breaks(f, { code: code2, text: code2 }, true, used, lines2);
    };
    const found = alone(c.added);
    return found.length ? without(found, alone(c.removed)) : found;
  }
  /** A pattern tied to a line's start (`^import`) stops matching a line that got indented, which
   *  would then excuse a new copy of it. So a line there are now more of is new, whatever matched. */
  copies(found, old, texts) {
    const by = (items) => {
      const m = /* @__PURE__ */ new Map();
      for (const i of items) if (i.tier === "pattern") m.set(i.key, [...m.get(i.key) ?? [], i]);
      return m;
    };
    const was = by(old), both = [...by(found)].filter(([key]) => was.has(key));
    if (!both.length) return [];
    const [now, before] = texts().map((lines2) => {
      const n = /* @__PURE__ */ new Map();
      for (const l of lines2) {
        const k = squash(l);
        n.set(k, (n.get(k) ?? 0) + 1);
      }
      return n;
    });
    return both.flatMap(([key, items]) => {
      const more = Math.min(items.length, (now.get(items[0].line) ?? 0) - (before.get(items[0].line) ?? 0));
      return items.slice(0, Math.max(0, more - Math.max(0, items.length - was.get(key).length)));
    });
  }
  view(file, text, side2) {
    const key = `${side2} ${file}`;
    let v = this.views.get(key);
    if (!v) this.views.set(key, v = codeView(file, text));
    return v;
  }
};
var TIERS = ["dep", "symbol", "pattern"];
function strongest(items) {
  const tier = TIERS.find((t) => items.some((i) => i.tier === t));
  const evidence = [...new Set(items.filter((i) => i.tier === tier).map((i) => i.evidence))];
  return { tier, evidence: tier === "pattern" ? evidence.slice(0, 1) : evidence };
}
function strongestMatch(broken) {
  const tier = TIERS.find((t) => broken.some((b) => b.match.tier === t));
  return { tier, evidence: [...new Set(broken.filter((b) => b.match.tier === tier).flatMap((b) => b.match.evidence))] };
}
function editContent(file, edit) {
  return editsContent([{ file, change: Array.isArray(edit) ? { added: edit } : edit }]);
}
function editsContent(edits) {
  const known = new Map(edits.map(({ file, change: e }) => [file, e]));
  const from = new Map(edits.flatMap(({ file, change: e }) => e.from ? [[e.from, file]] : []));
  const whole2 = edits.some(({ change: e }) => typeof e.before === "string" && typeof e.after === "string");
  const text = (which) => (files) => new Map(files.map((f) => [f, (known.get(f) ?? known.get(from.get(f) ?? ""))?.[which] ?? null]));
  return new ChangeContent(
    new Map(edits.map(({ file, change: e }) => [file, { file, ...e.from ? { from: e.from } : {}, added: e.added, removed: e.removed ?? [] }])),
    whole2 ? { before: text("before"), after: text("after") } : void 0
  );
}

// src/core/codeFacts.ts
var IGNORES = /(?:^|\/)\.\w+ignore$/i;
var LOCK = /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|deno\.lock|poetry\.lock|pdm\.lock|uv\.lock|pipfile\.lock|go\.sum|composer\.lock|gemfile\.lock|cargo\.lock|mix\.lock|pubspec\.lock|podfile\.lock|package\.resolved|packages\.lock\.json|gradle\.lockfile|\.terraform\.lock\.hcl|chart\.lock|flake\.lock)$/i;
var FOREIGN = /(?:^|\/)(?:node_modules|vendor|third_party|dist|\.git|\.hunch|\.hunch-cache|__snapshots__)\/|\.(?:min\.js|map|snap|svg|csv|ipynb|patch|diff)$/i;
var PACKAGES_TXT = /(?:^|\/)(?:(?:requirements|constraints)(?![\w.-]*lock)[\w.-]*\.(?:txt|in)|requirements\/[\w.-]+\.(?:txt|in)|cmakelists\.txt)$/i;
var BY_KIND = /\.(?:ipynb|mdx)$/i;
var saysNothing = (file) => isProse(file) && !PACKAGES_TXT.test(file) && !BY_KIND.test(file) || LOCK.test(file) || FOREIGN.test(file) && !BY_KIND.test(file) || IGNORES.test(file);
var LOCK_OF = { "package-lock.json": "npm", "npm-shrinkwrap.json": "npm", "yarn.lock": "yarn", "pnpm-lock.yaml": "pnpm", "bun.lock": "bun", "bun.lockb": "bun" };
var lockOf = (file) => FOREIGN.test(file) ? void 0 : LOCK_OF[base(file)];
var ext = (f) => (/\.([A-Za-z0-9]+)$/.exec(f)?.[1] ?? "").toLowerCase();
var base = (f) => f.slice(f.lastIndexOf("/") + 1).toLowerCase();
var JS = /* @__PURE__ */ new Set(["js", "jsx", "ts", "tsx", "mjs", "cjs", "mts", "cts", "vue", "svelte", "astro"]);
var JVM = /* @__PURE__ */ new Set(["java", "kt", "kts", "scala", "groovy", "gradle", "sc"]);
var isYaml = (f) => /\.(?:ya?ml|tpl)$/i.test(f);
var isDockerfile = (f) => /(?:^|\/|\.)(?:dockerfile|containerfile)(?:\.[\w.-]+)?$/i.test(f);
var isShell = (f) => /\.(?:sh|bash|zsh|ps1)$|(?:^|\/)(?:makefile|justfile|procfile|taskfile\.ya?ml)$|\.mk$/i.test(f);
var CODE_HINT = /\b(?:import|require|require_once|from|use|using|extern|include|library|alias|new|load|script)\b|\blibs\.\w|\\\w|["'`]|=\s*:\w|^#!/;
var mayHoldFacts = (file, lines2) => readable(file) && lines2.some((l) => l.trim() && (!CODE_FILE.has(ext(file)) || CODE_HINT.test(l)));
var readable = (file) => !saysNothing(file) || !!lockOf(file);
var CODE_FILE = /* @__PURE__ */ new Set([...JS, ...JVM, "py", "pyi", "go", "rb", "rs", "php", "cs", "fs", "vb", "swift", "dart", "ex", "exs", "c", "h", "cc", "cpp", "hpp", "m", "r", "jl", "lua", "pl", "css", "scss", "html", "sql"]);
var isSource = (file) => CODE_FILE.has(ext(file)) && !/^(?:setup|conanfile)\.py$|^build\.gradle|^settings\.gradle|^mix\.exs$|^package\.swift$/.test(base(file));
function factsIn(file, text, part = false) {
  const lock = lockOf(file);
  if (lock) return text && !part ? [{ kind: "packagemanager", name: lock }] : [];
  if (!text || saysNothing(file)) return [];
  const out = [];
  const name = base(file), e = ext(file);
  if (!part) out.push({ kind: "file", name: file.toLowerCase() });
  if (e === "ipynb") {
    notebook(text, part, out);
    return out;
  }
  if (BY_KIND.test(file)) return out;
  if (name === "package.json" || name === "deno.json" || name === "deno.jsonc") {
    fromPackageJson(text, part, out);
    return out;
  }
  if (name === "composer.json") {
    for (const m of text.matchAll(/"([a-z0-9_.-]+\/[a-z0-9_.-]+)"\s*:\s*"[^"]*\d|"([a-z0-9_.-]+\/[a-z0-9_.-]+)"\s*:\s*"(?:\*|dev-[^"]*)"/gi)) out.push({ kind: "composer", name: m[1] ?? m[2] });
    return out;
  }
  if (name.startsWith(".lintstagedrc")) {
    for (const m of text.replace(/(["'])[^"'\n]*\1\s*:/g, "").matchAll(/["']([^"'\n]+)["']/g)) commandFacts(m[1], out);
    return out;
  }
  if (e === "json" || e === "jsonc") {
    if (name === "manifest.json" || name === "angular.json") for (const m of text.matchAll(/"([^"\s]+\.(?:js|css|mjs))"/g)) shipped(m[1], out);
    return out;
  }
  const lines2 = CODE_FILE.has(e) && !part ? codeView(file, text).code : text.split(/\r?\n/).map((l) => lineCode(l, file));
  if (!manifest(file, name, e, lines2, text, out)) {
    if (isDockerfile(file)) dockerfile(lines2, out);
    else if (isYaml(file)) yaml(file, lines2, out);
    else if (e === "tf" || e === "hcl" || e === "tofu") terraform(lines2, out);
    else if (isShell(file)) for (const l of joined(lines2)) commandFacts(l.replace(/^\t?[@-]*|^\w+:\s+(?=\S)/, ""), out);
    else code(e, lines2, out);
  }
  const by = /^#!\s*\/usr\/bin\/env\s+(?:-S\s+)?(.+)/.exec(text);
  if (by) commandFacts(by[1], out);
  if (CODE_FILE.has(e)) {
    for (const l of lines2) for (const m of l.matchAll(CALLED)) if (!/^(?:www|docs?|blog|help|support|status|community|developers?|learn|forum|cdn|raw)\./.test(m[1])) out.push({ kind: "host", name: m[1].toLowerCase() });
  }
  return out;
}
function notebook(text, part, out) {
  let lines2 = text.split(/\r?\n/), language = "python";
  if (part) lines2 = lines2.filter((l) => !/^\s*(?:"|[{}[\]])/.test(l));
  else {
    try {
      const nb = JSON.parse(text);
      language = nb.metadata?.language_info?.name ?? nb.metadata?.kernelspec?.language ?? language;
      lines2 = (nb.cells ?? []).filter((c) => c.cell_type === "code").flatMap((c) => [c.source ?? []].flat().join("").split("\n"));
    } catch {
      return;
    }
  }
  for (const l of lines2) {
    const run = /^\s*[!%]\s*(\w.*)/.exec(l);
    if (run) commandFacts(run[1], out);
  }
  const e = { python: "py", r: "r", julia: "jl" }[language.toLowerCase()];
  if (e) code(e, lines2.map((l) => lineCode(l, `cell.${e}`)), out);
}
var CALLED = /https?:\/\/((?:[\w-]+\.)+[a-z]{2,}\.[a-z]{2,}|(?:[\w-]+\.){2,}[a-z]{2,})(?=[/"'`:?]|$)/gi;
var joined = (lines2) => lines2.join("\n").replace(/\\\n\s*/g, " ").split("\n");
function fromPackageJson(text, part, out) {
  const dep = (n) => {
    if (n) out.push({ kind: "npm", name: n });
  };
  let pkg = null;
  if (!part) {
    try {
      pkg = JSON.parse(text);
    } catch {
    }
  }
  if (pkg && typeof pkg === "object") {
    for (const s of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies", "imports"]) for (const [n, v] of Object.entries(pkg[s] ?? {})) {
      dep(n);
      const alias = typeof v === "string" ? /^(?:npm|jsr):(@?[^@]+)/.exec(v) : null;
      if (alias) dep(alias[1]);
    }
    for (const v of Object.values(pkg.scripts ?? {})) if (typeof v === "string") commandFacts(v, out);
    const staged = pkg["lint-staged"];
    if (staged && typeof staged === "object") {
      for (const v of Object.values(staged).flat()) if (typeof v === "string") commandFacts(v, out);
    }
    if (typeof pkg.packageManager === "string") out.push({ kind: "packagemanager", name: pkg.packageManager.split("@")[0] });
    return;
  }
  for (const l of text.split(/\r?\n/)) {
    const m = /^\s*"([^"]+)"\s*:\s*"([^"]*)"/.exec(l);
    if (!m) continue;
    if (m[1] === "packageManager") out.push({ kind: "packagemanager", name: m[2].split("@")[0] });
    else if (/^(?:[\^~<>=*]|\d+[.\d]*(?:[-+]\S*)?$|npm:|workspace:|catalog:|latest$|file:|github:|git\+)/.test(m[2]) && m[1] !== "version" && m[1] !== "node") dep(m[1]);
    else if (/^(?:pre|post)?(?:test|build|start|dev|lint|format|check|watch|serve|e2e|release|deploy|typecheck|bench)(?::[\w:-]+)?$/.test(m[1])) commandFacts(m[2], out);
  }
}
function manifest(file, name, e, lines2, text, out) {
  const each = (kind, re) => {
    for (const l of lines2) for (const m of l.matchAll(re)) out.push({ kind, name: m[1] });
    return true;
  };
  if (name === "cmakelists.txt" || e === "cmake") return each("c", /^\s*(?:find_package|FetchContent_Declare)\s*\(\s*([A-Za-z][\w-]*)/gi);
  if (PACKAGES_TXT.test(file)) return each("pypi", /^\s*([A-Za-z][\w.-]*)(?=\s*(?:\[|[=<>!~;@]|$))/g);
  if (name === "pyproject.toml" || name === "pipfile" || name === "setup.cfg") {
    let section = "";
    for (const l of lines2) {
      const s = /^\s*\[+\s*([^\]]+?)\s*\]+\s*$/.exec(l);
      if (s) {
        section = s[1];
        const tool = /^tool\.([\w-]+)/.exec(section);
        if (tool) out.push({ kind: "cmd", name: tool[1] });
        continue;
      }
      const listed2 = /^\s*(?:[\w-]+\s*=\s*\[\s*)?["']([A-Za-z][\w.-]*)\s*(?:\[[^\]]*\])?\s*(?:[=<>!~;@][^"']*)?["']\s*[,\]]/.exec(l);
      if (listed2 && !/^(?:tool\.(?!uv|poetry|pdm|hatch)|build-system)/.test(section)) for (const m of l.matchAll(/["']([A-Za-z][\w.-]*)\s*(?:\[[^\]]*\])?\s*(?:[=<>!~;@][^"']*)?["']/g)) out.push({ kind: "pypi", name: m[1] });
      const keyed = /^\s*["']?([A-Za-z][\w.-]*)["']?\s*=\s*(?:["'][\^~=<>*\d]|\{.*\b(?:version|git|path|extras)\b)/.exec(l);
      if (keyed && !/^(?:version|python|python_version|requires-python|python_full_version|line-length|target-version)$/.test(keyed[1]) && (!section || /dependencies|packages$/i.test(section))) out.push({ kind: "pypi", name: keyed[1] });
      const backend = /^\s*build-backend\s*=\s*["']([\w.]+)/.exec(l);
      if (backend) out.push({ kind: "pypi", name: backend[1] }, .../^\w+\.core\b/.test(backend[1]) ? [{ kind: "pypi", name: `${backend[1].split(".")[0]}-core` }] : []);
    }
    return true;
  }
  if (name === "environment.yml" || name === "environment.yaml") return each("pypi", /^\s*-\s*([A-Za-z][\w.-]*)(?=\s*(?:[=<>]|$))/g);
  if (name === "go.mod") {
    for (const l of text.split(/\r?\n/)) {
      const m = /^\s*(?:require\s+)?([\w.-]+\.[\w-]+\/\S+)\s+v\d/.exec(l);
      if (m && !/\/\/ indirect\b/.test(l)) out.push({ kind: "go", name: m[1] });
    }
    return true;
  }
  if (name === "gemfile" || name === "gems.rb" || e === "gemspec") return each("gem", /^\s*(?:gem|\w+\.add_(?:\w+_)?dependency)\s*\(?\s*["']([\w-]+)["']/g);
  if (name === "cargo.toml") {
    let deps = true;
    for (const l of lines2) {
      const s = /^\s*\[([^\]]+)\]/.exec(l);
      if (s) {
        deps = /dependencies/.test(s[1]);
        const own = /dependencies\.([\w-]+)$/.exec(s[1]);
        if (own) out.push({ kind: "crate", name: own[1] });
        continue;
      }
      const m = deps ? /^\s*([A-Za-z][\w-]*)(?:\.workspace)?\s*=\s*(?:["'][\^~=<>*\d]|\{|true)/.exec(l) : null;
      if (m && !/^(?:version|edition|rust-version|resolver)$/.test(m[1])) out.push({ kind: "crate", name: m[1] });
      if (deps) for (const f of /\bfeatures\s*=\s*\[([^\]]*)\]/.exec(l)?.[1]?.matchAll(/["']([a-z]\w*(?:-\w+)+)["']/g) ?? []) out.push({ kind: "crate", name: f[1].replace(/-(?:vendored|alpn)$/, "") });
      const renamed = deps ? /\bpackage\s*=\s*["']([\w-]+)["']/.exec(l) : null;
      if (renamed) out.push({ kind: "crate", name: renamed[1] });
    }
    return true;
  }
  if (name === "pom.xml") {
    const brought = text.replace(/<!--[\s\S]*?-->/g, "").replace(/<exclusions>[\s\S]*?<\/exclusions>/g, "");
    for (const m of brought.matchAll(/<groupId>\s*([^<\s]+)\s*<\/groupId>\s*<artifactId>\s*([^<\s]+)/g)) out.push({ kind: "maven", name: `${m[1]}:${m[2]}` });
    for (const m of brought.matchAll(/<artifactId>\s*([^<\s]+)\s*<\/artifactId>/g)) out.push({ kind: "maven", name: m[1] });
    return true;
  }
  if (/\.gradle(?:\.kts)?$/.test(name)) {
    each("maven", /["']([\w.-]+:[\w.-]+)(?::[^"']*)?["']/g);
    each("maven", /\bid\s*\(?\s*["']([\w.-]+)["']/g);
    for (const l of lines2) for (const m of l.matchAll(/\(\s*libs\.(?!versions\b|bundles\b)(?:plugins\.)?([\w.]+)|\s+libs\.(?!versions\b|bundles\b)([\w.]+)\s*$/g)) out.push({ kind: "maven", name: (m[1] ?? m[2]).replace(/\.get$/, "").replace(/[._]/g, "-").toLowerCase() });
    return true;
  }
  if (/\.versions\.toml$/.test(name)) {
    each("maven", /module\s*=\s*["']([\w.-]+:[\w.-]+)["']/g);
    each("maven", /\{(?:[^}]*,)?\s*id\s*=\s*["']([\w.-]+)["']/g);
    each("maven", /=\s*["']([A-Za-z][\w-]*(?:\.[\w-]+)+):\d[^"':]*["']/g);
    for (const l of lines2) {
      const [group, own] = ["group", "name"].map((k) => new RegExp(`(?:^|[{,\\s])${k}\\s*=\\s*["']([\\w.-]+)["']`).exec(l)?.[1]);
      if (group) out.push({ kind: "maven", name: own ? `${group}:${own}` : group });
    }
    return each("maven", /=\s*["']([\w.-]+:[\w.-]+):[^"']+["']/g);
  }
  if (/^(?:csproj|fsproj|vbproj|props|targets)$/.test(e) || name === "packages.config") {
    each("nuget", /<(?:PackageReference|PackageVersion|GlobalPackageReference)\s+(?:Include|Update)="([^"]+)"/g);
    return each("nuget", /<package\s+id="([^"]+)"/g);
  }
  if (name === "mix.exs") return each("hex", /\{\s*:(\w+)\s*,\s*(?:"|git:|github:|path:|only:)/g);
  if (name === "pubspec.yaml") return each("pub", /^\s{2,}([a-z][a-z0-9_]*)\s*:\s*(?:["']?[\^>=<\d]|any\b|$)/g);
  if (name === "podfile") return each("swift", /^\s*pod\s+["']([\w./+-]+)["']/g);
  if (name === "package.swift") return each("swift", /url:\s*["'][^"']*\/([\w.-]+?)(?:\.git)?["']/g);
  if (name === ".pre-commit-config.yaml") return each("cmd", /^\s*-?\s*(?:repo:\s*\S*\/|id:\s*)([\w.-]+?)(?:\.git)?\s*$/g);
  if (name === "brewfile") return each("sys", /^\s*(?:brew|cask)\s+["']([\w./@-]+)["']/g);
  if (name === "chart.yaml" || name === "requirements.yaml") {
    let deps = name === "requirements.yaml";
    for (const l of lines2) {
      if (/^dependencies:/.test(l)) deps = true;
      else if (/^\S/.test(l) && !/^-/.test(l)) deps = false;
      const m = /^\s*-?\s*name:\s*["']?([\w-]+)/.exec(l);
      if (deps && m) out.push({ kind: "chart", name: m[1] });
    }
    return true;
  }
  if (name === "procfile") {
    for (const l of lines2) commandFacts(l.replace(/^\w+:\s*/, ""), out);
    return true;
  }
  return false;
}
function imageFact(ref) {
  const r = ref.trim().replace(/^["']|["']$/g, "").replace(/@sha256:.*$/, "");
  if (!r || /^\$|[{}\s]/.test(r)) return null;
  const m = /^(.*?)(?::([\w][\w.-]*))?$/.exec(r);
  return m[1] ? { kind: "image", name: m[1].replace(/^(?:docker\.io|index\.docker\.io)\//, "").replace(/^library\//, "").toLowerCase(), ...m[2] ? { qual: m[2].toLowerCase() } : {} } : null;
}
var OFFICIAL = /^(?:alpine|amazoncorretto|busybox|caddy|debian|docker|eclipse-temurin|elasticsearch|elixir|golang|gradle|haproxy|httpd|influxdb|kong|mariadb|maven|memcached|mongo|mysql|nats|nextcloud|nginx|node|openjdk|php|postgres|python|rabbitmq|redis|registry|ruby|rust|sonarqube|swift|tomcat|traefik|ubuntu|vault|wordpress|zookeeper)$/;
var image = (ref, out) => {
  const f = imageFact(ref);
  if (!f) return;
  out.push(f);
  const [first = "", rest] = f.name.split("/");
  if (rest ? !/[.:]|^localhost$/.test(first) : OFFICIAL.test(first)) out.push({ kind: "image", name: `docker.io/${f.name}`, ...f.qual ? { qual: f.qual } : {} });
};
function dockerfile(lines2, out) {
  const stages = /* @__PURE__ */ new Set(), given = /* @__PURE__ */ new Map();
  const filled = (ref) => ref.replace(/\$\{(\w+)(?::-([^}]*))?\}|\$(\w+)/g, (all, a, other, b) => given.get(a ?? b) ?? other ?? all);
  for (const l of joined(lines2)) {
    const arg = /^\s*ARG\s+(\w+)=["']?([^\s"']+)/i.exec(l);
    if (arg) {
      given.set(arg[1], arg[2]);
      continue;
    }
    const from = /^\s*FROM\s+(?:--platform=\S+\s+)?(\S+)(?:\s+AS\s+(\S+))?/i.exec(l);
    if (from) {
      if (!stages.has(from[1].toLowerCase())) image(filled(from[1]), out);
      if (from[2]) stages.add(from[2].toLowerCase());
      continue;
    }
    const copy = /^\s*COPY\s+.*--from=(\S+)/i.exec(l);
    if (copy && /[/:]/.test(copy[1])) image(copy[1], out);
    const run = /^\s*(?:RUN|CMD|ENTRYPOINT|HEALTHCHECK\s+CMD)\s+(.*)$/i.exec(l);
    if (run) commandFacts(/^\s*\[/.test(run[1]) ? run[1].replace(/[[\]",]+/g, " ") : run[1].replace(/--mount=\S+\s*/g, ""), out);
  }
}
function yaml(file, lines2, out) {
  const pipeline = /(?:^|\/)\.github\/|(?:^|\/)\.?(?:gitlab-ci|circleci|travis|drone|azure-pipelines|bitbucket-pipelines|buildkite|taskfile|cloudbuild)|\/pipeline\.ya?ml$|(?:^|\/)action\.ya?ml$/i.test(file);
  let api = "", kind = "", block = -1;
  const resource = () => {
    if (kind) out.push({ kind: "kind", name: kind, ...api ? { qual: api } : {} });
    kind = api = "";
  };
  for (const l of lines2) {
    const indent = l.search(/\S/);
    if (indent < 0) continue;
    if (/^---/.test(l)) {
      resource();
      continue;
    }
    if (block >= 0 && indent > block) {
      commandFacts(l.trim(), out);
      continue;
    }
    block = -1;
    const m = /^\s*(?:-\s+)?["']?([\w./-]+)["']?\s*:\s*(.*?)\s*$/.exec(l);
    if (!m) {
      const item = /^\s*-\s+(.+)$/.exec(l);
      if (item && pipeline) commandFacts(item[1].replace(/^["']|["']$/g, ""), out);
      continue;
    }
    const key = m[1], value = m[2].replace(/^["']|["']$/g, "");
    if (/^(?:run|script|command|before_script|after_script|cmd|cmds)$/i.test(key)) {
      if (/^[|>]/.test(value)) block = l.indexOf(key);
      else if (value) commandFacts(value.replace(/^\[|\]$/g, "").replace(/["'],\s*["']/g, " ").replace(/["']/g, ""), out);
    } else if (key === "image" || key === "container" && pipeline) image(value, out);
    else if (key === "repository" && /^[\w.-]+(?:\/[\w.-]+)*$/.test(value)) image(value, out);
    else if (key === "uses" || key === "orb") {
      if (/^docker:\/\//.test(value)) image(value.slice(9), out);
      else if (!/^\.\.?\//.test(value) && value.includes("/")) out.push({ kind: "action", name: value.split("@")[0].toLowerCase() });
    } else if (SETTING_KEY.test(key)) setting(value, out);
    else if (key === "chart" && /^[\w./-]+$/.test(value)) out.push({ kind: "chart", name: value.split("/").pop().toLowerCase() });
    else if (indent === 0 && key === "apiVersion") {
      if (api && kind) resource();
      api = value.toLowerCase();
    } else if (indent === 0 && key === "kind") kind = value.toLowerCase();
    else if (!pipeline && key === "kind" && /^[A-Z]\w+$/.test(value) && /apiVersion/.test(lines2.join("\n")) && indent === 0) kind = value.toLowerCase();
  }
  resource();
}
function terraform(lines2, out) {
  for (const l of lines2) {
    let m = /^\s*(resource|provider|ephemeral)\s+"([\w-]+)"/.exec(l);
    if (m) {
      out.push({ kind: "tf", name: m[2].toLowerCase() });
      continue;
    }
    m = /^\s*enable_(\w+)\s*=\s*true\b/.exec(l);
    if (m) {
      out.push({ kind: "tf", name: m[1].toLowerCase() });
      continue;
    }
    m = /^\s*engine\s*=\s*"([\w-]+)"/.exec(l);
    if (m) {
      out.push({ kind: "tf", name: m[1].toLowerCase() });
      continue;
    }
    m = /^\s*(source|chart|image|image_uri|name)\s*=\s*"([^"]+)"/.exec(l);
    if (!m) {
      const req = /^\s*([\w-]+)\s*=\s*\{\s*(?:source|version)?/.exec(l);
      if (req && /source\s*=/.test(l)) out.push({ kind: "tf", name: req[1].toLowerCase() });
      continue;
    }
    if (m[1] === "source") {
      if (!/^\.\.?\//.test(m[2])) out.push({ kind: "tf", name: m[2].toLowerCase().replace(/^registry\.\w+\.\w+\//, "") });
    } else if (m[1] === "chart") out.push({ kind: "chart", name: m[2].split("/").pop().toLowerCase() });
    else if (m[1].startsWith("image")) image(m[2], out);
  }
}
var RUNNERS = /^(?:npx|bunx|uvx|pipx\s+run|pnpm\s+(?:dlx|exec)|yarn\s+dlx|npm\s+exec|poetry\s+run|uv\s+run|pdm\s+run|hatch\s+run|pipenv\s+run|bundle\s+exec|python3?\s+-m|dotnet\s+tool\s+run)\s+(?:(?:--?[\w-]+(?:=\S+)?)\s+)*/;
var INSTALLS = [
  [/^(?:npm\s+(?:i|install|add)|yarn\s+(?:global\s+)?add|pnpm\s+(?:add|i|install)|bun\s+(?:add|i|install)|npx\s+expo\s+install|deno\s+add)\s+(.+)$/, "npm"],
  [/^(?:python3?\s+-m\s+)?(?:uv\s+)?pip3?\s+install\s+(.+)$/, "pypi"],
  [/^(?:uv\s+(?:add|tool\s+install)|poetry\s+add|pipenv\s+install|pdm\s+add|pipx\s+install|(?:conda|mamba)\s+install)\s+(.+)$/, "pypi"],
  [/^go\s+(?:get|install|run)\s+(?:-\S+\s+)*(\S+\.\w+\/\S+|(?<=(?:get|install)\s+).+)(?:\s.*)?$/, "go"],
  [/^cargo\s+(?:add|install)\s+(.+)$/, "crate"],
  [/^(?:gem\s+install|bundle\s+add)\s+(.+)$/, "gem"],
  [/^composer\s+(?:global\s+)?require\s+(.+)$/, "composer"],
  [/^dotnet\s+add\s+(?:\S+\s+)?package\s+(.+)$/, "nuget"],
  [/^(?:flutter|dart)\s+pub\s+add\s+(.+)$/, "pub"],
  [/^(?:brew\s+install|apt(?:-get)?\s+(?:-\S+\s+)*install|apk\s+add|(?:yum|dnf|microdnf)\s+(?:-\S+\s+)*install|pacman\s+-S\w*|choco\s+install)\s+(.+)$/, "sys"]
];
var VALUED = /^(?:-r|--requirement|-c|--constraint|-t|--target|--registry|--index-url|-i|--extra-index-url|--prefix|-C|--filter|-F|-w|--version|-v|--group|-G|--virtual)$/;
function commandFacts(line, out = []) {
  for (const raw of splitCommands(line)) {
    let c = raw.trim().replace(/^[({]\s*/, "").replace(/^(?:if|then|else|elif|do|while|until|!)\s+/, "");
    for (let was = ""; was !== c; ) {
      was = c;
      c = c.replace(/^(?:[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|\S*)\s+|(?:sudo|exec|time|nohup|env|cross-env|command|dotenv|xvfb-run|corepack)\s+(?:-\S+\s+)*)/, "");
    }
    if (!c) continue;
    const install = INSTALLS.map(([re, kind]) => ({ m: re.exec(c), kind })).find((x) => x.m);
    if (install) {
      const args = install.m[1].split(/\s+/);
      for (let i = 0; i < args.length; i++) {
        const a = args[i].replace(/^["']|["']$/g, "");
        if (VALUED.test(a)) {
          i++;
          continue;
        }
        if (!a || /^[-.$/~<>|&]/.test(a) || a.includes("://")) continue;
        const name = install.kind === "npm" ? a.replace(/^npm:/, "").replace(/(?<=.)@[^/]*$/, "") : install.kind === "go" || install.kind === "crate" ? a.replace(/@.*$/, "") : a.replace(/(?:\[.*)?[=<>!~:;@^].*$|\[.*$/, "");
        if (/^[@\w]/.test(name)) out.push({ kind: install.kind, name });
      }
    }
    let m = /^(?:docker|podman|nerdctl)\s+(?:container\s+)?(?:run|pull|create)\s+(.+)$/.exec(c);
    if (m) {
      const ref = dockerRunImage(m[1]);
      if (ref) image(ref, out);
    }
    m = /^helm\s+(?:install|upgrade|template|pull)\s+(.+)$/.exec(c);
    if (m) {
      const a = m[1].split(/\s+/).filter((x) => !x.startsWith("-"));
      const ref = a.find((x) => x.includes("/"));
      if (ref && !/^\.{0,2}\//.test(ref)) out.push({ kind: "chart", name: ref.split("/").pop().toLowerCase() });
    }
    m = /^(?:npm\s+(?:create|init)|yarn\s+create|pnpm\s+create|bun\s+create)\s+(@?[\w./-]+)/.exec(c);
    if (m) out.push({ kind: "cmd", name: `create-${m[1].replace(/@.*/, "")}` });
    if (/^npm\s+(?:ci|install|i)(?:\s+-\S+)*\s*$/.test(c)) out.push({ kind: "cmd", name: "npm_install" });
    if (/^(?:kubectl|oc)\s+(?:[^\s'"]+\s+)*?(?:-k|--kustomize)[\s=]/.test(c)) out.push({ kind: "cmd", name: "kustomize" });
    if (/^docker\s+(?:swarm|stack)\s/.test(c)) out.push({ kind: "cmd", name: "docker_swarm" });
    const runner = RUNNERS.exec(c);
    for (const part of runner ? [c, c.slice(runner[0].length)] : [c]) {
      const word = /^(?:\.\/)?(?:node_modules\/\.bin\/)?([\w][\w.@/+-]*)/.exec(part)?.[1];
      if (word && !/^\d/.test(word)) out.push({ kind: "cmd", name: (word.startsWith("@") ? word : word.split("/").pop()).replace(/(?<=.)@.*$/, "").toLowerCase() });
      if (word && runner && /^(?:npx|bunx|pnpm|yarn|npm)/.test(c) && part !== c) out.push({ kind: "npm", name: /^@?[\w.-]+(?:\/[\w.-]+)?/.exec(part)[0] });
    }
  }
  return out;
}
function splitCommands(line) {
  const out = [];
  let cur = "", quote = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      cur += ch;
      if (ch === quote) quote = "";
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) break;
    if (ch === ";" || ch === "|" || ch === "&" || ch === "\n" || ch === "$" && line[i + 1] === "(") {
      out.push(cur);
      cur = "";
      if (ch === "$") i++;
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}
function dockerRunImage(args) {
  const a = args.split(/\s+/);
  const bare = /^(?:-(?:it?|t|d|dit|itd|td|P|q)|--(?:rm|detach|interactive|tty|init|privileged|read-only|publish-all|quiet|no-healthcheck))$/;
  for (let i = 0; i < a.length; i++) {
    if (!a[i]) continue;
    if (!a[i].startsWith("-")) return a[i];
    if (!a[i].includes("=") && !bare.test(a[i])) i++;
  }
  return null;
}
var JS_IMPORT = /(?<![\w$.])(?:(?:import|require|require\.resolve|import\.meta\.resolve|jest\.mock|vi\.mock)\s*\(\s*|(?:import|from)\s*)(["'`])([^"'`\n]+)\1/g;
function js(lines2, out) {
  for (const m of lines2.join("\n").matchAll(JS_IMPORT)) {
    let spec = m[2];
    const cdn = /^https?:\/\/(?:esm\.sh|cdn\.skypack\.dev|esm\.run|cdn\.jsdelivr\.net\/npm|unpkg\.com|deno\.land\/x)\/(?:v\d+\/)?((?:@[^/@]+\/)?[^/@?]+)/.exec(spec);
    if (cdn) spec = cdn[1];
    spec = spec.replace(/^(?:npm|jsr):/, "").replace(/(?<=.)@[\^~\d][^/]*/, "");
    if (/^(?:[./~#]|@\/|https?:)/.test(spec) || /\s/.test(spec)) continue;
    out.push({ kind: "npm", name: spec });
  }
  for (const l of lines2) for (const m of l.matchAll(/\.src\s*=\s*["'`]https?:\/\/([\w.-]+\.\w+)\//g)) out.push({ kind: "npm", name: m[1] });
}
var SETTING_KEY = /^(?:[\w.]*_)?(?:adapter|driver|engine|dialect|backend|worker_class|runner|transport)$|^(?:QUEUE|DB|CACHE|BROADCAST|SESSION)_CONNECTION$/i;
var setting = (value, out) => {
  const v = /^[:"'`]?([a-z][\w.-]{2,})["'`]?$/i.exec(value.trim())?.[1];
  if (v) out.push({ kind: "setting", name: v.split(".").pop().toLowerCase() });
};
function shipped(path, out) {
  const file = /([\w.-]+?)(?:[-.@]v?\d[\w.]*)?(?:[-.](?:min|slim|umd|bundle|prod|production|global|module|esm))*\.(?:js|css|mjs)$/i.exec(path.replace(/[?#].*$/, ""));
  if (file && file[1].length > 2) out.push({ kind: "npm", name: file[1].toLowerCase() });
}
function code(e, lines2, out) {
  for (const l of lines2) {
    const m = /(?:^|[\s.{(,])["']?([A-Za-z_]\w*)["']?\s*(?:=>|[=:])\s*([:"'`]?[A-Za-z][\w.-]+["'`]?)\s*[,;})]*\s*$/.exec(l);
    if (m && SETTING_KEY.test(m[1]) && (/^[:"'`]/.test(m[2]) || e === "env" || !CODE_FILE.has(e))) setting(m[2], out);
  }
  const each = (kind, re) => {
    for (const l of lines2) for (const m of l.matchAll(re)) out.push({ kind, name: m[1] });
  };
  if (JS.has(e)) js(lines2, out);
  if (e === "py" || e === "pyi") {
    for (const l of lines2) {
      let m = /^\s*from\s+([A-Za-z_][\w.]*)\s+import\s+(.+)/.exec(l);
      if (m) {
        out.push({ kind: "pypi", name: m[1] });
        for (const n of m[2].replace(/[()]/g, "").split(",")) {
          const w = /^\s*(\w+)/.exec(n)?.[1];
          if (w) out.push({ kind: "pypi", name: `${m[1]}.${w}` });
        }
        continue;
      }
      m = /^\s*import\s+([A-Za-z_][\w., ]*)\s*;?\s*$/.exec(l);
      if (m) {
        for (const n of m[1].split(",")) {
          const w = /^\s*([A-Za-z_][\w.]*)/.exec(n)?.[1];
          if (w) out.push({ kind: "pypi", name: w });
        }
        continue;
      }
      m = /\b(?:import_module|__import__)\(\s*["']([\w.]+)["']/.exec(l);
      if (m) out.push({ kind: "pypi", name: m[1] });
    }
  } else if (e === "go") {
    const block = lines2.some((l) => /^\s*import\s*\(/.test(l));
    let inside2 = !block;
    for (const l of lines2) {
      if (/^\s*import\s*\(/.test(l)) {
        inside2 = true;
        continue;
      }
      if (block && /^\s*\)/.test(l)) {
        inside2 = false;
        continue;
      }
      const m = /^\s*import\s+(?:[\w.]+\s+)?"([^"]+)"/.exec(l) ?? (inside2 ? /^\s*(?:[\w.]+\s+)?"([\w.-]+(?:\/[\w.~-]+)*)"\s*$/.exec(l) : null);
      if (m) out.push({ kind: "go", name: m[1] });
    }
  } else if (JVM.has(e)) each("java", /^\s*import\s+(?:static\s+)?([A-Za-z_][\w.]*)/g);
  else if (e === "cs" || e === "fs" || e === "vb") each("nuget", /^\s*(?:global\s+)?(?:using(?:\s+static)?(?:\s+\w+\s*=)?|open|Imports)\s+([A-Za-z_][\w.]*)\s*;?\s*$/g);
  else if (e === "rb" || e === "rake" || e === "ru") {
    each("gem", /^\s*require\s*\(?\s*["']([\w/.-]+)["']/g);
    each("gem", /^\s*(?:include|extend|prepend)\s+([A-Z]\w*)/g);
    each("gem", /^\s*class\s+[\w:]+\s*<\s*([A-Z]\w*)/g);
  } else if (e === "rs") {
    each("crate", /^\s*(?:pub(?:\([^)]*\))?\s+)?use\s+(?:::)?([a-z_]\w*)/g);
    each("crate", /^\s*extern\s+crate\s+(\w+)/g);
    each("crate", /(?<![\w:])([a-z_]\w*)::/g);
  } else if (e === "php") {
    each("php", /^\s*use\s+(?:function\s+|const\s+)?\\?([A-Z]\w*(?:\\\w+)*)/g);
    each("php", /(?<![\w\\])\\([A-Z]\w*(?:\\\w+)*)(?=\s*(?:\(|::|\$|&|;|\{|\||,|\)))/g);
    each("php", /\bnew\s+\\?(?!class\b|static\b|self\b|parent\b)([A-Za-z]\w*(?:\\\w+)*)/g);
  } else if (e === "ex" || e === "exs") each("hex", /^\s*(?:alias|import|use|require)\s+([A-Z][\w.]*)/g);
  else if (e === "swift") each("swift", /^\s*(?:@\w+\s+)?import\s+(?:struct\s+|class\s+|func\s+)?([A-Za-z_]\w*)/g);
  else if (e === "dart") each("pub", /^\s*(?:import|export)\s+["']package:([\w]+)\//g);
  else if (["c", "h", "cc", "cpp", "hpp", "m"].includes(e)) each("c", /^\s*#\s*(?:include|import)\s*<([\w./+-]+)>/g);
  else if (e === "r") each("sys", /\b(?:library|require)\(\s*["']?(\w[\w.]*)/g);
  else if (e === "css" || e === "scss") {
    each("npm", /@(?:import|use|plugin)\s+(?:url\()?["']~?(@?[A-Za-z][\w./-]*)["']/g);
    for (const l of lines2) if (/^\s*@tailwind\b/.test(l)) out.push({ kind: "npm", name: "tailwindcss" });
  }
  if (e === "html" || e === "vue" || e === "php" || e === "erb" || e === "twig" || e === "htm" || e === "jsx" || e === "tsx" || e === "astro" || e === "hbs" || e === "ejs") {
    for (const l of lines2) for (const m of l.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)=["']([^"']+)["']/gi)) {
      const path = m[1].replace(/[?#].*$/, "");
      const pkg = /(?:\/npm\/|unpkg\.com\/|\/ajax\/libs\/|esm\.sh\/)((?:@[\w.-]+\/)?[\w.-]+?)(?:@[^/]*)?(?:\/|$)/.exec(path);
      if (pkg) out.push({ kind: "npm", name: pkg[1] });
      else shipped(path, out);
    }
  }
}

// src/core/rejectedIdioms.ts
var ci = (p) => p.replace(/\\.|\(\?[:=!]|\[[^\]]*\]|[a-z]/g, (m) => m.length === 1 ? `[${m.toUpperCase()}${m}]` : m);
var TS = "ts,tsx,mts,cts";
var JS2 = `js,jsx,mjs,cjs,vue,svelte,${TS}`;
var SQL = ["**/*.sql", "**/migrations/**", "**/migrate/**", "**/changelog/**"];
var DOCKER = ["**/Dockerfile*", "**/*.Dockerfile", "**/*.dockerfile", "**/Containerfile*"];
var YAML = ["**/*.{yml,yaml,tpl}"];
var WORKFLOWS = [".github/**", "**/.github/**", "**/action.{yml,yaml}"];
var TF = ["**/*.{tf,tofu,hcl}"];
var SHELLS = ["**/*.{sh,bash,yml,yaml}", "**/Makefile", "**/package.json", ...DOCKER];
var IDIOMS = [
  { when: /\b(?:star|wildcard)[- ]imports?\b|\bfrom\s+\S+\s+import\s+\*/i, patterns: ["^\\s*from\\s+[\\w.]+\\s+import\\s+\\*"], words: "`from x import *`", where: ["**/*.py"] },
  { when: /\bwpf\b/i, patterns: ["<UseWPF>\\s*true"], words: "`<UseWPF>true`", where: ["**/*.csproj", "**/Directory.Build.props"] },
  { when: /\bwin(?:dows )?forms\b/i, patterns: ["<UseWindowsForms>\\s*true"], words: "`<UseWindowsForms>true`", where: ["**/*.csproj", "**/Directory.Build.props"] },
  { when: /\bmaui\b/i, patterns: ["<UseMaui>\\s*true"], deps: ["nuget:Microsoft.Maui"], words: "`<UseMaui>true`", where: ["**/*.csproj", "**/Directory.Build.props"] },
  { when: /\bgit[- ]lfs\b/i, patterns: ["\\bfilter=lfs\\b", "\\bgit\\s+lfs\\s", "^\\s*lfs:\\s*true\\b"], words: "`filter=lfs`, `git lfs`", where: ["**/.gitattributes", "**/.lfsconfig", "**/.github/**", "**/.gitlab-ci.yml", "**/*.sh"] },
  { when: /\bpre-commit framework\b/i, deps: ["file:.pre-commit-config.yaml", "pypi:pre-commit", "action:pre-commit/action"], words: "the pre-commit framework" },
  { when: /\bdocker ?hub\b/i, deps: ["image:docker.io/*"], words: "an image from Docker Hub" },
  // JavaScript, TypeScript, React
  { when: /\bdefault[- ]exports?\b|\bexport default\b/i, patterns: ["^\\s*export\\s+default\\b", "^\\s*export\\s*\\{[^}]*\\bas\\s+default\\b"], words: "`export default`", in: JS2 },
  { when: /\bclass(?:-based)?[- ]components?\b/i, patterns: ["\\bextends\\s+(?:React\\.)?(?:Pure)?Component\\b"], words: "`class \u2026 extends Component`", in: JS2 },
  { when: /^(?!.*\b(?:postgres|sql|database|db|column|z\.enum)\b).*\b(?:typescript|ts|const|numeric|string|native)\s+enums?\b|^`?enums?`?(?:$|\s+(?:for|in|and)\b)/i, patterns: ["^\\s*(?:export\\s+)?(?:declare\\s+)?(?:const\\s+)?enum\\s+\\w+"], words: "an `enum`", in: TS },
  { when: /`any`|\bany[- ]types?\b|\bas any\b|\btyp(?:e|ed|ing)\b.*\bany\b/i, patterns: [":\\s*any\\b(?!\\w*\\s+\\w)", "\\bas\\s+any\\b", "<any\\b[^\\w]", "\\bany\\[\\]"], words: "the type `any`", in: TS },
  { when: /@ts-(?:ignore|nocheck|expect-error)/i, patterns: ["@ts-(?:ignore|nocheck)\\b"], words: "`@ts-ignore`", in: JS2 },
  { when: /\bconsole\.(?:log|info|error|warn|\*)|\bconsole (?:logging|logs|statements)\b/i, patterns: ["\\bconsole\\.(?:log|info|debug)\\s*\\("], words: "`console.log(` and its like", in: JS2 },
  { when: /\blocal ?storage\b/i, patterns: ["\\blocalStorage\\s*(?:\\.\\s*setItem\\b|\\[|\\.(?!getItem|removeItem|clear|setItem|key|length)\\w+\\s*=[^=])"], words: "writing to `localStorage`", in: JS2 },
  { when: /\bsession ?storage\b/i, patterns: [`\\bsessionStorage["']?\\]?\\s*(?:\\.\\s*setItem\\b|\\[|\\.(?!getItem|removeItem|clear|setItem|key|length)\\w+\\s*=[^=])`], words: "writing to `sessionStorage`", in: JS2 },
  { when: /\bcommonjs\b|\bcjs\b|`require`|\brequire\(\)/i, patterns: [`^(?:[^"'\`]*[^"'\`\\w.])?require\\(\\s*["']`, "\\bmodule\\.exports\\b"], words: "`require(` and `module.exports`", in: JS2 },
  { when: /\bbarrel (?:files?|exports?|imports?)\b/i, patterns: ["^\\s*export\\s+\\*\\s+from\\b"], words: "`export * from`", in: JS2 },
  { when: /\bpolling\b|\bsetInterval\b/i, patterns: ["\\bsetInterval\\s*\\(", "\\b(?:refetchInterval|refreshInterval|pollInterval|pollingInterval)\\s*[:=]\\s*(?!false|0\\b)"], words: "`setInterval(` or a refetch interval", in: JS2 },
  { when: /\breact(?:'s)? context\b|\bcontext (?:api|providers?)\b|`?\bcreateContext\b/i, patterns: ["\\bcreateContext\\s*[(<]"], words: "`createContext(`", in: JS2 },
  { when: /\bweb ?sockets?\b/i, patterns: ["\\bnew\\s+WebSocket\\s*\\("], words: "`new WebSocket(`", in: JS2 },
  { when: /\b(?:server[- ]sent[- ]events|sse|eventsource)\b/i, patterns: ["\\bnew\\s+EventSource\\s*\\(", "text/event-stream"], words: "`EventSource` or `text/event-stream`" },
  { when: /\binline[- ]styles?\b/i, patterns: ["\\bstyle=\\{\\{", '\\sstyle="'], words: "a `style=` attribute" },
  { when: /\bdangerouslySetInnerHTML\b/i, patterns: ["\\bdangerouslySetInnerHTML\\b"], words: "`dangerouslySetInnerHTML`", in: JS2 },
  { when: /\binnerHTML\b/, patterns: ["\\.innerHTML\\s*\\+?=[^=]"], words: "setting `innerHTML`", in: JS2 },
  { when: /\beval\b/i, patterns: ["(?<![\\w.])eval\\s*\\("], words: "`eval(`" },
  { when: /\bXMLHttpRequest\b|\bxhr\b/i, patterns: ["\\bXMLHttpRequest\\b"], words: "`XMLHttpRequest`", in: JS2 },
  { when: /\b(?:tslint|eslint)[- ]disable\b/i, patterns: ["eslint-disable"], words: "`eslint-disable`", in: JS2 },
  // Python
  { when: /\bprint(?:\(\)| statements?| calls?|ing to stdout)\b|`print`|^print\(\)/i, patterns: ["^\\s*print\\s*\\("], words: "`print(`", in: "py" },
  { when: /\bbare except\b/i, patterns: ["^\\s*except\\s*:"], words: "`except:`", in: "py" },
  { when: /\bshell=True\b/, patterns: ["\\bshell\\s*=\\s*True\\b"], words: "`shell=True`", in: "py" },
  { when: /\bos\.system\b/, patterns: ["\\bos\\.system\\s*\\("], words: "`os.system(`", in: "py" },
  { when: /\bpickl(?:e|ed|ing)\b/i, deps: ["pypi:pickle", "pypi:cloudpickle", "pypi:dill"], words: "`import pickle`" },
  { when: /\bdjango signals\b/i, deps: ["pypi:django.dispatch", "pypi:django.db.models.signals"], words: "`django.dispatch`" },
  // Go
  { when: /\bpanic(?:s|king|\(\))?\b/i, patterns: ["(?<![\\w.])panic\\s*\\("], words: "`panic(`", in: "go" },
  { when: /\blog\.Fatal\w*\b/, patterns: ["\\blog\\.Fatal(?:f|ln)?\\s*\\("], words: "`log.Fatal(`", in: "go" },
  { when: /\binit\(\)(?: functions?)?|\binit functions?\b/i, patterns: ["^func\\s+init\\s*\\(\\s*\\)"], words: "`func init()`", in: "go" },
  { when: /\binterface\{\}|\bempty interfaces?\b/i, patterns: ["\\binterface\\s*\\{\\s*\\}"], words: "`interface{}`", in: "go" },
  { when: /\bglobal (?:variables?|vars?|db|database|state|handles?|pool)\b|\bpackage[- ]level (?:variables?|vars?|state)\b/i, patterns: ["^var\\s+\\w+\\s+\\*\\w"], words: "a package-level `var x *T`", in: "go" },
  // Java, C#, Rust, Ruby, PHP
  { when: /\bfield injection\b|@Autowired\b/i, patterns: ["^\\s*@(?:Autowired|Inject)\\s*$", "@(?:Autowired|Inject)\\s+(?:private|protected)\\b"], words: "`@Autowired` on a field", in: "java,kt" },
  { when: /\bSystem\.out\b/, patterns: ["\\bSystem\\.(?:out|err)\\.print"], words: "`System.out.print`", in: "java,kt,scala" },
  { when: /\bwildcard imports?\b|\bstar imports?\b/i, patterns: ["^\\s*import\\s+[\\w.]+\\.\\*", "^\\s*from\\s+\\S+\\s+import\\s+\\*"], words: "`import x.*`" },
  { when: /\basync void\b/i, patterns: ["\\basync\\s+void\\b"], words: "`async void`", in: "cs" },
  { when: /\bunwrap\b/i, patterns: ["\\.unwrap\\(\\)"], words: "`.unwrap()`", in: "rs" },
  { when: /^`?unsafe`?(?: (?:code|blocks?|rust))?$/i, patterns: ["\\bunsafe\\s*(?:\\{|fn\\b|impl\\b)"], words: "`unsafe`", in: "rs" },
  { when: /\b(?:active ?record|model|rails) callbacks\b/i, patterns: ["^\\s*(?:before|after|around)_(?:save|create|update|destroy|commit|validation|create_commit|update_commit)\\b"], words: "`after_save` and its like", in: "rb" },
  { when: /\bdefault_scope\b/, patterns: ["^\\s*default_scope\\b"], words: "`default_scope`", in: "rb" },
  { when: /\bmd5\b/i, patterns: ["\\b(?:md5|MD5)\\s*(?:\\(|\\.)", `(?:createHash|\\bhash)\\(\\s*["']md5`, "hashlib\\.md5\\b", `["']crypto/md5["']`, "DigestUtils\\.md5"], words: "hashing with md5" },
  { when: /\bsha-?1\b/i, patterns: ["\\b(?:sha1|SHA1)\\s*(?:\\(|\\.)", `(?:createHash|\\bhash)\\(\\s*["']sha1`, "hashlib\\.sha1\\b", `["']crypto/sha1["']`], words: "hashing with sha1" },
  { when: /\bbcrypt\b/i, patterns: ["\\bPASSWORD_BCRYPT\\b"], words: "`PASSWORD_BCRYPT`", in: "php" },
  { when: /\blaravel facades\b|\bfacades\b/i, deps: ["php:Illuminate\\Support\\Facades"], words: "`use Illuminate\\Support\\Facades`" },
  { when: /\$_SESSION\b|\bphp sessions?\b|\bnative sessions?\b/i, patterns: ["\\$_SESSION\\b", "\\bsession_start\\s*\\("], words: "`$_SESSION`", in: "php" },
  { when: /\bmysqli?_\*|\bmysqli\b/i, patterns: ["(?<![\\w$>])mysqli?_\\w+\\s*\\(", "\\bnew\\s+\\\\?mysqli\\b"], deps: ["php:mysqli"], words: "`mysqli_\u2026(`", in: "php" },
  // SQL and migrations
  { when: /\btriggers?\b(?=.*\b(?:postgres|database|db|sql|table|audit|column|updated_at)\b)|\b(?:database|db|sql|postgres(?:ql)?|mysql)\s+triggers?\b|^triggers?\b/i, patterns: [ci("\\bcreate\\s+(?:or\\s+replace\\s+)?(?:constraint\\s+)?trigger\\b")], words: "`CREATE TRIGGER`", where: SQL },
  { when: /\bstored (?:procedures?|functions?)\b|\bstored procs?\b|\bpl\/?pgsql\b/i, patterns: [ci("\\bcreate\\s+(?:or\\s+replace\\s+|or\\s+alter\\s+)?(?:procedure|function)\\b")], words: "`CREATE PROCEDURE` or `CREATE FUNCTION`", where: SQL },
  { when: /\bmaterialized views?\b/i, patterns: [ci("\\bcreate\\s+materialized\\s+view\\b")], words: "`CREATE MATERIALIZED VIEW`", where: SQL },
  { when: /\b(?:postgres(?:ql)?|sql|database|db|native|mysql|column)\s+enums?\b|\benum (?:columns?|types? in)\b/i, patterns: [ci("\\bas\\s+enum\\b"), ci("\\benum\\s*\\(")], words: "an `ENUM` column type", where: SQL },
  { when: /\b(?:auto[- ]?increment(?:ing|ed)?|serial|bigserial|sequential|integer)\s*(?:primary keys?|ids?|keys?|columns?)?\b.*|\bidentity columns?\b/i, patterns: [ci("\\b(?:big|small)?serial\\b"), ci("\\bauto_?increment\\b"), ci("\\bas\\s+identity\\b")], words: "a `SERIAL`, `AUTO_INCREMENT` or identity column", where: SQL },
  { when: /\buuids?(?:v4)? (?:primary )?(?:keys?|ids?)\b|\buuids? as (?:the )?(?:primary )?(?:keys?|ids?)\b/i, patterns: [ci("\\buuid\\b[^,;]*\\bprimary\\s+key\\b"), ci("\\b(?:gen_random_uuid|uuid_generate_v\\d)\\s*\\(")], words: "a `UUID PRIMARY KEY`", where: SQL },
  { when: /\b(?:cascad(?:e|ing) deletes?|on delete cascade|delete cascades?)\b/i, patterns: [ci("\\bon\\s+delete\\s+cascade\\b")], words: "`ON DELETE CASCADE`", where: SQL },
  { when: /\bsoft[- ]delet(?:e|es|ed|ion|ing)\b/i, patterns: ["\\b(?:deleted_at|deletedAt|is_deleted|acts_as_paranoid|SoftDeletes)\\b"], words: "a `deleted_at` or `is_deleted` column" },
  { when: /\bjsonb?\s+(?:columns?|blobs?|fields?)\b|\b(?:in|as) (?:a )?jsonb?\s*(?:columns?)?$/i, patterns: [ci('^\\s*(?:add\\s+column\\s+)?(?:if\\s+not\\s+exists\\s+)?"?\\w+"?\\s+jsonb?\\b'), ci('\\badd\\s+(?:column\\s+)?(?:if\\s+not\\s+exists\\s+)?"?\\w+"?\\s+jsonb?\\b')], words: "a `JSONB` column", where: SQL },
  { when: /\bfloats?\b.*\b(?:money|amounts?|prices?|currency)\b|\b(?:money|amounts?|prices?)\b.*\bfloats?\b/i, patterns: [ci('^\\s*"?\\w*(?:amount|price|total|cost|balance|fee)\\w*"?\\s+(?:float|real|double)\\b')], words: "a `FLOAT` amount", where: SQL },
  { when: /\bschema[- ]per[- ]tenant\b|\b(?:one|a|separate) schemas? (?:per|for each)\b/i, patterns: [ci("\\bcreate\\s+schema\\b")], words: "`CREATE SCHEMA`", where: SQL },
  { when: /\brow[- ]level[- ]security\b|\brls\b/i, patterns: [ci("\\brow\\s+level\\s+security\\b"), ci("\\bcreate\\s+policy\\b")], words: "`ROW LEVEL SECURITY`", where: SQL },
  { when: /\bselect \*/i, patterns: [ci("\\bselect\\s+(?:\\w+\\.)?\\*")], words: "`SELECT *`" },
  { when: /\b(?:raw|inline|handwritten|hand[- ]written|plain) sql\b|\bsql strings?\b/i, patterns: [ci("[\"'`]\\s*(?:select\\s[^\"'`]*\\bfrom|insert\\s+into|update\\s+\\w+\\s+set|delete\\s+from)\\b"), '^\\s*(?:SELECT\\s+[\\w*"(].*|INSERT\\s+INTO\\s.*|DELETE\\s+FROM\\s.*)$', "\\.\\$?(?:queryRaw\\w*|executeRaw\\w*|exec_driver_sql)\\s*[(`<]"], words: "SQL text in code" },
  // Docker, Compose, Kubernetes
  { when: /`?:?\blatest`?(?:\s+(?:image|docker|container))?\s+(?:image\s+)?tags?\b|\btags?\b.*`:?latest`|(?:^|\s)`?:latest\b|\bfloating (?:image )?tags?\b(?!.*\baction)|תגית latest/i, deps: ["image:*:latest"], words: "an image tagged `latest`" },
  { when: /\b(?:run(?:ning)?|containers?)\b.*\bas root\b|\broot user\b|^root containers?\b/i, patterns: ["^\\s*USER\\s+(?:root|0)\\b", "\\brunAsUser:\\s*0\\b", "\\brunAsNonRoot:\\s*false\\b"], words: "`USER root` or `runAsUser: 0`", where: [...DOCKER, ...YAML] },
  { when: /\bprivileged\b/i, patterns: ["\\bprivileged:\\s*true\\b", "\\s--privileged\\b"], words: "`privileged: true`", where: SHELLS },
  { when: /\bhost[- ]?network(?:ing)?\b/i, patterns: ["\\bhostNetwork:\\s*true\\b", `\\bnetwork_mode:\\s*["']?host\\b`, "--net(?:work)?[= ]host\\b"], words: "`hostNetwork: true`", where: SHELLS },
  { when: /\bhost ?path\b/i, patterns: ["\\bhostPath:"], words: "`hostPath:`", where: YAML },
  { when: /\bnode ?ports?\b/i, patterns: [`\\btype:\\s*["']?NodePort\\b`], words: "`type: NodePort`", where: YAML },
  { when: /\bload ?balancer (?:services?|per service)\b|\btype:? LoadBalancer\b|\bservices? of type load ?balancer\b/i, patterns: [`\\btype:\\s*["']?LoadBalancer\\b`], words: "`type: LoadBalancer`", where: YAML },
  { when: /\bstateful ?sets?\b/i, deps: ["kind:statefulset"], words: "`kind: StatefulSet`" },
  { when: /\bdaemon ?sets?\b/i, deps: ["kind:daemonset"], words: "`kind: DaemonSet`" },
  { when: /\b(?:kubernetes|k8s) cron ?jobs?\b|\bcronjobs?\b/i, deps: ["kind:cronjob"], words: "`kind: CronJob`" },
  { when: /\bhorizontal pod autoscal\w+\b|\bhpa\b/i, deps: ["kind:horizontalpodautoscaler"], words: "`kind: HorizontalPodAutoscaler`" },
  { when: /\binit ?containers?\b/i, patterns: ["\\binitContainers:"], words: "`initContainers:`", where: YAML },
  { when: /\bkubectl apply\b/i, patterns: ["\\bkubectl\\s+(?:\\S+\\s+)*apply\\b"], words: "`kubectl apply`", where: SHELLS },
  { when: /\bdocker[- ]in[- ]docker\b|\bdind\b/i, patterns: ["\\bdocker:(?:[\\w.]+-)?dind\\b"], words: "the `docker:dind` image", where: YAML },
  { when: /\bdocker(?:'s)? sock(?:et)?\b/i, patterns: ["/var/run/docker\\.sock"], words: "`/var/run/docker.sock`", where: SHELLS },
  { when: /\bADD\b(?=.*\b(?:COPY|dockerfile|remote|url|instruction)\b)|\bdockerfile ADD\b|`ADD`/, patterns: ["^\\s*ADD\\s"], words: "`ADD` in a Dockerfile", where: DOCKER },
  { when: /\bcurl\b.*(?:\||pipe)[^.]*\b(?:ba|z)?sh\b|\bpiping (?:a )?(?:download|curl|script)s? (?:in)?to (?:a |the )?(?:ba)?sh(?:ell)?\b|\bcurl[- ]?(?:pipe|\|)[- ]?bash\b|\bpip(?:e|ing) (?:curl|install scripts?|scripts?) (?:in)?to (?:ba)?sh\b/i, patterns: ["\\b(?:curl|wget)\\b[^|#]*\\|\\s*(?:sudo\\s+)?(?:-E\\s+)?(?:ba|z|da)?sh\\b", `\\b(?:ba|z)?sh\\s+(?:-c\\s+["']?\\$|<)\\((?:curl|wget)\\b`], words: "`curl \u2026 | sh`", where: SHELLS },
  { when: /\bnpm (?:install|i)\b(?=.*\b(?:ci|docker\w*|pipeline|build|image|workflow)\b)|^`?npm install`?$/i, patterns: ["\\bnpm\\s+(?:install|i)\\s*(?:$|&&|;|--(?!global|save))"], words: "`npm install`", where: [...DOCKER, ...WORKFLOWS, "**/*.sh"] },
  { when: /\bsystemd timers?\b/i, patterns: ["^\\s*On(?:Calendar|BootSec|UnitActiveSec)\\s*="], words: "a systemd timer", where: ["**/*.timer"] },
  { when: /\bcreate index\b(?!\s+concurrently)|\b(?:plain|blocking|non[- ]concurrent|regular) index(?:es| builds?| creation)?\b/i, patterns: [ci("\\bcreate\\s+(?:unique\\s+)?index\\s+(?!concurrently\\b)")], words: "`CREATE INDEX` without `CONCURRENTLY`", where: SQL },
  // CI
  { when: /\bself[- ]hosted (?:github )?(?:actions )?runners?\b|\bour own runners?\b/i, patterns: ["\\bruns-on:.*\\bself-hosted\\b", "^\\s*-\\s*self-hosted\\s*$"], words: "`runs-on: self-hosted`", where: WORKFLOWS },
  { when: /\bpull_request_target\b/i, patterns: ["\\bpull_request_target\\b"], words: "`pull_request_target`", where: WORKFLOWS },
  { when: /\bcontinue-on-error\b/i, patterns: ["\\bcontinue-on-error:\\s*true\\b"], words: "`continue-on-error: true`", where: WORKFLOWS },
  { when: /\bactions?\b.*\b(?:by|to|with|on|at|via)\s+(?:a\s+|their\s+|major\s+|version\s+|floating\s+|mutable\s+)*(?:tags?|versions?|branch(?:es)?|@?v\d)\b|\b(?:tag|version)[- ]pinned actions\b|\bfloating (?:major )?(?:version )?tags?\b.*\bactions?\b/i, patterns: [`\\buses:\\s*["']?(?!\\.{1,2}/|docker:)[\\w./-]+@(?![0-9a-f]{40}\\b)`], words: "`uses: action@v1` without a commit id", where: WORKFLOWS },
  { when: /\b(?:long[- ]lived|static|permanent)\b.*\b(?:keys?|credentials?|tokens?|secrets?)\b|\baws access keys?\b|\biam users?(?: keys?)?\b/i, patterns: ["\\baws-(?:access-key-id|secret-access-key):", "\\bAWS_(?:ACCESS_KEY_ID|SECRET_ACCESS_KEY)\\s*[:=]"], deps: ["tf:aws_iam_access_key"], words: "`aws-access-key-id:` or an `aws_iam_access_key`", where: [...WORKFLOWS, ...YAML] },
  // Terraform
  { when: /\bprovisioners?\b|\blocal-exec\b|\bremote-exec\b/i, patterns: ['^\\s*provisioner\\s+"'], words: "a `provisioner` block", where: TF },
  { when: /\bterraform workspaces?\b|^workspaces\b/i, patterns: ["\\bterraform\\.workspace\\b", "\\bterraform\\s+workspace\\s"], words: "`terraform.workspace`", where: [...TF, ...SHELLS] },
  { when: /\bs3 (?:state )?backend\b|\b(?:terraform )?state in (?:an? )?s3\b/i, patterns: ['^\\s*backend\\s+"s3"'], words: '`backend "s3"`', where: TF },
  { when: /\blocal (?:terraform )?(?:state|backend)\b|\bstate (?:files? )?(?:committed )?(?:(?:in|to) git|locally|on disk)\b/i, patterns: ['^\\s*backend\\s+"local"'], deps: ["file:*.tfstate"], words: '`backend "local"`', where: TF },
  { when: /\bnat gateways?\b/i, deps: ["tf:nat_gateway", "tf:aws_nat_gateway", "tf:google_compute_router_nat", "tf:azurerm_nat_gateway"], patterns: ["\\benable_nat_gateway\\s*=\\s*true\\b"], words: "a NAT gateway", where: TF },
  { when: /\bterraform cloud\b|\bhcp terraform\b/i, patterns: ["^\\s*cloud\\s*\\{", '^\\s*backend\\s+"remote"', "\\bapp\\.terraform\\.io\\b"], words: "a `cloud {` block", where: TF },
  { when: /\bcount\b(?=.*\b(?:for_each|terraform|resources?|meta-argument|instances)\b)|`count`/i, patterns: ["^\\s*count\\s*=\\s*(?!var\\.\\w+\\s*\\?|local\\.\\w+\\s*\\?)"], words: "`count =`", where: TF },
  { when: /\bpublic(?:ly readable)?(?:[- ]read)? (?:s3 )?buckets?\b/i, patterns: ['\\bacl\\s*=\\s*"public-read', "\\bblock_public_(?:acls|policy)\\s*=\\s*false\\b"], words: "a public bucket", where: TF },
  { when: /\bwildcard (?:iam )?(?:permissions?|actions?|polic(?:y|ies)|principals?)\b/i, patterns: [`\\b(?:[Aa]ctions?|[Rr]esources?|NotAction)["']?\\s*[=:]\\s*\\[?\\s*["']\\*["']`], words: '`Action: "*"`', where: [...TF, "**/*.{json,yml,yaml}"] },
  { when: /\b0\.0\.0\.0\/0\b|\bopen(?:ing)? .*\bto the (?:world|internet)\b/i, patterns: ["0\\.0\\.0\\.0/0"], words: "`0.0.0.0/0`", where: [...TF, ...YAML] }
];

// src/core/libraryNames.ts
var TABLE = `
node-cron, cron package: cron
hotjar: @hotjar/browser static.hotjar.com
google analytics, ga4: react-ga react-ga4 ga-4-react vue-gtag @next/third-parties/google googletagmanager.com google-analytics.com
redux, redux toolkit, rtk: @reduxjs/toolkit react-redux redux-toolkit redux-saga redux-thunk
mobx: mobx-react mobx-react-lite mobx-state-tree
zustand
jotai
recoil
xstate: @xstate/react
moment, moment.js, momentjs: moment-timezone moment/moment
dayjs, day.js
luxon
date-fns: date-fns-tz
axios: axios-retry
got
ky
superagent
node-fetch: node-fetch-native
undici
prisma: @prisma/client @prisma/* file:schema.prisma prisma/prisma
drizzle, drizzle orm: drizzle-orm drizzle-kit
typeorm: @nestjs/typeorm
sequelize: sequelize-typescript @nestjs/sequelize
mikro-orm, mikroorm: @mikro-orm/*
knex: knex-*
kysely
objection, objection.js
mongoose: @nestjs/mongoose
mongodb, mongo: mongodb mongoose pymongo motor mongoengine beanie go.mongodb.org/mongo-driver org.mongodb com.mongodb mongo-driver mongodb/mongodb spring-boot-starter-data-mongodb org.springframework.data.mongodb mongodb.driver mongoid mongodb-driver image:mongo image:mongodb image:mongodb-community-server tf:mongodbatlas tf:aws_docdb* kind:mongodbcommunity cmd:mongod cmd:mongosh
redis: ioredis @redis/* @upstash/redis connect-redis aioredis hiredis django-redis fakeredis go-redis github.com/redis/go-redis github.com/go-redis/redis github.com/gomodule/redigo predis predis/predis illuminate\\support\\facades\\redis redis.clients io.lettuce org.redisson redisson jedis lettuce-core spring-boot-starter-data-redis org.springframework.data.redis stackexchange.redis redix redis-rs image:redis image:redis-stack image:redis-stack-server image:valkey tf:aws_elasticache* tf:google_redis_instance tf:azurerm_redis_cache cmd:redis-server cmd:redis-cli
memcached, memcache: memjs pymemcache pylibmc python-memcached github.com/bradfitz/gomemcache net.spy dalli image:memcached
valkey: iovalkey image:valkey
~postgres, postgresql, pg: pg-promise pg-boss psycopg2 psycopg2-binary psycopg asyncpg github.com/lib/pq github.com/jackc/pgx npgsql org.postgresql image:postgres image:postgresql
mysql, mariadb: mysql2 pymysql mysqlclient mysql-connector-python mysqldb aiomysql asyncmy github.com/go-sql-driver/mysql com.mysql mysql-connector-java mysql-connector-j org.mariadb mysql.data mysqlconnector mysql_async trilogy myxql image:mysql image:mariadb image:mysql-server image:percona tf:mysql tf:mariadb cmd:mysqld
sqlite, sqlite3: better-sqlite3 sqlite3 aiosqlite github.com/mattn/go-sqlite3 modernc.org/sqlite org.xerial rusqlite sql.js microsoft.data.sqlite system.data.sqlite node:sqlite bun:sqlite sqflite exqlite ecto_sqlite3
cassandra, scylla, scylladb: cassandra-driver scylla-driver github.com/gocql/gocql com.datastax image:cassandra image:scylla
dynamodb, dynamo: @aws-sdk/client-dynamodb @aws-sdk/lib-dynamodb dynamodb-toolbox dynamoose electrodb pynamodb com.amazonaws.services.dynamodbv2 software.amazon.awssdk.services.dynamodb github.com/aws/aws-sdk-go-v2/service/dynamodb aws-sdk-dynamodb awssdk.dynamodbv2 tf:aws_dynamodb* image:dynamodb-local aws-cdk-lib/aws-dynamodb
firebase, firestore: firebase-admin firebase_admin @firebase/* firebase-functions google-cloud-firestore tf:google_firestore* tf:google_firebase* file:firebase.json cmd:firebase
supabase: @supabase/*
elasticsearch, elastic search, elastic, elk: @elastic/elasticsearch elasticsearch elasticsearch-dsl elasticsearch_dsl github.com/elastic/go-elasticsearch github.com/olivere/elastic co.elastic org.elasticsearch spring-boot-starter-data-elasticsearch org.springframework.data.elasticsearch elastic.clients.elasticsearch searchkick image:elasticsearch image:logstash image:kibana tf:aws_elasticsearch* tf:elasticstack
opensearch: @opensearch-project/opensearch opensearch-py opensearchpy org.opensearch image:opensearch tf:aws_opensearch*
algolia: algoliasearch @algolia/*
meilisearch, meili: image:meilisearch
typesense: image:typesense
solr: pysolr org.apache.solr image:solr
clickhouse: @clickhouse/client clickhouse-driver clickhouse-connect clickhouse_connect clickhouse_driver github.com/clickhouse/clickhouse-go image:clickhouse-server image:clickhouse
influxdb, influx: @influxdata/influxdb-client influxdb-client influxdb_client image:influxdb
neo4j: neo4j-driver github.com/neo4j/neo4j-go-driver image:neo4j
kafka: kafkajs node-rdkafka @confluentinc/kafka-javascript kafka-python aiokafka confluent-kafka confluent_kafka faust github.com/segmentio/kafka-go github.com/ibm/sarama github.com/shopify/sarama github.com/confluentinc/confluent-kafka-go github.com/twmb/franz-go org.apache.kafka org.springframework.kafka spring-kafka confluent.kafka rdkafka ruby-kafka karafka brod broadway_kafka image:kafka image:cp-kafka image:cp-server image:zookeeper image:cp-zookeeper image:redpanda image:strimzi* tf:aws_msk* tf:confluent kind:kafka kind:kafkatopic
rabbitmq, rabbit mq, amqp: amqplib amqp-connection-manager amqp pika aio-pika aio_pika github.com/rabbitmq/amqp091-go github.com/streadway/amqp php-amqplib/php-amqplib com.rabbitmq spring-boot-starter-amqp org.springframework.amqp rabbitmq.client masstransit.rabbitmq bunny lapin broadway_rabbitmq image:rabbitmq tf:rabbitmq tf:aws_mq* kind:rabbitmqcluster
nats: github.com/nats-io/nats.go nats-py io.nats async-nats image:nats
zeromq, zmq, 0mq: pyzmq zmq
pulsar: pulsar-client org.apache.pulsar image:pulsar
sqs, amazon sqs, aws sqs: @aws-sdk/client-sqs sqs-consumer github.com/aws/aws-sdk-go-v2/service/sqs software.amazon.awssdk.services.sqs com.amazonaws.services.sqs aws-cdk-lib/aws-sqs aws-sdk-sqs awssdk.sqs shoryuken tf:aws_sqs*
secrets manager, aws secrets manager: @aws-sdk/client-secrets-manager tf:aws_secretsmanager* aws-cdk-lib/aws-secretsmanager software.amazon.awssdk.services.secretsmanager github.com/aws/aws-sdk-go-v2/service/secretsmanager awssdk.secretsmanager
parameter store, ssm parameter store: @aws-sdk/client-ssm tf:aws_ssm_parameter github.com/aws/aws-sdk-go-v2/service/ssm
eventbridge, event bridge: @aws-sdk/client-eventbridge tf:aws_cloudwatch_event* aws-cdk-lib/aws-events
step functions, aws step functions: @aws-sdk/client-sfn tf:aws_sfn* aws-cdk-lib/aws-stepfunctions
kinesis: @aws-sdk/client-kinesis tf:aws_kinesis* github.com/aws/aws-sdk-go-v2/service/kinesis amazon-kinesis-client
cloudwatch: @aws-sdk/client-cloudwatch @aws-sdk/client-cloudwatch-logs tf:aws_cloudwatch_log* tf:aws_cloudwatch_metric* winston-cloudwatch watchtower
api gateway, aws api gateway: tf:aws_api_gateway* tf:aws_apigatewayv2* aws-cdk-lib/aws-apigateway
elastic beanstalk, beanstalk: tf:aws_elastic_beanstalk*
app runner: tf:aws_apprunner*
nat gateway, nat gateways: tf:aws_nat_gateway
cloudfront: tf:aws_cloudfront* @aws-sdk/client-cloudfront aws-cdk-lib/aws-cloudfront
cloud run, google cloud run: tf:google_cloud_run* action:google-github-actions/deploy-cloudrun
gcs, google cloud storage: @google-cloud/storage google-cloud-storage google.cloud.storage cloud.google.com/go/storage tf:google_storage*
service bus, azure service bus: @azure/service-bus azure-servicebus azure.messaging.servicebus tf:azurerm_servicebus*
event hub, event hubs: @azure/event-hubs azure-eventhub azure.messaging.eventhubs tf:azurerm_eventhub*
key vault, azure key vault: @azure/keyvault-secrets azure-keyvault-secrets azure.security.keyvault* tf:azurerm_key_vault*
font awesome, fontawesome: @fortawesome/* font-awesome fontawesome
unleash: unleash-client @unleash/* github.com/unleash/unleash-client-go tf:unleash
sns: @aws-sdk/client-sns github.com/aws/aws-sdk-go-v2/service/sns aws-cdk-lib/aws-sns tf:aws_sns*
pubsub, pub/sub, google pubsub: @google-cloud/pubsub google-cloud-pubsub google.cloud.pubsub google.cloud.pubsub_v1 cloud.google.com/go/pubsub tf:google_pubsub*
bullmq, bull: bull bullmq @nestjs/bull @nestjs/bullmq @bull-board/*
agenda: @hokify/agenda
bee-queue
celery: celery flower django-celery-beat django_celery_beat django-celery-results kombu cmd:celery
rq, python-rq: rq django-rq django_rq
dramatiq: django-dramatiq
huey
arq
airflow: apache-airflow apache-airflow-* image:airflow cmd:airflow
prefect: image:prefect
dagster: dagster-*
luigi
apscheduler
temporal: @temporalio/* temporalio go.temporal.io/sdk io.temporal image:temporal image:auto-setup
sidekiq: sidekiq-*
resque
delayed_job, delayed job: delayed_job_active_record
quartz: org.quartz quartz.net quartz-scheduler spring-boot-starter-quartz
hangfire: hangfire.core
oban
graphql: @apollo/server @apollo/client @apollo/* apollo-server apollo-server-* apollo-client graphql-yoga graphql-request urql @urql/* graphql-tag graphql-http express-graphql @nestjs/graphql type-graphql @graphql-tools/* mercurius graphene graphene-django graphene_django strawberry strawberry-graphql ariadne github.com/99designs/gqlgen github.com/graphql-go/graphql github.com/graph-gophers/graphql-go webonyx/graphql-php nuwave/lighthouse com.graphql-java graphql.schema org.springframework.graphql spring-boot-starter-graphql hotchocolate hotchocolate.* graphql-ruby async-graphql juniper absinthe image:graphql-engine
apollo: @apollo/* apollo-server apollo-server-* apollo-client
hasura: image:graphql-engine
relay: react-relay relay-runtime relay-compiler
protobuf, protocol buffers: file:*.proto google.golang.org/protobuf protobufjs @bufbuild/* google.protobuf com.google.protobuf
grpc: file:*.proto @grpc/grpc-js @grpc/proto-loader grpc-web nice-grpc grpcio grpcio-tools grpclib google.golang.org/grpc io.grpc grpc/grpc grpc.net.client grpc.aspnetcore grpc.core tonic connectrpc.com/connect
trpc: @trpc/*
soap: node-soap zeep suds
websocket, websockets, web sockets: ws socket.io socket.io-client github.com/gorilla/websocket nhooyr.io/websocket github.com/coder/websocket socketio python-socketio flask-socketio flask_socketio django-channels @nestjs/websockets @fastify/websocket org.springframework.web.socket org.java_websocket spring-boot-starter-websocket cboden/ratchet
qemu: docker/setup-qemu-action
socket.io, socketio: socket.io socket.io-client python-socketio flask-socketio flask_socketio
signalr: @microsoft/signalr microsoft.aspnetcore.signalr
onesignal: @onesignal/* react-onesignal onesignal-node onesignal-expo-plugin react-native-onesignal
pusher: pusher-js pusher/pusher-php-server
styled-components, styled components
emotion: @emotion/*
css-in-js, css in js: styled-components @emotion/* styled-jsx @stitches/react @linaria/core @linaria/react goober jss react-jss @vanilla-extract/css
tailwind, tailwindcss, tailwind css: @tailwindcss/* tailwind-merge tailwindcss-* file:tailwind.config.js file:tailwind.config.ts file:tailwind.config.cjs file:tailwind.config.mjs
bootstrap: react-bootstrap reactstrap bootstrap-vue twbs/bootstrap ngx-bootstrap @ng-bootstrap/ng-bootstrap
material ui, material-ui, mui: @mui/* @material-ui/*
chakra, chakra ui, chakra-ui: @chakra-ui/*
ant design, antd: @ant-design/*
shadcn: file:components.json cmd:shadcn
radix, radix ui: @radix-ui/* radix-ui
sass, scss: node-sass sass-loader sass-embedded file:*.scss file:*.sass
less: less-loader
jquery, jquery ui: jquery-ui @types/jquery
backbone: marionette
angular: @angular/* file:angular.json
angularjs
vue, vue.js, vuejs: @vue/* vuex pinia vue-router nuxt vue-* @vitejs/plugin-vue
nuxt: @nuxt/*
svelte, sveltekit: @sveltejs/*
solid, solidjs, solid.js: solid-js @solidjs/*
preact: @preact/*
~react, react.js, reactjs: react-dom @types/react @vitejs/plugin-react
react query, react-query, tanstack query: @tanstack/react-query
swr
next, next.js, nextjs: next eslint-config-next file:next.config.js file:next.config.ts file:next.config.mjs
remix: @remix-run/*
gatsby: gatsby-*
astro: @astrojs/*
htmx: htmx.org django-htmx
alpine.js, alpinejs: alpinejs
stimulus: @hotwired/stimulus
turbo streams, hotwire: @hotwired/* turbo-rails
~express, express.js, expressjs
fastify: @fastify/* fastify-plugin
koa: @koa/router koa-*
hapi: @hapi/*
nestjs, nest, nest.js: @nestjs/*
hono: @hono/*
flask: flask-* 
~django: djangorestframework django-*
django rest framework, drf: djangorestframework rest_framework
fastapi: fastapi-*
tornado
sanic
aiohttp
requests: types-requests requests-toolbelt requests-oauthlib
httpx: httpx-*
urllib3
~rails, ruby on rails
sinatra
laravel: laravel/* illuminate/* illuminate
symfony: symfony/framework-bundle
eloquent: illuminate/database illuminate\\database\\eloquent laravel/framework
doctrine, doctrine orm: doctrine/* symfony/orm-pack
guzzle: guzzlehttp/guzzle guzzlehttp guzzlehttp/*
twig: twig/* symfony/twig-bundle
blade: illuminate/view eftec/bladeone jenssegers/blade illuminate\\support\\facades\\blade
smarty: smarty/smarty
monolog: monolog/monolog symfony/monolog-bundle
carbon: nesbot/carbon
phpunit: phpunit/phpunit
pest: pestphp/* 
wordpress: image:wordpress johnpbloch/wordpress
swoole: openswoole/* hyperf/*
livewire: livewire/livewire
~spring, spring boot, springboot: org.springframework org.springframework.boot spring-boot-starter spring-boot-starter-*
hibernate, jpa: org.hibernate hibernate-core hibernate-* jakarta.persistence javax.persistence spring-boot-starter-data-jpa org.springframework.data.jpa
mybatis: org.apache.ibatis org.mybatis mybatis-*
jooq: org.jooq
lombok: org.projectlombok
guava: com.google.common com.google.guava
gson: com.google.gson com.google.code.gson
jackson: com.fasterxml.jackson* jackson-*
log4j, log4j2: org.apache.logging.log4j org.apache.log4j log4j-* spring-boot-starter-log4j2
logback: ch.qos.logback logback-*
slf4j: org.slf4j slf4j-*
java.util.logging, jul: java.util.logging
testng: org.testng
mockito: org.mockito mockito-*
powermock: org.powermock
hamcrest: org.hamcrest
assertj: org.assertj assertj-*
junit 4, junit4: org.junit.test org.junit.before org.junit.after org.junit.assert org.junit.runner junit:junit
reactfx: org.reactfx
rxjava: io.reactivex* 
rxjs: redux-observable
webflux, project reactor, reactor: spring-boot-starter-webflux org.springframework.web.reactive reactor.core io.projectreactor
vert.x, vertx: io.vertx
micronaut: io.micronaut
quarkus: io.quarkus quarkus-*
dagger: com.google.dagger dagger.hilt
hilt: dagger.hilt com.google.dagger.hilt
koin: org.koin io.insert-koin
retrofit: com.squareup.retrofit2 retrofit2
okhttp: com.squareup.okhttp3 okhttp3
entity framework, ef core, efcore, entity framework core: microsoft.entityframeworkcore microsoft.entityframeworkcore.* npgsql.entityframeworkcore.postgresql entityframework
dapper
nhibernate: fluentnhibernate
automapper: automapper.extensions.microsoft.dependencyinjection
mediatr: mediatr.*
newtonsoft, newtonsoft.json, json.net: newtonsoft.json
serilog: serilog.*
nlog: nlog.*
autofac: autofac.*
xunit: xunit.*
nunit: nunit3testadapter nunit.*
mstest: mstest.testframework microsoft.visualstudio.testtools.unittesting
moq
activerecord, active record: active_record
sequel
devise: devise-*
rspec: rspec-rails rspec-core rspec-*
minitest
capistrano: capistrano-*
puma
unicorn
sqlalchemy: flask-sqlalchemy flask_sqlalchemy sqlmodel alembic
sqlmodel
django orm: django.db.models
peewee
tortoise, tortoise-orm: tortoise-orm
pony, ponyorm
psycopg2, psycopg: psycopg2-binary psycopg-pool psycopg_pool
asyncpg
pandas: pandas-* geopandas
polars
numpy
scipy
dask: dask-*
spark, pyspark, apache spark: pyspark org.apache.spark image:spark tf:databricks tf:aws_emr* tf:google_dataproc*
pydantic: pydantic-settings pydantic_settings pydantic-core
marshmallow: marshmallow-* flask-marshmallow
attrs: attr
pytest: pytest-*
~unittest
nose, nose2: nose2
tox: file:tox.ini cmd:tox
nox: file:noxfile.py cmd:nox
black: cmd:black action:psf/black
ruff: cmd:ruff action:astral-sh/ruff-action file:ruff.toml ruff-pre-commit
flake8: flake8-* cmd:flake8 file:.flake8
pylint: pylint-* cmd:pylint file:.pylintrc
isort: cmd:isort
mypy: mypy-* cmd:mypy file:mypy.ini
pyright: basedpyright cmd:pyright file:pyrightconfig.json
poetry: poetry-core poetry.core.masonry.api cmd:poetry action:snok/install-poetry
pipenv: cmd:pipenv file:pipfile
conda, anaconda, miniconda: cmd:conda cmd:mamba file:environment.yml action:conda-incubator/setup-miniconda image:miniconda3 image:anaconda3
uv: cmd:uv action:astral-sh/setup-uv image:uv
pip-tools: cmd:pip-compile
beautifulsoup, beautiful soup, bs4: beautifulsoup4 bs4
scrapy: scrapy-*
selenium: selenium-webdriver org.openqa.selenium github.com/tebeka/selenium php-webdriver/webdriver selenium.webdriver image:standalone-chrome image:standalone-firefox image:selenium
puppeteer: puppeteer-core pyppeteer puppeteer-extra puppeteersharp github.com/chromedp/chromedp
playwright: @playwright/test playwright-core microsoft.playwright image:playwright com.microsoft.playwright pytest-playwright
cypress: @cypress/* cypress-* start-server-and-test image:included file:cypress.config.ts file:cypress.config.js action:cypress-io/github-action cmd:cypress
testcafe
tensorflow, keras: tensorflow-* @tensorflow/*
pytorch, torch: torchvision lightning pytorch-lightning
langchain: langchain-* langchain_* @langchain/* github.com/tmc/langchaingo dev.langchain4j langchain4j
llamaindex, llama index, llama-index: llama-index-* llama_index
openai, openai sdk: @azure/openai github.com/openai/openai-go github.com/sashabaranov/go-openai openai-php/client com.openai
pinecone: @pinecone-database/pinecone pinecone-client tf:pinecone
weaviate: weaviate-client weaviate-ts-client image:weaviate
chroma, chromadb: image:chroma
qdrant: @qdrant/js-client-rest qdrant-client qdrant_client image:qdrant
faiss: faiss-cpu faiss-gpu
gorm: gorm.io/gorm gorm.io/driver github.com/jinzhu/gorm gorm.io/*
ent: entgo.io/ent
sqlx: github.com/jmoiron/sqlx
sqlc: cmd:sqlc file:sqlc.yaml
lib/pq, pq: github.com/lib/pq
squirrel: github.com/masterminds/squirrel
gin: github.com/gin-gonic/gin github.com/gin-contrib
echo: github.com/labstack/echo
fiber: github.com/gofiber/fiber
chi: github.com/go-chi/chi
gorilla mux, gorilla/mux: github.com/gorilla/mux
logrus: github.com/sirupsen/logrus
zap: go.uber.org/zap
zerolog: github.com/rs/zerolog
viper: github.com/spf13/viper
cobra: github.com/spf13/cobra
urfave/cli, urfave: github.com/urfave/cli
testify: github.com/stretchr/testify
ginkgo, gomega: github.com/onsi/ginkgo github.com/onsi/gomega
gomock: github.com/golang/mock go.uber.org/mock
wire: github.com/google/wire
fx, uber fx: go.uber.org/fx go.uber.org/dig
pkg/errors: github.com/pkg/errors
go-kit: github.com/go-kit/kit
resty: github.com/go-resty/resty resty.dev
tokio: tokio-*
async-std, async std
actix, actix-web, actix web: actix-web actix-*
axum: axum-*
rocket: rocket_*
warp
diesel: diesel_* diesel-* cmd:diesel file:diesel.toml
sea-orm, seaorm: sea-orm-*
reqwest: reqwest-*
serde: serde_* 
anyhow
thiserror
clap
lodash, lodash-es, underscore/lodash: lodash.* lodash-* lodash/*
underscore, underscore.js: underscore
ramda
immutable, immutable.js, immutablejs
immer
winston: winston-*
bunyan: bunyan-*
log4js
pino: pino-*
morgan
debug
loguru
structlog
sentry: @sentry/* sentry-sdk sentry_sdk github.com/getsentry/sentry-go sentry/sentry-laravel sentry/sentry io.sentry sentry-rails sentry-ruby tf:sentry action:getsentry/action-release
datadog: dd-trace datadog-* @datadog/* ddtrace gopkg.in/datadog/dd-trace-go.v1 com.datadoghq image:datadog-agent image:agent:datadog tf:datadog kind:datadogagent
new relic, newrelic: github.com/newrelic/go-agent com.newrelic tf:newrelic @newrelic/*
prometheus: prom-client prometheus-client prometheus_client github.com/prometheus/client_golang io.prometheus image:prometheus kind:servicemonitor kube-prometheus-stack
grafana: image:grafana tf:grafana
opentelemetry, otel: @opentelemetry/* opentelemetry-* opentelemetry go.opentelemetry.io/otel io.opentelemetry image:opentelemetry-collector image:opentelemetry-collector-contrib
jaeger: jaeger-client image:all-in-one github.com/uber/jaeger-client-go
splunk: image:splunk splunk-sdk tf:splunk
~webpack: webpack-cli webpack-* html-webpack-plugin ts-loader babel-loader file:webpack.config.js file:webpack.config.ts file:webpack.config.cjs cmd:webpack
rollup: @rollup/* rollup-plugin-* file:rollup.config.js file:rollup.config.mjs file:rollup.config.ts cmd:rollup
parcel: parcel-bundler @parcel/* cmd:parcel file:.parcelrc
esbuild: cmd:esbuild
vite: @vitejs/* vite-* file:vite.config.ts file:vite.config.js cmd:vite
rspack: @rspack/*
turbopack
gulp: gulp-* file:gulpfile.js cmd:gulp
grunt: grunt-* file:gruntfile.js cmd:grunt
babel: @babel/* babel-jest babel-loader file:babel.config.js file:.babelrc
swc: @swc/*
create react app, create-react-app, cra: react-scripts cmd:create-react-app
jest: @jest/* ts-jest babel-jest jest-environment-* @types/jest jest-cli jest-mock file:jest.config.js file:jest.config.ts file:jest.config.cjs file:jest.config.mjs cmd:jest
mocha: @types/mocha cmd:mocha file:.mocharc.json file:.mocharc.yml ts-mocha
chai: @types/chai chai-*
jasmine: jasmine-core karma-jasmine
karma: karma-* file:karma.conf.js
ava
sinon: sinon-chai
vitest: @vitest/* cmd:vitest file:vitest.config.ts
enzyme: enzyme-adapter-*
testing library, testing-library, react testing library: @testing-library/*
storybook: @storybook/* cmd:storybook
eslint: @eslint/* eslint-* @typescript-eslint/* typescript-eslint cmd:eslint file:.eslintrc.json file:.eslintrc.js file:.eslintrc.cjs file:eslint.config.js file:eslint.config.mjs file:.eslintrc
tslint: cmd:tslint file:tslint.json
prettier: prettier-* eslint-config-prettier eslint-plugin-prettier cmd:prettier file:.prettierrc file:.prettierrc.json file:prettier.config.js
biome: @biomejs/biome cmd:biome file:biome.json action:biomejs/setup-biome
standardjs: standard
husky: cmd:husky
lerna: @lerna/* file:lerna.json cmd:lerna
nx: @nx/* @nrwl/* file:nx.json cmd:nx action:nrwl/nx-set-shas
turborepo, turbo: turbo file:turbo.json cmd:turbo
bazel: cmd:bazel cmd:bazelisk file:module.bazel file:workspace.bazel file:build.bazel action:bazel-contrib/setup-bazel action:bazelbuild/setup-bazelisk
yarn, yarn classic, yarn berry: cmd:yarn file:.yarnrc.yml file:.yarnrc packagemanager:yarn
~npm: cmd:npm_install packagemanager:npm
pnpm: cmd:pnpm file:pnpm-workspace.yaml action:pnpm/action-setup packagemanager:pnpm
bun: cmd:bun cmd:bunx image:bun action:oven-sh/setup-bun packagemanager:bun bun:*
deno: image:deno action:denoland/setup-deno file:deno.json cmd:deno
ts-node: ts-node-dev
nodemon
pm2: cmd:pm2 cmd:pm2-runtime file:ecosystem.config.js
supervisor, supervisord: cmd:supervisord file:supervisord.conf
passport, passport.js: passport-* @nestjs/passport
auth0: @auth0/* auth0-python github.com/auth0/go-jwt-middleware tf:auth0 express-oauth2-jwt-bearer
okta: @okta/* tf:okta
clerk: @clerk/*
keycloak: keycloak-js @keycloak/* keycloak-connect python-keycloak org.keycloak image:keycloak tf:keycloak
cognito, aws cognito: amazon-cognito-identity-js aws-amplify @aws-sdk/client-cognito-identity-provider tf:aws_cognito*
nextauth, next-auth, auth.js: next-auth @auth/*
jwt, jwts, json web tokens, json web token: jsonwebtoken jose jwt-decode express-jwt pyjwt python-jose github.com/golang-jwt/jwt github.com/dgrijalva/jwt-go firebase/php-jwt io.jsonwebtoken com.auth0.jwt system.identitymodel.tokens.jwt microsoft.aspnetcore.authentication.jwtbearer @nestjs/jwt lcobucci/jwt tymon/jwt-auth djangorestframework-simplejwt flask-jwt-extended flask_jwt_extended
express-session
cookie-session
bcrypt: bcryptjs py-bcrypt golang.org/x/crypto/bcrypt org.mindrot
yup
joi: @hapi/joi
zod: zod-*
ajv: ajv-*
class-validator: class-transformer
io-ts
formik
react hook form, react-hook-form: @hookform/*
stripe: @stripe/* github.com/stripe/stripe-go stripe/stripe-php com.stripe stripe.net
paypal: @paypal/*
braintree: braintree-web
sendgrid: @sendgrid/* github.com/sendgrid/sendgrid-go sendgrid/sendgrid com.sendgrid
mailgun: mailgun.js mailgun/mailgun-php
nodemailer: @types/nodemailer
twilio: com.twilio twilio/sdk github.com/twilio/twilio-go
launchdarkly, launch darkly: launchdarkly-* @launchdarkly/* ldclient github.com/launchdarkly/go-server-sdk tf:launchdarkly
s3, amazon s3, aws s3: @aws-sdk/client-s3 @aws-sdk/lib-storage multer-s3 s3fs github.com/aws/aws-sdk-go-v2/service/s3 software.amazon.awssdk.services.s3 com.amazonaws.services.s3 league/flysystem-aws-s3-v3 awssdk.s3 aws-sdk-s3 tf:aws_s3_bucket*
minio: github.com/minio/minio-go io.minio image:minio
aws sdk, aws-sdk, boto3, boto: @aws-sdk/* aws-sdk boto3 botocore github.com/aws/aws-sdk-go github.com/aws/aws-sdk-go-v2 software.amazon.awssdk com.amazonaws
lambda, aws lambda, lambdas: @types/aws-lambda aws-lambda aws-cdk-lib/aws-lambda github.com/aws/aws-lambda-go com.amazonaws.services.lambda tf:aws_lambda_function file:serverless.yml file:serverless.yaml
serverless, serverless framework: serverless-* file:serverless.yml file:serverless.yaml file:serverless.ts cmd:serverless cmd:sls action:serverless/github-action
sharp
imagemagick: imagemagick gm wand magick cmd:convert cmd:magick rmagick mini_magick image:imagemagick imagick
wkhtmltopdf: pdfkit cmd:wkhtmltopdf wkhtmltopdf-binary wicked_pdf image:wkhtmltopdf knplabs/knp-snappy
three.js, threejs: three @react-three/*
d3, d3.js: d3-*
chart.js, chartjs: chart.js react-chartjs-2
highcharts: highcharts-*
recharts
leaflet: react-leaflet
electron: electron-* @electron/* electron-builder
tauri: @tauri-apps/* tauri-*
capacitor: @capacitor/*
cordova: cordova-*
react native, react-native: react-native-* @react-native/* expo
flutter
expo: expo-* @expo/*
handlebars: express-handlebars handlebars.java
ejs
pug, jade
mustache: pystache
jinja, jinja2: jinja2
nunjucks
mdx: @mdx-js/*
~docker: cmd:docker file:dockerfile file:docker-compose.yml file:compose.yaml
php_codesniffer, php codesniffer, phpcs, phpcbf: squizlabs/php_codesniffer cmd:phpcs cmd:phpcbf
docker compose, docker-compose, compose: file:docker-compose.yml file:docker-compose.yaml file:compose.yaml file:compose.yml cmd:docker-compose
docker swarm, swarm: cmd:docker_swarm
podman: cmd:podman cmd:buildah
kaniko: image:executor image:kaniko
kubernetes, k8s: kind:deployment kind:statefulset kind:daemonset kind:pod kind:ingress cmd:kubectl tf:kubernetes tf:aws_eks_cluster tf:google_container_cluster tf:azurerm_kubernetes_cluster @kubernetes/client-node
eks: tf:aws_eks* cmd:eksctl terraform-aws-modules/eks tf:eks
ecs, fargate, aws ecs: tf:aws_ecs* aws-cdk-lib/aws-ecs tf:ecs action:aws-actions/amazon-ecs-deploy-task-definition
nomad: tf:nomad cmd:nomad image:nomad
helm: file:chart.yaml cmd:helm tf:helm tf:helm_release action:azure/setup-helm kind:helmrelease
helmfile: cmd:helmfile file:helmfile.yaml
kustomize: file:kustomization.yaml file:kustomization.yml cmd:kustomize kind:kustomization
argo cd, argocd, argo: kind:application:argoproj.io kind:applicationset kind:appproject cmd:argocd image:argocd tf:argocd chart:argo-cd chart:argocd-apps
argo workflows: kind:workflow:argoproj.io kind:cronworkflow kind:workflowtemplate
flux, fluxcd: cmd:flux kind:gitrepository kind:helmrelease kind:kustomization:fluxcd.io tf:flux action:fluxcd/flux2
istio, service mesh: kind:virtualservice kind:destinationrule kind:peerauthentication kind:gateway:istio.io cmd:istioctl image:pilot image:proxyv2 kind:istiooperator
linkerd: cmd:linkerd kind:serviceprofile image:linkerd*
consul: tf:consul tf:consul_* image:consul github.com/hashicorp/consul cmd:consul
vault, hashicorp vault: hvac node-vault github.com/hashicorp/vault org.springframework.vault tf:vault image:vault cmd:vault action:hashicorp/vault-action kind:vaultauth kind:vaultstaticsecret
sealed secrets, sealed-secrets: kind:sealedsecret cmd:kubeseal
external secrets, external-secrets: kind:externalsecret kind:secretstore kind:clustersecretstore
sops: cmd:sops file:.sops.yaml tf:sops
knative: kind:service:knative.dev
keda: kind:scaledobject kind:scaledjob
karpenter: kind:nodepool kind:provisioner
cert-manager, cert manager: kind:certificate kind:issuer kind:clusterissuer
nginx: image:nginx image:nginx-unprivileged file:nginx.conf cmd:nginx
ingress-nginx, nginx ingress, ingress nginx: image:controller:ingress-nginx
traefik: image:traefik kind:ingressroute file:traefik.yml
haproxy: image:haproxy file:haproxy.cfg
caddy: image:caddy file:caddyfile
envoy: image:envoy
kong: image:kong tf:kong kind:kongplugin
apache, apache httpd, httpd: image:httpd file:httpd.conf cmd:apache2ctl
varnish: image:varnish
airbyte
terraform: tf:* cmd:terraform cmd:tofu action:hashicorp/setup-terraform image:terraform file:main.tf
terragrunt: cmd:terragrunt file:terragrunt.hcl
opentofu, tofu: cmd:tofu action:opentofu/setup-opentofu
pulumi: @pulumi/* pulumi-* pulumi_* github.com/pulumi/pulumi com.pulumi file:pulumi.yaml cmd:pulumi action:pulumi/actions
cdk, aws cdk: aws-cdk-lib @aws-cdk/* constructs aws_cdk software.amazon.awscdk file:cdk.json cmd:cdk
cloudformation, cloud formation: action:aws-actions/aws-cloudformation-github-deploy tf:aws_cloudformation_stack
sam, aws sam: cmd:sam file:samconfig.toml action:aws-actions/setup-sam
crossplane: kind:composition kind:compositeresourcedefinition
ansible: cmd:ansible cmd:ansible-playbook file:ansible.cfg image:ansible*
chef: cmd:knife cmd:chef-client file:berksfile
puppet: cmd:puppet file:puppetfile
saltstack, salt: cmd:salt
packer: cmd:packer tf:packer action:hashicorp/setup-packer
vagrant: cmd:vagrant file:vagrantfile
jenkins: file:jenkinsfile image:jenkins
circleci, circle ci: file:.circleci/config.yml image:cimg/*
travis, travis ci: file:.travis.yml
gitlab ci, gitlab-ci, gitlab: file:.gitlab-ci.yml
github actions: file:.github/workflows/*
azure pipelines, azure devops: file:azure-pipelines.yml
bitbucket pipelines: file:bitbucket-pipelines.yml
drone, drone ci: file:.drone.yml image:drone
buildkite: file:.buildkite/pipeline.yml action:buildkite/*
teamcity
tekton: kind:pipeline kind:task:tekton.dev kind:pipelinerun
dependabot: file:.github/dependabot.yml
renovate: file:renovate.json file:.renovaterc action:renovatebot/github-action image:renovate
codecov: codecov/codecov-action @codecov/*
coveralls: coverallsapp/github-action
sonarqube, sonarcloud, sonar: action:sonarsource/* image:sonarqube file:sonar-project.properties tf:sonarcloud
snyk: snyk/actions cmd:snyk file:.snyk
trivy: aquasecurity/trivy-action cmd:trivy image:trivy
super-linter, super linter: github/super-linter super-linter/super-linter
semantic-release, semantic release: @semantic-release/* cycjimmy/semantic-release-action cmd:semantic-release file:.releaserc file:.releaserc.json
changesets: @changesets/* changesets/action
release-please, release please: google-github-actions/release-please-action googleapis/release-please-action
flyway: org.flywaydb flyway-* image:flyway cmd:flyway flyway-core
liquibase: org.liquibase image:liquibase cmd:liquibase liquibase-*
alembic: cmd:alembic file:alembic.ini
goose: github.com/pressly/goose cmd:goose
golang-migrate: github.com/golang-migrate/migrate image:migrate
atlas: ariga.io/atlas cmd:atlas file:atlas.hcl
dbt: dbt-* dbt-core cmd:dbt file:dbt_project.yml
fivetran: tf:fivetran
snowflake: snowflake-sdk snowflake-connector-python snowflake.connector tf:snowflake
bigquery, big query: @google-cloud/bigquery google-cloud-bigquery google.cloud.bigquery cloud.google.com/go/bigquery tf:google_bigquery*
redshift: tf:aws_redshift* redshift_connector redshift-connector
rds: tf:aws_db_instance tf:aws_rds* tf:rds
aurora: tf:aws_rds_cluster tf:aurora*
cloudflare, cloudflare workers: wrangler @cloudflare/* file:wrangler.toml cmd:wrangler tf:cloudflare
vercel: @vercel/* file:vercel.json cmd:vercel tf:vercel
netlify: @netlify/* netlify-cli file:netlify.toml cmd:netlify tf:netlify
heroku: cmd:heroku tf:heroku akhileshns/heroku-deploy
fly.io, fly: file:fly.toml cmd:flyctl superfly/flyctl-actions
gunicorn: cmd:gunicorn
uvicorn: cmd:uvicorn
uwsgi: cmd:uwsgi file:uwsgi.ini
hypercorn: cmd:hypercorn
gevent: gevent-websocket
eventlet
multiprocessing
asyncio
threading
alpine, alpine linux, alpine images, alpine image: image:alpine image:*:*alpine*
debian: image:debian
ubuntu: image:ubuntu
distroless: image:gcr.io/distroless/*
centos: image:centos
make, makefile, makefiles: cmd:make file:makefile
just: cmd:just file:justfile
gradle: cmd:gradle cmd:gradlew file:build.gradle file:build.gradle.kts gradle/actions
maven: cmd:mvn cmd:mvnw file:pom.xml
sbt: file:build.sbt cmd:sbt
cocoapods: file:podfile cmd:pod
carthage: file:cartfile cmd:carthage
alamofire
realm: @realm/* realmswift io.realm
core data, coredata: coredata
rxswift: rxcocoa
swinject
`;
var GROUPS = {
  "orm, orms, an orm, object relational mapper": "prisma, drizzle, typeorm, sequelize, mikro-orm, objection, sqlalchemy, django orm, peewee, tortoise, gorm, ent, eloquent, doctrine, hibernate, entity framework, activerecord, diesel, sea-orm",
  "message broker, message queue, message bus": "kafka, rabbitmq, nats, sqs, pulsar",
  "state management library, state library, global state library, global store": "redux, mobx, zustand, jotai, recoil",
  "css framework": "tailwind, bootstrap",
  "date library, date libraries": "moment, dayjs, luxon, date-fns",
  "utility library": "lodash, underscore, ramda"
};
var index = null;
var longest = 1;
function build() {
  const map = /* @__PURE__ */ new Map();
  const put = (name, e) => {
    map.set(name, e);
    longest = Math.max(longest, name.split(" ").length);
  };
  for (const raw of TABLE.split("\n")) {
    if (!raw.trim()) continue;
    const inPassing = raw.startsWith("~");
    const at = raw.indexOf(": ");
    const head = (at < 0 ? raw : raw.slice(0, at)).replace(/^~/, "");
    const also = at < 0 ? [] : raw.slice(at + 2).trim().split(/\s+/).filter(Boolean);
    const names2 = head.split(",").map((n) => n.trim()).filter(Boolean);
    const entry = { names: names2, also, inPassing };
    for (const n of names2) put(n, entry);
  }
  for (const [heads, members] of Object.entries(GROUPS)) {
    const names2 = heads.split(",").map((n) => n.trim());
    const all = members.split(",").map((m) => m.trim());
    const entry = { names: [], also: all.flatMap((m) => [...(map.get(m)?.names ?? []).filter((n) => !n.includes(" ")), ...map.get(m)?.also ?? []]), inPassing: false };
    for (const n of names2) put(n, entry);
  }
  return map;
}
function libraryNamed(name) {
  return (index ??= build()).get(name);
}
var longestName = () => {
  index ??= build();
  return longest;
};

// src/core/tripwires.ts
var KINDS = /* @__PURE__ */ new Set(["pkg", "npm", "pypi", "go", "composer", "php", "java", "maven", "gem", "crate", "nuget", "hex", "pub", "swift", "c", "image", "action", "tf", "chart", "kind", "cmd", "sys", "file", "packagemanager"]);
var KIND_ALIASES = {
  package: "pkg",
  node: "npm",
  js: "npm",
  python: "pypi",
  pip: "pypi",
  golang: "go",
  packagist: "composer",
  rubygems: "gem",
  ruby: "gem",
  cargo: "crate",
  rust: "crate",
  dotnet: "nuget",
  csharp: "nuget",
  docker: "image",
  container: "image",
  actions: "action",
  uses: "action",
  terraform: "tf",
  provider: "tf",
  module: "tf",
  resource: "tf",
  helm: "chart",
  k8s: "kind",
  command: "cmd",
  apt: "sys",
  brew: "sys"
};
var FAMILY = { java: ["java", "maven"], maven: ["maven", "java"], php: ["php", "composer"], composer: ["composer", "php"] };
var FILEISH = /* @__PURE__ */ new Set(["image", "tf", "kind", "cmd", "file", "packagemanager", "chart", "sys", "action"]);
var specs = /* @__PURE__ */ new Map();
function parseSpec(raw) {
  let s = specs.get(raw);
  if (s === void 0) {
    const at = raw.indexOf(":");
    const k = at > 0 ? raw.slice(0, at).toLowerCase() : "";
    const kind = KINDS.has(k) ? k : KIND_ALIASES[k];
    s = kind && raw.length > at + 1 ? { kind, name: raw.slice(at + 1).trim().toLowerCase() } : null;
    if (s && (s.kind === "image" || s.kind === "kind") && s.name.includes(":")) {
      const i = s.name.indexOf(":");
      s = { kind: s.kind, name: s.name.slice(0, i), qual: s.name.slice(i + 1) };
    }
    if (specs.size > 2e4) specs.clear();
    specs.set(raw, s);
  }
  return s;
}
var globs = /* @__PURE__ */ new Map();
function like(text, glob) {
  if (!glob.includes("*")) return text === glob;
  let re = globs.get(glob);
  if (!re) globs.set(glob, re = new RegExp(`^${glob.split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`));
  return re.test(text);
}
var under = (text, name, sep) => like(text, name) || !name.endsWith("*") && text.startsWith(name + sep);
var WIDE_GROUP = /^(?:org\.(?:springframework|apache|eclipse|jetbrains)|com\.(?:google|amazonaws|github|microsoft|azure)|software\.amazon\.awssdk|io\.quarkus|io\.micronaut|jakarta|javax|androidx(?:\.\w+)*)(?:\.\w+)?$/;
var PACKERS = /^(?:bitnami\w*|library|linuxserver|docker|amd64|arm64v8|cimg|circleci|ubuntu|rapidfort|chainguard|public)$/;
var forked = (name, want) => {
  const w = want.split("/"), n = name.split("/");
  return w.length === 2 && !want.includes("*") && n.length > 1 && !PACKERS.test(w[0]) && w[1].length > 4 && !PLAIN.has(w[1]) && n.at(-1) === w[1];
};
function factMatches(spec, fact, itself = false) {
  const name = fact.name.toLowerCase();
  if (fact.kind === "host") {
    const own = spec.name.replace(/^@/, "").split(/[/:]/)[0];
    return (spec.kind === "pkg" || spec.kind === "npm" || spec.kind === "pypi") && own.length > 3 && !spec.name.includes("*") && !PLAIN.has(own) && !HOMONYMS.has(own) && name.split(".").at(-2) === own;
  }
  if (name.startsWith("docker.io/") && !spec.name.startsWith("docker.io/")) return false;
  if (!itself && LIBRARY.has(spec.kind) && !spec.name.includes("*") && inside(spec, fact, name)) return true;
  if (spec.kind === "pkg") return FILEISH.has(fact.kind) ? named(fact, name, spec.name) : named(fact, name, spec.name);
  if (!(FAMILY[spec.kind] ?? [spec.kind]).includes(fact.kind)) return false;
  switch (fact.kind) {
    case "image": {
      const last = name.slice(name.lastIndexOf("/") + 1);
      if (!(like(last, spec.name) || like(name, spec.name) || name.endsWith(`/${spec.name}`) || forked(name, spec.name))) return false;
      if (!spec.qual) return true;
      const tag = fact.qual ?? "latest";
      return like(tag, spec.qual) || tag.startsWith(`${spec.qual}-`) || tag.startsWith(`${spec.qual}.`) || name.split("/").includes(spec.qual);
    }
    case "kind":
      return like(name, spec.name) && (!spec.qual || !!fact.qual?.includes(spec.qual));
    case "file": {
      const last = name.slice(name.lastIndexOf("/") + 1);
      return spec.name.includes("/") ? like(name, spec.name) || name.endsWith(`/${spec.name}`) : like(last, spec.name) || spec.name === "dockerfile" && last.startsWith("dockerfile.");
    }
    case "action":
      return under(name, spec.name, "/") || !spec.name.includes("/") && named(fact, name, spec.name);
    case "tf":
      return tfNamed(name, spec.name);
    case "go":
      return under(name, spec.name, "/");
    case "pypi":
      return under(dist(name), dist(spec.name), ".");
    case "crate":
      return like(dist(name), dist(spec.name));
    case "java": {
      const [group = "", artifact = ""] = spec.name.split(":");
      return under(name, group, ".") && (!artifact || !WIDE_GROUP.test(group) || artifact.split("-").filter((w) => !group.includes(w) && !/^(?:core|api|all|impl|clients?|boot|starter)$/.test(w)).every((w) => name.includes(w)));
    }
    case "nuget":
    case "hex":
      return under(name, spec.name, ".");
    case "maven":
      return mavenNamed(name, spec.name);
    case "php":
      return under(name.replace(/\//g, "\\"), spec.name.replace(/\//g, "\\"), "\\");
    default:
      return under(name, spec.name, "/");
  }
}
var LIBRARY = /* @__PURE__ */ new Set(["pkg", "npm", "pypi", "composer", "maven", "gem", "crate", "nuget"]);
var ABOUT = /(?:^|[-_.])(?:eslint|no|not|dont|without|from|to|vs|replace|migrate|migration|codemod|mock|fake)(?:[-_.]|$)/;
var BUILTIN = /* @__PURE__ */ new Set(["echo", "test", "time", "set", "read", "wait", "source", "export", "exit", "cd", "printf", "true", "false", "eval", "exec", "command", "date", "find", "sort", "cut", "join", "split", "make", "install", "watch", "clear", "env"]);
var RUNS_AS = /^(?:cp|docker)-|-(?:server|stack|stack-server|cluster|sentinel|ha|broker|community|enterprise|oss)$/g;
function inside(spec, fact, name) {
  if (fact.kind === "cmd" && BUILTIN.has(name)) return false;
  if (spec.name.startsWith("@") || spec.name === "npm") return false;
  const own = spec.name.split(/[/:\\]/).pop(), flat = own.replace(/[^a-z0-9]/g, "");
  if (flat.length < 3) return false;
  if (fact.kind === "cmd") return name === own;
  if (fact.kind === "setting") return dist(name) === dist(own) || name.replace(/\d+$/, "") === own;
  if (fact.kind === "file") {
    const last = name.slice(name.lastIndexOf("/") + 1), dot = `.${own}`;
    if (last === dot || last === `${dot}rc` || [`${dot}.`, `${dot}rc.`].some((s) => last.startsWith(s) && !last.slice(s.length).includes("."))) return true;
    return last.startsWith(`${own}.config.`) || !name.includes("/") && [".yml", ".yaml", ".toml", ".ini", ".neon", ".json"].some((e) => last === own + e);
  }
  if (fact.kind === "image") return spec.kind === "pkg" && name.slice(name.lastIndexOf("/") + 1).replace(RUNS_AS, "") === own;
  if (flat.length < 5 || PLAIN.has(own) || HOMONYMS.has(own) || !["npm", "gem", "composer", "crate", "nuget", "maven", "pypi"].includes(fact.kind)) return false;
  if (spec.kind !== "pkg" && !(FAMILY[spec.kind] ?? [spec.kind]).includes(fact.kind)) return false;
  const part = name.split(/[/:]/).pop();
  if (ABOUT.test(part) || fact.kind === "pypi" && !part.includes("-")) return false;
  const bits = part.split(/[-_.]/);
  return bits.some((_, i) => i > 0 && bits.slice(i).join("") === flat);
}
var dist = (s) => s.replace(/_/g, "-");
function mavenNamed(name, want) {
  const [group = "", artifact = ""] = name.includes(":") ? name.split(":") : ["", name];
  if (want.includes(":")) return like(name, want);
  return group !== "" && under(group, want, ".") || like(artifact, want) || !name.includes(":") && under(name, want, ".");
}
function tfNamed(name, want) {
  if (want.includes("*") || want.includes("/")) return like(name, want) || name.startsWith(`${want}/`) || name.includes(`/${want}/`);
  return name === want || name.startsWith(`${want}_`) || name.split(/[/:]+/).some((seg) => seg === want || seg === `terraform-aws-${want}` || seg === `${want}.git`);
}
function named(fact, name, want) {
  if (want.includes("*")) return like(name, want) || like(dist(name), dist(want));
  const bare = /^[\w-]+$/.test(want);
  switch (fact.kind) {
    case "npm":
      return under(name, want, "/") || bare && (name.startsWith(`@${want}/`) || name.startsWith(`${want}-`) || name.startsWith(`${want}.`));
    case "pypi":
      return under(dist(name), dist(want), ".");
    case "go": {
      if (under(name, want, "/")) return true;
      if (!bare) return false;
      const seg = name.split("/");
      return seg[0].includes(".") && seg.slice(1, 3).some((s) => s.replace(/\.v\d+$/, "") === want || s === `go-${want}` || s === `${want}-go`);
    }
    case "composer":
      return under(name, want, "/") || bare && name.split("/").includes(want);
    case "php": {
      const n = name.split("\\");
      return under(name, want.replace(/\//g, "\\"), "\\") || bare && n[0] === want;
    }
    case "java": {
      if (under(name, want, ".")) return true;
      if (!bare) return false;
      const n = name.split(".");
      return n.length > 2 && (n[1] === want || /^(?:apache|springframework|google|amazonaws|jetbrains|eclipse|github)$/.test(n[1]) && n[2] === want);
    }
    case "maven": {
      const [g = "", a = ""] = name.includes(":") ? name.split(":") : ["", name];
      const own = g.split(".");
      return mavenNamed(name, want) || bare && (a.startsWith(`${want}-`) || own[1] === want || own.length > 2 && own.at(-1) === want);
    }
    case "nuget":
    case "hex":
      return under(name, want, ".");
    case "gem":
      return name === want || dist(name) === dist(want) || name.startsWith(`${want}/`) || bare && name.startsWith(`${want}-`);
    case "crate":
      return dist(name) === dist(want) || bare && dist(name).startsWith(`${dist(want)}-`);
    case "pub":
    case "swift":
      return name === want || name.startsWith(`${want}/`) || bare && name.startsWith(`${want}_`);
    case "c":
      return name.split("/")[0] === want || name === `${want}.h`;
    case "image": {
      const seg = name.split("/");
      return name === want || bare && (seg.at(-1) === want || seg.length > 1 && seg.at(-2) === want);
    }
    case "action": {
      const [owner = "", repo = ""] = name.split("/");
      return under(name, want, "/") || bare && (owner === want || [want, `${want}-action`, `setup-${want}`, `action-${want}`, `gh-${want}`, `install-${want}`].includes(repo));
    }
    case "tf":
      return tfNamed(name, want);
    case "cmd":
      return name === want && !BUILTIN.has(name);
    case "chart":
    case "packagemanager":
      return name === want;
    case "sys":
      return name === want || bare && name.startsWith(`${want}-`);
    default:
      return false;
  }
}
var PLAIN = new Set("a also outline about abstract access account action actions active actor actors adapter admin advisory agent aggregate ajax alert alias all always amd analysis annotation annotations any api apis app apps application approach archive array arrays assert assertions async atomic attribute audit auth authentication authorization auto automatic background backend backup base bash batch big binary block blocking blog bot both branch branches browser buffer build builds builtin bundle bus button bytes c cache caches caching call callback callbacks catalog central certificate chain channel channels char chat check checks child choice chunk class classes cli client clients clock cloud cluster code codegen collection collections column columns command commands comment comments common compiler complete component components composition concurrency conf config configs configuration connection connections console constant constants constraint constraints container containers content context contexts contract controller controllers convention cookie cookies copy core cors count counter coverage cpu cqrs crash cron cross css csv current custom daemon daily dashboard data database databases dataclass dataclasses date dates datetime debug decimal decorator decorators default defaults defer delete deploy deployment design desktop dev development device dict dictionary diff digest direct directory disable disk dispatch distributed dns do doc document documents docs domain dom dotenv double draft driver drivers dry dto dynamic each eager early edge editor either element email embedded empty encoding encryption endpoint endpoints engine enum enums environment error errors event events exception exceptions exec execution existing exit expires export exports expression extension external factory fallback false fast feature features fetch field fields file files filter fix flag flags flat float folder folders fork form format forms framework frontend full function functions gateway general generated generator generators generic generics getters git github global globals go goroutine goroutines graph grid group guard guards guid handler handlers hash header headers health helper helpers history hook hooks host hosting html http https hybrid icon id ids image images immutable implicit import imports in-memory index indexes info inheritance init inline inner input instance instances int integer integration interface interfaces internal io iterator java javascript job jobs join json key keys kind kotlin language layer layers layout lazy lib library limit line link linear linter list lists live loader local locale localization lock locks log logger logging logic login logs long loop loops macro macros mail main manager manual map maps mapper mapping markdown math memory menu merge message messages messaging metadata method methods metrics micro microfrontend microfrontends microservice microservices middleware migration migrations mixin mixins mobile mock mocks modal model models module modules monad monitoring monolith monorepo mount multi mutable mutex mvc mvp naming native nested network networking new nightly node none normal nosql notification null nullable number object objects observer offline offset old one online open operator optimistic option optional options os other override own package packages page pages pagination parallel parser partial partitioning password passwords path paths pattern patterns pdf per performance permission persistent pipeline pipelines plain platform plugin plugins pod pods pointer policy polling polymorphism pool pooling port ports private process processes production profile program project promise promises properties property protocol prototype provider providers proxy proxies public pull push python query querying queue queues quick random rate raw read reader reading readme rebase record records recursion recursive reducer ref reference reflection regex region registry relational relative release remote render rendering repo repos repository repositories request requests-per response rest result results retry retries return reverse review rich role roles root route router routers routes routing row rpc ruby rule rules runner runners runtime rust saga scalar schedule scheduled scheduler schema schemas scope script scripts sdk search secret secrets security select self separate sequence serial serialization server servers service services session sessions setter setters shadow shard sharding shared shell sidecar sidecars signal signals simple single singleton singletons site size slice snapshot snapshots soap-style socket sockets source space spec speed split spreadsheet sql ssr standard state stateful stateless static statistics status step storage store stored stream streaming streams strict string strings struct structs style styles subclass subdomain submodule submodules subprocess subscription suite swagger-only switch symbol sync synchronous syntax syslog system systems tab table tables tag tags target task tasks team template templates tenant terminal test testing tests text theme thread threading-model threads three throw time timeout timer timers timestamps timezone token tokens tool tools total trace tracing traffic transaction transactions transfer tree trigger triggers true trunk try tuple two type types typescript ui unicode union unique unit unit-tests universal update upload uploads url urls user users util utility utilities utils uuid uuids validation validator value values var variable variables vendor version versions video view views virtual volume volumes wait warning web webhook webhooks weekly widget window windows worker workers workflow workflows workspace workspaces wrapper wrappers write writer xml yaml zero zip nothing something everything anything status-quo bff ddd tdd bdd etl elt cdn dsl orm odm spa pwa vpn vm vms iac ide mfa sso oidc oauth oauth2 saml rbac abac utc gmt ssh ftp sftp tcp udp http2 http3 grpc-web-like json-schema css-modules in-house homegrown home-grown build-time run-time copy-paste hand-written handwritten hand-rolled off-the-shelf third-party open-source closed-source server-side client-side event-driven event-sourcing blue-green trunk-based long-lived short-lived multi-tenant single-tenant multi-region single-region read-only write-only top-level low-level high-level per-request per-user per-tenant key-value real-time realtime".split(" "));
var VERBS = /^(?:(?:keep(?:ing)?|continu\w+|stay(?:ing)?|stick(?:ing)?)\s+(?:on\s+|with\s+|to\s+)?(?:using\s+)?|(?:us(?:e|ing)|adopt(?:ing)?|add(?:ing)?|introduc\w+|pull(?:ing)?\s+in|bring(?:ing)?\s+in|install(?:ing)?|try(?:ing)?|go(?:ing)?\s+(?:with|for)|rely(?:ing)?\s+on|depend(?:ing)?\s+on|run(?:ning)?(?:\s+on)?|deploy(?:ing)?|host(?:ing)?|pick(?:ing)?|choos\w+|import(?:ing)?|considered?|evaluated?|switch(?:ing)?\s+to|mov(?:e|ing)\s+to|migrat(?:e|ing)\s+to|build(?:ing)?\s+on|set(?:ting)?\s+up|spin(?:ning)?\s+up|writ(?:e|ing)|call(?:ing)?|plain|a|an|the|another|full|self-hosted|managed|hosted|standalone|vanilla|pure|just|only|simply|something\s+like)\s+)/i;
var REFUSAL = /^(?:not|no|don'?t|do not|never|stop\w*|avoid\w*|remov\w+|drop(?!down|box)\w*|delet\w+|ban\w*|without|disabl\w+|get(?:ting)? rid|(?:mov|migrat|switch)\w*\s+(?:away|off))(?![\w-])/i;
var REWORK = /^(?:upgrad\w+|downgrad\w+|updat\w+|bump\w*|pin(?:ning|ned)?|patch\w*|fork\w*|wrap\w*|extend\w*|vendor\w*|configur\w+|tun(?:e|ing)|fix\w*|refactor\w*|renam\w+|split\w*|limit\w*)(?![\w-])/i;
var OWN_BUILD = /(?:^|\s)(?:our own|my own|its own|own|custom(?:-built)?|hand-?written|hand[- ]?rolled|home-?grown|in-house|from scratch|bespoke|thin wrapper|(?:small|shared|common)?\s*wrapper|clone of|alternative to|replacement for|abstraction over|adapter for)(?=\s|$)/i;
var REASON = /\s+[-–—]+\s+|\s*[;–—]\s*|:\s+|\.(?=\s+\S)|\.\s*$|\s*,\s*(?=(?:it|its|it's|we|they|which|because|since|as|but|so|too|not|no|would|does|doesn't|needs?|adds?|has|is|was|were|and\s+(?:it|we|the))\b)|\s+(?=(?:because|since|as\s+(?:it|they|we)|but|so\s+that|due\s+to|given|until|unless|if|when|while|where|which|that|is|was|were|are|would|will|needs?|adds?|makes?|brings?|costs?|requires?|gave|had|has|have|does|doesn't|can't|cannot|couldn't|won't)\s)|\s+(?=(?:כי|מפני|משום|בגלל)(?:\s|$))/i;
var COMPARED = /[\s(]+(?:instead\s+of|rather\s+than|in\s+place\s+of|on\s+top\s+of|as\s+opposed\s+to|over(?!\s+(?:http|https|tcp|udp|the\s+wire)\b)|versus|vs\.?|compared\s+(?:to|with)|around|alongside|next\s+to|besides|behind|under|against|without|before|after|במקום|לצד|ליד)(?=\s|$)|\s*[,(]\s*not\s+/i;
var SERVES = /\s+(?:for|of|from|per|between|inside|within|across|until|during|at)\s+/i;
var LIST = /\s*(?:,|\/(?=\s)|(?<=\s)\/|\||\+|&|\s(?:and|or|plus|with|via|using|through|on|in|to|by|like|e\.g\.|such as|ו|או)\s)\s*/i;
var clean = (t) => t.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*\*|__|["“”]/g, "").replace(/\s+/g, " ").trim().replace(/^(?:option\s+\w+|alternative\s+\w+|rejected|considered|ruled out|\d+|[a-z])\s*[.:)]\s+/i, "").replace(/^rejected\s+/i, "");
var token = (t) => t.replace(/^[`'(\[]+|[`')\],.:;!?]+$/g, "").replace(/['’]s$/, "").replace(/(?<=\w)-(?:encrypted|based|backed|managed|style|powered|driven)$/i, "");
var unprefix = (t) => t.replace(/^[֐-׿]+-(?=[A-Za-z@])/, "");
var wordsOf = (t) => t.replace(/,(?=\s|$)/g, " , ").split(/\s+/).map((w) => JOINS.test(w) ? w : token(unprefix(w))).filter(Boolean);
var JOINS = /^(?:[,/+&|]|and|or|plus|with|via|using|ו|או)$/i;
function listed(words) {
  const out = [];
  for (let i = 0; i < words.length; ) {
    let hit = null;
    for (let n = Math.min(longestName(), words.length - i); n > 0 && !hit; n--) {
      const name = words.slice(i, i + n).join(" ").toLowerCase();
      const entry = libraryNamed(name) ?? (n === 1 && name.endsWith(".js") ? libraryNamed(name.slice(0, -3)) : void 0);
      if (name === "apache" && /^[A-Z]/.test(words[i + 1] ?? "")) continue;
      if (entry && !homonym(words, i, n)) hit = { entry, name, at: i, words: n };
    }
    if (!hit && words[i].includes("/") && !/^[@.]|\.\w+\//.test(words[i])) {
      for (const part of words[i].split("/")) {
        const entry = libraryNamed(part.toLowerCase());
        if (entry) out.push({ entry, name: part.toLowerCase(), at: i, words: 1 });
      }
    }
    if (hit) out.push(hit);
    i += hit?.words ?? 1;
  }
  return out;
}
var HOMONYMS = new Set("got debug warp just make black next relay echo chi wire rocket clap puma sequel solid turbo atlas goose ent fx drone chef puppet salt sam lambda helm envoy flux argo consul vault nomad packer spark dask motor less emotion angular compose supervisor heritage agenda standard carbon twig blade pest guard swarm hapi sharp realm expo devise express requests attrs nose tox fly apollo aurora snowflake prefect temporal kong caddy yarn bun uv ava chai enzyme immer reactor dagger wire unicorn oban quartz stimulus astro remix electron rest pony huey viper cobra zap gin fiber iris beam pulsar nats serverless apache maven sinon karma ember mustache pug jade parcel buffalo sass gulp grunt babel nox luigi rq got ky joi moment underscore blade doctrine".split(" "));
function homonym(words, i, n) {
  if (n > 1 || !HOMONYMS.has(words[i].toLowerCase())) return false;
  if (i === 0 && words.length > 2 && /^[a-z]{2,}$/.test(words[1]) && !JOINS.test(words[1])) return true;
  if (words.length === 1 || i === 0 || JOINS.test(words[i - 1])) return false;
  return words[i] === words[i].toLowerCase();
}
var NEGATORS = /^(?:not|no|never|without|instead|than|over|dropp?(?:ed|ing)?|drops|remov\w+|replac\w+|retir\w+|avoid\w*|away|off|from|ban\w*|stop\w*|reject\w*|deprecat\w*|ditch\w*|rid|versus|vs|against|beats|don't|isn't|aren't|ו?(?:במקום|בלי|לא|ללא))$/i;
var TURNED_DOWN = /^(?:(?:is|are|was|were|stays?|has|have)\s+(?:been\s+)?(?:now\s+|also\s+)?(?:out|not|no|never|gone|banned|forbidden|rejected|dropped|removed|retired|ruled|excluded|deprecated)|isn't|aren't|wasn't|(?:must|may|should|will|can)\s+not)(?![\w-])/i;
var PICKED = /^(?:us(?:e|es|ing)|adopt(?:s|ed|ing)?|need(?:s|ed)?|requires?|chose|chosen|pick(?:ed|s)?|keep(?:s|ing)?|kept|on|via|by|through)$/i;
function chosenNames(d) {
  const entries = /* @__PURE__ */ new Set(), words = /* @__PURE__ */ new Set();
  const kept = [];
  const turned = new Set((d.alternatives_rejected ?? []).flatMap((a) => wordsOf(clean(a)).map((w) => w.toLowerCase())));
  const decided = clean(d.decision ?? ""), lead = /^.*?[.!?](?=\s|$)/.exec(decided)?.[0] ?? decided;
  const clauses = (t, first) => t.split(/[.;:!?](?=\s|$)|\s[-–—]\s|[()]/).map((clause) => ({ clause, first }));
  for (const { clause, first } of [...clauses(`${clean(d.title ?? "")}. ${lead}`, true), ...clauses(decided.slice(lead.length), false)]) {
    const ws = clause.split(/\s+/).filter(Boolean);
    const told = (i) => turned.has(token(unprefix(ws[i])).toLowerCase()) && (/^(?:used|had)$/i.test(ws[i - 1] ?? "") || TURNED_DOWN.test(ws.slice(i + 1).join(" ").replace(/^(?:(?:and|or|,|\/)\s+(?:\S+\s+){1,4}?)*(?=(?:is|are|was|were|isn't|aren't)\s)/i, "")) || !first && !ws.slice(Math.max(0, i - 2), i).some((w) => PICKED.test(token(w))));
    const negated = ws.map((_, i) => told(i) || ws.slice(Math.max(0, i - 4), i).some((w, k, before) => NEGATORS.test(token(w)) && !before.slice(k + 1).some((x, j) => /,$/.test(x) || /^(?:to|with|by|and|but|use|using)$/i.test(x) && !(j === 0 && /^us/i.test(x)) && /^(?:from|replac\w+|remov\w+|dropp?\w*|not|no)$/i.test(token(w)))));
    const plain = ws.map((w) => token(unprefix(w)));
    for (const f of listed(plain)) if (!negated[f.at]) entries.add(f.entry);
    plain.forEach((w, i) => {
      if (!negated[i] && w) words.add(w.toLowerCase());
    });
    kept.push(plain.filter((_, i) => !negated[i]).join(" "));
  }
  return { entries, words, text: kept.join(". ") };
}
var names = (e) => e.names.filter((n) => !n.includes(" "));
var toSpec = (n) => parseSpec(n) ? n : `pkg:${n}`;
var specsOf = (e) => [...names(e), ...e.also].map(toSpec);
function subjects(alternative) {
  const text = clean(alternative);
  const swap = /\b(?:replac(?:e|ing)\s+.+?\s+(?:with|by)|(?:mov|migrat|switch)(?:e|ing)?\s+from\s+.+?\s+to)\s+(.+)$/i.exec(text);
  const parts = (swap ? swap[1] : text).split(REASON).map((p) => p?.trim()).filter(Boolean);
  let subject = (parts[0] ?? "").split(COMPARED)[0];
  const paren = /\(([^)]*)\)/.exec(subject);
  const examples = paren && paren[1].split(/,|\/|\bor\b|\band\b|\be\.g\.|\blike\b/).every((p) => {
    const w = wordsOf(p);
    return !w.length || w.length <= 2 && (listed(w).length > 0 || /[`]|\w_\w/.test(p));
  }) ? paren[1] : "";
  subject = subject.replace(/\([^)]*\)?/g, " ").replace(/\s+/g, " ").trim();
  if (parts[1] && !listed(wordsOf(subject)).length && wordsOf(subject).length <= 3 && /^\S[^:]*:\s/.test(text) && listed(wordsOf(parts[1]).slice(0, 3)).some((f) => f.at === 0)) subject = parts[1].split(COMPARED)[0];
  return { subject, examples };
}
var IMAGES = /\b(?:server|docker|container|base)?\s*images?$/i;
var stripped = (s) => {
  for (let was = ""; was !== s; ) {
    was = s;
    s = s.replace(VERBS, "");
  }
  return s.trim();
};
function filesNamed(alternative) {
  const out = [];
  for (const m of alternative.matchAll(/(?:^|[\s(`"',/])(\.[a-z][\w-]{2,}(?:\.\w+)?)(?=$|[\s)`"',.;:])/g)) {
    const end = /^\.(ipynb|mdx|cjs|scss|sass|less|coffee|jsp|haml|pug|ejs|hbs|proto|tfstate|pem)$/.exec(m[1]);
    if (end) out.push(`*.${end[1]}`);
    else if (/^\.(?:[a-z][\w-]*rc|[\w-]+-versions?|[\w-]+file|[\w-]+ignore|env)(?:\.\w+)?$/.test(m[1])) out.push(m[1]);
  }
  const given = /\(\s*`?([\w-]+\.(?:ya?ml|toml|json|js|ts|cjs|mjs|xml|ini|cfg|rb|py))`?\s*\)/.exec(alternative)?.[1];
  if (given && !/^(?:index|main|app|config|settings|package|tsconfig|setup|server|client|values|chart|pom|types?|utils?|constants|global|styles?|theme|routes?|schema|composer|pyproject|manifest|docker-compose|compose)\./i.test(given)) out.push(given.toLowerCase());
  return out;
}
var imagesNamed = (subject) => [...subject.matchAll(/(?:^|[\s(`"',])((?:[\w.-]+(?::\d+)?\/)*[\w.-]+:\w[\w.-]*\w)(?=$|[\s)`"',;:])/g)].map((m) => imageFact(m[1])).filter((f) => !!f?.qual && /\d|^(?:latest|stable|edge|lts|alpine|slim|bookworm|bullseye|buster|trixie|jammy|noble)\b/.test(f.qual) && (OFFICIAL.test(f.name) || f.name.includes("/") && !/\.\w{1,5}$/.test(f.name))).map((f) => `${f.name}:${f.qual}`);
function draftTripwire(alternative, d) {
  const { subject, examples } = subjects(alternative);
  if (!subject && !examples) return null;
  let read;
  const chosen = { get entries() {
    return (read ??= chosenNames(d)).entries;
  }, get words() {
    return (read ??= chosenNames(d)).words;
  }, get text() {
    return (read ??= chosenNames(d)).text;
  } };
  const deps = /* @__PURE__ */ new Set(), symbols = /* @__PURE__ */ new Set(), patterns2 = /* @__PURE__ */ new Set(), scope = /* @__PURE__ */ new Set();
  const areas = areaOf(d.related_files);
  const bare = stripped(subject);
  const refused = REFUSAL.test(subject);
  if (!refused && !REWORK.test(subject)) {
    for (const f of filesNamed(alternative)) if (!chosen.text.includes(f.replace(/^\*/, ""))) deps.add(`file:${f}`);
  }
  if (!refused && !REWORK.test(subject)) {
    for (const i of imagesNamed(subject)) if (!chosen.words.has(i)) deps.add(`image:${i}`);
  }
  let idiomatic = false;
  const ways = [];
  if (!refused) for (const i of IDIOMS) {
    if (!i.when.test(subject) || i.when.test(chosen.text)) continue;
    idiomatic = true;
    ways.push(i.when);
    if (i.patterns) {
      const where = i.where ?? areas.map((a) => i.in && a.endsWith("/**") ? `${a}/*.${i.in.includes(",") ? `{${i.in}}` : i.in}` : a);
      if (!where.length) continue;
      where.forEach((w) => scope.add(w));
      i.patterns.forEach((p) => patterns2.add(p));
    }
    i.deps?.forEach((x) => deps.add(x));
  }
  if (!refused && !REWORK.test(subject) && !OWN_BUILD.test(subject)) {
    const served = bare.split(/,\s+/).map((p) => stripped(p).split(SERVES)[0]).filter((p, i) => i === 0 || listed(wordsOf(p)).some((f) => f.at === 0) || wordsOf(p).length === 1).join(" , ");
    const words = wordsOf(served);
    let found = [...listed(words), ...listed(wordsOf(examples))];
    if (found.some((f) => f.entry.names.length)) found = found.filter((f) => f.entry.names.length);
    const rest = found.reduce((s, f) => s.replace(new RegExp(`(^|\\s)[\`]?${escape2(f.name)}[\`]?(?=$|[\\s,/+])`, "i"), " "), ` ${served} `).replace(/\b(?:and|or|with|directly|everywhere|itself|library|framework|only|both|classic|workspaces?|ו|או)\b|[\s,/+&]/gi, "");
    for (const f of found) {
      const e = f.entry;
      if (chosen.entries.has(e) || names(e).some((n) => chosen.words.has(n))) continue;
      if (e.inPassing && rest) continue;
      if (idiomatic && served.split(LIST).some((p) => p && listed(wordsOf(p)).some((x) => x.entry === e) && ways.some((w) => w.test(p)) && !ways.some((w) => w.test(f.name)))) continue;
      (IMAGES.test(bare) ? specsOf(e).filter((s) => /^(?:pkg|image|chart|tf|sys):[^/]*$/.test(s)).map((s) => s.replace(/^pkg:/, "image:")) : specsOf(e)).forEach((s) => deps.add(s));
    }
    if (!idiomatic) for (const part of [...served.split(LIST), ...examples ? examples.split(LIST) : []]) {
      const raw = part?.trim();
      if (!raw || found.some((f) => raw.toLowerCase().includes(f.name))) continue;
      const own = stripped(raw).replace(/\s+(?:library|package|crate|gem|module|sdk|directly|everywhere)$/i, "");
      const quoted = /^`([^`]+)`$/.exec(own)?.[1];
      const n = token(unprefix(quoted ?? own));
      const couple = /^([A-Z][a-z]\w+) ([A-Z]\w+)$/.exec(n);
      if (couple && served.trim() === raw && !couple.slice(1).every((w) => PLAIN.has(w.toLowerCase())) && !couple.slice(1).some((w) => chosen.words.has(w.toLowerCase()))) {
        const [a, b] = [couple[1].toLowerCase(), couple[2].toLowerCase()];
        deps.add(`pkg:${a}-${b}`);
        deps.add(`pkg:${a}${b}`);
        continue;
      }
      if (/\s/.test(n) || !unlistedName(n, !!quoted, served.trim() === raw || found.length > 0 && served.split(LIST).every((p) => !/\s/.test(p.trim())))) continue;
      const low = n.toLowerCase().replace(/(?<=\w)\.js$/, "");
      if (chosen.words.has(low) || chosen.words.has(n.toLowerCase()) || [...chosen.words].some((w) => low.length > 3 && w.includes(low))) continue;
      if (quoted && /^[a-z]\w*[A-Z]\w*$|^[A-Z]\w*[a-z]\w*[A-Z]\w*$|^\w+_\w+_\w+$/.test(n)) {
        if (areas.length) {
          symbols.add(n);
          areas.forEach((a) => scope.add(a));
        }
        continue;
      }
      deps.add(`pkg:${low}`);
    }
  }
  if (!refused && !idiomatic) {
    const code2 = [...(subject + " " + examples).matchAll(/`([^`]+)`/g)].map((m) => m[1].trim()).filter((c) => !chosen.text.includes(c));
    if (!code2.length) {
      for (const w of wordsOf(bare)) if (/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+(?:\(\))?$/.test(w) && w.length > 6 && !/\.(?:js|io|net|ai|dev|com|org|py|go|rb|ts|sh|md|json|ya?ml|toml|sql|txt|env)$/i.test(w) && !chosen.words.has(w.toLowerCase())) code2.push(w);
    }
    for (const c of code2) {
      if (/^--[a-z][\w-]+(?:=\S+)?$/.test(c)) {
        patterns2.add(`(?:^|\\s)${escape2(c)}(?![\\w-])`);
        scope.add("**");
      } else if (/^[a-z]\w{2,}_\*$/.test(c) && areas.length) {
        patterns2.add(`(?<![\\w$>.])${escape2(c.slice(0, -1))}\\w+\\s*\\(`);
        areas.forEach((a) => scope.add(a));
      } else if (/^[A-Za-z_$][\w$]*(?:\(\))?$/.test(c) && !deps.size && areas.length) {
        const id = c.replace(/\(\)$/, "");
        if (checkableSymbol(id)) {
          symbols.add(id);
          areas.forEach((a) => scope.add(a));
        }
      } else if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+(?:\(\))?$/.test(c) && !deps.size && areas.length && !libraryNamed(c.toLowerCase())) {
        const id = c.replace(/\(\)$/, ""), py = /^([a-z_]\w*)\.([a-z_]\w*)$/.exec(id);
        patterns2.add(`(?<![\\w$.])${escape2(id)}\\b`);
        if (py) patterns2.add(`^\\s*from\\s+${py[1]}\\s+import\\b.*\\b${py[2]}\\b`);
        areas.forEach((a) => scope.add(a));
      }
    }
  }
  if (!deps.size && !symbols.size && !patterns2.size) return null;
  return {
    alternative,
    scope: [...scope],
    forbids: { deps: [...deps], symbols: [...symbols], patterns: [...patterns2] },
    provenance: { source: "llm_draft", confidence: 0.5, evidence: [] }
  };
}
function unlistedName(n, quoted, alone) {
  if (n.length < 3 || !/^@?[A-Za-z][\w.@/-]*$/.test(n) || PLAIN.has(n.toLowerCase()) || !quoted && CODEY.has(n.toLowerCase())) return false;
  if (/\.(?:tsx?|jsx?|py|go|rb|php|java|md|ya?ml|json|sql|sh|toml|cfg|ini|txt|html|css)$/i.test(n) || /\/$/.test(n)) return false;
  if (/^@[\w-]+\/[\w.-]+$/.test(n) || /^(?:github\.com|golang\.org|gopkg\.in)\//.test(n)) return true;
  if (/^[\w-]+\/[\w-]+$/.test(n)) return quoted || /^[a-z][\w-]*\/[a-z][\w-]*$/.test(n) && !n.split("/").every((p) => PLAIN.has(p)) && n.includes("-");
  if (/^(?:window|document|console|process|os|sys|math|json|object|array|time|system|self|this)\./i.test(n)) return false;
  if (/^\w+\.\w+$/.test(n) && !/\.(?:js|io|net|ai|dev|py)$/i.test(n)) return false;
  if (/^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/.test(n)) return true;
  if (quoted) return /^[a-z][a-z0-9]*(?:[-._][a-z0-9]+)*$/.test(n) && (n.includes("-") || !CODEY.has(n));
  if (alone) return !/(?:ing|tion|tions|ment|ments|ness|ity|ities|ism|ance|ence|ship|able|ible|ful|less|ous|ive|ward|wise|ically|ly)$/i.test(n) && !/^[A-Z]{2,5}s?$/.test(n);
  return false;
}
var CODEY = new Set("fetch any null undefined void this self super static final private public protected const let var async await goto unsafe unwrap panic defer select switch print require import export default eval exec with global class enum interface abstract sealed virtual new delete typeof instanceof yield lambda pass assert true false nil none some ok err error string number object".split(" "));
var checkableSymbol = (s) => s.length > 2 && (!CODEY.has(s) || s === "fetch" || s === "unwrap" || s === "panic") && !COMMON_IDS.has(s);
var COMMON_IDS = new Set("get set data value values key keys name id ids item items list map user users type types index result results props state config options args params event events node file files path url text count length size status message date time day week month year main init run start stop open close read write add remove update create find filter sort push pop app server client request response req res ctx context session token public private internal logger log and not for the of int str bool float char byte long short double string package namespace using static return while break continue try catch throw throws raise except finally else elif then end begin def func function struct trait impl type module include extends implements override readonly get_ set_".split(" "));
function areaOf(files) {
  const out = /* @__PURE__ */ new Set();
  for (const f of files) {
    if (/[*?{]/.test(f)) {
      out.add(f);
      continue;
    }
    const i = f.lastIndexOf("/");
    if (/^(?:docs?|adrs?|decisions)\//i.test(f) || /\.(?:md|mdx|rst|txt|adoc)$/i.test(f)) continue;
    out.add(i > 0 ? `${f.slice(0, i)}/**` : f);
  }
  return [...out];
}
var escape2 = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var isEmpty = (f) => !f.deps.length && !f.symbols.length && !f.patterns.length;
var machineDraft = (tw) => tw.provenance.source === "llm_draft" && tw.provenance.confidence === 0.5 && !tw.provenance.evidence.length;
var same = (a, b) => a.trim() === b.trim();
var drafts = /* @__PURE__ */ new Map();
function cachedDraft(alternative, d) {
  const key = [alternative, d.title, d.decision, ...d.related_files, "", ...d.alternatives_rejected].join("\0");
  let tw = drafts.get(key);
  if (tw === void 0) {
    if (drafts.size > 5e3) drafts.clear();
    drafts.set(key, tw = draftTripwire(alternative, d));
  }
  return tw;
}
function draftGate(facts, files) {
  const pieces = [...new Set(facts.flatMap((f) => `${f.name} ${f.qual ?? ""}`.toLowerCase().split(/[^a-z0-9]+/)).filter((p) => p.length > 2))];
  const ways = IDIOMS.filter((i) => facts.length > 0 && i.deps || i.where?.some((g) => files.some((f) => pathMatchesGlob(f, g))));
  const about = /* @__PURE__ */ new Map();
  const mayName = (e) => {
    let yes = about.get(e);
    if (yes === void 0) about.set(e, yes = specsOf(e).some((s) => {
      const spec = parseSpec(s);
      return facts.some((f) => factMatches(spec, f));
    }));
    return yes;
  };
  const near = (related) => {
    if (/[*?{]/.test(related)) return files.some((f) => pathMatchesGlob(f, related));
    const at = related.lastIndexOf("/");
    return files.some((f) => at > 0 ? f.startsWith(related.slice(0, at + 1)) : f === related);
  };
  return (alternative, d) => {
    if (d.related_files.some(near) || alternative.includes("`--")) return true;
    const low = alternative.toLowerCase();
    if (pieces.some((p) => low.includes(p)) || ways.some((i) => i.when.test(alternative))) return true;
    return facts.length > 0 && listedIn(alternative).some(mayName);
  };
}
var listedNames = /* @__PURE__ */ new Map();
function listedIn(text) {
  let l = listedNames.get(text);
  if (!l) {
    if (listedNames.size > 5e3) listedNames.clear();
    listedNames.set(text, l = listed(wordsOf(clean(text).replace(/[():]/g, " "))).map((f) => f.entry));
  }
  return l;
}
function tripwiresOf(d, gate) {
  const stored = (d.rejected_tripwires ?? []).filter((tw) => isHumanConfirmed(tw.provenance.source) ? !isEmpty(tw.forbids) : !machineDraft(tw) && !isEmpty(tw.forbids) && (d.alternatives_rejected.length === 0 || d.alternatives_rejected.some((a) => same(a, tw.alternative)))).map((tw) => isHumanConfirmed(tw.provenance.source) ? tw : reread(tw));
  const out = [...stored];
  for (const a of d.alternatives_rejected) {
    const signed = stored.some((tw2) => same(tw2.alternative, a) && isHumanConfirmed(tw2.provenance.source));
    if (signed || gate && !gate(a, d)) continue;
    const tw = cachedDraft(a, d), at = stored.findIndex((x) => same(x.alternative, a));
    if (at >= 0 && stored[at].forbids.patterns.length) {
      const words = chosenNames(d).words, named2 = stored[at].forbids.patterns.flatMap(packagesIn).filter((n) => !words.has(n.toLowerCase())).map((n) => `pkg:${n}`);
      if (named2.length) out[at] = stored[at] = { ...stored[at], forbids: { ...stored[at].forbids, deps: [.../* @__PURE__ */ new Set([...stored[at].forbids.deps, ...named2])] } };
    }
    if (tw) {
      if (at < 0) out.push(tw);
      else out[at] = joined2(stored[at], tw);
    }
  }
  return out;
}
function onePartOf(alternative) {
  const words = clean(alternative.replace(/\([^)]*\)/g, " , ")).split(/\s+/), out = /* @__PURE__ */ new Set();
  for (const f of listed(words.map((w) => token(w)))) {
    const last = words[f.at + f.words - 1] ?? "", next = words[f.at + f.words] ?? "";
    const owned = /['’]s$/.test(last) && !!next;
    if (/[,;:.)]$/.test(last) || !(owned || PART.test(next) || /^built$|^bundled$|^embedded$/.test(next))) continue;
    specsOf(f.entry).forEach((s) => out.add(s));
  }
  return out;
}
var PART = /^(?:streams?|pub\/?sub|modules?|plugins?|extensions?|operators?|connect|triggers?|macros?|helpers?|mixins?|facades?|signals?|hooks?|replay|collections?|scripts?|scripting|dashboards?|ui|console|studio|cloud|enterprise|actors?|workflows?|layers?)[,;.]?$/i;
function joined2(given, wide) {
  const makers = new Set(given.forbids.deps.map(parseSpec).flatMap((s) => s && /^[a-z][\w-]*\/[\w-]/.test(s.name) && new RegExp(`\\b${escape2(s.name.split("/")[0])}\\s+\\S`, "i").test(given.alternative) ? [s.name.split("/")[0]] : []));
  const all = makers.size ? new Set([...makers].flatMap((m) => {
    const e = libraryNamed(m);
    return e ? specsOf(e) : [`pkg:${m}`, `pkg:${m}/*`];
  })) : null;
  const part = onePartOf(given.alternative);
  const draft = all || part.size ? { ...wide, forbids: { ...wide.forbids, deps: wide.forbids.deps.filter((x) => !all?.has(x) && !part.has(x)) } } : wide;
  const code2 = given.forbids.symbols.length || given.forbids.patterns.length ? given : draft;
  if (code2 === given && given.forbids.patterns.length && draft.forbids.patterns.length && draft.scope.every((g) => g.startsWith("**/") || g.startsWith("."))) return { ...given, scope: given.scope.length ? [.../* @__PURE__ */ new Set([...given.scope, ...draft.scope])] : [], forbids: { ...given.forbids, deps: [.../* @__PURE__ */ new Set([...given.forbids.deps, ...draft.forbids.deps])], patterns: [.../* @__PURE__ */ new Set([...given.forbids.patterns, ...draft.forbids.patterns])] } };
  return { ...given, scope: code2.scope, forbids: { deps: [.../* @__PURE__ */ new Set([...given.forbids.deps, ...draft.forbids.deps])], symbols: code2.forbids.symbols, patterns: code2.forbids.patterns } };
}
function uncheckable(d) {
  const tws = tripwiresOf(d);
  return d.alternatives_rejected.filter((a) => !tws.some((tw) => same(tw.alternative, a)));
}
var scopeOf = (s) => /[*]|\.\w+$/.test(s) ? s : /^[A-Z][a-z]*file$/.test(s) ? `**/${s}*` : `${s.replace(/\/$/, "")}/**`;
function packagesIn(pattern2) {
  const py = /^\^?(?:\\s\*)?\(\??:?(?:import\|from|from\|import)\)(?:\\s\+| )([a-z_]\w*)(?:\\b)?$/.exec(pattern2);
  if (py) return [py[1]];
  return pattern2.replace(/\\([./@-])/g, "$1").split(/[|()]/).map((p) => p.replace(/\\[bs][*+]?|\[["'\]+[\]]|["'^$]/g, " ").trim().split(/\s+/).at(-1).replace(/[/.]+$/, "")).filter((p) => /^(?:@[a-z][\w-]*\/[\w./-]+|[a-z][\w-]*\.(?:com|org|io|in|dev|net|sh)(?:\/[\w.-]+)*|(?:com|org|net|io|dev)\.[a-z]\w*(?:\.\w+)*)$/i.test(p) && !/^(?:(?:github|gitlab|bitbucket)\.(?:com|org)|docker\.io|(?:ghcr|quay|gcr)\.io|index\.docker\.io)$/i.test(p));
}
function placed(text) {
  return text.split(/\s+pattern:\s*/).filter(Boolean).map((part) => {
    const where = /\s+in\s+((?:[\w@.*{}/-]+(?:\s*,\s*|\s+|$))+)$/.exec(part);
    const said = where?.[1].split(/[\s,]+/).filter(Boolean) ?? [];
    const plain = said.length > 0 && said.every((s) => said.length === 1 || /[/*]|\.\w+$/.test(s));
    const safe = plain ? said.map((s) => safeRepoScope(toPosixTarget(s))) : [];
    return safe.length && safe.every(Boolean) ? { pattern: part.slice(0, where.index), scope: safe.map(scopeOf) } : { pattern: part, scope: [] };
  });
}
var UNREAD = /\sin\s+[\w@.*{}/,-]+(?:\s+[\w@.*{}/,-]+)+$|\spattern:/;
function reread(tw) {
  if (!tw.forbids.patterns.some((p) => UNREAD.test(p))) return tw;
  const read = tw.forbids.patterns.flatMap((p) => UNREAD.test(p) ? placed(p) : [{ pattern: p, scope: [] }]);
  return { ...tw, scope: [.../* @__PURE__ */ new Set([...tw.scope, ...read.flatMap((r) => r.scope)])], forbids: { ...tw.forbids, patterns: [...new Set(read.map((r) => r.pattern))] } };
}
function givenTripwires(lines2, d) {
  const tripwires = [], problems = [];
  const chosen = chosenNames(d);
  (lines2 ?? []).slice(0, d.alternatives_rejected.length).forEach((line, n) => {
    const alternative = d.alternatives_rejected[n];
    let text = (line ?? "").trim();
    if (!text) return;
    const bad = (why) => {
      problems.push(`"${clip(alternative)}": ${why}`);
    };
    let scope = [];
    const more = /^(.*\bpattern:.*\sin\s+\S+(?:\s*,\s*\S+)*?)((?:\s+\w+:\S+)+)$/.exec(text);
    if (more) text = `${more[2].trim()} ${more[1]}`;
    const pats = /(?:^|\s)pattern:\s*(.+)$/.exec(text);
    const several = pats && UNREAD.test(text) ? placed(pats[1]) : null;
    if (several) {
      scope = [...new Set(several.flatMap((s) => s.scope))];
      text = text.slice(0, pats.index);
    }
    const where = several ? null : /\s+in\s+(\S+(?:\s*,\s*\S+)*)$/.exec(text);
    if (where) {
      const safe = where[1].split(/\s*,\s*/).map((s) => safeRepoScope(toPosixTarget(s)));
      if (safe.every(Boolean)) {
        scope = safe.map(scopeOf);
        text = text.slice(0, where.index);
      }
    }
    const deps = [], symbols = [], patterns2 = [];
    const pat = /(?:^|\s)pattern:\s*(.+)$/.exec(text);
    if (pat) text = text.slice(0, pat.index);
    for (const one2 of several?.map((s) => s.pattern) ?? (pat ? [pat[1]] : [])) {
      const p = one2.trim().replace(/^\/(.*)\/$/, "$1");
      let re = null;
      try {
        re = new RegExp(p);
      } catch {
        bad(`/${p}/ is not a valid pattern`);
      }
      if (re && (re.test("") || p.replace(/\\[bBswd]|[\\^$.*+?()[\]{}|]/g, "").length < 3 || p.length > 300 || /\([^)]*[+*][^)]*\)[+*]/.test(p))) bad(`/${p}/ would match nearly anything`);
      else if (re) {
        patterns2.push(p);
        for (const name of packagesIn(p)) if (!chosen.words.has(name.toLowerCase())) deps.push(`pkg:${name}`);
      }
    }
    for (const item of text.split(/[\s,]+/).filter(Boolean)) {
      const sym = /^symbol:([A-Za-z_$][\w$]*)(?:\(\))?$/.exec(item);
      if (sym) {
        if (checkableSymbol(sym[1])) symbols.push(sym[1]);
        else bad(`${sym[1]} is too common a word`);
        continue;
      }
      const spec = parseSpec(item);
      if (!spec) {
        bad(`"${item}" needs a kind, like npm:${item} or symbol:${item}`);
        continue;
      }
      if (/^\*?$/.test(spec.name) || spec.name.replace(/[*@/]/g, "").length < 2) {
        bad(`"${item}" would match nearly anything`);
        continue;
      }
      const root = spec.name.replace(/\/?\*$/, "");
      if (chosen.words.has(root) || [...chosen.entries].some((e) => names(e).includes(root))) {
        bad(`${item} is what the decision chose`);
        continue;
      }
      deps.push(`${spec.kind}:${item.slice(item.indexOf(":") + 1)}`);
    }
    if ((symbols.length || patterns2.length) && !scope.length) scope = areaOf(d.related_files);
    if ((symbols.length || patterns2.length) && !scope.length) {
      bad("name the folder an identifier or pattern applies to (\u2026 in src/ui)");
      symbols.length = patterns2.length = 0;
    }
    if (deps.length || symbols.length || patterns2.length) tripwires.push({ alternative, scope: symbols.length || patterns2.length ? scope : [], forbids: { deps: [...new Set(deps)], symbols: [...new Set(symbols)], patterns: patterns2 }, provenance: { source: "agent_recorded", confidence: 0.75, evidence: [] } });
  });
  return { tripwires, problems };
}
function keptTripwires(before, given, alternatives) {
  const old = (before?.rejected_tripwires ?? []).filter((tw) => isHumanConfirmed(tw.provenance.source) || !machineDraft(tw) && !isEmpty(tw.forbids) && alternatives.some((a) => same(a, tw.alternative)) && !given.some((g) => same(g.alternative, tw.alternative)));
  return [...old, ...given.filter((g) => !old.some((o) => same(o.alternative, g.alternative)))];
}
function armTripwires(d, now) {
  return { ...d, rejected_tripwires: tripwiresOf(d).map((tw) => isHumanConfirmed(tw.provenance.source) ? tw : {
    ...tw,
    provenance: { ...tw.provenance, source: tw.provenance.source === "llm_draft" ? "llm_draft+human_confirmed" : "human_confirmed", last_verified: now }
  }) };
}
var clip = (s, n = 80) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}\u2026` : t;
};
var KIND_WORDS = { image: "the container image", action: "the CI action", tf: "Terraform", kind: "Kubernetes", cmd: "the command", file: "the file", chart: "the Helm chart", sys: "the system package", packagemanager: "the package manager" };
function tripwireWords(tw) {
  const parts = [];
  const older = tw.forbids.deps.filter((d) => !parseSpec(d));
  const kinds = /* @__PURE__ */ new Map();
  for (const s of tw.forbids.deps.map(parseSpec)) if (s) {
    const k = KIND_WORDS[s.kind] ? s.kind : "pkg";
    kinds.set(k, [...kinds.get(k) ?? [], s.qual ? `${s.name}:${s.qual}` : s.name]);
  }
  const some = (all) => {
    const u = [...new Set(all)];
    return u.length > 4 ? `${u.slice(0, 3).join(", ")} and ${u.length - 3} related names` : u.join(", ");
  };
  for (const [k, all] of kinds) parts.push(`${k === "pkg" ? "the package" : KIND_WORDS[k]} ${some(all)}`);
  const anywhere = parts.length ? `${parts.join(" or ")}, anywhere in the repository` : "";
  const scope = tw.scope.length ? ` in ${some(tw.scope)}` : "";
  const here = [];
  if (older.length) here.push(`importing ${some(older)}`);
  if (tw.forbids.symbols.length) here.push(some(tw.forbids.symbols));
  const idioms = [...new Set(tw.forbids.patterns.map((p) => IDIOMS.find((i) => i.patterns?.includes(p))?.words ?? `a line matching /${p}/`))];
  here.push(...idioms);
  const words = [anywhere, here.length ? `${here.join(" or ")}${scope}` : ""].filter(Boolean).join("; ");
  const one2 = isHumanConfirmed(tw.provenance.source) ? null : oneUse(tw.alternative);
  return one2 ? `${words}, where the change has to do with ${one2.use}` : words;
}
function watchLines(d) {
  const all = tripwiresOf(d), blind = uncheckable(d);
  return [...all.map((tw) => `"${clip(tw.alternative)}": ${tripwireWords(tw)}`), ...blind.map((a) => `"${clip(a)}": can't be checked automatically`)];
}
function watchNote(d, problems = []) {
  if (!d.alternatives_rejected.length) return "";
  const quoted = (l) => `${l.slice(0, 3).map((a) => `"${clip(a, 60)}"`).join(", ")}${l.length > 3 ? ` and ${l.length - 3} more` : ""}`;
  const seen = tripwiresOf(d), blind = uncheckable(d);
  return `

${[
    seen.length ? `Hunch warns when a change brings back ${seen.length === 1 ? `"${clip(seen[0].alternative, 60)}" (${tripwireWords(seen[0])})` : quoted(seen.map((t) => t.alternative))}.` : "",
    blind.length ? `Can't be checked automatically: ${quoted(blind)}. If something in code or config would bring it back, record again with \`comeback\`.` : "",
    problems.length ? `Not used from \`comeback\`: ${problems.join("; ")}.` : ""
  ].filter(Boolean).join(" ")}`;
}
function reach(d, tw) {
  if (isHumanConfirmed(tw.provenance.source) || !tw.scope.length || !tw.forbids.patterns.length || tw.forbids.symbols.length) return tw.scope;
  if (tw.forbids.patterns.every((p) => COMMAND.test(p))) return [...tw.scope, ...SHELLS];
  if (tw.forbids.patterns.some((p) => /^(?:\\b)?\\\.(?:split|replace|replaceAll|join|map|filter|reduce|forEach|slice|concat|sort|find|includes|indexOf|match|push|toString|format|strip)\b/.test(p))) return tw.scope;
  const area = new Set(areaOf(d.related_files).flatMap((a) => a.split("/").slice(0, -1)).concat(d.related_files.map((f) => f.split("/").at(-1))));
  const folders = tw.scope.flatMap((g) => g.split("/").filter((s) => s && !/[*{?]/.test(s)));
  if (!folders.length || folders.some((f) => !area.has(f))) return tw.scope;
  if (/[^\u0000-\u024F\u2000-\u2BFF]/.test(tw.alternative.replace(new RegExp("\\p{Emoji}", "gu"), ""))) return tw.scope;
  const said = ` ${[d.title, d.decision, tw.alternative].join(" ").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  const told = (f) => f.toLowerCase().split(/[^a-z0-9]+/).some((w) => w.length > 1 && !EVERYWHERE.has(w) && said.includes(` ${w.replace(/s$/, "")}`));
  return folders.some(told) ? tw.scope : [];
}
var COMMAND = /^(?:\\b|\^|\\s\*|\(\?:\^\|\\s\))*(?:kubectl|helm|docker|podman|terraform|tofu|pulumi|ansible|npm|npx|yarn|pnpm|pip3?|poetry|make|aws|gcloud|az|gh|git|curl|wget|ssh|scp|rsync|sed)(?:\\s| |\[)/;
var FOR_ONE_USE = [
  [/\bparseFloat\b|toFixed|\bfloat(?:val)?\b/i, /price|amount|total|money|cost|cent|tax|fee|balance|currency|invoice|refund|vat/],
  [/Math\\?\.random|\bm?t?_?rand(?:om|int)?\b/i, /\bid\b|[a-z]id\b|uuid|token|code|key|secret|password|nonce|salt|coupon|invite/],
  [/\b(?:md5|sha1)\b/i, /passw|secret|token|login|credential|plain|\bsalt|signature|auth/],
  [/\bDate\\?\.now|\btime\(\)/i, /\bid\b|[a-z]id\b|token|code|key|date|day/],
  [/\\\.Result\b/, /async|task<|\btask\b|await/],
  [/\bsleep\b|setTimeout/i, /retry|retri|attempt|backoff|\btries\b/],
  [/lru_?cache|functools/i, /^\b$/]
];
var FILLER = new Set("also always another anything because before being between both code calls called every everything file files from function goes have inside instead into itself just keep like line lines made make makes method more most must need never none number once only other over same should some such than that their them then there these they thing things this those through time under used uses using value values were what when where which while will with without would your return string export const class public static import".split(" "));
function aboutIt(d, tw, text) {
  const uses = FOR_ONE_USE.filter(([fn]) => tw.forbids.patterns.some((p) => fn.test(p)));
  if (!uses.length || uses.length > 2) return true;
  const low = text.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  if (uses.some(([, use]) => use.test(low))) return true;
  if (uses.some(([fn, use]) => /sleep/i.test(fn.source) && use.test(tw.alternative.toLowerCase()))) return false;
  const itself = tw.forbids.patterns.join(" ").toLowerCase();
  const told = new Set(`${d.title} ${tw.alternative} ${d.decision}`.replace(/\S*[.(_]\S*/g, " ").toLowerCase().match(/[a-z]{4,}/g)?.filter((w) => !FILLER.has(w)).map((w) => w.replace(/(?:ies|es|s)$/, "")).filter((w) => w.length > 3 && !itself.includes(w)));
  return low.split(/[^a-z]+/).some((w) => told.has(w) || told.has(w.replace(/(?:ies|es|s)$/, "")));
}
var ONE_USE = [
  [/^sessions?(?: stor(?:e|age))?$/i, /session|\bsess\b|connect-redis/i],
  [/^(?:local|session)storage$/i, /(?:local|session)storage/i],
  [/^(?:https?[- ]?only )?cookies?$/i, /cookie/i],
  [/^(?:edge )?(?:tls|ssl|https)\b.*/i, /ssl|tls|https|\b443\b|certificat|letsencrypt|acme/i],
  [/^primary keys?\b.*/i, /primary.?key|\binsert\b|create table|migration|schema|column|entity|model|default|\bsql|repositor/i]
];
function oneUse(alternative) {
  const said = /^\s*`?([\w.@/-]+)`?\s+(?:(?:in|for|as)\s+(?:the\s+|an?\s+)?)?`?([a-z][a-z -]*?)`?\s*(?:$|[:;,.(–—]|\s-\s)/i.exec(alternative);
  const use = said && ONE_USE.find(([name]) => name.test(said[2]));
  return use ? { thing: said[1], use: said[2], seen: use[1] } : null;
}
function otherUse(tw, text) {
  const one2 = oneUse(tw.alternative);
  if (!one2) return false;
  return !one2.seen.test(text) || /^(?:jwts?|tokens?)$/i.test(one2.thing) && !/jwt|token|bearer|auth|login/i.test(text);
}
function allowedIn(d, alternative) {
  const words = (t) => (t.toLowerCase().match(/[a-z][a-z0-9]{2,}/g) ?? []).filter((w) => !FILLER.has(w));
  const about = new Set(words(alternative)), chosen = new Set(words(d.title));
  const text = `${d.title}. ${d.decision}`;
  const only = [...text.matchAll(/([^.;:\n]*)\bonly\s+(?:(?:be\s+)?(?:used|read|called|allowed|written|made|done|live[sd]?)\s+)?(?:inside|in|under|within|from|through|via)\s+(?:the\s+)?`?([\w@.-]+(?:\/[\w@.*-]*)+)`?/gi)].filter((m) => !words(m[1]).some((w) => chosen.has(w) && !about.has(w))).map((m) => m[2]);
  const welcome = text.split(/(?<=[.;!?])\s+/).filter((s) => FINE.test(s) && !/\b(?:not|never|no longer)\s+(?:fine|ok|okay|allowed|welcome)\b/i.test(s) && [...about].some((w) => new RegExp(`\\b${escape2(w)}\\b`, "i").test(s))).flatMap((s) => [...s.matchAll(/(?:^|[\s(`])((?:[\w@.-]+\/)+[\w@.*-]*)/g)].map((m) => m[1]));
  return [...only, ...welcome].map((f) => f.replace(/\/?\*.*$/, "").replace(/[.\/]+$/, "")).filter(Boolean);
}
var FINE = /\b(?:(?:is|are) (?:still |perfectly |also )?(?:fine|ok|okay|allowed|welcome|permitted|acceptable)|(?:may|can) (?:still |stay|keep|remain|use))\b/i;
function passing(alternative, evidence, file, text) {
  if (!text) return false;
  const said = evidence.join(" ");
  const lacks = /\b(?:outside|without)\s+(?:of\s+)?(?:an?\s+|the\s+|any\s+)?`?([a-z][\w.-]{4,})/i.exec(alternative)?.[1]?.toLowerCase();
  if (lacks && !FILLER.has(lacks) && text.toLowerCase().includes(lacks)) return true;
  if (/\bexist|\blive\b|\blarge\b|\bbig\b/i.test(alternative)) {
    const on = /\bcreate\s+(?:unique\s+)?index\b.*?\bon\s+(?:only\s+)?([\w."]+)/i.exec(said)?.[1];
    if (on && new RegExp(`\\bcreate\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?${escape2(on)}(?![\\w.])`, "i").test(text)) return true;
  }
  if (/back.?ups?\b/i.test(alternative) && /pg_dump|mysqldump/i.test(said)) return /\b(?:pg_dump|mysqldump)\b[^\n;|]*?\s(?:--schema-only|-s|--no-data|-d)\s/.test(text);
  if (/\bUSER\s+(?:root|0)\b/.test(said) && /(?:docker|container)file/i.test(file)) {
    const last = [...text.matchAll(/^\s*USER\s+(\S+)/gim)].at(-1)?.[1] ?? "root";
    return !/^(?:root|0)(?::|$)/.test(last);
  }
  if (/postgres|mysql|mariadb|mongo|redis/i.test(said)) return /(?:\b(?:command|entrypoint|args|run|script)\b|\bdocker run\b)[^#]*?\b(?:psql|pg_dump|pg_restore|pg_isready|mysql|mysqldump|redis-cli|mongosh|mongodump|mongorestore)\b/i.test(text.replace(/\n\s*(?:-\s*)?/g, " ")) && !/statefulset|volumeclaim|\bports?:|containerPort|POSTGRES_(?:PASSWORD|DB|USER)|MYSQL_ROOT|\bservices:/i.test(text);
  if (/^\+?(?:local|session)Storage$/i.test(said.trim())) return /storage\.(?:removeItem|clear)\(/i.test(text) && !/storage(?:\.setItem\(|\s*\[[^\]]+\]\s*=[^=]|\.(?!removeItem|clear|getItem|length|key\b)\w+\s*=[^=])/i.test(text);
  return false;
}
var EVERYWHERE = new Set("src lib app apps packages internal pkg cmd main source code index js ts py go rb php java tf yml yaml sh css".split(" "));
var inScope = (tw, file) => !tw.scope.length || scopeCovers(file, tw.scope);

// src/core/comeback.ts
var keyOf = (f) => `${f.kind} ${f.name} ${f.qual ?? ""}`;
var cache2 = /* @__PURE__ */ new WeakMap();
function gainedFacts(content, files) {
  const known = cache2.get(content);
  if (known) return known;
  const readable2 = [...files].map((f) => content.changes.get(f)).filter((c) => !!c && readable(c.file) && !c.hidden);
  const gaining = readable2.filter((c) => c.copied || mayHoldFacts(c.file, c.added));
  const texts = readTexts(content, gaining.filter((c) => !isSource(c.file)));
  let out = gaining.map((c) => ({ file: c.file, facts: minus(side(c, texts, "after"), c.copied ? [] : side(c, texts, "before")) })).filter((g) => g.facts.length);
  const losing = out.length ? readable2.filter((c) => !c.copied && mayHoldFacts(c.from ?? c.file, c.removed)) : [];
  if (losing.length) {
    const old = readTexts(content, losing.filter((c) => !isSource(c.file)));
    const lost = /* @__PURE__ */ new Map();
    for (const c of losing) for (const f of minus(side(c, old, "before"), side(c, old, "after"))) if (f.kind !== "file") lost.set(keyOf(f), (lost.get(keyOf(f)) ?? 0) + 1);
    out = out.map((g) => ({ file: g.file, facts: g.facts.filter((f) => {
      const n = lost.get(keyOf(f)) ?? 0;
      if (n) lost.set(keyOf(f), n - 1);
      return !n;
    }) })).filter((g) => g.facts.length);
  }
  cache2.set(content, out);
  return out;
}
var whole = /* @__PURE__ */ new WeakMap();
function sure(content, file, f) {
  const c = content.changes.get(file);
  if (f.kind === "file") return content.texts?.before([file]).get(file) === "";
  if (!c || !content.texts || !isSource(file)) return true;
  let seen = whole.get(content);
  if (!seen) whole.set(content, seen = /* @__PURE__ */ new Map());
  let news = seen.get(file);
  if (news === void 0) {
    const texts = readTexts(content, [c]);
    const both = typeof texts.before.get(c.from ?? c.file) === "string" && typeof texts.after.get(c.file) === "string";
    seen.set(file, news = both ? new Set(minus(side(c, texts, "after"), c.copied ? [] : side(c, texts, "before")).map(keyOf)) : null);
  }
  return !news || news.has(keyOf(f));
}
function readTexts(content, changes) {
  if (!content.texts) return null;
  return { before: content.texts.before(changes.map((c) => c.from ?? c.file)), after: content.texts.after(changes.map((c) => c.file)) };
}
function side(c, texts, which) {
  const was = texts?.before.get(c.from ?? c.file), now = texts?.after.get(c.file);
  if (typeof was === "string" && typeof now === "string") {
    if (which === "after") return now ? factsIn(c.file, now) : [];
    const old = c.from ?? c.file;
    return was ? [...factsIn(old, was), { kind: "file", name: c.file.toLowerCase() }] : [];
  }
  const facts = factsIn(c.file, (which === "after" ? c.added : c.removed).join("\n"), true);
  return which === "after" && !c.from && !c.removed.length ? [...facts, { kind: "file", name: c.file.toLowerCase() }] : facts;
}
function minus(a, b) {
  const had2 = new Set(b.map(keyOf)), seen = /* @__PURE__ */ new Set();
  return a.filter((f) => {
    const k = keyOf(f);
    if (had2.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
var matches = /* @__PURE__ */ new WeakMap();
function matching(spec, gained) {
  let known = matches.get(gained);
  if (!known) matches.set(gained, known = /* @__PURE__ */ new Map());
  let hit = known.get(spec);
  if (!hit) known.set(spec, hit = gained.flatMap((g) => g.facts.filter((f) => factMatches(spec, f))));
  return hit;
}
function comebacks(d, content, files, gained = gainedFacts(content, files), gate = draftGate(gained.flatMap((g) => g.facts), files)) {
  const out = [];
  let chosen = null, tagged = null;
  for (const tripwire of tripwiresOf(d, gate)) {
    const signed = isHumanConfirmed(tripwire.provenance.source);
    const elsewhere = (f) => !signed && otherUse(tripwire, `${f} ${content.texts?.after([f]).get(f) ?? ""} ${[...content.changes].map(([file, c]) => `${file} ${c.added.join("\n")}`).join("\n")}`);
    const said = tripwire.alternative.toLowerCase();
    const fine = signed ? [] : allowedIn(d, tripwire.alternative);
    const excusedIn = (f, evidence) => fine.some((x) => f.startsWith(`${x}/`) || f === x) || passing(tripwire.alternative, evidence, f, content.texts?.after([f]).get(f) ?? content.changes.get(f)?.added.join("\n") ?? "");
    const specs2 = tripwire.forbids.deps.map(parseSpec).filter((s) => !!s);
    if (specs2.length && gained.length) {
      const hits = new Set(specs2.flatMap((s) => matching(s, gained)));
      const found = !hits.size ? [] : gained.map((g) => ({ file: g.file, facts: g.facts.filter((f) => hits.has(f) && (signed || specs2.some((s) => (/[/\\:.]/.test(s.name) || s.name.includes("-") && said.includes(s.name)) && !s.name.includes("*") && factMatches(s, f) && !(chosen ??= chosenFact(d))(f, true)) || specs2.some((s) => s.kind === "image" && s.qual && factMatches(s, f) && !(tagged ??= chosenTag(d))(s)) || !(chosen ??= chosenFact(d))(f)) && sure(content, g.file, f)) })).map((g) => ({ file: g.file, facts: g.facts.length ? usedBefore(specs2, content, g) : [] })).filter((g) => g.facts.length && !elsewhere(g.file) && (signed || !excusedIn(g.file, g.facts.map(factWords))));
      if (found.length) {
        out.push({ tripwire, tier: "dep", evidence: [...new Set(found.flatMap((g) => g.facts.map(factWords)))].slice(0, 4), files: found.map((g) => g.file) });
        continue;
      }
    }
    const older = tripwire.forbids.deps.filter((n) => !parseSpec(n));
    const forbids = { deps: older, symbols: tripwire.forbids.symbols, patterns: tripwire.forbids.patterns };
    if (!older.length && !forbids.symbols.length && !forbids.patterns.length) continue;
    const shaped = (f) => !signed && (/\.(?:config|stories)\.\w+$|\.d\.ts$/.test(f) || HOLDS_DATA.test(f) && !tripwire.scope.some((g) => /json/i.test(g)));
    const scope = reach(d, tripwire);
    const testsToo = tripwire.scope.some((g) => /test|spec/i.test(g)) || /\btests?\b/i.test(tripwire.alternative);
    const here = files.filter((f) => inScope({ ...tripwire, scope }, f) && !saysNothing(f) && !shaped(f) && (testsToo || older.length || !isTestFile(f)));
    if (!here.length) continue;
    let { broken } = content.judge(forbids, scope, here, true, signed ? void 0 : takesAway);
    if (!signed) broken = broken.filter((b) => {
      const from = content.changes.get(b.file)?.from ?? b.file, was = content.texts?.before([from]).get(from);
      return !was || !contentOf([{ file: b.file, before: null, after: was }]).judge(forbids, [], [b.file], true).broken.length;
    });
    if (!signed && broken.length) {
      broken = broken.filter((b) => !excusedIn(b.file, b.match.evidence) && !elsewhere(b.file) && aboutIt(d, tripwire, `${b.file} ${content.texts?.after([b.file]).get(b.file) ?? content.changes.get(b.file)?.added.join("\n") ?? ""}`));
    }
    if (broken.length) out.push({ tripwire, tier: broken[0].match.tier, evidence: [...new Set(broken.flatMap((b) => b.match.evidence))].slice(0, 4), files: broken.map((b) => b.file) });
  }
  return out;
}
var HOLDS_DATA = /(?:^|\/)(?!(?:package|composer|tsconfig[\w.-]*|jsconfig|deno|app|settings|appsettings[\w.-]*|[\w.-]*(?:config|rc))\.jsonc?$)[^/]+\.json$/i;
var takesAway = (line) => !RUNS_IT.test(line) && !/\brm\b[^&;|]*(?:&&|;|\|\|)\s*(?!rm\b)\w/.test(line) && (/\.(?:remove|delete|clear|unset)(?:Item|Key|Cookie)?\(|\bdrop\s+(?:column|table|index|constraint|view|trigger|function|schema|extension)\b|^\s*delete\s+from\b|\b(?:uninstall|unregister|unsubscribe)\b|\b(?:rm|del|unset|remove|purge|prune)\s+-?\S|\bsystemctl\s+(?:--\S+\s+)*(?:disable|stop|mask)\b/i.test(line) || /^[\s@-]*(?:echo|printf|write-host|puts|print|console\.(?:log|warn|info|error)|logger?\.\w+)\b[\s(]*(["'`])(?:(?!\1).)*\1[\s);]*$/i.test(line));
var RUNS_IT = /\b(?:system|popen|exec\w*|spawn\w*|run|call|check_\w+|Command|sh|shell)\s*\(/i;
var had = /* @__PURE__ */ new WeakMap();
function usedBefore(specs2, content, { file, facts }) {
  const c = content.changes.get(file);
  if (!c || c.copied) return facts;
  let seen = had.get(content);
  if (!seen) had.set(content, seen = /* @__PURE__ */ new Map());
  let old = seen.get(file);
  if (!old) seen.set(file, old = side(c, readTexts(content, [c]), "before").filter((f) => f.kind !== "file"));
  const ways = new Set(old.filter((f) => specs2.some((s) => !s.qual && factMatches(s, f))).map((f) => f.kind));
  return ways.size ? facts.filter((f) => !ways.has(f.kind)) : facts;
}
function chosenFact(d) {
  const { entries, words } = chosenNames(d);
  const specs2 = [...entries].filter((e) => e.names.length).flatMap((e) => [...e.names.filter((n) => !n.includes(" ")).map((n) => `pkg:${n}`), ...e.also]).filter((s) => !/^\w+:\*$/.test(s)).map((s) => parseSpec(s) ?? parseSpec(`pkg:${s}`));
  return (f, exact) => {
    const name = f.name.toLowerCase();
    if (words.has(name) || exact) return words.has(name);
    return words.has(name.split(/[/\\]/).slice(0, name.startsWith("@") ? 2 : 1).join("/")) || specs2.some((s) => factMatches(s, f, f.kind !== "cmd" && f.kind !== "setting" && f.kind !== "file"));
  };
}
function chosenTag(d) {
  const { words } = chosenNames(d), images = [...words].filter((w) => w.includes(":")).map(imageFact).filter((f) => !!f?.qual);
  return (s) => words.has(s.qual.replace(/\*/g, "")) || images.some((f) => factMatches(s, f));
}
function decidedBy(d) {
  const tiers = d.provenance.source.split("+");
  const day = /^\d{4}-\d\d-\d\d/.exec(d.valid_from ?? d.date ?? "")?.[0];
  const who = isHumanConfirmed(d.provenance.source) ? "confirmed by a person" : tiers.includes("agent_recorded") ? "written down by an assistant, not confirmed by a person" : d.provenance.source.startsWith("imported") ? "from a decision document in this repository" : "read from a commit, not confirmed by a person";
  return `${who}${day && !day.startsWith("1970") ? `, ${day}` : ""}`;
}
var one = (s, n) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}\u2026` : t;
};
function comebackLine(hit, where = hit.files.slice(0, 2).join(", "), stopped = false) {
  const found = hit.evidence.filter((e) => !hit.files.includes(e)).slice(0, 2).map((e) => one(e, 90)).join(", ");
  return `This project decided against ${JSON.stringify(one(hit.alternative, 180))}, and this change${where ? ` to ${where}` : ""} brings it back (${found}). Chosen instead: ${one(hit.chosen, 160)} [${hit.decision}, ${hit.by}]. Keep to that choice. If bringing it back is on purpose, ask the user first${stopped ? ": only they can change this decision" : `, then record a new decision that supersedes ${hit.decision}`}.`;
}
var SHOWN = {
  image: (f) => `image ${f.name}${f.qual ? `:${f.qual}` : ""}`,
  action: (f) => `uses ${f.name}`,
  tf: (f) => `terraform ${f.name}`,
  kind: (f) => `kind ${f.name}`,
  host: (f) => `calls ${f.name}`,
  setting: (f) => `switches on ${f.name}`,
  cmd: (f) => `runs ${f.name}`,
  file: (f) => `adds ${f.name}`,
  chart: (f) => `chart ${f.name}`,
  sys: (f) => `installs ${f.name}`,
  packagemanager: (f) => `package manager ${f.name}`
};
var factWords = (f) => SHOWN[f.kind]?.(f) ?? f.name;
function comebacksOf(d, edits) {
  return comebacks(d, contentOf(edits), edits.map((e) => e.file));
}
function contentOf(edits) {
  const only = (a, b) => {
    const n = /* @__PURE__ */ new Map();
    for (const l of (b ?? "").split("\n")) n.set(l, (n.get(l) ?? 0) + 1);
    return a === null ? [] : a.split("\n").filter((l) => {
      const k = n.get(l) ?? 0;
      if (k) n.set(l, k - 1);
      return !k;
    });
  };
  const changes = new Map(edits.map((e) => [e.file, { file: e.file, ...e.from ? { from: e.from } : {}, added: only(e.after, e.before), removed: only(e.before, e.after) }]));
  const before = new Map(edits.map((e) => [e.from ?? e.file, e.before ?? ""])), after = new Map(edits.map((e) => [e.file, e.after ?? ""]));
  const pick = (m) => (files) => new Map(files.map((f) => [f, m.get(f) ?? ""]));
  return new ChangeContent(changes, { before: pick(before), after: pick(after) });
}

export {
  MAX_BODY_TEXT_CHARS,
  parseSource,
  attributeCalls,
  attributeQualifiedCalls,
  attributeRelations,
  isProse,
  ChangeContent,
  strongestMatch,
  editContent,
  editsContent,
  factsIn,
  commandFacts,
  parseSpec,
  isEmpty,
  draftGate,
  tripwiresOf,
  uncheckable,
  givenTripwires,
  keptTripwires,
  armTripwires,
  watchLines,
  watchNote,
  gainedFacts,
  comebacks,
  decidedBy,
  comebackLine,
  factWords,
  comebacksOf,
  contentOf
};
