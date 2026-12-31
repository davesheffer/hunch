import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  frontMatter
} from "./shared-OWIFZUAA.js";
import {
  normalizeEol
} from "./shared-5SGODUDD.js";
import {
  decisionId
} from "./shared-XYNG3PFX.js";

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
var looksLikeAdr = (file) => /^(?:adr[-_ ]?)?\d{1,5}[-_. ].*\.md$/i.test(file) && !ADR_FILE_RE.test(file);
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

export {
  ADR_DIR_CANDIDATES,
  ADR_FILE_RE,
  looksLikeAdr,
  isAdrCorpusTemplate,
  parseAdrMarkdown,
  adrDecisionId,
  keptOutOfMemory,
  mapAdrCorpus
};
