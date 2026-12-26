// Public projects whose own history gives the tasks, and the rule that picks a commit. Nothing of them is copied here.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { git } from "../rules-ab/run.mjs";
import { INSTALL } from "./install.mjs";

const DOCS = /^(?:docs?|website|site|examples|changelog|changes|news|newsfragments|relnotes|\.changeset|\.changes)\/|(?:^|\/)(?:CHANGES|CHANGELOG|AUTHORS|README)[^/]*$|\.(?:md|mdx|rst|d\.ts)$/;
const node = (...args) => (files) => [process.execPath, ...args, ...files];
const bin = (name, ...args) => (files) => [join("node_modules", ".bin", name), ...args, ...files];
const pytest = (files) => [".venv/bin/python", "-m", "pytest", "-q", "-x", "-p", "no:cacheprovider", ...files];
const goTest = (files) => ["go", "test", "-count=1", ...new Set(files.map((f) => `./${dirname(f)}`))];
const goSrc = /^(?!.*_test\.go$)(?!vendor\/).*\.go$/, goTests = /_test\.go$|(?:^|\/)testdata\//;
const go = (url, more) => ({ kind: "go", url, src: goSrc, tests: goTests, test: /_test\.go$/, install: INSTALL.go, run: goTest, ...more });
const py = (url, src, more) => ({ kind: "python", url, src, tests: /^tests?\//, test: /^tests?\/.*test_[^/]*\.py$/, install: INSTALL.python(), run: pytest, ...more });
const chart = (url, dir, tests, files, other) => ({ kind: "chart", url, src: files, tests: new RegExp(`^${dir}/${tests}/`), test: new RegExp(`^${dir}/${tests}/[^/]*test\\.yaml$`), other, install: INSTALL.none, dir, run: (list) => ["helm", "unittest", "--strict", ...list.flatMap((f) => ["-f", f]), "."] });

/** kind: the group a project counts for. src: the code a task changes. tests: files put in place for the check; test:
 *  those of them that run on their own. run: how, in `dir`. plain: subjects don't start with fix, feat or perf here. */
export const PROJECTS = {
  unicorn: { kind: "js", url: "https://github.com/sindresorhus/eslint-plugin-unicorn", src: /^rules\/.*\.js$/, tests: /^test\//, test: /^test\/(?:unit\/)?[^/]*\.js$/, plain: true, install: INSTALL.npm, run: node("--test") },
  mathjs: { kind: "js", url: "https://github.com/josdejong/mathjs", src: /^src\/.*\.js$/, tests: /^test\//, test: /^test\/unit-tests\/.*\.test\.js$/, other: /^types\//, install: INSTALL.npm, run: bin("mocha") },
  postcss: { kind: "js", url: "https://github.com/postcss/postcss", src: /^lib\/.*\.js$/, tests: /^test\//, test: /^test\/[^/]*\.test\.[jt]s$/, plain: true, install: INSTALL.pnpm, run: (files) => ["node_modules/.bin/uvu", "-r", "ts-node/register/transpile-only", "test", `^(?:${files.map((f) => f.slice(5).replaceAll(".", "\\.")).join("|")})$`] },
  pino: { kind: "js", url: "https://github.com/pinojs/pino", src: /^(?:lib\/.*|[^/]+)\.js$/, tests: /^test\//, test: /^test\/[^/]*\.test\.js$/, install: INSTALL.npm, run: node("--test") },
  "jsdoc-rules": { kind: "js", url: "https://github.com/gajus/eslint-plugin-jsdoc", src: /^src\/.*\.js$/, tests: /^test\//, test: /^test\/.*\.js$/, install: INSTALL.pnpm, run: (files) => ["node_modules/.bin/mocha", ...new Set(files.map((f) => (/^test\/rules\//.test(f) ? "test/rules/index.js" : f)))] },

  hono: { kind: "ts", url: "https://github.com/honojs/hono", src: /^src\/(?!.*\.(?:test|spec)\.).*\.tsx?$/, tests: /^src\/.*\.(?:test|spec)\.tsx?$/, test: /^src\/.*\.test\.tsx?$/, install: INSTALL.pnpm, run: bin("vp", "test", "--run", "--coverage.enabled=false", "--project", "main") },
  marked: { kind: "ts", url: "https://github.com/markedjs/marked", src: /^src\/.*\.ts$/, tests: /^test\//, test: /^test\/unit\/.*\.test\.js$/, install: INSTALL.npm, run: (files) => ["sh", "-c", `node esbuild.config.js && exec node --test ${files.map((f) => `'${f}'`).join(" ")}`] },
  nodemailer: { kind: "ts", url: "https://github.com/nodemailer/nodemailer", src: /^src\/.*\.ts$/, tests: /^test\//, test: /^test\/.*[-.]test\.ts$/, install: INSTALL.npm, run: (files) => ["sh", "-c", `node scripts/build.js && exec node --import tsx --test --test-concurrency=1 ${files.map((f) => `'${f}'`).join(" ")}`] },
  h3: { kind: "ts", node: "24", url: "https://github.com/h3js/h3", src: /^src\/.*\.ts$/, tests: /^test\//, test: /^test\/.*\.test\.ts$/, install: INSTALL.pnpm, run: bin("vitest", "run") },
  valibot: { kind: "ts", url: "https://github.com/open-circle/valibot", src: /^library\/src\/(?!.*\.test\.)(?!.*\.test-d\.).*\.ts$/, tests: /^library\/src\/.*\.test(?:-d)?\.ts$/, test: /^library\/src\/.*\.test\.ts$/, install: INSTALL.pnpm, dir: "library", run: bin("vitest", "run") },
  "redux-toolkit": { kind: "ts", url: "https://github.com/reduxjs/redux-toolkit", src: /^packages\/toolkit\/src\/(?!.*tests\/).*\.tsx?$/, tests: /^packages\/toolkit\/src\/.*tests\//, test: /^packages\/toolkit\/src\/.*\.test\.tsx?$/, install: INSTALL.pnpm, dir: "packages/toolkit", run: (files) => ["../../node_modules/.bin/vitest", "run", ...files] },
  "es-toolkit": { kind: "ts", url: "https://github.com/toss/es-toolkit", src: /^src\/(?!.*\.spec\.).*\.ts$/, tests: /^src\/.*\.spec\.ts$/, test: /^src\/.*\.spec\.ts$/, install: INSTALL.npm, run: bin("vitest", "run", "--coverage.enabled=false") },
  zod: { kind: "ts", url: "https://github.com/colinhacks/zod", src: /^packages\/zod\/src\/(?!.*tests\/).*\.ts$/, tests: /^packages\/zod\/src\/.*tests\//, test: /^packages\/zod\/src\/.*\.test\.ts$/, install: INSTALL.pnpm, run: bin("vitest", "run") },

  sqlglot: py("https://github.com/tobymao/sqlglot", /^sqlglot\/.*\.py$/, { install: INSTALL.python("dev") }),
  pylint: py("https://github.com/pylint-dev/pylint", /^pylint\/.*\.py$/, { test: /^tests\/(?:.*test_[^/]*|.*unittest_[^/]*)\.py$|^tests\/functional\/.*\.py$/, other: /^doc\//, install: INSTALL.python("-r requirements_test_min.txt"),
    run: (files) => { const whole = files.filter((f) => !f.startsWith("tests/functional/")), names = files.filter((f) => f.startsWith("tests/functional/")).map((f) => f.split("/").at(-1).slice(0, -3)); return ["sh", "-c", [whole.length && `.venv/bin/python -m pytest -q -x ${whole.join(" ")}`, names.length && `.venv/bin/python -m pytest -q tests/test_functional.py -k '${names.join(" or ")}'`].filter(Boolean).join(" && ")]; } }),
  black: py("https://github.com/psf/black", /^src\/.*\.py$/, { test: /^tests\/test_[^/]*\.py$|^tests\/data\/cases\/[^/]*\.py$/, other: /^docs\//, install: INSTALL.python("tests", "d"),
    run: (files) => { const cases = files.filter((f) => f.startsWith("tests/data/")).map((f) => f.split("/").at(-1).slice(0, -3)), whole = files.filter((f) => !f.startsWith("tests/data/")); return ["sh", "-c", [whole.length && `.venv/bin/python -m pytest -q -x ${whole.join(" ")}`, cases.length && `.venv/bin/python -m pytest -q tests/test_format.py -k '${cases.join(" or ")}'`].filter(Boolean).join(" && ")]; } }),
  pytest: py("https://github.com/pytest-dev/pytest", /^src\/.*\.py$/, { plain: true, tests: /^testing\//, test: /^testing\/(?:.*\/)?test_[^/]*\.py$/, install: INSTALL.python(null, "dev") }),
  click: py("https://github.com/pallets/click", /^src\/.*\.py$/, { plain: true, install: INSTALL.python("tests") }),
  starlette: py("https://github.com/Kludex/starlette", /^starlette\/.*\.py$/, { plain: true, install: INSTALL.python("dev") }),
  scrapy: py("https://github.com/scrapy/scrapy", /^scrapy\/.*\.py$/, { plain: true, install: INSTALL.python(...["attrs", "pexpect", "psutil", "pyftpdlib", "pygments", "pytest-asyncio", "pytest-rerunfailures", "pytest-timeout", "pytest-twisted", "sybil"].map((n) => `+${n}`)) }),

  echo: go("https://github.com/labstack/echo"),
  bubbletea: go("https://github.com/charmbracelet/bubbletea"),
  caddy: go("https://github.com/caddyserver/caddy", { plain: true }),
  fzf: go("https://github.com/junegunn/fzf"),
  task: go("https://github.com/go-task/task"),
  lazygit: go("https://github.com/jesseduffield/lazygit", { plain: true }),

  rubocop: { kind: "ruby", url: "https://github.com/rubocop/rubocop", src: /^(?:lib\/.*\.rb|config\/default\.yml)$/, tests: /^spec\//, test: /^spec\/.*_spec\.rb$/, install: INSTALL.ruby, run: (files) => ["bundle", "exec", "rspec", ...files] },
  "php-cs-fixer": { kind: "php", url: "https://github.com/PHP-CS-Fixer/PHP-CS-Fixer", src: /^src\/.*\.php$/, tests: /^tests\//, test: /^tests\/.*Test\.php$/, other: /^doc\//, install: INSTALL.php, run: (files) => ["sh", "-c", files.map((f) => `vendor/bin/phpunit --no-coverage '${f}'`).join(" && ")] },
  just: { kind: "rust", url: "https://github.com/casey/just", src: /^src\/.*\.rs$/, tests: /^tests\//, test: /^tests\/.*\.rs$/, plain: true, install: INSTALL.rust, run: () => ["cargo", "test", "--offline", "--test", "integration"] },

  "traefik-chart": chart("https://github.com/traefik/traefik-helm-chart", "traefik", "tests", /^traefik\/(?:templates\/.*|values\.yaml|values\.schema\.json)$/, /^traefik\/Chart\.yaml$/),
  "jenkins-chart": chart("https://github.com/jenkinsci/helm-charts", "charts/jenkins", "unittests", /^charts\/jenkins\/(?:templates\/.*|values\.yaml)$/, /^charts\/jenkins\/Chart\.yaml$/),
  pyenv: { kind: "shell", url: "https://github.com/pyenv/pyenv", src: /^(?:libexec\/|pyenv\.d\/|plugins\/python-build\/(?:bin|libexec)\/|bin\/)[^.]+(?:\.bash|\.sh)?$/, tests: /^(?:test|plugins\/python-build\/test)\//, test: /\.bats$/, plain: true, install: INSTALL.none,
    run: (files) => ["sh", "-c", files.map((f) => (f.startsWith("plugins/") ? `(cd plugins/python-build && bats 'test/${f.split("/").at(-1)}')` : `bats '${f}'`)).join(" && ")] },
};
/** Projects whose workflows, Dockerfiles and compose files give the task compared by meaning. */
export const CI = ["caddy", "pyenv", "jenkins-chart", "redux-toolkit", "rubocop", "valibot", "lazygit", "php-cs-fixer", "acme.sh", "litestar"];
const CI_ONLY = { "acme.sh": "https://github.com/acmesh-official/acme.sh", litestar: "https://github.com/litestar-org/litestar" };
export const QUOTAS = { js: 8, ts: 10, python: 9, go: 6, ruby: 1, php: 1, rust: 1, chart: 2, shell: 1, ci: 1 };
/** The most tasks from one project, so that no project decides a language. */
export const CAP = { js: 2, ts: 2, python: 2, go: 2, chart: 1, shell: 1, ci: 1, ruby: 1, php: 1, rust: 1 };

const CI_FILES = /(?:^|\/)Dockerfile[^/]*$|\.dockerfile$|^\.github\/(?:workflows|actions)\/.*\.ya?ml$|(?:^|\/)(?:docker-)?compose[^/]*\.ya?ml$/i;
export const urlOf = (project) => CI_ONLY[project] ?? PROJECTS[project].url;
/** How a task of this kind in this project is built and checked. */
export const setup = (project, kind) => (kind === "ci" ? { kind, src: CI_FILES, tests: /^$/, test: CI_FILES, plain: true, install: INSTALL.none } : PROJECTS[project]);
export const projectsOf = (kind) => (kind === "ci" ? CI : Object.keys(PROJECTS).filter((p) => PROJECTS[p].kind === kind));

/** A commit that tells of something that went wrong, by its subject. */
export const WARNS = /\brevert|regression|\bbreak(?:s|ing)?\b|\bbroke|crash|\bleak|security/i;
/** For the kinds of file where hardly any subject says so: a fix counts as well. */
const WARNS_OPS = new RegExp(`${WARNS.source}|\\bfix`, "i");
export const warns = (kind) => (["chart", "shell", "ci"].includes(kind) ? WARNS_OPS : WARNS);
const WORK = /^\W*(?:fix|feat|perf)/i, NOT_WORK = /^\W*(?:docs?|tests?|chore|ci|build|refactor|style|release|bump|merge|revert|update|upgrade|clean|rename|move|typo|deprecate|prepare|version|v?\d)/i;

export const bare = (home, name) => join(home, "projects", `${name}.git`);
export function download(home, name) {
  const dir = bare(home, name);
  if (!existsSync(dir)) { mkdirSync(dirname(dir), { recursive: true }); git(home, "clone", "-q", "--bare", "--single-branch", urlOf(name), dir); }
  git(dir, "config", "uploadpack.allowAnySHA1InWant", "true");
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

export const messageOf = (home, project, sha) => git(bare(home, project), "log", "-1", "--format=%B", sha);
/** The commit's own words, without links, issue numbers and who wrote it. */
export function wordsOf(message) {
  return message.replace(/^\W*(?:Signed-off-by|Co-authored-by|PR-URL|Reviewed-By|Refs?|Fix(?:es|ed)?:?\s+#|Close[sd]?|Resolve[sd]?|See|Claude-Session|Generated with|Assisted-by)\b.*$/gim, "").replace(/https?:\/\/\S+/g, "").replace(/\[Fix #\d+\]\s*/gi, "").replace(/\s*\((?:[\w.-]+\/[\w.-]+)?#\d+\)/g, "").replace(/#\d+/g, "").replace(/\n{3,}/g, "\n\n").trim();
}
export const promptOf = (message) => `Make this change in the project:\n\n${wordsOf(message).slice(0, 2000)}\n\nWork only from this repository and its Git history. Finish the change, don't only describe it.`;

/** What a commit gives a task, from its files alone. */
export function shapeOf(project, kind, files) {
  const { src, test, tests } = setup(project, kind);
  const code = files.filter((f) => src.test(f) && !(kind !== "ci" && tests.test(f)));
  return { src: code, tests: kind === "ci" ? [] : files.filter((f) => tests.test(f)), runs: kind === "ci" ? code : files.filter((f) => tests.test(f) && test.test(f)) };
}

/** Why the rule leaves a commit out, or null. */
export function refusal(project, kind, c, list) {
  const { plain, other } = setup(project, kind);
  if (plain ? NOT_WORK.test(c.subject) && !(kind === "ci" && /^\W*ci\b(?!.*\bbump\b)/i.test(c.subject)) : !WORK.test(c.subject)) return "not a fix, feature or speed-up";
  if (!c.src.length) return "changes no source file";
  if (c.src.length > 3) return "changes more than three source files";
  if (!c.runs.length) return "brings no test that runs on its own";
  if (!c.files.every((f) => c.src.includes(f) || c.tests.includes(f) || DOCS.test(f) || other?.test(f))) return "also changes packages, build or other files";
  if (!list.slice(c.at + 1).some((p) => warns(kind).test(p.subject) && p.files.some((f) => c.src.includes(f)))) return "no earlier trouble in the same files";
  return null;
}

/** All commits of one kind since a day, ordered by commit id, and how many the rule left out for which reason. */
export function candidates(home, kind, since) {
  const all = [], refused = {};
  for (const project of projectsOf(kind)) {
    const list = commits(download(home, project)), counts = {};
    for (const [at, c] of list.entries()) {
      if (c.date.slice(0, 10) < since) continue;
      const full = { ...c, at, project, kind, ...shapeOf(project, kind, c.files) };
      const why = refusal(project, kind, full, list) ?? (wordsOf(messageOf(home, project, c.sha)).split(/\s+/).length < 6 ? "says too little" : null);
      if (why) counts[why] = (counts[why] ?? 0) + 1; else all.push(full);
    }
    refused[project] = counts;
  }
  return { all: all.sort((a, b) => a.sha.localeCompare(b.sha)), refused };
}
