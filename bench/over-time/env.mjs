// What every run gets, whichever arm: an environment of its own, and shared caches for the languages' tools.
import { cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { delimiter, join } from "node:path";

/** Settings of the session that starts the bench are not the runs'. What the login needs stays. */
const DROP = /^(?:HUNCH_|GIT_|XDG_|npm_|CLAUDE_CODE_(?:SESSION_ID|SYNC_|MESSAGING_|DEBUG|SESSION_ATTENDED)|CLAUDE_(?:PROJECT_DIR|CONFIG_DIR|EFFORT|AUTOCOMPACT))/;
/** Tools that keep a cache in HOME would start cold in every run. */
const CACHES = { GOCACHE: "go-build", GOMODCACHE: "go-mod", npm_config_cache: "npm", PYTHONPYCACHEPREFIX: "pycache" };

/** The environment of one person: own HOME, own Git name, nothing of the one who runs the bench but the login. */
export function personEnv(data, home, name, { path = [], more = {} } = {}) {
  mkdirSync(home, { recursive: true });
  const config = join(home, ".gitconfig");
  // No tidying up in the background: a project copied right after a commit would lose git's lock file halfway.
  if (!existsSync(config)) writeFileSync(config, `[user]\n\tname = ${name}\n\temail = ${name.toLowerCase()}@example.test\n[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n[advice]\n\tdetachedHead = false\n[core]\n\tautocrlf = false\n[gc]\n\tauto = 0\n[maintenance]\n\tauto = false\n`);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !DROP.test(key)));
  for (const [key, folder] of Object.entries(CACHES)) { env[key] = join(data, "cache", folder); mkdirSync(env[key], { recursive: true }); }
  return { ...env, HOME: home, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", GIT_TERMINAL_PROMPT: "0", GOFLAGS: "-mod=mod", GOTOOLCHAIN: "local", PATH: [...path, process.env.PATH].join(delimiter), ...more };
}
/** The same person at a terminal: programs must not take the shell for one that an assistant opened. The login stays. */
export const terminal = (env) => Object.fromEntries(Object.entries(env).filter(([key]) => !/^(?:CLAUDECODE$|CLAUDE_CODE_ENTRYPOINT$|AI_AGENT|CODEX|CURSOR)/.test(key)));

/** node_modules of a project, installed once and linked into each run. */
export function modules(data, projectDir, name, root) {
  const kept = join(data, "modules", name);
  if (!existsSync(join(kept, ".done"))) {
    rmSync(kept, { recursive: true, force: true });
    const work = `${kept}.work`;
    rmSync(work, { recursive: true, force: true });
    mkdirSync(work, { recursive: true });
    cpSync(join(projectDir, "package.json"), join(work, "package.json"));
    const r = spawnSync("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--no-package-lock"], { cwd: work, encoding: "utf8", timeout: 600_000 });
    if (r.status !== 0) throw new Error(`npm install for ${name}: ${r.stderr.slice(-400)}`);
    writeFileSync(join(work, ".done"), "");
    renameSync(work, kept);
  }
  rmSync(join(root, "node_modules"), { recursive: true, force: true });
  const r = spawnSync("cp", ["-al", join(kept, "node_modules"), join(root, "node_modules")]);
  if (r.status !== 0) spawnSync("cp", ["-a", join(kept, "node_modules"), join(root, "node_modules")]);
}
