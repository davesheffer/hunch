// How each language's packages are installed: by the project's own lock file, or as they were on the day of the task.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const day = (date) => new Date(date).toISOString();
function npm({ root, date, run }) {
  const quiet = ["--ignore-scripts", "--no-audit", "--no-fund"];
  if (existsSync(join(root, "package-lock.json")) && run("npm", ["ci", ...quiet]).ok) return;
  const old = ["install", `--before=${day(date)}`, "--no-package-lock", ...quiet];
  let r = run("npm", old);
  if (!r.ok) r = run("npm", [...old, "--legacy-peer-deps"]);
  if (!r.ok) throw new Error(`npm install: ${r.out.slice(-300)}`);
}
function pnpm({ home, root, run, caches }) {
  // The version the project names, in a folder of its own: npx refuses in a project that asks for another Node.
  const wanted = /^pnpm@(\d+\.\d+\.\d+)/.exec(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).packageManager ?? "")?.[1] ?? "12.27.0", dir = join(home, "tools", `pnpm-${wanted}`);
  const got = existsSync(join(dir, "node_modules")) ? { ok: true } : run("npm", ["install", "--prefix", dir, "--no-audit", "--no-fund", "--force", `pnpm@${wanted}`]);
  const r = got.ok ? run(join(dir, "node_modules", ".bin", "pnpm"), ["install", "--frozen-lockfile", "--ignore-scripts", `--store-dir=${join(caches, "pnpm")}`, "--config.engine-strict=false", "--config.package-manager-strict=false", "--config.pm-on-fail=ignore"]) : got;
  if (!r.ok) throw new Error(`pnpm install: ${r.out.slice(-500)}`);
}
/** Names are the project's own dependency groups or extras; "-r file" is a requirements file, "+name" a package. */
const python = (...names) => ({ root, date, run }) => {
  const must = (...args) => { const r = run("uv", args); if (!r.ok) throw new Error(`uv ${args[0]} ${args[1]}: ${r.out.slice(-300)}`); };
  must("venv", "-q", "--python", "3.13", ".venv");
  const text = readFileSync(join(root, "pyproject.toml"), "utf8"), groups = [], extras = [], more = [];
  const groupPart = /^\[dependency-groups\]([\s\S]*?)(?=^\[(?!\[)|(?![\s\S]))/m.exec(text)?.[1] ?? "";
  for (const n of names.filter(Boolean)) {
    if (n.startsWith("+")) more.push(n.slice(1));
    else if (n.startsWith("-r ")) more.push("-r", n.slice(3));
    else if (new RegExp(`^${n}\\s*=`, "m").test(groupPart) || new RegExp(`^dependency-groups\\.${n}\\b|^${n}\\s*=\\s*\\[\\s*\\{\\s*include-group`, "m").test(text)) groups.push("--group", n);
    else extras.push(n);
  }
  const at = ["--python", ".venv/bin/python", "--exclude-newer", day(date)];
  must("pip", "install", "-q", ...at, "-e", extras.length ? `.[${extras.join(",")}]` : ".", ...groups, ...more, "pytest");
};
const go = ({ run, runs }) => {
  // Only what the project's packages and tests use, not everything its go.mod names.
  const r = run("go", ["list", "-deps", "-test", "./..."]);
  if (!r.ok) throw new Error(`go list: ${r.out.slice(-300)}`);
  // Compiled once here, so the first arm doesn't wait for what the others then find ready.
  run("go", ["test", "-run", "^$", ...new Set(runs.map((f) => `./${dirname(f)}`))]);
};
const ruby = ({ root, date, run }) => {
  // Bundler can't install as of a day; the lock file it writes is kept, so every arm has the same gems.
  const r = run("bundle", ["install", "--jobs", "2"]);
  if (!r.ok) throw new Error(`bundle install (${day(date)}): ${r.out.slice(-300)}`);
  return existsSync(join(root, "Gemfile.lock"));
};
const php = ({ root, run }) => {
  const r = run("composer", ["install", "--no-interaction", "--no-progress", "--no-scripts", "--no-plugins", "--ignore-platform-reqs"]);
  if (!r.ok || !existsSync(join(root, "vendor", "autoload.php"))) throw new Error(`composer install: ${r.out.slice(-300)}`);
};
const rust = ({ run }) => {
  const r = run("cargo", ["test", "--locked", "--no-run"]);
  if (!r.ok) throw new Error(`cargo: ${r.out.slice(-300)}`);
};
export const INSTALL = { npm, pnpm, python, go, ruby, php, rust, none: () => {} };
/** Keeps what installing leaves behind out of the diff. */
export const IGNORED = ["node_modules", ".venv", "vendor/bundle", "target", ".pnpm-store", "__pycache__", "*.egg-info"];
export function ignore(root) {
  const file = join(root, ".git", "info", "exclude");
  writeFileSync(file, `${existsSync(file) ? readFileSync(file, "utf8") : ""}\n${IGNORED.join("\n")}\n`);
}
