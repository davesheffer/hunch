/**
 * Writes the two remaining Claude Code integration surfaces (DESIGN.md §7):
 *   - .mcp.json          → registers the `hunch` MCP server with Claude Code
 *   - .claude/commands/* → user-triggered slash commands for the §5 workflows
 */
import { readFileSync, existsSync, lstatSync, mkdirSync } from "node:fs";
import { writeFileAtomic } from "../core/io.js";
import { lineEolAt, withEol } from "../core/eol.js";
import { keepBom, withoutBom } from "../core/jsonc.js";
import { join, dirname } from "node:path";
import { isHunchHookCommand, isServerHook } from "./hookmatch.js";
import { COMMAND_BESIDE, dropStandIn, SERVER_HOOKS, serverHook, usesServerHooks, wantsServerHooks } from "./serverHooks.js";

export interface Invocation {
  command: string;
  args: string[]; // args BEFORE the subcommand (e.g. ["/abs/dist/cli/index.js"])
}

/** Merge a `hunch` server entry into .mcp.json, preserving other servers.
 *  A non-empty file we cannot parse THROWS instead of being silently replaced
 *  (con_8460b6770f — it may hold the user's other MCP servers); the caller
 *  degrades that to a warning. */
export function writeMcpJson(root: string, inv: Invocation): string {
  const file = join(root, ".mcp.json");
  let json: { mcpServers?: Record<string, unknown> } = {}, raw = "";
  if (existsSync(file)) {
    raw = readFileSync(file, "utf8");
    if (raw.trim()) {
      try {
        const v = JSON.parse(withoutBom(raw));
        if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not a JSON object");
        json = v as { mcpServers?: Record<string, unknown> };
      } catch (e) {
        throw new Error(`refusing to overwrite ${file}: could not parse it (${(e as Error).message}). Fix or remove it, then re-run.`);
      }
    }
  }
  const servers = json.mcpServers;
  if (servers !== undefined && (!servers || typeof servers !== "object" || Array.isArray(servers))) {
    throw new Error(`refusing to edit ${file}: mcpServers must be a JSON object when present; fix it, then re-run.`);
  }
  json.mcpServers = servers as Record<string, unknown> | undefined ?? {};
  json.mcpServers.hunch = { command: inv.command, args: [...inv.args, "mcp"] };
  // Atomic: .mcp.json holds the user's other servers — a torn write would leave
  // it unparseable, which this writer then refuses to touch (issue #43).
  writeFileAtomic(file, keepBom(raw, JSON.stringify(json, null, 2) + "\n"));
  return file;
}

// Every command is user-triggered (`/capture`, `/heal`, ...). Claude Code lists
// model-invocable commands as skills in every turn's prompt (~270 tokens for these
// seven, measured on the SWE-bench lane), and the MCP tools and their instructions
// already cover what the model would reach for; `disable-model-invocation` keeps
// the slash command working and drops it from that listing. The trade: the model
// no longer loads these bodies by itself; it calls the MCP tools directly.
const WHY_CMD = `---
disable-model-invocation: true
description: Explain why a file or symbol is the way it is, from Hunch
---
Use the \`hunch_why\` MCP tool on **$ARGUMENTS** (a file path or symbol name).

Then summarize, with citations:
- the **decisions** that shaped it (id + rationale),
- the **constraints** that must not break,
- the **bug history** behind it (root causes).

Cite record ids and their provenance/confidence. If Hunch returns nothing,
say so plainly and suggest running \`hunch index\` or \`hunch backfill\`.
`;

const FIX_CMD = `---
disable-model-invocation: true
description: Fix a bug grounded in Hunch (past root causes, constraints, blast radius)
---
We are fixing: **$ARGUMENTS**

Follow the Hunch-grounded workflow (DESIGN §5) — do NOT skip the memory lookups:
1. \`hunch_why("$ARGUMENTS", view: "bugs")\` — has this class of bug happened before? what was the root cause and the fix?
2. Identify the suspect symbol/file, then \`hunch_blast_radius(<symbol>)\` to learn the blast radius.
3. \`hunch_check_constraints(<scope>)\` — list invariants you must preserve.
4. Propose a fix that honors past root causes AND constraints. Apply it and run the tests.
5. If the human decided or corrected something during the fix, record it (\`hunch_record_decision\` / \`hunch_record_correction\`); the commit itself is captured automatically.
`;

const FRAGILE_CMD = `---
disable-model-invocation: true
description: Report the most fragile parts of this codebase, with evidence
---
Ask Hunch for the fragility ranking (run \`hunch fragile\` or query Hunch),
then produce a **fragility report with evidence**: the specific files/functions,
the bug history behind them, their churn and fan-in, and any missing guards.
Avoid generic advice — every claim must cite a Hunch record or metric.
`;

const CAPTURE_CMD = `---
disable-model-invocation: true
description: Capture an engineering decision into Hunch's graph via a grilling interview (topic, rationale, rejected alternatives)
---
Capture the decision for **$ARGUMENTS** into Hunch's graph.

1. Call \`hunch_capture_decision(topic?, seed?)\` — it returns the grilling protocol and a capture-session token.
2. Run the GRILLING LOOP: one focused question at a time. Push back on hand-wavy answers. Resolve every branch before committing — an unexamined decision poisons the graph.
3. Confirm the TOPIC anchor with me before committing. One topic per decision; if it spans two, split into two captures.
4. Capture REJECTED alternatives explicitly (what, and why not) — this is what makes the decision enforceable (Veto/drift check against it).
5. Commit with \`hunch_record_decision\`, passing \`capture_token\` (from step 1) and the confirmed \`topic\`. The artifact is the graph write, not prose. The token is not my signature: confirm the record in the client prompt if one appears; otherwise it stays agent testimony until I run the \`hunch review --confirm <id>\` command the response prints.
6. On CONFLICT for the topic, do NOT auto-supersede — Hunch refuses and presents both; let me choose supersede (link) / split the topic / discard.
`;

const WORKTREES_CMD = `---
disable-model-invocation: true
description: Which worktrees and branches are open on which machine, what is merged and deletable — from Hunch's workspace ledger, not from git spelunking
---
Answer **$ARGUMENTS** (default: "what is open, and what can I delete?") from the workspace ledger.

1. Call \`hunch_workspaces(view: "branches")\` (and \`view: "inventory"\` for the worktree list). Do NOT run \`git branch\`, \`git worktree list\` or \`git log\` yourself — the tool already read this machine live and every other machine from memory.
2. Report the rows as they are: MACHINES, WORKTREE (dirty), UPSTREAM, MERGED (with its method) and the ACTION column. A verdict of \`unknown\` or a machine marked \`unverified\` is reported as such, never upgraded to a guess.
3. Recommend only what the ACTION column says. You never delete a branch or remove a worktree from this command; the human runs the printed git commands (or \`hunch workspaces prune\` when it ships) on the machine that holds them.
4. If a machine is missing or stale, say so: it has not run \`hunch workspaces snapshot\` (the post-checkout hook / MCP session start does this) or it is not sharing an overlay.
`;

const AUDIT_CMD = `---
disable-model-invocation: true
description: Run an audit and record what it finds into Hunch as findings (observed gaps, no code change)
---
Audit **$ARGUMENTS** and record what you find into Hunch's graph.

1. Run the actual check (query/grep/script) — a finding needs EVIDENCE: the exact command you ran plus representative output. Never record a finding you didn't observe.
2. For each REAL gap: \`hunch_record_finding\` with title, observation, evidence, affected_files/affected_symbols, severity. It grounds future edits to those files automatically.
3. If the gap violates an existing invariant, link it via \`violates_constraint\`. If the RULE itself is unrecorded, capture the rule FIRST (\`hunch_record_correction\`), then link it.
4. If the audit is re-runnable, capture the procedure as a runbook and set \`method\` to its rb_* id — that makes the finding re-verifiable, not folklore.
5. Triage with me inline: open (default) / accepted-risk / scheduled. NEVER mark resolved without the fixing commit (\`resolved_commit\`).
6. Report: findings recorded (ids), what was checked and came back clean, and what stays unverified.
`;

const SIGNOFF_CMD = `---
disable-model-invocation: true
description: Manage Hunch's rules and decisions by talking - approve, reword, retire, mark stale or bring back
---
Let's go through memory together: $ARGUMENTS

It is a conversation, not a checklist. I say what I want in my own words; you turn it into something I can say yes to.

1. If I named a topic, files or records, find them with \`hunch_signoff\` (action "list" with "about", or "show" with an id). Any record can be discussed, signed and closed ones too. If I named nothing, use action "next" for what is waiting; if nothing is, say so and stop.
2. For one record: tell me in plain words what it says, why it exists and what it affects. Check it against the code first. Give me your honest view and the best argument against it, then ask the one question that matters most. Talk it through for as long as I want.
3. When I want several things done ("retire the old payment ones, keep the retry rule but make it a warning"), redraft what needs new words with action "revise", then put all of it in one action "plan" and show me every step.
4. Something new I decide goes through \`hunch_capture_decision\` and \`hunch_record_decision\`; then add it to the plan so I can sign it.
5. End the message with the exact question line Hunch gives you. I answer in chat and Hunch reads it itself. Never answer for me, and never say it is recorded until Hunch says so.
6. I may be talking rather than typing. If so, read the plan back short and numbered, in my language, one line per rule and whether it blocks. I can answer in everyday words ("keep the first, drop the second"). For a blocking rule Hunch asks once more: give me the menu, so it is one tap.
7. Suggest freely: duplicates to merge, rules the code no longer follows, a blocking rule that needs a content check ("forbids"). Suggesting is yours, deciding is mine. Stop whenever I say so; the rest waits.
`;

const HEAL_CMD = `---
disable-model-invocation: true
description: Reconcile docs/code with Hunch's decision graph (doc≠graph drift), never rewriting prose silently
---
Reconcile decision-grounding drift for **$ARGUMENTS** (or the whole repo).

1. Run \`hunch drift\`. It lists where memory, documents and code no longer agree, and what to do about each.
2. For each, assume the DOC is stale first (Heal A). Propose an edit bringing the file to the CURRENT decision; show it as a diff and wait for my confirm. Never rewrite prose silently.
3. Only if I explicitly say "the DECISION is stale, not the doc" (Heal B): call \`hunch_capture_decision\` (the /capture interview) to record a superseding decision, then return to step 2 — the prose re-derives from the new decision as a separate confirm.
4. Run \`hunch specs\`. If documents that read like specs are not marked, ask me once which of them still hold, and put \`hunch: spec\` in the front matter of those.
5. Report: healed (Heal A), superseded (Heal B), skipped. Never touch the graph except via an explicit Heal B capture.
`;

export interface ClaudeHookInstall {
  path: string;
  action: "created" | "updated" | "unchanged";
}

interface HookEntry {
  matcher?: string;
  hooks?: Array<{ type?: string; command?: string; [k: string]: unknown }>;
}

/** Strip Hunch's own commands out of one settings.json hook entry, matching with
 *  the SAME anchored rule the provider writers use (isHunchHookCommand, issue
 *  #41) so an unrelated tool that merely shares our layout — `node
 *  tools/lint/dist/cli/index.js hook` — is never classified as ours. Claude
 *  Code's hooks carry no `--provider`, hence the bare-tail variant.
 *
 *  Filtering per COMMAND rather than per entry is what keeps a MIXED entry (our
 *  hook and the user's own command side by side) intact: the entry survives with
 *  its matcher and the user's remaining commands in order, and is dropped only
 *  when nothing of the user's is left. Dropping the whole entry deleted user
 *  hooks (con_8460b6770f, issue #310). */
function withoutHunchCommands(entry: HookEntry, hookCmd: string): HookEntry | null {
  const hooks = entry.hooks;
  if (!Array.isArray(hooks)) return entry;
  // The command being installed is ours by definition, whatever shape a future
  // launcher takes — so a re-run stays idempotent even if the matcher lags it.
  const kept = hooks.filter((h) => !isServerHook(h) && !(typeof h?.command === "string" && (h.command === hookCmd || isHunchHookCommand(h.command, false))));
  if (kept.length === hooks.length) return entry;
  return kept.length ? { ...entry, hooks: kept } : null;
}

/** Hunch's entries for each event. */
function hunchEntries(hookCmd: string, viaServer: boolean): Record<string, HookEntry[]> {
  const run = (matcher?: string): HookEntry => ({ ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command: hookCmd }] });
  const ask = (matcher: string): HookEntry => ({ matcher, hooks: [serverHook()] });
  return {
    // Shell tools too: their PreToolUse takes the baseline a shell write is measured from.
    PreToolUse: viaServer ? [run(COMMAND_BESIDE.PreToolUse), ask(SERVER_HOOKS.PreToolUse)] : [run("Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell|AskUserQuestion")],
    UserPromptSubmit: [run()],
    // Orientation at session start: recent decisions + the live roadmap, injected
    // once, so the agent begins already knowing where the work stands.
    SessionStart: [run()],
    // Delegated agents start with no session grounding (orientation never fired
    // inside them); compaction summarizes injected grounding away while the dedup
    // map still says "delivered". These two events keep delivery alive across the
    // whole session lifecycle, not just its first context window.
    SubagentStart: [run()],
    PreCompact: [run()],
    // Verification pipeline (core/pipeline.ts): PostToolUse records observable
    // facts (edits, verify commands); Stop refuses to end a turn with unverified
    // product edits at firm/strict firmness. Delivery is enforced, not hoped for.
    PostToolUse: viaServer ? [run(COMMAND_BESIDE.PostToolUse), ask(SERVER_HOOKS.PostToolUse)]
      : [run("Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell|Skill|AskUserQuestion|mcp__hunch__hunch_why|mcp__hunch__hunch_check_constraints")],
    // Modern Claude Code separates failed tools from PostToolUse. Observe that
    // event too so a failed test cannot be mistaken for a completed proof.
    PostToolUseFailure: [viaServer ? ask(SERVER_HOOKS.PostToolUseFailure) : run("Bash|PowerShell")],
    Stop: [run()],
  };
}

/**
 * Install the Claude Code AGENT hooks into `.claude/settings.json` so the agent
 * is grounded in Hunch automatically (not by remembering to call the tools):
 *   - PreToolUse (Edit|Write|MultiEdit) → inject the relevant Hunch slice before
 *     an edit, and (at strict firmness) deny edits that hit a blocking invariant.
 *   - UserPromptSubmit → remind the agent to consult Hunch.
 * Both invoke `hunch hook`, which reads the firmness level from .hunch/config.json
 * at run time — so changing firmness needs no settings.json edit. We own only our
 * commands (matched by isHunchHookCommand): other hooks and settings are preserved, and a
 * non-empty file we cannot parse THROWS rather than clobbering the user's config.
 * `viaServer`: the hooks that rarely speak ask the running tool server instead (serverHooks.ts).
 */
export function installClaudeHooks(root: string, hookCmd: string, viaServer = false): ClaudeHookInstall {
  const file = join(root, ".claude", "settings.json");
  const existed = existsSync(file);
  let json: { hooks?: Record<string, HookEntry[]>; [k: string]: unknown } = {};
  let before = "";
  if (existed) {
    before = readFileSync(file, "utf8");
    if (before.trim()) {
      try {
        const v = JSON.parse(withoutBom(before));
        if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not a JSON object");
        json = v;
      } catch (e) {
        throw new Error(`refusing to overwrite ${file}: could not parse it (${(e as Error).message}). Fix or remove it, then re-run.`);
      }
    }
  }
  const hooks = json.hooks;
  if (hooks !== undefined && (!hooks || typeof hooks !== "object" || Array.isArray(hooks))) {
    throw new Error(`refusing to edit ${file}: hooks must be a JSON object when present; fix it, then re-run.`);
  }
  json.hooks = hooks as Record<string, HookEntry[]> | undefined ?? {};
  for (const event of ["PreToolUse", "UserPromptSubmit", "SessionStart", "SubagentStart", "PreCompact", "PostToolUse", "PostToolUseFailure", "Stop"]) {
    const existing = json.hooks[event];
    if (existing !== undefined && !Array.isArray(existing)) {
      throw new Error(`refusing to edit ${file}: hooks.${event} must be an array when present; fix it, then re-run.`);
    }
  }
  const keep = (arr?: HookEntry[]) =>
    (Array.isArray(arr) ? arr.map((entry) => withoutHunchCommands(entry, hookCmd)).filter((e): e is HookEntry => e !== null) : []);

  for (const [event, entries] of Object.entries(hunchEntries(hookCmd, viaServer))) json.hooks[event] = [...keep(json.hooks[event]), ...entries];

  // These commands do that work again: a stand-in for the server would do it twice.
  if (!viaServer) dropStandIn(root);
  const next = keepBom(before, JSON.stringify(json, null, 2) + "\n");
  // A CRLF checkout (core.autocrlf) of the same settings is unchanged.
  if (existed && before.replace(/\r\n/g, "\n") === next) return { path: file, action: "unchanged" };
  mkdirSync(dirname(file), { recursive: true });
  writeFileAtomic(file, next);
  return { path: file, action: existed ? "updated" : "created" };
}

/** Bring settings Hunch wrote to the hooks this machine's Claude Code can use: through the tool
 *  server, or as commands. Settings somebody arranged differently stay as they are. */
export function renewClaudeHooks(root: string): string[] {
  const file = join(root, ".claude", "settings.json");
  if (!existsSync(file) || [dirname(file), file].some((p) => lstatSync(p).isSymbolicLink())) return [];
  let hooks: Record<string, HookEntry[]>;
  try { hooks = (JSON.parse(withoutBom(readFileSync(file, "utf8"))) as { hooks?: typeof hooks }).hooks ?? {}; } catch { return []; }
  const command = Array.isArray(hooks.SessionStart) ? hooks.SessionStart.flatMap((e) => e?.hooks ?? []).find((h) => typeof h?.command === "string" && isHunchHookCommand(h.command, false))?.command : undefined;
  if (!command) return [];
  const now = usesServerHooks(root), ours = (entries: HookEntry[] | undefined): string => JSON.stringify((Array.isArray(entries) ? entries : []).filter((e) => withoutHunchCommands(e, command) !== e));
  if (Object.entries(hunchEntries(command, now)).some(([event, entries]) => ours(hooks[event]) !== JSON.stringify(entries))) return [];
  const want = wantsServerHooks(root);
  return want !== now && installClaudeHooks(root, command, want).action !== "unchanged" ? [".claude/settings.json"] : [];
}

/** Ownership marker for generated slash commands: its presence means Hunch may
 *  refresh the file; deleting the line hands the file to the user for good. */
export const CMD_MARKER = "<!-- hunch:generated — refreshed by hunch init; delete this line to take ownership -->";

function slashCommandFiles(): Array<[string, string]> {
  return [
    ["hunch-why.md", WHY_CMD],
    ["hunch-fix.md", FIX_CMD],
    ["hunch-fragile.md", FRAGILE_CMD],
    ["capture.md", CAPTURE_CMD],
    ["heal.md", HEAL_CMD],
    ["signoff.md", SIGNOFF_CMD],
    ["audit.md", AUDIT_CMD],
    ["worktrees.md", WORKTREES_CMD],
  ];
}

/** File names `writeSlashCommands` writes under .claude/commands/. */
export const SLASH_COMMAND_FILES: readonly string[] = Object.freeze(slashCommandFiles().map(([name]) => name));

export function writeSlashCommands(root: string): { written: string[]; skipped: string[] } {
  const dir = join(root, ".claude", "commands");
  mkdirSync(dir, { recursive: true });
  const written: string[] = [];
  const skipped: string[] = [];
  const files = slashCommandFiles();
  for (const [name, body] of files) {
    const p = join(dir, name);
    // Generic names (capture/heal/audit) are plausibly the USER'S OWN commands;
    // hunch-prefixed names are namespaced ours. Overwrite an existing file only
    // when it carries the ownership marker or the hunch- namespace — never
    // silently replace user content (issue #42). Pre-marker Hunch installs skip
    // once and report; re-adopt by deleting the file and re-running init.
    if (existsSync(p) && !name.startsWith("hunch-") && !readFileSync(p, "utf8").includes("hunch:generated")) {
      skipped.push(p);
      continue;
    }
    // An existing file keeps its line endings (a CRLF checkout must not show a whole-file change); new files are LF.
    const eol = existsSync(p) ? lineEolAt(readFileSync(p, "utf8")) : "\n";
    writeFileAtomic(p, withEol(`${body}\n${CMD_MARKER}\n`, eol));
    written.push(p);
  }
  return { written, skipped };
}

/** Refresh the slash commands of a repository that already has some of Hunch's; new ones a
 *  later release added come along. Returns the files whose text changed. */
export function refreshSlashCommands(root: string): string[] {
  const dir = join(root, ".claude", "commands");
  const text = (name: string): string | null => existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : null;
  const before = new Map(SLASH_COMMAND_FILES.map((name) => [name, text(name)]));
  if (![...before.values()].some((t) => t?.includes("hunch:generated"))) return [];
  // Never write through a link into another project.
  if ([join(root, ".claude"), dir].some((d) => lstatSync(d).isSymbolicLink())) return [];
  writeSlashCommands(root);
  return SLASH_COMMAND_FILES.filter((name) => text(name) !== before.get(name)).map((name) => `.claude/commands/${name}`);
}
