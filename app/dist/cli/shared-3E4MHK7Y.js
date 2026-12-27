import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  COMMAND_BESIDE,
  SERVER_HOOKS,
  dropStandIn,
  serverHook,
  summaryResult,
  usesServerHooks,
  wantsServerHooks
} from "./shared-W4UX7Z6G.js";
import {
  DeterministicProvider,
  UnusableOutputError,
  selectEnsemble,
  selectProvider,
  selectVerifier,
  verifyDecisionSafe
} from "./shared-UZ7F3MAI.js";
import {
  commitCoveredBy
} from "./shared-D6LIY247.js";
import {
  chatFor,
  dropChat,
  forgetChat
} from "./shared-HQ6PNNIS.js";
import {
  relativeImportCandidates
} from "./shared-TNMPZEHE.js";
import {
  UNSTATED,
  diffSaysWhy,
  messageSaysWhy,
  withoutGaps
} from "./shared-D43OX3CA.js";
import {
  isHunchHookCommand,
  isServerHook
} from "./shared-PIKYHWE6.js";
import {
  hookSwitch
} from "./shared-MP4WVL64.js";
import {
  isFixSubject,
  mainOrigins,
  repairEvidence,
  rewriteEvidence
} from "./shared-MNOYAKP7.js";
import {
  lineEolAt,
  withEol
} from "./shared-Z326DIVC.js";
import {
  DETACHED,
  PATCH_ID_PREFIX,
  amendsTags,
  copyOfPicked,
  followRebase,
  revertsTags,
  unmergedTag
} from "./shared-OWCY5A7A.js";
import {
  analyzeDiff,
  blobTexts,
  branchCarrying,
  canonicalRemoteRepositoryIdentity,
  commitDiff,
  commitMeta,
  commitOnlyRefreshesGrounding,
  commitPatchIds,
  currentBranch,
  filesNaming,
  fixedOrigins,
  headSha,
  headsAt,
  isCompleteRepo,
  isGroundingPath,
  linesWritten,
  notebookChange
} from "./shared-NIY4H23U.js";
import {
  keepBom,
  withoutBom
} from "./shared-FW3IB3MV.js";
import {
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  bugId,
  constraintId,
  decisionId
} from "./shared-XYNG3PFX.js";
import {
  keptTripwires
} from "./shared-6NCHS5IK.js";
import {
  codeLanguage,
  isBotBump,
  isGeneratedPath,
  isSubstantive,
  isTestFile,
  needsHead,
  onlyVersionsMoved
} from "./shared-TOJPP3YW.js";
import {
  noteLeftOut,
  proseWithoutSecrets,
  withoutValues
} from "./shared-5TTIZPL7.js";
import {
  pathMatchesGlob,
  scopeCovers
} from "./shared-RMPEXU5T.js";

// src/integrations/scaffold.ts
import { readFileSync, existsSync, lstatSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
function writeMcpJson(root, inv) {
  const file = join(root, ".mcp.json");
  let json = {}, raw = "";
  if (existsSync(file)) {
    raw = readFileSync(file, "utf8");
    if (raw.trim()) {
      try {
        const v = JSON.parse(withoutBom(raw));
        if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not a JSON object");
        json = v;
      } catch (e) {
        throw new Error(`refusing to overwrite ${file}: could not parse it (${e.message}). Fix or remove it, then re-run.`);
      }
    }
  }
  const servers = json.mcpServers;
  if (servers !== void 0 && (!servers || typeof servers !== "object" || Array.isArray(servers))) {
    throw new Error(`refusing to edit ${file}: mcpServers must be a JSON object when present; fix it, then re-run.`);
  }
  json.mcpServers = servers ?? {};
  json.mcpServers.hunch = { command: inv.command, args: [...inv.args, "mcp"] };
  writeFileAtomic(file, keepBom(raw, JSON.stringify(json, null, 2) + "\n"));
  return file;
}
var WHY_CMD = `---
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
var FIX_CMD = `---
disable-model-invocation: true
description: Fix a bug grounded in Hunch (past root causes, constraints, blast radius)
---
We are fixing: **$ARGUMENTS**

Follow the Hunch-grounded workflow (DESIGN \xA75) \u2014 do NOT skip the memory lookups:
1. \`hunch_why("$ARGUMENTS", view: "bugs")\` \u2014 has this class of bug happened before? what was the root cause and the fix?
2. Identify the suspect symbol/file, then \`hunch_blast_radius(<symbol>)\` to learn the blast radius.
3. \`hunch_check_constraints(<scope>)\` \u2014 list invariants you must preserve.
4. Propose a fix that honors past root causes AND constraints. Apply it and run the tests.
5. If the human decided or corrected something during the fix, record it (\`hunch_record_decision\` / \`hunch_record_correction\`); the commit itself is captured automatically.
`;
var FRAGILE_CMD = `---
disable-model-invocation: true
description: Report the most fragile parts of this codebase, with evidence
---
Ask Hunch for the fragility ranking (run \`hunch fragile\` or query Hunch),
then produce a **fragility report with evidence**: the specific files/functions,
the bug history behind them, their churn and fan-in, and any missing guards.
Avoid generic advice \u2014 every claim must cite a Hunch record or metric.
`;
var CAPTURE_CMD = `---
disable-model-invocation: true
description: Capture an engineering decision into Hunch's graph via a grilling interview (topic, rationale, rejected alternatives)
---
Capture the decision for **$ARGUMENTS** into Hunch's graph.

1. Call \`hunch_capture_decision(topic?, seed?)\` \u2014 it returns the grilling protocol and a capture-session token.
2. Run the GRILLING LOOP: one focused question at a time. Push back on hand-wavy answers. Resolve every branch before committing \u2014 an unexamined decision poisons the graph.
3. Confirm the TOPIC anchor with me before committing. One topic per decision; if it spans two, split into two captures.
4. Capture REJECTED alternatives explicitly (what, and why not) \u2014 this is what makes the decision enforceable (Veto/drift check against it).
5. Commit with \`hunch_record_decision\`, passing \`capture_token\` (from step 1) and the confirmed \`topic\`. The artifact is the graph write, not prose. The token is not my signature: confirm the record in the client prompt if one appears; otherwise it stays agent testimony until I run the \`hunch review --confirm <id>\` command the response prints.
6. On CONFLICT for the topic, do NOT auto-supersede \u2014 Hunch refuses and presents both; let me choose supersede (link) / split the topic / discard.
`;
var WORKTREES_CMD = `---
disable-model-invocation: true
description: Which worktrees and branches are open on which machine, what is merged and deletable \u2014 from Hunch's workspace ledger, not from git spelunking
---
Answer **$ARGUMENTS** (default: "what is open, and what can I delete?") from the workspace ledger.

1. Call \`hunch_workspaces(view: "branches")\` (and \`view: "inventory"\` for the worktree list). Do NOT run \`git branch\`, \`git worktree list\` or \`git log\` yourself \u2014 the tool already read this machine live and every other machine from memory.
2. Report the rows as they are: MACHINES, WORKTREE (dirty), UPSTREAM, MERGED (with its method) and the ACTION column. A verdict of \`unknown\` or a machine marked \`unverified\` is reported as such, never upgraded to a guess.
3. Recommend only what the ACTION column says. You never delete a branch or remove a worktree from this command; the human runs the printed git commands (or \`hunch workspaces prune\` when it ships) on the machine that holds them.
4. If a machine is missing or stale, say so: it has not run \`hunch workspaces snapshot\` (the post-checkout hook / MCP session start does this) or it is not sharing an overlay.
`;
var AUDIT_CMD = `---
disable-model-invocation: true
description: Run an audit and record what it finds into Hunch as findings (observed gaps, no code change)
---
Audit **$ARGUMENTS** and record what you find into Hunch's graph.

1. Run the actual check (query/grep/script) \u2014 a finding needs EVIDENCE: the exact command you ran plus representative output. Never record a finding you didn't observe.
2. For each REAL gap: \`hunch_record_finding\` with title, observation, evidence, affected_files/affected_symbols, severity. It grounds future edits to those files automatically.
3. If the gap violates an existing invariant, link it via \`violates_constraint\`. If the RULE itself is unrecorded, capture the rule FIRST (\`hunch_record_correction\`), then link it.
4. If the audit is re-runnable, capture the procedure as a runbook and set \`method\` to its rb_* id \u2014 that makes the finding re-verifiable, not folklore.
5. Triage with me inline: open (default) / accepted-risk / scheduled. NEVER mark resolved without the fixing commit (\`resolved_commit\`).
6. Report: findings recorded (ids), what was checked and came back clean, and what stays unverified.
`;
var SIGNOFF_CMD = `---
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
var HEAL_CMD = `---
disable-model-invocation: true
description: Reconcile docs/code with Hunch's decision graph (doc\u2260graph drift), never rewriting prose silently
---
Reconcile decision-grounding drift for **$ARGUMENTS** (or the whole repo).

1. Run \`hunch drift\`. It lists where memory, documents and code no longer agree, and what to do about each.
2. For each, assume the DOC is stale first (Heal A). Propose an edit bringing the file to the CURRENT decision; show it as a diff and wait for my confirm. Never rewrite prose silently.
3. Only if I explicitly say "the DECISION is stale, not the doc" (Heal B): call \`hunch_capture_decision\` (the /capture interview) to record a superseding decision, then return to step 2 \u2014 the prose re-derives from the new decision as a separate confirm.
4. Run \`hunch specs\`. If documents that read like specs are not marked, ask me once which of them still hold, and put \`hunch: spec\` in the front matter of those.
5. Report: healed (Heal A), superseded (Heal B), skipped. Never touch the graph except via an explicit Heal B capture.
`;
function withoutHunchCommands(entry, hookCmd) {
  const hooks = entry.hooks;
  if (!Array.isArray(hooks)) return entry;
  const kept = hooks.filter((h) => !isServerHook(h) && !(typeof h?.command === "string" && (h.command === hookCmd || isHunchHookCommand(h.command, false))));
  if (kept.length === hooks.length) return entry;
  return kept.length ? { ...entry, hooks: kept } : null;
}
function hunchEntries(hookCmd, viaServer) {
  const run2 = (matcher) => ({ ...matcher ? { matcher } : {}, hooks: [{ type: "command", command: hookCmd }] });
  const ask = (matcher) => ({ matcher, hooks: [serverHook()] });
  return {
    // Shell tools too: their PreToolUse takes the baseline a shell write is measured from.
    PreToolUse: viaServer ? [run2(COMMAND_BESIDE.PreToolUse), ask(SERVER_HOOKS.PreToolUse)] : [run2("Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell|AskUserQuestion")],
    UserPromptSubmit: [run2()],
    // Orientation at session start: recent decisions + the live roadmap, injected
    // once, so the agent begins already knowing where the work stands.
    SessionStart: [run2()],
    // Delegated agents start with no session grounding (orientation never fired
    // inside them); compaction summarizes injected grounding away while the dedup
    // map still says "delivered". These two events keep delivery alive across the
    // whole session lifecycle, not just its first context window.
    SubagentStart: [run2()],
    PreCompact: [run2()],
    // Verification pipeline (core/pipeline.ts): PostToolUse records observable
    // facts (edits, verify commands); Stop refuses to end a turn with unverified
    // product edits at firm/strict firmness. Delivery is enforced, not hoped for.
    PostToolUse: viaServer ? [run2(COMMAND_BESIDE.PostToolUse), ask(SERVER_HOOKS.PostToolUse)] : [run2("Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell|Skill|AskUserQuestion|mcp__hunch__hunch_why|mcp__hunch__hunch_check_constraints")],
    // Modern Claude Code separates failed tools from PostToolUse. Observe that
    // event too so a failed test cannot be mistaken for a completed proof.
    PostToolUseFailure: [viaServer ? ask(SERVER_HOOKS.PostToolUseFailure) : run2("Bash|PowerShell")],
    Stop: [run2()]
  };
}
function installClaudeHooks(root, hookCmd, viaServer = false) {
  const file = join(root, ".claude", "settings.json");
  const existed = existsSync(file);
  let json = {};
  let before = "";
  if (existed) {
    before = readFileSync(file, "utf8");
    if (before.trim()) {
      try {
        const v = JSON.parse(withoutBom(before));
        if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not a JSON object");
        json = v;
      } catch (e) {
        throw new Error(`refusing to overwrite ${file}: could not parse it (${e.message}). Fix or remove it, then re-run.`);
      }
    }
  }
  const hooks = json.hooks;
  if (hooks !== void 0 && (!hooks || typeof hooks !== "object" || Array.isArray(hooks))) {
    throw new Error(`refusing to edit ${file}: hooks must be a JSON object when present; fix it, then re-run.`);
  }
  json.hooks = hooks ?? {};
  for (const event of ["PreToolUse", "UserPromptSubmit", "SessionStart", "SubagentStart", "PreCompact", "PostToolUse", "PostToolUseFailure", "Stop"]) {
    const existing = json.hooks[event];
    if (existing !== void 0 && !Array.isArray(existing)) {
      throw new Error(`refusing to edit ${file}: hooks.${event} must be an array when present; fix it, then re-run.`);
    }
  }
  const keep = (arr) => Array.isArray(arr) ? arr.map((entry) => withoutHunchCommands(entry, hookCmd)).filter((e) => e !== null) : [];
  for (const [event, entries] of Object.entries(hunchEntries(hookCmd, viaServer))) json.hooks[event] = [...keep(json.hooks[event]), ...entries];
  if (!viaServer) dropStandIn(root);
  const next = keepBom(before, JSON.stringify(json, null, 2) + "\n");
  if (existed && before.replace(/\r\n/g, "\n") === next) return { path: file, action: "unchanged" };
  mkdirSync(dirname(file), { recursive: true });
  writeFileAtomic(file, next);
  return { path: file, action: existed ? "updated" : "created" };
}
function renewClaudeHooks(root) {
  const file = join(root, ".claude", "settings.json");
  if (!existsSync(file) || [dirname(file), file].some((p) => lstatSync(p).isSymbolicLink())) return [];
  let hooks;
  try {
    hooks = JSON.parse(withoutBom(readFileSync(file, "utf8"))).hooks ?? {};
  } catch {
    return [];
  }
  const command = Array.isArray(hooks.SessionStart) ? hooks.SessionStart.flatMap((e) => e?.hooks ?? []).find((h) => typeof h?.command === "string" && isHunchHookCommand(h.command, false))?.command : void 0;
  if (!command) return [];
  const now = usesServerHooks(root), ours = (entries) => JSON.stringify((Array.isArray(entries) ? entries : []).filter((e) => withoutHunchCommands(e, command) !== e));
  if (Object.entries(hunchEntries(command, now)).some(([event, entries]) => ours(hooks[event]) !== JSON.stringify(entries))) return [];
  const want = wantsServerHooks(root);
  return want !== now && installClaudeHooks(root, command, want).action !== "unchanged" ? [".claude/settings.json"] : [];
}
var CMD_MARKER = "<!-- hunch:generated \u2014 refreshed by hunch init; delete this line to take ownership -->";
function slashCommandFiles() {
  return [
    ["hunch-why.md", WHY_CMD],
    ["hunch-fix.md", FIX_CMD],
    ["hunch-fragile.md", FRAGILE_CMD],
    ["capture.md", CAPTURE_CMD],
    ["heal.md", HEAL_CMD],
    ["signoff.md", SIGNOFF_CMD],
    ["audit.md", AUDIT_CMD],
    ["worktrees.md", WORKTREES_CMD]
  ];
}
var SLASH_COMMAND_FILES = Object.freeze(slashCommandFiles().map(([name]) => name));
function writeSlashCommands(root) {
  const dir = join(root, ".claude", "commands");
  mkdirSync(dir, { recursive: true });
  const written = [];
  const skipped = [];
  const files = slashCommandFiles();
  for (const [name, body] of files) {
    const p = join(dir, name);
    if (existsSync(p) && !name.startsWith("hunch-") && !readFileSync(p, "utf8").includes("hunch:generated")) {
      skipped.push(p);
      continue;
    }
    const eol = existsSync(p) ? lineEolAt(readFileSync(p, "utf8")) : "\n";
    writeFileAtomic(p, withEol(`${body}
${CMD_MARKER}
`, eol));
    written.push(p);
  }
  return { written, skipped };
}
function refreshSlashCommands(root) {
  const dir = join(root, ".claude", "commands");
  const text = (name) => existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : null;
  const before = new Map(SLASH_COMMAND_FILES.map((name) => [name, text(name)]));
  if (![...before.values()].some((t) => t?.includes("hunch:generated"))) return [];
  if ([join(root, ".claude"), dir].some((d) => lstatSync(d).isSymbolicLink())) return [];
  writeSlashCommands(root);
  return SLASH_COMMAND_FILES.filter((name) => text(name) !== before.get(name)).map((name) => `.claude/commands/${name}`);
}

// src/synthesis/synthesize.ts
import { existsSync as existsSync3, readFileSync as readFileSync3, realpathSync, statSync } from "node:fs";
import { join as join3 } from "node:path";

// src/integrations/ownFiles.ts
var STORE = /(?:^|\/)\.hunch\//;
var TOOL_DIR = String.raw`(?:^|/)\.(?:claude|codex|cursor|vscode|windsurf|devin|agents|gemini|github)/`;
var NAMED = new RegExp(`${TOOL_DIR}(?:[^/]+/)*[^/]*hunch[^/]*(?:/.*)?$`, "i");
var JSON_CONFIG = new RegExp(String.raw`(?:^|/)\.mcp\.json$|${TOOL_DIR}[^/]+\.json$`);
var MANIFEST = /(?:^|\/)package\.json$/;
var TOML_CONFIG = /(?:^|\/)\.codex\/config\.toml$/;
var GIT_LIST = /(?:^|\/)\.git(?:ignore|attributes)$/;
var DOC = /(?:^|\/)(?:(?:AGENTS|CLAUDE|GEMINI)\.md|\.github\/copilot-instructions\.md)$/;
var COMMAND = new RegExp(String.raw`(?:^|/)\.claude/commands/(?:${SLASH_COMMAND_FILES.map((f) => f.replace(/\./g, "\\.")).join("|")})$`);
var HUNCH_BLOCK = /^[ \t]*# >>> hunch\b[\s\S]*?^[ \t]*# <<< hunch\b[^\n]*\n?/gim;
var HUNCH_REGION = /<!-- HUNCH:START\b[\s\S]*?<!-- HUNCH:END -->/g;
var isSetupPlace = (f) => [NAMED, JSON_CONFIG, TOML_CONFIG, GIT_LIST, DOC, COMMAND].some((re) => re.test(f));
var isHunchFile = (f) => NAMED.test(f) || COMMAND.test(f);
var mayHoldOurs = (f) => isSetupPlace(f) || MANIFEST.test(f);
function prune(value) {
  if (typeof value === "string") return /\bhunch\b|^mcp__hunch/i.test(value) ? void 0 : value;
  if (Array.isArray(value)) {
    const kept = value.map(prune).filter((v) => v !== void 0);
    return kept.length || !value.length ? kept : void 0;
  }
  if (!value || typeof value !== "object") return value;
  const command = value.command;
  if (typeof command === "string" && (isHunchHookCommand(command, true) || isHunchHookCommand(command, false))) return void 0;
  const entries = Object.entries(value).filter(([k]) => !/^hunch$|^HUNCH_|\/hunch$/.test(k)).map(([k, v]) => [k, prune(v)]).filter(([, v]) => v !== void 0);
  if ("hooks" in value && !entries.some(([k]) => k === "hooks")) return entries.every(([k]) => k === "matcher") ? void 0 : Object.fromEntries(entries);
  return entries.length || !Object.keys(value).length ? Object.fromEntries(entries) : void 0;
}
function personal(file, text) {
  if (!text || NAMED.test(file)) return "";
  if (COMMAND.test(file)) return /\bhunch/i.test(text) ? "" : text;
  if (JSON_CONFIG.test(file) || MANIFEST.test(file)) {
    try {
      const rest2 = prune(JSON.parse(text));
      return rest2 && Object.keys(rest2).some((k) => k !== "version" && k !== "$schema") ? JSON.stringify(rest2) : "";
    } catch {
      return text;
    }
  }
  const lines = (s) => s.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean).join("\n");
  if (TOML_CONFIG.test(file)) return lines(text.replace(HUNCH_BLOCK, ""));
  if (GIT_LIST.test(file)) return lines(text.replace(HUNCH_BLOCK, "")).split("\n").filter((l) => !/hunch/i.test(l)).join("\n");
  const rest = lines(text.replace(HUNCH_REGION, ""));
  return /^#[^\n]*$/.test(rest) ? "" : rest;
}
function hunchOnlyFiles(sha, files, cwd) {
  const own = new Set(files.filter((f) => STORE.test(f)));
  const ask = files.filter((f) => !own.has(f) && mayHoldOurs(f));
  if (!ask.length) return own;
  const before = blobTexts(`${sha}^`, ask, cwd), after = blobTexts(sha, ask, cwd);
  for (const f of ask) {
    const was = before.get(f), now = after.get(f);
    if (typeof was === "string" && typeof now === "string" && was !== now && personal(f, was) === personal(f, now)) own.add(f);
  }
  return own;
}

// src/synthesis/prContext.ts
import { execFile } from "node:child_process";
import { promisify } from "node:util";
var PR_BODY_MAX_CHARS = 8e3;
var PR_THREAD_MAX_CHARS = 14e3;
var SQUASH_SUBJECT = /\s\(#(\d{1,9})\)$/;
var MERGE_SUBJECT = /^Merge pull request #(\d{1,9}) from \S+$/;
function prNumberFromSubject(subject) {
  const s = subject.trim();
  const m = SQUASH_SUBJECT.exec(s) ?? MERGE_SUBJECT.exec(s);
  return m ? Number(m[1]) : void 0;
}
var run = promisify(execFile);
var origins = /* @__PURE__ */ new Map();
async function githubRepositoryOf(root) {
  if (origins.has(root)) return origins.get(root);
  let repository = null;
  try {
    const { stdout } = await run("git", ["-C", root, "remote", "get-url", "origin"], { encoding: "utf8", timeout: 1e4, windowsHide: true });
    const m = /^provider:github:([a-z0-9-]+\/[a-z0-9._-]+)$/i.exec(canonicalRemoteRepositoryIdentity(stdout.trim(), root));
    repository = m ? m[1] : null;
  } catch {
  }
  origins.set(root, repository);
  return repository;
}
var ghPrFetcher = async (repository, pr, cwd) => {
  let out;
  try {
    ({ stdout: out } = await run("gh", ["api", "--hostname", "github.com", `repos/${repository}/pulls/${pr}`], {
      cwd,
      encoding: "utf8",
      timeout: 15e3,
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true
    }));
  } catch (err) {
    const e = err;
    let answer = {};
    try {
      answer = JSON.parse(e.stdout ?? "");
    } catch {
    }
    if (typeof e.code === "number" && (answer.status === "404" || answer.status === "422" || answer.message === "Not Found")) return null;
    throw err;
  }
  const raw = JSON.parse(out);
  if (typeof raw.title !== "string") return null;
  return {
    title: raw.title,
    body: typeof raw.body === "string" ? raw.body : null,
    merge_commit_sha: typeof raw.merge_commit_sha === "string" ? raw.merge_commit_sha : null,
    merged_at: typeof raw.merged_at === "string" ? raw.merged_at : null
  };
};
var THREAD_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { pullRequest(number: $number) {
    comments(last: 40) { pageInfo { hasPreviousPage } nodes { author { login __typename } body createdAt } }
    reviews(last: 30) { pageInfo { hasPreviousPage } nodes { author { login __typename } state body submittedAt
      comments(last: 30) { pageInfo { hasPreviousPage } nodes { author { login __typename } body createdAt } } } }
  } }
}`;
function isNotFoundAnswer(err) {
  const e = err;
  if (typeof e?.code !== "number" || typeof e.stdout !== "string") return false;
  try {
    const answer = JSON.parse(e.stdout);
    return Array.isArray(answer.errors) && answer.errors.some((x) => x?.type === "NOT_FOUND");
  } catch {
    return false;
  }
}
function parseThreadAnswer(stdout) {
  const raw = JSON.parse(stdout);
  const pull = raw.data?.repository?.pullRequest;
  if (!pull) return null;
  const message = (n, kind, at) => {
    const login = typeof n.author?.login === "string" ? n.author.login : "";
    return {
      author: login || "ghost",
      bot: !n.author || !login || n.author.__typename === "Bot" || /\[bot\]$/i.test(login),
      kind,
      ...kind === "review" && typeof n.state === "string" ? { state: n.state } : {},
      body: typeof n.body === "string" ? n.body : "",
      at: typeof at === "string" ? at : ""
    };
  };
  const older = (page) => page?.pageInfo?.hasPreviousPage === true;
  let truncated = older(pull.comments) || older(pull.reviews);
  const messages = [];
  for (const c of pull.comments?.nodes ?? []) if (c) messages.push(message(c, "comment", c.createdAt));
  for (const r of pull.reviews?.nodes ?? []) {
    if (!r) continue;
    messages.push(message(r, "review", r.submittedAt));
    truncated ||= older(r.comments);
    for (const c of r.comments?.nodes ?? []) if (c) messages.push(message(c, "inline", c.createdAt));
  }
  return { messages, truncated };
}
var ghPrThreadFetcher = async (repository, pr, cwd) => {
  const [owner, name] = repository.split("/");
  let out;
  try {
    ({ stdout: out } = await run("gh", [
      "api",
      "graphql",
      "--hostname",
      "github.com",
      "-f",
      `query=${THREAD_QUERY}`,
      "-f",
      `owner=${owner}`,
      "-f",
      `name=${name}`,
      "-F",
      `number=${pr}`
    ], { cwd, encoding: "utf8", timeout: 15e3, maxBuffer: 4 * 1024 * 1024, windowsHide: true }));
  } catch (err) {
    if (isNotFoundAnswer(err)) return null;
    throw err;
  }
  return parseThreadAnswer(out);
};
function cleanBody(body) {
  return body.replace(/<!--[\s\S]*?-->/g, "").replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
function prMatchesCommit(rec, sha, subject, pr) {
  if (!rec.merged_at) return false;
  if (rec.merge_commit_sha && rec.merge_commit_sha.toLowerCase() === sha.toLowerCase()) return true;
  const norm2 = (s) => s.replace(/\s+/g, " ").trim().toLowerCase();
  return norm2(subject) === norm2(`${rec.title} (#${pr})`);
}
function renderThread(messages) {
  const time = (m) => Date.parse(m.at) || 0;
  return messages.filter((m) => !m.bot).map((m) => ({ ...m, body: cleanBody(m.body) })).filter((m) => m.body).sort((a, b) => time(a) - time(b)).map((m) => `[${m.author}${m.kind === "review" ? ` review${m.state ? ` ${m.state}` : ""}` : m.kind === "inline" ? " inline" : ""}] ${m.body}`).join("\n\n---\n");
}
function boundThread(thread) {
  if (thread.length <= PR_THREAD_MAX_CHARS) return thread;
  const gap = "\n\n[\u2026 middle of the review thread omitted \u2026]\n\n";
  const head = Math.floor(PR_THREAD_MAX_CHARS / 4);
  return thread.slice(0, head) + gap + thread.slice(thread.length - (PR_THREAD_MAX_CHARS - head - gap.length));
}
var memo = /* @__PURE__ */ new Map();
var MAX_CONSECUTIVE_FAILURES = 2;
var failures = 0;
var threadFailures = 0;
async function prContextFor(root, commit, opts = {}) {
  const env = opts.env ?? process.env;
  if (env.HUNCH_PR_CONTEXT === "0") return null;
  const pr = prNumberFromSubject(commit.subject);
  if (pr === void 0) return null;
  const repository = opts.repository !== void 0 ? opts.repository : await githubRepositoryOf(root);
  if (!repository) return null;
  const key = `${repository.toLowerCase()}#${pr}@${commit.sha}${opts.thread ? "+thread" : ""}`;
  if (memo.has(key)) return memo.get(key);
  if (failures >= MAX_CONSECUTIVE_FAILURES) return null;
  let rec;
  try {
    rec = await (opts.fetcher ?? ghPrFetcher)(repository, pr, root);
    failures = 0;
  } catch {
    failures++;
    return null;
  }
  let ctx = null;
  if (rec && prMatchesCommit(rec, commit.sha, commit.subject, pr)) {
    const body = cleanBody(rec.body ?? "");
    const described = {
      number: pr,
      title: rec.title.replace(/\s+/g, " ").trim().slice(0, 300),
      body: body.slice(0, PR_BODY_MAX_CHARS),
      truncated: body.length > PR_BODY_MAX_CHARS
    };
    let thread = "";
    let olderOmitted = false;
    if (opts.thread && threadFailures < MAX_CONSECUTIVE_FAILURES) {
      try {
        const fetched = await (opts.threadFetcher ?? ghPrThreadFetcher)(repository, pr, root);
        threadFailures = 0;
        thread = renderThread(fetched?.messages ?? []);
        olderOmitted = !!fetched?.truncated;
      } catch {
        threadFailures++;
        return body ? described : null;
      }
    }
    if (thread) {
      ctx = { ...described, thread: boundThread(thread), threadTruncated: olderOmitted || thread.length > PR_THREAD_MAX_CHARS };
    } else if (body) {
      ctx = described;
    }
  }
  memo.set(key, ctx);
  return ctx;
}

// src/core/testSelection.ts
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync as existsSync2, readFileSync as readFileSync2 } from "node:fs";
import { isAbsolute, join as join2, relative } from "node:path";
import { fileURLToPath } from "node:url";
var DEFAULT_FULL_TRIGGERS = [
  "package.json",
  "package-lock.json",
  "tsconfig*.json",
  "tooling/run-tests.mjs",
  "test/fixtures.ts",
  "test/helpers*",
  "test/cli-invocation.ts",
  ".github/workflows/**"
];
function isDocsOnly(file) {
  return !file.includes("/") && file.endsWith(".md");
}
var isOwnFile = (file) => /^\.hunch\/(?:[^/]+\/|manifest\.json$|index\.json$)/.test(file) || isHunchFile(file);
var CODE_FILE_RE = /\.(?:tsx?|jsx?|mjs|cjs)$/;
var MAX_SELECTED_SHARE = 0.6;
var norm = (p) => p.replace(/\\/g, "/").replace(/^\.\//, "");
var sorted = (xs) => [...new Set(xs)].sort();
var basename = (p) => p.slice(p.lastIndexOf("/") + 1);
var mentionRe = (name) => new RegExp(`(?<![\\w.-])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`);
var TEST_FILE_RE = /^test\/(?:.+\/)?[^/]+\.test\.[cm]?[jt]sx?$/;
var META_TEST_RE = /\b(?:readdir|readdirSync|opendir|opendirSync|glob|globSync)\s*\([^)]*test|["'`*]\.test\.[cm]?[jt]sx?\b|\.hunch[\\/"', ]+index\.json/;
var isMetaTest = (text) => META_TEST_RE.test(text);
function entryTrusted(entry, closureHash2) {
  return !!entry && entry.complete === true && !!entry.closureHash && entry.closureHash === closureHash2;
}
function selectTests(input) {
  const changed = sorted(input.changedFiles.map(norm));
  const allTests = sorted(input.allTests.map(norm));
  const testSet = new Set(allTests);
  const triggers = input.fullTriggers ?? DEFAULT_FULL_TRIGGERS;
  const whole = new Set(input.wholeProgram ?? []);
  const entries = input.impactMap?.map ?? {};
  const reasons = /* @__PURE__ */ new Map();
  const unattributed = [];
  const nonCode = [];
  const mapUsed = /* @__PURE__ */ new Set();
  let triggerReason;
  const pick = (test, why) => {
    if (!testSet.has(test)) return;
    let set = reasons.get(test);
    if (!set) reasons.set(test, set = /* @__PURE__ */ new Set());
    set.add(why);
  };
  for (const file of changed) {
    const trigger = triggers.find((g) => pathMatchesGlob(file, g));
    if (trigger) {
      triggerReason ??= `${file} matches full-suite trigger ${trigger}`;
      continue;
    }
    let attributed = false;
    const hit = (test, why) => {
      pick(test, why);
      attributed = true;
    };
    const viaCode = (target, note) => {
      for (const test of allTests) {
        const entry = entries[test];
        if (entry?.files.includes(target)) {
          hit(test, `covers ${target} (impact map)${note}`);
          mapUsed.add(test);
        }
        if (input.importGraph(test).has(target)) hit(test, `imports ${target}${note}`);
        if (whole.has(target) && input.spawning?.(test)) {
          if (entryTrusted(entry, input.closureHash)) mapUsed.add(test);
          else hit(test, `spawns a process without a trusted impact-map entry \u2192 whole program (${target})${note}`);
        }
      }
    };
    for (const [test, globs] of Object.entries(input.gateMaps ?? {})) {
      if (globs.some((g) => pathMatchesGlob(file, g))) hit(norm(test), `gate map covers ${file}`);
    }
    if (testSet.has(file) || TEST_FILE_RE.test(file)) {
      if (testSet.has(file)) hit(file, "changed test file");
      const name = mentionRe(basename(file));
      for (const test of allTests) {
        if (test === file) continue;
        const text = input.testText?.(test) ?? "";
        if (text.includes(file) || name.test(text)) hit(test, `mentions ${file}`);
        if (isMetaTest(text)) hit(test, `enumerates test files (${file})`);
      }
      for (const namer of input.testNamers?.(file) ?? []) viaCode(norm(namer), ` (names ${file})`);
      if (!attributed) unattributed.push(file);
      continue;
    }
    if (isDocsOnly(file)) {
      for (const test of allTests) {
        const text = input.testText?.(test) ?? "";
        if (text.includes(file) || mentionRe(basename(file)).test(text)) hit(test, `mentions ${file}`);
      }
      continue;
    }
    if (isOwnFile(file)) {
      for (const test of allTests) if ((input.testText?.(test) ?? "").includes(file)) hit(test, `mentions ${file}`);
      continue;
    }
    if (!CODE_FILE_RE.test(file)) {
      nonCode.push(file);
      continue;
    }
    viaCode(file, "");
    if (!attributed) unattributed.push(file);
  }
  const reasonRecord = {};
  for (const test of sorted(reasons.keys())) reasonRecord[test] = sorted(reasons.get(test));
  const selected = Object.keys(reasonRecord);
  const used = sorted(mapUsed);
  const full = (fullReason) => ({ mode: "full", tests: allTests, reasons: reasonRecord, fullReason, unattributed, mapUsed: used });
  if (triggerReason) return full(triggerReason);
  if (nonCode.length) {
    unattributed.unshift(...nonCode);
    const more = nonCode.length > 1 ? ` (+${nonCode.length - 1} more)` : "";
    return full(`non-code change ${nonCode[0]}${more}: runtime file reads are not traceable`);
  }
  if (unattributed.length) {
    const more = unattributed.length > 1 ? ` (+${unattributed.length - 1} more)` : "";
    return full(`no test attributed to ${unattributed[0]}${more}`);
  }
  if (selected.length > allTests.length * MAX_SELECTED_SHARE) {
    return full(`selection too broad (${selected.length} of ${allTests.length} > ${MAX_SELECTED_SHARE * 100}%)`);
  }
  if (!selected.length) return { mode: "none", tests: [], reasons: {}, unattributed, mapUsed: used };
  return { mode: "selected", tests: selected, reasons: reasonRecord, unattributed, mapUsed: used };
}
function git(root, args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
}
function listRepoFiles(root) {
  const out = git(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
  return sorted(out.split("\0").filter(Boolean).map(norm).filter((f) => existsSync2(join2(root, f))));
}
function discoverTests(files, glob = "test/**/*.test.ts") {
  return sorted(files.filter((f) => pathMatchesGlob(f, glob)));
}
var CODE_FILE = /\.(?:[cm]?[jt]sx?)$/;
var IMPORT_RE = /(?:\bimport\s*(?:type\s+)?(?:[\w*{}\s,$]+?\s*from\s*)?|\bexport\s+(?:type\s+)?(?:\*(?:\s+as\s+[\w$]+)?|\{[^}]*\})\s*from\s*|\bimport\s*\(\s*|\brequire\s*\(\s*)["']([^"'\n]+)["']/g;
function importSpecifiers(source) {
  const out = [];
  for (const m of source.matchAll(IMPORT_RE)) out.push(m[1]);
  return out;
}
function buildImportGraph(root, files = listRepoFiles(root)) {
  const available = new Set(files);
  const direct = /* @__PURE__ */ new Map();
  const edges = (file) => {
    let deps = direct.get(file);
    if (deps) return deps;
    deps = [];
    if (CODE_FILE.test(file) && available.has(file)) {
      let text = "";
      try {
        text = readFileSync2(join2(root, file), "utf8");
      } catch {
      }
      for (const spec of importSpecifiers(text)) {
        const candidates = relativeImportCandidates(file, spec);
        const hit = candidates.find((c) => available.has(c));
        if (hit) deps.push(hit);
        else deps.push(...candidates);
      }
    }
    direct.set(file, deps);
    return deps;
  };
  const closure = /* @__PURE__ */ new Map();
  return (file) => {
    const start = norm(file);
    const cached = closure.get(start);
    if (cached) return cached;
    const seen = /* @__PURE__ */ new Set();
    const stack = [...edges(start)];
    while (stack.length) {
      const next = stack.pop();
      if (seen.has(next) || next === start) continue;
      seen.add(next);
      stack.push(...edges(next));
    }
    closure.set(start, seen);
    return seen;
  };
}
var SPAWN_RE = /child_process|\bexeca\b|cli-invocation|hunchCliArgs|StdioClientTransport|(?<![\w$])(?:spawn|spawnSync|execFile|execFileSync|execSync|exec|fork)\s*\(/;
var CLOSURE_ROOTS = ["src/cli/index.ts", "src/mcp/server.ts"];
var PATH_TOKEN_RE = /[\w.@-]+(?:\/[\w.@-]+)+/g;
var JOIN_CALL_RE = /\b(?:join|resolve)\s*\(/g;
function joinSegmentRuns(text) {
  const runs = [];
  for (const m of text.matchAll(JOIN_CALL_RE)) {
    const segs = [];
    let depth = 1;
    const stop = Math.min(text.length, m.index + m[0].length + 4e3);
    for (let i = m.index + m[0].length; i < stop && depth > 0; i++) {
      const ch = text[i];
      if (ch === '"' || ch === "'" || ch === "`") {
        const end = text.indexOf(ch, i + 1);
        if (end < 0) break;
        if (depth === 1 && end > i + 1) segs.push(text.slice(i + 1, end));
        i = end;
      } else if (ch === "(") depth++;
      else if (ch === ")") depth--;
    }
    runs.push(segs);
  }
  return runs;
}
function literalRepoPaths(text, fromFile, available) {
  const out = /* @__PURE__ */ new Set();
  const tryPath = (raw) => {
    const p = norm(raw);
    const bases = p.startsWith(".") ? relativeImportCandidates(fromFile, p) : [];
    const rooted = p.replace(/^(?:\.\.?\/)+/, "");
    const variants = (q) => [q, q.replace(/\.js$/, ".ts"), q.replace(/\.jsx$/, ".tsx"), `${q}.ts`];
    for (const c of [...bases, ...variants(rooted), ...variants(`src/${rooted}`)]) {
      if (available.has(c)) {
        out.add(c);
        return;
      }
    }
  };
  for (const m of text.matchAll(PATH_TOKEN_RE)) tryPath(m[0]);
  for (const segs of joinSegmentRuns(text)) {
    for (let i = 0; i < segs.length; i++) tryPath(segs.slice(i).join("/"));
  }
  return sorted(out);
}
function joinCallArgs(text) {
  const calls = [];
  for (const m of text.matchAll(JOIN_CALL_RE)) {
    const args = [];
    let cur = "";
    const flush = () => {
      const t = cur.trim();
      if (t) args.push(/^(["'`])([^"'`$]*)\1$/.exec(t)?.[2] ?? null);
      cur = "";
    };
    let depth = 1;
    const stop = Math.min(text.length, m.index + m[0].length + 4e3);
    for (let i = m.index + m[0].length; i < stop; i++) {
      const ch = text[i];
      if (ch === '"' || ch === "'" || ch === "`") {
        const end = text.indexOf(ch, i + 1);
        if (end < 0) break;
        cur += text.slice(i, end + 1);
        i = end;
        continue;
      }
      if (ch === "(") depth++;
      else if (ch === ")" && --depth === 0) {
        flush();
        break;
      } else if (ch === "," && depth === 1) {
        flush();
        continue;
      }
      cur += ch;
    }
    calls.push(args);
  }
  return calls;
}
var TEMPLATE_PATH_RE = /(?<![\w.@-])((?:[\w.@-]+\/)*[\w.@-]+)\/\$\{/g;
var CONCAT_PATH_RE = /["'`]([\w.@/-]+)["'`]\s*\+/g;
var TEMPLATE_AFTER_EXPR_RE = /\}\/\$\{/;
var DIR_ALIAS_RE = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:path\.)?(?:join|resolve)\s*\(/g;
var DOTS_ONLY = (p) => /^(?:\.{1,2}\/?)+$/.test(norm(p));
function templatedRepoDirs(text, topDirs) {
  const out = /* @__PURE__ */ new Set();
  const all = () => {
    for (const dir of topDirs) out.add(dir);
  };
  const dirOf = (path) => norm(path).split("/").find((seg) => topDirs.has(seg));
  const add = (path) => {
    const dir = dirOf(path);
    if (dir) out.add(dir);
  };
  for (const m of text.matchAll(TEMPLATE_PATH_RE)) DOTS_ONLY(m[1]) ? all() : add(m[1]);
  if (TEMPLATE_AFTER_EXPR_RE.test(text)) all();
  for (const m of text.matchAll(CONCAT_PATH_RE)) /^(?:\.{1,2}\/)+$/.test(m[1]) ? all() : add(m[1]);
  for (const args of joinCallArgs(text)) {
    args.forEach((arg, i) => {
      if (arg === null) return;
      if (DOTS_ONLY(arg) && args[i + 1] === null) all();
      else if (args.slice(i + 1).includes(null)) add(arg);
    });
  }
  for (const m of text.matchAll(DIR_ALIAS_RE)) {
    const args = joinCallArgs(text.slice(m.index + m[0].length - 1).replace(/^\(/, "join("))[0] ?? [];
    const literals = args.filter((a) => a !== null);
    const dir = literals.map(dirOf).find(Boolean);
    if (!dir || /\.[\w-]+$/.test(literals.join("/"))) continue;
    const uses = text.slice(m.index + m[0].length).match(new RegExp(`(?<![\\w$.])${m[1].replace(/\$/g, "\\$")}(?![\\w$])`));
    if (uses) out.add(dir);
  }
  return sorted(out);
}
function testDependencyModel(root, files, graph = buildImportGraph(root, files)) {
  const available = new Set(files);
  const read = (file) => {
    try {
      return readFileSync2(join2(root, file), "utf8");
    } catch {
      return "";
    }
  };
  const helpers = (test) => [test, ...[...graph(test)].filter((f) => available.has(f) && !f.startsWith("src/")).sort()];
  const textMemo = /* @__PURE__ */ new Map();
  const testText = (testFile) => {
    const test = norm(testFile);
    let text = textMemo.get(test);
    if (text === void 0) textMemo.set(test, text = helpers(test).map(read).join("\n"));
    return text;
  };
  const depMemo = /* @__PURE__ */ new Map();
  const topDirs = new Set(files.filter((f) => f.includes("/")).map((f) => f.slice(0, f.indexOf("/"))));
  const dependencies = (testFile) => {
    const test = norm(testFile);
    const cached = depMemo.get(test);
    if (cached) return cached;
    const deps = new Set(graph(test));
    for (const file of helpers(test)) {
      const text = read(file);
      for (const named of literalRepoPaths(text, file, available)) {
        if (named === test) continue;
        deps.add(named);
        for (const dep of graph(named)) deps.add(dep);
      }
      for (const dir of templatedRepoDirs(text, topDirs)) {
        for (const f of files) if (f.startsWith(`${dir}/`) && f !== test) deps.add(f);
      }
    }
    depMemo.set(test, deps);
    return deps;
  };
  const spawning = (testFile) => SPAWN_RE.test(testText(testFile));
  const tooling = files.filter((f) => /^tooling\/[^/]+\.mjs$/.test(f));
  const wholeProgram = new Set(files.filter((f) => f.startsWith("src/")));
  for (const t of tooling) {
    wholeProgram.add(t);
    for (const dep of graph(t)) wholeProgram.add(dep);
  }
  let namers;
  const testNamers = (testFile) => {
    if (!namers) {
      namers = /* @__PURE__ */ new Map();
      for (const file of files.filter((f) => /^(?:src|tooling)\//.test(f) && CODE_FILE.test(f))) {
        const text = read(file);
        const tokens = [...text.matchAll(PATH_TOKEN_RE)].map((m) => m[0]);
        for (const segs of joinSegmentRuns(text)) for (let i = 0; i < segs.length; i++) tokens.push(segs.slice(i).join("/"));
        for (const raw of tokens) {
          const p = norm(raw).replace(/^(?:\.\.?\/)+/, "");
          if (!p.startsWith("test/")) continue;
          let set = namers.get(p);
          if (!set) namers.set(p, set = /* @__PURE__ */ new Set());
          set.add(file);
        }
      }
    }
    return sorted(namers.get(norm(testFile)) ?? []);
  };
  return { dependencies, spawning, testText, wholeProgram, closureHash: closureHash(root, files, graph), testNamers };
}
function closureHash(root, files, graph = buildImportGraph(root, files)) {
  const available = new Set(files);
  const roots = [...CLOSURE_ROOTS.filter((f) => available.has(f)), ...files.filter((f) => /^tooling\/[^/]+\.mjs$/.test(f))];
  const reach = /* @__PURE__ */ new Set();
  for (const r of roots) {
    reach.add(r);
    for (const f of graph(r)) reach.add(f);
  }
  const hash = createHash("sha256");
  for (const file of sorted(reach)) {
    hash.update(`${file}\0${available.has(file) ? "1" : "0"}\0${sorted(graph(file)).join("\0")}
`);
  }
  return hash.digest("hex");
}
function coverageFiles(reports, root, repoFiles) {
  const out = /* @__PURE__ */ new Set();
  for (const report of reports) {
    const scripts = report?.result;
    if (!Array.isArray(scripts)) continue;
    for (const script of scripts) {
      if (typeof script.url !== "string" || !script.url.startsWith("file:")) continue;
      if (!script.functions?.some((f) => f.ranges?.some((r) => (r.count ?? 0) > 0))) continue;
      let abs;
      try {
        abs = fileURLToPath(script.url.replace(/[?#].*$/, ""));
      } catch {
        continue;
      }
      const rel = relative(root, abs);
      if (!rel || rel.startsWith("..") || isAbsolute(rel)) continue;
      const file = norm(rel);
      if (repoFiles.has(file)) out.add(file);
    }
  }
  return sorted(out);
}
function nameStatusPaths(out) {
  const parts = out.split("\0").filter(Boolean);
  const paths = [];
  for (let i = 0; i < parts.length; ) {
    const status = parts[i++];
    const n = /^[RC]/.test(status) ? 2 : 1;
    for (let k = 0; k < n && i < parts.length; k++) paths.push(parts[i++]);
  }
  return paths;
}
function hasHead(root) {
  try {
    git(root, ["rev-parse", "--verify", "-q", "HEAD"]);
    return true;
  } catch {
    return false;
  }
}
function changedFiles(root, mode = { kind: "worktree" }) {
  const diff = (...args) => nameStatusPaths(git(root, ["diff", "--name-status", "-z", "-M", ...args]));
  const untracked = () => git(root, ["ls-files", "-z", "--others", "--exclude-standard"]).split("\0").filter(Boolean);
  const paths = [];
  if (mode.kind === "staged") {
    paths.push(...diff("--cached"));
  } else {
    if (mode.kind === "base") {
      const base = git(root, ["merge-base", mode.ref, "HEAD"]).trim();
      paths.push(...diff(base, "HEAD"));
    }
    if (hasHead(root)) paths.push(...diff("HEAD"));
    else paths.push(...diff("--cached"), ...diff());
    paths.push(...untracked());
  }
  return sorted(paths.map(norm));
}
function loadImpactMap(path) {
  if (!existsSync2(path)) return null;
  const raw = JSON.parse(readFileSync2(path, "utf8"));
  const commit = typeof raw?.commit === "string" ? raw.commit : "";
  const bad = () => new Error(`invalid impact map ${path}: expected { version, commit, map: { test: { files, complete, commit, closureHash } } }`);
  if (!raw?.map || typeof raw.map !== "object" || Array.isArray(raw.map)) throw bad();
  const strings = (v) => Array.isArray(v) && v.every((s) => typeof s === "string");
  const map = {};
  for (const [test, value] of Object.entries(raw.map)) {
    if (strings(value)) {
      map[norm(test)] = { files: value.map(norm), complete: false, commit, closureHash: "" };
      continue;
    }
    const e = value;
    if (!e || typeof e !== "object" || !strings(e.files)) throw bad();
    map[norm(test)] = {
      files: e.files.map(norm),
      complete: e.complete === true,
      commit: typeof e.commit === "string" ? e.commit : commit,
      closureHash: typeof e.closureHash === "string" ? e.closureHash : ""
    };
  }
  return {
    version: Number(raw.version) || 0,
    commit,
    ...typeof raw.generatedAt === "string" ? { generatedAt: raw.generatedAt } : {},
    ...typeof raw.closureHash === "string" ? { closureHash: raw.closureHash } : {},
    map
  };
}

// src/synthesis/synthesize.ts
var SKIP_SUBJECT = /^(?:(?:merge|revert|bump|format|lint|wip)\b|chore\(deps\):)/i;
var SIG_MIN_LINES = ((raw) => Number.isFinite(raw) && raw > 0 ? raw : 12)(Number(process.env.HUNCH_SIG_MIN_LINES));
var SIG_MIN_BODY = 40;
function isTrivialSubject(meta) {
  return SKIP_SUBJECT.test(meta.subject) && meta.body.trim().length < SIG_MIN_BODY;
}
function isSignificant(meta, a, files) {
  const structural = a.addedSymbols.length + a.removedSymbols.length + a.changedSymbols.length + a.addedDeps.length + a.removedDeps.length;
  if (structural > 0) return true;
  if (a.addedLines + a.removedLines >= SIG_MIN_LINES) return true;
  if (files.length >= 3) return true;
  if (meta.body.trim().length >= SIG_MIN_BODY) return true;
  return false;
}
var NAMES_A_CHOICE = /^(?:feat|perf|refactor|security)\b[^:]*:|^\w+(?:\([^)]*\))?!:/i;
var SETTING_FILE = /\.(?:jsonc?|ya?ml|toml|ini|conf|cfg|properties|env|tf|tfvars|hcl|bicep|gradle|kts|xml|sql|prisma|proto|graphql|rego)$|(?:^|\/)(?:Dockerfile|Containerfile|Makefile|Jenkinsfile|Procfile|Caddyfile|\.env)[^/]*$/i;
var CAUSE = /\b(?:because|since|so that|due to|until|to (?:avoid|prevent|fix|keep|support|allow)|breaks?|broken|conflict(?:s|ing)?|incompatible)\b/i;
function goneFromCode(retired, sha, root) {
  const { by_file: byFile, ...all } = retired;
  if (!all.symbols.length && !all.deps.length) return all;
  if (!byFile) return { ...all, by_file: {} };
  const naming = filesNaming(sha, [...new Set(Object.values(byFile).flat())].slice(0, 200), root);
  const gone = (name) => {
    const files = naming?.get(name);
    return !!files && ![...files].some((f) => !f.startsWith(".hunch/") && codeLanguage(f) !== null && !isTestFile(f) && !isGeneratedPath(f));
  };
  const left = Object.entries(byFile).map(([file, names]) => [file, names.filter(gone)]).filter(([, names]) => names.length);
  return { ...all, by_file: Object.fromEntries(left) };
}
async function syncCommit(store, root, sha, opts = {}) {
  const target = sha || headSha(root);
  if (!target) return { status: "skipped", reason: "no HEAD commit" };
  const meta = commitMeta(target, root);
  if (!meta) return { status: "skipped", reason: "commit not found" };
  if (isTrivialSubject(meta)) return { status: "skipped", reason: `trivial subject: ${meta.subject}` };
  const own = (f) => pathMatchesGlob(f, "**/.hunch/**");
  const files = meta.files.filter((f) => !own(f));
  const ours = hunchOnlyFiles(meta.sha, files, root);
  if (files.length < meta.files.length && files.every((f) => isGroundingPath(f) && ours.has(f))) {
    return { status: "skipped", reason: "commit changes only Hunch's own store (.hunch/**) and its docs, which is circular and never synthesis input" };
  }
  if (files.length && files.every((f) => ours.has(f)) && !files.every(isGroundingPath)) return { status: "skipped", reason: "commit only sets Hunch up" };
  if (commitOnlyRefreshesGrounding(meta.sha, files, root)) {
    return { status: "skipped", reason: "commit only refreshes Hunch-generated grounding (HUNCH:START\u2026END blocks and rules files)" };
  }
  if (/^(?:fixup|squash|amend)! /.test(meta.subject) && !opts.force) return { status: "skipped", reason: `a correction to be folded into another commit: ${meta.subject}` };
  const heads = headsAt(meta.sha, files.filter(needsHead).slice(0, 50), root);
  const substantiveFiles = files.filter((f) => !ours.has(f) && isSubstantive(f, heads.get(f)) && !(f.endsWith(".ipynb") && !notebookChange(meta.sha, f, root)));
  if (substantiveFiles.length && substantiveFiles.every(isSetupPlace) && [...ours].some(isHunchFile)) return { status: "skipped", reason: "commit only sets Hunch up" };
  if (!substantiveFiles.length) return { status: "skipped", reason: "no file someone wrote changed (only generated, vendored, lock, data or key files)" };
  const id = decisionId(meta.sha);
  const home = opts.home ?? store.captureHome(!!opts.private, "decisions");
  const existing = home === "private" ? store.getPrivateRec("decisions", id) : store.json.get("decisions", id);
  if (!store.keepsPersonal("decisions") && store.isPersonal("decisions", id)) {
    return { status: "skipped", reason: `captured while working privately; it stays on this machine until shared (hunch work share ${id})` };
  }
  if (existing && existing.provenance.source.includes("human_confirmed")) {
    return { status: "skipped", reason: "human-confirmed decision exists for this commit", decision: existing };
  }
  if (existing && !opts.force) {
    return {
      status: "skipped",
      reason: "decision already captured for this commit (use --force to re-synthesize)",
      decision: existing
    };
  }
  if (opts.from && home === "public") {
    const carrier = branchCarrying(meta.sha, `.hunch/decisions/${id}.json`, root);
    if (carrier) return { status: "skipped", reason: `already recorded on branch ${carrier}` };
  }
  const patchId = isCompleteRepo(root) ? commitPatchIds([meta.sha], root).get(meta.sha) : void 0;
  if (!opts.force) {
    const moved = followRebase(store, root, meta.sha, patchId, opts.from ? opts.from.branch : currentBranch(root) ?? "");
    const reason = moved && `already recorded as ${moved.decision.id}, before a rebase gave the commit a new id`;
    if (moved && reason) return moved.changed ? { status: "written", reason, decision: moved.decision, provider: "deterministic" } : { status: "skipped", reason, decision: moved.decision };
  }
  const picked = opts.from && patchId && !opts.force ? copyOfPicked(store, root, meta.sha, patchId, opts.from.branch, home) : null;
  if (picked) {
    if (home === "private") store.putPrivate("decisions", picked);
    else store.json.put("decisions", picked);
    return { status: "written", decision: picked, provider: "deterministic", home };
  }
  const covered = commitCoveredBy(substantiveFiles, meta.subject, store.recs("decisions"), Date.now());
  if (covered && !opts.force) {
    return {
      status: "skipped",
      reason: `already covered by ${covered.id} \u2014 "${covered.title}" (recorded ${covered.hoursAgo}h ago, claims ${covered.fileOverlapPct}% of this commit's files; --force to draft anyway)`
    };
  }
  const carried = new Set(meta.files.filter(own).map((f) => /\.hunch\/decisions\/([^/]+)\.json$/.exec(f)?.[1]));
  const code = substantiveFiles.filter((f) => !isTestFile(f) && !/\.(?:mdx?|rst|adoc|txt)$/i.test(f));
  const core = code.length ? code : substantiveFiles;
  const stated = carried.size ? store.recs("decisions").find((d) => carried.has(d.id) && !d.commit && d.status === "accepted" && !d.valid_to && core.filter((f) => d.related_files.includes(f)).length * 2 >= core.length) : void 0;
  if (stated && !opts.force) return { status: "skipped", reason: `already covered by ${stated.id}, which this commit carries: "${stated.title}" (--force to draft anyway)` };
  const secrets = /* @__PURE__ */ new Set();
  const diff = commitDiff(target, root, void 0, secrets);
  if (!opts.force && onlyVersionsMoved(diff, new Set(substantiveFiles)) && (isBotBump(meta.body) || !(CAUSE.test(meta.subject) || messageSaysWhy({ subject: "", body: meta.body }, true)))) return { status: "skipped", reason: "only version numbers changed" };
  const analysis = analyzeDiff(diff, new Set(substantiveFiles));
  const localOnly = store.keepsPersonal("decisions") || (opts.localOnly ?? !!opts.private);
  let said = null;
  const chatOn = hookSwitch("chat_notes", root).value === true;
  if (chatOn && (opts.from || meta.sha === headSha(root))) said = chatFor(root, substantiveFiles, opts.from ? opts.from.branch : currentBranch(root) ?? "");
  const chat = localOnly ? null : said;
  const wantVerify = !localOnly && !!(opts.verify || opts.deep);
  let provider = localOnly ? new DeterministicProvider() : opts.deep ? await selectEnsemble({ root, samples: opts.samples }) ?? await selectProvider({ root }) : opts.force || wantVerify || chat || isSignificant(meta, analysis, substantiveFiles) ? await selectProvider({ root }) : new DeterministicProvider();
  const input = { subject: withoutValues(meta.subject, secrets), body: withoutValues(meta.body, secrets), files: substantiveFiles, diff, analysis };
  if (!localOnly && provider.name !== "deterministic") {
    const pr = await (opts.prContext ?? prContextFor)(root, { sha: meta.sha, subject: meta.subject }, { thread: wantVerify });
    if (pr) input.pr = pr;
  }
  if (chat && provider.name !== "deterministic") input.chat = chat.text;
  const saysWhy = !!input.pr || messageSaysWhy(meta) || diffSaysWhy(diff);
  if (!saysWhy && !chat && !opts.force && !opts.deep && !wantVerify && provider.name !== "deterministic") provider = new DeterministicProvider();
  if (!saysWhy && !said && !opts.force && provider.name === "deterministic" && !NAMES_A_CHOICE.test(meta.subject) && !isFixSubject(meta.subject) && !substantiveFiles.some((f) => SETTING_FILE.test(f)) && !isSignificant(meta, analysis, substantiveFiles)) {
    return { status: "skipped", reason: "a small change, and nobody said why" };
  }
  let draft = await draftDecisionSafe(provider, input);
  if (wantVerify) draft = await verifyDecisionSafe(await selectVerifier({ root }), input, draft);
  const plain = (text) => withoutValues(text, secrets);
  draft = { ...draft, title: plain(draft.title), context: plain(provider.name === "deterministic" ? draft.context : withoutGaps(draft.context)), decision: plain(draft.decision), consequences: draft.consequences.map(plain), alternatives_rejected: draft.alternatives_rejected.map(plain) };
  const actualProvider = draft.fellBackTo ?? provider.name;
  const synthBits = [`provider=${actualProvider}`];
  if (input.pr) synthBits.push(`pr=#${input.pr.number}${input.pr.thread ? "+thread" : ""}`);
  if (input.chat && !draft.fellBackTo) synthBits.push(`chat=${chat.entries}`);
  if (draft.fallbackKind) synthBits.push(`fallback=${draft.fallbackKind}`);
  if (draft.samples) synthBits.push(`samples=${draft.samples}`);
  if (draft.agreement != null) synthBits.push(`agreement=${draft.agreement}`);
  if (draft.grounded != null) synthBits.push(`grounded=${draft.grounded}`);
  else if (draft.verifyOutcome && draft.verifyOutcome !== "applied") synthBits.push(`verify=${draft.verifyOutcome}`);
  if (draft.pruned) synthBits.push(`pruned=${draft.pruned}`);
  const synthEvidence = `synth:${synthBits.join(" ")}`;
  const branch = opts.from ? opts.from.branch : currentBranch(root);
  const branchTag = !branch && opts.from ? [`unmerged:${DETACHED}`] : branch ? [`branch:${branch}`, ...opts.from ? unmergedTag(root, branch) : []] : [];
  const replaces = [...opts.from ? amendsTags(root, meta.sha) : [], ...revertsTags(meta.body)];
  const patchTag = patchId ? [`${PATCH_ID_PREFIX}${patchId}`] : [];
  const origins2 = fixedOrigins(meta.sha, root);
  const earlier = origins2.length ? home === "private" ? store.recs("decisions") : store.json.loadAll("decisions") : [];
  const repairs = [
    ...isFixSubject(meta.subject) ? repairEvidence(origins2, earlier, id) : [],
    ...rewriteEvidence(origins2, earlier, id, (sha2) => linesWritten(sha2, root))
  ];
  const components = store.json.loadAll("components");
  const relatedComponents = components.filter((c) => substantiveFiles.some((f) => c.paths.some((g) => pathMatchesGlob(f, g)))).map((c) => c.id);
  const touchedConstraints = store.json.loadAll("constraints").filter((c) => substantiveFiles.some((f) => scopeCovers(f, c.scope)));
  const constraintNote = touchedConstraints.length ? ` Touches invariant(s): ${touchedConstraints.map((c) => `${c.id} (${c.statement})`).join("; ")}.` : "";
  const decision = {
    id,
    title: draft.title,
    // Auto-synthesized decisions are un-anchored (topic null) — a topic is a human
    // act, never a machine guess. Preserve one an earlier human capture attached.
    topic: existing?.topic ?? null,
    // Auto-trust model: captured memory enters the graph LIVE (accepted = in-force
    // advisory), never a `proposed` draft rotting in a review queue. It grounds and
    // ranks immediately but NEVER blocks — the source stays llm_draft, so the veto /
    // strict gates (which key on human_confirmed, not status) treat it as advisory
    // and its tripwires stay unarmed until a human vouches INLINE (dec_a466655539
    // intact). An existing human status (a deliberate `proposed` roadmap entry, or a
    // `superseded` record) is preserved — re-sync never clobbers a human's intent.
    status: existing?.status ?? "accepted",
    context: draft.context + constraintNote,
    decision: draft.decision,
    consequences: draft.consequences,
    alternatives_rejected: draft.alternatives_rejected,
    // What a person signed or an assistant gave stays; the rest is read from the words when needed.
    rejected_tripwires: keptTripwires(existing ?? void 0, [], draft.alternatives_rejected),
    related_components: relatedComponents,
    related_files: substantiveFiles,
    supersedes: existing?.supersedes ?? null,
    superseded_by: existing?.superseded_by ?? null,
    caused_by_bug: existing?.caused_by_bug ?? null,
    commit: meta.shortSha,
    // Valid-time window is git-anchored: the decision takes effect at its commit
    // date and stays in force until a later decision supersedes it (preserve any
    // window an earlier sync/supersession already set on this same commit's record).
    valid_from: existing?.valid_from ?? meta.date,
    valid_to: existing?.valid_to ?? null,
    // What this commit DELETED — the Regression Guard later matches a re-adding
    // diff against this (recompute from the fresh analysis, even on --force).
    retired: goneFromCode(analysis.retired, meta.sha, root),
    provenance: {
      source: draft.source,
      confidence: draft.confidence,
      evidence: [`commit:${meta.shortSha}`, synthEvidence, ...branchTag, ...substantiveFiles.slice(0, 8), ...patchTag, ...saysWhy || input.chat && !draft.fellBackTo ? [] : [UNSTATED], ...repairs, ...replaces],
      last_verified: (/* @__PURE__ */ new Date()).toISOString()
      // when the Hunch last re-derived this
    },
    date: meta.date
    // the commit date
  };
  if (home === "private") store.putPrivate("decisions", decision);
  else store.json.put("decisions", decision);
  const inMessage = /* @__PURE__ */ new Set();
  proseWithoutSecrets(`${meta.subject}
${meta.body}`, inMessage);
  noteLeftOut(inMessage);
  if (chatOn) forgetChat(root, said);
  else dropChat(root);
  return { status: "written", decision, provider: actualProvider, home, ...draft.fallbackReason ? { fallbackReason: draft.fallbackReason } : {} };
}
function putBugInHome(store, bug, home) {
  return home === "private" ? store.putPrivate("bugs", bug) : store.json.put("bugs", bug);
}
function putConstraintInHome(store, constraint, home) {
  return home === "private" ? store.putPrivate("constraints", constraint) : store.json.put("constraints", constraint);
}
async function recordFailure(store, root, failure, opts = {}) {
  const symbols = store.json.loadAll("symbols");
  const secrets = /* @__PURE__ */ new Set();
  failure = { ...failure, message: proseWithoutSecrets(withoutRoot(failure.message, root), secrets), ...failure.command ? { command: proseWithoutSecrets(failure.command, secrets) } : {} };
  noteLeftOut(secrets);
  const testFile = failure.file ? ownPath(failure.file, root, symbols) : void 0;
  const suspects = rankSuspects(symbols, failure.message, testFile).slice(0, 6);
  const provider = opts.private ? new DeterministicProvider() : await selectProvider({ root });
  const input = {
    test: failure.test,
    message: failure.message,
    // recent commit diff gives the synthesizer context for the root-cause guess
    recentDiff: failure.recentDiff ?? recentDiffFor(root),
    suspects: suspects.map((s) => `${s.name} @ ${s.file}`)
  };
  const draft = await draftBugSafe(provider, input);
  const actualProvider = draft.fellBackTo ?? provider.name;
  const id = bugId(failure.test);
  const home = store.captureHome(!!opts.private, "bugs");
  const known = home === "private" ? store.getPrivateRec("bugs", id) : store.json.get("bugs", id);
  const cameBack = known?.status === "fixed" || known?.status === "regressed";
  const prior = findRecurrence(store, `${draft.title} ${draft.symptom} ${draft.root_cause}`, /* @__PURE__ */ new Set([id, ...opts.together ?? []]), home);
  const suspected = suspects.length || !testFile ? suspects.map((s) => s.file) : testedFiles(testFile, root);
  const affectedFiles = [.../* @__PURE__ */ new Set([...suspected, ...testFile ? [testFile] : []])];
  const bug = {
    id,
    title: known?.title ?? draft.title,
    symptom: draft.symptom,
    root_cause: known?.root_cause || draft.root_cause,
    severity: draft.severity,
    status: cameBack ? "regressed" : known?.status ?? "open",
    affected_files: affectedFiles,
    affected_symbols: suspects.map((s) => s.id),
    lineage: {
      introduced_commit: known?.lineage.introduced_commit ?? null,
      detected: failure.test,
      fixed_commit: known?.lineage.fixed_commit ?? null,
      recurrence_of: prior?.id ?? known?.lineage.recurrence_of ?? null,
      spawned_decision: known?.lineage.spawned_decision ?? null,
      spawned_constraint: known?.lineage.spawned_constraint ?? null
    },
    provenance: known?.provenance.source.split("+").includes("human_confirmed") ? known.provenance : {
      source: draft.source,
      confidence: draft.confidence,
      evidence: [`test:${failure.test}`, ...failure.command ? [`${RUN_WITH}${failure.command.replace(/\s+/g, " ").trim()}`.slice(0, 200)] : [], ...affectedFiles.slice(0, 6)]
    }
  };
  putBugInHome(store, bug, home);
  const touched = /* @__PURE__ */ new Set([home]);
  let constraint;
  let constraintKept = false;
  if (shouldPromoteConstraint(draft.severity, bug.root_cause, !!prior || cameBack)) {
    const constraintHome = store.captureHome(!!opts.private, "constraints");
    ({ constraint, kept: constraintKept } = promoteConstraint(store, bug, constraintHome, !!prior || cameBack, !!opts.byPerson));
    touched.add(constraintHome);
    bug.lineage.spawned_constraint = constraint.id;
    putBugInHome(store, bug, home);
  }
  const componentHome = store.captureHome(!!opts.private, "components");
  if (!store.keepsPersonal("bugs")) {
    raiseFragility(store, affectedFiles, componentHome);
    touched.add(componentHome);
  }
  return { status: "written", bug, constraint, constraintKept, provider: actualProvider, touchedHomes: [...touched] };
}
function testCaptureSummary(results, fixed, suiteStatus) {
  const recurrences = results.filter((r) => r.bug.lineage.recurrence_of || r.bug.status === "regressed").length;
  const promotedRules = results.filter((r) => r.constraint && !r.constraintKept);
  const drafts = promotedRules.filter((r) => r.constraint.status === "draft").length;
  const promoted = promotedRules.length ? `${promotedRules.length} constraint(s) promoted${drafts ? ` (${drafts} awaiting \`hunch review --confirm\`)` : ""}` : "0 constraints promoted";
  return `${suiteStatus === 0 ? "\u2713 suite passed" : "\u2717 suite failed"} \u2014 ${results.length} bug(s) captured (${recurrences} recurrence, ${promoted}), ${fixed} resolved.`;
}
async function captureTestRun(store, root, input) {
  const { report, status } = input;
  const failures2 = report.failures;
  const unread = status !== 0 && !failures2.length;
  const results = [];
  const touchedHomes = /* @__PURE__ */ new Set();
  const together = new Set(failures2.map((f) => bugId(f.test)));
  for (const f of failures2) {
    const r = await recordFailure(store, root, { ...f, command: input.cmd }, { private: input.private, byPerson: input.byPerson, together });
    r.touchedHomes.forEach((home2) => touchedHomes.add(home2));
    results.push({ bug: r.bug, constraint: r.constraint, constraintKept: r.constraintKept });
  }
  let sha = null;
  try {
    sha = headSha(root);
  } catch {
  }
  const fixed = [];
  const home = store.captureHome(!!input.private, "bugs");
  for (const name of /* @__PURE__ */ new Set([...report.passed, ...passedUnnamed(store, home, report, status === 0 && (report.recognized || summaryResult(input.output) === true), input.cmd)])) {
    const b = home === "private" ? store.getPrivateRec("bugs", bugId(name)) : store.json.get("bugs", bugId(name));
    if (b && (b.status === "open" || b.status === "regressed")) {
      const origin = !b.lineage.introduced_commit && sha && isFixSubject(commitMeta(sha, root)?.subject ?? "") ? mainOrigins(fixedOrigins(sha, root))[0]?.sha : void 0;
      const resolved = { ...b, status: "fixed", lineage: { ...b.lineage, fixed_commit: sha, ...origin ? { introduced_commit: origin } : {} } };
      putBugInHome(store, resolved, home);
      touchedHomes.add(home);
      fixed.push(resolved);
    }
  }
  return { results, fixed, unread, touchedHomes: [...touchedHomes] };
}
var RUN_WITH = "run:";
function passedUnnamed(store, home, report, green, cmd) {
  const command = cmd.replace(/\s+/g, " ").trim(), groups = report.passedGroups ?? [];
  const chosen = /::|\s(?:-k|-m|-run|-t|-e|--(?:filter|only|testNamePattern|grep|example|exact|tests?|deselect))(?:[=\s]|$)|-Dtest=/.test(command.replace(/^\S+ -m \S+/, ""));
  return store.recsInHome("bugs", home).filter((b) => b.status === "open" || b.status === "regressed").flatMap((b) => {
    const test = b.lineage.detected ?? "";
    if (!test) return [];
    if (!chosen && groups.some((g) => test.startsWith(`${g}::`) || test.startsWith(`${g}.`))) return [test];
    const before = b.provenance.evidence.find((e) => e.startsWith(RUN_WITH))?.slice(RUN_WITH.length);
    return green && !report.partial && before && (before === command || !chosen && before.startsWith(`${command} `)) ? [test] : [];
  });
}
function shouldPromoteConstraint(severity, rootCause, isRecurrence) {
  if (isRecurrence) return true;
  const severe = severity === "high" || severity === "critical";
  return severe && rootCause.trim().length > 0;
}
function shouldBlockOnPromotion(severity, affectedFiles, isRecurrence) {
  return severity === "critical" && affectedFiles.length > 0 && isRecurrence;
}
function promoteConstraint(store, bug, home, isRecurrence, byPerson) {
  const scope = bug.affected_files.length ? bug.affected_files : ["**"];
  const blocking = shouldBlockOnPromotion(bug.severity, bug.affected_files, isRecurrence);
  const statement = `Regression guard: "${bug.title}" must not recur.`;
  const con = {
    id: constraintId(statement),
    type: bug.severity === "critical" ? "security" : "correctness",
    statement,
    scope,
    severity: blocking ? "blocking" : "warning",
    enforcement: "advisory_v1",
    match: null,
    forbids: null,
    rationale: `Derived from ${bug.id}: ${bug.root_cause || bug.symptom}`,
    source_decision: null,
    violations: [],
    // Without a verified person the promoted guard is a draft: it warns but never blocks until approved.
    status: byPerson ? "active" : "draft",
    valid_from: (/* @__PURE__ */ new Date()).toISOString(),
    valid_to: null,
    provenance: { source: "derived", confidence: Math.min(0.9, bug.provenance.confidence + 0.2), evidence: [`bug:${bug.id}`] }
  };
  if (!byPerson) {
    const existing = store.recsInHome("constraints", home).find((r) => r.id === con.id) ?? store.getRec("constraints", con.id);
    if (existing) return { constraint: existing, kept: true };
    if (store.json.hasRecordFile("constraints", con.id) || store.hasPrivateRecordFile("constraints", con.id)) {
      return { constraint: { ...con, status: "unknown" }, kept: true };
    }
  }
  return { constraint: putConstraintInHome(store, con, home), kept: false };
}
function raiseFragility(store, files, home) {
  if (store.keepsPersonal("bugs")) return;
  const target = new Map(store.recsInHome("components", home).map((component) => [component.id, component]));
  const components = home === "private" ? [...store.recsInHome("components", "public"), ...[...target.values()].filter((component) => !store.json.get("components", component.id))] : [...target.values()];
  for (const base of components) {
    const prior = target.get(base.id);
    const paths = base.paths;
    if (files.some((f) => paths.some((g) => pathMatchesGlob(f, g)))) {
      const current = Math.max(base.fragility, prior?.fragility ?? 0);
      const next = Math.min(1, Math.round((current + 0.1) * 100) / 100);
      if (!prior || next !== prior.fragility) {
        const updated = {
          ...base,
          ...prior ?? {},
          kind: base.kind,
          name: base.name,
          paths,
          fragility: next,
          updated_at: (/* @__PURE__ */ new Date()).toISOString()
        };
        if (home === "private") store.putPrivate("components", updated);
        else store.json.put("components", updated);
      }
    }
  }
}
function withoutRoot(text, root) {
  let real = root;
  try {
    real = realpathSync.native(root);
  } catch {
  }
  for (const dir of /* @__PURE__ */ new Set([root, real])) {
    const path = dir.split(/[\\/]+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\\\/]+");
    text = text.replace(new RegExp(`(?<![\\w.-])(?:file:/{2,3})?${path}[\\\\/]+`, "g"), "");
  }
  return text;
}
function ownPath(printed, root, symbols) {
  const path = printed.replace(/\\/g, "/").replace(/^\.\//, "");
  const rel = path.startsWith(`${root.replace(/\\/g, "/")}/`) ? path.slice(root.length + 1) : path;
  if (!rel.startsWith("/") && existsSync3(join3(root, rel)) && !rel.split("/").includes("..")) return rel;
  const hits = new Set(symbols.map((s) => s.file).filter((f) => rel === f || f.endsWith(`/${rel}`) || rel.endsWith(`/${f}`)));
  return hits.size === 1 ? [...hits][0] : void 0;
}
function testedFiles(testFile, root) {
  let source = "";
  try {
    source = readFileSync3(join3(root, testFile), "utf8");
  } catch {
    return [];
  }
  const files = importSpecifiers(source).flatMap((spec) => relativeImportCandidates(testFile, spec).find((f) => statSync(join3(root, f), { throwIfNoEntry: false })?.isFile()) ?? []);
  return [...new Set(files)].filter((f) => !isTestFile(f)).slice(0, 6);
}
var CODE_NAME = /[a-z][A-Z]|_[A-Za-z]|^[A-Z][a-z]+[A-Z]|\d/;
function rankSuspects(symbols, message, testFile) {
  const words = new Set(message.match(/[A-Za-z_$][\w$]*/g) ?? []), called = new Set([...message.matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)].map((m) => m[1]));
  const paths = (message.match(/[\w@.\-/\\]+\.\w+(?=[:"'),\s]|$)/g) ?? []).map((p) => p.replace(/\\/g, "/").replace(/^\.\//, ""));
  const inStack = /* @__PURE__ */ new Map();
  const shown = (file) => {
    let hit = inStack.get(file);
    if (hit === void 0) inStack.set(file, hit = paths.some((p) => p === file || p.endsWith(`/${file}`)));
    return hit;
  };
  const named = (name) => words.has(name) && (CODE_NAME.test(name) || name.length >= 4 && called.has(name) && !STOPWORDS.has(name.toLowerCase()));
  const found = symbols.filter((s) => s.file !== testFile && !isTestFile(s.file)).map((s) => ({ s, score: (named(s.name) ? 5 : 0) + (shown(s.file) ? 3 : 0) })).filter((x) => x.score);
  const best = Math.max(0, ...found.map((x) => x.score));
  return found.filter((x) => best < 8 || x.score === best || x.score === 5).sort((a, b) => b.score - a.score || (b.s.metrics.churn_90d + 1) * (b.s.metrics.fan_in + 1) - (a.s.metrics.churn_90d + 1) * (a.s.metrics.fan_in + 1)).map((x) => x.s);
}
var STOPWORDS = /* @__PURE__ */ new Set([
  "test",
  "failure",
  "error",
  "the",
  "a",
  "an",
  "and",
  "or",
  "of",
  "to",
  "in",
  "on",
  "for",
  "with",
  "is",
  "was",
  "after",
  "before",
  "returned",
  "return",
  "valid",
  "expected",
  "actual",
  // deterministic-provider / path boilerplate
  "spec",
  "suspected",
  "src",
  "lib",
  "index",
  "unknown",
  "available",
  "llm",
  // generic JS/test filler
  "threw",
  "throws",
  "thrown",
  "null",
  "undefined",
  "property",
  "object",
  "cannot",
  "read",
  "value",
  "failed",
  "assert",
  "assertion",
  "function",
  "type",
  "string",
  "number"
]);
function stripPaths(text) {
  return text.replace(/suspected in:\s*[\w$]+\s*@[^\n]*/gi, " ").replace(/@\s*\S+/g, " ").replace(/[\w./-]+\.(ts|tsx|js|jsx|mts|cts)\b/g, " ");
}
function salientTerms(text) {
  const out = /* @__PURE__ */ new Set();
  for (const t of stripPaths(text).toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []) {
    if (t.length > 2 && !STOPWORDS.has(t)) out.add(t);
  }
  return out;
}
function findRecurrence(store, text, exclude, home) {
  const want = salientTerms(text);
  if (want.size === 0) return void 0;
  let best;
  let bestScore = 0;
  for (const b of [...store.recsInHome("bugs", home), ...store.keepsPersonal("bugs") ? store.personalRecs("bugs") : []]) {
    if (exclude.has(b.id)) continue;
    const have = salientTerms(`${b.title} ${b.symptom} ${b.root_cause}`);
    if (have.size === 0) continue;
    let shared = 0;
    for (const t of want) if (have.has(t)) shared++;
    const jaccard = shared / (want.size + have.size - shared);
    const minSize = Math.min(want.size, have.size);
    const minShared = jaccard >= 0.8 ? 2 : Math.max(3, Math.ceil(0.5 * minSize));
    if (shared >= minShared && jaccard >= 0.4 && jaccard > bestScore) {
      best = b;
      bestScore = jaccard;
    }
  }
  return best;
}
function recentDiffFor(root) {
  const head = headSha(root);
  return head ? commitDiff(head, root, 12e3) : "";
}
var UNUSABLE_OUTPUT_RETRIES = 1;
async function sampleUntilUsable(draft) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await draft();
    } catch (err) {
      if (!(err instanceof UnusableOutputError) || attempt >= UNUSABLE_OUTPUT_RETRIES) throw err;
    }
  }
}
function fallbackKindOf(err) {
  return err instanceof UnusableOutputError ? err.kind : "provider-error";
}
function fallbackReasonOf(err) {
  if (err instanceof UnusableOutputError) return `${err.message}, ${UNUSABLE_OUTPUT_RETRIES + 1} attempts`;
  return err instanceof Error ? err.message : String(err);
}
async function draftDecisionSafe(provider, input) {
  try {
    return await sampleUntilUsable(() => provider.draftDecision(input));
  } catch (err) {
    const fallback = await new DeterministicProvider().draftDecision(input);
    return { ...fallback, fellBackTo: "deterministic", fallbackReason: fallbackReasonOf(err), fallbackKind: fallbackKindOf(err) };
  }
}
async function draftBugSafe(provider, input) {
  try {
    return await sampleUntilUsable(() => provider.draftBug(input));
  } catch (err) {
    const fallback = await new DeterministicProvider().draftBug(input);
    return { ...fallback, fellBackTo: "deterministic", fallbackReason: fallbackReasonOf(err) };
  }
}

export {
  writeMcpJson,
  installClaudeHooks,
  renewClaudeHooks,
  SLASH_COMMAND_FILES,
  writeSlashCommands,
  refreshSlashCommands,
  selectTests,
  listRepoFiles,
  discoverTests,
  buildImportGraph,
  testDependencyModel,
  coverageFiles,
  changedFiles,
  loadImpactMap,
  syncCommit,
  recordFailure,
  testCaptureSummary,
  captureTestRun
};
