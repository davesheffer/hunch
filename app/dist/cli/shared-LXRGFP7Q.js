import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  admitMemoryWrite,
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  external_exports
} from "./shared-77NZ7UWF.js";
import {
  noteLeftOut,
  proseWithoutSecrets
} from "./shared-5TTIZPL7.js";
import {
  HUNCH_DIR,
  isRepoFile,
  realpathNorm,
  safeRepoScope
} from "./shared-RMPEXU5T.js";

// src/core/locks.ts
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
var LOCKS_FILE = `${HUNCH_DIR}/locks.json`;
var LOCK_KINDS = ["hld", "diagram", "adr", "doc"];
var SHA = /^sha256:[a-f0-9]{64}$/;
var LockSchema = external_exports.object({
  path: external_exports.string().min(1).max(1024),
  sha256: external_exports.string().regex(SHA),
  kind: external_exports.enum(LOCK_KINDS),
  approved_by: external_exports.string().min(1).max(128),
  approved_at: external_exports.string().min(1).max(64),
  note: external_exports.string().max(500).optional()
}).strict();
var RegistrySchema = external_exports.object({ version: external_exports.literal(1), locks: external_exports.array(LockSchema) }).strict();
var KIND_LABEL = { hld: "HLD", diagram: "diagram", adr: "ADR", doc: "document" };
var MAX_LOCKED_BYTES = 8e6;
function parseRegistry(text) {
  try {
    const parsed = RegistrySchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data.locks : null;
  } catch {
    return null;
  }
}
function readLocks(root) {
  const file = join(root, LOCKS_FILE);
  if (!existsSync(file)) return { locks: [], corrupt: false };
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return { locks: [], corrupt: true };
  }
  const locks = parseRegistry(text);
  return locks ? { locks, corrupt: false } : { locks: [], corrupt: true };
}
function writeLocks(root, locks) {
  const sorted = [...locks].sort((a, b) => a.path.localeCompare(b.path));
  mkdirSync(dirname(join(root, LOCKS_FILE)), { recursive: true });
  writeFileAtomic(join(root, LOCKS_FILE), JSON.stringify({ version: 1, locks: sorted }, null, 2) + "\n");
}
function fileSha(root, rel) {
  try {
    const abs = join(root, rel);
    const st = statSync(abs);
    if (!st.isFile() || st.size > MAX_LOCKED_BYTES) return null;
    return `sha256:${createHash("sha256").update(readFileSync(abs)).digest("hex")}`;
  } catch {
    return null;
  }
}
function lockablePath(rel) {
  const p = safeRepoScope(rel);
  if (!p || /[*?[\]{}]/.test(p)) return null;
  if (p.startsWith(`${HUNCH_DIR}/`) && !/^\.hunch\/hld\/[^/]+\.json$/.test(p)) return null;
  return p;
}
function lockFor(locks, target) {
  const p = safeRepoScope(target);
  return p ? locks.find((l) => l.path === p) : void 0;
}
function isRegistryPath(target) {
  return safeRepoScope(target) === LOCKS_FILE;
}
function headLocks(root) {
  try {
    const text = execFileSync("git", ["-C", root, "show", `HEAD:${LOCKS_FILE}`], {
      encoding: "utf8",
      timeout: 3e3,
      maxBuffer: 4e6,
      stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" }
    });
    return parseRegistry(text);
  } catch {
    return null;
  }
}
function verifyLocks(root, opts = {}) {
  const reg = readLocks(root);
  const problems = [];
  if (reg.corrupt) problems.push({ kind: "registry", path: LOCKS_FILE });
  for (const lock of reg.locks) {
    const sha = fileSha(root, lock.path);
    if (sha === null) problems.push({ kind: "missing", path: lock.path, lock });
    else if (sha !== lock.sha256) problems.push({ kind: "modified", path: lock.path, lock });
  }
  if (opts.sinceHead) {
    for (const was of headLocks(root) ?? []) {
      const now = reg.locks.find((l) => l.path === was.path);
      if (!now || now.sha256 !== was.sha256) {
        if (!problems.some((p) => p.path === was.path)) problems.push({ kind: "removed", path: was.path, lock: was });
      }
    }
  }
  return problems;
}
function describe(lock) {
  return `${lock.path} is a locked ${KIND_LABEL[lock.kind]}, approved by ${lock.approved_by} on ${lock.approved_at.slice(0, 10)}`;
}
function lockDenyReason(target, lock) {
  if (!lock) {
    return `Hunch: ${LOCKS_FILE} is the registry of human-approved locked files; agents never edit it. If a lock needs to change, ask a human.`;
  }
  return `Hunch: ${describe(lock)}. Approved design files are immutable for agents: do not edit, move or delete it. If the design needs to change, describe the change and ask a human to update and re-approve it.`;
}
function lockProblemReason(problems, when) {
  const lines = problems.map((p) => {
    if (p.kind === "registry") return `- ${LOCKS_FILE} is no longer a valid lock registry.`;
    if (p.kind === "removed") return `- the lock on ${p.path} was removed or changed in ${LOCKS_FILE}.`;
    if (p.kind === "missing") return `- ${describe(p.lock)}, and it was deleted or moved.`;
    return `- ${describe(p.lock)}, and its contents changed.`;
  });
  const lead = when === "write" ? "Hunch: that command changed human-approved locked files." : "Hunch: the working tree changes human-approved locked files.";
  return `${lead}
${lines.join("\n")}
Restore them exactly as approved (for a committed file: \`git checkout -- <path>\`) before continuing. Only a human may change or unlock an approved design file.`;
}
function setLock(root, rel, input) {
  const path = lockablePath(rel);
  if (!path) throw new Error(`cannot lock ${rel}: give a repo-relative file path outside ${HUNCH_DIR}/`);
  const sha = fileSha(root, path);
  if (!sha) throw new Error(`cannot lock ${path}: not a readable file (or larger than ${MAX_LOCKED_BYTES} bytes)`);
  if (input.expectSha && sha !== input.expectSha) throw new Error(`cannot lock ${path}: it changed after it was reviewed; review it again`);
  const approvedBy = input.approvedBy.trim();
  if (!approvedBy || approvedBy.length > 128 || /[\r\n]/.test(approvedBy)) throw new Error("--reviewed-by must be a 1-128 character name");
  const reg = readLocks(root);
  if (reg.corrupt) throw new Error(`${LOCKS_FILE} is not a valid lock registry; restore it from git first`);
  const previous = reg.locks.find((l) => l.path === path) ?? null;
  const lock = { path, sha256: sha, kind: input.kind, approved_by: approvedBy, approved_at: input.at ?? (/* @__PURE__ */ new Date()).toISOString(), ...input.note ? { note: input.note } : {} };
  writeLocks(root, [...reg.locks.filter((l) => l.path !== path), lock]);
  return { lock, previous };
}
function removeLock(root, rel) {
  const path = safeRepoScope(rel);
  const reg = readLocks(root);
  if (reg.corrupt) throw new Error(`${LOCKS_FILE} is not a valid lock registry; restore it from git first`);
  const lock = path ? reg.locks.find((l) => l.path === path) ?? null : null;
  if (lock) writeLocks(root, reg.locks.filter((l) => l.path !== lock.path));
  return lock;
}

// src/core/hld.ts
import { createHash as createHash2 } from "node:crypto";
import { existsSync as existsSync2, mkdirSync as mkdirSync2, readFileSync as readFileSync2, readdirSync, realpathSync, rmSync, statSync as statSync2 } from "node:fs";
import { dirname as dirname2, extname, isAbsolute, join as join2, posix, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { inflateRawSync } from "node:zlib";
var HLD_DIR = `${HUNCH_DIR}/hld`;
var DEFAULT_HLD_EXPORT = "docs/hld/HLD.md";
var MAX_SOURCE_BYTES = 4 * 1024 * 1024;
var QUESTION_KINDS = [
  "no-diagram",
  "missing-goals",
  "component-role",
  "connection",
  "missing-data",
  "missing-nfr",
  "missing-failure",
  "missing-security",
  "missing-alternatives",
  "unknown-component",
  "uncovered-components"
];
var AnswerSchema = external_exports.object({
  text: external_exports.string().min(1).max(4e3),
  skipped: external_exports.boolean().default(false),
  via: external_exports.enum(["agent", "cli"]),
  at: external_exports.string()
}).strict();
var QuestionSchema = external_exports.object({
  id: external_exports.string().regex(/^q_[a-f0-9]{8}$/),
  kind: external_exports.enum(QUESTION_KINDS),
  subject: external_exports.string(),
  question: external_exports.string(),
  answer: AnswerSchema.nullable().default(null)
}).strict();
var DraftSchema = external_exports.object({
  version: external_exports.literal(1),
  source: external_exports.string(),
  source_sha256: external_exports.string().regex(/^sha256:[a-f0-9]{64}$/),
  format: external_exports.enum(["markdown", "mermaid", "drawio"]),
  title: external_exports.string(),
  nodes: external_exports.array(external_exports.object({ id: external_exports.string(), label: external_exports.string() }).strict()),
  edges: external_exports.array(external_exports.object({ from: external_exports.string(), to: external_exports.string(), label: external_exports.string() }).strict()),
  sections: external_exports.array(external_exports.object({ heading: external_exports.string(), level: external_exports.number().int() }).strict()),
  questions: external_exports.array(QuestionSchema),
  status: external_exports.enum(["draft", "approved"]),
  imported_at: external_exports.string(),
  approved: external_exports.object({ by: external_exports.string(), at: external_exports.string(), source_sha256: external_exports.string() }).strict().nullable().default(null)
}).strict();
function detectFormat(path, text) {
  const ext = extname(path).toLowerCase();
  if (ext === ".drawio" || /<mxfile[\s>]|<mxGraphModel[\s>]/.test(text.slice(0, 4e3))) return "drawio";
  if (ext === ".mmd" || ext === ".mermaid") return "mermaid";
  return "markdown";
}
function parseHld(path, text) {
  const format = detectFormat(path, text);
  const fallbackTitle = path.split("/").pop().replace(/\.[^.]+$/, "");
  if (format === "drawio") {
    const { nodes, edges, pages } = parseDrawio(text);
    return { format, title: fallbackTitle, nodes, edges, sections: [], prose: "", diagrams: pages, warnings: [] };
  }
  if (format === "mermaid") {
    const g = parseMermaid(text);
    return { format, title: fallbackTitle, nodes: g.nodes, edges: g.edges, sections: [], prose: "", diagrams: 1, warnings: g.warnings };
  }
  return parseMarkdown(text, fallbackTitle);
}
function parseMarkdown(text, fallbackTitle) {
  const sections = [];
  const prose = [];
  const graphs = [];
  let fence = null;
  for (const line of text.split(/\r?\n/)) {
    if (fence) {
      if (line.trim().startsWith(fence.marker)) {
        if (fence.lang === "mermaid") graphs.push(parseMermaid(fence.body.join("\n")));
        fence = null;
      } else fence.body.push(line);
      continue;
    }
    const open = /^\s*(```+|~~~+)\s*([\w-]*)/.exec(line);
    if (open) {
      fence = { marker: open[1], lang: open[2].toLowerCase(), body: [] };
      continue;
    }
    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      sections.push({ heading: heading[2], level: heading[1].length });
      prose.push(heading[2]);
      continue;
    }
    prose.push(line);
  }
  const title = sections.find((s) => s.level === 1)?.heading ?? sections[0]?.heading ?? fallbackTitle;
  const merged = mergeGraphs(graphs);
  return { format: "markdown", title, nodes: merged.nodes, edges: merged.edges, sections, prose: prose.join("\n"), diagrams: graphs.length, warnings: graphs.flatMap((g) => g.warnings) };
}
function mergeGraphs(graphs) {
  const nodes = /* @__PURE__ */ new Map();
  const edges = /* @__PURE__ */ new Map();
  for (const g of graphs) {
    for (const n of g.nodes) {
      const prev = nodes.get(n.id);
      if (!prev || prev.label === prev.id && n.label !== n.id) nodes.set(n.id, n);
    }
    for (const e of g.edges) edges.set(`${e.from}\0${e.to}\0${e.label}`, e);
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}
var NODE_RE = /^([A-Za-z0-9_][\w.-]*)\s*(?:(\[\[|\[\(|\[\/|\[\\|\(\(\(|\(\(|\(\[|\{\{|\[|\(|\{|>)\s*(.*?)\s*(?:\]\]|\)\]|\/\]|\\\]|\)\)\)|\)\)|\]\)|\}\}|\]|\)|\}))?\s*(?::::[\w-]+)?$/;
var SKIP_RE = /^(graph|flowchart|subgraph|end|classDef|class|style|linkStyle|click|direction|%%|accTitle|accDescr|title)(?![\w-])/;
var LINK_Y = /(<|[ox](?=[-=]))?(-{2,}|={2,}|-\.+-|~{3,})(>|[ox](?=[\s|;&]|$))?/y;
var DOTTED_OPEN_Y = /-\./y;
var PIPE_LABEL_Y = /\s*\|([^|]*)\|/y;
var LABEL_END = {
  // only an arrow tail ends a label (`-->`, `---`, `--x`, `--o`); a bare `--` is label text
  "--": /-{2,}(?:>|[ox](?=[\s|;&]|$))|-{3,}/g,
  "==": /={2,}(?:>|[ox](?=[\s|;&]|$))|={3,}/g,
  "-.": /\.-(?:>|[ox](?=[\s|;&]|$))?/g
};
var MAX_MERMAID_LINE = 2e3;
function cleanLabel(raw) {
  return raw.replace(/^["'`]|["'`]$/g, "").replace(/<br\s*\/?>/gi, " ").replace(/#quot;/g, '"').replace(/\s+/g, " ").trim();
}
function splitLinks(line) {
  const segments = [];
  const labels = [];
  let start = 0, depth = 0, quoted = false;
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') quoted = false;
      i++;
      continue;
    }
    if (ch === '"') {
      quoted = true;
      i++;
      continue;
    }
    if (depth > 0) {
      if (ch === "[" || ch === "(" || ch === "{") depth++;
      else if (ch === "]" || ch === ")" || ch === "}") depth--;
      i++;
      continue;
    }
    if (ch === "[" || ch === "(" || ch === "{" || ch === ">" && /\w/.test(line[i - 1] ?? "")) {
      depth = 1;
      i++;
      continue;
    }
    if (ch === "]" || ch === ")" || ch === "}") return null;
    if ((ch === "o" || ch === "x") && !/\s/.test(line[i - 1] ?? "")) {
      i++;
      continue;
    }
    LINK_Y.lastIndex = i;
    const link = LINK_Y.exec(line);
    let opener = null;
    let end = i;
    if (link) {
      const plain = !link[1] && !link[3];
      if (plain && (link[2] === "--" || link[2] === "==")) opener = link[2];
      else end = LINK_Y.lastIndex;
    } else {
      DOTTED_OPEN_Y.lastIndex = i;
      if (DOTTED_OPEN_Y.exec(line)) opener = "-.";
    }
    if (!link && !opener) {
      i++;
      continue;
    }
    let label = "";
    if (opener) {
      const re = LABEL_END[opener];
      re.lastIndex = i + 2;
      const close = re.exec(line);
      if (!close) return null;
      label = line.slice(i + 2, close.index).replace(/\.+$/, "");
      end = re.lastIndex;
    }
    PIPE_LABEL_Y.lastIndex = end;
    const pipe = PIPE_LABEL_Y.exec(line);
    if (pipe) {
      label = pipe[1];
      end = PIPE_LABEL_Y.lastIndex;
    }
    segments.push(line.slice(start, i));
    labels.push(cleanLabel(label));
    start = i = end;
  }
  if (depth > 0 || quoted) return null;
  segments.push(line.slice(start));
  return { segments, labels };
}
function parseMermaid(text) {
  let lines = text.split(/\r?\n/).map((l) => l.replace(/%%.*$/, "").trim()).filter(Boolean);
  if (lines[0] === "---") {
    const close = lines.indexOf("---", 1);
    lines = close < 0 ? [] : lines.slice(close + 1);
  }
  const warnings = [];
  const kind = (lines[0] ?? "").split(/\s+/)[0].toLowerCase();
  if (kind === "sequencediagram") return { ...parseSequence(lines.slice(1)), warnings };
  if (kind !== "graph" && kind !== "flowchart") {
    if (kind) warnings.push(`Mermaid "${kind.slice(0, 40)}" diagrams are not read; only flowchart/graph and sequenceDiagram`);
    return { nodes: [], edges: [], warnings };
  }
  const nodes = /* @__PURE__ */ new Map();
  const edges = [];
  const node = (token) => {
    const ids = [];
    for (const part of token.replace(/;$/, "").split("&")) {
      const m = NODE_RE.exec(part.replace(/\s+/g, " ").trim());
      if (!m) return null;
      const id = m[1];
      const label = m[3] ? cleanLabel(m[3]) : "";
      const prev = nodes.get(id);
      if (!prev) nodes.set(id, { id, label: label || id });
      else if (label && prev.label === prev.id) prev.label = label;
      ids.push(id);
    }
    return ids;
  };
  const unread = (line) => warnings.push(`unread Mermaid line: ${line.length > 120 ? `${line.slice(0, 120)}\u2026` : line}`);
  for (const line of lines.slice(1)) {
    if (SKIP_RE.test(line)) continue;
    if (line.length > MAX_MERMAID_LINE) {
      warnings.push(`Mermaid line longer than ${MAX_MERMAID_LINE} characters not read: ${line.slice(0, 80)}\u2026`);
      continue;
    }
    const split = splitLinks(line);
    const groups = split?.segments.map(node);
    if (!split || !groups || groups.some((g) => !g)) {
      unread(line);
      continue;
    }
    for (let i = 0; i < split.labels.length; i++) {
      for (const a of groups[i]) for (const b of groups[i + 1]) edges.push({ from: a, to: b, label: split.labels[i] });
    }
  }
  return { nodes: [...nodes.values()], edges, warnings };
}
function parseSequence(lines) {
  const nodes = /* @__PURE__ */ new Map();
  const edges = [];
  const add = (id, label) => {
    if (!nodes.has(id)) nodes.set(id, { id, label: label ? cleanLabel(label) : id });
  };
  for (const line of lines) {
    const decl = /^(?:participant|actor)\s+([\w.]+(?:-[\w.]+)*)(?:\s+as\s+(.+))?$/.exec(line);
    if (decl) {
      add(decl[1], decl[2]);
      continue;
    }
    const msg = /^([\w.]+(?:-(?![->x)])[\w.]+)*)\s*(?:-{1,2}>{1,2}|-{1,2}[x)])\s*[+-]?([\w.]+(?:-[\w.]+)*)\s*:\s*(.*)$/.exec(line);
    if (msg) {
      add(msg[1]);
      add(msg[2]);
      edges.push({ from: msg[1], to: msg[2], label: cleanLabel(msg[3]) });
    }
  }
  return { nodes: [...nodes.values()], edges };
}
function decodeXml(s) {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, "&");
}
function htmlToText(s) {
  return cleanLabel(decodeXml(s).replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " "));
}
function parseDrawio(text) {
  const models = [];
  const diagramRe = /<diagram\b[^>]*>([\s\S]*?)<\/diagram>/g;
  let pages = 0;
  for (let m = diagramRe.exec(text); m; m = diagramRe.exec(text)) {
    pages++;
    const body = m[1].trim();
    if (body.startsWith("<")) {
      models.push(body);
      continue;
    }
    try {
      models.push(decodeURIComponent(inflateRawSync(Buffer.from(body, "base64")).toString("utf8")));
    } catch {
    }
  }
  if (!pages) {
    models.push(text);
    pages = 1;
  }
  const nodes = /* @__PURE__ */ new Map();
  const edges = [];
  const pendingLabels = /* @__PURE__ */ new Map();
  for (const model of models) {
    const cellRe = /<mxCell\b([^>]*?)(\/?)>/g;
    for (let c = cellRe.exec(model); c; c = cellRe.exec(model)) {
      const attrs = c[1];
      const attr = (name) => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1];
      const id = attr("id");
      if (!id) continue;
      const value = htmlToText(attr("value") ?? "");
      const style = attr("style") ?? "";
      if (attr("edge") === "1") {
        const from = attr("source"), to = attr("target");
        if (from && to) edges.push({ from, to, label: value });
      } else if (attr("vertex") === "1") {
        const parent = attr("parent");
        if (/edgeLabel/.test(style) && parent) {
          if (value) pendingLabels.set(parent, value);
          continue;
        }
        if (value || !/text;/.test(style)) nodes.set(id, { id, label: value || id });
      }
    }
  }
  const edgeIds = /* @__PURE__ */ new Map();
  for (const model of models) {
    const re = /<mxCell\b[^>]*?\bid="([^"]*)"[^>]*?\bedge="1"/g;
    for (let m = re.exec(model); m; m = re.exec(model)) edgeIds.set(m[1], edgeIds.size);
  }
  for (const [edgeId, label] of pendingLabels) {
    const index = edgeIds.get(edgeId);
    if (index !== void 0 && edges[index] && !edges[index].label) edges[index].label = label;
  }
  return { nodes: [...nodes.values()], edges: edges.filter((e) => nodes.has(e.from) && nodes.has(e.to)), pages };
}
var TOPICS = [
  {
    kind: "missing-goals",
    subject: "goals",
    re: /\b(goals?|objectives?|purpose|overview|context|motivation|problem|scope|summary)\b|מטר|רקע|סקירה/i,
    question: "What problem does this design solve, for whom, and what is explicitly in and out of scope?"
  },
  {
    kind: "missing-data",
    subject: "data",
    re: /\b(data|storage|database|db|schema|persist\w*|tables?|store[sd]?|cache)\b|נתונ|מסד/i,
    question: "What data does this design own, where is it stored, and who is the source of truth for each piece?"
  },
  {
    kind: "missing-nfr",
    subject: "non-functional requirements",
    re: /\b(non-?functional|nfrs?|performance|scal\w+|latency|throughput|availability|sla|slo|load)\b|ביצוע|עומס|זמינות/i,
    question: "What are the non-functional requirements: expected load, latency, availability, and how it scales?"
  },
  {
    kind: "missing-failure",
    subject: "failure handling",
    re: /\b(failures?|errors?|retr(y|ies)|fallback|resilien\w+|outage|recovery|timeouts?|idempoten\w+|degrad\w+)\b|כשל|שגיא/i,
    question: "What happens when a component or connection fails: retries, timeouts, fallbacks, and what the user sees?"
  },
  {
    kind: "missing-security",
    subject: "security",
    re: /\b(security|auth\w*|permissions?|encrypt\w*|secrets?|privacy|pii|tokens?|access control|rbac)\b|אבטח|הרשא/i,
    question: "How is access controlled, which data is sensitive, and how are secrets and credentials handled?"
  },
  {
    kind: "missing-alternatives",
    subject: "rejected alternatives",
    re: /\b(alternatives?|rejected|trade-?offs?|considered|instead of|why not|decisions?)\b|חלופ|נדח/i,
    question: "Which alternatives were considered and rejected, and why? (Rejected options are what Hunch can later block agents from re-introducing.)"
  }
];
function normalizeName(s) {
  return s.toLowerCase().replace(/[^a-z0-9\u0590-\u05ff]+/g, "");
}
function componentKeys(c) {
  const keys = /* @__PURE__ */ new Set([normalizeName(c.name)]);
  for (const p of c.paths) {
    const seg = p.replace(/\/?\*.*$/, "").split("/").filter(Boolean).pop();
    if (seg) keys.add(normalizeName(seg));
  }
  keys.delete("");
  return [...keys];
}
function matchComponent(label, components) {
  const key = normalizeName(label);
  if (!key) return void 0;
  const exact = components.find((c) => componentKeys(c).includes(key));
  if (exact) return exact;
  return components.find((c) => componentKeys(c).some((k) => k.length >= 4 && key.length >= 4 && (k.includes(key) || key.includes(k))));
}
function questionId(kind, subject) {
  return `q_${createHash2("sha256").update(`${kind}\0${subject}`).digest("hex").slice(0, 8)}`;
}
function mentioned(prose, node) {
  const text = prose.toLowerCase();
  if (node.label && node.label.length >= 2 && text.includes(node.label.toLowerCase())) return true;
  return node.id.length >= 3 && node.id !== node.label && new RegExp(`\\b${node.id.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")}\\b`, "i").test(prose);
}
function detectGaps(parsed, components) {
  const out = [];
  const ask = (kind, subject, question) => {
    const id = questionId(kind, subject);
    if (!out.some((q) => q.id === id)) out.push({ id, kind, subject, question, answer: null });
  };
  const label = (id) => parsed.nodes.find((n) => n.id === id)?.label ?? id;
  const headingsAndProse = `${parsed.sections.map((s) => s.heading).join("\n")}
${parsed.prose}`;
  const proseWords = parsed.prose.split(/\s+/).filter(Boolean).length;
  if (!parsed.nodes.length) {
    ask("no-diagram", "diagram", "The design has no diagram Hunch can read. Which components does it have, and which of them talk to each other?");
  }
  const goals = TOPICS[0];
  if (!goals.re.test(headingsAndProse) || proseWords < 15) ask(goals.kind, goals.subject, goals.question);
  for (const n of parsed.nodes) {
    if (mentioned(parsed.prose, n)) continue;
    ask("component-role", n.label, `What is "${n.label}" responsible for, and what does it own?`);
  }
  for (const e of parsed.edges) {
    if (e.label) continue;
    const subject = `${label(e.from)} -> ${label(e.to)}`;
    ask("connection", subject, `How does "${label(e.from)}" talk to "${label(e.to)}": protocol, sync or async, and what data crosses it?`);
  }
  for (const t of TOPICS.slice(1)) if (!t.re.test(headingsAndProse)) ask(t.kind, t.subject, t.question);
  const live = components.filter((c) => c.status === "active");
  if (live.length) {
    const covered = /* @__PURE__ */ new Set();
    for (const n of parsed.nodes) {
      const hit = matchComponent(n.label, live) ?? matchComponent(n.id, live);
      if (hit) covered.add(hit.id);
      else ask("unknown-component", n.label, `"${n.label}" matches no component in the code. Is it new, external, or named differently in the code (which one)?`);
    }
    const uncovered = live.filter((c) => !covered.has(c.id)).map((c) => c.name).sort();
    if (parsed.nodes.length && uncovered.length) {
      const list = uncovered.length > 12 ? `${uncovered.slice(0, 12).join(", ")} and ${uncovered.length - 12} more` : uncovered.join(", ");
      ask("uncovered-components", `uncovered: ${uncovered.join(", ")}`, `These components exist in the code but not in the design: ${list}. Out of scope, or missing from the design?`);
    }
  }
  return out;
}
function draftPath(source) {
  const slug = source.toLowerCase().replace(/\.[^./]+$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 100) || "hld";
  return `${HLD_DIR}/${slug}-${createHash2("sha256").update(source).digest("hex").slice(0, 10)}.json`;
}
function isHunchPath(rel) {
  const p = rel.toLowerCase();
  return p === HUNCH_DIR || p.startsWith(`${HUNCH_DIR}/`);
}
function sourcePath(rel) {
  const scoped = safeRepoScope(rel);
  if (!scoped || /[*?[\]{}]/.test(scoped)) return null;
  const p = posix.normalize(scoped);
  if (p === "." || p === ".." || p.startsWith("../") || p.endsWith("/") || isAbsolute(p) || isHunchPath(p)) return null;
  return p;
}
function canonicalSource(root, rel) {
  const p = sourcePath(rel);
  if (!p) return null;
  const abs = join2(root, p);
  if (!existsSync2(abs)) return p;
  if (!isRepoFile(root, p)) return null;
  return sourcePath(relative(realpathNorm(root), realpathSync.native(abs)).replace(/\\/g, "/"));
}
function draftFile(root, source, overlay) {
  if (overlay) {
    const kept = join2(overlay, draftPath(source).slice(HUNCH_DIR.length + 1));
    if (existsSync2(kept)) return kept;
  }
  return join2(root, draftPath(source));
}
function readDraft(root, source, overlay = null) {
  const file = draftFile(root, source, overlay);
  if (!existsSync2(file)) return null;
  const parsed = DraftSchema.safeParse(JSON.parse(readFileSync2(file, "utf8")));
  if (!parsed.success) throw new Error(`${draftPath(source)} is not a valid HLD draft; restore it from git or re-import`);
  if (parsed.data.source !== source) throw new Error(`${draftPath(source)} belongs to ${parsed.data.source}, not ${source}; restore it from git or re-import`);
  return parsed.data;
}
function approvalState(root, draft, overlay = null) {
  if (draft.status !== "approved" || !draft.approved) return "draft";
  const reg = readLocks(root);
  if (reg.corrupt) return "unverified";
  const src = reg.locks.find((l) => l.path === draft.source);
  const answers = reg.locks.find((l) => l.path === draftPath(draft.source))?.sha256 ?? answersHash(src?.note);
  const ok = !!src && !!answers && src.sha256 === draft.approved.source_sha256 && draft.approved.source_sha256 === draft.source_sha256 && fileSha(root, draft.source) === src.sha256 && lockedDraftMatches(root, draft, answers, overlay);
  return ok ? "approved" : "unverified";
}
function lockedDraftMatches(root, draft, lockedSha, overlay) {
  try {
    const bytes = readFileSync2(draftFile(root, draft.source, overlay));
    if (`sha256:${createHash2("sha256").update(bytes).digest("hex")}` !== lockedSha) return false;
    const locked = DraftSchema.safeParse(JSON.parse(bytes.toString("utf8")));
    return locked.success && isDeepStrictEqual(locked.data, DraftSchema.parse(draft));
  } catch {
    return false;
  }
}
var externalAnswersNote = (draft) => `approved HLD; its answers are kept with the project memory, sha256:${createHash2("sha256").update(serializedDraft(draft)).digest("hex")}`;
var answersHash = (note) => note?.match(/^approved HLD; its answers are kept with the project memory, (sha256:[a-f0-9]{64})$/)?.[1];
function serializedDraft(draft) {
  return `${JSON.stringify(DraftSchema.parse(draft), null, 2)}
`;
}
function listDrafts(root, overlay = null) {
  if (overlay) {
    const kept = draftsIn(join2(overlay, "hld"));
    const seen = new Set(kept.map((d) => d.source));
    return [...kept, ...draftsIn(join2(root, HLD_DIR)).filter((d) => !seen.has(d.source))].sort((a, b) => a.source.localeCompare(b.source));
  }
  return draftsIn(join2(root, HLD_DIR));
}
function draftsIn(dir) {
  if (!existsSync2(dir)) return [];
  const out = [];
  for (const f of readdirSync(dir).filter((f2) => f2.endsWith(".json")).sort()) {
    const parsed = DraftSchema.safeParse(JSON.parse(readFileSync2(join2(dir, f), "utf8")));
    if (parsed.success && draftPath(parsed.data.source) === `${HLD_DIR}/${f}`) out.push(parsed.data);
  }
  return out;
}
function writeDraft(root, draft, overlay = null) {
  const file = overlay ? join2(overlay, draftPath(draft.source).slice(HUNCH_DIR.length + 1)) : join2(root, draftPath(draft.source));
  mkdirSync2(dirname2(file), { recursive: true });
  writeFileAtomic(file, serializedDraft(draft));
}
function moveDraftsToOverlay(root, overlay) {
  const drafts = draftsIn(join2(root, HLD_DIR));
  if (!drafts.length) return 0;
  const reg = readLocks(root);
  let locks = reg.locks;
  for (const draft of drafts) {
    const approved = !reg.corrupt && approvalState(root, draft) === "approved";
    const kept = join2(overlay, draftPath(draft.source).slice(HUNCH_DIR.length + 1));
    if (!existsSync2(kept)) writeDraft(root, draft, overlay);
    if (!reg.corrupt) {
      locks = locks.filter((l) => l.path !== draftPath(draft.source));
      if (approved) locks = locks.map((l) => l.path === draft.source ? { ...l, note: externalAnswersNote(draft) } : l);
    }
    admitMemoryWrite(join2(root, draftPath(draft.source)));
    rmSync(join2(root, draftPath(draft.source)), { force: true });
  }
  if (!reg.corrupt && locks.length !== reg.locks.length) writeLocks(root, locks);
  return drafts.length;
}
function sourceSha(root, source) {
  const abs = join2(root, source);
  if (!isRepoFile(root, source)) throw new Error(`${source} is not a file inside the repository`);
  const st = statSync2(abs);
  if (!st.isFile()) throw new Error(`${source} is not a file`);
  if (st.size > MAX_SOURCE_BYTES) throw new Error(`${source} is larger than ${MAX_SOURCE_BYTES} bytes`);
  return `sha256:${createHash2("sha256").update(readFileSync2(abs)).digest("hex")}`;
}
function reimportBlock(root, source, previous) {
  const reg = readLocks(root);
  if (reg.corrupt) {
    return { kind: "registry-corrupt", message: `.hunch/locks.json is not a valid lock registry, so ${source} cannot be re-imported. Restore it from git (\`git checkout -- .hunch/locks.json\`) or resolve its merge conflict first.` };
  }
  const locked = reg.locks.filter((l) => l.path === source || l.path === draftPath(source)).map((l) => l.path);
  const release = locked.length ? ` To release it instead, a human runs ${locked.map((p) => `\`hunch unlock ${p}\``).join(" and ")}.` : "";
  if (previous?.status === "approved") {
    return { kind: "approved", message: `${source} is an approved HLD (approved by ${previous.approved?.by ?? "unknown"}). Only a human reopens it, by confirming in an interactive terminal; agents cannot.${release}` };
  }
  if (locked.length) {
    return { kind: "locked", message: `${source} is locked as an approved design. Only a human reopens it, by confirming in an interactive terminal; agents cannot.${release}` };
  }
  return null;
}
function importHld(root, rel, components, opts = {}) {
  const source = canonicalSource(root, rel);
  if (!source) throw new Error(`cannot import ${rel}: give a repo-relative file inside the repository and outside ${HUNCH_DIR}/`);
  if (!existsSync2(join2(root, source))) throw new Error(`${source} does not exist`);
  const sha = sourceSha(root, source);
  const text = readFileSync2(join2(root, source), "utf8");
  const parsed = parseHld(source, text);
  const previous = readDraft(root, source, opts.overlay ?? null);
  const block = reimportBlock(root, source, previous);
  if (block && (block.kind === "registry-corrupt" || !opts.reopen)) throw new Error(block.message);
  const answers = new Map((previous?.questions ?? []).filter((q) => q.answer).map((q) => [q.id, q.answer]));
  let carried = 0;
  const questions = detectGaps(parsed, components).map((q) => {
    const a = answers.get(q.id);
    if (a) carried++;
    return a ? { ...q, answer: a } : q;
  });
  const draft = {
    version: 1,
    source,
    source_sha256: sha,
    format: parsed.format,
    title: parsed.title,
    nodes: parsed.nodes,
    edges: parsed.edges,
    sections: parsed.sections,
    questions,
    status: "draft",
    imported_at: opts.at ?? (/* @__PURE__ */ new Date()).toISOString(),
    approved: null
  };
  return { draft, parsed, carried, previous };
}
function nextQuestion(draft) {
  return draft.questions.find((q) => !q.answer) ?? null;
}
function openCount(draft) {
  return draft.questions.filter((q) => !q.answer).length;
}
function answerQuestion(draft, id, input) {
  if (draft.status === "approved") throw new Error(`${draft.source} is approved and locked; answers can no longer change`);
  const q = draft.questions.find((x) => x.id === id);
  if (!q) throw new Error(`no question ${id} in the draft for ${draft.source} (see \`hunch hld ${draft.source}\`)`);
  const text = input.skip ? "(skipped by the human)" : (input.text ?? "").trim();
  if (!text) throw new Error("an answer needs text (or skip it explicitly)");
  if (text.length > 4e3) throw new Error("an answer is limited to 4000 characters");
  const found = /* @__PURE__ */ new Set(), saved = proseWithoutSecrets(text, found);
  noteLeftOut(found);
  const answer = { text: saved, skipped: !!input.skip, via: input.via, at: input.at ?? (/* @__PURE__ */ new Date()).toISOString() };
  return { ...draft, questions: draft.questions.map((x) => x.id === id ? { ...x, answer } : x) };
}
function approveDraft(draft, currentSha, by, at) {
  const name = by.trim();
  if (!name || name.length > 128 || /[\r\n]/.test(name)) throw new Error("--reviewed-by must be a 1-128 character name");
  if (draft.status === "approved") throw new Error(`${draft.source} is already approved`);
  if (currentSha !== draft.source_sha256) throw new Error(`${draft.source} changed since it was imported; re-run \`hunch import-hld ${draft.source}\` first`);
  const open = openCount(draft);
  if (open) throw new Error(`${open} question(s) are still unanswered; answer or skip each before approving (\`hunch hld ${draft.source}\`)`);
  return { ...draft, status: "approved", approved: { by: name, at: at ?? (/* @__PURE__ */ new Date()).toISOString(), source_sha256: currentSha } };
}
function grillingProtocol(draft, approval = "draft") {
  const q = nextQuestion(draft);
  const done = draft.questions.length - openCount(draft);
  const head = [
    `HLD draft for ${draft.source} ("${draft.title}"): ${draft.nodes.length} component(s), ${draft.edges.length} connection(s), ${draft.questions.length} question(s), ${done} answered.`,
    "",
    "Protocol (follow exactly):",
    "1. Ask the human ONE question at a time, in your own words but without changing its meaning. Wait for the answer.",
    "2. Never answer a question yourself, and never infer an answer from the code or the document. If the human doesn't know, ask whether to skip it.",
    `3. Record each answer with hunch_hld(action:"answer", file, question_id, answer) \u2014 the human's words, not a summary that adds facts. Use skip:true only when the human says to skip.`,
    "4. When every question is answered, tell the human to approve it in a terminal: hunch hld-approve " + draft.source + ". Approval locks the design; you cannot approve it."
  ];
  if (approval === "approved") return `${draft.source} is approved by ${draft.approved.by} and locked. Nothing to ask.`;
  if (draft.status === "approved") return `${draft.source} claims approval, but its locks do not match (approval unverified). Only a human re-approves it in a terminal: hunch import-hld ${draft.source}, then hunch hld-approve.`;
  if (!q) return `${head.join("\n")}

All questions are answered. Ask the human to review and approve: hunch hld-approve ${draft.source}`;
  return `${head.join("\n")}

Next question (${q.id}, ${q.kind}):
${q.question}`;
}
var HLD_MARKER_PREFIX = "<!-- hunch:generated hld v1";
function mmLabel(s) {
  return s.replace(/"/g, "#quot;").replace(/[\r\n]+/g, " ").slice(0, 120);
}
function mmEdgeLabel(s) {
  return s.replace(/[|"]/g, "'").replace(/[\r\n]+/g, " ").slice(0, 80);
}
function cell(s) {
  return s.replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ").trim() || "\u2014";
}
function renderGraph(nodes, edges) {
  const ids = new Map(nodes.map((n, i) => [n.id, `n${i}`]));
  const lines = ["```mermaid", "flowchart LR"];
  for (const n of nodes) lines.push(`  ${ids.get(n.id)}["${mmLabel(n.label)}"]`);
  for (const e of edges) {
    const a = ids.get(e.from), b = ids.get(e.to);
    if (!a || !b) continue;
    lines.push(e.label ? `  ${a} -->|"${mmEdgeLabel(e.label)}"| ${b}` : `  ${a} --> ${b}`);
  }
  lines.push("```");
  return lines;
}
function inForce(r) {
  return !r.valid_to && !r.superseded_by && r.status !== "superseded" && r.status !== "rejected";
}
function renderHldBody(input) {
  const comps = input.components.filter((c) => c.status === "active").slice().sort((a, b) => a.name.localeCompare(b.name));
  const compIds = new Set(comps.map((c) => c.id));
  const deps = input.edges.filter((e) => e.type === "depends_on" && e.from !== e.to && compIds.has(e.from) && compIds.has(e.to)).map((e) => ({ from: e.from, to: e.to, label: "" })).sort((a, b) => `${a.from}>${a.to}`.localeCompare(`${b.from}>${b.to}`));
  const decisions = input.decisions.filter((d) => d.status === "accepted" && inForce(d)).slice().sort((a, b) => (a.topic ?? a.title).localeCompare(b.topic ?? b.title) || a.id.localeCompare(b.id));
  const sevRank = { blocking: 0, warning: 1, advisory: 2 };
  const constraints = input.constraints.filter((c) => inForce(c)).slice().sort((a, b) => sevRank[a.severity] - sevRank[b.severity] || a.statement.localeCompare(b.statement));
  const state = (d) => input.approval ? input.approval(d) : d.status === "approved" ? "approved" : "draft";
  const approved = input.drafts.filter((d) => state(d) === "approved").slice().sort((a, b) => a.source.localeCompare(b.source));
  const pending = input.drafts.filter((d) => state(d) !== "approved").slice().sort((a, b) => a.source.localeCompare(b.source));
  const out = [`# ${input.title} \u2014 High-Level Design`, ""];
  out.push("> Generated by Hunch from the project's engineering memory. The graph is the source of truth: change a decision, constraint or approved design there and re-run `hunch export-hld`. Hand edits are detected (`hunch export-hld --check`) and never silently overwritten.", "");
  out.push("## 1. Overview", "");
  const goals = approved.flatMap((d) => d.questions.filter((q) => q.kind === "missing-goals" && q.answer && !q.answer.skipped).map((q) => `- **${d.title}:** ${q.answer.text}`));
  if (goals.length) out.push(...goals, "");
  out.push(`- ${comps.length} component(s), ${deps.length} dependency edge(s), ${decisions.length} decision(s) in force, ${constraints.length} constraint(s), ${approved.length} approved design(s).`, "");
  out.push("## 2. Architecture", "");
  if (comps.length) out.push(...renderGraph(comps.map((c) => ({ id: c.id, label: c.name })), deps), "");
  else out.push("_No components indexed yet. Run `hunch index`._", "");
  out.push("## 3. Components", "");
  if (comps.length) {
    out.push("| Component | Responsibility | Paths |", "| --- | --- | --- |");
    for (const c of comps) out.push(`| ${cell(c.name)} | ${cell(c.responsibility)} | ${cell(c.paths.map((p) => `\`${p}\``).join(", "))} |`);
    out.push("");
  } else out.push("_None._", "");
  out.push("## 4. Decisions", "");
  if (decisions.length) {
    for (const d of decisions) {
      out.push(`### ${d.title}${d.topic ? ` (\`${d.topic}\`)` : ""}`, "");
      if (d.decision) out.push(`- **Decision:** ${d.decision.replace(/\s+/g, " ").trim()}`);
      if (d.context) out.push(`- **Why:** ${d.context.replace(/\s+/g, " ").trim()}`);
      for (const r of d.alternatives_rejected) out.push(`- **Rejected:** ${r.replace(/\s+/g, " ").trim()}`);
      out.push(`- **Record:** \`${d.id}\``, "");
    }
  } else out.push("_No decisions in force._", "");
  out.push("## 5. Constraints", "");
  if (constraints.length) {
    out.push("| Severity | Rule | Scope |", "| --- | --- | --- |");
    for (const c of constraints) out.push(`| ${c.severity} | ${cell(c.statement)} | ${cell(c.scope.map((s) => `\`${s}\``).join(", "))} |`);
    out.push("");
  } else out.push("_None._", "");
  out.push("## 6. Approved designs", "");
  if (approved.length) {
    for (const d of approved) {
      out.push(`### ${d.title}`, "", `Source: \`${d.source}\` \xB7 approved by ${d.approved.by} on ${d.approved.at.slice(0, 10)} \xB7 locked`, "");
      if (d.nodes.length) out.push(...renderGraph(d.nodes, d.edges), "");
      const answered = d.questions.filter((q) => q.answer && !q.answer.skipped);
      if (answered.length) {
        out.push("**Clarifications**", "");
        for (const q of answered) out.push(`- _${q.question}_  `, `  ${q.answer.text.replace(/\s+/g, " ").trim()}`);
        out.push("");
      }
    }
  } else out.push("_No approved designs yet. Import one with `hunch import-hld <file>`._", "");
  if (pending.length) {
    out.push("## 7. Designs under review", "");
    for (const d of pending) {
      out.push(state(d) === "unverified" ? `- \`${d.source}\`: approval unverified (no matching lock in \`.hunch/locks.json\`)` : `- \`${d.source}\`: ${openCount(d)} of ${d.questions.length} question(s) open`);
    }
    out.push("");
  }
  return `${out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}
`;
}
function exportTitle(root) {
  try {
    const name = JSON.parse(readFileSync2(join2(root, "package.json"), "utf8")).name;
    if (typeof name === "string" && name.trim() && name.length <= 120 && !/[\r\n]/.test(name)) return name.trim();
  } catch {
  }
  return "Project";
}
function bodyHash(body) {
  return `sha256:${createHash2("sha256").update(body).digest("hex")}`;
}
function renderHld(input) {
  const body = renderHldBody(input);
  return `${HLD_MARKER_PREFIX} ${bodyHash(body)} \u2014 regenerate with \`hunch export-hld\`; do not edit by hand -->
${body}`;
}
function exportState(raw, fresh) {
  if (raw === null) return "absent";
  const existing = raw.replace(/^﻿/, "").replace(/\r\n/g, "\n");
  const nl = existing.indexOf("\n");
  const first = nl < 0 ? existing : existing.slice(0, nl);
  if (!first.startsWith(HLD_MARKER_PREFIX)) return "foreign";
  const recorded = /sha256:[a-f0-9]{64}/.exec(first)?.[0];
  if (!recorded || recorded !== bodyHash(nl < 0 ? "" : existing.slice(nl + 1))) return "edited";
  return existing === fresh ? "fresh" : "stale";
}

export {
  LOCKS_FILE,
  LOCK_KINDS,
  readLocks,
  fileSha,
  lockablePath,
  lockFor,
  isRegistryPath,
  verifyLocks,
  lockDenyReason,
  lockProblemReason,
  setLock,
  removeLock,
  DEFAULT_HLD_EXPORT,
  draftPath,
  isHunchPath,
  canonicalSource,
  readDraft,
  approvalState,
  externalAnswersNote,
  listDrafts,
  writeDraft,
  moveDraftsToOverlay,
  sourceSha,
  reimportBlock,
  importHld,
  nextQuestion,
  openCount,
  answerQuestion,
  approveDraft,
  grillingProtocol,
  HLD_MARKER_PREFIX,
  exportTitle,
  renderHld,
  exportState
};
