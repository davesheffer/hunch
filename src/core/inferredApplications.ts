/** Stop-time inference of applied memory without agent claims. A delivered record is
 *  "inferred applied" when a successful edit whose result came back after its delivery
 *  (so the edit's own PreToolUse grounding counts) touched one of its files,
 *  or the last assistant message names its id. Evidence is the host's own transcript; it is
 *  recorded in a side table, never as a claim. */
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { relative, isAbsolute } from "node:path";
import { pathMatchesGlob } from "./glob.js";
import { readTaskReport, recordInferredApplications } from "./taskReport.js";
import type { TaskSelectionRecords } from "./taskSelection.js";

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const MAX_TRANSCRIPT_BYTES = 8 * 1024 * 1024;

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
export function readTranscriptFacts(root: string, transcriptPath: string | undefined): TranscriptFacts {
  const facts: TranscriptFacts = { edits: [], finalText: "" };
  if (!transcriptPath) return facts;
  let raw = "";
  try {
    const fd = openSync(transcriptPath, "r");
    try {
      const size = fstatSync(fd).size, start = Math.max(0, size - MAX_TRANSCRIPT_BYTES);
      const buf = Buffer.alloc(size - start);
      readSync(fd, buf, 0, buf.length, start);
      raw = buf.toString("utf8");
    } finally { closeSync(fd); }
  } catch { return facts; }
  const pending = new Map<string, { at: number; path: string }>();
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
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
    if (text.trim()) facts.finalText = text;
  }
  return facts;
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
export function inferApplications(root: string, taskId: string, recs: TaskSelectionRecords, transcriptPath?: string): number {
  try {
    const report = readTaskReport(root, taskId);
    if (!report.deliveries.length) return 0;
    const facts = readTranscriptFacts(root, transcriptPath);
    if (!facts.edits.length && !facts.finalText) return 0;
    const found: Array<{ kind: string; record_id: string; content_hash: string; signal: "edit" | "cited" }> = [];
    const seen = new Set<string>();
    for (const delivery of report.deliveries) {
      const deliveredAt = Date.parse(delivery.at);
      for (const record of delivery.records) {
        if (seen.has(record.record_id)) continue;
        const files = filesOf(recs, record.record_id);
        const edited = files && facts.edits.some(e => e.at >= deliveredAt && files.some(f => editMatches(e.path, f)));
        const signal = edited ? "edit" as const : facts.finalText.includes(record.record_id) ? "cited" as const : null;
        if (!signal) continue;
        seen.add(record.record_id);
        found.push({ kind: record.kind, record_id: record.record_id, content_hash: record.content_hash, signal });
      }
    }
    return found.length ? recordInferredApplications(root, taskId, found) : 0;
  } catch { return 0; }
}
