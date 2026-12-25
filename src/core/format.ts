/** Render an AssembledContext as a compact, agent-ready brief: invariants first
 *  (what must not break), then the why, blast radius, and bug history — each with
 *  provenance so the agent can weight it. Shared by the CLI and the MCP tool. */
import { listUnread } from "../extractors/unread.js";
import type { AssembledContext, SearchHit, StructureView } from "../store/hunchStore.js";
import { buildDeliveryEnvelope, type DeliveryOptions } from "./delivery.js";
import type { Constraint } from "./types.js";
import { isStateKind, renderStateLine, type StateRecord } from "./stateDelivery.js";

export function formatContext(ctx: AssembledContext, options: DeliveryOptions = {}): string {
  return buildDeliveryEnvelope(ctx, options).text;
}

/** One search hit as `hunch query` / hunch_query print it (headline + indented detail line).
 *  Graph records keep their `[kind] id — title` shape; a nuryel.state/1 hit renders through
 *  renderStateLine (`[commitment/in_force] customer:Site:7 — "send report" due … (owner …)`)
 *  with the record id on the detail line, so both readers say the same thing. A decision that
 *  is no longer accepted says so in its tag (`[decisions · superseded → dec_new]`), so a
 *  reader never takes a history hit for the current rule. */
export function formatSearchHit(hit: SearchHit, record: unknown, isPrivate = false): string {
  const mark = isPrivate ? " (private)" : "";
  if (isStateKind(hit.kind) && record) {
    return `• ${renderStateLine(hit.kind, record as StateRecord)}\n    ${hit.ref}${mark}`;
  }
  return `• [${hit.kind}${decisionStatusTag(hit.kind, record)}] ${hit.ref}${mark} — ${hit.title}\n    ${hit.snippet}`;
}

/** "" for a rule in force; a draft enforces nothing, so a reader has to be told. */
export function ruleStateTag(c: Pick<Constraint, "status" | "challenge">): string {
  return c.status === "draft" ? " · draft, not in force" : c.status === "retired" ? " · retired" : c.challenge ? " · challenged" : "";
}

function decisionStatusTag(kind: string, record: unknown): string {
  if (kind === "constraints" && record) return ruleStateTag(record as Constraint);
  if (kind !== "decisions" || !record) return "";
  const { status, superseded_by, valid_to } = record as { status?: string; superseded_by?: string | null; valid_to?: string | null };
  if (superseded_by) return ` · superseded → ${superseded_by}`;
  if (status && status !== "accepted") return ` · ${status}`;
  return valid_to ? ` · closed ${valid_to.slice(0, 10)}` : "";
}

/** Render a StructureView as a compact orientation brief (hunch_structure). */
export function formatStructure(v: StructureView): string {
  const NL = "\n";
  if (v.kind === "none") {
    // A real working-tree file with zero indexed symbols is a different answer from
    // an unknown path — never tell the user a file we just stat'd doesn't exist.
    if (v.unread?.length) return v.realFile
      ? `"${v.target}" is not indexed (${v.unread[0]!.language} isn't supported yet), so its symbols and callers are unknown: read the file. hunch_why still has its recorded decisions and rules.`
      : `${v.target}/ is not indexed: ${listUnread(v.unread)}, not supported yet. Search it as usual; hunch_why still has its recorded decisions and rules.`;
    if (v.realFile) return `"${v.target}" is a real file, but the index holds no symbols for it — nothing to outline. Run hunch index if the repo changed, or hunch_why for its recorded decisions and invariants.`;
    if (v.elsewhere) return `"${v.target}" is indexed but not in this working tree: it is on another branch or was deleted. Run hunch index to refresh the index.`;
    return `Nothing indexed matches "${v.target}" — not a known file, directory, or symbol. Run hunch index if the repo changed, or hunch_query for fuzzy search.`;
  }
  if (v.kind === "repo") {
    const gap = v.unread?.length ? `Not in this map, because Hunch can't read them yet: ${listUnread(v.unread)}. Search those as usual.` : "";
    const out = [gap ? `# Repo structure (the indexed part)${NL}${gap}` : `# Repo structure (from the graph — no grep needed)`];
    if (v.components.length) {
      out.push(`${NL}## Components`);
      for (const c of v.components) out.push(`- ${c.name}: ${c.responsibility} (${c.paths.join(", ")})`);
    }
    if (!v.components.length && !v.dirs.length) {
      if (!gap) out.push(`${NL}Nothing indexed yet — no components and no symbols in the graph. Run hunch index to build it.`);
      return out.join(NL);
    }
    out.push(`${NL}## Directories (by symbol count)`);
    for (const d of v.dirs.slice(0, 20)) out.push(`- ${d.dir} — ${d.files} file(s), ${d.symbols} symbol(s)`);
    if (v.dirs.length > 20) out.push(`  …(+${v.dirs.length - 20} more)`);
    return out.join(NL);
  }
  if (v.kind === "dir") {
    const out = [`# ${v.dir}/ — ${v.files.length} indexed file(s)`];
    for (const f of v.files) {
      const syms = f.symbols.slice(0, 8).map((s) => `${s.name}${s.fan_in ? ` (fan-in ${s.fan_in})` : ""}`).join(", ");
      out.push(`- ${f.file}: ${syms}${f.symbols.length > 8 ? ` …(+${f.symbols.length - 8})` : ""}`);
    }
    if (v.unread?.length) out.push(`Not indexed here: ${listUnread(v.unread)}.`);
    return out.join(NL);
  }
  if (v.kind === "file") {
    const out = [`# ${v.file} — outline (${v.symbols.length} symbol(s))`];
    for (const sy of v.symbols) {
      out.push(`- ${sy.name} [${sy.kind}] loc ${sy.loc}, fan-in ${sy.fan_in}, fan-out ${sy.fan_out}`);
      if (sy.callers.length) out.push(`    called by: ${sy.callers.join("; ")}`);
    }
    return out.join(NL);
  }
  const out = [`# "${v.matches[0]?.name}" — ${v.matches.length} definition site(s)`];
  for (const m of v.matches) {
    out.push(`- ${m.name} [${m.kind}] @ ${m.file} (fan-in ${m.fan_in}, fan-out ${m.fan_out})`);
    if (m.callers.length) out.push(`    called by: ${m.callers.join("; ")}`);
    if (m.callees.length) out.push(`    reaches:   ${m.callees.join("; ")}`);
  }
  return out.join(NL);
}
