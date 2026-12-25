/** Which MCP tool groups a server exposes. Every host shares one server, so the
 * selection surface is the same for all of them, and a host that loads every
 * schema pays for each tool on every session (#368). The everyday set is the
 * default; the specialist groups are enabled by evidence (a root that stores
 * nuryel state records, a repo with Constitution policies), by
 * `.hunch/config.json` `mcp_tools`, or by the `HUNCH_MCP_TOOLS` environment
 * variable. Hidden tools are not registered at all, so a client never sees
 * them in tools/list. */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { STATE_KINDS } from "../core/stateDelivery.js";

export const MCP_TOOL_GROUPS = {
  /** nuryel.state/1 — the state-partition contract (Sofia-style agents). */
  nuryel: ["nuryel_capabilities", "nuryel_read", "nuryel_write", "nuryel_capture", "nuryel_capture_batch", "nuryel_subscribe", "nuryel_records"],
  /** Constitution G2/G3 experiment-track tools; the CLI remains the primary surface. */
  "constitution-experiments": [
    "hunch_constitution_g2_readiness", "hunch_constitution_g3_readiness", "hunch_constitution_g2_shadow_queue",
    "hunch_constitution_g2_operational_drill", "hunch_constitution_g2_candidates", "hunch_constitution_g2_behavior_candidates",
    "hunch_constitution_g2_behavior_replay", "hunch_constitution_g2_behavior_materialization", "hunch_constitution_g2_behavior_policy_materialize",
  ],
  /** Constitution policy review; on by default once the repo holds a policy. */
  policy: [
    "hunch_policy", "hunch_policy_candidates", "hunch_policy_plan", "hunch_policy_card", "hunch_policy_shadow",
    "hunch_policy_proof", "hunch_policy_evaluate", "hunch_policy_upgrade_correction",
  ],
  /** Research, audit and sealed-proof tools outside the everyday loop; opt-in only. */
  analysis: [
    "hunch_project_dna", "hunch_project_dna_delta", "hunch_project_match", "hunch_change_proof",
    "hunch_change_identity", "hunch_wiki_status",
  ],
} as const;
/** Names answered by a view of another tool. Each name in the list costs a host tokens on every
 * session, and a host that loads schemas on demand spends a whole step finding each one, so a
 * question asked in one breath lives in one tool. The old names are still registered and still
 * answer (scripts, instruction files written by an older release); they are only left out of
 * tools/list. `HUNCH_MCP_TOOLS=all` lists them. */
export const MCP_MERGED_TOOLS: Readonly<Record<string, string>> = {
  hunch_current_decision: 'hunch_why(view: "current")',
  hunch_timeline: 'hunch_why(view: "timeline")',
  hunch_bug_lineage: 'hunch_why(view: "bugs")',
  hunch_get_dependents: 'hunch_blast_radius(view: "dependents")',
  hunch_path: "hunch_blast_radius(to)",
  hunch_pr_impact: 'hunch_merge_verdict(view: "impact")',
  hunch_conformance: 'hunch_merge_verdict(view: "conformance")',
  hunch_policy_candidates: 'hunch_policy(view: "candidates")',
  hunch_policy_card: 'hunch_policy(view: "card")',
  hunch_policy_shadow: 'hunch_policy(view: "shadow")',
  hunch_policy_proof: 'hunch_policy(view: "proof")',
  hunch_policy_evaluate: 'hunch_policy(view: "evaluate")',
};
/** Tools an assistant seldom needs, each with a command that does the same. Registered and
 * callable by name, but left out of tools/list, except with `HUNCH_MCP_TOOLS=all`. */
export const MCP_RARE_TOOLS: Readonly<Record<string, string>> = {
  hunch_report: "hunch report",
  hunch_now: "hunch now",
  hunch_policy_plan: "hunch policy plan",
  hunch_policy_upgrade_correction: "hunch policy upgrade-correction",
  /** Listed while an imported design is not approved yet (server.ts). */
  hunch_hld: "hunch import-hld",
  /** Listed while an imported ADR waits for the user's answer (server.ts). */
  hunch_review_imported_adr: "hunch review --approve-import",
};

export type McpToolGroup = keyof typeof MCP_TOOL_GROUPS;
export const MCP_TOOL_GROUP_NAMES = Object.keys(MCP_TOOL_GROUPS) as McpToolGroup[];

export interface McpToolset {
  enabled: (group: McpToolGroup) => boolean;
  groups: McpToolGroup[];
  hidden: string[];
  /** Registered, but left out of tools/list (MCP_MERGED_TOOLS, MCP_RARE_TOOLS). */
  unlisted: ReadonlySet<string>;
  /** `HUNCH_MCP_TOOLS=all`: tools/list carries titles, output schemas and value limits too. */
  all: boolean;
  /** Where the selection came from, for the startup log and doctor. */
  source: "env" | "config" | "default";
}

/** Grammar shared by the env var and the config value: `all`, `core`, or a
 * comma-separated list of extra groups on top of core (`core,nuryel`). Unknown
 * words are ignored rather than failing the server. */
export function parseToolsetSpec(spec: string): McpToolGroup[] | null {
  const words = spec.split(",").map(w => w.trim().toLowerCase()).filter(Boolean);
  if (!words.length) return null;
  if (words.includes("all")) return [...MCP_TOOL_GROUP_NAMES];
  return MCP_TOOL_GROUP_NAMES.filter(g => words.includes(g));
}

/** A root that already stores nuryel state records is a state partition and
 * needs the nuryel tools; every other root gets the everyday set by default. */
export function rootStoresState(root: string): boolean {
  return STATE_KINDS.some(kind => {
    const dir = join(root, ".hunch", kind);
    try { return existsSync(dir) && readdirSync(dir).some(f => f.endsWith(".json")); } catch { return false; }
  });
}

/** `pinned` is `hunch mcp --root <dir>`: a server dedicated to one root, which is
 * how state partitions are served — including a brand-new partition that has no
 * state records yet and could never receive its first nuryel_write otherwise.
 * `hasPolicies` is the caller's policy evidence (public or private overlay); the
 * first policy comes from `hunch index` or `hunch policy upgrade-correction`. The
 * grounding block counts public policies only, so private-only policies register
 * the tools without advertising them. The set is resolved once per process; a
 * re-homed server keeps it until restart, as with the nuryel group. */
export function resolveMcpToolset(root: string, opts: { env?: NodeJS.ProcessEnv; configSpec?: string | null; pinned?: boolean; hasPolicies?: boolean } = {}): McpToolset {
  const env = opts.env ?? process.env;
  let groups: McpToolGroup[] | null = null;
  let source: McpToolset["source"] = "default";
  const fromEnv = env.HUNCH_MCP_TOOLS?.trim();
  if (fromEnv) { groups = parseToolsetSpec(fromEnv); if (groups) source = "env"; }
  if (!groups && opts.configSpec?.trim()) { groups = parseToolsetSpec(opts.configSpec); if (groups) source = "config"; }
  if (!groups) {
    groups = [];
    if (opts.pinned || rootStoresState(root)) groups.push("nuryel");
    if (opts.hasPolicies) groups.push("policy");
    source = "default";
  }
  const set = new Set(groups);
  const hidden = MCP_TOOL_GROUP_NAMES.filter(g => !set.has(g)).flatMap(g => [...MCP_TOOL_GROUPS[g]]);
  const all = set.size === MCP_TOOL_GROUP_NAMES.length;
  const unlisted = new Set(all ? [] : [...Object.keys(MCP_MERGED_TOOLS), ...Object.keys(MCP_RARE_TOOLS)]);
  return { enabled: g => set.has(g), groups: [...set], hidden, unlisted, all, source };
}
