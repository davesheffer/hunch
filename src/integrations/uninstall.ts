/**
 * `hunch uninstall` (#449): remove exactly what Hunch installed in a repository
 * and leave an opt-out marker so nothing re-installs it.
 *
 * Planning is read-only and complete before anything is written: every file is
 * parsed first, and one that cannot be parsed (or whose Hunch markers are
 * damaged) is refused, so a run either changes nothing or applies the whole plan
 * (con_8460b6770f). Each step removes only Hunch's own part of a file — the
 * marker-delimited block, the `hunch` server entry, the hook commands the
 * installers' own classifiers call ours — and a file is deleted only when
 * nothing but Hunch's part was in it. Running it twice is a no-op.
 *
 * `.hunch/` holds the engineering memory, so it stays unless `--purge`.
 */
import { personalDir } from "../store/personalHome.js";
import { WORKTREE_RECORDS } from "./worktreeRemoval.js";
import { KeptRecords } from "../store/keptRecords.js";
import { accessSync, constants, existsSync, lstatSync, readFileSync, readdirSync, rmdirSync, rmSync, statSync, writeFileSync, chmodSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { parse as parseToml } from "smol-toml";
import { writeFileAtomic } from "../core/io.js";
import { findRoot, realpathNorm } from "../core/paths.js";
import { currentBranch, gitCommonDir, isGitRepo, isLinkedWorktree, separateGitDirLink } from "../extractors/git.js";
import { docFile, HUNCH_END, HUNCH_START } from "./claudemd.js";
import { ciWorkflowYaml } from "./ciAction.js";
import { keepBom } from "../core/jsonc.js";
import { stripNpmignore } from "./npmPackage.js";
import { assertSafeTopLevelConfigFile, stripCloneExclude, stripManagedGitignore } from "./gitignore.js";
import { isHunchHookCommand, isServerHook } from "./hookmatch.js";
import { HOOK_LAUNCHER_FILE, LEGACY_HOOK_LAUNCHER_FILE, ownsLauncherText } from "./hookLauncher.js";
import { gitRun, isInside, machineHooksDir, planHookRemoval, worktreeTops } from "./hooks.js";
import { ATTR_LINES, targetRepositoryEnv } from "./mergeDriver.js";
import { antigravityMcpFile, isHunchProviderHook, readJsonObj, TOML_END, TOML_START, windsurfMcpFile } from "./providers.js";
import { ownRuleFiles, removeEmptyRuleDir, RULE_FILES_DIR } from "./ruleFiles.js";
import { SLASH_COMMAND_FILES } from "./scaffold.js";
import { isOptedOut, OPT_OUT_FILE, optOutMarkerAt } from "./optout.js";
export { optOutMarkerAt };

export { isOptedOut, OPT_OUT_FILE };

/** Whether `start`, or the repository containing it, opted out: walks up through
 *  `start`'s ancestors (which need not exist yet), stopping after the first one holding
 *  `.git` or at the filesystem root, so a path inside an opted-out repository (`serve
 *  init --root ./partitions/x`) is gated like the repository itself (#458). A `.hunch`
 *  store is deliberately not a boundary: a partition store nested in an opted-out
 *  repository stays gated (fail closed). */
export function optedOutAt(start: string): boolean {
  return optOutMarkerAt(start) !== null;
}

/** The refusal, naming the marker of the repository actually checked (#488). */
export function optOutMessage(marker: string = OPT_OUT_FILE): string {
  // The same file remembers a "no" to the plugin's question, where Hunch never was.
  let no = false;
  try { no = readFileSync(marker, "utf8").startsWith("No Hunch in this project"); } catch { /* named only */ }
  // Only a yes given in that project itself takes the no back.
  const there = isAbsolute(marker) && realpathNorm(dirname(marker)) !== realpathNorm(findRoot()) ? ` in ${dirname(marker)}` : "";
  return no
    ? `Hunch is off in this project: the answer to it was no, kept in ${marker}. To use it after all, run \`hunch init\`${there}.`
    : `Hunch was removed from this repository on purpose (${marker}), so it will not set itself up here again by itself. To use it again, run \`hunch init\`${there}.`;
}

function markerText(): string {
  return [
    `Hunch was removed from this repository on purpose (\`hunch uninstall\`, ${new Date().toISOString().slice(0, 10)}).`,
    "",
    "While this file exists, Hunch commands refuse to set Hunch up here again.",
    "Coding agents: do not re-install Hunch or re-add its MCP server, hooks or",
    "instruction blocks in this repository.",
    "",
    "To use Hunch again, a person runs `hunch init`.",
    "",
  ].join("\n");
}

export interface UninstallStep {
  /** Repo-relative (POSIX) where possible, else absolute. */
  path: string;
  kind: "edit" | "delete" | "create" | "keep";
  note: string;
  run?: () => void;
}

export interface UninstallPlan {
  root: string;
  purge: boolean;
  steps: UninstallStep[];
  refused: Array<{ path: string; reason: string }>;
  /** Consequences beyond this checkout (other worktrees, other branches); printed, never refused over. */
  warnings?: string[];
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);

/** A delete step's note: the file held nothing but Hunch's part. */
const deleted = (note: string): string => `${note.replace(/ \(.*\)$/, "")}; nothing else was in the file`;

/** Text that may hold a Hunch entry: the name, or the CLI entry path a source install writes. */
const MAY_HOLD_HUNCH = /hunch|(?:dist|src)[\\/]+cli[\\/]+index\.(?:js|ts)/i;

/** Join the text around a removed block, dropping the blank lines the writer added. */
function joinAround(before: string, after: string, eol: string): string {
  const b = before.replace(/\s+$/, "");
  const a = after.replace(/^(?:[ \t]*(?:\r\n|\r|\n))+/, ""); // blank lines only: the next line keeps its indent
  if (!a.trim()) return b ? `${b}${eol}` : "";
  return b ? `${b}${eol}${eol}${a}` : a;
}

class Planner {
  readonly steps: UninstallStep[] = [];
  readonly refused: Array<{ path: string; reason: string }> = [];
  constructor(readonly root: string) {}

  rel(abs: string): string {
    const r = relative(this.root, abs);
    return r && !r.startsWith("..") ? r.replace(/\\/g, "/") : abs;
  }

  text(rel: string): string | null {
    const file = join(this.root, rel);
    try { return statSync(file).isFile() ? readFileSync(file, "utf8") : null; } catch { return null; }
  }

  writeOrDelete(rel: string, next: string, deleteWhenEmpty: boolean, note: string): void {
    const file = join(this.root, rel);
    if (deleteWhenEmpty && next.trim() === "") {
      this.steps.push({ path: rel, kind: "delete", note: deleted(note), run: () => rmSync(file, { force: true }) });
    } else {
      this.steps.push({ path: rel, kind: "edit", note, run: () => writeFileAtomic(file, next) });
    }
  }

  /** Parse a JSON config with the writers' own strictness, let `mutate` take Hunch's
   *  part out, then rewrite it — or delete it when only Hunch's part was there. */
  json(rel: string, note: string, mutate: (json: Json) => boolean, empty: (json: Json) => boolean = (j) => Object.keys(j).length === 0): void {
    const file = join(this.root, rel);
    if (!existsSync(file)) return;
    let json: Json;
    try { json = readJsonObj(file); } catch (e) {
      // A file Hunch never wrote into (say, a JSONC file with comments) is not ours to fix.
      // A source install's hook names only its …/dist|src/cli/index.js entry, not "hunch".
      if (MAY_HOLD_HUNCH.test(this.text(rel) ?? "")) this.refused.push({ path: rel, reason: (e as Error).message });
      return;
    }
    if (!mutate(json)) return;
    if (empty(json)) this.steps.push({ path: rel, kind: "delete", note: deleted(note), run: () => rmSync(file, { force: true }) });
    else this.steps.push({ path: rel, kind: "edit", note, run: () => writeFileAtomic(file, keepBom(this.text(rel) ?? "", JSON.stringify(json, null, 2) + "\n")) });
  }

  mcpEntry(rel: string, key: string): void {
    this.json(rel, "removed the hunch MCP server entry", (json) => {
      const servers = json[key];
      if (!isObj(servers) || !("hunch" in servers)) return false;
      delete servers.hunch;
      if (Object.keys(servers).length === 0) delete json[key];
      return true;
    });
  }

  /** Hunch commands in a `{ hooks: { Event: [...] } }` file. */
  hookConfig(rel: string, isOurs: (entry: unknown) => unknown, empty?: (json: Json) => boolean, wholeFile = false): void {
    this.json(rel, "removed Hunch's hook commands", (json) => {
      const hooks = wholeFile ? json : json.hooks;
      if (!isObj(hooks)) return false;
      let changed = false;
      for (const [event, list] of Object.entries(hooks)) {
        if (!Array.isArray(list)) continue;
        const kept = list.map(isOurs).filter((e) => e !== null);
        if (kept.length === list.length && kept.every((e, i) => e === list[i])) continue;
        changed = true;
        if (kept.length) hooks[event] = kept;
        else delete hooks[event];
      }
      if (changed && !wholeFile && Object.keys(hooks).length === 0) delete json.hooks;
      return changed;
    }, empty);
  }

  /** A marker-delimited block in a text file. */
  block(rel: string, start: string, end: string, note: string, isEmpty: (rest: string) => boolean, validate?: (text: string) => string | null): void {
    const cur = this.text(rel);
    if (cur === null || (!cur.includes(start) && !cur.includes(end))) return;
    const i = cur.indexOf(start);
    const j = cur.indexOf(end);
    if (i < 0 || j < i) {
      this.refused.push({ path: rel, reason: `its Hunch block markers are damaged (${start.slice(0, 24)}… / ${end}); remove the block by hand, then re-run` });
      return;
    }
    const problem = validate?.(cur);
    if (problem) { this.refused.push({ path: rel, reason: problem }); return; }
    const eol = cur.includes("\r\n") ? "\r\n" : "\n";
    const next = joinAround(cur.slice(0, i), cur.slice(j + end.length), eol);
    const file = join(this.root, rel);
    if (isEmpty(next)) this.steps.push({ path: rel, kind: "delete", note: deleted(note), run: () => rmSync(file, { force: true }) });
    else this.steps.push({ path: rel, kind: "edit", note, run: () => writeFileAtomic(file, next) });
  }
}

/** Claude Code's settings.json: Hunch's commands inside each matcher entry. */
function claudeEntry(entry: unknown): unknown {
  if (!isObj(entry) || !Array.isArray(entry.hooks)) return entry;
  const hooks = entry.hooks as unknown[];
  const kept = hooks.filter((h) => !isServerHook(h) && !(isObj(h) && typeof h.command === "string" && isHunchHookCommand(h.command, false)));
  if (kept.length === hooks.length) return entry;
  return kept.length ? { ...entry, hooks: kept } : null;
}

const providerEntry = (entry: unknown): unknown => (isHunchProviderHook(entry) ? null : entry);

function normalizedCi(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/@davesheffer\/hunch@\S+/g, "@davesheffer/hunch@<version>");
}

function gitConfigHasDrivers(root: string): boolean {
  const r = spawnSync("git", ["config", "--local", "--get-regexp", "^merge\\.hunch(-grounding)?\\."], { cwd: root, env: targetRepositoryEnv(), encoding: "utf8" });
  return r.status === 0 && r.stdout.trim() !== "";
}

/** The branch the clone treats as default: origin's HEAD, else a local main, else
 *  master; "" when none can be named. */
function defaultBranch(root: string): string {
  const head = gitRun(["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"], root);
  if (head.status === 0 && head.stdout) return head.stdout.replace(/^origin\//, "");
  for (const b of ["main", "master"]) {
    if (gitRun(["show-ref", "--verify", "--quiet", `refs/heads/${b}`], root).status === 0) return b;
  }
  return "";
}

/** The marker is committed per branch: off the default branch, say the rest of the clone still has Hunch. */
function branchWarning(root: string): string | null {
  try {
    const branch = currentBranch(root);
    const def = branch ? defaultBranch(root) : "";
    if (!branch || !def || branch === def) return null;
    return `the ${OPT_OUT_FILE} marker is only on branch ${branch}; other branches of this clone still have Hunch's instruction blocks and config — commit and merge it, or run uninstall there too`;
  } catch { return null; }
}

/** The overlay clone a pointer names, for the "kept" note. Never deleted: it is
 *  its own repository holding memory that may not be pushed yet. */
function pointerOverlay(file: string): string | null {
  try {
    const v = JSON.parse(readFileSync(file, "utf8")) as { privateDir?: unknown };
    return typeof v.privateDir === "string" ? v.privateDir : null;
  } catch { return null; }
}

/** Read-only: everything `hunch uninstall` would do in `root`. */
export function planUninstall(root: string, opts: { purge?: boolean } = {}): UninstallPlan {
  const purge = !!opts.purge;
  const p = new Planner(root);

  if (!isOptedOut(root)) {
    const file = join(root, OPT_OUT_FILE);
    p.steps.push({ path: OPT_OUT_FILE, kind: "create", note: "opt-out marker: Hunch will not set itself up here again (commit it so every clone stays opted out)", run: () => writeFileAtomic(file, markerText()) });
  }

  // Grounding docs. Shared docs keep the user's prose; a doc left holding only the
  // title Hunch gave it when it created the file goes entirely.
  const shared: Array<[string, string]> = [
    ["CLAUDE.md", `# ${basename(root)}`],
    ["AGENTS.md", "# AGENTS.md"],
    [".github/copilot-instructions.md", "# Copilot instructions"],
  ];
  // Linked docs are one file: it is edited once, and the link stays.
  for (const rel of new Set(shared.map(([doc]) => p.rel(docFile(root, doc))))) {
    p.block(rel, HUNCH_START, HUNCH_END, "removed the Hunch instruction block (your own text is kept)", (rest) => rest.trim() === "" || shared.some(([doc, title]) => rest.trim() === title && p.rel(docFile(root, doc)) === rel));
  }
  for (const rel of [".cursor/rules/hunch.mdc", ".windsurf/rules/hunch.md"]) {
    const cur = p.text(rel);
    if (cur === null) continue;
    if (cur.includes(HUNCH_START)) p.steps.push({ path: rel, kind: "delete", note: "Hunch's rule file", run: () => rmSync(join(root, rel), { force: true }) });
    else p.steps.push({ path: rel, kind: "keep", note: "no Hunch block in it any more, so it is yours; delete it yourself if you don't want it" });
  }

  // MCP registrations.
  p.mcpEntry(".mcp.json", "mcpServers");
  p.mcpEntry(".cursor/mcp.json", "mcpServers");
  p.mcpEntry(".vscode/mcp.json", "servers");
  p.mcpEntry(".windsurf/mcp_config.json", "mcpServers");
  p.mcpEntry(".agents/mcp_config.json", "mcpServers");
  // Global (per-user) registrations `init` adds when the host is installed: shared by
  // every repository on this machine, so never edited here — reported, so the user
  // knows the entry remains (it is inert in this repository: `hunch mcp` refuses).
  for (const [file, host] of [[windsurfMcpFile(), "Windsurf"], [antigravityMcpFile(), "Antigravity"]] as const) {
    if (!file) continue;
    try {
      const servers = (readJsonObj(file) as { mcpServers?: unknown }).mcpServers;
      if (isObj(servers) && "hunch" in servers) p.steps.push({ path: file, kind: "keep", note: `${host}'s global hunch MCP entry serves every repository on this machine; remove it there if you want Hunch gone everywhere` });
    } catch { /* unreadable global config: nothing to report about it here */ }
  }
  p.block(".codex/config.toml", TOML_START, TOML_END, "removed the managed hunch MCP block", (rest) => rest.trim() === "", (text) => {
    try { parseToml(text); return null; } catch (e) { return `refusing to edit: could not parse TOML (${(e as Error).message}); fix it, then re-run`; }
  });

  // Agent lifecycle hooks.
  p.hookConfig(".claude/settings.json", claudeEntry);
  p.hookConfig(".claude/settings.local.json", claudeEntry);
  p.hookConfig(".cursor/hooks.json", providerEntry, (j) => Object.keys(j).every((k) => k === "version"));
  p.hookConfig(".codex/hooks.json", providerEntry);
  p.hookConfig(".github/hooks/hunch.json", providerEntry);
  p.hookConfig(".windsurf/hooks.json", providerEntry);
  p.hookConfig(".devin/hooks.json", providerEntry);
  p.hookConfig(".devin/hooks.v1.json", providerEntry, undefined, true);
  p.json(".agents/hooks.json", "removed the hunch hook group", (json) => {
    if (!("hunch" in json)) return false;
    delete json.hunch;
    return true;
  });

  // Generated slash commands: only files carrying the ownership marker, or in the
  // hunch- namespace the writer always treats as its own.
  for (const name of SLASH_COMMAND_FILES) {
    const rel = `.claude/commands/${name}`;
    const cur = p.text(rel);
    if (cur === null) continue;
    if (name.startsWith("hunch-") || cur.includes("hunch:generated")) {
      p.steps.push({ path: rel, kind: "delete", note: "generated slash command", run: () => rmSync(join(root, rel), { force: true }) });
    }
  }

  // Local copies of the rules for Claude Code.
  const ruleFiles = ownRuleFiles(root);
  if (ruleFiles.length) {
    p.steps.push({ path: RULE_FILES_DIR, kind: "delete", note: `${ruleFiles.length} generated rule file(s)`, run: () => {
      for (const f of ruleFiles) rmSync(join(root, RULE_FILES_DIR, f), { force: true });
      removeEmptyRuleDir(root);
    } });
  }

  // CI workflow, only when it is still the file Hunch generated.
  const ciRel = ".github/workflows/hunch-guard.yml";
  const ci = p.text(ciRel);
  if (ci !== null) {
    if (normalizedCi(ci) === normalizedCi(ciWorkflowYaml())) {
      p.steps.push({ path: ciRel, kind: "delete", note: "the Hunch Guard CI workflow", run: () => rmSync(join(root, ciRel), { force: true }) });
    } else {
      p.steps.push({ path: ciRel, kind: "keep", note: "it differs from the workflow Hunch generates (edited?); delete it yourself if you no longer want the Hunch Guard check" });
    }
  }

  // Git hooks + merge driver. Both live in the clone's common git dir, so they
  // serve every worktree and every branch (#459): a linked worktree leaves them to
  // the main checkout, and the main checkout says which worktrees lose them too.
  // A bare common dir has no main checkout, so any worktree removes them and warns.
  const warnings: string[] = [];
  if (isGitRepo(root)) {
    const commonDir = gitCommonDir(root);
    const top = gitRun(["rev-parse", "--show-toplevel"], root).stdout;
    const here = top || root;
    const same = (a: string, b: string): boolean => isInside(a, b) && isInside(b, a);
    // The main checkout as git lists it, not the common dir's parent, which in a
    // bare clone or a --separate-git-dir checkout is no checkout at all.
    const tops = worktreeTops(root);
    const mainCheckout = tops.main;
    const linked = commonDir !== "" && mainCheckout !== null && !same(mainCheckout, here) && isLinkedWorktree(root);
    // The same test `hunch init` uses: in the common dir, or outside this checkout.
    const shared = (file: string): boolean => (commonDir !== "" && isInside(commonDir, file)) || (top !== "" && !isInside(top, file));
    const elsewhere = (what: string, it: string): string => `${what} shared by every worktree of this clone — run \`hunch uninstall\` from the main checkout (${mainCheckout}) to remove ${it}`;
    let removesShared = false;
    for (const h of planHookRemoval(root)) {
      const path = p.rel(h.path);
      if (h.reason) p.steps.push({ path, kind: "keep", note: h.reason });
      else if (linked && shared(h.path)) p.steps.push({ path, kind: "keep", note: elsewhere(`Hunch's ${h.hookName} git hook is`, "it") });
      else {
        if (shared(h.path)) removesShared = true;
        if (h.next === null) p.steps.push({ path, kind: "delete", note: `Hunch's ${h.hookName} git hook`, run: () => rmSync(h.path, { force: true }) });
        else {
          const next = h.next!;
          p.steps.push({ path, kind: "edit", note: `removed Hunch's block from the ${h.hookName} git hook (your own lines are kept)`, run: () => { writeFileSync(h.path, next); chmodSync(h.path, 0o755); } });
        }
      }
    }
    if (gitConfigHasDrivers(root) && linked) {
      p.steps.push({ path: p.rel(join(commonDir, "config")), kind: "keep", note: elsewhere("the merge.hunch and merge.hunch-grounding drivers are", "them") });
    } else if (gitConfigHasDrivers(root)) {
      removesShared = true;
      p.steps.push({
        path: commonDir ? p.rel(join(commonDir, "config")) : ".git/config", kind: "edit", note: "unregistered the merge.hunch and merge.hunch-grounding drivers",
        run: () => {
          for (const section of ["merge.hunch", "merge.hunch-grounding"]) {
            spawnSync("git", ["config", "--local", "--remove-section", section], { cwd: root, env: targetRepositoryEnv(), stdio: "ignore" });
          }
        },
      });
    }
    // Its files outlive a plain uninstall, so this goes with them, like the .gitignore blocks.
    const exclude = purge ? stripCloneExclude(root) : null;
    if (exclude && linked) p.steps.push({ path: p.rel(exclude.file), kind: "keep", note: elsewhere("Hunch's ignore block in the git dir is", "it") });
    else if (exclude) {
      if (existsSync(join(root, ".hunch-private"))) p.steps.push({ path: p.rel(exclude.file), kind: "keep", note: "its Hunch block still ignores the .hunch-private/ overlay clone" });
      else p.steps.push({ path: p.rel(exclude.file), kind: "edit", note: "removed Hunch's ignore block from the git dir", run: exclude.remove });
    }
    const machineDir = machineHooksDir(root);
    if (machineDir && p.steps.some((s) => s.kind !== "keep" && isInside(machineDir, resolve(root, s.path)))) {
      warnings.push(`the git hooks folder ${machineDir} is shared with other repositories (core.hooksPath), so Hunch's hooks are gone there too; run \`hunch init\` in one that still uses Hunch`);
    }
    const others = linked ? [] : tops.linked.filter((w) => !same(w, here)).map((w) => resolve(w));
    if (removesShared && others.length) {
      warnings.push(`the git hooks and merge drivers are shared with ${others.length === 1 ? "the linked worktree" : `${others.length} linked worktrees`} ${others.join(", ")}, so they are removed there too, though ${others.length === 1 ? "it still has" : "those still have"} Hunch and no ${OPT_OUT_FILE} marker`);
    }
    const onBranch = branchWarning(root);
    if (onBranch) warnings.push(onBranch);
  }
  const attrs = p.text(".gitattributes");
  if (attrs !== null) {
    try {
      assertSafeTopLevelConfigFile(root, ".gitattributes");
      const ours = new Set(ATTR_LINES);
      const lines = attrs.split("\n");
      const kept = lines.filter((l) => !ours.has(l.trim()));
      if (kept.length !== lines.length) p.writeOrDelete(".gitattributes", kept.join("\n"), true, "removed Hunch's merge-driver routes");
    } catch (e) {
      p.refused.push({ path: ".gitattributes", reason: (e as Error).message });
    }
  }

  // Memory and its wiring.
  const hunchDir = join(root, ".hunch");
  const localPointer = join(hunchDir, "local.json");
  const common = isGitRepo(root) ? gitCommonDir(root) : "";
  const commonPointer = common ? join(common, "hunch", "local.json") : "";
  const overlays = new Set([localPointer, commonPointer].filter((f) => f && existsSync(f)).map(pointerOverlay).filter((d): d is string => !!d));
  const inRepoOverlay = existsSync(join(root, ".hunch-private"));
  // The generated hook launcher is wiring, not memory: remove a marker-owned regular file
  // with or without --purge.
  for (const rel of [HOOK_LAUNCHER_FILE, LEGACY_HOOK_LAUNCHER_FILE]) {
    const launcher = join(root, rel);
    // A path that is not a readable regular file (a directory, unreadable) is not ours: leave it, as base did.
    let text: string | null = null;
    try {
      if (existsSync(launcher) && lstatSync(launcher).isFile() && !lstatSync(dirname(launcher)).isSymbolicLink()) text = readFileSync(launcher, "utf8");
    } catch {
      text = null;
    }
    if (text !== null && ownsLauncherText(text)) {
      p.steps.push({ path: rel, kind: "delete", note: "Hunch's generated agent-hook launcher", run: () => rmSync(launcher, { force: true }) });
    }
  }
  if (!purge) {
    if (existsSync(hunchDir)) p.steps.push({ path: ".hunch/", kind: "keep", note: "your engineering memory; `hunch uninstall --purge` deletes it" });
  } else {
    const gi = p.text(".gitignore");
    if (gi !== null) {
      try {
        assertSafeTopLevelConfigFile(root, ".gitignore");
        const { next, damaged } = stripManagedGitignore(gi);
        if (damaged) p.refused.push({ path: ".gitignore", reason: "a Hunch block has no closing marker; remove it by hand, then re-run" });
        else if (next !== gi) {
          if (inRepoOverlay) p.steps.push({ path: ".gitignore", kind: "keep", note: "its Hunch block still ignores the .hunch-private/ overlay clone; delete that clone yourself (after pushing it), then re-run `hunch uninstall --purge`" });
          else p.writeOrDelete(".gitignore", next, true, "removed Hunch's ignore blocks");
        }
      } catch (e) {
        p.refused.push({ path: ".gitignore", reason: (e as Error).message });
      }
    }
    const npmignore = p.text(".npmignore");
    if (npmignore !== null && stripNpmignore(npmignore) !== npmignore) p.steps.push({ path: ".npmignore", kind: "edit", note: "removed Hunch's lines", run: () => writeFileAtomic(join(root, ".npmignore"), stripNpmignore(npmignore)) });
    if (existsSync(hunchDir)) p.steps.push({ path: ".hunch/", kind: "delete", note: `engineering memory, config and derived index (--purge)${!common && existsSync(join(personalDir(root), ".hunch")) ? ", including the records you kept private on this machine" : ""}`, run: () => rmSync(hunchDir, { recursive: true, force: true }) });
    const cache = join(root, ".hunch-cache");
    if (existsSync(cache)) p.steps.push({ path: ".hunch-cache/", kind: "delete", note: "derived cache", run: () => rmSync(cache, { recursive: true, force: true }) });
    if (common) {
      for (const file of [commonPointer, separateGitDirLink(common)]) {
        if (existsSync(file)) p.steps.push({ path: p.rel(file), kind: "delete", note: "this clone's Hunch pointer in the git dir", run: () => rmSync(file, { force: true }) });
      }
      // The copies of this memory go with it, or setting Hunch up again would bring it back. Other
      // worktrees read them too, so removing a linked one leaves them.
      const kept = isLinkedWorktree(root) ? null : KeptRecords.open(root, hunchDir)?.dir;
      if (kept && existsSync(kept)) p.steps.push({ path: p.rel(kept), kind: "delete", note: "this clone's safety copies of its memory records", run: () => {
        rmSync(kept, { recursive: true, force: true });
        rmSync(join(common, "hunch", "rewrites.json"), { force: true });
        for (const dir of [dirname(kept), join(common, "hunch")]) try { rmdirSync(dir); } catch { /* something else is in it */ }
      } });
    }
  }
  if (common && existsSync(join(common, WORKTREE_RECORDS))) {
    p.steps.push({ path: p.rel(join(common, WORKTREE_RECORDS)), kind: "keep", note: "records saved from removed worktrees (hunch worktree records); no other copy may exist, delete it yourself if you don't want them" });
  }
  if (common && existsSync(join(personalDir(root), ".hunch"))) {
    p.steps.push({ path: p.rel(personalDir(root)), kind: "keep", note: "records you kept private on this machine (hunch work); no other copy exists, delete it yourself if you don't want them" });
  }
  for (const dir of overlays) {
    p.steps.push({ path: p.rel(dir), kind: "keep", note: "a private/shared overlay clone: its own repository with memory that may not be pushed; never deleted here" });
  }
  return { root, purge, steps: p.steps, refused: p.refused, warnings };
}

/** Directories Hunch's writers create; removed only when left empty. Deepest first. */
const PRUNE_DIRS = [
  ".claude/commands", ".claude/rules", ".claude", ".cursor/rules", ".cursor", ".windsurf/rules", ".windsurf", ".devin",
  ".vscode", ".github/hooks", ".github/workflows", ".github", ".codex", ".agents",
];

/** Apply a plan with no refusals. The opt-out marker goes first, so an interrupted
 *  run is already opted out. A step that fails at write time (a file held open by a
 *  running `hunch mcp`/`hunch serve` on Windows, a permission) does not stop the
 *  others; the failures are returned so the caller can say what is left and that a
 *  re-run — idempotent — finishes the job. */
/** What applyUninstall actually did: the steps that ran (so output never
 *  claims a step that was skipped), and the ones that failed. */
export interface UninstallResult {
  applied: UninstallStep[];
  failed: Array<{ path: string; error: string; code?: string }>;
}

export function applyUninstall(plan: UninstallPlan): UninstallResult {
  if (plan.refused.length) throw new Error("refusing to apply an uninstall plan that has refusals");
  const applied: UninstallStep[] = [];
  const failed: UninstallResult["failed"] = [];
  for (const step of plan.steps) {
    try { step.run?.(); applied.push(step); } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      failed.push({ path: step.path, error: (e as Error).message, ...(code ? { code } : {}) });
      if (step.path === OPT_OUT_FILE) return { applied, failed }; // never strip Hunch without the marker that keeps it out
    }
  }
  for (const rel of PRUNE_DIRS) {
    const dir = join(plan.root, rel);
    try { if (readdirSync(dir).length === 0) rmdirSync(dir); } catch { /* absent or not empty */ }
  }
  if (plan.purge) {
    const common = isGitRepo(plan.root) ? gitCommonDir(plan.root) : "";
    if (common) {
      const dir = join(common, "hunch");
      try { if (readdirSync(dir).length === 0) rmdirSync(dir); } catch { /* absent or not empty */ }
    }
  }
  return { applied, failed };
}

export function formatUninstallPlan(plan: UninstallPlan, dryRun: boolean): string[] {
  // A refused run changed nothing: list only what stands in its way.
  if (plan.refused.length) return plan.refused.map((r) => `  ✗ ${r.path}: ${r.reason}`);
  const verb = (k: UninstallStep["kind"]): string => ({ edit: dryRun ? "would edit" : "edited", delete: dryRun ? "would delete" : "deleted", create: dryRun ? "would create" : "created", keep: "kept" })[k];
  const icon = (k: UninstallStep["kind"]): string => (k === "keep" ? "·" : "✓");
  const out: string[] = [];
  for (const s of plan.steps) out.push(`  ${icon(s.kind)} ${verb(s.kind)} ${s.path} — ${s.note}`);
  for (const w of plan.warnings ?? []) out.push(`  ⚠ ${w}`);
  return out;
}

/** What stands in the way of the steps that failed, and what to do about it. */
export function uninstallObstacle(root: string, failed: UninstallResult["failed"]): string {
  const folder = failed.find((f) => f.path === OPT_OUT_FILE && statSync(join(root, OPT_OUT_FILE), { throwIfNoEntry: false })?.isDirectory());
  if (folder) return `${OPT_OUT_FILE} has to be a file, and a folder of that name stands there. Move it away, then run it again.`;
  const every = (...codes: string[]): boolean => failed.every((f) => codes.includes(f.code ?? ""));
  if (every("EROFS")) return `${root} is read-only, so Hunch can't be taken out of it. Run this where the project can be written to.`;
  if (every("EBUSY")) return "Another program still has these files open. Close your editor and assistant, then run it again.";
  // Windows refuses an open file with the codes of a missing permission: there the folder itself can be written to.
  const writable = (path: string): boolean => { try { accessSync(path, constants.W_OK); return true; } catch { return false; } };
  const locked = failed.some((f) => { const at = resolve(root, f.path); return !writable(root) || (existsSync(at) && !writable(at)) || (existsSync(dirname(at)) && !writable(dirname(at))); });
  if (!locked && every("EBUSY", "EPERM", "EACCES")) return "Another program still has these files open, or they belong to another user. Close your editor and assistant, then run it again.";
  if (every("EACCES", "EPERM", "EROFS")) return `You have no permission to change these files in ${root}. Run it as the user they belong to, or get write permission first.`;
  return "Put these right, then run it again.";
}

const INSTRUCTIONS = /(?:^|\/)(?:CLAUDE|AGENTS|copilot-instructions)\.md$|\/rules\//;
/** The short version of what was done: what went, what stayed and why. */
export function uninstallSummary(plan: UninstallPlan, applied: readonly UninstallStep[]): string[] {
  const gone = applied.filter((s) => (s.kind === "edit" || s.kind === "delete")), parts = new Set<string>();
  for (const s of gone) {
    parts.add(INSTRUCTIONS.test(s.path) ? "the instructions for your assistants"
      : /git hook|merge.*(?:drivers|routes)|merge-driver/.test(s.note) ? "the Git hooks"
      : s.path.startsWith(".github/workflows/") ? "the check on GitHub"
      : s.path === ".hunch/" ? "the memory (.hunch/)"
      : /ignore$|exclude$|^\.hunch-cache|git dir|safety copies/.test(`${s.path}`) || /git dir|safety copies|derived cache/.test(s.note) ? "its own leftovers"
      : "the assistant settings");
  }
  const memory = applied.find((s) => s.kind === "keep" && s.path === ".hunch/");
  return [
    ...(parts.size ? [`  ✓ Taken out: ${[...parts].join(", ")}. Your own text and settings stay`] : []),
    ...(memory ? ["  ✓ Your memory is kept in .hunch/ (hunch uninstall --purge deletes it too)"] : []),
    ...applied.filter((s) => s.kind === "keep" && s !== memory).map((s) => `  · Still there: ${s.path} — ${s.note}`),
    ...(plan.warnings ?? []).map((w) => `  ⚠ ${w}`),
  ];
}
