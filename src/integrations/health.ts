/** Repository integration checks. Configuration is evidence of wiring, never
 * evidence that a host delivered context or enforced a decision. */
import { existsSync, readFileSync, lstatSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parse as parseToml } from "smol-toml";
import { parseJsonc, withoutBom } from "../core/jsonc.js";
import { writeFileAtomic } from "../core/io.js";
import { isNewerVersion } from "../core/newerVersion.js";
import { HUNCH_VERSION } from "../core/version.js";
import { readConfig } from "../core/config.js";
import { hunchPaths } from "../core/paths.js";
import { readHookObservations, type HookObservation } from "../core/hookObservations.js";
import { contextTiming, type HookProvider } from "../core/agenthook.js";
import { HOOK_LAUNCHER_FILE, claudeHookLauncherCommand, HOOK_LAUNCHER_MARKER, LEGACY_HOOK_LAUNCHER_FILE, isLauncherHookCommand, isShape1LauncherHookCommand, isLegacyLauncherHookCommand, bootstrapRunsLauncher, declaredLauncherPin, launcherIsCurrent, launcherPinOf, ownsLauncherText, renderHookLauncher } from "./hookLauncher.js";
import { isHunchHookCommand, isServerHook } from "./hookmatch.js";
import { GIT_ASK_TIMEOUT_MS } from "./gitignore.js";

/** Normalized hook events that prove each capability was delivered by the host. */
const CAPABILITY_EVIDENCE: Record<Exclude<Capability, "mcp">, readonly string[]> = {
  context: ["SessionStart", "UserPromptSubmit"],
  "edit-blocking": ["PreToolUse"],
  // A successful PostToolUse only proves that the post hook ran. A provider
  // may instead include an explicit failure status in that same event.
  "failure-capture": ["PostToolUseFailure", "PostToolUse"],
  compaction: ["PreCompact"],
};
const OBSERVATION_FRESH_MS = 30 * 86_400_000;

export const CAPABILITIES = ["mcp", "context", "edit-blocking", "failure-capture", "compaction"] as const;
export type Capability = typeof CAPABILITIES[number];
export type HealthStatus = "verified" | "advisory-only" | "unsupported" | "untested";
export const HARNESSES = {
  claude: { mcp: ".mcp.json", hooks: ".claude/settings.json", key: "mcpServers", events: ["SessionStart", "PreToolUse", "PostToolUseFailure", "PreCompact"] },
  codex: { mcp: ".codex/config.toml", hooks: ".codex/hooks.json", key: "hooks", events: ["SessionStart", "PreToolUse", "PostToolUse", "PreCompact"] },
  cursor: { mcp: ".cursor/mcp.json", hooks: ".cursor/hooks.json", key: "mcpServers", events: ["sessionStart", "preToolUse", "postToolUse", "preCompact"] },
  vscode: { mcp: ".vscode/mcp.json", hooks: ".github/hooks/hunch.json", key: "servers", events: ["SessionStart", "PreToolUse", "PostToolUse", "PreCompact"] },
  windsurf: { mcp: ".windsurf/mcp_config.json", hooks: ".windsurf/hooks.json", key: "mcpServers", events: ["", "pre_write_code", "post_run_command", ""] },
  antigravity: { mcp: ".agents/mcp_config.json", hooks: ".agents/hooks.json", key: "mcpServers", events: ["PreInvocation", "PreToolUse", "PostToolUse", ""] },
} as const;
export type Harness = keyof typeof HARNESSES;
/** Hooks Hunch did not install before 2.2.0: an older setup keeps working without them. */
const SINCE_2_2: ReadonlySet<string> = new Set(["cursor:preCompact", "vscode:PreCompact", "antigravity:PostToolUse"]);
/** Devin Desktop (formerly Windsurf) reads workspace hooks from .devin/hooks.json
 * and falls back to the legacy .windsurf/hooks.json only when that file is absent
 * or defines no hooks (docs.devin.ai/desktop/cascade/hooks, #494). */
export const DEVIN_HOOKS = ".devin/hooks.json";
/** Devin's current file: the event map itself, without a `hooks` key. */
export const DEVIN_V1_HOOKS = ".devin/hooks.v1.json";

/** Whether this repository runs Hunch from the host's own hook settings. Fails to "no". */
export function hasOwnHooks(root: string, host: HookProvider): boolean {
  const file = host === "devin" ? DEVIN_V1_HOOKS : HARNESSES[host].hooks;
  try {
    const text = readFileSync(join(root, file), "utf8");
    if (new RegExp(`--provider\\W+${host}\\b`).test(text)) return true;
    // Claude Code's command is the bare `hook`, without a provider.
    return host === "claude" && commandsIn(parseJsonc(text)).some((c) => isHunchHookCommand(c, false));
  } catch { return false; }
}
function commandsIn(node: unknown): string[] {
  if (!node || typeof node !== "object") return [];
  return Object.entries(node).flatMap(([k, v]) => (k === "command" && typeof v === "string" ? [v] : commandsIn(v)));
}
/** Whether it runs Hunch from any assistant's hook settings: some assistants run another one's. */
export function hasAnyHooks(root: string): boolean {
  return ([...Object.keys(HARNESSES), "devin"] as HookProvider[]).some((host) => hasOwnHooks(root, host));
}

/** The hooks file the host actually reads, so doctor inspects the active one. */
export function activeHooksFile(root: string, harness: Harness): string {
  const legacy = HARNESSES[harness].hooks;
  if (harness !== "windsurf" || !existsSync(join(root, DEVIN_HOOKS))) return legacy;
  try {
    const hooks = (parseJsonc(readFileSync(join(root, DEVIN_HOOKS), "utf8")) as Obj | null)?.hooks;
    if (hooks && typeof hooks === "object" && Object.values(hooks).some(v => Array.isArray(v) && v.length > 0)) return DEVIN_HOOKS;
    return legacy;
  } catch {
    // An unparseable .devin/hooks.json is reported against itself, not masked.
    return DEVIN_HOOKS;
  }
}
type Obj = Record<string, unknown>;
export interface HealthIssue { file: string; code: string; detail: string }
export interface HarnessHealth {
  harness: Harness;
  capabilities: Record<Capability, { status: HealthStatus; detail: string }>;
}
export interface IntegrationHealth {
  schema: "hunch.integration-health/1";
  expectedVersion: string;
  scope: "repository-config";
  issues: HealthIssue[];
  harnesses: HarnessHealth[];
  /** Advisory findings that never fail a check (hooks still work, only slower). */
  notes: string[];
  /** Every exact Hunch pin found in repository launch config, once per file+version. */
  pins: Array<{ file: string; version: string }>;
}
const exactVersion = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const pinPattern = /@davesheffer\/hunch@([^\s"'\],;]+)/g;
const object = (v: unknown): Obj => {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("expected a configuration object");
  return v as Obj;
};
function evidenceFor(capability: Exclude<Capability, "mcp">, harness: Harness, observed: HookObservation[], expectedVersion: string): HookObservation | undefined {
  const matches = observed.filter(o => o.provider === harness && (
    capability !== "failure-capture"
      ? CAPABILITY_EVIDENCE[capability].includes(o.event)
      : o.event === "PostToolUseFailure" || (o.event === "PostToolUse" && o.outcome === "failure")
  ));
  // A stale row must not hide a fresh result recorded by a newer hook. Keep a
  // matching stale row as the fallback so the caller can explain why it is not
  // verified rather than treating the evidence as absent.
  return matches.find(o => o.version === expectedVersion && Date.now() - Date.parse(o.at) <= OBSERVATION_FRESH_MS) ?? matches[0];
}
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}
function hookCommands(value: unknown, includeDisabled = false): string[] {
  if (Array.isArray(value)) return value.flatMap(v => hookCommands(v, includeDisabled));
  if (!value || typeof value !== "object") return [];
  const obj = value as Obj;
  if ((!includeDisabled && obj.enabled === false) || (obj.type !== undefined && obj.type !== "command")) return [];
  const command = typeof obj.command === "string" ? obj.command : "";
  const own = publishedHookCommand(command) !== undefined || isLauncherHookCommand(command) || /(?:dist|src)[\\/]+cli[\\/]+index\.(?:js|ts)/.test(command)
    && /\s"?hook"?(?:\s+"?--provider"?\s+"?[a-z]+"?)?\s*$/.test(command);
  return [...(own ? [command] : []), ...(obj.hooks ? hookCommands(obj.hooks, includeDisabled) : [])];
}

/** Whether an event's entries ask Hunch's tool server (serverHooks.ts). */
const asksServer = (entries: unknown): boolean => Array.isArray(entries) && entries.some((e) => Array.isArray((e as Obj | null)?.hooks) && ((e as Obj).hooks as unknown[]).some(isServerHook));

/** The per-shell spellings of a Copilot hook's own command (providers.ts writeVscodeHooks). */
function shellVariants(value: unknown): string[] {
  return (Array.isArray(value) ? value : []).flatMap((entry) => {
    const { command, bash, powershell } = (entry ?? {}) as Obj;
    if (typeof command !== "string" || !hookCommands(entry, true).length) return [];
    return [bash, powershell].filter((v): v is string => typeof v === "string" && v.startsWith(command));
  });
}

/** Recognize only generated npm commands, including their legacy quoted form.
 * Never normalize a wrapper, shell expression, or another program's arguments. */
function publishedHookCommand(command: string): string | undefined {
  const parts = command.trim().match(/"[^"\\]*"|'[^']*'|[^\s"'\\]+/g);
  if (!parts || parts.join(" ") !== command.trim().replace(/\s+/g, " ")) return undefined;
  const tokens = parts.map(p => /^["']/.test(p) ? p.slice(1, -1) : p);
  if (tokens.some(token => /\s/.test(token))) return undefined;
  const bare = tokens.join(" ");
  return /^npx(?:\.cmd)? (?:-y|--yes) --package=(?:hunch-exact@npm:)?@davesheffer\/hunch@[0-9A-Za-z.+-]+ (?:-- )?hunch (?:mcp )?hook(?: --provider [a-z]+)?$/.test(bare) ? bare : undefined;
}
function misroutedHook(command: string): boolean {
  return publishedHookCommand(command)?.includes(" hunch mcp hook") ?? false;
}
/** Pin repair is restricted to Hunch's marker-owned TOML block. */
function codexBlock(raw: string): string {
  const start = "# >>> hunch mcp (managed) >>>";
  const end = "# <<< hunch mcp <<<";
  if (raw.split(start).length !== 2 || raw.split(end).length !== 2) throw new Error("managed Hunch TOML block missing or duplicated; run hunch init after reviewing custom configuration");
  const begin = raw.indexOf(start), finish = raw.indexOf(end);
  if (finish < begin) throw new Error("malformed managed Hunch TOML block");
  const block = raw.slice(begin + start.length, finish);
  if ((raw.match(/^\s*\[mcp_servers\.hunch\]/gm) ?? []).length !== 1) throw new Error("missing or duplicate Hunch MCP table");
  if (!/^\s*\[mcp_servers\.hunch\]\s*$/m.test(block)) throw new Error("Hunch table is outside its managed block");
  return block;
}
export function readLauncher(root: string, harness: Harness): { command: string; args: string[]; customEnvironment: boolean } {
  const spec = HARNESSES[harness];
  const raw = readFileSync(join(root, spec.mcp), "utf8");
  let config: Obj;
  if (harness === "codex") {
    config = object(object(parseToml(raw).mcp_servers).hunch);
  } else {
    config = object(object(object(parseJsonc(raw))[spec.key]).hunch);
  }
  if (config.enabled === false || config.disabled === true) throw new Error("Hunch MCP server is disabled");
  if (typeof config.command !== "string" || !config.command.trim() || !Array.isArray(config.args) || !config.args.every(a => typeof a === "string")) throw new Error("expected a local stdio command and string arguments");
  return { command: config.command, args: config.args as string[], customEnvironment: ["env", "env_vars", "cwd"].some(key => config[key] !== undefined) };
}
export function expectedVersion(root: string): string {
  const file = join(root, "package.json");
  if (!existsSync(file)) return HUNCH_VERSION;
  const manifest = object(JSON.parse(withoutBom(readFileSync(file, "utf8"))));
  const declarations = [manifest.dependencies, manifest.devDependencies, manifest.optionalDependencies]
    .filter(Boolean).map(object).map(deps => deps["@davesheffer/hunch"]).filter(v => v !== undefined);
  if (new Set(declarations).size > 1) throw new Error("conflicting Hunch dependency versions");
  const version = declarations[0] ?? (manifest.name === "@davesheffer/hunch" ? manifest.version : HUNCH_VERSION);
  if (typeof version !== "string" || !exactVersion.test(version)) throw new Error("pin @davesheffer/hunch to an exact version in package.json before checking integrations");
  return version;
}

export function inspectIntegrations(root: string, selected?: Harness): IntegrationHealth {
  const report: IntegrationHealth = { schema: "hunch.integration-health/1", expectedVersion: HUNCH_VERSION, scope: "repository-config", issues: [], notes: [], harnesses: [], pins: [] };
  try { report.expectedVersion = expectedVersion(root); }
  catch (e) { report.issues.push({ file: "package.json", code: "dependency-version", detail: (e as Error).message }); }
  const firmness = readConfig(hunchPaths(root)).firmness;
  const recordPins = (file: string, values: string[]) => {
    for (const value of values) {
      const pins = [...value.matchAll(pinPattern)];
      if (value.includes("@davesheffer/hunch") && !pins.length) report.issues.push({ file, code: "unpinned-package", detail: "Hunch npm launcher has no exact version; run hunch init with the intended version" });
      for (const [, version = ""] of pins) {
        // One finding per file and version, however often the pin repeats (the bootstrap carries it twice).
        if (report.pins.some(p => p.file === file && p.version === version)) continue;
        report.pins.push({ file, version });
        if (version !== report.expectedVersion) report.issues.push({ file, code: "version-drift", detail: isNewerVersion(version, HUNCH_VERSION) ? `Hunch ${version} is newer than the ${HUNCH_VERSION} that runs here; run hunch update`
          : isNewerVersion(version, report.expectedVersion) ? `Hunch ${version} is newer than the ${report.expectedVersion} in package.json; run hunch update`
          : `Hunch ${version} differs from expected ${report.expectedVersion}; run hunch integrations repair-pins` });
      }
    }
  };
  // The bootstrap hook command runs the committed launcher only when it is present and
  // ours; otherwise every hook pays the npx fallback. Its pin drifts like any other.
  let launcherChecked = false;
  const checkLauncher = () => {
    if (launcherChecked) return;
    launcherChecked = true;
    const path = join(root, HOOK_LAUNCHER_FILE);
    if (!existsSync(path)) {
      report.notes.push(`${HOOK_LAUNCHER_FILE} is missing, so every hook runs the slower pinned npx fallback; run hunch update and commit it`);
      return;
    }
    let text = "";
    try { text = readFileSync(path, "utf8"); } catch (e) {
      report.notes.push(`${HOOK_LAUNCHER_FILE} is unreadable (${(e as Error).message}), so hooks run the slower pinned npx fallback`);
      return;
    }
    if (!ownsLauncherText(text) && bootstrapRunsLauncher(text)) {
      // Not Hunch's to rewrite, yet the frozen bootstrap (indexOf marker) runs it on every hook.
      const declared = declaredLauncherPin(text);
      if (declared !== null) recordPins(HOOK_LAUNCHER_FILE, [`@davesheffer/hunch@${declared}`]);
      report.issues.push({ file: HOOK_LAUNCHER_FILE, code: "hook-launcher", detail: `mentions ${HOOK_LAUNCHER_MARKER} off its header line, so Hunch will not refresh it, but the hook bootstrap still runs it on every hook${declared !== null ? ` (it pins ${declared})` : ""}; restore the header line (or delete the file) and run hunch init, or remove every ${HOOK_LAUNCHER_MARKER} mention to use the pinned npx fallback` });
      return;
    }
    if (!ownsLauncherText(text)) {
      report.notes.push(`${HOOK_LAUNCHER_FILE} has no ${HOOK_LAUNCHER_MARKER} header line, so it is yours and hooks run the slower pinned npx fallback; delete it and run hunch init to restore the fast path`);
      return;
    }
    // Header-owned (as init, repair-pins and uninstall treat it) but without a readable pin.
    const first = report.issues.length;
    const pin = launcherPinOf(text);
    if (pin === null) {
      report.issues.push({ file: HOOK_LAUNCHER_FILE, code: "hook-launcher", detail: `carries the ${HOOK_LAUNCHER_MARKER} marker but no readable pin; run hunch integrations repair-pins to regenerate it` });
    } else {
      recordPins(HOOK_LAUNCHER_FILE, [`@davesheffer/hunch@${pin}`]);
      if (!launcherIsCurrent(text)) report.issues.push({ file: HOOK_LAUNCHER_FILE, code: "hook-launcher", detail: "modified, or written by an older Hunch template; run hunch integrations repair-pins to regenerate it" });
    }
    // repair-pins never rewrites through a symlink (it skips the launcher), so pointing
    // at it would loop forever: name the manual fix instead.
    let linked = false;
    try { linked = lstatSync(path).isSymbolicLink() || lstatSync(dirname(path)).isSymbolicLink(); } catch { linked = false; }
    if (linked) for (const issue of report.issues.slice(first)) {
      issue.detail = issue.detail.replace(/; run hunch integrations repair-pins.*$/, `; it or its directory is a symlink, which repair-pins never writes through: re-create it as a regular file in a real directory (delete it, then run hunch init)`);
    }
  };
  // Machine-local runtime evidence; an unreadable ledger simply leaves hooks untested.
  let observed: HookObservation[] = [];
  try { observed = readHookObservations(root); } catch { observed = []; }
  for (const harness of selected ? [selected] : Object.keys(HARNESSES) as Harness[]) {
    const spec = HARNESSES[harness];
    const hooksFile = activeHooksFile(root, harness);
    if (!selected && !existsSync(join(root, spec.mcp)) && (!hooksFile || !existsSync(join(root, hooksFile)))) continue;
    const capabilities = Object.fromEntries(CAPABILITIES.map(c => [c, { status: "untested", detail: "No runtime evidence" }])) as HarnessHealth["capabilities"];
    report.harnesses.push({ harness, capabilities });
    const mcpPath = join(root, spec.mcp);
    const hooksFileExists = Boolean(hooksFile && existsSync(join(root, hooksFile)));
    let mcpEntryAbsent = false;
    try { lstatSync(mcpPath); }
    catch (e) { mcpEntryAbsent = (e as NodeJS.ErrnoException).code === "ENOENT"; }
    try {
      const launcher = readLauncher(root, harness);
      recordPins(spec.mcp, [launcher.command, ...launcher.args]);
      capabilities.mcp.detail = `Configured locally; run \`hunch integrations check --probe --harness ${harness}\` to verify a fresh server, then reconnect the host`;
    } catch (e) {
      // A harness can be detected here via its hooks file alone —
      // some hooks files are deliberately committed while their MCP config is
      // a per-clone, gitignored scaffold (e.g. this repo's own
      // .windsurf/hooks.json). On a fresh checkout that config simply doesn't
      // exist yet, which is a "not configured on this machine" state, not a
      // repository-level misconfiguration — it must stay `untested`
      // (informational, matching every other not-yet-evidenced capability
      // here), not a hard `issues` entry that fails `hunch doctor` on every
      // clone forever. A file that EXISTS but is malformed/disabled/
      // unreadable in some other way is still a genuine issue.
      // lstat distinguishes a truly absent per-machine file from a dangling
      // symlink. The latter is a broken configuration and must remain loud.
      const notConfiguredHere = !selected && hooksFileExists && mcpEntryAbsent && (e as NodeJS.ErrnoException).code === "ENOENT";
      if (!notConfiguredHere) report.issues.push({ file: spec.mcp, code: "mcp-config", detail: (e as Error).message });
      capabilities.mcp.detail = notConfiguredHere
        ? "Not configured on this machine — a hooks file exists, but no local MCP config exists yet; run `hunch init` or set up this host"
        : "MCP configuration disabled, invalid, or outside supported inspection format";
    }
    let events: Obj = {};
    let disabled = false;
    // A hooks file that was never written is a coverage gap (the adapter is
    // not installed), not configuration drift: report it, never fail on it.
    // `--require` still refuses, because nothing unverified counts.
    const hooksAbsent = !!hooksFile && !existsSync(join(root, hooksFile));
    if (hooksFile && !hooksAbsent) {
      try {
        const config = object(parseJsonc(readFileSync(join(root, hooksFile), "utf8")));
        disabled = config.disableAllHooks === true;
        events = object(harness === "antigravity" ? config.hunch : config.hooks);
        const commands = Object.values(events).flatMap(v => hookCommands(v));
        if (harness === "antigravity" && commands.length && !JSON.stringify(events.PreToolUse ?? "").includes("edit_file")) {
          report.notes.push(`${hooksFile} names tools Antigravity has renamed, so its edits pass unseen; run \`hunch init\` to update it`);
        }
        recordPins(hooksFile, commands);
        if (commands.some(isShape1LauncherHookCommand)) report.notes.push(`${hooksFile} hooks run the legacy launcher (${LEGACY_HOOK_LAUNCHER_FILE}); run \`hunch init\` to migrate`);
        else if (commands.some(isLegacyLauncherHookCommand)) report.notes.push(`${hooksFile} hooks use an older hook command; run \`hunch init\` to get the fail-open npx fallback`);
        if (commands.some((c) => isLauncherHookCommand(c) && !isShape1LauncherHookCommand(c))) checkLauncher();
        if (commands.some(misroutedHook)) report.issues.push({
          file: hooksFile, code: "hook-command",
          detail: "Hunch hooks invoke the MCP subcommand instead of the hook handler; run hunch integrations repair-pins",
        });
      } catch (e) { report.issues.push({ file: hooksFile, code: "hook-config", detail: (e as Error).message }); }
    }
    for (const [i, capability] of (["context", "edit-blocking", "failure-capture", "compaction"] as const).entries()) {
      const event = spec.events[i];
      const status = capabilities[capability];
      const matchesProvider = (command: string) => {
        if (misroutedHook(command)) return false;
        const dialect = (publishedHookCommand(command) ?? command).match(/"?--provider"?\s+"?([a-z]+)"?/i)?.[1]?.toLowerCase() ?? "claude";
        return dialect === harness;
      };
      if (!event) {
        status.status = capability === "context" ? "advisory-only" : "unsupported";
        status.detail = capability === "context" ? "Hunch relies on instructions and voluntary MCP calls on this adapter" : "No Hunch lifecycle adapter for this capability";
      } else if (hooksAbsent) {
        status.detail = `No ${hooksFile}; run hunch init to install this host's lifecycle hooks`;
      } else if (disabled || firmness === "off" || ((capability === "failure-capture") && process.env.HUNCH_PIPELINE === "0")) {
        status.status = "unsupported";
        status.detail = "Disabled by local hook settings, firmness, or HUNCH_PIPELINE";
      } else if (!hookCommands(events[event]).some(matchesProvider) && !(harness === "claude" && asksServer(events[event]))) {
        if (hookCommands(events[event], true).some(matchesProvider)) {
          status.status = "unsupported";
          status.detail = `Hunch ${event} handler disabled by local hook settings`;
        } else {
          status.detail = `Missing Hunch ${event} handler`;
          if (SINCE_2_2.has(`${harness}:${event}`)) report.notes.push(`${hooksFile} lacks the ${event} hook this version adds; run \`hunch init\` to add it`);
          else report.issues.push({ file: hooksFile, code: "missing-hook", detail: status.detail });
        }
      } else if (capability === "edit-blocking" && firmness !== "strict") {
        status.status = "advisory-only";
        status.detail = `firmness=${firmness}; edits are not blocked`;
      } else {
        // Verified only by an event the host actually delivered, on the expected
        // version, recently. Matchers and tool coverage beyond that event stay unproven.
        const hit = evidenceFor(capability, harness, observed, report.expectedVersion);
        const fresh = hit !== undefined && Date.now() - Date.parse(hit.at) <= OBSERVATION_FRESH_MS;
        if (hit && fresh && hit.version === report.expectedVersion) {
          status.status = "verified";
          status.detail = `${hit.event} observed from the ${harness} host at ${hit.at} on Hunch ${hit.version}; matchers and tool coverage beyond that event are not verified`;
        } else if (hit) {
          status.detail = `${event} configured; last observed ${hit.at} on Hunch ${hit.version}${hit.version === report.expectedVersion ? " (stale)" : `, not the expected ${report.expectedVersion}`}`;
        } else if (capability === "failure-capture" && observed.some(o => o.provider === harness && o.event === "PostToolUse")) {
          status.detail = `${event} configured; PostToolUse was observed, but no explicit failed-tool event was delivered, so failure capture remains untested`;
        } else {
          status.detail = `${event} configured; host delivery, matchers, and tool coverage are not verified`;
        }
      }
    }
  }
  for (const { harness, capabilities } of report.harnesses) {
    const said = harness === "windsurf" && hasOwnHooks(root, "devin") ? `Windsurf: ${contextTiming("windsurf")}. Devin: ${contextTiming("devin")}` : contextTiming(harness);
    capabilities.context.detail += `. How it arrives: ${said}`;
  }
  if (!report.harnesses.length) report.issues.push({ file: ".", code: "no-integrations", detail: "No repository integrations found; global and managed host settings are not inspected" });
  return report;
}

/** Harness launch files git ignores: this machine's config, never the tag's. A
 * release cut may keep these at the last published version (see
 * tooling/sync-version-pins.mjs) so hooks and MCP never point at a version npm
 * cannot serve. Unknown git state yields [] — callers then treat nothing as local. */
export function machineLocalIntegrationFiles(root: string): string[] {
  const files = [...Object.values(HARNESSES).flatMap(s => [s.mcp, s.hooks]), HOOK_LAUNCHER_FILE].filter(f => f && existsSync(join(root, f)));
  if (!files.length) return [];
  const r = spawnSync("git", ["check-ignore", "--", ...files], { cwd: root, encoding: "utf8", windowsHide: true, timeout: GIT_ASK_TIMEOUT_MS });
  if (r.error || (r.status !== 0 && r.status !== 1)) return [];
  return (r.stdout ?? "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
}

/** Hook files that stayed behind: the project's tool server reached this checkout, but git ignores
 *  the host's hook settings, so a clone or worktree has none and no memory arrives by itself.
 *  Settings of the user's own that already run Hunch count as present. */
export function hooksLeftBehind(root: string, home = homedir()): string[] {
  const absent = (["claude", "codex", "cursor"] as const).filter((name) => {
    const { mcp, hooks } = HARNESSES[name];
    const says = (file: string): boolean => { try { return /hunch/i.test(readFileSync(file, "utf8")); } catch { return false; } };
    return says(join(root, mcp)) && !existsSync(join(root, hooks))
      && ![join(home, hooks), ...(name === "claude" ? [join(root, ".claude", "settings.local.json")] : [])].some(says);
  }).map((name) => HARNESSES[name].hooks as string);
  return gitIgnored(root, absent);
}

/** Those of the files that git ignores here; [] when git can't say. */
export function gitIgnored(root: string, files: readonly string[]): string[] {
  if (!files.length) return [];
  const r = spawnSync("git", ["check-ignore", "--", ...files], { cwd: root, encoding: "utf8", windowsHide: true, timeout: GIT_ASK_TIMEOUT_MS });
  return r.status === 0 ? r.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
}

/** Repair exact published pins and the known misplaced MCP hook subcommand.
 * Preserve formatting and all other values, including disabled hook settings.
 * Preflight every affected file before writing any; reject malformed JSON/TOML.
 * `skip` leaves a file untouched (used to keep machine-local pins on a version
 * npm can actually serve while a release is still publishing). */
/** Whether Hunch may write its hook launcher here: nothing is there yet, or the file is Hunch's. */
function launcherIsOurs(root: string): boolean {
  const file = join(root, HOOK_LAUNCHER_FILE);
  try {
    if (lstatSync(dirname(file)).isSymbolicLink()) return false;
    const entry = lstatSync(file, { throwIfNoEntry: false });
    return !entry || (entry.isFile() && ownsLauncherText(readFileSync(file, "utf8")));
  } catch { return false; }
}

/** Settings from before 2.3 don't call Hunch for a notebook edit. Only an entry of Hunch alone is widened. */
function listenToNotebooks(text: string): string {
  const OLD = /^Edit\|Write\|MultiEdit(?=\||$)/;
  const entries = Object.values(object(object(parseJsonc(text)).hooks)).flatMap((v) => Array.isArray(v) ? v.map(object) : []);
  const ours = (e: Record<string, unknown>): boolean => { const own = hookCommands([e]); return own.length > 0 && own.length === (Array.isArray(e.hooks) ? e.hooks.length : 0); };
  let out = text;
  for (const matcher of new Set(entries.filter(ours).map((e) => e.matcher))) {
    if (typeof matcher !== "string" || !OLD.test(matcher) || /\bNotebookEdit\b/.test(matcher)) continue;
    const quoted = JSON.stringify(matcher), n = entries.filter((e) => e.matcher === matcher).length;
    if (entries.some((e) => e.matcher === matcher && !ours(e)) || out.split(quoted).length - 1 !== n) continue;
    out = out.split(quoted).join(JSON.stringify(matcher.replace(OLD, "$&|NotebookEdit")));
  }
  return out;
}

/** The assistants whose Hunch hooks here lack something this version listens to. */
export function hooksToRenew(root: string): Array<"cursor" | "vscode" | "antigravity"> {
  return (["cursor", "vscode", "antigravity"] as const).filter((name) => {
    const file = HARNESSES[name].hooks;
    if (!inspectIntegrations(root, name).notes.some((n) => n.startsWith(`${file} `) && / (?:names tools|lacks the) /.test(n))) return false;
    try {
      const config = object(parseJsonc(readFileSync(join(root, file), "utf8"))), events = object(name === "antigravity" ? config.hunch : config.hooks);
      const all = hookCommands(Object.values(events), true);
      // Only where Hunch is listening already, and nobody turned part of it off.
      return all.length > 0 && all.length === hookCommands(Object.values(events)).length;
    } catch { return false; }
  });
}

/** The Hunch this project's assistants use, where a teammate brought it past the one that runs here.
 *  Writing this one's settings over it would take the whole team back. */
export function newerHere(root: string, than: string = HUNCH_VERSION): string | null {
  try {
    return inspectIntegrations(root).pins.map((p) => p.version).filter((v) => isNewerVersion(v, than)).sort((a, b) => (isNewerVersion(a, b) ? -1 : 1))[0] ?? null;
  } catch { return null; }
}
/** Why this older Hunch leaves the project's settings alone. */
export const newerLine = (newer: string): string => `this project uses Hunch ${newer}, newer than the ${HUNCH_VERSION} that runs here, so nothing was changed. Update yours first: npm i -g @davesheffer/hunch@${newer}`;

/** The same where package.json is what stayed behind. */
export const newerThanDeclaredLine = (newer: string, declared: string): string => `this project's assistants use Hunch ${newer}, newer than the ${declared} in its package.json, so nothing was changed. To bring both to the latest: hunch update`;

/** What keeps this project's assistants from the Hunch that runs here, with the way out, in plain words. */
export function assistantNeeds(root: string): string[] {
  try {
    const broken = [...new Set(Object.values(HARNESSES).flatMap((spec) => [spec.mcp, spec.hooks]))].filter((file) => file?.endsWith(".json") && existsSync(join(root, file))).filter((file) => {
      const text = withoutBom(readFileSync(join(root, file), "utf8"));
      try { if (text.trim()) parseJsonc(text); return false; } catch { return true; }
    });
    const needs = broken.map((file) => `${file} has a typing error, so nothing in it works: correct it, then run hunch init`);
    const manifest = join(root, "package.json");
    if (existsSync(manifest) && object(JSON.parse(withoutBom(readFileSync(manifest, "utf8")))).name === "@davesheffer/hunch") return needs;
    const report = inspectIntegrations(root), used = [...new Set([...report.pins.map((p) => p.version), report.expectedVersion])], newer = newerHere(root);
    const behind = used.filter((v) => isNewerVersion(HUNCH_VERSION, v));
    if (newer) needs.push(`this project uses Hunch ${newer}, newer than the ${HUNCH_VERSION} that runs here: hunch update`);
    else if (behind.length) needs.push(`this project still uses Hunch ${behind.join(" and ")}, and this is ${HUNCH_VERSION}: hunch update`);
    return needs;
  } catch { return []; }
}

export function repairIntegrationPins(root: string, opts: {
  skip?: (file: string) => boolean;
  /** Also turn Claude Code's npx hook commands into the fast launcher and add its missing file. */
  fastHooks?: boolean;
} = {}): string[] {
  const version = expectedVersion(root);
  // `before: null`: a file this repair creates.
  const pending: Array<{ file: string; before: string | null; after: string }> = [];
  const read = (file: string): string | null => existsSync(join(root, file)) ? readFileSync(join(root, file), "utf8") : null;
  const mayLaunch = !!opts.fastHooks && !opts.skip?.(HOOK_LAUNCHER_FILE) && launcherIsOurs(root);
  let runsLauncher = false;
  for (const [name, spec] of Object.entries(HARNESSES)) {
    for (const file of [spec.mcp, spec.hooks, ...(name === "windsurf" ? [DEVIN_HOOKS, DEVIN_V1_HOOKS] : [])].filter(Boolean)) {
      const path = join(root, file);
      if (!existsSync(path) || opts.skip?.(file)) continue;
      // Never follow a config symlink or symlinked parent into another project.
      let current = resolve(root);
      for (const part of file.split("/")) { current = join(current, part); if (lstatSync(current).isSymbolicLink()) throw new Error(`refusing to rewrite symlink: ${file}`); }
      const before = readFileSync(path, "utf8");
      const replace = (text: string) => text.replace(pinPattern, (match, old: string) => {
        if (!exactVersion.test(old)) throw new Error(`refusing non-exact Hunch pin in ${file}`);
        return `@davesheffer/hunch@${version}`;
      }).replace(/--package=@davesheffer\/hunch@/g, "--package=hunch-exact@npm:@davesheffer/hunch@");
      let after: string;
      if (name === "codex" && file === spec.mcp) {
        readLauncher(root, "codex");
        const block = codexBlock(before);
        const table = object(object(parseToml(block).mcp_servers).hunch);
        if (Object.keys(table).some(key => !["command", "args", "startup_timeout_sec"].includes(key))) throw new Error(`custom managed settings require manual pin repair: ${file}`);
        // Replace only the canonical args line, never comments or another table.
        const lines = block.split("\n");
        if (lines.some(line => line.trim() && !line.trim().startsWith("#") && !/^\s*(?:\[mcp_servers\.hunch\]|command\s*=|args\s*=|startup_timeout_sec\s*=)/.test(line))) throw new Error(`custom managed TOML requires manual pin repair: ${file}`);
        const next = lines.map(line => /^\s*args\s*=/.test(line) ? replace(line.split("#")[0]!) + (line.includes("#") ? `#${line.split("#").slice(1).join("#")}` : "") : line).join("\n");
        after = before.replace(block, next);
        parseToml(after);
      } else {
        const config = object(parseJsonc(before));
        const values = file === spec.mcp
          ? strings(object(object(config[spec.key]).hunch).args)
          : Object.values(object(name === "antigravity" ? config.hunch : file === DEVIN_V1_HOOKS ? config : config.hooks)).flatMap(v => [...hookCommands(v, true), ...shellVariants(v)]);
        const enabledHooks = new Set(file === spec.hooks ? Object.values(object(name === "antigravity" ? config.hunch : config.hooks)).flatMap(v => hookCommands(v)) : []);
        const replacements = new Map(values.map(v => {
          // Every recognized npm token is shell-safe. Bare tokens also repair
          // the legacy quoted executable, which PowerShell treats as a string.
          const published = file === spec.hooks || file === DEVIN_HOOKS || file === DEVIN_V1_HOOKS ? publishedHookCommand(v) : undefined;
          let repaired = published?.replace(" hunch mcp hook", " hunch hook") ?? v;
          // An older shape-2 bootstrap (what doctor's "older hook command" NOTE flags) is swapped in
          // place for the current one at its own pin; events, matchers, timeout and formatting stay.
          // Only enabled commands are flagged by doctor; the rewrite is by string, so a disabled hook sharing the command gets it too and stays disabled. Shape 1 is `hunch init`'s.
          if (name === "claude" && file === spec.hooks && enabledHooks.has(v) && isLegacyLauncherHookCommand(v) && !isShape1LauncherHookCommand(v)) {
            const pin = v.match(/@davesheffer\/hunch@([0-9A-Za-z.+-]+)/)?.[1];
            if (pin && exactVersion.test(pin)) repaired = claudeHookLauncherCommand(pin);
          }
          // An npx start-up on every prompt, edit and command, or the launcher that skips it.
          if (mayLaunch && name === "claude" && file === spec.hooks && enabledHooks.has(v) && published?.endsWith(" hook")) {
            const pin = v.match(/@davesheffer\/hunch@([0-9A-Za-z.+-]+)/)?.[1];
            if (pin && exactVersion.test(pin)) repaired = claudeHookLauncherCommand(pin);
          }
          if (name === "claude" && file === spec.hooks && enabledHooks.has(v) && isLauncherHookCommand(repaired) && !isShape1LauncherHookCommand(repaired)) runsLauncher = true;
          return [v, replace(repaired)];
        }).filter(([a, b]) => a !== b) as Array<[string, string]>);
        const counts = new Map<string, number>();
        // Tokenize comments too, so a quoted command in a comment is untouched.
        after = before.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\]|\\.)*"/g, token => {
          if (!token.startsWith('"')) return token;
          const value = JSON.parse(token) as string;
          const replacement = replacements.get(value);
          if (replacement !== undefined) counts.set(value, (counts.get(value) ?? 0) + 1);
          return replacement !== undefined && replacement !== value ? JSON.stringify(replacement) : token;
        });
        for (const [value, count] of counts) {
          if (count !== values.filter(v => v === value).length) throw new Error(`ambiguous Hunch string also appears outside managed settings in ${file}; refusing repair`);
        }
      }
      if (name === "claude" && file === spec.hooks) after = listenToNotebooks(after);
      if (before !== after) pending.push({ file, before, after });
    }
  }
  // The committed hook launcher carries the pin too; only a marker-owned regular file is rewritten.
  const launcher = join(root, HOOK_LAUNCHER_FILE);
  // A machine-local (git-ignored) settings.json keeps its launcher on the same version.
  // A path that is not a readable regular file (a directory, unreadable) is not ours: skip it, as base did.
  let launcherText: string | null = null;
  if (existsSync(launcher) && !opts.skip?.(HOOK_LAUNCHER_FILE) && !opts.skip?.(HARNESSES.claude.hooks)) {
    try {
      if (lstatSync(launcher).isFile() && !lstatSync(dirname(launcher)).isSymbolicLink()) launcherText = readFileSync(launcher, "utf8");
    } catch {
      launcherText = null;
    }
  }
  if (launcherText !== null) {
    const before = launcherText;
    const pin = launcherPinOf(before);
    // Marker-owned is enough: a launcher whose pin line was lost is regenerated too.
    if (ownsLauncherText(before) && (pin !== version || !launcherIsCurrent(before))) {
      if (!exactVersion.test(version)) throw new Error(`refusing non-exact Hunch pin for ${HOOK_LAUNCHER_FILE}`);
      pending.push({ file: HOOK_LAUNCHER_FILE, before, after: renderHookLauncher(version) });
    }
  }
  if (mayLaunch && runsLauncher && !existsSync(launcher)) {
    if (!exactVersion.test(version)) throw new Error(`refusing non-exact Hunch pin for ${HOOK_LAUNCHER_FILE}`);
    // First: settings must never point at a launcher that could not be written.
    pending.unshift({ file: HOOK_LAUNCHER_FILE, before: null, after: renderHookLauncher(version) });
  }
  for (const { file, before } of pending) if (read(file) !== before) throw new Error(`${file} changed during repair; retry`);
  // All-or-nothing: a later write that fails (a read-only launcher, EPERM) must not
  // leave settings already pointing at a pin the launcher never received.
  let done = 0;
  try {
    for (const { file, after } of pending) { writeFileAtomic(join(root, file), after); done++; }
  } catch (error) {
    const failed = pending[done]!.file;
    const unrestored: string[] = [];
    const edited: string[] = [];
    for (const { file, before, after } of pending.slice(0, done).reverse()) {
      // Restore only our own bytes: a file someone edited since our write is theirs now.
      try {
        if (readFileSync(join(root, file), "utf8") !== after) { edited.push(file); continue; }
        if (before === null) rmSync(join(root, file)); else writeFileAtomic(join(root, file), before);
      } catch { unrestored.push(file); }
    }
    const notes = [
      ...(unrestored.length ? [`could NOT restore ${unrestored.join(", ")}; check them by hand`] : []),
      ...(edited.length ? [`left ${edited.join(", ")} as edited by someone else after repair wrote it; check them by hand`] : []),
    ];
    const state = notes.length ? notes.join("; ") : done ? `restored ${done} already-updated file(s); nothing changed` : "nothing changed";
    throw new Error(`repair-pins could not write ${failed} (${(error as Error).message}); ${state}`, { cause: error });
  }
  return pending.map(p => p.file);
}

export function integrationHealthFails(report: IntegrationHealth, required: readonly Capability[] = []): boolean {
  return report.issues.length > 0 || report.harnesses.some(h => required.some(c => h.capabilities[c].status !== "verified"));
}
export function formatIntegrationHealth(report: IntegrationHealth): string {
  return [
    `Hunch integrations — expected ${report.expectedVersion} (repository configuration only)`,
    ...report.harnesses.map(h => `${h.harness}:\n${CAPABILITIES.map(c => `  ${c}: ${h.capabilities[c].status} — ${h.capabilities[c].detail}`).join("\n")}`),
    ...report.issues.map(i => `ERROR ${i.file}: ${i.detail}`),
    ...report.notes.map(n => `NOTE ${n}`),
    "Hooks become verified only from lifecycle events observed inside the host on the expected version within 30 days. Global settings, active sessions, and model compliance are not verified.",
  ].join("\n");
}

/** Bounded session warning; diagnostics must never break hook execution. */
export function integrationSessionWarning(root: string, harness: HookProvider): string {
  if (process.env.HUNCH_BY_PLUGIN) return ""; // the plugin is the integration: this project needs none of its own
  if (harness === "devin") return ""; // it has no MCP file of its own to inspect
  try {
    const report = inspectIntegrations(root, harness);
    if (!report.issues.length) return "";
    const issues = [...new Set(report.issues.map(i => `${i.file}: ${i.detail}`))];
    return `Hunch integration needs attention: ${issues.slice(0, 3).join("; ").slice(0, 1200)}. Run hunch integrations check; do not assume full harness coverage.`;
  } catch { return ""; }
}
