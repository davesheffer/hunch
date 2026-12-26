/** The paths in a tool call, as the repository has them, whatever folder of it the caller works in. */
import { callerPath, folderInRoot, takenAs, textFromFolder, type CallerFolder, type CallerPath, type SaidAs } from "../core/callerPath.js";
import { relative } from "node:path";
import { askedNested } from "../core/nestedProject.js";
import { realpathNorm, toPosixTarget } from "../core/paths.js";

/** The lookups that a nested project's own memory answers as well, and the field that says what they are about. */
const LOOKUPS: Record<string, string> = { hunch_why: "target", hunch_context: "target", hunch_blast_radius: "target", hunch_structure: "target", hunch_check_constraints: "scope", hunch_findings: "scope" };
type Answer = { content?: Array<{ type: string; text?: string }>; isError?: boolean };

/** `answer`, and after it what the memory of a submodule or nested repository says when the question is about a path in it. */
export function withNested(name: string, whereOf: (args: unknown) => CallerFolder | null, answer: (...args: unknown[]) => Promise<unknown>): (...args: unknown[]) => Promise<unknown> {
  const field = LOOKUPS[name];
  if (!field) return answer;
  return async (...args) => {
    const first = await answer(...args) as Answer;
    try {
      const where = whereOf(args[0]);
      const asked = where && !first.isError && callerArgs(args[0], where).args as Record<string, unknown>, said = asked && asked[field];
      if (typeof said !== "string") return first;
      const found = (field === "scope" ? said.split(/[,\r\n]/) : [said]).map((p) => askedNested(where!.root, p.trim())).filter((f) => !!f), dir = found[0]?.dir;
      if (!dir || !first.content || /^\s*[[{]/.test(first.content[0]?.text ?? "")) return first;
      // The task stays the one of the project the caller works in.
      const { title: _title, task_id: _task, ...rest } = asked as Record<string, unknown>;
      const own = await answer({ ...rest, [field]: found.filter((f) => f.dir === dir).map((f) => f.path).join(","), cwd: dir }, ...args.slice(1)) as Answer;
      return own.isError || !own.content ? first : { ...first, content: [...first.content, { type: "text", text: `${toPosixTarget(relative(realpathNorm(where!.root), dir))} has its own memory. Paths below are from that folder.` }, ...own.content] };
    } catch { return first; }
  };
}

/** Fields that only ever hold paths, and those that hold a symbol, a topic or a task just as well. */
const PATHS = new Set(["scope", "scope_hint_file", "related_files", "affected_files", "files", "file"]);
const MAYBE = new Set(["target", "symbol", "from", "to", "symptom_or_symbol"]);

export function callerArgs<T>(args: T, where: CallerFolder): { args: T; note: string } {
  if (!args || typeof args !== "object" || !folderInRoot(where)) return { args, note: "" };
  const found: CallerPath[] = [], view = String((args as { view?: unknown }).view ?? "");
  const one = (said: string, as: SaidAs): string => { const f = callerPath(said, where, as); found.push(f); return f.path; };
  const place = (value: unknown, key: string, inner: boolean): unknown => {
    if (typeof value === "string") {
      if (PATHS.has(key)) return key === "scope" ? value.split(/([,\r\n]\s*)/).map((p, i) => (i % 2 ? p : one(p, "scope"))).join("") : one(value, "file");
      if (!MAYBE.has(key) || inner) return value;
      return /\s/.test(value.trim()) ? textFromFolder(value, where) : key === "target" && view === "current" ? value : one(value, "any");
    }
    if (Array.isArray(value)) return PATHS.has(key) && value.every((v) => typeof v === "string") ? value.map((v) => one(v, "file")) : value;
    // decision, finding and thinking keep their files one level down.
    return value && typeof value === "object" && !inner ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, place(v, k, true)])) : value;
  };
  const placed = Object.fromEntries(Object.entries(args).map(([k, v]) => [k, place(v, k, false)])) as T;
  return { args: placed, note: takenAs(found) };
}
