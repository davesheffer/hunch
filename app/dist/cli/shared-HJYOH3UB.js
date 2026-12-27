import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  HLD_MARKER_PREFIX,
  SRC_REF,
  STALE_MARKER,
  approvalState,
  computeWikiDrift,
  evaluatePremises,
  exportState,
  exportTitle,
  frontMatter,
  importedAdrReview,
  isBareDraft,
  isImportedAdrDecision,
  leftLines,
  listDrafts,
  namesGone,
  readDocs,
  readLocks,
  readSpecs,
  rejectedYetTaken,
  renderHld,
  scanDocAnchors,
  withdrawnOnly
} from "./shared-P5LFNQBA.js";
import {
  hookSwitch
} from "./shared-M3QR2L42.js";
import {
  bareTitle,
  footing,
  git,
  gitDirs,
  headOf,
  isDisputed,
  liveSuccessor,
  normalizeEol,
  readStoreArtifact,
  renamesOf,
  resolveDefaultBranch,
  scopeGrowth,
  storeArtifactPath,
  trackedRecords,
  withoutItsCode
} from "./shared-EJMSL5WO.js";
import {
  absentInCommit,
  canReplace,
  commitChanges,
  commitsExist,
  commitsOf,
  currentBranch,
  currentForTopic,
  decisionId,
  earlierPaths,
  elsewhere,
  fileAtRef,
  filesUnder,
  foreignRepoEnv,
  gitCleanPaths,
  isCompleteRepo,
  isGitRepo,
  isHumanConfirmed,
  isLive,
  lastChangeDate,
  lastRemovalOf,
  liveForTopic,
  topicCollisions,
  withoutCaptureLog,
  writeFileAtomic
} from "./shared-RWKPHUUC.js";
import {
  hunchPaths,
  included,
  scopeCovers,
  toPosixTarget
} from "./shared-HPYIBHL7.js";

// src/core/events.ts
import { appendFileSync, closeSync, constants, fstatSync, lstatSync, openSync } from "node:fs";
function appendEvent(paths, event) {
  let fd;
  try {
    const file2 = storeArtifactPath(paths.hunch, "events.log");
    fd = openSync(file2, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW);
    const opened = fstatSync(fd);
    const current = lstatSync(storeArtifactPath(paths.hunch, "events.log"));
    if (!opened.isFile() || opened.nlink !== 1 || opened.dev !== current.dev || opened.ino !== current.ino) return;
    appendFileSync(fd, `${JSON.stringify(event)}
`);
  } catch {
  } finally {
    if (fd !== void 0) {
      try {
        closeSync(fd);
      } catch {
      }
    }
  }
}
function readEvents(paths) {
  let raw;
  try {
    raw = readStoreArtifact(paths.hunch, ["events.log"]) ?? "";
  } catch {
    return [];
  }
  const out = [];
  for (const line of raw.split("\n")) {
    const s = line.trim();
    if (!s) continue;
    try {
      const e = JSON.parse(s);
      if (e && typeof e.at === "string" && typeof e.kind === "string") out.push(e);
    } catch {
    }
  }
  return out;
}

// src/extractors/adrImport.ts
import { createHash } from "node:crypto";
var ADR_DIR_CANDIDATES = [
  "docs/adr",
  "docs/decisions",
  "doc/adr",
  "adr",
  "docs/architecture/decisions"
];
var ADR_FILE_RE = /^(\d{1,5})-([\p{L}\p{N}@][\p{L}\p{M}\p{N}@._-]*)\.md$/iu;
var looksLikeAdr = (file2) => /^(?:adr[-_ ]?)?\d{1,5}[-_. ].*\.md$/i.test(file2) && !ADR_FILE_RE.test(file2);
function isAdrCorpusTemplate(relPath) {
  const base = relPath.split("/").pop() ?? relPath;
  const match = ADR_FILE_RE.exec(base);
  return match !== null && Number(match[1]) === 0 && /^(?:adr[-_.]?)?template(?:[-_.]|$)/i.test(match[2]);
}
var UNDATED_ADR_DATE = "1970-01-01T00:00:00.000Z";
var FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
function frontmatterField(fm, key) {
  const m = new RegExp(`^${key}:[ \\t]*(.+)$`, "mi").exec(fm);
  if (!m) return null;
  return m[1].trim().replace(/^["']|["']$/g, "");
}
function normalizeHeading(value) {
  return value.replace(/\s+\(optional\)\s*$/i, "").replace(/[*_`]/g, "").trim().toLowerCase();
}
function sections(body) {
  const out = /* @__PURE__ */ new Map();
  const lines = body.split(/\r?\n/);
  const headings = [];
  let fence = null;
  for (let line = 0; line < lines.length; line++) {
    const value = lines[line];
    const marker = /^\s*(`{3,}|~{3,})/.exec(value)?.[1];
    if (marker) {
      const char = marker[0];
      if (!fence) fence = { char, length: marker.length };
      else if (fence.char === char && marker.length >= fence.length) fence = null;
      continue;
    }
    if (fence) continue;
    const heading = /^(#{2,6})\s+(.+?)\s*$/.exec(value);
    if (heading) headings.push({ line, level: heading[1].length, title: heading[2] });
  }
  for (let index = 0; index < headings.length; index++) {
    const heading = headings[index];
    let end = lines.length;
    for (let next = index + 1; next < headings.length; next++) {
      if (headings[next].level <= heading.level) {
        end = headings[next].line;
        break;
      }
    }
    out.set(normalizeHeading(heading.title), lines.slice(heading.line + 1, end).join("\n").trim());
  }
  return out;
}
function sectionOf(secs, ...names) {
  for (const n of names) {
    const v = secs.get(normalizeHeading(n));
    if (v) return v;
  }
  return "";
}
function listItems(sectionText) {
  const items = [];
  for (const line of sectionText.split(/\r?\n/)) {
    const m = /^[-*]\s+(.+)$/.exec(line.trim());
    if (m) items.push(stripMdLinks(m[1].trim()));
  }
  return items;
}
function consequenceItems(sectionText) {
  const items = listItems(sectionText);
  if (items.length) return items.map((i) => i.replace(/^(good|bad|neutral),\s*(because\s*)?/i, "").trim()).filter(Boolean);
  const prose = sectionText.trim();
  return prose ? [stripMdLinks(prose)] : [];
}
function alternativeItems(sectionText) {
  const listed = listItems(sectionText);
  if (listed.length) return listed;
  return sectionText.split(/\r?\n\s*\r?\n/).map((paragraph) => stripMdLinks(paragraph).replace(/\s+/g, " ").trim()).filter((paragraph) => paragraph.length > 0 && !/^\[[^\]]+\]:\s*/.test(paragraph));
}
function stripMdLinks(s) {
  return s.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\[([^\]]*)\]\[[^\]]*\]/g, "$1").trim();
}
function adrRefNumbers(text) {
  const out = /* @__PURE__ */ new Set();
  for (const match of text.matchAll(/\bADR[-\s]+0*(\d{1,5})\b/gi)) out.add(Number(match[1]));
  for (const match of text.matchAll(/(?:^|[(/])0*(\d{1,5})-[\p{L}\p{N}@%][\p{L}\p{M}\p{N}@%._-]*\.md\b/giu)) out.add(Number(match[1]));
  const bare = /^\s*0*(\d{1,5})\s*$/.exec(text);
  if (bare) out.add(Number(bare[1]));
  return [...out];
}
function headerField(body, key) {
  const lines = body.split(/\r?\n/);
  const title = lines.findIndex((l) => /^#\s+/.test(l));
  const field = new RegExp(`^\\s*(?:[-*+]\\s+)?[*_]{0,2}${key}[*_]{0,2}\\s*:\\s*[*_]{0,2}\\s*(.+?)\\s*$`, "i");
  for (let i = title + 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^#{1,6}\s/.test(line)) break;
    const m = field.exec(line);
    if (m) return m[1].replace(/[*_]+$/, "").trim() || void 0;
  }
  return void 0;
}
function isoDate(value) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ].*)?$/.exec(value?.trim() ?? "");
  const at = m ? Date.parse(`${m[1]}T00:00:00Z`) : NaN;
  return m && !Number.isNaN(at) && new Date(at).toISOString().startsWith(m[1]) && !Number.isNaN(Date.parse(value)) ? value.trim() : null;
}
function mapStatus(raw) {
  const s = raw.toLowerCase();
  if (/deprecat/.test(s)) return "accepted";
  if (/super[sc]eded/.test(s)) return "superseded";
  if (/reject/.test(s)) return "rejected";
  if (/accept|approv|super[sc]edes/.test(s)) return "accepted";
  return "proposed";
}
function parseAdrMarkdown(text, relPath) {
  text = normalizeEol(text).replace(/^\uFEFF/, "");
  const base = relPath.split("/").pop() ?? relPath;
  const nameMatch = ADR_FILE_RE.exec(base);
  if (!nameMatch) return null;
  const number = Number(nameMatch[1]);
  const slug = nameMatch[2].toLowerCase();
  if (isAdrCorpusTemplate(relPath)) return null;
  const fmMatch = FRONTMATTER_RE.exec(text);
  const fm = fmMatch ? fmMatch[1] : "";
  const body = fmMatch ? text.slice(fmMatch[0].length) : text;
  const titleMatch = /^#\s+(.+?)\s*$/m.exec(body);
  const title = (titleMatch ? titleMatch[1] : slug.replace(/[-_]/g, " ")).replace(/^\d+\.\s*/, "").trim();
  const secs = sections(body);
  const statusSection = sectionOf(secs, "Status");
  const statusRaw = frontmatterField(fm, "status") ?? statusSection.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)[0] ?? headerField(body, "status") ?? "";
  const status = mapStatus(statusRaw);
  const date = isoDate(frontmatterField(fm, "date")) ?? isoDate(headerField(body, "date"));
  const statusText = `${statusRaw}
${statusSection}`;
  const supersededByNumbers = [];
  const supersedesNumbers = [];
  for (const line of statusText.split(/\r?\n/)) {
    if (/super[sc]eded\s+by|deprecated\s+by|replaced\s+by/i.test(line)) supersededByNumbers.push(...adrRefNumbers(line.replace(/.*?(?:by)/i, "")));
    else if (/super[sc]edes|replaces/i.test(line)) supersedesNumbers.push(...adrRefNumbers(line.replace(/.*?(?:super[sc]edes|replaces)/i, "")));
  }
  for (const key of ["superseded-by", "superseded_by"]) {
    const v = frontmatterField(fm, key);
    if (v) supersededByNumbers.push(...adrRefNumbers(v));
  }
  const fmSupersedes = frontmatterField(fm, "supersedes");
  if (fmSupersedes) supersedesNumbers.push(...adrRefNumbers(fmSupersedes));
  const decisionOutcome = sectionOf(secs, "Decision Outcome", "Decision");
  const chosen = /chosen (?:option|alternative|solution)(?:\s+is)?\s*:?\s*(.+)/i.exec(stripMdLinks(decisionOutcome.replace(/\*\*|__/g, "")))?.[1];
  const chosenOption = (chosen && (/^["“'‘`](.+?)["”'’`](?=[\s.,;:)]|$)/.exec(chosen)?.[1] ?? chosen.split(/,|;|\.(?:\s|$)|\s(?:because|since|as|due to)\s/i)[0]))?.trim() || null;
  const alternativesOnly = !sectionOf(secs, "Considered Options") && !!sectionOf(secs, "Alternatives Considered");
  const consideredOptions = alternativeItems(sectionOf(secs, "Considered Options", "Alternatives Considered", "Options"));
  let consequencesText = sectionOf(secs, "Consequences");
  if (!consequencesText) {
    const nested = /###\s+Consequences\s*\r?\n([\s\S]*?)(?=\r?\n###\s|$)/i.exec(decisionOutcome);
    if (nested) consequencesText = nested[1].trim();
  }
  return {
    relPath,
    number,
    slug,
    title,
    statusRaw,
    status,
    date,
    context: stripMdLinks(sectionOf(secs, "Context and Problem Statement", "Context")).trim(),
    decision: stripMdLinks(decisionOutcome.replace(/###\s+Consequences[\s\S]*$/i, "")).trim(),
    consequences: consequenceItems(consequencesText),
    consideredOptions,
    chosenOption,
    alternativesOnly,
    sourceHash: createHash("sha256").update(text).digest("hex"),
    supersedesNumbers: [...new Set(supersedesNumbers)],
    supersededByNumbers: [...new Set(supersededByNumbers)]
  };
}
var plainOption = (s) => stripMdLinks(s).replace(/[*_`"'“”‘’]/g, "").replace(/^\s*(?:(?:option|alternative|solution)\s*)?(?:\d+|[a-z])\s*[.:)\-–—]\s+/i, "").replace(/\s*\((?:chosen|selected|accepted)\)\s*$/i, "").replace(/\s+/g, " ").replace(/[\s.,;:!]+$/, "").trim().toLowerCase();
var tagOf = (s) => /^\s*[*_"'“]*(?:(?:option|alternative|solution)\s*)?(\d+|[a-z])\s*(?:[.:)\-–—]\s|["'”*_]*\s*[.,]?\s*$)/i.exec(stripMdLinks(s))?.[1]?.toLowerCase() ?? "";
var startsWithWord = (long, short) => short.length > 1 && long.startsWith(short) && !/^\w/.test(long.slice(short.length));
function rejectedOptions(p) {
  const all = p.consideredOptions;
  if (!all.length) return [];
  const names = all.map(plainOption), chosen = p.chosenOption ? plainOption(p.chosenOption) : "", tag = p.chosenOption ? tagOf(p.chosenOption) : "";
  const without = (hit) => names.some(hit) ? all.filter((_, i) => !hit(names[i], i)) : null;
  const outcome = plainOption(p.decision.split(/\.\s|\n/)[0] ?? "");
  const only = (hit) => names.filter(hit).length === 1 ? without(hit) : null;
  return (chosen ? without((n) => n === chosen) ?? only((n) => startsWithWord(n, chosen) || startsWithWord(chosen, n)) : null) ?? (tag ? without((_, i) => tagOf(all[i]) === tag) : null) ?? (p.alternativesOnly ? all : null) ?? only((n) => n.length > 1 && ` ${outcome} `.replace(/[^\p{L}\p{N}]+/gu, " ").includes(` ${n.replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `)) ?? nearest(names, chosen, without) ?? without((_, i) => /\((?:chosen|selected|accepted)\)\s*$/i.test(all[i]));
}
function nearest(names, chosen, without) {
  const words = (s) => new Set(s.match(/[\p{L}\p{N}]{2,}/gu) ?? []);
  const want = words(chosen);
  if (!want.size) return null;
  const score = names.map((n) => {
    const w = words(n), both = [...w].filter((x) => want.has(x)).length;
    return both / Math.min(w.size || 1, want.size);
  });
  const best = Math.max(...score), at = score.indexOf(best);
  return best >= 0.6 && score.every((x, i) => i === at || x <= best - 0.3) ? without((_, i) => i === at) : null;
}
function adrDecisionId(relPath) {
  return decisionId(`madr:${relPath}`);
}
var keptOutOfMemory = (text) => ["no", "false"].includes(frontMatter(text)?.get("hunch")?.toLowerCase() ?? "");
function mapAdrCorpus(sources) {
  const warnings = [];
  const parsed = [];
  for (const src of sources) {
    if (!src.text.trim() || src.text.includes("\0")) {
      warnings.push(`${src.relPath}: ${src.text.trim() ? "not a text file" : "empty"} \u2014 skipped`);
      continue;
    }
    if (keptOutOfMemory(src.text)) continue;
    const p = parseAdrMarkdown(src.text, src.relPath);
    if (!p) {
      if (!isAdrCorpusTemplate(src.relPath)) {
        warnings.push(`${src.relPath}: filename does not follow NNNN-slug.md \u2014 skipped`);
      }
      continue;
    }
    parsed.push(p);
  }
  const byNumber = /* @__PURE__ */ new Map();
  const sourceByPath = new Map(sources.map((source) => [source.relPath, source]));
  for (const p of parsed) {
    if (byNumber.has(p.number)) warnings.push(`duplicate ADR number ${p.number}: ${byNumber.get(p.number).relPath} and ${p.relPath} \u2014 cross-links resolve to the first`);
    else byNumber.set(p.number, p);
  }
  for (const p of parsed) {
    for (const n of p.supersedesNumbers) {
      const target = byNumber.get(n);
      if (!target) {
        warnings.push(`${p.relPath}: supersedes ADR ${n}, which is not in the corpus`);
        continue;
      }
      if (!target.supersededByNumbers.includes(p.number)) target.supersededByNumbers.push(p.number);
    }
    for (const n of p.supersededByNumbers) {
      const successor = byNumber.get(n);
      if (!successor) {
        warnings.push(`${p.relPath}: superseded by ADR ${n}, which is not in the corpus`);
        continue;
      }
      if (!successor.supersedesNumbers.includes(p.number)) successor.supersedesNumbers.push(p.number);
    }
  }
  const decisions = parsed.map((p) => {
    const successor = p.supersededByNumbers.map((n) => byNumber.get(n)).find(Boolean) ?? null;
    if (/deprecat/i.test(p.statusRaw) && !successor) {
      warnings.push(`${p.relPath}: deprecated status names no resolvable successor \u2014 kept in force as accepted; raw status remains in provenance evidence, review and record an explicit successor or rejection`);
    }
    const superseded = p.status === "superseded" || !!successor;
    const sourceDate = sourceByPath.get(p.relPath)?.sourceDate || null;
    const sourceRevision = sourceByPath.get(p.relPath)?.sourceRevision || null;
    const effectiveDate = p.date ?? sourceDate ?? UNDATED_ADR_DATE;
    const successorSourceDate = successor ? sourceByPath.get(successor.relPath)?.sourceDate || null : null;
    const validTo = superseded ? successor?.date ?? successorSourceDate ?? p.date ?? sourceDate : null;
    const alternatives = rejectedOptions(p);
    if (!alternatives) warnings.push(`${p.relPath}: it doesn't say which considered option was chosen, so none is recorded as rejected`);
    return {
      id: adrDecisionId(p.relPath),
      title: p.title,
      topic: `adr.${p.slug}`,
      status: superseded ? "superseded" : p.status,
      context: p.context,
      decision: p.decision || p.title,
      consequences: p.consequences,
      alternatives_rejected: alternatives ?? [],
      rejected_tripwires: [],
      related_components: [],
      related_files: [p.relPath],
      supersedes: p.supersedesNumbers.map((n) => byNumber.get(n)).filter(Boolean).map((t) => adrDecisionId(t.relPath))[0] ?? null,
      superseded_by: successor ? adrDecisionId(successor.relPath) : null,
      caused_by_bug: null,
      commit: sourceRevision,
      valid_from: p.date ?? sourceDate ?? void 0,
      valid_to: validTo,
      retired: { symbols: [], deps: [] },
      provenance: {
        source: "imported:madr",
        confidence: 0.75,
        evidence: [
          p.relPath,
          `sha256:${p.sourceHash}`,
          ...sourceRevision ? [`source-commit:${sourceRevision}`] : [],
          `status: ${p.statusRaw || "(none)"}`
        ]
      },
      date: effectiveDate
    };
  });
  const liveByTopic = /* @__PURE__ */ new Map();
  for (const d of decisions) {
    if (d.status === "accepted" && d.topic) {
      const list = liveByTopic.get(d.topic) ?? [];
      list.push(d);
      liveByTopic.set(d.topic, list);
    }
  }
  for (const [topic, list] of liveByTopic) {
    if (list.length < 2) continue;
    list.sort((a, b) => adrNumberOf(a, parsed) - adrNumberOf(b, parsed));
    const winner = list[list.length - 1];
    for (const loser of list.slice(0, -1)) {
      loser.status = "superseded";
      loser.superseded_by = winner.id;
      loser.valid_to = winner.valid_from ?? loser.date;
      warnings.push(`topic ${topic}: two live ADRs \u2014 kept ${winner.id} live, closed ${loser.id}`);
    }
  }
  return { decisions, warnings };
}
function adrNumberOf(d, parsed) {
  const rel = d.related_files[0];
  return parsed.find((p) => p.relPath === rel)?.number ?? 0;
}

// src/integrations/madrExport.ts
var MADR_EXPORT_MARKER = "<!-- hunch:generated madr-export \u2014 regenerated by `hunch export-adr`; edits will be overwritten -->";
function slugify(title) {
  const s = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
  return s || "decision";
}
function statusLine(d, nameOf) {
  if (d.status === "superseded") {
    const successor = d.superseded_by ? nameOf.get(d.superseded_by) : null;
    return successor ? `superseded by [${successor}](${successor})` : "superseded";
  }
  return d.status;
}
function renderMadr(d, nameOf) {
  const lines = [];
  lines.push("---");
  lines.push(`status: ${statusLine(d, nameOf)}`);
  const date = (d.valid_from ?? d.date).slice(0, 10);
  lines.push(`date: ${date}`);
  lines.push("---");
  lines.push("");
  lines.push(MADR_EXPORT_MARKER);
  lines.push("");
  lines.push(`# ${d.title}`);
  if (d.context) {
    lines.push("");
    lines.push("## Context and Problem Statement");
    lines.push("");
    lines.push(d.context);
  }
  if (d.alternatives_rejected.length) {
    lines.push("");
    lines.push("## Considered Options");
    lines.push("");
    lines.push(`- ${d.title}`);
    for (const alt of d.alternatives_rejected) lines.push(`- ${alt}`);
  }
  lines.push("");
  lines.push("## Decision Outcome");
  lines.push("");
  if (d.alternatives_rejected.length) {
    lines.push(`Chosen option: "${d.title}", because of the following.`);
    if (d.decision) {
      lines.push("");
      lines.push(d.decision);
    }
  } else {
    lines.push(d.decision || d.title);
  }
  if (d.supersedes && nameOf.get(d.supersedes)) {
    lines.push("");
    lines.push(`Supersedes [${nameOf.get(d.supersedes)}](${nameOf.get(d.supersedes)}).`);
  }
  if (d.consequences.length) {
    lines.push("");
    lines.push("### Consequences");
    lines.push("");
    for (const c of d.consequences) lines.push(`- ${c}`);
  }
  lines.push("");
  lines.push(`<!-- source: ${d.id}${d.commit ? ` @ ${d.commit}` : ""} -->`);
  lines.push("");
  return lines.join("\n");
}
function exportMadrCorpus(decisions, dirForAnnotation) {
  const sorted = [...decisions].sort((a, b) => {
    const ka = `${a.valid_from ?? a.valid_to ?? a.date} ${a.valid_to ? 0 : 1} ${a.id}`;
    const kb = `${b.valid_from ?? b.valid_to ?? b.date} ${b.valid_to ? 0 : 1} ${b.id}`;
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  const nameOf = /* @__PURE__ */ new Map();
  const taken = /* @__PURE__ */ new Set();
  sorted.forEach((d, i) => {
    let slug = slugify(d.title);
    while (taken.has(slug)) slug = `${slug}-${d.id.slice(4, 10)}`;
    taken.add(slug);
    nameOf.set(d.id, `${String(i + 1).padStart(4, "0")}-${slug}.md`);
  });
  const files = sorted.map((d) => ({
    name: nameOf.get(d.id),
    text: renderMadr(d, nameOf),
    decisionId: d.id
  }));
  return {
    files,
    backstageAnnotation: `backstage.io/adr-location: ${dirForAnnotation}`
  };
}
function isRegenerableMadr(existingText) {
  return existingText.includes(MADR_EXPORT_MARKER);
}

// src/integrations/madrManifest.ts
import { createHash as createHash2 } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
var sha16 = (s) => createHash2("sha256").update(s).digest("hex").slice(0, 16);
function madrManifestPath(root) {
  return join(hunchPaths(root).hunch, "madr-manifest.json");
}
function readMadrManifest(root) {
  try {
    const raw = JSON.parse(readFileSync(madrManifestPath(root), "utf8"));
    if (!raw || raw.version !== 1 || typeof raw.dir !== "string" || !raw.files || typeof raw.files !== "object") return null;
    raw.files = Object.fromEntries(
      Object.entries(raw.files).filter(
        ([, f]) => f && typeof f === "object" && typeof f.decision === "string" && typeof f.hash === "string"
      )
    );
    return raw;
  } catch {
    return null;
  }
}
function writeMadrManifest(root, manifest) {
  writeFileAtomic(madrManifestPath(root), JSON.stringify(manifest, null, 2) + "\n");
}
var madrContentHash = (text) => sha16(text);
function buildMadrManifest(dir, entries, generatedAt) {
  const files = {};
  for (const e of entries) {
    files[e.name] = {
      decision: e.decisionId,
      hash: madrContentHash(e.text),
      bytes: sha16(e.text),
      generated: generatedAt
    };
  }
  return { version: 1, dir: toPosixTarget(dir), files };
}
function computeMadrDrift(publicDecisions, root) {
  const manifest = readMadrManifest(root);
  if (!manifest) return [];
  const findings = [];
  const { files } = exportMadrCorpus(publicDecisions, manifest.dir);
  const currentByDecision = new Map(files.map((f) => [f.decisionId, f]));
  const liveIds = new Set(publicDecisions.map((d) => d.id));
  for (const [name, entry] of Object.entries(manifest.files)) {
    const rel = `${manifest.dir}/${name}`;
    const abs = join(root, manifest.dir, name);
    if (!liveIds.has(entry.decision)) {
      findings.push({
        kind: "madr-orphan",
        id: rel,
        detail: `generated ADR has no decision in the public graph (${entry.decision} is gone or moved to the overlay) \u2014 delete it, or re-run \`hunch export-adr\``
      });
      continue;
    }
    if (!existsSync(abs)) {
      findings.push({
        kind: "madr-stale",
        id: rel,
        detail: `generated ADR for ${entry.decision} is missing from ${manifest.dir}/ \u2014 regenerate with \`hunch export-adr\``
      });
      continue;
    }
    let onDisk;
    try {
      onDisk = readFileSync(abs, "utf8");
    } catch {
      continue;
    }
    if (sha16(onDisk) !== entry.bytes && isRegenerableMadr(onDisk)) {
      findings.push({
        kind: "madr-edited",
        id: rel,
        detail: `generated ADR was hand-edited \u2014 \`hunch export-adr\` will overwrite it. Move the change into decision ${entry.decision} (\`/capture\`), or drop the hunch:generated marker to adopt the file`
      });
    }
    const current = currentByDecision.get(entry.decision);
    if (current && madrContentHash(current.text) !== entry.hash) {
      findings.push({
        kind: "madr-stale",
        id: rel,
        detail: `decision ${entry.decision} changed since export \u2014 regenerate with \`hunch export-adr\``
      });
    }
  }
  const manifested = new Set(Object.values(manifest.files).map((f) => f.decision));
  const missing = publicDecisions.filter((d) => !manifested.has(d.id));
  if (missing.length) {
    findings.push({
      kind: "madr-stale",
      id: manifest.dir,
      detail: `${missing.length} public decision(s) have no ADR in ${manifest.dir}/ (e.g. ${missing[0].id}) \u2014 regenerate with \`hunch export-adr\``
    });
  }
  return findings;
}
function refreshMadrCorpus(publicDecisions, root, now) {
  const manifest = readMadrManifest(root);
  if (!manifest) return null;
  const { files } = exportMadrCorpus(publicDecisions, manifest.dir);
  const outDir = join(root, manifest.dir);
  if (!existsSync(outDir)) return null;
  const skippedEdited = [];
  const kept = [];
  const preserved = /* @__PURE__ */ new Map();
  let written = 0;
  const knownBytes = new Set(Object.values(manifest.files).map((entry) => entry.bytes));
  for (const f of files) {
    const abs = join(outDir, f.name);
    const prior = manifest.files[f.name];
    if (existsSync(abs)) {
      let onDisk;
      try {
        onDisk = readFileSync(abs, "utf8");
      } catch {
        continue;
      }
      if (!isRegenerableMadr(onDisk)) continue;
      if (onDisk === f.text) {
        kept.push(f);
        continue;
      }
      const bytes = sha16(onDisk);
      const edited = prior ? bytes !== prior.bytes : !knownBytes.has(bytes);
      if (edited) {
        skippedEdited.push(f.name);
        if (prior) preserved.set(f.name, prior);
        continue;
      }
    }
    writeFileAtomic(abs, f.text);
    kept.push(f);
    written++;
  }
  let removed = 0;
  const produced = new Set(files.map((f) => f.name));
  for (const name of Object.keys(manifest.files)) {
    if (produced.has(name)) continue;
    const abs = join(outDir, name);
    if (!existsSync(abs)) continue;
    try {
      const onDisk = readFileSync(abs, "utf8");
      if (!isRegenerableMadr(onDisk)) continue;
      if (!knownBytes.has(sha16(onDisk))) {
        skippedEdited.push(name);
        preserved.set(name, manifest.files[name]);
        continue;
      }
      rmSync(abs);
      removed++;
    } catch {
    }
  }
  const next = buildMadrManifest(manifest.dir, kept, now);
  for (const [name, entry] of preserved) next.files[name] = entry;
  writeMadrManifest(root, next);
  return { dir: manifest.dir, written, removed, skippedEdited };
}

// src/integrations/generatedExports.ts
import { execFileSync } from "node:child_process";
import { readFileSync as readFileSync2 } from "node:fs";
import { join as join2 } from "node:path";
var renderPublicHld = (store, root) => renderHld({
  title: exportTitle(root),
  approval: (d) => approvalState(root, d),
  components: store.json.loadAll("components"),
  edges: store.json.loadAll("edges"),
  decisions: store.json.loadAll("decisions"),
  constraints: store.json.loadAll("constraints"),
  drafts: listDrafts(root)
});
function refreshExportsAfterMove(store, root) {
  const changed = [], kept = [];
  const adr = refreshMadrCorpus(store.json.loadAll("decisions"), root, (/* @__PURE__ */ new Date()).toISOString());
  if (adr && (adr.written || adr.removed)) changed.push(`${adr.dir}/`);
  if (adr) kept.push(...adr.skippedEdited.map((name) => `${adr.dir}/${name}`));
  const hld = refreshHlds(store, root);
  return { changed: [...changed, ...hld.changed], kept: [...kept, ...hld.kept] };
}
function exportedHlds(store, root) {
  let files = [];
  try {
    files = execFileSync("git", ["-C", root, "-c", "grep.fullName=false", "grep", "--no-color", "--untracked", "-lzF", "-e", HLD_MARKER_PREFIX, "--", ":(exclude).hunch"], {
      encoding: "utf8",
      env: foreignRepoEnv(process.env),
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 64 * 1024 * 1024
    }).split("\0").filter(Boolean);
  } catch {
  }
  if (!files.length) return [];
  const fresh = renderPublicHld(store, root);
  return files.flatMap((file2) => {
    try {
      return [{ file: file2, fresh, state: exportState(readFileSync2(join2(root, file2), "utf8"), fresh) }];
    } catch {
      return [];
    }
  });
}
function refreshHlds(store, root) {
  const changed = [], kept = [], locked = new Set(readLocks(root).locks.map((l) => l.path));
  for (const { file: file2, state, fresh } of exportedHlds(store, root)) {
    if (state === "edited" || state === "stale" && locked.has(file2)) kept.push(file2);
    if (state !== "stale" || locked.has(file2)) continue;
    writeFileAtomic(join2(root, file2), fresh);
    changed.push(file2);
  }
  return { changed, kept };
}

// src/extractors/moves.ts
import { execFileSync as execFileSync2 } from "node:child_process";
import { copyFileSync, existsSync as existsSync2, mkdtempSync, readFileSync as readFileSync3, rmSync as rmSync2, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join as join3 } from "node:path";
function indexGit(args, root, env = process.env) {
  try {
    return execFileSync2("git", args, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 1e4, maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return "";
  }
}
function pairs(raw) {
  const f = raw.split("\0"), out = [];
  for (let i = 0; i + 2 < f.length; i += 3) out.push({ before: f[i + 1], after: f[i + 2] });
  return out;
}
var RENAMES = ["-M", "--diff-filter=R", "--name-status", "-z"];
var commitMoves = (sha, root) => ({ renames: renamesOf(commitChanges(sha, root)), before: `${sha}^`, after: sha });
var stagedMoves = (root) => ({ renames: pairs(indexGit(["diff", "--cached", ...RENAMES, "--no-ext-diff", "HEAD"], root)), before: "HEAD", after: null });
function movedWhole({ before, after }, root) {
  return (from, to) => filesUnder(from, after, root)?.length === 0 && !!filesUnder(to, before, root)?.every((f) => f.startsWith(`${from}/`));
}
function under({ before, after }, root) {
  const known = /* @__PURE__ */ new Map();
  return (folder, when) => {
    const key = `${when} ${folder}`;
    if (!known.has(key)) known.set(key, filesUnder(folder, when === "before" ? before : after, root));
    return known.get(key);
  };
}
function namedButGone(store, root) {
  const there = /* @__PURE__ */ new Map(), out = /* @__PURE__ */ new Set();
  const look = (entries) => {
    for (const e of entries) {
      const at = footing(e);
      if (!at || at.startsWith("private:")) continue;
      if (!there.has(at)) there.set(at, existsSync2(join3(root, at)));
      if (!there.get(at)) out.add(e);
    }
  };
  for (const d of store.allRecs("decisions")) if (d.status !== "superseded" && d.status !== "rejected") {
    look(d.related_files);
    for (const t of d.rejected_tripwires) look(t.scope);
  }
  for (const c of store.allRecs("constraints")) if (c.status !== "retired") look(c.scope);
  for (const b of store.allRecs("bugs")) look(b.affected_files);
  for (const f of store.allRecs("findings")) if (f.triage !== "resolved" && f.triage !== "stale") look(f.affected_files);
  return out;
}
var MAX_GONE = 1e3;
function lastRemovals(gone, root) {
  const at = new Map(gone.slice(0, MAX_GONE).map((e) => [e, footing(e)]));
  if (!at.size) return /* @__PURE__ */ new Map();
  const file2 = join3(root, ".hunch-cache", "gone.json"), head = headOf(root).sha;
  let known = { head: "", at: {} };
  try {
    const raw = JSON.parse(readFileSync3(file2, "utf8"));
    if (typeof raw.head === "string" && raw.at && typeof raw.at === "object") known = raw;
  } catch {
  }
  const wanted = [...new Set(at.values())];
  if (known.head !== head || wanted.some((p) => known.at[p] === void 0)) {
    const on = !!known.head && (known.head === head || git(["merge-base", known.head, "HEAD"], root).trim() === known.head);
    const found = on ? { ...known.at } : {};
    const look = (places, range) => {
      const left = new Set(places);
      if (!left.size) return;
      const log = git(["log", "--diff-filter=D", "--no-renames", "--name-only", "-z", "--format=%x01%H", range, "--", ...places.map((p) => `:(top,literal)${p}`)], root);
      for (const row of log.split("").slice(1)) {
        if (!left.size) break;
        const [sha = "", ...files] = row.split(/[\0\n]+/).filter(Boolean);
        for (const p of left) if (files.some((f) => f === p || f.startsWith(`${p}/`))) {
          found[p] = sha;
          left.delete(p);
        }
      }
    };
    if (on && known.head !== head) look(Object.keys(known.at), `${known.head}..HEAD`);
    const unknown = wanted.filter((p) => found[p] === void 0);
    for (const p of unknown) found[p] = "";
    look(unknown, "HEAD");
    known = { head, at: Object.fromEntries(Object.entries(found).slice(-2 * MAX_GONE)) };
    try {
      withoutCaptureLog(() => writeFileAtomic(file2, JSON.stringify(known)));
    } catch {
    }
  }
  return new Map([...at].flatMap(([e, p]) => known.at[p] ? [[e, known.at[p]]] : []));
}
function rulesWithoutFiles(store, root) {
  const doubtful = store.recs("constraints").filter((c) => c.status !== "retired" && c.scope.length && !included(c.scope).some((g) => !footing(g) || existsSync2(join3(root, g))));
  if (!doubtful.length) return [];
  const files = git(["ls-files", "-z", "--cached", "--others", "--exclude-standard"], root).split("\0").filter((f) => f && existsSync2(join3(root, f)));
  const empty = doubtful.filter((c) => !files.some((f) => scopeCovers(f, c.scope)));
  if (!empty.length) return [];
  const had = lastRemovals([...new Set(empty.flatMap((c) => included(c.scope)))].filter((g) => !existsSync2(join3(root, footing(g)))), root);
  return empty.filter((c) => c.scope.some((g) => had.has(g))).map((c) => c.id);
}
var MAX_LOOKED = 50;
var YEAR_S = 365 * 86400;
var settledAt = (c) => Math.floor(Math.max(0, ...[c.valid_from, c.provenance.last_verified].map((d) => Date.parse(d ?? "") || 0)) / 1e3);
function rulesLeftBehind(store, root) {
  const folderOf = (e) => e.startsWith("!") ? "" : footing(e);
  const rules = store.recs("constraints").filter((c) => c.status !== "retired" && c.scope.some((e) => folderOf(e) && existsSync2(join3(root, folderOf(e))) && !statSync(join3(root, folderOf(e)), { throwIfNoEntry: false })?.isFile()));
  const head = headOf(root).sha;
  if (!rules.length || !head) return [];
  const file2 = join3(root, ".hunch-cache", "left-scopes.json");
  const key = JSON.stringify(rules.map((c) => [c.id, c.scope, settledAt(c)]));
  let old = null;
  try {
    const raw = JSON.parse(readFileSync3(file2, "utf8"));
    if (raw.rules === key && Array.isArray(raw.found)) old = raw;
  } catch {
  }
  let found = old?.found ?? [];
  if (old?.head !== head) {
    const on = !!old && git(["merge-base", old.head, "HEAD"], root).trim() === old.head;
    if (!on) found = [];
    const since = Math.max(Math.floor(Date.now() / 1e3) - YEAR_S, Math.min(...rules.map(settledAt)));
    const places = [...new Set(rules.flatMap((c) => c.scope.map(folderOf)).filter(Boolean))];
    const log = git(["log", `-n${MAX_LOOKED}`, `--since=${since}`, "--diff-filter=D", "--no-renames", "--format=%H %ct", on ? `${old.head}..HEAD` : "HEAD", "--", ...places.map((p) => `:(top,literal)${p}`)], root);
    const news = log.split("\n").filter(Boolean).map((row) => {
      const [sha = "", at = ""] = row.split(" ");
      return { sha, at: Number(at) };
    });
    found = [...news, ...found].filter(({ sha, at }) => leftIn(rules, sha, at, root).length).slice(0, MAX_LOOKED);
    try {
      withoutCaptureLog(() => writeFileAtomic(file2, JSON.stringify({ head, rules: key, found })));
    } catch {
    }
  }
  const seen = /* @__PURE__ */ new Set();
  return found.flatMap(({ sha, at }) => leftIn(rules, sha, at, root)).filter((l) => !seen.has(l.id) && !!seen.add(l.id));
}
function leftIn(rules, sha, at, root) {
  const moves = commitMoves(sha, root);
  const renames = moves.renames.filter((r) => existsSync2(join3(root, r.after)));
  if (!renames.length) return [];
  const whole = movedWhole(moves, root), files = under(moves, root);
  return rules.flatMap((c) => {
    const settled = settledAt(c);
    if (settled > at) return [];
    const growth = scopeGrowth(c.scope, renames, whole, files);
    return growth && growth.add?.length !== 0 && (settled || wasThere(c, sha, root)) ? [{ sha, id: c.id, growth }] : [];
  });
}
var wasThere = (c, sha, root) => !!git(["ls-tree", "--name-only", `${sha}^`, "--", `.hunch/constraints/${c.id}.json`], root).trim();
function followMoves(store, root, repair) {
  let moved = 0;
  for (let round = 0; round < 3; round++) {
    const bySha = /* @__PURE__ */ new Map();
    for (const [entry, sha] of lastRemovals([...namedButGone(store, root)], root)) bySha.set(sha, (bySha.get(sha) ?? /* @__PURE__ */ new Set()).add(entry));
    let now = 0;
    for (const [sha, only] of bySha) now += repair(sha, only, /* @__PURE__ */ new Set());
    if (!now) break;
    moved += now;
  }
  const grow = /* @__PURE__ */ new Map();
  for (const { sha, id, growth } of rulesLeftBehind(store, root)) if (growth.add) grow.set(sha, (grow.get(sha) ?? /* @__PURE__ */ new Set()).add(id));
  for (const [sha, ids] of grow) moved += repair(sha, new Set(store.recs("constraints").filter((c) => ids.has(c.id)).flatMap((c) => c.scope)), ids);
  return moved;
}
var MAX_ASKED = 200;
var MAX_FOLLOWED = 3;
function renamesFor(store, root, targets) {
  const gone = namedButGone(store, root);
  if (!gone.size) return [];
  const dirs = gitDirs(root);
  if (!dirs) return [];
  const stat = statSync(join3(dirs.own, "index"), { throwIfNoEntry: false });
  const head = headOf(root).sha, index = stat ? `${stat.mtimeMs}:${stat.size}` : "";
  if (!head) return [];
  const file2 = join3(root, ".hunch-cache", "renames.json");
  let old = {};
  try {
    old = JSON.parse(readFileSync3(file2, "utf8"));
  } catch {
  }
  const same = old.head === head && old.index === index && Array.isArray(old.work);
  const now = {
    head,
    index,
    work: same ? old.work : pairs(git(["diff", ...RENAMES, "--relative", "--no-ext-diff", "HEAD"], root)),
    fresh: same ? old.fresh ?? {} : {},
    committed: old.head === head ? old.committed ?? {} : {}
  };
  let news = !same;
  const ask = targets.filter((t) => now.fresh[t] === void 0 && now.committed[t] === void 0 && !now.work.some((r) => r.after === t) && existsSync2(join3(root, t))).slice(0, MAX_ASKED);
  if (ask.length) {
    news = true;
    const tracked = new Set(git(["--literal-pathspecs", "ls-files", "-z", "--", ...ask], root).split("\0"));
    const untracked = ask.filter((t) => !tracked.has(t));
    const before = untracked.length ? beforePlainMove(untracked, dirs.own, root) : [];
    for (const t of untracked) now.fresh[t] = before.filter((r) => r.after === t).map((r) => r.before);
    let left = MAX_FOLLOWED;
    const near = (t) => [...gone].some((g) => basename(g) === basename(t) || dirname(g) === dirname(t));
    for (const t of ask) if (tracked.has(t)) now.committed[t] = near(t) && left-- > 0 ? earlierPaths(t, root) : [];
  }
  if (news) try {
    withoutCaptureLog(() => writeFileAtomic(file2, JSON.stringify(now)));
  } catch {
  }
  return [...now.work, ...targets.flatMap((t) => [...now.fresh[t] ?? [], ...now.committed[t] ?? []].map((before) => ({ before, after: t })))];
}
function beforePlainMove(targets, gitDir, root) {
  const dir = mkdtempSync(join3(tmpdir(), "hunch-index-"));
  try {
    const env = { ...foreignRepoEnv(process.env), GIT_INDEX_FILE: join3(dir, "index") };
    copyFileSync(join3(gitDir, "index"), env.GIT_INDEX_FILE);
    indexGit(["--literal-pathspecs", "add", "-N", "--", ...targets], root, env);
    return pairs(indexGit(["diff", ...RENAMES, "--relative", "--no-ext-diff", "HEAD"], root, env));
  } catch {
    return [];
  } finally {
    rmSync2(dir, { recursive: true, force: true });
  }
}

// src/core/drift.ts
import { existsSync as existsSync4 } from "node:fs";
import { dirname as dirname3, isAbsolute, join as join5, relative, resolve, sep } from "node:path";

// src/integrations/adrFollow.ts
import { existsSync as existsSync3, readFileSync as readFileSync4, readdirSync } from "node:fs";
import { join as join4, posix } from "node:path";
var evidence = (d, prefix) => d.provenance.evidence.find((e) => e.startsWith(prefix)) ?? "";
var says = (d) => JSON.stringify([bareTitle(d.title), d.context, d.decision, d.consequences, d.alternatives_rejected]);
function adrChanges(store, root) {
  const out = [], git2 = isGitRepo(root);
  const onMain = () => {
    const main = git2 ? resolveDefaultBranch(root) : null;
    return !main || currentBranch(root) === main.name;
  };
  const homes = ["public", "private"].map((home) => ({ home, records: store.recsInHome("decisions", home).filter(isImportedAdrDecision) }));
  const known = new Set(homes.flatMap((h) => h.records.map((d) => d.id)));
  for (const { home, records } of homes) {
    if (!records.length || home === "private" && !onMain()) continue;
    const byRel = new Map(records.map((d) => [d.provenance.evidence[0] ?? "", d]).filter(([rel, d]) => ADR_FILE_RE.test(posix.basename(rel)) && adrDecisionId(rel) === d.id));
    for (const dir of new Set([...byRel.keys()].map((rel) => posix.dirname(rel)))) {
      if (!existsSync3(join4(root, dir))) continue;
      const files = readdirSync(join4(root, dir)).filter((f) => ADR_FILE_RE.test(f) && !isAdrCorpusTemplate(f)).sort().map((f) => posix.join(dir, f));
      const sources = files.map((relPath) => ({ relPath, text: readFileSync4(join4(root, relPath), "utf8") }));
      const hash = new Map(sources.map((s) => [s.relPath, `sha256:${parseAdrMarkdown(s.text, s.relPath)?.sourceHash ?? ""}`]));
      const moved = files.filter((rel) => byRel.has(rel) && hash.get(rel) !== evidence(byRel.get(rel), "sha256:"));
      const fresh = sources.filter((s) => !known.has(adrDecisionId(s.relPath)) && s.text.trim() && !isRegenerableMadr(s.text) && !keptOutOfMemory(s.text)).map((s) => s.relPath);
      if (!moved.length && !fresh.length) continue;
      const settled = git2 ? gitCleanPaths(root, [...moved, ...fresh]) : /* @__PURE__ */ new Set([...moved, ...fresh]);
      const added = fresh.filter((rel) => settled.has(rel));
      if (added.length) out.push({ rel: dir, home, next: null, text: `${added.length === 1 ? `${posix.basename(added[0])} is` : `${added.length} documents (${posix.basename(added[0])}, \u2026) are`} not in the memory, while others of this folder are` });
      const mapped = new Map(moved.length ? mapAdrCorpus(sources).decisions.map((d) => [d.id, d]) : []);
      for (const rel of moved) {
        const had = byRel.get(rel), now = mapped.get(had.id);
        if (!now || !settled.has(rel) || home === "private" && git2 && !isLater(rel, evidence(had, "sha256:"), root)) continue;
        const status = evidence(now, "status: "), sameText = says(now) === says(had), newStatus = status.toLowerCase() !== evidence(had, "status: ").toLowerCase();
        if (newStatus && now.status !== had.status) out.push(change(store, root, git2, rel, home, had, now, sameText));
        else if (!sameText || newStatus) out.push({ rel, home, next: null, text: `it changed since it was imported as ${had.id}` });
      }
    }
  }
  return out;
}
function change(store, root, git2, rel, home, had, now, sameText) {
  const text = `it says "${evidence(now, "status: ").slice("status: ".length)}" now, and the memory has ${had.id} as ${had.status}`;
  if (isHumanConfirmed(had.provenance.source) || importedAdrReview(had)?.disposition === "approve") return { rel, home, next: null, text: `${text}, signed by a person` };
  const next = now.superseded_by && store.decisionInStore(now.superseded_by, home === "private") ? now.superseded_by : null;
  const closed = now.status === "superseded" || now.status === "rejected";
  const day = (git2 ? lastChangeDate(rel, root) : "") || (/* @__PURE__ */ new Date()).toISOString();
  const live = now.status === "accepted" && had.topic && liveForTopic(store.recs("decisions").filter((d) => d.id !== had.id), had.topic).length;
  return { rel, home, text, next: {
    ...had,
    status: now.status,
    superseded_by: next,
    ...live ? { topic: null } : {},
    valid_to: !closed ? null : now.superseded_by && now.valid_to ? now.valid_to : day,
    provenance: { ...had.provenance, evidence: had.provenance.evidence.map((e) => e.startsWith("status: ") ? evidence(now, "status: ") : sameText && e.startsWith("sha256:") ? evidence(now, "sha256:") : e) }
  } };
}
function isLater(rel, imported, root) {
  return commitsOf(rel, 50, root).some((sha) => `sha256:${parseAdrMarkdown(fileAtRef(sha, rel, root) ?? "", rel)?.sourceHash ?? ""}` === imported);
}
function followAdrs(store, root) {
  const did = [], homes = /* @__PURE__ */ new Set();
  if (store.workingPrivately) return { did, homes };
  for (const { rel, home, next } of adrChanges(store, root)) {
    if (!next) continue;
    if (home === "private") store.putPrivate("decisions", next);
    else store.json.put("decisions", next);
    homes.add(home);
    did.push(`Took over from ${rel}: ${next.id} is ${next.status} now`);
  }
  return { did, homes };
}

// src/core/drift.ts
var DRIFT_KINDS = ["dead-ref", "rule-covers-nothing", "rule-files-moved", "supersede", "doc-stale", "anchor-stale", "doc-anchor-stale", "doc-anchor-dangling", "doc-names-replaced", "doc-names-withdrawn", "doc-left-behind", "spec-file-moved", "doc-fence-unclosed", "wiki-stale", "finding-stale", "premise-stale", "commit-unresolvable", "madr-stale", "madr-edited", "madr-orphan", "adr-changed", "hld-stale", "rejected-taken"];
var EARLY_MS = 14 * 864e5;
var goneOf = (all) => new Map([...all.filter((d) => d.superseded_by), ...withdrawnOnly(all)].map((d) => [d.id, d]));
function followsGone(doc, gone, byId, all) {
  return (gone.size ? namesGone(doc, gone) : []).flatMap(({ line, id }) => {
    const d = gone.get(id), current = liveSuccessor(d, byId, all)?.decision;
    if (!current && !d.superseded_by) return [{ kind: "doc-names-withdrawn", id: doc.rel, detail: `line ${line}: follows ${id}, which was withdrawn, and nothing replaces it` }];
    return current ? [{ kind: "doc-names-replaced", id: doc.rel, detail: `line ${line}: follows ${id}, which was replaced by ${current.id} \u2014 "${current.title}"` }] : [];
  });
}
function docsLeftBehind(decisions, root, changed) {
  const touched = new Set(changed), byId = new Map(decisions.map((d) => [d.id, d]));
  const gone = new Map([...goneOf(decisions)].filter(([id]) => touched.has(`.hunch/decisions/${id}.json`)));
  return gone.size ? readDocs(root).flatMap((doc) => followsGone(doc, gone, byId, decisions)) : [];
}
function computeDrift(store, root, deps = {}) {
  const { recordsOnly = false } = deps;
  const findings = [];
  const decisions = store.told();
  const byId = new Map(decisions.map((d) => [d.id, d]));
  const liveFiles = new Set(decisions.filter(isLive).flatMap((d) => (d.related_files ?? []).map(toPosixTarget)));
  const liveDirs = [...liveFiles].filter((f) => f.endsWith("/"));
  const governedByLiveDecision = (file2) => {
    const p = toPosixTarget(file2);
    return liveFiles.has(p) || liveDirs.some((dir) => p.startsWith(dir));
  };
  const premiseEnv = { now: (/* @__PURE__ */ new Date()).toISOString(), exists: (p) => existsSync4(join5(root, p)) };
  let commitResolvable = recordsOnly ? () => true : deps.commitResolvable;
  if (!commitResolvable) {
    const inRepo = isGitRepo(root);
    const shas = inRepo ? [...new Set(decisions.map((d) => d.commit).filter((c) => !!c))] : [];
    let resolvable = inRepo ? commitsExist(shas, root) : null;
    if (resolvable && shas.some((sha) => !resolvable.has(sha)) && !isCompleteRepo(root)) resolvable = null;
    commitResolvable = (sha) => !inRepo || resolvable === null || resolvable.has(sha);
  }
  const outside = new Set(recordsOnly ? [] : [...store.recsInHome("decisions", "private"), ...store.recsInHome("findings", "private")].map((r) => r.id));
  const early = /* @__PURE__ */ new Set(), known = /* @__PURE__ */ new Map();
  const isEarly = (id, at, file2) => {
    if (!outside.has(id) || !(Date.now() - Date.parse(at) < EARLY_MS)) return false;
    if (file2 !== null) {
      if (!known.has(file2)) known.set(file2, !isGitRepo(root) || !!lastRemovalOf(file2, root));
      if (known.get(file2)) return false;
    }
    early.add(id);
    return true;
  };
  const exported = readMadrManifest(root)?.dir;
  const renumbered = (file2) => !!exported && file2.startsWith(`${exported}/`) && ADR_FILE_RE.test(file2.slice(exported.length + 1));
  const gone = recordsOnly ? /* @__PURE__ */ new Set() : absentInCommit(decisions.filter((d) => d.commit && !isBareDraft(d)).flatMap((d) => d.related_files.filter((f) => f && !f.includes("*") && !existsSync4(join5(root, f))).map((file2) => ({ commit: d.commit, file: file2 }))), root);
  const adrift = recordsOnly || deps.commitResolvable ? [] : decisions.filter((d) => d.commit && !outside.has(d.id) && !commitResolvable(d.commit));
  const tracked = trackedRecords(root, adrift.map((d) => d.id)), missing = new Set(withoutItsCode(adrift, root).map((d) => d.id));
  const merged = new Set(adrift.filter((d) => d.related_files.length && tracked.has(d.id) && !missing.has(d.id)).map((d) => d.id));
  for (const d of decisions) {
    const inForce = d.status !== "superseded" && !d.superseded_by && !elsewhere(d);
    const lost = !!d.commit && !commitResolvable(d.commit);
    if (inForce && !(lost && isEarly(d.id, d.date, null))) {
      for (const f of isBareDraft(d) ? [] : d.related_files ?? []) {
        if (!f || f.includes("*") || renumbered(f)) continue;
        if (!referenceExists(store, root, "decisions", d.id, f) && !gone.has(`${d.commit}:${f}`) && !isEarly(d.id, d.date, f)) {
          findings.push({ kind: "dead-ref", id: d.id, detail: `references missing file "${f}"`, path: f });
        }
      }
      if (lost && d.status !== "rejected" && !merged.has(d.id)) {
        findings.push({
          kind: "commit-unresolvable",
          id: d.id,
          detail: `commit ${d.commit} no longer resolves in this repository \u2014 provenance may need manual repair`
        });
      }
    }
    if (d.supersedes && canReplace(d, d.supersedes, (id) => byId.get(id))) {
      const target = byId.get(d.supersedes);
      if (!target) {
        findings.push({ kind: "supersede", id: d.id, detail: `supersedes "${d.supersedes}", which does not exist` });
      } else if (isDisputed(target) && isDisputed(d)) {
      } else if (target.status !== "superseded" || target.superseded_by !== d.id) {
        findings.push({
          kind: "supersede",
          id: d.id,
          detail: `supersedes "${d.supersedes}", but it is still in force (status=${target.status}, superseded_by=${target.superseded_by ?? "null"})`
        });
      }
    }
    if (d.topic && (d.status === "superseded" || d.superseded_by)) {
      const current = currentForTopic(decisions, d.topic);
      if (current && current.id !== d.id) {
        for (const f of d.related_files ?? []) {
          if (!f || f.includes("*") || governedByLiveDecision(f)) continue;
          if (!referenceExists(store, root, "decisions", d.id, f)) continue;
          findings.push({
            kind: "anchor-stale",
            id: d.id,
            detail: `"${f}" is anchored to superseded decision ${d.id} (topic "${d.topic}"); the current decision is ${current.id} \u2014 "${current.title}". Reconcile the file with the current decision.`
          });
        }
      }
    }
    if (isLive(d) && d.premises?.length) {
      for (const v of evaluatePremises(d, premiseEnv)) {
        if (!v.holds) {
          findings.push({ kind: "premise-stale", id: d.id, detail: `premise "${v.claim}" no longer holds \u2014 ${v.reason}. Re-attest, supersede, or retire; authority unchanged until a human decides.` });
        }
      }
    }
  }
  const noLonger = goneOf(decisions), docs = recordsOnly ? [] : readDocs(root);
  for (const [file2, all] of recordsOnly ? [] : readSpecs(root, docs).passages) for (const p of all) {
    if (p.was) findings.push({ kind: "spec-file-moved", id: p.rel, detail: `line ${p.line}: ${p.was} is now ${file2}` });
  }
  for (const l of docs.length ? leftLines(root, decisions, docs) : []) findings.push({ kind: "doc-left-behind", id: l.rel, detail: `line ${l.line}: written for ${l.old}, which ${l.now}` });
  for (const doc of docs) {
    const { text } = doc;
    if (!text.startsWith("<!-- hunch:wiki ") && STALE_MARKER.test(text.slice(0, 1500))) {
      const existing = (text.match(SRC_REF) ?? []).find((r) => existsSync4(join5(root, r)));
      if (existing) {
        findings.push({ kind: "doc-stale", id: doc.rel, detail: `marked proposed/not-implemented but references shipped code (${existing})` });
      }
    }
    findings.push(...followsGone(doc, noLonger, byId, decisions));
    const scan = scanDocAnchors(text);
    if (scan.unclosedFence) {
      const { line, hidden } = scan.unclosedFence;
      findings.push({ kind: "doc-fence-unclosed", id: doc.rel, detail: `fence opened at line ${line} never closes; ${hidden} marker(s) below it are hidden` });
    }
    for (const a of scan.anchors) {
      if (!a.pin) continue;
      const pinned = byId.get(a.pin);
      if (!pinned) {
        findings.push({ kind: "doc-anchor-dangling", id: doc.rel, detail: `line ${a.line}: pinned to ${a.pin} (topic "${a.topic}"), which does not exist` });
        continue;
      }
      const current = currentForTopic(decisions, a.topic) ?? liveSuccessor(pinned, byId, decisions)?.decision;
      if ((pinned.status === "superseded" || pinned.superseded_by) && current && current.id !== a.pin) {
        findings.push({
          kind: "doc-anchor-stale",
          id: doc.rel,
          detail: `line ${a.line}: prose pinned to superseded ${a.pin} (topic "${a.topic}"); the current decision is ${current.id} \u2014 "${current.title}". Reconcile the prose with it, then re-pin.`
        });
      } else if (!current && noLonger.has(a.pin) && !pinned.superseded_by) {
        findings.push({ kind: "doc-names-withdrawn", id: doc.rel, detail: `line ${a.line}: pinned to ${a.pin} (topic "${a.topic}"), which was withdrawn, and nothing replaces it` });
      }
    }
  }
  if (!recordsOnly) findings.push(...computeWikiDrift(store, root));
  if (!recordsOnly) findings.push(...computeMadrDrift(store.json.loadAll("decisions"), root));
  if (!recordsOnly) findings.push(...adrChanges(store, root).map((c) => ({ kind: "adr-changed", id: c.rel, detail: c.text })));
  if (!recordsOnly && !store.graphMissing()) for (const { file: file2, state } of exportedHlds(store, root)) {
    if (state === "stale") findings.push({ kind: "hld-stale", id: file2, detail: "written before the memory last changed" });
  }
  for (const { taken, of, option } of rejectedYetTaken(decisions.filter((d) => isLive(d) && !isBareDraft(d) && !elsewhere(d)))) {
    findings.push({ kind: "rejected-taken", id: taken.id, detail: `"${taken.title}" takes what ${of.id} "${of.title}" turned down (${option.replace(/\s+/g, " ").slice(0, 80)}), and both are current` });
  }
  const bare = new Set(recordsOnly ? [] : rulesWithoutFiles(store, root));
  for (const id of bare) {
    const c = store.getRec("constraints", id);
    findings.push({ kind: "rule-covers-nothing", id, detail: `"${c.statement.replace(/\s+/g, " ").slice(0, 120)}" covers no file any more (${c.scope.slice(0, 3).join(", ")}${c.scope.length > 3 ? ", \u2026" : ""})` });
  }
  if (!recordsOnly) for (const { sha, id, growth } of rulesLeftBehind(store, root)) {
    if (bare.has(id)) continue;
    const c = store.getRec("constraints", id);
    findings.push({ kind: "rule-files-moved", id, detail: `"${c.statement.replace(/\s+/g, " ").slice(0, 120)}": ${growth.moved} of ${growth.of} files moved out of ${growth.from.slice(0, 2).join(", ")} in ${sha.slice(0, 7)}, to ${growth.places.slice(0, 3).map((p) => p || "the top folder").join(", ")}${growth.places.length > 3 ? ", \u2026" : ""}` });
  }
  for (const f of store.recs("findings")) {
    if (f.triage === "resolved" || f.triage === "stale") continue;
    for (const file2 of f.affected_files) {
      if (!file2 || file2.includes("*")) continue;
      if (!referenceExists(store, root, "findings", f.id, file2) && !isEarly(f.id, f.observed_at, file2)) {
        findings.push({ kind: "finding-stale", id: f.id, detail: `live finding "${f.title}" references missing file "${file2}" \u2014 re-verify${f.method ? ` (${f.method})` : ""} and re-record, or mark it stale`, path: file2 });
      }
    }
    if (f.violates_constraint) {
      const con = store.getRec("constraints", f.violates_constraint);
      if (!con) {
        findings.push({ kind: "finding-stale", id: f.id, detail: `live finding "${f.title}" claims to violate ${f.violates_constraint}, which does not exist \u2014 link the real rule or record it (hunch_record_correction)` });
      } else if (con.status === "retired") {
        findings.push({ kind: "finding-stale", id: f.id, detail: `live finding "${f.title}" violates ${f.violates_constraint}, but that constraint is RETIRED \u2014 resolve the finding or re-link it` });
      }
    }
  }
  return { findings, early: [...early] };
}
function referenceExists(store, root, kind, id, ref) {
  const prefix = "private:";
  if (!ref.startsWith(prefix)) return existsSync4(join5(root, ref));
  const privatePath = ref.slice(prefix.length);
  if (!privatePath || isAbsolute(privatePath) || !store.privateDir || !store.getPrivateRec(kind, id)) return false;
  const privateRoot = dirname3(store.privateDir);
  const candidate = resolve(privateRoot, privatePath);
  const rel = relative(privateRoot, candidate);
  if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return false;
  return existsSync4(candidate);
}

// src/core/leftovers.ts
import { spawn } from "node:child_process";
import { createHash as createHash3 } from "node:crypto";
import { existsSync as existsSync5, mkdirSync, readFileSync as readFileSync5, rmSync as rmSync3, statSync as statSync2, writeFileSync } from "node:fs";
import { join as join6 } from "node:path";

// src/core/detachedNode.ts
var HOST = 'require("node:child_process").spawnSync(process.execPath, process.argv.slice(1), { stdio: "ignore", windowsHide: true });';
function detachedNodeArgs(args, platform = process.platform) {
  return platform === "win32" ? ["-e", HOST, "--", ...args] : [...args];
}

// src/core/leftovers.ts
var collisionText = (topic, both) => `"${topic}" has ${both.length} current decisions: ${both.map((d) => `"${bareTitle(d.title)}" (${d.id})`).join(" or ")}`;
var FOLLOWS = /* @__PURE__ */ new Set(["anchor-stale", "doc-anchor-stale", "doc-names-replaced", "doc-names-withdrawn", "doc-left-behind"]);
var DAY_MS = 20 * 36e5;
var CLAIM_MS = 10 * 6e4;
var LATELY_MS = 7 * 864e5;
var TELL = 3;
var file = (root) => join6(root, ".hunch-cache", "daily-check.json");
var claim = (root) => join6(root, ".hunch-cache", "daily-check.claim");
function read(root) {
  try {
    const c = JSON.parse(readFileSync5(file(root), "utf8"));
    return {
      at: typeof c.at === "number" ? c.at : 0,
      left: Array.isArray(c.left) ? c.left.filter((l) => typeof l?.key === "string" && typeof l.text === "string") : [],
      told: Array.isArray(c.told) ? c.told.filter((k) => typeof k === "string") : []
    };
  } catch {
    return { at: 0, left: [], told: [] };
  }
}
function write(root, checked) {
  mkdirSync(join6(root, ".hunch-cache"), { recursive: true });
  writeFileAtomic(file(root), JSON.stringify(checked) + "\n");
}
function findLeftovers(store, root, since = 0) {
  const decisions = store.told();
  const recent = new Set(decisions.filter((d) => Date.parse(d.date) >= since).map((d) => d.id));
  const lately = (text) => !since || (text.match(/\bdec_\w+/g) ?? []).some((id) => recent.has(id));
  const out = computeDrift(store, root).findings.filter((f) => FOLLOWS.has(f.kind)).map((f) => `${f.id}: ${f.detail}`).filter(lately);
  const asked = /* @__PURE__ */ new Set();
  for (const [topic, both] of topicCollisions(decisions)) {
    if (!since || both.some((d) => Date.parse(d.date) >= since)) {
      out.push(collisionText(topic, both));
      asked.add(collisionText(topic, both));
    }
  }
  return [...new Set(out)].map((text) => ({ key: createHash3("sha256").update(text).digest("hex").slice(0, 12), text, ...asked.has(text) ? { asked: true } : {} }));
}
function runDailyCheck(store, root, now = Date.now()) {
  try {
    const left = findLeftovers(store, root, process.env.CLAUDE_CODE_REMOTE ? now - LATELY_MS : 0);
    write(root, { at: now, left, told: read(root).told.filter((k) => left.some((l) => l.key === k)) });
  } finally {
    rmSync3(claim(root), { force: true });
  }
}
function leftoverNote(root, now = Date.now()) {
  if (hookSwitch("daily_check", root).value !== true) return "";
  const checked = read(root);
  if (now - checked.at > DAY_MS || checked.at > now) start(root, now);
  const fresh = checked.left.filter((l) => !checked.told.includes(l.key));
  if (!fresh.length) return "";
  write(root, { ...checked, told: [...checked.told, ...fresh.map((l) => l.key)] });
  return [
    "Hunch's daily check found text or files here that still follow a decision that was replaced or withdrawn:",
    ...fresh.slice(0, TELL).map((l) => `- ${l.text}`),
    ...fresh.length > TELL ? [`- and ${fresh.length - TELL} more (\`hunch sync\`)`] : [],
    "Do the user's request first. At the end tell them this in one sentence and offer to fix it; change nothing for it before they say yes."
  ].join("\n");
}
function start(root, now) {
  const entry = process.argv[1];
  if (!entry || process.env.CI) return;
  try {
    mkdirSync(join6(root, ".hunch-cache"), { recursive: true });
    if (existsSync5(claim(root))) {
      if (now - statSync2(claim(root)).mtimeMs < CLAIM_MS) return;
      rmSync3(claim(root), { force: true });
    }
    writeFileSync(claim(root), String(process.pid), { flag: "wx" });
    const child = spawn(process.execPath, detachedNodeArgs([...process.execArgv, entry, "daily-check"]), { cwd: root, detached: true, stdio: "ignore", windowsHide: true });
    child.once("error", () => rmSync3(claim(root), { force: true }));
    child.unref();
  } catch {
  }
}

export {
  appendEvent,
  readEvents,
  detachedNodeArgs,
  ADR_DIR_CANDIDATES,
  ADR_FILE_RE,
  looksLikeAdr,
  mapAdrCorpus,
  exportMadrCorpus,
  isRegenerableMadr,
  followAdrs,
  writeMadrManifest,
  buildMadrManifest,
  refreshMadrCorpus,
  renderPublicHld,
  refreshExportsAfterMove,
  refreshHlds,
  commitMoves,
  stagedMoves,
  movedWhole,
  under,
  rulesWithoutFiles,
  followMoves,
  renamesFor,
  DRIFT_KINDS,
  docsLeftBehind,
  computeDrift,
  collisionText,
  findLeftovers,
  runDailyCheck,
  leftoverNote
};
