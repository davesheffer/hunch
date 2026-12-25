/** Runs its arguments as a Node process and waits for it. */
const HOST = 'require("node:child_process").spawnSync(process.execPath, process.argv.slice(1), { stdio: "ignore", windowsHide: true });';

/** Node arguments for a background worker that is spawned `detached` and itself runs Git.
 *  On Windows a detached process has no console, so each Git command it starts opens one of its
 *  own: a window that flashes up, and a worker several times slower. A small host without a
 *  console starts the worker with one hidden console, which all its commands share. */
export function detachedNodeArgs(args: readonly string[], platform: NodeJS.Platform = process.platform): string[] {
  return platform === "win32" ? ["-e", HOST, "--", ...args] : [...args];
}
