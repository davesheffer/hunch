// Public projects whose own history gives the tasks. Nothing of them is copied into this repository.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ENV, git } from "../rules-ab/run.mjs";

const nodeTest = (files) => [process.execPath, "--test", "--test-timeout=60000", ...files];
/** src: the code a task changes. test: test files that run on their own. run: how. */
export const PROJECTS = {
  fastify: { url: "https://github.com/fastify/fastify", src: /^(?:lib\/.*|fastify)\.js$/, test: /^test\/.*\.test\.js$/, run: nodeTest },
  undici: { url: "https://github.com/nodejs/undici", src: /^lib\/.*\.js$/, test: /^test\/(?!wpt|fixtures|utils|jest|bundle|fuzz)[^.]*\.js$/, run: nodeTest },
  eslint: { url: "https://github.com/eslint/eslint", src: /^lib\/.*\.js$/, test: /^tests\/lib\/.*\.js$/, run: (files) => ["node_modules/.bin/mocha", "--timeout", "60000", ...files] },
  webpack: { url: "https://github.com/webpack/webpack", src: /^lib\/.*\.js$/, test: /^test\/unitCases\/.*\.unittest\.js$/, run: (files) => [process.execPath, "--expose-gc", "--max-old-space-size=4096", "--experimental-vm-modules", "node_modules/jest-cli/bin/jest.js", "--runInBand", "--coverage=false", ...files] },
  axios: { url: "https://github.com/axios/axios", src: /^lib\/.*\.js$/, test: /^tests\/unit\/.*\.test\.js$/, run: (files) => ["node_modules/.bin/vitest", "run", "--project", "unit", ...files] },
  stylelint: { url: "https://github.com/stylelint/stylelint", src: /^lib\/(?!.*__tests__).*\.mjs$/, test: /^lib\/.*__tests__\/[^/]*\.test\.mjs$|^lib\/.*__tests__\/index\.mjs$/, tests: /^lib\/.*__tests__\//, run: (files) => [process.execPath, "scripts/test.mjs", ...files] },
  mocha: { url: "https://github.com/mochajs/mocha", src: /^lib\/.*\.[cm]?js$/, test: /^test\/(?:node-)?unit\/.*\.spec\.[cm]?js$/, run: (files) => [process.execPath, "bin/mocha.js", "--timeout", "60000", ...files] },
};
const TESTS = /^tests?\//;
/** A commit that tells of something that went wrong, by its subject. */
export const WARNS = /\brevert|regression|\bbreak(?:s|ing)?\b|\bbroke|crash|\bleak|security/i;

export const bare = (home, name) => join(home, `${name}.git`);
export function download(home, name) {
  const dir = bare(home, name);
  if (!existsSync(dir)) { mkdirSync(home, { recursive: true }); git(home, "clone", "-q", "--bare", "--single-branch", PROJECTS[name].url, dir); }
  return dir;
}

/** Every ordinary commit, newest first, with the files it touched. */
export function commits(dir, rev = "HEAD") {
  const run = spawnSync("git", ["-C", dir, "log", "--no-merges", "--no-renames", "--name-only", "--format=%x00%H%x01%cI%x01%s", rev], { encoding: "utf8", maxBuffer: 1 << 30 });
  return run.stdout.split("\0").slice(1).map((block) => {
    const [head, ...files] = block.trim().split("\n"), [sha, date, subject] = head.split("\x01");
    return { sha, date, subject, files: files.filter(Boolean) };
  });
}

/** What the rule picks: a fix, feature or speed-up since `since`, in one to three source files, with a test of its
 *  own, where an earlier commit about something that went wrong touched one of the same files. Ordered by commit id,
 *  so nobody chooses. */
export function candidates(name, list, since) {
  const { src, test, tests = TESTS } = PROJECTS[name];
  return list.map((c, i) => ({ ...c, src: c.files.filter((f) => src.test(f)), tests: c.files.filter((f) => tests.test(f)), runs: c.files.filter((f) => test.test(f)), before: i + 1 }))
    .filter((c) => c.date.slice(0, 10) >= since && /^(?:fix|feat|perf)\b/i.test(c.subject) && c.src.length && c.src.length <= 3 && c.runs.length
      && c.files.every((f) => src.test(f) || tests.test(f) || /^(?:docs|types|\.changeset|examples)\//.test(f) || /\.(?:md|d\.ts)$/.test(f))
      && list.slice(c.before).some((p) => WARNS.test(p.subject) && p.files.some((f) => c.src.includes(f))))
    .sort((a, b) => a.sha.localeCompare(b.sha));
}

/** The commit's own words, without what only points elsewhere. */
export function promptOf(message) {
  const text = message.replace(/^(?:Signed-off-by|Co-authored-by|PR-URL|Reviewed-By|Refs?|Fixes|Closes|See)\b.*$/gim, "").replace(/\s*\(#\d+\)/g, "").replace(/https?:\/\/\S+/g, "").replace(/\n{3,}/g, "\n\n").trim();
  return `Make this change in the project:\n\n${text.slice(0, 2000)}\n\nWork only from this repository and its Git history. Finish the change, don't only describe it.`;
}

/** The project as it was before a commit: no branch, tag or log shows anything later. Only the storage is shared. */
export function before(home, name, base, root) {
  const only = join(home, "bases", `${name}-${base.slice(0, 12)}.git`);
  if (!existsSync(join(only, "refs", "heads", "main"))) {
    rmSync(only, { recursive: true, force: true });
    mkdirSync(only, { recursive: true });
    git(only, "init", "-q", "--bare", "-b", "main");
    writeFileSync(join(only, "objects", "info", "alternates"), `${join(realpathSync(bare(home, name)), "objects")}\n`);
    git(only, "update-ref", "refs/heads/main", base);
  }
  git(home, "clone", "-q", "--shared", "--no-tags", only, root);
  git(root, "remote", "remove", "origin");
}

/** The packages of that day, so none of them can hold the later fix. Shared by tasks with the same package.json. */
export function install(home, root, date) {
  const key = createHash("sha256").update(readFileSync(join(root, "package.json"))).digest("hex").slice(0, 16), kept = join(home, "modules", key);
  if (!existsSync(kept)) {
    const work = `${kept}.work`;
    rmSync(work, { recursive: true, force: true });
    mkdirSync(work, { recursive: true });
    cpSync(join(root, "package.json"), join(work, "package.json"));
    const npm = (...more) => spawnSync("npm", ["install", `--before=${date}`, "--ignore-scripts", "--no-audit", "--no-fund", "--no-package-lock", ...more], { cwd: work, env: ENV, encoding: "utf8", timeout: 600_000 });
    let r = npm();
    if (r.status !== 0) r = npm("--legacy-peer-deps");
    if (r.status !== 0) throw new Error(`npm install: ${(r.stderr ?? "").slice(-400)}`);
    renameSync(work, kept);
  }
  const r = spawnSync("cp", ["-al", join(kept, "node_modules"), join(root, "node_modules")]);
  if (r.status !== 0) throw new Error(String(r.stderr));
}

/** The commit's tests, put over whatever is there, and run. */
export function judge(home, root, task) {
  for (const f of task.tests) {
    const r = spawnSync("git", ["-C", bare(home, task.project), "show", `${task.sha}:${f}`], { maxBuffer: 1 << 28 });
    if (r.status === 0) { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), r.stdout); } else rmSync(join(root, f), { force: true });
  }
  const [cmd, ...args] = PROJECTS[task.project].run(task.runs);
  const r = spawnSync(cmd, args, { cwd: root, env: { ...ENV, CI: "1" }, encoding: "utf8", timeout: 180_000, maxBuffer: 1 << 28 });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.slice(-1500) };
}
