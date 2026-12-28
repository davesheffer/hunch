import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import type { Command } from "commander";
import { withoutBom } from "../core/jsonc.js";
import { findRoot } from "../core/paths.js";
import { isNewerVersion } from "../core/newerVersion.js";
import { HUNCH_PACKAGE_NAME } from "../core/version.js";
import { inspectIntegrations, newerHere } from "../integrations/health.js";

type Run = (args: string[], capture?: boolean) => string;
export interface UpdateOptions { global?: boolean; dryRun?: boolean }

/** Arguments come only from fixed commands and a validated registry version.
 * Windows needs the shell to resolve npm.cmd; cwd is never interpolated. */
export function runNpm(root: string, args: string[], capture = false): string {
  if (args.some(arg => !/^[a-zA-Z0-9@/_.=+:-]+$/.test(arg))) throw new Error("unsafe npm argument");
  const windows = process.platform === "win32";
  const result = spawnSync(windows ? `npm ${args.join(" ")}` : "npm", windows ? [] : args, {
    cwd: root, shell: windows, windowsHide: true,
    encoding: "utf8", stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
    // npm's own news is not what the person asked about.
    env: { ...process.env, npm_config_update_notifier: "false", npm_config_fund: "false", npm_config_audit: "false" },
  });
  if ((result.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") throw new Error("npm can't be found on this computer; it comes with Node.js");
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`npm ${args.join(" ")} failed (${result.status ?? result.signal})${result.stderr ? `: ${result.stderr.trim()}` : ""}`);
  return result.stdout ?? "";
}

export type Manager = "npm" | "pnpm" | "yarn" | "bun";
const GLOBAL_UPGRADE = { pnpm: "pnpm add -g", yarn: "yarn global add", bun: "bun add -g" } as const;
type Probe = (manager: Manager, root: string) => string;

/** The directory that holds a manager's global packages. Commands are fixed strings.
 * pnpm/yarn run from the home directory so the repository can neither shadow them
 * (Windows searches cwd first) nor make corepack refuse them. */
export function probeGlobalRoot(manager: Manager, root: string): string {
  if (manager === "bun") return join(process.env.BUN_INSTALL || join(homedir(), ".bun"), "install", "global", "node_modules");
  const args = manager === "yarn" ? ["global", "dir"] : ["root", "-g"];
  const windows = process.platform === "win32";
  const result = spawnSync(windows ? `${manager} ${args.join(" ")}` : manager, windows ? [] : args, {
    cwd: manager === "npm" ? root : homedir(), shell: windows, windowsHide: true,
    encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: manager === "npm" ? 60_000 : 10_000,
  });
  const dir = result.status === 0 ? result.stdout.trim() : "";
  if (!dir) throw new Error(`${manager} global root unavailable`);
  // Take the parent: pnpm's global packages can sit beside the reported node_modules.
  if (manager === "pnpm") return dirname(dir);
  return manager === "yarn" ? join(dir, "node_modules") : dir;
}

/** Which manager's global tree holds the running CLI? Then a local-only install
 * would leave this binary on the old version. Unknown means not global (null).
 * npm compares real paths only, so an `npm link`ed checkout stays not-global.
 * For the others the invoked path counts too: pnpm 11+ runs global packages through
 * a link under its root whose target is in the shared store, outside that root. */
export function runningFromGlobalInstall(root: string, probe: Probe = probeGlobalRoot, entry: string | undefined = process.argv[1]): Manager | null {
  if (!entry) return null;
  const real = (path: string): string => { try { return realpathSync(path); } catch { return path; } };
  const realEntry = real(resolve(entry));
  const under = (path: string, dir: string): boolean => path === dir || path.startsWith(dir + sep);
  for (const manager of ["npm", "pnpm", "yarn", "bun"] as const) {
    try {
      const raw = resolve(probe(manager, root));
      const matched = manager === "npm"
        ? under(realEntry, real(raw))
        : [raw, real(raw)].some(dir => under(resolve(entry), dir) || under(realEntry, dir));
      if (matched) return manager;
    } catch { /* missing tool: try the next manager */ }
  }
  return null;
}

const OFFLINE = /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|ERR_SOCKET_TIMEOUT|network/i;
/** Why an npm step failed, without its command line and its stack. */
function reason(e: unknown): string {
  const said = (e as Error).message.replace(/^npm .*? failed \((\w+)\)(?:: )?/, "");
  const code = /\b(EACCES|EPERM|EROFS)\b/.exec(said)?.[1];
  if (code) return `no permission to write where npm keeps it (${code})`;
  if (OFFLINE.test(said)) return "npm could not be reached";
  return said.split("\n").map((l) => l.replace(/^npm (?:error|ERR!) ?/, "").trim()).filter((l) => l && !/^A complete log/.test(l)).slice(0, 2).join(", ");
}
const commandLine = (args: string[]): string => `npm ${args.join(" ")}`;

/** Fail unless npm's global tree now holds exactly the target version. */
function verifyGlobalVersion(run: Run, version: string): void {
  let installed: unknown;
  try {
    const tree = JSON.parse(run(["ls", "--global", "--depth=0", "--json", HUNCH_PACKAGE_NAME], true));
    installed = tree?.dependencies?.[HUNCH_PACKAGE_NAME]?.version;
  } catch (e) {
    throw new Error(`could not verify the global Hunch version after install: ${(e as Error).message}`);
  }
  if (installed !== version) throw new Error(`global Hunch is ${String(installed)} after install, expected ${version}; update did not take effect`);
}

/** Fresh child execution is essential: the currently running CLI still has the
 * old modules loaded after npm replaces its installation. */
export function updateHunch(root: string, opts: UpdateOptions = {}, run: Run = (args, capture) => runNpm(root, args, capture), log: (line: string) => void = console.log, globalOwner: () => Manager | null = () => runningFromGlobalInstall(root)): void {
  const file = join(root, "package.json");
  let manifest;
  try { manifest = existsSync(file) ? JSON.parse(withoutBom(readFileSync(file, "utf8"))) : {}; }
  catch (e) { throw new Error("package.json has a typing error. Correct it, then run hunch update again. Nothing was changed.", { cause: e }); }
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) throw new Error("package.json must contain an object");
  if (manifest.name === HUNCH_PACKAGE_NAME) throw new Error("Run hunch update in a consumer repository, not Hunch's own source checkout.");
  const sections = ["dependencies", "devDependencies", "optionalDependencies"] as const;
  const declared = sections.filter(section => {
    const deps = manifest[section];
    if (deps !== undefined && (!deps || typeof deps !== "object" || Array.isArray(deps))) throw new Error(`invalid ${section} in package.json`);
    return deps && Object.hasOwn(deps, HUNCH_PACKAGE_NAME);
  });
  if (declared.length > 1) throw new Error("Hunch is declared in multiple dependency sections; resolve the duplicate before updating.");
  if (declared.length && (manifest.workspaces || (manifest.packageManager && !/^npm@/.test(manifest.packageManager)) || ["pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb"].some(name => existsSync(join(root, name))))) {
    throw new Error("Automatic dependency updates currently support standalone npm projects. Update Hunch to an exact version with your package manager, then run hunch integrations repair-pins.");
  }
  let latest: string;
  try { latest = run(["view", `${HUNCH_PACKAGE_NAME}@latest`, "version", "--json"], true); } catch (e) {
    const said = (e as Error).message, offline = OFFLINE.test(said);
    throw new Error(offline ? "npm could not be reached. Nothing was changed." : `${said.split("\n")[0]!}\nNothing was changed.`, { cause: e });
  }
  const version: unknown = JSON.parse(latest);
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) throw new Error("npm returned an invalid Hunch version");
  // npm can be behind: a release that was taken back, or a registry of your own that lags.
  const own = declared[0] ? /^[~^]?(\d+\.\d+\.\d+\S*)$/.exec(String(manifest[declared[0]][HUNCH_PACKAGE_NAME]))?.[1] : undefined;
  const ahead = own && isNewerVersion(own, version) ? own : newerHere(root, version);
  if (ahead) throw new Error(`This project uses Hunch ${ahead}, newer than ${version}, the latest that npm offers here. Nothing was changed.`);
  const spec = `${HUNCH_PACKAGE_NAME}@${version}`;
  const commands: string[][] = [];
  if (declared.length) {
    const flag = { dependencies: "--save-prod", devDependencies: "--save-dev", optionalDependencies: "--save-optional" }[declared[0]!];
    commands.push(["install", flag, "--save-exact", spec]);
  }
  // A global CLI must be upgraded too, or it keeps running the old version after "success".
  const owner = globalOwner();
  // Another manager owns the running CLI: npm would upgrade a different copy, so only print its command.
  const foreign = owner && owner !== "npm" ? owner : null;
  const global = !foreign && (!declared.length || !!opts.global || owner === "npm");
  const globalInstall = ["install", "--global", spec];
  // With a local dependency the global step goes last: a failure there (EACCES) must not
  // leave package.json bumped while the pins are still stale. Global-only has nothing local to strand.
  if (global && !declared.length) commands.push(globalInstall);
  // The alias prevents npm exec from substituting a stale local hunch binary.
  const bringAlong = ["exec", "--yes", `--package=hunch-exact@npm:${spec}`, "--", "hunch", "integrations", "repair-pins"];
  commands.push(bringAlong);
  if (global && declared.length) commands.push(globalInstall);
  log(opts.dryRun ? `The latest Hunch is ${version}. hunch update would bring to it:` : `Updating Hunch to ${version}. This can take a minute.`);
  const foreignHint = foreign ? `The Hunch you run was installed with ${foreign}, so ${foreign} has to update it. Run: ${GLOBAL_UPGRADE[foreign]} ${HUNCH_PACKAGE_NAME}@latest` : null;
  const finishGlobal = (): void => {
    try {
      run(globalInstall, true);
      verifyGlobalVersion(run, version);
    } catch (e) {
      log(`This project is on Hunch ${version}, but the Hunch on this computer was not updated: ${reason(e)}`);
      log(`Run this to finish: ${commandLine(globalInstall)}`);
      throw e;
    }
  };
  for (const args of commands) {
    log(`  · ${args === globalInstall ? "the Hunch on this computer" : args === bringAlong ? "what Hunch set up in this project" : "the Hunch in this project's package.json"}`);
    if (opts.dryRun) continue;
    if (args === globalInstall && declared.length) {
      try { finishGlobal(); } catch (e) { throw new Error(`the Hunch on this computer was not updated: ${reason(e)}`, { cause: e }); }
      continue;
    }
    try {
      // The new release says itself what it changed; npm's own output is kept for a failure.
      run(args, args !== bringAlong);
      if (args === globalInstall) verifyGlobalVersion(run, version);
    } catch (e) {
      const why = reason(e);
      if (args !== bringAlong) throw new Error(`Hunch was not updated: ${why}\nRun this yourself to see all of it${/\((?:EACCES|EPERM)\)/.test(why) && args === globalInstall && process.platform !== "win32" ? ", with sudo in front if npm belongs to the system" : ""}: ${commandLine(args)}`, { cause: e });
      const behind = `not everything in this project could be brought to Hunch ${version}${why ? ` (${why})` : ", for the reason above"}`;
      // A failed repair-pins (e.g. drift it never fixes) must not strand a pending global install.
      if (global && declared.length) {
        try { finishGlobal(); } catch (g) {
          throw new Error(`${behind}, and the Hunch on this computer was not updated (${reason(g)})`, { cause: e });
        }
      }
      throw new Error(`${behind}. Put that right, then run hunch update again`, { cause: e });
    }
  }
  if (foreignHint) log(foreignHint);
  if (!opts.dryRun) {
    // What was changed, Codex's own step included, is said by the new release above.
    log(declared.length || inspectIntegrations(root).harnesses.length
      ? `Done: Hunch ${version}. Restart or reconnect your assistants to load it, and commit the files it changed, if any, so your team gets them.`
      : `Hunch ${version} is installed. Restart or reconnect your assistants to load it. There is no Hunch in this folder yet: hunch init adds it.`);
  }
}

export function registerUpdateCommand(program: Command): void {
  program.command("update")
    .description("Update Hunch, and everything it set up in this project, to the latest version.")
    .option("--global", "also update the global CLI when a repository dependency exists (done automatically when the running CLI is the global one); for a pnpm, Yarn or Bun global CLI, update prints that manager's command instead")
    .option("--dry-run", "say what would be updated, without changing anything")
    .action((opts: UpdateOptions) => updateHunch(findRoot(), opts));
}
