import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  clearGraphFailure,
  noteGraphFailure,
  openCacheDb,
  supersedesEdge,
  withTx
} from "./shared-JQ7LE4GJ.js";
import {
  IndexTooLargeError
} from "./shared-EVSZWU4K.js";
import {
  eolLengthAt,
  sourceLines
} from "./shared-5SGODUDD.js";
import {
  fileGitMetrics,
  foreignRepoEnv,
  gitNullDevice,
  indexIsLocal,
  isGitRepo,
  mainWorktreeRoot,
  revExists
} from "./shared-IY3PERCQ.js";
import {
  MAX_REPO_SOURCE_FILE_BYTES,
  createRepoFileBufferReader
} from "./shared-OCEYVUZF.js";
import {
  extracted,
  inferred
} from "./shared-HMA7YFDM.js";
import {
  compareCodeUnits,
  componentId,
  edgeId,
  sha1,
  shortHash,
  symbolId
} from "./shared-XYNG3PFX.js";
import {
  HUNCH_VERSION
} from "./shared-KAUWAZWF.js";
import {
  MAX_BODY_TEXT_CHARS,
  attributeCalls,
  attributeQualifiedCalls,
  attributeRelations,
  parseSource
} from "./shared-6NCHS5IK.js";
import {
  isParserLoadError,
  languageFor
} from "./shared-TOJPP3YW.js";
import {
  HOOK_LAUNCHER_FILE,
  hunchPaths
} from "./shared-RMPEXU5T.js";

// src/extractors/indexer.ts
import { readFileSync as readFileSync2 } from "node:fs";
import { dirname as dirname2, join as join6, posix as posix5 } from "node:path";

// src/extractors/parseAhead.ts
import { spawnSync } from "node:child_process";
import { existsSync as existsSync2, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as join2 } from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// src/extractors/parseCache.ts
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
var KEEP_DAYS = 14;
var today = () => Math.floor(Date.now() / 864e5);
function buildId() {
  const self = fileURLToPath(import.meta.url);
  if (self.endsWith(".ts") && process.env.HUNCH_PARSE_CACHE !== "1") return null;
  const stat = statSync(self);
  return `${HUNCH_VERSION}:${stat.size}:${stat.mtimeMs}`;
}
function pack(parsed, source) {
  return JSON.stringify({
    ...parsed,
    symbols: parsed.symbols.map(({ bodyText, ...s }) => source.slice(s.startByte, s.endByte).slice(0, MAX_BODY_TEXT_CHARS) === bodyText ? s : { ...s, bodyText })
  });
}
function unpack(body, source) {
  const parsed = JSON.parse(body);
  for (const s of parsed.symbols) s.bodyText ??= source.slice(s.startByte, s.endByte).slice(0, MAX_BODY_TEXT_CHARS);
  return parsed;
}
var NO_CACHE = { file: null, parsed: (_file, _source, parse) => parse(), close: () => {
} };
var FLUSH_CHARS = 16 * 1024 * 1024;
function openParseCache(root) {
  if (process.env.HUNCH_PARSE_CACHE === "0") return NO_CACHE;
  let file;
  try {
    const build = buildId();
    if (!build) return NO_CACHE;
    const shared = join(mainWorktreeRoot(root), ".hunch-cache");
    const dir = existsSync(shared) ? shared : join(root, ".hunch-cache");
    if (!existsSync(dir) && !existsSync(join(root, ".hunch"))) return NO_CACHE;
    mkdirSync(dir, { recursive: true });
    file = { path: join(dir, "parse.db"), build };
  } catch {
    return NO_CACHE;
  }
  return openParseCacheFile(file);
}
function openParseCacheFile(file) {
  const build = file.build;
  let db;
  try {
    db = openCacheDb(file.path, "CREATE TABLE IF NOT EXISTS parsed (key TEXT PRIMARY KEY, day INTEGER, body TEXT) WITHOUT ROWID");
  } catch {
    return NO_CACHE;
  }
  const day = today();
  const read = db.prepare("SELECT body, day FROM parsed WHERE key = ?");
  const learned = /* @__PURE__ */ new Map();
  let learnedChars = 0;
  const touched = [];
  const flush = () => {
    try {
      if (learned.size) withTx(db, () => {
        const put = db.prepare("INSERT OR REPLACE INTO parsed (key, day, body) VALUES (?, ?, ?)");
        for (const [key, body] of learned) put.run(key, day, body);
      }, "BEGIN IMMEDIATE");
    } catch {
    }
    learned.clear();
    learnedChars = 0;
  };
  return {
    file,
    parsed(file2, source, parse) {
      const key = createHash("sha256").update(`${build}\0${file2}\0`).update(source).digest("base64url");
      try {
        const row = read.get(key);
        if (row) {
          const hit = unpack(row.body, source);
          if (row.day !== day) touched.push(key);
          return hit;
        }
      } catch {
      }
      const parsed = parse();
      if (parsed) {
        const body = pack(parsed, source);
        learned.set(key, body);
        if ((learnedChars += body.length) > FLUSH_CHARS) flush();
      }
      return parsed;
    },
    close() {
      const wrote = learned.size > 0;
      flush();
      try {
        if (wrote || touched.length) withTx(db, () => {
          const touch = db.prepare("UPDATE parsed SET day = ? WHERE key = ?");
          for (const key of touched) touch.run(day, key);
          db.prepare("DELETE FROM parsed WHERE day < ?").run(day - KEEP_DAYS);
        }, "BEGIN IMMEDIATE");
      } catch {
      }
      try {
        db.close();
      } catch {
      }
    }
  };
}

// src/extractors/parseAhead.ts
var PARSE_AHEAD_FILES = 400;
function workerArgs() {
  const source = fileURLToPath2(new URL("../extractors/parseAheadWorker.ts", import.meta.url));
  return existsSync2(source) ? ["--import", import.meta.resolve("tsx"), source] : [fileURLToPath2(new URL("../extractors/parseAheadWorker.js", import.meta.url))];
}
function parseAhead(cache, root, source, after) {
  let own = null;
  try {
    if (!cache?.file) own = mkdtempSync(join2(tmpdir(), "hunch-parse-"));
    const file = cache?.file ?? { path: join2(own, "parse.db"), build: "once" };
    const task = { root, after, cache: file, ...source ? { source } : {} };
    const run = spawnSync(process.execPath, workerArgs(), { input: JSON.stringify(task), stdio: ["pipe", "ignore", "ignore"], windowsHide: true });
    if (!own) return cache;
    if (run.status === 0) {
      const opened = openParseCacheFile(file);
      const dir = own;
      return { ...opened, file: null, close: () => {
        opened.close();
        rmSync(dir, { recursive: true, force: true });
      } };
    }
  } catch {
  }
  if (own) rmSync(own, { recursive: true, force: true });
  return cache;
}

// src/extractors/helm.ts
var OPENERS = /* @__PURE__ */ new Set(["if", "range", "with", "block"]);
var CALL_RE = /(?<![A-Za-z0-9_])(?:include|template)\s+"([^"]+)"/g;
function extractHelmDirectives(source) {
  const symbols = [];
  const calls = [];
  const stack = [];
  let pos = 0;
  while (pos < source.length) {
    const open = source.indexOf("{{", pos);
    if (open === -1) break;
    const close = source.indexOf("}}", open + 2);
    if (close === -1) break;
    const innerStart = source[open + 2] === "-" ? open + 3 : open + 2;
    const innerEnd = close - 1 >= innerStart && source[close - 1] === "-" ? close - 1 : close;
    const inner = innerEnd > innerStart ? source.slice(innerStart, innerEnd) : "";
    const actionEnd = close + 2;
    pos = actionEnd;
    CALL_RE.lastIndex = 0;
    for (let m = CALL_RE.exec(inner); m; m = CALL_RE.exec(inner)) {
      const atChar = innerStart + m.index;
      calls.push({ callee: m[1], atChar, endChar: atChar + m[0].length, member: false });
    }
    const trimmed = inner.trim();
    const ws = trimmed.search(/\s/);
    const keyword = ws === -1 ? trimmed : trimmed.slice(0, ws);
    if (keyword === "define") {
      const rest = trimmed.slice(keyword.length).trimStart();
      let name = null;
      if (rest.startsWith('"')) {
        const q = rest.indexOf('"', 1);
        const candidate = q === -1 ? "" : rest.slice(1, q);
        if (candidate.length > 0) name = candidate;
      }
      stack.push({ start: open, name });
    } else if (OPENERS.has(keyword)) {
      stack.push({ start: open, name: null });
    } else if (keyword === "end") {
      const frame = stack.pop();
      if (frame && frame.name !== null) {
        const span = source.slice(frame.start, actionEnd);
        symbols.push({
          name: frame.name,
          kind: "variable",
          startChar: frame.start,
          endChar: actionEnd,
          loc: span.split("\n").length,
          bodyText: span.slice(0, MAX_BODY_TEXT_CHARS)
        });
      }
    }
  }
  return { symbols, calls };
}

// src/extractors/k8sManifest.ts
import { posix } from "node:path";
var POD_SPEC_PATH_BY_KIND = {
  Pod: "spec",
  Deployment: "spec.template.spec",
  StatefulSet: "spec.template.spec",
  DaemonSet: "spec.template.spec",
  Job: "spec.template.spec",
  ReplicaSet: "spec.template.spec",
  CronJob: "spec.jobTemplate.spec.template.spec"
};
var LABELS_PATH_BY_KIND = {
  Pod: "metadata.labels",
  Deployment: "spec.template.metadata.labels",
  StatefulSet: "spec.template.metadata.labels",
  DaemonSet: "spec.template.metadata.labels",
  Job: "spec.template.metadata.labels",
  ReplicaSet: "spec.template.metadata.labels",
  CronJob: "spec.jobTemplate.spec.template.metadata.labels"
};
var KNOWN_KINDS = /* @__PURE__ */ new Set([
  "Deployment",
  "StatefulSet",
  "DaemonSet",
  "Job",
  "CronJob",
  "Pod",
  "ReplicaSet",
  "Service",
  "ConfigMap",
  "Secret",
  "PersistentVolumeClaim",
  "Ingress",
  "HTTPRoute"
]);
var CLUSTER_SCOPED_KINDS = /* @__PURE__ */ new Set([
  "Namespace",
  "Node",
  "PersistentVolume",
  "StorageClass",
  "CustomResourceDefinition",
  "ClusterRole",
  "ClusterRoleBinding",
  "PriorityClass",
  "IngressClass",
  "RuntimeClass",
  "MutatingWebhookConfiguration",
  "ValidatingWebhookConfiguration",
  "APIService"
]);
function podPatterns(spec) {
  const out = [];
  for (const list of ["containers[]", "initContainers[]"]) {
    out.push(
      [`${spec}.${list}.envFrom[].configMapRef.name`, "ConfigMap"],
      [`${spec}.${list}.envFrom[].secretRef.name`, "Secret"],
      [`${spec}.${list}.env[].valueFrom.configMapKeyRef.name`, "ConfigMap"],
      [`${spec}.${list}.env[].valueFrom.secretKeyRef.name`, "Secret"]
    );
  }
  out.push(
    [`${spec}.volumes[].configMap.name`, "ConfigMap"],
    [`${spec}.volumes[].secret.secretName`, "Secret"],
    [`${spec}.volumes[].persistentVolumeClaim.claimName`, "PersistentVolumeClaim"],
    [`${spec}.imagePullSecrets[].name`, "Secret"]
  );
  return out;
}
var HTTPROUTE_BACKEND_NAME = "spec.rules[].backendRefs[].name";
var PATTERNS_BY_KIND = /* @__PURE__ */ new Map();
for (const [kind, spec] of Object.entries(POD_SPEC_PATH_BY_KIND)) PATTERNS_BY_KIND.set(kind, new Map(podPatterns(spec)));
PATTERNS_BY_KIND.set("Ingress", /* @__PURE__ */ new Map([
  ["spec.rules[].http.paths[].backend.service.name", "Service"],
  ["spec.defaultBackend.service.name", "Service"]
]));
PATTERNS_BY_KIND.set("HTTPRoute", /* @__PURE__ */ new Map([[HTTPROUTE_BACKEND_NAME, "Service"]]));
var DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;
var BLOCK_HEADER = /^[|>](?:[+-]\d*|\d+[+-]?)?$/u;
var KEY_LINE = /^([ \t]*)(-[ \t]+)?([A-Za-z0-9_./-]+):[ \t]*([\s\S]*)$/u;
var BARE_TEMPLATE = /^[ \t]*(?:-[ \t]+)?\{\{/u;
var BARE_MARKER = /^([ \t]*)-[ \t]*$/u;
var MARKER_TEXT = /^([ \t]*)-[ \t]+([\s\S]+)$/u;
var SEPARATOR = /^(?:---(?:[ \t][\s\S]*)?|\.\.\.[ \t]*)$/u;
function isValidNamespace(value) {
  return value !== "null" && DNS_LABEL.test(value);
}
function unquote(value) {
  if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value[value.length - 1] === value[0]) {
    return value.slice(1, -1);
  }
  return value;
}
function stripComment(value) {
  let quote = null;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    const wordStart = i === 0 || value[i - 1] === " " || value[i - 1] === "	";
    if (!wordStart) continue;
    if (c === '"' || c === "'") quote = c;
    else if (c === "#") return value.slice(0, i);
  }
  return value;
}
function indentOf(line) {
  let n = 0;
  while (n < line.length && (line[n] === " " || line[n] === "	")) n++;
  return n;
}
function makeRef(value, at) {
  const inner = unquote(value);
  const endChar = at + value.length;
  return inner.startsWith("{{") ? { form: "template", sourceText: inner, atChar: at, endChar } : { form: "literal", value: inner, atChar: at, endChar };
}
function scanDocument(docText, base) {
  const entries = [];
  const tainted = /* @__PURE__ */ new Set();
  const valueless = /* @__PURE__ */ new Set();
  const stack = [];
  let skipBody = null;
  const container = () => stack.length ? stack[stack.length - 1].path : "";
  const closeFrom = (indent) => {
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
  };
  const taintOpen = () => {
    tainted.add("");
    for (const f of stack) tainted.add(f.path);
  };
  const openItem = (dash, itemIndent) => {
    while (stack.length && stack[stack.length - 1].indent > dash) stack.pop();
    let seq = stack[stack.length - 1];
    if (seq && seq.kind === "key" && !seq.inline) {
      seq.kind = "seq";
      seq.next = 0;
    } else if (!seq || seq.kind !== "seq") {
      seq = { kind: "seq", indent: dash, path: seq ? seq.path : "", inline: true, next: 0 };
      stack.push(seq);
    }
    stack.push({ kind: "item", indent: itemIndent, path: `${seq.path}[${seq.next++}]`, inline: true, next: 0 });
  };
  for (const line of sourceLines(docText)) {
    const content = line.content;
    if (skipBody !== null) {
      if (content.trim() === "") continue;
      if (BARE_TEMPLATE.test(content)) {
        taintOpen();
        continue;
      }
      if (indentOf(content) > skipBody) continue;
      skipBody = null;
    }
    if (BARE_TEMPLATE.test(content)) {
      taintOpen();
      continue;
    }
    const bare = BARE_MARKER.exec(content);
    if (bare) {
      const dash = bare[1].length;
      openItem(dash, dash + 0.5);
      continue;
    }
    const itemText = MARKER_TEXT.exec(content);
    if (itemText && BLOCK_HEADER.test(stripComment(itemText[2]).trim())) {
      const dash = itemText[1].length;
      openItem(dash, dash + 1);
      skipBody = dash;
      continue;
    }
    const key = KEY_LINE.exec(content);
    if (key) {
      const indent = key[1].length;
      const keyCol = indent + (key[2]?.length ?? 0);
      if (key[2]) openItem(indent, keyCol - 1);
      closeFrom(keyCol);
      const parent = container();
      const path = parent ? `${parent}.${key[3]}` : key[3];
      const value = stripComment(key[4]).trim();
      let inline = true;
      if (value === "") {
        valueless.add(parent);
        inline = false;
      } else {
        if (value.startsWith("[") || value.startsWith("{") && !value.startsWith("{{")) tainted.add(path);
        if (BLOCK_HEADER.test(value)) {
          tainted.add(parent);
        } else {
          const colon = content.indexOf(":", indent);
          let pos = content.indexOf(value, colon + 1);
          if (pos < 0) pos = colon + 1;
          entries.push({ path, parent, ref: makeRef(value, base + line.start + pos) });
        }
      }
      stack.push({ kind: "key", indent: keyCol, path, inline, next: 0 });
      continue;
    }
    const trimmed = content.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    if (/^\s/u.test(content.slice(indentOf(content)))) {
      taintOpen();
      continue;
    }
    closeFrom(indentOf(content));
    tainted.add(container());
  }
  return { entries, tainted, valueless };
}
function resolveNamespace(refs) {
  if (refs.length === 0) return null;
  let found = null;
  for (const ref of refs) {
    if (ref.form !== "literal" || !isValidNamespace(ref.value)) return null;
    if (found !== null && found !== ref.value) return null;
    found = ref.value;
  }
  return found;
}
function labelMap(scan, at) {
  if (scan.tainted.has(at) || scan.valueless.has(at)) return null;
  const prefix = `${at}.`;
  const out = {};
  let count = 0;
  for (const e of scan.entries) {
    if (e.parent.startsWith(prefix)) return null;
    if (e.parent !== at) continue;
    if (e.ref.form !== "literal") return null;
    Object.defineProperty(out, e.path.slice(prefix.length), { value: e.ref.value, enumerable: true, writable: true, configurable: true });
    count++;
  }
  return count === 0 ? null : out;
}
function assemble(scan, docStart, docText, opts) {
  const empty = { resource: null, references: [], selector: null, labels: null };
  const { entries } = scan;
  const kindEntry = entries.find((e) => e.path === "kind");
  if (!kindEntry || kindEntry.ref.form !== "literal" || !KNOWN_KINDS.has(kindEntry.ref.value)) return empty;
  const kind = kindEntry.ref.value;
  const byPath = /* @__PURE__ */ new Map();
  for (const e of entries) {
    const list = byPath.get(e.path);
    if (list) list.push(e);
    else byPath.set(e.path, [e]);
  }
  const refsAt = (path) => (byPath.get(path) ?? []).map((e) => e.ref);
  const override = opts?.namespace;
  const namespace = override !== void 0 && !CLUSTER_SCOPED_KINDS.has(kind) ? override : resolveNamespace(refsAt("metadata.namespace"));
  const nameEntry = byPath.get("metadata.name")?.[0];
  const resource = nameEntry ? { kind, name: nameEntry.ref, namespace, startChar: docStart, endChar: docStart + docText.length } : null;
  const references = [];
  const patterns = PATTERNS_BY_KIND.get(kind);
  if (patterns) {
    for (const e of entries) {
      const refKind = patterns.get(e.path.replace(/\[\d+\]/gu, "[]"));
      if (!refKind) continue;
      let ns = namespace;
      if (kind === "HTTPRoute") {
        const sibling = refsAt(`${e.parent}.namespace`);
        if (sibling.length > 0) ns = resolveNamespace(sibling);
      }
      references.push({ refKind, name: e.ref, namespace: ns });
    }
  }
  const owners = /* @__PURE__ */ new Map();
  const ownerPath = /^metadata\.ownerReferences\[(\d+)\]\.(name|kind)$/u;
  for (const e of entries) {
    const m = ownerPath.exec(e.path);
    if (!m) continue;
    const group = owners.get(m[1]) ?? {};
    group[m[2]] = e.ref;
    owners.set(m[1], group);
  }
  for (const g of owners.values()) {
    if (g.name && g.kind && g.kind.form === "literal") references.push({ refKind: g.kind.value, name: g.name, namespace });
  }
  const labelsPath = LABELS_PATH_BY_KIND[kind];
  return {
    resource,
    references,
    selector: kind === "Service" ? labelMap(scan, "spec.selector") : null,
    labels: labelsPath ? labelMap(scan, labelsPath) : null
  };
}
function extractK8sManifest(source, opts) {
  const spans = [];
  let start = 0;
  for (const line of sourceLines(source)) {
    if (!SEPARATOR.test(line.content)) continue;
    spans.push({ start, end: line.start });
    start = line.end + eolLengthAt(source, line.end);
  }
  spans.push({ start, end: source.length });
  return spans.map(({ start: s, end }) => {
    const docText = source.slice(s, end);
    return assemble(scanDocument(docText, s), s, docText, opts);
  });
}
function namespacesCompatible(a, b) {
  return a === null || b === null || a === b;
}
function isKustomizationFile(path) {
  return /(?:^|\/)(?:kustomization\.ya?ml|Kustomization)$/u.test(path);
}
function extractKustomization(source) {
  let namespace = null;
  const resources = [];
  let inResources = false;
  for (const line of sourceLines(source)) {
    const text = stripComment(line.content).trimEnd();
    if (text === "") continue;
    if (inResources) {
      const item = /^[ \t]*-[ \t]+(\S[\s\S]*)$/u.exec(text);
      if (item) {
        resources.push(unquote(item[1].trim()));
        continue;
      }
    }
    if (/^[ \t]/u.test(text)) continue;
    inResources = false;
    const m = /^([A-Za-z]+):(?:[ \t]+([\s\S]*))?$/u.exec(text);
    if (!m) continue;
    const value = (m[2] ?? "").trim();
    if (m[1] === "namespace") {
      const ns = unquote(value);
      namespace = isValidNamespace(ns) ? ns : null;
    } else if (m[1] === "resources") {
      if (value === "") inResources = true;
      else if (value.startsWith("[") && value.endsWith("]")) {
        for (const part of value.slice(1, -1).split(",")) {
          const entry = unquote(part.trim());
          if (entry !== "") resources.push(entry);
        }
      }
    }
  }
  return { namespace, resources };
}
function kustomizeNamespaces(kustomizations, files) {
  const filesOf = /* @__PURE__ */ new Map();
  const basesOf = /* @__PURE__ */ new Map();
  const referenced = /* @__PURE__ */ new Set();
  for (const [dir, info] of kustomizations) {
    const ownFiles = [];
    const bases = [];
    for (const entry of info.resources) {
      if (entry === "") continue;
      let resolved = posix.join(dir, entry).replace(/\/+$/u, "");
      if (resolved === ".") resolved = "";
      if (resolved === ".." || resolved.startsWith("../")) continue;
      if (files.has(resolved)) ownFiles.push(resolved);
      else if (kustomizations.has(resolved) && resolved !== dir) {
        bases.push(resolved);
        referenced.add(resolved);
      }
    }
    filesOf.set(dir, ownFiles);
    basesOf.set(dir, bases);
  }
  const seen = /* @__PURE__ */ new Set();
  const recorded = /* @__PURE__ */ new Map();
  const render = (dir, outer) => {
    const key = `${dir}\0${outer ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    const effective = outer ?? kustomizations.get(dir).namespace;
    for (const file of filesOf.get(dir)) {
      const set = recorded.get(file) ?? /* @__PURE__ */ new Set();
      set.add(effective);
      recorded.set(file, set);
    }
    for (const base of basesOf.get(dir)) render(base, effective);
  };
  for (const dir of kustomizations.keys()) if (!referenced.has(dir)) render(dir, null);
  const out = /* @__PURE__ */ new Map();
  for (const [file, set] of recorded) {
    if (set.size > 1) out.set(file, null);
    else {
      const only = [...set][0];
      if (only !== null) out.set(file, only);
    }
  }
  return out;
}

// src/core/externalImports.ts
function externalPackage(specifier) {
  const value = specifier.trim();
  if (!value || value.startsWith(".") || value.startsWith("/") || value.startsWith("#") || /^[a-z]+:\/\//i.test(value)) return null;
  if (value.startsWith("node:")) return /^node:[A-Za-z0-9_./-]+$/.test(value) ? value : null;
  if (value.startsWith("@")) {
    const [scope, name] = value.split("/");
    return scope && name ? `${scope}/${name}` : null;
  }
  return value.split("/")[0] || null;
}
function externalImportNodeId(specifier) {
  const dependency = externalPackage(specifier);
  return dependency ? `ext_${shortHash(dependency)}` : null;
}
var importingFileId = (file) => `file_${shortHash(file)}`;
function withFileImports(symbols, edges) {
  if (!edges.some((e) => e.from.startsWith("file_"))) return edges;
  const byFile = /* @__PURE__ */ new Map();
  for (const { id, file } of symbols) {
    const key = importingFileId(file), ids = byFile.get(key);
    if (ids) ids.push(id);
    else byFile.set(key, [id]);
  }
  for (const ids of byFile.values()) ids.sort();
  return edges.flatMap((e) => e.from.startsWith("file_") ? (byFile.get(e.from) ?? []).map((from) => ({ ...e, id: edgeId(from, e.to, e.type), from })) : [e]);
}

// src/extractors/packageEntry.ts
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join as join4, posix as posix3 } from "node:path";

// src/core/relativeImports.ts
import { dirname, join as join3, posix as posix2 } from "node:path";
function toPosix(path) {
  return path.split(/[\\/]/).join(posix2.sep);
}
function relativeImportCandidates(fromFile, specifier) {
  if (!specifier.startsWith(".") || specifier.includes("\0")) return [];
  const base = toPosix(join3(dirname(fromFile), specifier));
  return [.../* @__PURE__ */ new Set([
    base.replace(/\.js$/, ".ts"),
    base.replace(/\.js$/, ".tsx"),
    base.replace(/\.jsx$/, ".tsx"),
    base + ".ts",
    base + ".tsx",
    base,
    base + ".js",
    toPosix(join3(base, "index.ts")),
    toPosix(join3(base, "index.tsx")),
    toPosix(join3(base, "index.js"))
  ])];
}
function resolveRelativeImport(fromFile, specifier, availableFiles) {
  const candidates = relativeImportCandidates(fromFile, specifier);
  if (candidates.length === 0) return { path: null, matches: [] };
  const available = availableFiles instanceof Set ? availableFiles : new Set(availableFiles);
  const matches = candidates.filter((candidate) => available.has(candidate));
  return { path: matches[0] ?? null, matches };
}

// src/extractors/packageEntry.ts
var TS_PASSES_ON = /^\s*export\s+(?:type\s+)?(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s*["']([^"']+)["']/gm;
var PY_PASSES_ON = /^from\s+([.\w]+)\s+import\b/gm;
function passedOn(file, source) {
  const re = /(?:^|\/)__init__\.pyi?$/.test(file) ? PY_PASSES_ON : /\.[cm]?[jt]sx?$/.test(file) && source.includes(" from ") ? TS_PASSES_ON : null;
  return re ? [...new Set([...source.matchAll(re)].map((m) => m[1]).filter((spec) => !/^\.+$/.test(spec)))] : [];
}
var MAX_MANIFESTS = 2e3;
function workspacePackages(root, tracked) {
  let dirs;
  const load = () => {
    const found = /* @__PURE__ */ new Map();
    let files = [];
    try {
      files = execFileSync("git", ["-C", root, "ls-files", "-z", "--", "package.json", "*/package.json"], { encoding: "utf8", env: foreignRepoEnv(process.env), maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "ignore"] }).split("\0").filter(Boolean);
    } catch {
      return found;
    }
    if (files.length < 2 || files.length > MAX_MANIFESTS) return found;
    for (const file of files) try {
      const { name, source, main } = JSON.parse(readFileSync(join4(root, file), "utf8"));
      if (typeof name !== "string") continue;
      const opens = [source, main].find((v) => typeof v === "string");
      found.set(name, found.has(name) ? null : { dir: posix3.dirname(file), ...opens ? { main: opens } : {} });
    } catch {
    }
    return found;
  };
  return (specifier) => {
    const m = /^((?:@[^/]+\/)?[^./@][^/]*)(?:\/(.+))?$/.exec(specifier);
    if (!m) return [];
    const at = (dirs ??= load()).get(m[1]);
    if (!at) return [];
    const from = posix3.join(at.dir, "package.json");
    const tries = m[2] ? [`./src/${m[2]}`, `./${m[2]}`] : ["./src/index", "./index", "./lib/index", ...at.main ? [`./${at.main.replace(/^\.\//, "")}`] : []];
    for (const path of tries) {
      const hit = resolveRelativeImport(from, path, tracked).path;
      if (hit) return [hit];
    }
    return [];
  };
}

// src/extractors/elixir.ts
var DIRECTIVE_HEAD = /^(alias|import|require|use)\b\s*\(?\s*/u;
var MODULE_REF = /^((?:__MODULE__|[A-Z]\w*)(?:\.[A-Z]\w*)*)/u;
var MODULE_PART = /^[A-Z]\w*(?:\.[A-Z]\w*)*$/u;
function parseElixirDirective(text) {
  const clean = text.replace(/#[^\n]*/gu, "");
  const head = DIRECTIVE_HEAD.exec(clean.trimStart());
  if (!head) return null;
  const kind = head[1];
  const rest = clean.trimStart().slice(head[0].length);
  const mod = MODULE_REF.exec(rest);
  if (!mod) return { kind, modules: [] };
  const base = stripElixirPrefix(mod[1]);
  const after = rest.slice(mod[0].length).trimStart();
  const binds = kind === "alias" || kind === "require";
  if (after.startsWith(".{")) {
    const close = after.indexOf("}");
    if (close < 0) return { kind, modules: [] };
    const parts = after.slice(2, close).split(",").map((part) => part.trim()).filter(Boolean);
    if (!parts.every((part) => MODULE_PART.test(part))) return { kind, modules: [] };
    return {
      kind,
      // `alias A.{B.C}` binds the LAST segment, `C`, like a plain alias; `require`
      // binds nothing without `as:`, which a multi-form cannot carry.
      modules: parts.map((part) => ({ ref: `${base}.${part}`, local: kind === "alias" ? lastSegment(part) : null }))
    };
  }
  const as = /^,\s*(?:[\s\S]*?\b)?as:\s*([A-Z]\w*)\b/u.exec(after);
  const local = as && binds ? as[1] : kind === "alias" ? lastSegment(base) : null;
  return { kind, modules: [{ ref: base, local }] };
}
function stripElixirPrefix(ref) {
  return ref.startsWith("Elixir.") ? ref.slice("Elixir.".length) : ref;
}
function lastSegment(ref) {
  return ref.slice(ref.lastIndexOf(".") + 1);
}
var IMPORT_ONLY = /\bonly:\s*\[([^\]]*)\]/u;
var IMPORT_EXCEPT = /\bexcept:\s*\[([^\]]*)\]/u;
var KEYWORD_NAME = /(?:([a-z_]\w*[?!]?)\s*:\s*\d+|\{\s*:([a-z_]\w*[?!]?)\s*,\s*\d+\s*\})/gu;
function parseElixirImportFilter(text) {
  const clean = text.replace(/#[^\n]*/gu, "");
  const names = (list) => new Set([...(list ?? "").matchAll(KEYWORD_NAME)].map((match) => match[1] ?? match[2]));
  const except = names(IMPORT_EXCEPT.exec(clean)?.[1]);
  const only = IMPORT_ONLY.exec(clean);
  if (only) return { only: names(only[1]), except };
  if (/\bonly:\s*:(?:macros|sigils)\b/u.test(clean)) return { only: /* @__PURE__ */ new Set(), except };
  return { only: null, except };
}
var IMPL_TEXT = /^defimpl\b/u;
function isModuleSymbol(symbol) {
  return symbol.kind === "class" || symbol.kind === "interface";
}
function analyzeElixirFile(parsed) {
  const { symbols } = parsed;
  const moduleFqn = /* @__PURE__ */ new Map();
  const parentModule = symbols.map((symbol, index) => {
    let best = -1;
    for (let i = 0; i < index; i++) {
      const candidate = symbols[i];
      if (!isModuleSymbol(candidate)) continue;
      if (candidate.startByte <= symbol.startByte && symbol.endByte <= candidate.endByte && (candidate.startByte !== symbol.startByte || candidate.endByte !== symbol.endByte)) best = i;
    }
    return best;
  });
  const owner = symbols.map((symbol, index) => isModuleSymbol(symbol) ? index : parentModule[index]);
  const analysis = {
    symbols,
    moduleFqn,
    owner,
    parentModule,
    scopes: /* @__PURE__ */ new Map(),
    referencedModules: [],
    directiveTargets: /* @__PURE__ */ new Map(),
    remoteCalls: /* @__PURE__ */ new Map()
  };
  const scopeOf = (key) => {
    let scope = analysis.scopes.get(key);
    if (!scope) analysis.scopes.set(key, scope = { aliases: [], imports: [] });
    return scope;
  };
  symbols.forEach((symbol, index) => {
    if (!isModuleSymbol(symbol)) return;
    if (IMPL_TEXT.test(symbol.bodyText)) {
      moduleFqn.set(index, null);
      return;
    }
    const parent = parentModule[index];
    const parentFqn = parent >= 0 ? moduleFqn.get(parent) ?? null : null;
    if (parent >= 0 && parentFqn === null) {
      moduleFqn.set(index, null);
      return;
    }
    const written = stripElixirPrefix(symbol.name);
    if (written.startsWith("__MODULE__.")) {
      moduleFqn.set(index, parentFqn ? `${parentFqn}${written.slice("__MODULE__".length)}` : null);
      return;
    }
    moduleFqn.set(index, parentFqn ? `${parentFqn}.${written}` : written);
    if (parentFqn) {
      const first = written.split(".")[0];
      scopeOf(parent).aliases.push({ at: symbol.startByte, local: first, fqn: `${parentFqn}.${first}` });
    }
  });
  const directives = parsed.relations.filter((relation) => relation.label === "alias" || relation.label === "import" || relation.label === "require" || relation.label === "use").sort((a, b) => a.atByte - b.atByte);
  const referencedModules = /* @__PURE__ */ new Set();
  for (const relation of directives) {
    const directive = parseElixirDirective(relation.target);
    if (!directive) continue;
    const scope = scopeOf(innermostAt(analysis, relation.atByte));
    const targets = [];
    analysis.directiveTargets.set(relation.atByte, targets);
    for (const { ref, local } of directive.modules) {
      const fqn = elixirExpandAt(analysis, relation.atByte, ref);
      if (!fqn) continue;
      targets.push(fqn);
      referencedModules.add(fqn);
      if (directive.kind === "import") scope.imports.push({ at: relation.atByte, module: fqn, ...parseElixirImportFilter(relation.target) });
      if (local) scope.aliases.push({ at: relation.atByte, local, fqn });
    }
  }
  analysis.referencedModules = [...referencedModules];
  for (const call of parsed.builtinMemberCalls ?? []) {
    if (!call.qualifier) continue;
    const index = innermostAt(analysis, call.atByte);
    if (index < 0) continue;
    const module = elixirExpandAt(analysis, call.atByte, call.qualifier);
    if (!module) continue;
    const list = analysis.remoteCalls.get(index) ?? [];
    if (!list.some((known) => known.callee === call.callee && known.module === module)) list.push({ callee: call.callee, module });
    analysis.remoteCalls.set(index, list);
  }
  return analysis;
}
function innermostAt(analysis, at) {
  let found = -1;
  analysis.symbols.forEach((symbol, index) => {
    if (symbol.startByte > at || at >= symbol.endByte) return;
    const best = found >= 0 ? analysis.symbols[found] : null;
    if (!best || symbol.endByte - symbol.startByte < best.endByte - best.startByte) found = index;
  });
  return found;
}
function scopeChain(analysis, key) {
  const chain = [];
  for (let cur = key; cur >= 0; cur = analysis.parentModule[cur] ?? -1) chain.push(cur);
  chain.push(-1);
  return chain;
}
function elixirAliasesAt(analysis, at) {
  const merged = /* @__PURE__ */ new Map();
  for (const key of scopeChain(analysis, innermostAt(analysis, at))) {
    const own = /* @__PURE__ */ new Map();
    for (const binding of analysis.scopes.get(key)?.aliases ?? []) {
      if (binding.at >= at) continue;
      const prior = own.get(binding.local);
      if (!prior || binding.at >= prior.at) own.set(binding.local, { at: binding.at, fqn: binding.fqn });
    }
    for (const [local, { fqn }] of own) if (!merged.has(local)) merged.set(local, fqn);
  }
  return merged;
}
function elixirImportsIn(analysis, index) {
  const end = analysis.symbols[index]?.endByte ?? 0;
  return scopeChain(analysis, index).flatMap((key) => analysis.scopes.get(key)?.imports ?? []).filter((entry) => entry.at < end);
}
function contextAt(analysis, at) {
  let cur = innermostAt(analysis, at);
  if (cur >= 0 && !isModuleSymbol(analysis.symbols[cur])) cur = analysis.parentModule[cur] ?? -1;
  return cur >= 0 ? analysis.moduleFqn.get(cur) ?? null : null;
}
function elixirExpandAt(analysis, at, ref) {
  return expandElixirModule(ref, elixirAliasesAt(analysis, at), contextAt(analysis, at));
}
function expandElixirModule(ref, aliases, context) {
  const written = stripElixirPrefix(ref);
  if (written === "__MODULE__" || written.startsWith("__MODULE__.")) {
    return context ? `${context}${written.slice("__MODULE__".length)}` : null;
  }
  if (!MODULE_PART.test(written)) return null;
  const dot = written.indexOf(".");
  const first = dot < 0 ? written : written.slice(0, dot);
  if (!aliases.has(first)) return written;
  const target = aliases.get(first);
  return target ? `${target}${dot < 0 ? "" : written.slice(dot)}` : null;
}

// src/extractors/php.ts
import { posix as posix4 } from "node:path";
function object(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}
function safeComposerDirectory(value) {
  const normalized = value.replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/+$/, "");
  if (!normalized || normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized) || normalized.split("/").some((part) => !part || part === "." || part === "..")) return null;
  return normalized;
}
function composerPsr4Mappings(value) {
  const root = object(value);
  if (!root) return [];
  const merged = /* @__PURE__ */ new Map();
  for (const sectionName of ["autoload", "autoload-dev"]) {
    const psr4 = object(object(root[sectionName])?.["psr-4"]);
    if (!psr4) continue;
    for (const [prefix, raw] of Object.entries(psr4)) {
      if (!prefix || prefix.length > 512 || !prefix.endsWith("\\")) continue;
      const values = Array.isArray(raw) ? raw : [raw];
      for (const entry of values) {
        if (typeof entry !== "string") continue;
        const directory = safeComposerDirectory(entry);
        if (directory) (merged.get(prefix) ?? merged.set(prefix, /* @__PURE__ */ new Set()).get(prefix)).add(directory);
      }
    }
  }
  return [...merged].map(([prefix, directories]) => ({ prefix, directories: [...directories].sort(compareCodeUnits) })).sort((a, b) => b.prefix.length - a.prefix.length || compareCodeUnits(a.prefix, b.prefix));
}
function splitAliases(value) {
  const match = /^(.+?)\s+as\s+([A-Za-z_][A-Za-z0-9_]*)$/i.exec(value.trim());
  return match ? { name: match[1].trim(), alias: match[2] } : { name: value.trim(), alias: null };
}
function parsePhpUseDeclaration(raw) {
  if (!/^\s*use\b/i.test(raw)) return [];
  let body = raw.trim().replace(/^use\s+/i, "").replace(/;\s*$/, "").trim();
  body = body.replace(/^(?:function|const)\s+/i, "").trim();
  const out = [];
  const open = body.indexOf("{");
  const close = body.lastIndexOf("}");
  const add = (value, prefix = "") => {
    const typed = value.trim().replace(/^(?:function|const)\s+/i, "");
    const { name, alias } = splitAliases(typed);
    const fqn = `${prefix}${name}`.replace(/^\\+/, "").replace(/\\+/g, "\\");
    if (!/^[A-Za-z_][A-Za-z0-9_]*(?:\\[A-Za-z_][A-Za-z0-9_]*)*$/.test(fqn)) return;
    out.push({ fqn, alias: alias ?? fqn.split("\\").pop() });
  };
  if (open >= 0 && close > open) {
    const prefix = body.slice(0, open).trim().replace(/\\?$/, "\\");
    for (const item of body.slice(open + 1, close).split(",")) add(item, prefix);
  } else {
    for (const item of body.split(",")) add(item);
  }
  return out;
}
function mapFqnToFiles(fqn, mappings, files) {
  const out = [];
  for (const mapping of mappings) {
    if (!fqn.startsWith(mapping.prefix)) continue;
    const suffix = fqn.slice(mapping.prefix.length).replaceAll("\\", "/");
    if (!suffix) continue;
    for (const directory of mapping.directories) {
      const candidate = `${directory}/${suffix}.php`;
      if (files.has(candidate)) out.push(candidate);
    }
    if (out.length) break;
  }
  return [...new Set(out)].sort();
}
function useAliasMap(useDeclarations) {
  const aliases = /* @__PURE__ */ new Map();
  for (const declaration of useDeclarations) {
    for (const entry of parsePhpUseDeclaration(declaration)) aliases.set(entry.alias.toLowerCase(), entry.fqn);
  }
  return aliases;
}
function expandedFqn(reference, namespace, useDeclarations) {
  const raw = reference.trim();
  if (!raw || /^(?:self|static|parent)$/i.test(raw) || raw.startsWith("$")) return null;
  if (raw.startsWith("\\")) return raw.replace(/^\\+/, "");
  if (/^namespace\\/i.test(raw)) return namespace ? `${namespace}\\${raw.slice("namespace\\".length)}` : raw.slice("namespace\\".length);
  const parts = raw.split("\\");
  const imported = useAliasMap(useDeclarations).get(parts[0].toLowerCase());
  if (imported) return [imported, ...parts.slice(1)].join("\\");
  return namespace ? `${namespace}\\${raw}` : raw;
}
function resolvePhpReference(reference, namespace, useDeclarations, mappings, files) {
  const fqn = expandedFqn(reference, namespace, useDeclarations);
  const fallback = reference.replace(/^\\+/, "").split("\\").pop() ?? reference;
  if (!fqn) return { symbolName: fallback, files: [] };
  return { symbolName: fqn.split("\\").pop(), files: mapFqnToFiles(fqn, mappings, files) };
}
function includeTarget(fromFile, expression, files) {
  if (!/^\s*(?:include|include_once|require|require_once)\b/i.test(expression)) return [];
  const literals = [...expression.matchAll(/['"]([^'"]+)(?:['"]|$)/g)].map((match) => match[1]).filter(Boolean);
  if (literals.length !== 1) return [];
  let literal = literals[0].replaceAll("\\", "/");
  if (literal.includes("\0")) return [];
  let base = posix4.dirname(fromFile);
  const anchoredToDir = /__DIR__/i.test(expression);
  if (/dirname\s*\(\s*__DIR__\s*\)/i.test(expression)) base = posix4.dirname(base);
  else if (!anchoredToDir && !/^\s*(?:include|include_once|require|require_once)\s*['"]/i.test(expression)) return [];
  if (literal.startsWith("/")) {
    if (!anchoredToDir) return [];
    literal = literal.replace(/^\/+/, "");
  }
  const candidate = posix4.normalize(posix4.join(base, literal)).replace(/^\.\//, "");
  if (!candidate || candidate === ".." || candidate.startsWith("../")) return [];
  return files.has(candidate) ? [candidate] : [];
}
function resolvePhpImportTargets(fromFile, capture, namespace, useDeclarations, mappings, files) {
  if (/^\s*use\b/i.test(capture)) {
    return [...new Set(parsePhpUseDeclaration(capture).flatMap((entry) => mapFqnToFiles(entry.fqn, mappings, files)))].sort();
  }
  if (/^\s*(?:include|include_once|require|require_once)\b/i.test(capture)) {
    return includeTarget(fromFile, capture, files);
  }
  return resolvePhpReference(capture, namespace, useDeclarations, mappings, files).files;
}
function phpExternalSpecifier(capture) {
  const imported = parsePhpUseDeclaration(capture)[0]?.fqn ?? capture.replace(/^\\+/, "").trim();
  if (!imported || /^\s*(?:include|include_once|require|require_once)\b/i.test(imported)) return null;
  const vendor = imported.split("\\")[0];
  return vendor && /^[A-Za-z_][A-Za-z0-9_]*$/.test(vendor) ? `php:${vendor.toLowerCase()}` : null;
}

// src/extractors/repoSource.ts
import { execFileSync as execFileSync2 } from "node:child_process";
import { createHash as createHash2 } from "node:crypto";
import { lstatSync, readdirSync } from "node:fs";
import { join as join5 } from "node:path";
import { TextDecoder } from "node:util";
var SKIP_DIRS = /* @__PURE__ */ new Set(["node_modules", ".git", "dist", "build", ".hunch", "coverage", ".next", "out"]);
var ORDINARY_BLOB_MODES = /* @__PURE__ */ new Set(["100644", "100755"]);
var GIT_MAX_LISTING_BYTES = 64 * 1024 * 1024;
var GIT_MAX_BLOB_BATCH_BYTES = 64 * 1024 * 1024;
var GIT_MAX_BLOB_BATCH_ITEMS = 2048;
function rawContentHash(bytes) {
  return `sha1:${createHash2("sha1").update(bytes).digest("hex")}`;
}
function decodedSource(path, mode, bytes) {
  const contentHash = rawContentHash(bytes);
  try {
    return { source: UTF8_DECODER.decode(bytes), mode, contentHash };
  } catch {
    return {
      source: null,
      mode,
      contentHash,
      issue: { path, code: "invalid_encoding", detail: `${path} is not valid UTF-8 and cannot be parsed losslessly` }
    };
  }
}
function gitEnv(preserveInvocationIndex = false) {
  const env = {
    ...foreignRepoEnv(process.env),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: gitNullDevice(),
    GIT_NO_REPLACE_OBJECTS: "1"
  };
  if (preserveInvocationIndex && process.env.GIT_INDEX_FILE) {
    env.GIT_INDEX_FILE = process.env.GIT_INDEX_FILE;
  }
  return env;
}
function gitBuffer(root, args, maxBuffer = GIT_MAX_LISTING_BYTES, preserveInvocationIndex = false) {
  return execFileSync2("git", ["-C", root, ...args], {
    encoding: "buffer",
    env: gitEnv(preserveInvocationIndex),
    maxBuffer,
    stdio: ["ignore", "pipe", "ignore"],
    timeout: 15e3
  });
}
function gitBufferInput(root, args, input, maxBuffer) {
  return execFileSync2("git", ["-C", root, ...args], {
    encoding: "buffer",
    env: gitEnv(),
    input: Buffer.from(input, "ascii"),
    maxBuffer,
    stdio: ["pipe", "pipe", "ignore"],
    timeout: 15e3
  });
}
function gitText(root, args) {
  return gitBuffer(root, args, 1024 * 1024).toString("utf8").trim();
}
function isGitRepository(root) {
  try {
    return gitText(root, ["rev-parse", "--is-inside-work-tree"]) === "true";
  } catch {
    return false;
  }
}
function isSafeRelativePath(path) {
  const segments = path.split("/");
  return !!path && !path.startsWith("/") && !path.includes("\\") && !/^[A-Za-z]:/.test(path) && segments.every((segment) => !!segment && segment !== "." && segment !== ".." && segment.toLowerCase() !== ".git");
}
function isSkippedPath(path) {
  return path === HOOK_LAUNCHER_FILE || path.split("/").some((segment) => SKIP_DIRS.has(segment));
}
function isIndexedCodePath(path) {
  return languageFor(path) !== null && !isSkippedPath(path);
}
var UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });
function nulRecords(bytes) {
  const records = [];
  let start = 0;
  for (let end = bytes.indexOf(0, start); end !== -1; end = bytes.indexOf(0, start)) {
    if (end > start) records.push(bytes.subarray(start, end));
    start = end + 1;
  }
  if (start < bytes.length) records.push(bytes.subarray(start));
  return records;
}
function decodeGitPath(bytes) {
  try {
    const path = UTF8_DECODER.decode(bytes);
    return { path, invalidUtf8: false, indexedCode: isIndexedCodePath(path) };
  } catch {
    const fingerprint = createHash2("sha256").update(bytes).digest("hex");
    return { path: `<non-utf8-git-path:sha256:${fingerprint}>`, invalidUtf8: true, indexedCode: true };
  }
}
function issueEntry(path, mode, code, detail) {
  const issue = { path, code, detail };
  return { path, mode, read: () => ({ source: null, mode, issue }) };
}
function filesystemEntry(root, path, allowMissing) {
  const readFile = createRepoFileBufferReader(root);
  return {
    path,
    mode: "filesystem",
    read: () => {
      const absolute = join5(root, path);
      let stat;
      try {
        stat = lstatSync(absolute);
      } catch (error) {
        if (allowMissing && error.code === "ENOENT") {
          return { source: null, mode: "absent", absent: true };
        }
        return {
          source: null,
          mode: "filesystem",
          issue: { path, code: "read_failed", detail: `${path} disappeared or could not be inspected` }
        };
      }
      if (stat.isSymbolicLink()) {
        return { source: null, mode: "120000", issue: { path, code: "symlink", detail: `${path} is a symlink` } };
      }
      if (!stat.isFile()) {
        return { source: null, mode: "non-regular", issue: { path, code: "non_regular", detail: `${path} is not a regular file` } };
      }
      const mode = stat.mode & 73 ? "100755" : "100644";
      if (stat.size > MAX_REPO_SOURCE_FILE_BYTES) {
        return { source: null, mode, issue: { path, code: "oversized", detail: `${path} exceeds the ${MAX_REPO_SOURCE_FILE_BYTES}-byte source limit` } };
      }
      const bytes = readFile(absolute);
      return bytes === null ? { source: null, mode, issue: { path, code: "read_failed", detail: `${path} changed identity or could not be read safely` } } : decodedSource(path, mode, bytes);
    }
  };
}
function gitBlobEntry(root, path, mode, oid) {
  return {
    path,
    mode,
    read: () => {
      try {
        const type = gitText(root, ["cat-file", "-t", oid]);
        const size = Number(gitText(root, ["cat-file", "-s", oid]));
        if (type !== "blob" || !Number.isSafeInteger(size) || size < 0) {
          return { source: null, mode, issue: { path, code: "read_failed", detail: `${path} does not resolve to an ordinary blob` } };
        }
        if (size > MAX_REPO_SOURCE_FILE_BYTES) {
          return { source: null, mode, issue: { path, code: "oversized", detail: `${path} exceeds the ${MAX_REPO_SOURCE_FILE_BYTES}-byte source limit` } };
        }
        const bytes = gitBuffer(root, ["cat-file", "blob", oid], MAX_REPO_SOURCE_FILE_BYTES + 1);
        if (bytes.length !== size) {
          return { source: null, mode, issue: { path, code: "read_failed", detail: `${path} blob length changed while scanning` } };
        }
        return decodedSource(path, mode, bytes);
      } catch {
        return { source: null, mode, issue: { path, code: "read_failed", detail: `${path} blob could not be read` } };
      }
    }
  };
}
function checkedGitBlobs(root, candidates) {
  if (candidates.length === 0) return { readable: [], rejected: [] };
  const raw = gitBufferInput(
    root,
    ["cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"],
    `${candidates.map((candidate) => candidate.oid).join("\n")}
`,
    GIT_MAX_LISTING_BYTES
  ).toString("ascii");
  const lines = raw.endsWith("\n") ? raw.slice(0, -1).split("\n") : raw.split("\n");
  if (lines.length !== candidates.length) throw new Error("Git blob batch check returned an incomplete result");
  const readable = [];
  const rejected = [];
  for (const [index, candidate] of candidates.entries()) {
    const line = lines[index] ?? "";
    const match = line.match(/^([0-9a-f]{40,64}) ([a-z]+) ([0-9]+)$/i);
    const size = match ? Number(match[3]) : Number.NaN;
    if (line.toLowerCase() === `${candidate.oid} missing`) {
      rejected.push(issueEntry(candidate.path, candidate.mode, "read_failed", `${candidate.path} blob could not be read`));
    } else if (!match || match[1].toLowerCase() !== candidate.oid || match[2] !== "blob" || !Number.isSafeInteger(size) || size < 0) {
      rejected.push(issueEntry(
        candidate.path,
        candidate.mode,
        "read_failed",
        `${candidate.path} does not resolve to an ordinary blob`
      ));
    } else if (size > MAX_REPO_SOURCE_FILE_BYTES) {
      rejected.push(issueEntry(
        candidate.path,
        candidate.mode,
        "oversized",
        `${candidate.path} exceeds the ${MAX_REPO_SOURCE_FILE_BYTES}-byte source limit`
      ));
    } else {
      readable.push({ ...candidate, size });
    }
  }
  return { readable, rejected };
}
function readGitBlobBatch(root, batch) {
  try {
    const expectedBytes = batch.reduce((total, candidate) => total + candidate.size + 160, 0);
    const raw = gitBufferInput(
      root,
      ["cat-file", "--batch"],
      `${batch.map((candidate) => candidate.oid).join("\n")}
`,
      Math.max(1024 * 1024, expectedBytes)
    );
    const results = [];
    let cursor = 0;
    for (const candidate of batch) {
      const headerEnd = raw.indexOf(10, cursor);
      if (headerEnd < 0) throw new Error("Git blob batch omitted an object header");
      const header = raw.subarray(cursor, headerEnd).toString("ascii");
      const match = header.match(/^([0-9a-f]{40,64}) blob ([0-9]+)$/i);
      const size = match ? Number(match[2]) : Number.NaN;
      if (!match || match[1].toLowerCase() !== candidate.oid || size !== candidate.size) {
        throw new Error("Git blob batch returned a different object than requested");
      }
      const contentStart = headerEnd + 1;
      const contentEnd = contentStart + size;
      if (contentEnd >= raw.length || raw[contentEnd] !== 10) {
        throw new Error("Git blob batch returned a truncated object");
      }
      results.push(decodedSource(candidate.path, candidate.mode, raw.subarray(contentStart, contentEnd)));
      cursor = contentEnd + 1;
    }
    if (cursor !== raw.length) throw new Error("Git blob batch returned trailing bytes");
    return results;
  } catch {
    return batch.map((candidate) => gitBlobEntry(root, candidate.path, candidate.mode, candidate.oid).read());
  }
}
function batchedGitBlobEntries(root, candidates) {
  const groups = [];
  let group = [];
  let groupBytes = 0;
  for (const candidate of candidates) {
    if (group.length > 0 && (group.length >= GIT_MAX_BLOB_BATCH_ITEMS || groupBytes + candidate.size > GIT_MAX_BLOB_BATCH_BYTES)) {
      groups.push(group);
      group = [];
      groupBytes = 0;
    }
    group.push(candidate);
    groupBytes += candidate.size;
  }
  if (group.length > 0) groups.push(group);
  return groups.flatMap((batch) => {
    let loaded = null;
    let unread = batch.length;
    return batch.map((candidate, index) => {
      let firstRead = true;
      return {
        path: candidate.path,
        mode: candidate.mode,
        read: () => {
          if (!firstRead) return gitBlobEntry(root, candidate.path, candidate.mode, candidate.oid).read();
          firstRead = false;
          loaded ??= readGitBlobBatch(root, batch);
          const result = loaded[index];
          if (!result) throw new Error(`Git blob batch lost ${candidate.path}`);
          loaded[index] = void 0;
          unread--;
          if (unread === 0) loaded = null;
          return result;
        }
      };
    });
  });
}
function indexRows(root, preserveInvocationIndex = false) {
  const raw = gitBuffer(root, ["ls-files", "--cached", "--stage", "-z"], GIT_MAX_LISTING_BYTES, preserveInvocationIndex);
  const rows = [];
  for (const record of nulRecords(raw)) {
    const tab = record.indexOf(9);
    if (tab < 0) throw new Error("could not parse the Git index while selecting semantic source");
    const match = record.subarray(0, tab).toString("ascii").match(/^([0-7]{6}) ([0-9a-f]{40,64}) ([0-3])$/i);
    if (!match) throw new Error("could not parse the Git index while selecting semantic source");
    const decoded = decodeGitPath(record.subarray(tab + 1));
    rows.push({
      mode: match[1],
      oid: match[2].toLowerCase(),
      stage: Number(match[3]),
      path: decoded.path,
      invalidUtf8: decoded.invalidUtf8,
      indexedCode: decoded.indexedCode
    });
  }
  return rows;
}
function normalizeCandidate(path, mode) {
  if (!isIndexedCodePath(path)) return "skip";
  if (!isSafeRelativePath(path)) return issueEntry(path, mode, "unsafe_path", `${path} is not a safe repository-relative source path`);
  return null;
}
function stagedInventory(root) {
  const grouped = /* @__PURE__ */ new Map();
  for (const row of indexRows(root, true)) {
    const rows = grouped.get(row.path) ?? [];
    rows.push(row);
    grouped.set(row.path, rows);
  }
  const entries = [];
  const blobCandidates = [];
  for (const path of [...grouped.keys()].sort(compareCodeUnits)) {
    const rows = grouped.get(path);
    if (rows.some((row2) => row2.invalidUtf8)) {
      if (rows.some((row2) => row2.indexedCode)) {
        entries.push(issueEntry(path, rows[0]?.mode ?? "index", "unsafe_path", `${path} is not valid UTF-8 and cannot be scanned losslessly`));
      }
      continue;
    }
    const preflight = normalizeCandidate(path, rows[0]?.mode ?? "index");
    if (preflight === "skip") continue;
    if (preflight) {
      entries.push(preflight);
      continue;
    }
    if (rows.some((row2) => row2.stage !== 0)) {
      entries.push(issueEntry(path, "conflicted", "conflicted", `${path} has unresolved Git index stages`));
      continue;
    }
    const row = rows.find((candidate) => candidate.stage === 0);
    if (!row) {
      entries.push(issueEntry(path, "conflicted", "conflicted", `${path} has no stage-0 Git index blob`));
    } else if (row.mode === "120000") {
      entries.push(issueEntry(path, row.mode, "symlink", `${path} is a Git-tracked symlink; its target is not read`));
    } else if (!ORDINARY_BLOB_MODES.has(row.mode)) {
      entries.push(issueEntry(path, row.mode, "unsafe_mode", `${path} uses unsupported Git mode ${row.mode}`));
    } else {
      blobCandidates.push({ path, mode: row.mode, oid: row.oid });
    }
  }
  const checked = checkedGitBlobs(root, blobCandidates);
  entries.push(...checked.rejected, ...batchedGitBlobEntries(root, checked.readable));
  entries.sort((left, right) => compareCodeUnits(left.path, right.path));
  return { identity: { kind: "staged" }, entries };
}
function exactCommit(root, ref) {
  const revision = gitText(root, ["rev-parse", "--verify", `${ref}^{commit}`]).toLowerCase();
  if (!/^[0-9a-f]{40,64}$/.test(revision)) throw new Error(`semantic source ref ${JSON.stringify(ref)} is not an exact commit`);
  return revision;
}
function treeInventory(root, kind, ref) {
  const revision = exactCommit(root, ref);
  const raw = gitBuffer(root, ["ls-tree", "--full-tree", "-r", "-z", revision]);
  const entries = [];
  const blobCandidates = [];
  for (const record of nulRecords(raw)) {
    const tab = record.indexOf(9);
    if (tab < 0) throw new Error(`could not parse exact ${kind} tree ${revision}`);
    const match = record.subarray(0, tab).toString("ascii").match(/^([0-7]{6}) (blob|tree|commit) ([0-9a-f]{40,64})$/i);
    if (!match) throw new Error(`could not parse exact ${kind} tree ${revision}`);
    const mode = match[1];
    const type = match[2];
    const oid = match[3].toLowerCase();
    const decoded = decodeGitPath(record.subarray(tab + 1));
    const path = decoded.path;
    if (decoded.invalidUtf8) {
      if (decoded.indexedCode) entries.push(issueEntry(path, mode, "unsafe_path", `${path} is not valid UTF-8 and cannot be scanned losslessly`));
      continue;
    }
    const preflight = normalizeCandidate(path, mode);
    if (preflight === "skip") continue;
    if (preflight) {
      entries.push(preflight);
      continue;
    }
    if (mode === "120000") {
      entries.push(issueEntry(path, mode, "symlink", `${path} is a Git-tracked symlink; its target is not read`));
    } else if (type !== "blob" || !ORDINARY_BLOB_MODES.has(mode)) {
      entries.push(issueEntry(path, mode, "unsafe_mode", `${path} uses unsupported Git ${type} mode ${mode}`));
    } else {
      blobCandidates.push({ path, mode, oid });
    }
  }
  const checked = checkedGitBlobs(root, blobCandidates);
  entries.push(...checked.rejected, ...batchedGitBlobEntries(root, checked.readable));
  entries.sort((left, right) => compareCodeUnits(left.path, right.path));
  return { identity: { kind, revision }, entries };
}
function nulPaths(root, args, preserveInvocationIndex = false) {
  return nulRecords(gitBuffer(root, args, GIT_MAX_LISTING_BYTES, preserveInvocationIndex)).map(decodeGitPath);
}
function filesystemInventory(root, kind) {
  if (!isGitRepository(root)) return walkedInventory(root, kind);
  const preserveInvocationIndex = kind === "working";
  const rows = indexRows(root, preserveInvocationIndex);
  const tracked = new Set(rows.filter((row) => !row.invalidUtf8).map((row) => row.path));
  const conflicted = new Set(rows.filter((row) => !row.invalidUtf8 && row.stage !== 0).map((row) => row.path));
  const untracked = kind === "working" ? nulPaths(root, ["ls-files", "--others", "--exclude-standard", "-z"], true) : [];
  if (kind === "checkout" && rows.length === 0) return walkedInventory(root, kind);
  const paths = [.../* @__PURE__ */ new Set([...tracked, ...untracked.filter((item) => !item.invalidUtf8).map((item) => item.path)])].sort(compareCodeUnits);
  const entries = [];
  const invalid = /* @__PURE__ */ new Map();
  for (const row of rows) {
    if (row.invalidUtf8 && row.indexedCode) invalid.set(row.path, row.mode);
  }
  for (const item of untracked) {
    if (item.invalidUtf8 && item.indexedCode) invalid.set(item.path, "filesystem");
  }
  for (const [path, mode] of [...invalid].sort(([left], [right]) => compareCodeUnits(left, right))) {
    entries.push(issueEntry(path, mode, "unsafe_path", `${path} is not valid UTF-8 and cannot be scanned losslessly`));
  }
  for (const path of paths) {
    const preflight = normalizeCandidate(path, "filesystem");
    if (preflight === "skip") continue;
    if (preflight) {
      entries.push(preflight);
      continue;
    }
    if (conflicted.has(path)) {
      entries.push(issueEntry(path, "conflicted", "conflicted", `${path} has unresolved Git index stages`));
    } else {
      entries.push(filesystemEntry(root, path, tracked.has(path)));
    }
  }
  return { identity: { kind }, entries };
}
function walkedInventory(root, kind) {
  const paths = [];
  const walk = (dir, prefix = "") => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(join5(dir, entry.name), path);
      else if (languageFor(path) && path !== HOOK_LAUNCHER_FILE) paths.push(path);
    }
  };
  walk(root);
  return {
    identity: { kind },
    entries: paths.sort(compareCodeUnits).map((path) => filesystemEntry(root, path, false))
  };
}
function repoSourceInventory(root, source = { kind: "checkout" }) {
  if (source.kind === "staged") {
    if (!isGitRepository(root)) throw new Error("staged semantic source requires a Git repository");
    return stagedInventory(root);
  }
  if (source.kind === "commit") {
    if (!isGitRepository(root)) throw new Error("commit semantic source requires a Git repository");
    return treeInventory(root, "commit", source.ref);
  }
  if (source.kind === "base") {
    if (!isGitRepository(root)) throw new Error("base semantic source requires a Git repository");
    return treeInventory(root, "base", "HEAD");
  }
  return filesystemInventory(root, source.kind);
}
function absentAuxiliarySource() {
  return { source: null, mode: "absent", absent: true };
}
function repoAuxiliarySource(root, source = { kind: "checkout" }, path) {
  if (!isSafeRelativePath(path) || isSkippedPath(path)) {
    return { source: null, mode: "unsafe", issue: { path, code: "unsafe_path", detail: `${path} is not a safe auxiliary source path` } };
  }
  if (source.kind === "commit" || source.kind === "base") {
    if (!isGitRepository(root)) return absentAuxiliarySource();
    const revision = exactCommit(root, source.kind === "commit" ? source.ref : "HEAD");
    const raw = gitBuffer(root, ["ls-tree", "--full-tree", "-z", revision, "--", path], 1024 * 1024);
    const records = nulRecords(raw);
    if (records.length === 0) return absentAuxiliarySource();
    if (records.length !== 1) return { source: null, mode: "ambiguous", issue: { path, code: "read_failed", detail: `${path} did not resolve to one exact Git object` } };
    const tab = records[0].indexOf(9);
    const match = tab < 0 ? null : records[0].subarray(0, tab).toString("ascii").match(/^([0-7]{6}) blob ([0-9a-f]{40,64})$/i);
    if (!match || records[0].subarray(tab + 1).toString("utf8") !== path || !ORDINARY_BLOB_MODES.has(match[1])) {
      return { source: null, mode: match?.[1] ?? "invalid", issue: { path, code: "unsafe_mode", detail: `${path} is not an ordinary exact Git blob` } };
    }
    return gitBlobEntry(root, path, match[1], match[2]).read();
  }
  if (source.kind === "staged") {
    if (!isGitRepository(root)) return absentAuxiliarySource();
    const rows = indexRows(root, true).filter((row2) => !row2.invalidUtf8 && row2.path === path);
    if (rows.length === 0) return absentAuxiliarySource();
    const row = rows.find((candidate) => candidate.stage === 0);
    if (!row || rows.some((candidate) => candidate.stage !== 0)) {
      return { source: null, mode: "conflicted", issue: { path, code: "conflicted", detail: `${path} has unresolved Git index stages` } };
    }
    if (!ORDINARY_BLOB_MODES.has(row.mode)) {
      return { source: null, mode: row.mode, issue: { path, code: "unsafe_mode", detail: `${path} uses unsupported Git mode ${row.mode}` } };
    }
    return gitBlobEntry(root, path, row.mode, row.oid).read();
  }
  return filesystemEntry(root, path, true).read();
}
function lineEndingArgs(root) {
  const read = (key) => {
    try {
      const last = execFileSync2("git", ["-C", root, "config", "--null", "--get-regexp", `^${key.replace(".", "\\.")}$`], {
        encoding: "utf8",
        env: foreignRepoEnv(process.env),
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 15e3
      }).split("\0").at(-2);
      if (last === void 0) return null;
      const newline = last.indexOf("\n");
      return newline < 0 ? "true" : last.slice(newline + 1).toLowerCase();
    } catch {
      return null;
    }
  };
  const written = read("core.autocrlf");
  const autocrlf = written === null ? null : written === "input" ? "input" : /^(?:true|yes|on|[-+]?0*[1-9]\d*[kmg]?)$/.test(written) ? "true" : /^(?:false|no|off|[-+]?0+[kmg]?|)$/.test(written) ? "false" : null;
  const eol = read("core.eol");
  return [
    ...autocrlf ? ["-c", `core.autocrlf=${autocrlf}`] : [],
    ...eol && /^(?:lf|crlf|native)$/.test(eol) ? ["-c", `core.eol=${eol}`] : []
  ];
}
function dirtyIndexedCodePaths(root) {
  if (!isGitRepository(root)) return [];
  const paths = [
    ...nulPaths(root, ["diff", "--cached", "--no-ext-diff", "--no-textconv", "--name-only", "--no-renames", "--diff-filter=ACDMRTUXB", "-z", "--"], true),
    ...nulPaths(root, [...lineEndingArgs(root), "diff", "--no-ext-diff", "--no-textconv", "--name-only", "--no-renames", "--diff-filter=ACDMRTUXB", "-z", "--"], true),
    ...nulPaths(root, ["ls-files", "--others", "--exclude-standard", "-z"], true)
  ];
  return [...new Set(paths.filter((item) => item.indexedCode).map((item) => item.path))].sort(compareCodeUnits);
}
function assertCleanIndexedCode(root) {
  const dirty = dirtyIndexedCodePaths(root);
  if (!dirty.length) return;
  const sample = dirty.slice(0, 5).join(", ");
  const more = dirty.length > 5 ? ` (+${dirty.length - 5} more)` : "";
  throw new Error(`refusing to persist a derived graph from dirty indexed code: ${sample}${more}; commit or stash code changes, then retry`);
}
function assertCleanAuxiliarySources(root, paths) {
  if (!isGitRepository(root) || paths.length === 0) return;
  const selected = new Set(paths);
  const dirty = [
    ...nulPaths(root, ["diff", "--cached", "--no-ext-diff", "--name-only", "-z", "--", ...paths], true),
    ...nulPaths(root, [...lineEndingArgs(root), "diff", "--no-ext-diff", "--name-only", "-z", "--", ...paths], true),
    ...nulPaths(root, ["ls-files", "--others", "--exclude-standard", "-z", "--", ...paths], true)
  ].map((entry) => entry.path).filter((path) => selected.has(path));
  const unique = [...new Set(dirty)].sort(compareCodeUnits);
  if (unique.length) throw new Error(`refusing to persist a derived graph from dirty auxiliary source: ${unique.join(", ")}; commit or stash it, then retry`);
}

// src/extractors/indexer.ts
function assertCompleteRepoScan(scan) {
  if (!scan.issues.length) return;
  const sample = scan.issues.slice(0, 5).map((issue) => `${issue.path} [${issue.code}]`).join(", ");
  const more = scan.issues.length > 5 ? ` (+${scan.issues.length - 5} more)` : "";
  throw new Error(`incomplete semantic source scan rejected ${scan.issues.length} file(s): ${sample}${more}`);
}
var unreadLanguages = (result) => result.coverage.filter((item) => item.eligible > 0 && item.reasons.parse_failed === item.eligible);
function describeUnreadLanguages(result) {
  return unreadLanguages(result).map((item) => `${item.language} is not in the code graph: ${item.eligible === 1 ? "its only file could not" : `none of its ${item.eligible} files could`} be parsed (syntax errors). Everything else is.`);
}
var LanguageUnreadableError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "LanguageUnreadableError";
  }
};
var SOUND = {
  typescript: [
    ["a.ts", "export interface A { x: number }\nexport class B<T> implements A { x = 1; async go(n: T): Promise<T> { return n; } }\nexport const f = (a: A): number => a.x ?? 0;\n"],
    ["a.tsx", 'export const F = (p: { n: string }) => <div className="a">{p.n}</div>;\n']
  ],
  python: [["a.py", 'import os\n\nclass A:\n    def go(self, n: int = 1) -> str:\n        return f"{n}"\n']],
  go: [["a.go", 'package a\n\nimport "fmt"\n\ntype A struct{ N int }\n\nfunc (a *A) Go() string { return fmt.Sprint(a.N) }\n']],
  php: [["a.php", "<?php\nnamespace A;\nclass B { public function go(int $n): string { return (string) $n; } }\n"]],
  yaml: [["a.yaml", 'a:\n  - b: 1\n    c: "d"\n']],
  elixir: [["a.ex", "defmodule A do\n  def go(n), do: n + 1\nend\n"]]
};
var grammarReads = (language) => {
  const samples = SOUND[language] ?? [];
  return samples.length > 0 && samples.every(([file, source]) => {
    try {
      return !!parseSource(file, source, { throwOnParseError: true })?.parseable;
    } catch (error) {
      if (isParserLoadError(error)) throw error;
      return false;
    }
  });
};
var FEW_FILES = 3;
function assertNoTotalParseFailure(scan, store) {
  let failed = unreadLanguages(scan.result);
  if (!failed.length) return;
  const stored = /* @__PURE__ */ new Set();
  eachStored(store, "symbols", (symbol) => {
    const language = languageFor(symbol.file)?.id;
    if (language) stored.add(language);
  }, () => stored.clear());
  const readsSome = scan.result.coverage.some((item) => item.parsed > 0);
  failed = failed.filter((item) => stored.has(item.language) && !(readsSome && item.eligible <= FEW_FILES && grammarReads(item.language)));
  if (!failed.length) return;
  const details = failed.map((item) => {
    const first = scan.issues.find((issue) => issue.code === "parse_failed" && languageFor(issue.path)?.id === item.language);
    return `${item.language}: all ${item.eligible} eligible file(s) failed to parse; ${first?.detail ?? "unknown parse failure"}`;
  });
  throw new LanguageUnreadableError(`index refused \u2014 ${details.join("; ")}. Previous graph preserved.`);
}
function assertParserReads(store, root) {
  const read = /* @__PURE__ */ new Set();
  const failed = /* @__PURE__ */ new Map();
  for (const file of repoSourceInventory(root).entries) {
    const language = languageFor(file.path)?.id;
    if (!language || read.has(language)) continue;
    const { absent, source } = file.read();
    if (absent) continue;
    let detail = `${file.path} contains syntax errors`;
    try {
      if (source === null || parseSource(file.path, source, { throwOnParseError: true })?.parseable) {
        read.add(language);
        failed.delete(language);
        continue;
      }
    } catch (error) {
      if (isParserLoadError(error)) throw error;
      detail = `${file.path} could not be parsed: ${error instanceof Error ? error.message : String(error)}`;
    }
    failed.set(language, [...failed.get(language) ?? [], { path: file.path, code: "parse_failed", detail }]);
  }
  const coverage = [...failed].map(([language, { length }]) => ({ language, eligible: length, parsed: 0, skipped: length, reasons: { parse_failed: length } }));
  assertNoTotalParseFailure({ result: { coverage }, issues: [...failed.values()].flat() }, store);
}
function scanRepo(store, root, opts = {}) {
  const answers = { cache: opts.parseCache === false ? null : openParseCache(root) };
  try {
    return scanWith(answers, store, root, opts);
  } finally {
    answers.cache?.close();
  }
}
function scanWith(answers, store, root, opts) {
  const inventory = repoSourceInventory(root, opts.source);
  const files = inventory.entries;
  const useGit = isGitRepo(root);
  const issues = [];
  const sourceFingerprint = [];
  const coverage = /* @__PURE__ */ new Map();
  const noteCoverage = (path, field, amount = 1) => {
    const language = languageFor(path)?.id;
    if (!language) return;
    const current = coverage.get(language) ?? { language, eligible: 0, parsed: 0, skipped: 0, reasons: {} };
    current[field] += amount;
    coverage.set(language, current);
  };
  const noteSkip = (path, code) => {
    const language = languageFor(path)?.id;
    if (!language) return;
    const current = coverage.get(language) ?? { language, eligible: 0, parsed: 0, skipped: 0, reasons: {} };
    current.skipped++;
    current.reasons[code] = (current.reasons[code] ?? 0) + 1;
    coverage.set(language, current);
  };
  let phpPsr4 = [];
  if (files.some((file) => languageFor(file.path)?.id === "php")) {
    const composer = repoAuxiliarySource(root, opts.source, "composer.json");
    if (!composer.absent) {
      if (composer.source === null) {
        issues.push(composer.issue ?? { path: "composer.json", code: "read_failed", detail: "composer.json could not be read" });
        sourceFingerprint.push({ path: "composer.json", mode: composer.mode, content: composer.contentHash ?? `skipped:${composer.issue?.code ?? "read_failed"}` });
      } else {
        sourceFingerprint.push({ path: "composer.json", mode: composer.mode, content: composer.contentHash });
        try {
          phpPsr4 = composerPsr4Mappings(JSON.parse(composer.source));
        } catch {
          issues.push({ path: "composer.json", code: "parse_failed", detail: "composer.json is not valid JSON; PHP PSR-4 resolution is incomplete" });
        }
      }
    }
  }
  const preservedChurn = /* @__PURE__ */ new Map();
  if (opts.churn === false && opts.history !== false) {
    eachStored(store, "symbols", (symbol) => {
      preservedChurn.set(symbol.file, Math.max(preservedChurn.get(symbol.file) ?? 0, symbol.metrics.churn_90d));
    }, () => preservedChurn.clear());
  }
  const symbols = [];
  const nameIndex = /* @__PURE__ */ new Map();
  const fileSymbols = /* @__PURE__ */ new Map();
  const fileSymbolIndexId = /* @__PURE__ */ new Map();
  const perFileCalls = [];
  const perFileImports = [];
  const perFileRelations = [];
  const k8sResourceIndex = [];
  const k8sReferenceCandidates = [];
  const k8sSelectors = [];
  const k8sWorkloadLabels = [];
  const goPackageOf = /* @__PURE__ */ new Map();
  const passesOn = /* @__PURE__ */ new Map();
  const phpNamespaces = /* @__PURE__ */ new Map();
  const phpUseDeclarations = /* @__PURE__ */ new Map();
  const elixirFiles = /* @__PURE__ */ new Map();
  const elixirModules = /* @__PURE__ */ new Map();
  const elixirFunctions = /* @__PURE__ */ new Map();
  const rels = files.map((file) => file.path);
  const chartRootOf = nearestChartRoot(rels);
  const chartYamlFiles = /* @__PURE__ */ new Map();
  for (const path of rels) {
    if (languageFor(path)?.id !== "yaml") continue;
    const chart = chartRootOf(path);
    if (chart === null) continue;
    pushInto(chartYamlFiles, chart, path);
  }
  const gitMeta = useGit && opts.history !== false ? fileGitMetrics(root, rels, opts.churn === false ? 0 : 90) : null;
  let skipped = 0;
  const preRead = /* @__PURE__ */ new Map();
  const kustomizations = /* @__PURE__ */ new Map();
  for (const file of files) {
    if (!isKustomizationFile(file.path)) continue;
    const read = file.read();
    preRead.set(file.path, read);
    if (!read.absent && read.source !== null) {
      const dir = posix5.dirname(file.path);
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
      const issue = read.issue ?? { path: rel, code: "read_failed", detail: `${rel} could not be read` };
      issues.push(issue);
      noteSkip(rel, issue.code);
      sourceFingerprint.push({ path: rel, mode: read.mode, content: read.contentHash ?? `skipped:${issue.code}` });
      continue;
    }
    const src = read.source;
    sourceFingerprint.push({ path: rel, mode: read.mode, content: read.contentHash });
    let parsed;
    try {
      const parse = () => {
        parsedHere++;
        return parseSource(rel, src, { throwOnParseError: true });
      };
      parsed = answers.cache ? answers.cache.parsed(rel, src, parse) : parse();
      if (parsedHere >= PARSE_AHEAD_FILES && !handedOver && files.length - index > PARSE_AHEAD_FILES) {
        handedOver = true;
        answers.cache = parseAhead(answers.cache, root, opts.source, rel);
      }
    } catch (error) {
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
    const chartRoot = languageFor(rel)?.id === "yaml" ? chartRootOf(rel) : null;
    if (chartRoot !== null) {
      const helm = extractHelmDirectives(src);
      parsed.symbols = [
        ...parsed.symbols,
        ...helm.symbols.map((h) => ({
          name: h.name,
          kind: h.kind,
          startByte: h.startChar,
          endByte: h.endChar,
          loc: h.loc,
          bodyText: h.bodyText
        }))
      ].sort((a, b) => a.startByte - b.startByte);
      parsed.calls = [
        ...parsed.calls,
        ...helm.calls.map((c) => ({ callee: c.callee, atByte: c.atChar, endByte: c.endChar, member: c.member }))
      ];
    }
    let k8sDocs = [];
    const k8sSymbolObjects = /* @__PURE__ */ new Set();
    const k8sIdNames = /* @__PURE__ */ new Map();
    if (languageFor(rel)?.id === "yaml") {
      k8sDocs = kustomizeNamespaceFor.has(rel) ? extractK8sManifest(src, { namespace: kustomizeNamespaceFor.get(rel) }) : extractK8sManifest(src);
      const resourceDocs = k8sDocs.filter((d) => d.resource !== null);
      const nameCounts = /* @__PURE__ */ new Map();
      for (const d of resourceDocs) {
        const name = `${d.resource.kind}/${displayNameText(d.resource.name)}`;
        nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
      }
      const k8sSymbols = resourceDocs.map((d) => {
        const sym = {
          name: `${d.resource.kind}/${displayNameText(d.resource.name)}`,
          kind: "variable",
          startByte: d.resource.startChar,
          endByte: d.resource.endChar,
          loc: src.slice(d.resource.startChar, d.resource.endChar).split("\n").length,
          bodyText: src.slice(d.resource.startChar, d.resource.endChar).slice(0, MAX_BODY_TEXT_CHARS)
        };
        if ((nameCounts.get(sym.name) ?? 0) > 1) k8sIdNames.set(sym, `${sym.name}@${d.resource.namespace ?? ""}`);
        return sym;
      });
      for (const sym of k8sSymbols) k8sSymbolObjects.add(sym);
      parsed.symbols = [...parsed.symbols, ...k8sSymbols].sort((a, b) => a.startByte - b.startByte);
    }
    const m = gitMeta?.get(rel);
    const churn = opts.churn === false || opts.history === false ? preservedChurn.get(rel) ?? 0 : m?.churn ?? 0;
    const last = m?.lastCommit ?? "";
    const idsInFile = [];
    const indexToId = /* @__PURE__ */ new Map();
    const idCounts = /* @__PURE__ */ new Map();
    const k8sIdByStart = /* @__PURE__ */ new Map();
    for (const [index2, ps] of parsed.symbols.entries()) {
      const base = symbolId(rel, k8sIdNames.get(ps) ?? ps.name, ps.kind);
      const n = idCounts.get(base) ?? 0;
      idCounts.set(base, n + 1);
      const id = n === 0 ? base : `${base}_${n}`;
      idsInFile.push(id);
      indexToId.set(index2, id);
      pushInto(nameIndex, ps.name, id);
      symbols.push({
        id,
        file: rel,
        name: ps.name,
        kind: ps.kind,
        signature_hash: sha1(ps.bodyText).slice(0, 16),
        calls: [],
        called_by: [],
        metrics: { loc: ps.loc, churn_90d: churn, bug_count: 0, fan_in: 0, fan_out: 0 },
        last_changed: last
      });
      if (k8sSymbolObjects.has(ps)) k8sIdByStart.set(ps.startByte, id);
    }
    for (const doc of k8sDocs) {
      if (!doc.resource) continue;
      const fromId = k8sIdByStart.get(doc.resource.startChar);
      if (!fromId) continue;
      const scope = chartRoot ?? rel;
      const namespace = doc.resource.namespace;
      k8sResourceIndex.push({ symbolId: fromId, scope, kind: doc.resource.kind, nameKey: nameKeyText(doc.resource.name), namespace });
      for (const ref of doc.references) {
        k8sReferenceCandidates.push({
          fromSymbolId: fromId,
          scope,
          refKind: ref.refKind,
          nameKey: nameKeyText(ref.name),
          namespace: ref.namespace,
          reason: `${doc.resource.kind}/${displayNameText(doc.resource.name)} references ${ref.refKind}/${displayNameText(ref.name)}`
        });
      }
      if (doc.selector) k8sSelectors.push({ symbolId: fromId, scope, namespace, selector: doc.selector });
      if (doc.labels) k8sWorkloadLabels.push({ symbolId: fromId, scope, namespace, labels: doc.labels });
    }
    fileSymbols.set(rel, idsInFile);
    const goPackage = rel.endsWith(".go") ? /^package\s+(\w+)/m.exec(src)?.[1] : void 0;
    if (goPackage) goPackageOf.set(rel, `${posix5.dirname(rel)}\0${goPackage}`);
    const onward = passedOn(rel, src);
    if (onward.length) passesOn.set(rel, onward);
    fileSymbolIndexId.set(rel, indexToId);
    const elixirAnalysis = languageFor(rel)?.id === "elixir" ? analyzeElixirFile(parsed) : null;
    perFileCalls.push({
      file: rel,
      bySym: attributeCalls(parsed),
      // Elixir remote calls arrive with their module already expanded where the
      // call is written (aliases are positional, which a binding map cannot be).
      qualified: elixirAnalysis ? elixirAnalysis.remoteCalls : attributeQualifiedCalls(parsed)
    });
    perFileRelations.push({ file: rel, bySym: attributeRelations(parsed) });
    if (elixirAnalysis) {
      const analysis = elixirAnalysis;
      elixirFiles.set(rel, analysis);
      for (const [index2, fqn] of analysis.moduleFqn) if (fqn) pushInto(elixirModules, fqn, indexToId.get(index2));
      for (const [index2, ps] of parsed.symbols.entries()) {
        const owner = analysis.owner[index2] ?? -1;
        if (ps.kind !== "function" || owner < 0) continue;
        pushInto(elixirFunctions, `${indexToId.get(owner)}\0${ps.name}`, indexToId.get(index2));
      }
      perFileImports.push({ file: rel, imports: analysis.referencedModules });
    } else perFileImports.push({ file: rel, imports: parsed.imports });
    if (languageFor(rel)?.id === "php") {
      phpNamespaces.set(rel, parsed.namespace);
      phpUseDeclarations.set(rel, parsed.imports.filter((capture) => /^\s*use\b/i.test(capture)));
    }
  }
  const byId = new Map(symbols.map((s) => [s.id, s]));
  const pyRoots = [...fileSymbols.keys()].some((f) => f.startsWith("src/")) ? ["", "src"] : [""];
  const goModule = readGoModulePath(root);
  const trackedFiles = new Set(fileSymbols.keys());
  const goPackages = goFilesByDir(fileSymbols.keys());
  const goFilesOf = (spec) => goPackages.get(goPackageDir(spec, goModule)) ?? [];
  const elixirModuleId = (fqn) => {
    const ids = fqn ? elixirModules.get(fqn) : void 0;
    return ids?.length === 1 ? ids[0] : null;
  };
  const elixirFunction = (moduleSymbolId, name) => moduleSymbolId ? elixirFunctions.get(`${moduleSymbolId}\0${name}`)?.[0] ?? null : null;
  const resolveImportTargets = (file, spec) => {
    const langId = languageFor(file)?.id;
    if (langId === "elixir") {
      const id = elixirModuleId(spec);
      const target = id ? byId.get(id)?.file : void 0;
      return target ? [target] : [];
    }
    if (langId === "python") return [resolvePythonImport(file, spec, fileSymbols, pyRoots)].filter((target) => !!target);
    if (langId === "go") return goFilesOf(spec).slice(0, 1);
    if (langId === "php") {
      return resolvePhpImportTargets(
        file,
        spec,
        phpNamespaces.get(file) ?? null,
        phpUseDeclarations.get(file) ?? [],
        phpPsr4,
        trackedFiles
      );
    }
    return [resolveImport(file, spec, trackedFiles)].filter((target) => !!target);
  };
  const importedFiles = new Map(perFileImports.map(({ file, imports }) => {
    const targets = new Set(imports.flatMap((specifier) => resolveImportTargets(file, specifier)));
    if (languageFor(file)?.id === "yaml") {
      const chart = chartRootOf(file);
      if (chart !== null) {
        for (const sibling of chartYamlFiles.get(chart) ?? []) if (sibling !== file) targets.add(sibling);
      }
    }
    return [file, targets];
  }));
  const packages = workspacePackages(root, trackedFiles);
  const behind = (file, module) => {
    const seen = /* @__PURE__ */ new Set();
    let next = resolveImportTargets(file, module);
    if (!next.length) next = packages(module);
    for (let depth = 0; depth < 4 && next.length; depth++) {
      const fresh = next.filter((f) => !seen.has(f));
      for (const f of fresh) seen.add(f);
      next = fresh.flatMap((f) => (passesOn.get(f) ?? []).flatMap((spec) => resolveImportTargets(f, spec)));
    }
    return seen;
  };
  const edges = [];
  const edgeSeen = /* @__PURE__ */ new Set();
  const addEdge = (e) => {
    if (edgeSeen.has(e.id)) return;
    edgeSeen.add(e.id);
    edges.push(e);
  };
  for (const { file, bySym, qualified } of perFileCalls) {
    const edgeType = languageFor(file)?.referenceEdgeType ?? "calls";
    const indexToId = fileSymbolIndexId.get(file) ?? /* @__PURE__ */ new Map();
    for (const [callerIndex, callees] of bySym) {
      const callerId = indexToId.get(callerIndex);
      if (!callerId) continue;
      const callerName = byId.get(callerId)?.name ?? "?";
      for (const [calleeName, memberOnly] of callees) {
        let resolvedName = calleeName;
        const candidates = new Set(importedFiles.get(file) ?? []);
        const elixir = elixirFiles.get(file);
        if (elixir) {
          const calleeId2 = resolveElixirLocalCall(elixir, indexToId, callerIndex, calleeName, elixirModuleId, elixirFunction);
          if (!calleeId2 || calleeId2 === callerId) continue;
          addEdge({
            schema: "hunch.edge/1",
            id: edgeId(callerId, calleeId2, edgeType),
            from: callerId,
            to: calleeId2,
            type: edgeType,
            reason: `${callerName} ${edgeType} ${calleeName}`,
            strength: 0.8,
            provenance: extracted(0.8, [file]),
            environment: null,
            metadata: {}
          });
          continue;
        }
        if (languageFor(file)?.id === "php") {
          const reference = resolvePhpReference(
            calleeName,
            phpNamespaces.get(file) ?? null,
            phpUseDeclarations.get(file) ?? [],
            phpPsr4,
            trackedFiles
          );
          resolvedName = reference.symbolName;
          for (const target of reference.files) candidates.add(target);
        }
        const own = goPackageOf.get(file);
        if (own && !memberOnly) {
          const named = (nameIndex.get(calleeName) ?? []).map((id) => byId.get(id)).filter((s) => s.kind !== "method" && goPackageOf.get(s.file) === own);
          const here = named.filter((s) => s.file === file);
          for (const { id: calleeId2 } of here.length ? here : named) {
            if (calleeId2 === callerId) continue;
            addEdge({
              schema: "hunch.edge/1",
              id: edgeId(callerId, calleeId2, edgeType),
              from: callerId,
              to: calleeId2,
              type: edgeType,
              reason: `${callerName} ${edgeType} ${calleeName}`,
              strength: 0.8,
              provenance: extracted(0.8, [file]),
              environment: null,
              metadata: {}
            });
          }
          continue;
        }
        const calleeId = resolveName(resolvedName, file, candidates, nameIndex, byId);
        if (!calleeId || calleeId === callerId) continue;
        if (memberOnly) {
          const sym = byId.get(calleeId);
          if (!sym || sym.kind !== "method" && sym.file !== file) continue;
        }
        addEdge({
          schema: "hunch.edge/1",
          id: edgeId(callerId, calleeId, edgeType),
          from: callerId,
          to: calleeId,
          type: edgeType,
          reason: `${callerName} ${edgeType} ${calleeName}`,
          strength: 0.8,
          provenance: extracted(0.8, [file]),
          environment: null,
          metadata: {}
        });
      }
    }
    const moduleFiles = /* @__PURE__ */ new Map();
    const furtherFiles = /* @__PURE__ */ new Map();
    for (const [callerIndex, targets] of qualified) {
      const callerId = indexToId.get(callerIndex);
      if (!callerId) continue;
      const callerName = byId.get(callerId)?.name ?? "?";
      for (const { callee, module } of targets) {
        const elixir = elixirFiles.get(file);
        if (elixir) {
          const calleeId2 = elixirFunction(elixirModuleId(module), callee);
          if (!calleeId2 || calleeId2 === callerId) continue;
          addEdge({
            schema: "hunch.edge/1",
            id: edgeId(callerId, calleeId2, edgeType),
            from: callerId,
            to: calleeId2,
            type: edgeType,
            reason: `${callerName} ${edgeType} ${module}.${callee}`,
            strength: 0.8,
            provenance: extracted(0.8, [file]),
            environment: null,
            metadata: {}
          });
          continue;
        }
        let files2 = moduleFiles.get(module);
        if (!files2) {
          const targets2 = languageFor(file)?.id === "go" ? goFilesOf(module) : resolveImportTargets(file, module);
          moduleFiles.set(module, files2 = new Set(targets2));
        }
        const within = (files3) => (nameIndex.get(callee) ?? []).filter((id) => {
          const sym = byId.get(id);
          return !!sym && files3.has(sym.file);
        });
        let inModule = within(files2);
        if (!inModule.length && nameIndex.has(callee) && languageFor(file)?.id !== "go") {
          if (!furtherFiles.has(module)) furtherFiles.set(module, behind(file, module));
          inModule = within(furtherFiles.get(module));
        }
        const nonMethods = inModule.filter((id) => byId.get(id).kind !== "method");
        const matches = nonMethods.length > 0 ? nonMethods : inModule;
        if (matches.length !== 1 || matches[0] === callerId) continue;
        const calleeId = matches[0];
        addEdge({
          schema: "hunch.edge/1",
          id: edgeId(callerId, calleeId, edgeType),
          from: callerId,
          to: calleeId,
          type: edgeType,
          reason: `${callerName} ${edgeType} ${callee}`,
          strength: 0.8,
          provenance: extracted(0.8, [file]),
          environment: null,
          metadata: {}
        });
      }
    }
  }
  const kindNameIndex = /* @__PURE__ */ new Map();
  for (const r of k8sResourceIndex) {
    const key = `${r.scope}:${r.kind}:${r.nameKey}`;
    pushInto(kindNameIndex, key, r);
  }
  for (const ref of k8sReferenceCandidates) {
    const byName = kindNameIndex.get(`${ref.scope}:${ref.refKind}:${ref.nameKey}`) ?? [];
    const candidates = byName.filter((c) => namespacesCompatible(ref.namespace, c.namespace));
    if (candidates.length !== 1) continue;
    const toId = candidates[0].symbolId;
    if (toId === ref.fromSymbolId) continue;
    addEdge({
      schema: "hunch.edge/1",
      id: edgeId(ref.fromSymbolId, toId, "references"),
      from: ref.fromSymbolId,
      to: toId,
      type: "references",
      reason: ref.reason,
      strength: 0.7,
      provenance: extracted(0.7, [ref.scope]),
      environment: null,
      metadata: {}
    });
  }
  const selectorsByScope = /* @__PURE__ */ new Map();
  for (const sel of k8sSelectors) pushInto(selectorsByScope, sel.scope, sel);
  const workloadsByScope = /* @__PURE__ */ new Map();
  for (const w of k8sWorkloadLabels) pushInto(workloadsByScope, w.scope, w);
  for (const [scope, selectors] of selectorsByScope) {
    const workloads = workloadsByScope.get(scope) ?? [];
    for (const svc of selectors) {
      for (const wl of workloads) {
        if (svc.symbolId === wl.symbolId) continue;
        if (!namespacesCompatible(svc.namespace, wl.namespace)) continue;
        if (!Object.entries(svc.selector).every(([key, value]) => Object.hasOwn(wl.labels, key) && wl.labels[key] === value)) continue;
        addEdge({
          schema: "hunch.edge/1",
          id: edgeId(svc.symbolId, wl.symbolId, "references"),
          from: svc.symbolId,
          to: wl.symbolId,
          type: "references",
          reason: "Service selector matches workload pod-template labels",
          strength: 0.6,
          provenance: extracted(0.6, [scope]),
          environment: null,
          metadata: {}
        });
      }
    }
  }
  for (const { file, bySym } of perFileRelations) {
    const indexToId = fileSymbolIndexId.get(file) ?? /* @__PURE__ */ new Map();
    for (const [sourceIndex, relations] of bySym) {
      const sourceId = indexToId.get(sourceIndex);
      if (!sourceId) continue;
      const sourceName = byId.get(sourceId)?.name ?? "?";
      const elixir = elixirFiles.get(file);
      if (elixir) {
        const ownModule = indexToId.get(elixir.owner[sourceIndex] ?? -1);
        for (const relation of relations) {
          const fqns = parseElixirDirective(relation.target) ? elixir.directiveTargets.get(relation.atByte) ?? [] : [elixirExpandAt(elixir, relation.atByte, relation.target)].filter((fqn) => !!fqn);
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
              metadata: { elixir_relation: relation.label }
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
          trackedFiles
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
          metadata: { php_relation: relation.label }
        });
      }
    }
  }
  const CALL_LIKE_EDGES = /* @__PURE__ */ new Set(["calls", "references"]);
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
  const components = deriveComponents(symbols);
  const fileToComponent = /* @__PURE__ */ new Map();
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
            from: fromCmp,
            to: toCmp,
            type: "depends_on",
            reason: `${file} imports ${target}`,
            strength: 0.6,
            provenance: extracted(0.9, [`${file}:imports:${spec}`]),
            environment: null,
            metadata: {}
          });
        }
        continue;
      }
      const langId = languageFor(file)?.id;
      const externalSpecifier = langId === "php" ? phpExternalSpecifier(spec) : langId === "elixir" ? null : spec;
      const dependency = externalSpecifier ? externalPackage(externalSpecifier) : null;
      const external = externalSpecifier ? externalImportNodeId(externalSpecifier) : null;
      if (!dependency || !external || !fileSymbols.get(file)?.length) continue;
      const importer = importingFileId(file);
      addEdge({
        schema: "hunch.edge/1",
        id: edgeId(importer, external, "imports"),
        from: importer,
        to: external,
        type: "imports",
        reason: `${file} imports external package ${dependency}`,
        strength: 1,
        provenance: extracted(1, [`${file}:imports:${spec}`]),
        environment: null,
        metadata: {}
      });
    }
  }
  const prior = new Map(store.json.loadAll("components").map((c) => [c.id, c]));
  const stamp = (c) => JSON.stringify({ ...c, created_at: "", updated_at: "" });
  const compsOut = components.map(({ _files, ...draft }) => {
    const prev = prior.get(draft.id);
    if (!prev) return draft;
    const merged = {
      ...draft,
      responsibility: prev.responsibility || draft.responsibility,
      owners: prev.owners.length ? prev.owners : draft.owners,
      status: prev.status,
      fragility: Math.max(prev.fragility, draft.fragility),
      provenance: prev.provenance.source !== "inferred" ? prev.provenance : draft.provenance,
      created_at: prev.created_at,
      updated_at: prev.updated_at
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
      coverage: [...coverage.values()].sort((left, right) => compareCodeUnits(left.language, right.language))
    },
    symbols,
    edges,
    components: compsOut,
    source: { ...inventory.identity, content_hash: sha1(JSON.stringify(sourceFingerprint)) },
    issues
  };
}
function isExtractorEdge(edge) {
  return edge.schema === "hunch.edge/1" && edge.provenance.source === "extracted";
}
function mergeScannedEdges(stored, scanned) {
  const carried = stored.filter((edge) => !isExtractorEdge(edge));
  const carriedIds = new Set(carried.map((edge) => edge.id));
  return [...carried, ...scanned.filter((edge) => !carriedIds.has(edge.id))];
}
function eachStored(store, kind, each, restart) {
  if (store.json.isLargeIndex(kind)) store.json.visitIndex(kind, each, restart);
  else for (const record of store.json.loadAll(kind)) each(record);
}
function carriedEdges(store, local) {
  const implied = /* @__PURE__ */ new Map();
  if (local) for (const old of store.json.loadAll("decisions")) {
    if (!old.superseded_by) continue;
    const edge = supersedesEdge(old.superseded_by, old.id);
    implied.set(edge.id, edge);
  }
  const stored = [];
  const present = /* @__PURE__ */ new Set();
  eachStored(store, "edges", (edge) => {
    if (implied.has(edge.id)) present.add(edge.id);
    if (!isExtractorEdge(edge)) stored.push(edge);
  }, () => {
    stored.length = 0;
    present.clear();
  });
  return [...stored, ...[...implied.values()].filter((edge) => !present.has(edge.id))];
}
function indexRepo(store, root, opts = {}) {
  store.sweepLeftovers();
  if (opts.requireClean) {
    assertCleanIndexedCode(root);
    assertCleanAuxiliarySources(root, ["composer.json"]);
  }
  const source = opts.requireClean && isGitRepo(root) && revExists("HEAD", root) ? { kind: "commit", ref: "HEAD" } : opts.source;
  const scan = scanRepo(store, root, { churn: opts.churn, source });
  assertNoTotalParseFailure(scan, store);
  if (opts.requireComplete) assertCompleteRepoScan(scan);
  try {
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
    const fresh = new Set(scan.components.map((c) => c.id));
    const unread = new Set(scan.issues.filter((i) => i.code === "parse_failed").map((i) => componentId(componentDir(i.path))));
    const kept = store.json.loadAll("components").filter((c) => !fresh.has(c.id) && unread.has(c.id));
    store.json.replaceAll("components", [...scan.components, ...kept]);
  }
  return scan.result;
}
function pushInto(map, key, value) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
function nearestChartRoot(tracked) {
  const trackedSet = new Set(tracked);
  const memo = /* @__PURE__ */ new Map();
  const rootOf = (dir) => {
    if (memo.has(dir)) return memo.get(dir);
    let result;
    if (trackedSet.has(dir === "" ? "Chart.yaml" : `${dir}/Chart.yaml`)) result = dir;
    else if (dir === "") result = null;
    else {
      const parent = posix5.dirname(dir);
      result = parent === dir ? null : rootOf(parent === "." ? "" : parent);
    }
    memo.set(dir, result);
    return result;
  };
  return (file) => {
    const dir = posix5.dirname(toPosix2(file));
    return rootOf(dir === "." ? "" : dir);
  };
}
function displayNameText(ref) {
  return ref.form === "literal" ? ref.value : ref.sourceText;
}
function nameKeyText(ref) {
  return ref.form === "literal" ? `L:${ref.value}` : `T:${ref.sourceText}`;
}
function resolveName(name, file, importedFiles, nameIndex, byId) {
  const candidates = nameIndex.get(name);
  if (!candidates || candidates.length === 0) return null;
  const sameFile = candidates.filter((id) => byId.get(id)?.file === file);
  if (sameFile.length === 1) return sameFile[0];
  if (sameFile.length > 1) return null;
  const imported = candidates.filter((id) => importedFiles.has(byId.get(id)?.file ?? ""));
  return imported.length === 1 ? imported[0] : null;
}
function resolveElixirLocalCall(analysis, indexToId, callerIndex, name, moduleId, functionIn) {
  const owner = analysis.owner[callerIndex] ?? -1;
  const own = owner >= 0 ? functionIn(indexToId.get(owner) ?? null, name) : null;
  if (own) return own;
  const imported = new Set(elixirImportsIn(analysis, callerIndex).filter(({ only, except }) => (!only || only.has(name)) && !except.has(name)).map(({ module }) => functionIn(moduleId(module), name)).filter((id) => !!id));
  return imported.size === 1 ? [...imported][0] : null;
}
function resolveImport(fromFile, spec, trackedFiles) {
  return resolveRelativeImport(fromFile, spec, trackedFiles).path;
}
function pythonModuleFile(modulePath, fileSymbols) {
  for (const candidate of [`${modulePath}.py`, `${modulePath}/__init__.py`]) {
    if (fileSymbols.has(candidate)) return candidate;
  }
  return null;
}
function resolvePythonImport(fromFile, spec, fileSymbols, pyRoots) {
  if (!spec.startsWith(".")) {
    const path2 = spec.split(".").join("/");
    for (const root of pyRoots) {
      const found = pythonModuleFile(root ? `${root}/${path2}` : path2, fileSymbols);
      if (found) return found;
    }
    return null;
  }
  const tail = spec.replace(/^\.+/, "");
  const level = spec.length - tail.length;
  let base = toPosix2(dirname2(fromFile));
  for (let i = 1; i < level; i++) {
    if (base === ".") return null;
    base = posix5.dirname(base);
  }
  if (!tail) {
    const init = base === "." ? "__init__.py" : `${base}/__init__.py`;
    return fileSymbols.has(init) ? init : null;
  }
  const path = tail.split(".").join("/");
  return pythonModuleFile(base === "." ? path : `${base}/${path}`, fileSymbols);
}
function readGoModulePath(root) {
  try {
    const match = /^module\s+(\S+)/m.exec(readFileSync2(join6(root, "go.mod"), "utf8"));
    return match ? match[1] : null;
  } catch {
    return null;
  }
}
function goPackageDir(spec, goModule) {
  const dir = goModule && spec === goModule ? "" : goModule && spec.startsWith(`${goModule}/`) ? spec.slice(goModule.length + 1) : spec;
  return dir === "" ? "." : dir;
}
function goFilesByDir(files) {
  const out = /* @__PURE__ */ new Map();
  for (const f of files) if (f.endsWith(".go")) pushInto(out, toPosix2(dirname2(f)), f);
  for (const list of out.values()) list.sort(compareCodeUnits);
  return out;
}
function deriveComponents(symbols) {
  const groups = /* @__PURE__ */ new Map();
  for (const s of symbols) {
    const key = componentDir(s.file);
    (groups.get(key) ?? groups.set(key, /* @__PURE__ */ new Set()).get(key)).add(s.file);
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const out = [];
  for (const [dir, fileSet] of groups) {
    const name = dir.split("/").filter(Boolean).pop() ?? dir;
    const paths = dir === "." ? [...fileSet].sort(compareCodeUnits) : [`${dir.replace(/\/+$/, "")}/**`];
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
      _files: [...fileSet]
    });
  }
  return out;
}
function componentDir(file) {
  const parts = file.split("/");
  if (parts[0] === "src" && parts.length > 2) return `src/${parts[1]}`;
  if (parts.length > 1) return parts[0];
  return ".";
}
function capitalize(s) {
  return s.length ? s[0].toUpperCase() + s.slice(1) : s;
}
function toPosix2(p) {
  return p.split(/[\\/]/).join(posix5.sep);
}

export {
  externalPackage,
  externalImportNodeId,
  withFileImports,
  relativeImportCandidates,
  resolveRelativeImport,
  assertCompleteRepoScan,
  describeUnreadLanguages,
  LanguageUnreadableError,
  assertParserReads,
  scanRepo,
  isExtractorEdge,
  mergeScannedEdges,
  indexRepo
};
