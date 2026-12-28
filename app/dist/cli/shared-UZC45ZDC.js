import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  STRUCTURE_FILE_SYMBOLS,
  isStateKind,
  listUnread,
  renderStateLine,
  withGraphNote
} from "./shared-W2V2XMCD.js";
import {
  replacedNote,
  standing
} from "./shared-PK2O4M3T.js";

// src/core/format.ts
function formatSearchHit(hit, record, isPrivate = false) {
  const mark = isPrivate ? " (private)" : "";
  if (isStateKind(hit.kind) && record) {
    return `\u2022 ${renderStateLine(hit.kind, record)}
    ${hit.ref}${mark}`;
  }
  return `\u2022 [${hit.kind}${decisionStatusTag(hit.kind, record)}] ${hit.ref}${mark} \u2014 ${hit.title}
    ${hit.snippet}`;
}
function ruleStateTag(c) {
  if (c.status !== "retired" && replacedNote(c)) return `${c.status === "draft" ? " \xB7 draft, not in force" : ""} \xB7${replacedNote(c).replace(/[()]/g, "")}`;
  return c.status === "draft" ? " \xB7 draft, not in force" : c.status === "retired" ? " \xB7 retired" : c.challenge ? " \xB7 challenged" : "";
}
function decisionStatusTag(kind, record) {
  if (kind === "constraints" && record) return ruleStateTag(record);
  if (kind !== "decisions" || !record) return "";
  const { title, status, superseded_by, valid_to } = record;
  const now = standing({ status: status ?? "accepted", superseded_by: superseded_by ?? null, title: title ?? "" });
  if (now !== "accepted") return ` \xB7 ${now}`;
  return valid_to ? ` \xB7 closed ${valid_to.slice(0, 10)}` : "";
}
var ANSWER_CHARS = 7500;
function fitting(lines, budget) {
  let used = 0;
  let shown = 0;
  while (shown < lines.length && (used += lines[shown].length + 1) <= budget) shown++;
  return shown;
}
function fitLines(lines, narrow, budget = ANSWER_CHARS) {
  const shown = fitting(lines, budget);
  return shown === lines.length ? lines.join("\n") : [...lines.slice(0, shown), `\u2026(+${lines.length - shown} more; ${narrow})`].join("\n");
}
function formatStructure(v, graphMissing = null) {
  const NL = "\n";
  if (graphMissing && v.kind !== "none") return withGraphNote(graphMissing, formatStructure(v));
  if (v.kind === "none") {
    if (graphMissing) return `\u26A0 ${graphMissing}`;
    if (v.unread?.length) return v.realFile ? `"${v.target}" is not indexed (${v.unread[0].language} isn't supported yet), so its symbols and callers are unknown: read the file. hunch_why still has its recorded decisions and rules.` : `${v.target}/ is not indexed: ${listUnread(v.unread)}, not supported yet. Search it as usual; hunch_why still has its recorded decisions and rules.`;
    if (v.realFile) return `"${v.target}" is a real file, but the index holds no symbols for it \u2014 nothing to outline. Run hunch index if the repo changed, or hunch_why for its recorded decisions and invariants.`;
    if (v.elsewhere) return `"${v.target}" is indexed but not in this working tree: it is on another branch or was deleted. Run hunch index to refresh the index.`;
    return `Nothing indexed matches "${v.target}" \u2014 not a known file, directory, or symbol. Run hunch index if the repo changed, or hunch_query for fuzzy search.`;
  }
  if (v.kind === "repo") {
    const gap = v.unread?.length ? `Not in this map, because Hunch can't read them yet: ${listUnread(v.unread)}. Search those as usual.` : "";
    const out2 = [gap ? `# Repo structure (the indexed part)${NL}${gap}` : `# Repo structure (from the graph \u2014 no grep needed)`];
    if (v.components.length) {
      out2.push(`${NL}## Components`);
      out2.push(fitLines(v.components.map((c) => `- ${c.name}: ${c.responsibility} (${c.paths.join(", ").slice(0, 400)})`), "ask for a folder", ANSWER_CHARS * 0.6));
    }
    if (!v.components.length && !v.dirs.length) {
      if (!gap) out2.push(`${NL}Nothing indexed yet \u2014 no components and no symbols in the graph. Run hunch index to build it.`);
      return out2.join(NL);
    }
    out2.push(`${NL}## Directories (by symbol count)`);
    for (const d of v.dirs.slice(0, 20)) out2.push(`- ${d.dir} \u2014 ${d.files} file(s), ${d.symbols} symbol(s)`);
    if (v.dirs.length > 20) out2.push(`  \u2026(+${v.dirs.length - 20} more)`);
    return out2.join(NL);
  }
  if (v.kind === "dir") {
    const line = (f) => `- ${f.file}: ${f.symbols.map((s) => `${s.name}${s.fan_in ? ` (fan-in ${s.fan_in})` : ""}`).join(", ")}${f.count > STRUCTURE_FILE_SYMBOLS ? ` \u2026(+${f.count - STRUCTURE_FILE_SYMBOLS})` : ""}`;
    const unread = v.unread?.length ? [`Not indexed here: ${listUnread(v.unread)}.`] : [];
    if (v.files.length === v.total.files) {
      const all = [`# ${v.dir}/ \u2014 ${v.files.length} indexed file(s)`, ...v.files.map(line), ...unread].join(NL);
      if (all.length <= ANSWER_CHARS) return all;
    }
    const out2 = [`# ${v.dir}/ \u2014 ${v.total.files} indexed file(s), ${v.total.symbols} symbol(s): too many to list, so this is a summary`];
    if (v.subdirs.length) {
      out2.push(`${NL}## Subfolders (ask for one to see inside it)`);
      out2.push(fitLines(v.subdirs.map((d) => `- ${d.dir} \u2014 ${d.files} file(s), ${d.symbols} symbol(s)`), "smaller ones, by name", ANSWER_CHARS * 0.45));
    }
    const busiest = [...v.files].sort((x, y) => y.fan_in - x.fan_in || y.count - x.count).map(line);
    const shown = busiest.slice(0, fitting(busiest, ANSWER_CHARS - out2.join(NL).length));
    out2.push(`${NL}## Most connected files (${shown.length} of ${v.total.files})`, ...shown);
    out2.push(...unread);
    return out2.join(NL);
  }
  if (v.kind === "file") {
    const rows = v.symbols.map((sy) => `- ${sy.name} [${sy.kind}] loc ${sy.loc}, fan-in ${sy.fan_in}, fan-out ${sy.fan_out}${sy.callers.length ? `${NL}    called by: ${sy.callers.join("; ")}` : ""}`);
    return [`# ${v.file} \u2014 outline (${v.symbols.length} symbol(s))`, fitLines(rows, "most used shown first; ask for one by name")].join(NL);
  }
  const out = [`# "${v.matches[0]?.name}" \u2014 ${v.matches.length} definition site(s)`];
  for (const m of v.matches) {
    out.push(`- ${m.name} [${m.kind}] @ ${m.file} (fan-in ${m.fan_in}, fan-out ${m.fan_out})`);
    if (m.callers.length) out.push(`    called by: ${m.callers.join("; ")}`);
    if (m.callees.length) out.push(`    reaches:   ${m.callees.join("; ")}`);
  }
  return out.join(NL);
}

export {
  formatSearchHit,
  ruleStateTag,
  ANSWER_CHARS,
  fitLines,
  formatStructure
};
