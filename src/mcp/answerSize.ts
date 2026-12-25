/** Every lookup answers in a size an assistant can afford. Most tools cap their own lists; this is
 *  the net under them, for the project, folder or change that is larger than anyone thought of. */
import { ANSWER_CHARS } from "../core/format.js";
import { withGraphNote } from "../core/graphStatus.js";

/** How to get at the rest, per lookup. A tool that isn't named here is never cut: its answer is a
 *  card to show as it is, data for a program, or has a budget of its own. */
const NARROW: Readonly<Record<string, string>> = {
  hunch_query: "use more specific words",
  hunch_runbook: "use more specific words",
  hunch_why: "ask for one record by its id",
  hunch_current_decision: "ask for one record by its id: hunch_why(<id>)",
  hunch_timeline: "ask for the next page, or for one record by its id",
  hunch_bug_lineage: "use more specific words, or hunch_why(<id>) for one bug",
  hunch_check_constraints: "ask for one file, or hunch_why(<id>) for one rule",
  hunch_get_dependents: "ask for one symbol",
  hunch_blast_radius: "ask for one file or symbol",
  hunch_path: "ask for a nearer end",
  hunch_structure: "ask for a folder, file or symbol inside it",
  hunch_findings: "ask for one file or folder, or a smaller limit",
  hunch_workspaces: "`hunch workspaces` prints all of it",
  hunch_escalations: "settle some of these first, or `hunch escalations` prints all of it",
  hunch_compare: "compare fewer candidates",
  hunch_merge_verdict: "`hunch check` prints the whole report",
  hunch_pr_impact: "check a smaller change, or `hunch impact` prints all of it",
  hunch_conformance: "`hunch conform` prints all of it",
};

/** Lookups that answer from the code graph and would read as "nothing depends on it" without one. */
const FROM_GRAPH = new Set(["hunch_blast_radius", "hunch_get_dependents", "hunch_path", "hunch_pr_impact", "hunch_merge_verdict"]);

interface TextResult { content?: Array<{ type: string; text?: string }>; structuredContent?: unknown }

export function fitAnswer<T>(name: string, result: T, graphMissing: () => string | null): T {
  const { content, structuredContent } = (result ?? {}) as TextResult;
  const first = content?.[0];
  if (structuredContent !== undefined || first?.type !== "text" || typeof first.text !== "string") return result;
  let text = first.text;
  // The verdict itself stays the first line.
  if (FROM_GRAPH.has(name)) {
    const missing = graphMissing();
    if (missing) text = name === "hunch_merge_verdict" ? `${text}\n\n⚠ ${missing}` : withGraphNote(missing, text);
  }
  const narrow = NARROW[name];
  if (narrow && text.length > ANSWER_CHARS) {
    const end = text.lastIndexOf("\n", ANSWER_CHARS);
    const kept = text.slice(0, end > ANSWER_CHARS / 2 ? end : ANSWER_CHARS).trimEnd();
    const left = text.slice(kept.length).split("\n").filter((line) => line.trim()).length;
    text = `${kept}\n\n…(cut here: ${left} more line(s) of ${text.length} characters in all; ${narrow})`;
  }
  return text === first.text ? result : { ...result, content: [{ ...first, text }, ...content!.slice(1)] };
}
