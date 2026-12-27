/** Stop-time inference of applied memory without agent claims. A delivered record is
 *  "inferred applied" when a successful edit whose result came back after its delivery
 *  (so the edit's own PreToolUse grounding counts) touched one of its files,
 *  or the last assistant message names its id. Evidence is the host's own transcript; it is
 *  recorded in a side table, never as a claim. */
import { closeSync, fstatSync, openSync, readSync, readdirSync, statSync } from "node:fs";
import { relative, isAbsolute, join } from "node:path";
import { leavesOut, pathMatchesGlob } from "./glob.js";
import { groundingDeliveries, readTaskReport, recordInferredApplications } from "./taskReport.js";
import type { TaskSelectionRecords } from "./taskSelection.js";

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const MAX_TRANSCRIPT_BYTES = 8 * 1024 * 1024;
const MAX_SUBAGENT_BYTES = 2 * 1024 * 1024;
const MAX_SUBAGENT_FILES = 20;

export interface TranscriptFacts { edits: Array<{ at: number; path: string }>; finalText: string }

/** Repo-relative forward-slash path, or null when the file resolves outside the repo. */
function repoRelative(root: string, file: string): string | null {
  const rel = (isAbsolute(file) ? relative(root, file) : file).replace(/\\/g, "/").replace(/^\.\//, "");
  return rel === ".." || rel.startsWith("../") || isAbsolute(rel) || /^[A-Za-z]:/.test(rel) ? null : rel;
}

/** True for a scope that covers the whole repo (`**`, `**\/*`, `*`). */
export function isRepoWideScope(scope: string): boolean {
  return /^(\*\*\/\*|\*\*|\*)$/.test(scope.replace(/\\/g, "/").replace(/^\.\//, ""));
}
/** Exact path, or containment under a directory scope; glob scopes use the glob matcher. */
function editMatches(edited: string, scope: string): boolean {
  const f = scope.replace(/\\/g, "/").replace(/^\.\//, "");
  if (isRepoWideScope(f)) return false; // repo-wide globs say nothing about this record
  if (/[*?[\]{]/.test(f)) return pathMatchesGlob(edited, f);
  return edited === f || edited.startsWith(`${f.replace(/\/$/, "")}/`);
}

/** Successful edits and the last assistant text from a Claude transcript JSONL; absent or unreadable gives nothing.
 *  An edit counts only when its tool_result came back without is_error. */
export function readTail(path: string, cap: number): string | null {
  try {
    const fd = openSync(path, "r");
    try {
      const size = fstatSync(fd).size, start = Math.max(0, size - cap);
      const buf = Buffer.alloc(size - start);
      readSync(fd, buf, 0, buf.length, start);
      return buf.toString("utf8");
    } finally { closeSync(fd); }
  } catch { return null; }
}

export function readTranscriptFacts(root: string, transcriptPath: string | undefined): TranscriptFacts {
  const facts: TranscriptFacts = { edits: [], finalText: "" };
  if (!transcriptPath) return facts;
  const raw = readTail(transcriptPath, MAX_TRANSCRIPT_BYTES);
  if (raw === null) return facts;
  parseTranscript(root, raw, facts, true);
  // Subagent transcripts: edits only (the final text is the parent's).
  try {
    const dir = join(transcriptPath.replace(/\.jsonl$/, ""), "subagents");
    const files = readdirSync(dir).filter(f => f.endsWith(".jsonl")).flatMap(f => { const p = join(dir, f); try { return [{ p, m: statSync(p).mtimeMs }]; } catch { return []; } })
      .sort((x, y) => y.m - x.m).slice(0, MAX_SUBAGENT_FILES);
    for (const f of files) {
      const sub = readTail(f.p, MAX_SUBAGENT_BYTES);
      if (sub !== null) parseTranscript(root, sub, facts, false);
    }
  } catch { /* no subagents dir */ }
  return facts;
}

/** The messages the assistant wrote since the user's last prompt, oldest first, of those that match
 *  `having`. Never the user's words, a tool's output or a subagent's text. */
export function textsOfTurn(transcriptPath: string | undefined, having: RegExp): string[] {
  if (!transcriptPath) return [];
  for (const cap of [512 * 1024, MAX_TRANSCRIPT_BYTES]) {
    const raw = readTail(transcriptPath, cap) ?? "";
    const texts: string[] = [];
    let began = false;
    for (let end = raw.length; end > 0 && !began;) {
      const from = raw.lastIndexOf("\n", end - 1) + 1, line = raw.slice(from, end);
      end = from - 1;
      const users = line.includes('"user"') && !line.includes('"tool_result"');
      if (!users && !(line.includes('"assistant"') && having.test(line))) continue;
      let entry: { type?: string; isMeta?: boolean; isSidechain?: boolean; isCompactSummary?: boolean; message?: { content?: unknown } };
      try { entry = JSON.parse(line); } catch { continue; }
      if (entry.isSidechain) continue;
      // What the host adds itself (a hook's answer, a compaction's summary) starts no turn.
      if (entry.type === "user") { began = !entry.isMeta && !entry.isCompactSummary; continue; }
      if (entry.type !== "assistant" || !Array.isArray(entry.message?.content)) continue;
      const text = (entry.message.content as Array<{ type?: string; text?: unknown }>).filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text as string).join("\n");
      if (having.test(text)) texts.unshift(text);
    }
    if (began || cap === MAX_TRANSCRIPT_BYTES || Buffer.byteLength(raw) < cap) return texts;
  }
  return [];
}

/** Files a Claude session's file tools handled since its last compaction: Claude Code loaded
 *  the rule files matching those. Unreadable or unknown gives none. */
export function filesOpenedByTools(transcriptPath: string): string[] {
  const raw = readTail(transcriptPath, MAX_TRANSCRIPT_BYTES) ?? "";
  const files = new Map<string, string>();
  const done = new Set<string>();
  for (const line of raw.slice(Math.max(0, raw.lastIndexOf('"compact_boundary"'))).split("\n")) {
    if (!line.includes('"file_path"') && !line.includes('"tool_result"')) continue;
    let entry: { type?: string; message?: { content?: unknown } };
    try { entry = JSON.parse(line); } catch { continue; }
    if (!Array.isArray(entry.message?.content)) continue;
    for (const block of entry.message.content as Array<{ type?: string; id?: string; tool_use_id?: string; is_error?: boolean; name?: string; input?: { file_path?: unknown } }>) {
      if (entry.type === "assistant" && block.type === "tool_use" && block.id && /^(?:Read|Edit|MultiEdit|Write)$/.test(block.name ?? "") && typeof block.input?.file_path === "string") files.set(block.id, block.input.file_path);
      else if (entry.type === "user" && block.type === "tool_result" && block.tool_use_id && !block.is_error) done.add(block.tool_use_id);
    }
  }
  return [...new Set([...files].filter(([id]) => done.has(id)).map(([, file]) => file))];
}

function parseTranscript(root: string, raw: string, facts: TranscriptFacts, withText: boolean): void {
  const pending = new Map<string, { at: number; path: string }>();
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    if (!line.includes("tool_use") && !line.includes("tool_result") && !line.includes('"assistant"')) continue;
    let entry: { type?: string; timestamp?: string; message?: { content?: unknown } };
    try { entry = JSON.parse(line); } catch { continue; }
    const content = entry.message?.content;
    if (entry.type === "user" && Array.isArray(content)) {
      // The edit lands when its result comes back: the edit's own PreToolUse grounding is
      // recorded after the tool_use entry but before this result, so time the edit here.
      const resultAt = Date.parse(entry.timestamp ?? "");
      for (const block of content as Array<{ type?: string; tool_use_id?: string; is_error?: boolean }>) {
        if (block.type !== "tool_result" || !block.tool_use_id) continue;
        const edit = pending.get(block.tool_use_id);
        if (!edit) continue;
        pending.delete(block.tool_use_id);
        if (!block.is_error) facts.edits.push(Number.isNaN(resultAt) ? edit : { ...edit, at: resultAt });
      }
      continue;
    }
    if (entry.type !== "assistant" || !Array.isArray(content)) continue;
    const at = Date.parse(entry.timestamp ?? "");
    let text = "";
    for (const block of content as Array<{ type?: string; id?: string; text?: string; name?: string; input?: Record<string, unknown> }>) {
      if (block.type === "text" && typeof block.text === "string") text += `${block.text}\n`;
      else if (block.type === "tool_use" && EDIT_TOOLS.has(block.name ?? "")) {
        const file = block.input?.file_path ?? block.input?.notebook_path;
        const rel = typeof file === "string" ? repoRelative(root, file) : null;
        if (rel && block.id) pending.set(block.id, { at: Number.isNaN(at) ? 0 : at, path: rel });
      }
    }
    if (withText && text.trim()) facts.finalText = text;
  }
}

/** The id appears as a whole token: not glued to [A-Za-z0-9_] on either side. */
function cites(text: string, id: string): boolean {
  const esc = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![A-Za-z0-9_])${esc}(?![A-Za-z0-9_])`).test(text);
}

/** Kinds are plural in delivery snapshots and singular elsewhere, so resolve by id alone. */
function filesOf(recs: TaskSelectionRecords, id: string): readonly string[] | null {
  const c = recs.constraints.find(r => r.id === id); if (c) return c.scope;
  const d = recs.decisions.find(r => r.id === id); if (d) return d.related_files;
  const b = recs.bugs.find(r => r.id === id); if (b) return b.affected_files;
  const f = recs.findings.find(r => r.id === id); if (f) return f.affected_files;
  return null;
}

/** Records one inferred application per delivered record that qualifies; returns how many were written. Never throws. */
export function inferApplications(root: string, taskId: string, recs: TaskSelectionRecords, transcriptPath?: string, finalTextOverride?: string): number {
  try {
    const report = readTaskReport(root, taskId);
    const deliveries = groundingDeliveries(report.deliveries);
    if (!deliveries.length) return 0;
    const facts = readTranscriptFacts(root, transcriptPath);
    if (typeof finalTextOverride === "string" && finalTextOverride.trim()) facts.finalText = finalTextOverride;
    if (!facts.edits.length && !facts.finalText) return 0;
    const found: Array<{ kind: string; record_id: string; content_hash: string; signal: "edit" | "cited" }> = [];
    const seen = new Set<string>();
    for (const delivery of deliveries) {
      const deliveredAt = Date.parse(delivery.at);
      for (const record of delivery.records) {
        if (seen.has(record.record_id)) continue;
        const files = filesOf(recs, record.record_id);
        const edited = files && facts.edits.some(e => e.at >= deliveredAt && files.some(f => editMatches(e.path, f)) && !leavesOut(e.path, files));
        const signal = edited ? "edit" as const : cites(facts.finalText, record.record_id) ? "cited" as const : null;
        if (!signal) continue;
        seen.add(record.record_id);
        found.push({ kind: record.kind, record_id: record.record_id, content_hash: record.content_hash, signal });
      }
    }
    return found.length ? recordInferredApplications(root, taskId, found) : 0;
  } catch { return 0; }
}
