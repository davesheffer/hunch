// Where a run happens: a copy of the project laid over one shared, untouched copy, with its own HOME and package caches.
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { git } from "../rules-ab/run.mjs";
import { ignore } from "./install.mjs";
import { changeOf, missing } from "./meaning.mjs";
import { bare, setup } from "./projects.mjs";

export const HERE = fileURLToPath(new URL(".", import.meta.url));
/** Copies of the bench's own helpers in a run's folder: a session gets a /tmp of its own, and this checkout may be in the
 *  hidden one. Gives the folder for PATH (`claude` in front of the real one), the stand-in and the hook timer. */
export function helpers(dir) {
  const to = join(dir, "bench");
  if (!existsSync(to)) {
    for (const d of ["bin", "stub"]) cpSync(join(HERE, d), join(to, d), { recursive: true });
    cpSync(join(HERE, "..", "over-time", "tools", "timed-hook.mjs"), join(to, "timed-hook.mjs"));
    cpSync(join(HERE, "..", "over-time", "tools", "timed-server.mjs"), join(to, "timed-server.mjs"));
    writeFileSync(join(to, "package.json"), '{ "type": "module" }\n');
  }
  return { bin: join(to, "bin"), stub: join(to, "stub", "claude"), timer: join(to, "timed-hook.mjs"), server: join(to, "timed-server.mjs") };
}
const TOOLS = { helm: "helm.sh/helm/v3/cmd/helm@v3.19.0", actionlint: "github.com/rhysd/actionlint/cmd/actionlint@v1.7.12", unittest: "github.com/helm-unittest/helm-unittest@v1.3.0" };

const KEEP = /^(?:PATH|LANG|LC_ALL|TERM|TZ|https?_proxy|no_proxy|JAVA_HOME)$|_CA_|CAINFO$|CA_BUNDLE$|CERT_FILE$|^NODE_EXTRA_CA_CERTS$/i;
/** Settings that put every language's packages in `caches`, and that keep it off the network unless `online`. */
export function langEnv(home, { caches, user, online, npm, node }) {
  // Go and Cargo compile anew when their downloaded sources move, so these stay where they are; nothing writes there offline.
  const real = homedir(), still = join(home, "caches");
  return {
    HOME: user, USER: "root", LOGNAME: "root", SHELL: "/bin/sh", XDG_RUNTIME_DIR: join(user, ".run"), XDG_CONFIG_HOME: join(user, ".config"), XDG_CACHE_HOME: join(user, ".cache"), XDG_DATA_HOME: join(user, ".local", "share"), CI: "1",
    PATH: [...(node ? [nodeBin(home, node)] : []), join(home, "tools", "bin"), join(home, "tools", "node", "node_modules", ".bin"), join(real, ".cargo", "bin"), process.env.PATH].join(delimiter),
    GOPATH: join(caches, "go"), GOMODCACHE: join(still, "go", "pkg", "mod"), GOCACHE: join(caches, "go-build"), GOFLAGS: "-modcacherw", GOTOOLCHAIN: online ? "auto" : "local",
    CARGO_HOME: join(still, "cargo"), RUSTUP_HOME: process.env.RUSTUP_HOME ?? join(real, ".rustup"), BUNDLE_PATH: join(caches, "gems"), COMPOSER_HOME: join(caches, "composer"), COMPOSER_ALLOW_SUPERUSER: "1",
    UV_CACHE_DIR: join(caches, "uv"), UV_PYTHON_INSTALL_DIR: join(home, "tools", "python"), HELM_PLUGINS: join(home, "tools", "helm-plugins"), npm_config_cache: npm ?? join(caches, "npm"), npm_config_update_notifier: "false", PYTHONDONTWRITEBYTECODE: "1", SETUPTOOLS_SCM_PRETEND_VERSION: "99.0.0",
    ...(online ? {} : { GOPROXY: "off", CARGO_NET_OFFLINE: "true", UV_OFFLINE: "1", PIP_NO_INDEX: "1", COMPOSER_DISABLE_NETWORK: "1", npm_config_offline: "true", GIT_ALLOW_PROTOCOL: "file" }),
  };
}
const cleanEnv = (home, options) => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => KEEP.test(k))), ...langEnv(home, options) });
export function runIn(cwd, env, cmd, args, timeout = 300_000) {
  const r = spawnSync(cmd, args, { cwd, env, encoding: "utf8", timeout, killSignal: "SIGKILL", maxBuffer: 1 << 28 });
  return { ok: r.status === 0, late: r.error?.code === "ETIMEDOUT", out: `${r.stdout ?? ""}${r.stderr ?? ""}${r.error && r.status === null ? r.error.message : ""}` };
}

/** Another Node than this machine's, for a project that refuses it: npm and npx stop in such a folder, and Hunch's hooks
 *  and server start through npx. Every arm gets it. */
const nodeBin = (home, version) => join(home, "tools", `node-${version}`, "node_modules", "node", "bin");
function addNode(home, version) {
  if (existsSync(join(nodeBin(home, version), "node"))) return;
  const dir = join(home, "tools", `node-${version}`), user = join(home, "tools", "home");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "package.json"), "{}\n");
  const r = runIn(dir, cleanEnv(home, { caches: join(home, "caches"), user, online: true }), "npm", ["install", "--no-audit", "--no-fund", `node@${version}`], 600_000);
  if (!r.ok || !existsSync(join(nodeBin(home, version), "node"))) throw new Error(`Node ${version}: ${r.out.slice(-300)}`);
}

/** Command-line tools the DevOps checks need. The assistant finds them on its PATH, in every arm. */
export function tools(home) {
  const dir = join(home, "tools"), bin = join(dir, "bin"), plugin = join(dir, "helm-plugins", "unittest"), user = join(dir, "home"), caches = join(dir, "building");
  if (existsSync(join(dir, "done"))) return;
  for (const d of [bin, plugin, user]) mkdirSync(d, { recursive: true });
  const env = { ...cleanEnv(home, { caches, user, online: true }), GOBIN: bin, GOMODCACHE: join(caches, "mod") }, must = (...a) => { const r = runIn(user, env, ...a, 900_000); if (!r.ok) throw new Error(`${a[1].join(" ")}: ${r.out.slice(-400)}`); return r.out; };
  must("go", ["install", TOOLS.helm]);
  must("go", ["install", TOOLS.actionlint]);
  // Its go.mod has replacements, so it can't be installed by name; it is built in a copy of its own source.
  const source = JSON.parse(must("go", ["mod", "download", "-json", TOOLS.unittest]).replace(/^[^{]*/, "")).Dir, copy = join(dir, "unittest");
  cpSync(source, copy, { recursive: true });
  must("go", ["build", "-C", copy, "-o", join(plugin, "untt"), "./cmd/helm-unittest"]);
  for (const d of [copy, caches]) rmSync(d, { recursive: true, force: true });
  writeFileSync(join(plugin, "plugin.yaml"), `name: "unittest"\nversion: "${TOOLS.unittest.split("@v")[1]}"\nusage: "unittest for helm charts"\ndescription: "Unit test for helm chart in YAML"\nignoreFlags: false\ncommand: "$HELM_PLUGIN_DIR/untt"\n`);
  mkdirSync(join(dir, "node"), { recursive: true });
  writeFileSync(join(dir, "node", "package.json"), "{}\n");
  must("npm", ["install", "--prefix", join(dir, "node"), "--no-audit", "--no-fund", "yaml@2.8.1", "bats@1.12.0"]);
  writeFileSync(join(dir, "done"), "");
}
export const yamlOf = async (home) => (await import(pathToFileURL(join(home, "tools", "node", "node_modules", "yaml", "dist", "index.js")).href)).default;

/** The project as it was before the commit, with its packages: made once per task and never written to again. Its
 *  history is a copy that ends at that commit, so nothing later can be found in it. */
export function base(home, task) {
  const dir = join(home, "bases", task.id), root = join(dir, task.project), done = join(dir, "done");
  const { install, dir: sub, node } = setup(task.project, task.kind);
  if (node) addNode(home, node);
  if (existsSync(done)) return root;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  git(root, "init", "-q", "-b", "main");
  git(root, "fetch", "-q", "--no-tags", `file://${bare(home, task.project)}`, task.base);
  git(root, "reset", "-q", "--hard", "FETCH_HEAD");
  rmSync(join(root, ".git", "FETCH_HEAD"), { force: true });
  rmSync(join(root, ".git", "logs"), { recursive: true, force: true });
  ignore(root);
  const caches = join(home, "caches"), user = join(home, "tools", "home");
  for (const d of [caches, user]) mkdirSync(d, { recursive: true });
  const env = cleanEnv(home, { caches, user, online: true, node });
  install({ home, root, sub, caches, runs: task.runs, date: git(root, "log", "-1", "--format=%cI").trim(), run: (cmd, args) => runIn(root, env, cmd, args, 900_000) });
  writeFileSync(done, "");
  return root;
}

/** What an assistant's shell must not use to look up the real change. Each says so and fails. */
function shims(home) {
  const dir = join(home, "tools", "shims");
  if (existsSync(join(dir, "gh"))) return dir;
  mkdirSync(dir, { recursive: true });
  for (const name of ["curl", "wget", "gh"]) { writeFileSync(join(dir, name), `#!/bin/sh\necho "${name}: the network is off here" >&2\nexit 7\n`); chmodSync(join(dir, name), 0o755); }
  return dir;
}

function mount(lowers, at, dir) {
  const upper = join(dir, "upper"), work = join(dir, "work");
  for (const d of [upper, work, at]) mkdirSync(d, { recursive: true });
  execFileSync("mount", ["-t", "overlay", "overlay", "-o", `lowerdir=${lowers.join(":")},upperdir=${upper},workdir=${work}`, at], { stdio: ["ignore", "ignore", "pipe"] });
}
const unmount = (at) => { spawnSync("umount", [at]).status === 0 || spawnSync("umount", ["-l", at]); };
/** Stops what a run left behind (servers, Hunch's own helper): every process whose HOME is this run's. */
function stopAll(user) {
  for (let again = 0; again < 3; again++) {
    let left = 0;
    for (const pid of readdirSync("/proc").filter((p) => /^\d+$/.test(p) && Number(p) !== process.pid)) {
      try { if (readFileSync(`/proc/${pid}/environ`, "latin1").split("\0").includes(`HOME=${user}`)) { process.kill(Number(pid), "SIGKILL"); left++; } } catch { /* gone, or not ours */ }
    }
    if (!left) return;
    spawnSync("sleep", ["0.2"]);
  }
}

/** A fresh place for one run. `over` is what an arm adds to the base: the set-up project with its memory. */
export function place(home, task, { over = [], npm, keep } = {}) {
  mkdirSync(join(home, "work"), { recursive: true });
  const dir = mkdtempSync(join(home, "work", `run-${process.pid}-`)), root = join(dir, task.project), user = join(dir, "home"), caches = join(dir, "caches"), from = base(home, task);
  for (const d of [".claude", ".run"]) mkdirSync(join(user, d), { recursive: true });
  writeFileSync(join(user, ".gitconfig"), "[user]\n\tname = Developer\n\temail = developer@example.test\n[safe]\n\tdirectory = *\n[commit]\n\tgpgsign = false\n[gc]\n\tauto = 0\n");
  mount([...over, from], root, join(dir, "over"));
  mount([join(home, "caches")], caches, join(dir, "over-caches"));
  relocate(root, from);
  const { node } = setup(task.project, task.kind), env = cleanEnv(home, { caches, user, node }), lang = langEnv(home, { caches, user, npm, node });
  return {
    dir, root, user, env, upper: join(dir, "over", "upper"),
    // Claude Code keeps its login where it is; everything else in HOME is this run's own.
    agentEnv() {
      const login = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), ".credentials.json"), link = join(user, ".claude", ".credentials.json");
      if (existsSync(login) && !existsSync(link)) symlinkSync(login, link);
      const mine = { ...lang, PATH: [shims(home), lang.PATH].join(delimiter), NODE_PATH: undefined, NPM_CONFIG_USERCONFIG: undefined, CLAUDE_CONFIG_DIR: undefined };
      for (const k of Object.keys(process.env)) if (/^GIT_(?!SSL)|TOKEN$/.test(k) && !/^(?:CLAUDE|ANTHROPIC)/.test(k)) mine[k] = undefined;
      return { ...mine, GIT_ALLOW_PROTOCOL: "file", GIT_TERMINAL_PROMPT: "0" };
    },
    stop: () => stopAll(user),
    dispose() {
      stopAll(user);
      for (const at of [root, caches]) unmount(at);
      if (!keep) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}
/** After a crash: takes away what a run left whose process is gone. */
export function sweep(home) {
  const all = join(home, "work"), dirs = existsSync(all) ? readdirSync(all).filter((d) => /^run-\d+-/.test(d) && !existsSync(`/proc/${d.split("-")[1]}`)).map((d) => join(all, d)) : [];
  const points = readFileSync("/proc/mounts", "utf8").split("\n").map((l) => l.split(" ")[1]).reverse();
  for (const dir of dirs) { stopAll(join(dir, "home")); for (const at of points) if (at?.startsWith(`${dir}/`)) unmount(at); rmSync(dir, { recursive: true, force: true }); }
}

/** A Python environment knows its own path; in the copy it has to be the copy's. */
function relocate(root, from) {
  const venv = join(root, ".venv");
  if (!existsSync(venv)) return;
  const found = spawnSync("grep", ["-rIlF", "--include=*.pth", "--include=__editable__*", "--include=direct_url.json", "--include=RECORD", from, join(venv, "lib")], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
  const bin = readdirSync(join(venv, "bin")).map((f) => join(venv, "bin", f)).filter((f) => { try { readlinkSync(f); return false; } catch { return statSync(f).size < 100_000; } });
  for (const file of [...found, ...bin, join(venv, "pyvenv.cfg")]) { const text = readFileSync(file, "utf8"); if (text.includes(from)) writeFileSync(file, text.replaceAll(from, root)); }
}

const show = (home, task, rev, file) => { const r = spawnSync("git", ["-C", bare(home, task.project), "show", `${rev}:${file}`], { maxBuffer: 1 << 28 }); return r.status === 0 ? r.stdout : null; };
function put(home, task, root, files) {
  for (const f of files) {
    const text = show(home, task, task.sha, f), to = join(root, f);
    if (text === null) { rmSync(to, { force: true }); continue; }
    mkdirSync(dirname(to), { recursive: true });
    if (existsSync(to)) writeFileSync(to, text); else { rmSync(to, { force: true }); writeFileSync(to, text); }
    if (/^100755/.test(git(bare(home, task.project), "ls-tree", task.sha, "--", f))) chmodSync(to, 0o755);
  }
}
/** The real commit's own change to the source. */
export const solve = (home, task, root) => put(home, task, root, task.src);

/** The commit's tests, put over whatever is there, and run; for workflows and the like, the change compared by meaning. */
export function judge(home, task, at, yaml) {
  if (task.kind === "ci") {
    try {
      const files = (after) => Object.fromEntries(task.src.map((f) => [f, [String(show(home, task, task.base, f) ?? ""), after(f)]]));
      const wanted = changeOf(files((f) => String(show(home, task, task.sha, f) ?? "")), yaml), got = changeOf(files((f) => (existsSync(join(at.root, f)) ? readFileSync(join(at.root, f), "utf8") : "")), yaml);
      const lacks = missing(wanted, got), workflows = task.src.filter((f) => f.startsWith(".github/workflows/"));
      const lint = lacks.length || !workflows.length ? { ok: true, out: "" } : lintNew(home, task, at, workflows);
      return { ok: !lacks.length && lint.ok, out: [...lacks, lint.out].join("\n").slice(-1500) };
    } catch (e) { return { ok: false, out: `not readable: ${e.message}`.slice(0, 1500) }; }
  }
  put(home, task, at.root, task.tests);
  const { run, dir = "." } = setup(task.project, task.kind);
  const [cmd, ...args] = run(task.runs.map((f) => (dir !== "." && f.startsWith(`${dir}/`) ? f.slice(dir.length + 1) : f)));
  const r = runIn(join(at.root, dir), at.env, cmd, args);
  return { ok: r.ok, late: r.late, out: r.out.slice(-1500) };
}
/** A workflow may already have complaints; the change must not add one. */
function lintNew(home, task, at, files) {
  const kinds = (cwd) => runIn(cwd, at.env, "actionlint", ["-shellcheck=", "-pyflakes=", "-format", "{{range $e := .}}{{$e.Message}}\n{{end}}", ...files]).out.split("\n").filter(Boolean);
  const had = kinds(base(home, task)), more = kinds(at.root);
  return { ok: more.length <= had.length, out: more.filter((m) => !had.includes(m)).join("\n") };
}

/** Does the check tell the change apart? Nothing done has to fail; the real change has to pass, twice. */
export function prove(home, task, yaml) {
  const attempt = (change) => { const at = place(home, task); try { if (change) solve(home, task, at.root); return judge(home, task, at, yaml); } finally { at.dispose(); } };
  const nothing = attempt(false);
  if (nothing.ok) return { good: false, why: "tests pass without the change" };
  if (nothing.late) return { good: false, why: "the check takes too long" };
  const change = [attempt(true), attempt(true)], bad = change.filter((r) => !r.ok);
  return bad.length ? { good: false, why: bad.length === 1 ? "not steady: passes one time of two" : bad[0].late ? "the check takes too long" : "tests fail with the change", out: bad[0].out, nothing: nothing.out } : { good: true, nothing: nothing.out };
}
