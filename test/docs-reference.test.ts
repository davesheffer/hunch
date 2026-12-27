/** The user documentation keeps up with the code: the generated reference is current, every
 *  user setting is explained in docs/settings.md, and links between the pages lead somewhere. */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { HOOK_SWITCH_NAMES } from "../src/core/hookSwitches.js";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";

const ROOT = process.cwd();
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8").replace(/\r\n/g, "\n");
const filesUnder = (dir: string, ext: string): string[] => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? filesUnder(`${dir}/${entry.name}`, ext) : entry.name.endsWith(ext) ? [`${dir}/${entry.name}`] : []);

/** Variables no user sets: tuning for Hunch's own measurements, values one part of Hunch hands
 *  to another, names used only inside a generated file, and test hooks. A new HUNCH_* variable
 *  goes into docs/settings.md, or here with a reason. */
const INTERNAL_ENV = new Set([
  // Search tuning, measured in bench/.
  "HUNCH_DEAD_PRIOR_SHIFT", "HUNCH_GRAPH_GAMMA", "HUNCH_GRAPH_MAX_DEPTH", "HUNCH_GRAPH_NODE_CAP", "HUNCH_GRAPH_TOKEN_CAP",
  "HUNCH_MAX_PRIOR_SHIFT", "HUNCH_MEMORY_PRIOR_SHIFT", "HUNCH_PRIOR_SHIFT_SCALE", "HUNCH_RRF_K", "HUNCH_RRF_W_FTS",
  "HUNCH_RRF_W_GRAPH", "HUNCH_RRF_W_SEM", "HUNCH_STALE_DECISION_PRIOR_WEIGHT", "HUNCH_STATE_HISTORY_SCORE_FACTOR",
  // Set by Hunch for a child process, a git hook or a harness.
  "HUNCH_BY_PLUGIN", "HUNCH_CLAUDE_CODE_VERSION", "HUNCH_COMMIT", "HUNCH_COMMIT_BRANCH", "HUNCH_DATE", "HUNCH_EXECUTABLE_PROBES", "HUNCH_EXECUTION_OBLIGATIONS", "HUNCH_FOLDED",
  "HUNCH_SHELL_VETO_BUDGET_MS", "HUNCH_SYNC", "HUNCH_TEAM_REFRESH", "HUNCH_WITH_HELD",
  // Older names of HUNCH_CLI_CONFIG and HUNCH_INITIATOR.
  "HUNCH_REVIEW_CLI_CONFIG", "HUNCH_REVIEW_INITIATOR",
  // Diagnostics and tests.
  "HUNCH_TEAM_CLONE_DEBUG", "HUNCH_TEST_FAIL_OVERLAY_MIGRATION_AFTER_PUBLIC_DROP", "HUNCH_TEST_TRACE",
]);

const home = tempDir("hunch-docs-");
after(() => cleanupDir(home));

test("docs/reference.md matches the commands and tools in the code", () => {
  // The texts written by hand are in tooling/docs-reference.data.mjs.
  // A child process: the generator loads the CLI module, which reads argv and registers handlers.
  const run = (): string => execFileSync(process.execPath, ["--import", "tsx", "tooling/docs-reference.mjs", "--check"], {
    cwd: ROOT, encoding: "utf8", env: isolatedCliEnv(home), stdio: ["ignore", "pipe", "pipe"],
  });
  assert.doesNotThrow(run, "run `npm run docs:reference` and commit docs/reference.md");
});

test("docs/settings.md names every user setting", () => {
  const settings = read("docs/settings.md");
  const named = (name: string): boolean => new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(settings);
  const missing: string[] = [];

  const source = read("src/core/config.ts");
  const body = source.slice(source.indexOf("export interface HunchConfig {"));
  const config = body.slice(0, body.indexOf("\n}")).match(/^ {2}(\w+)\??:/gm)?.map((line) => line.trim().replace(/\??:$/, "")) ?? [];
  assert.ok(config.includes("firmness") && config.includes("auto_commit"), "the settings are still read from HunchConfig");
  missing.push(...config.filter((key) => !named(key)).map((key) => `config.json ${key}`));
  missing.push(...HOOK_SWITCH_NAMES.filter((key) => !named(key)).map((key) => `hooks.${key}`));

  const env = new Set(filesUnder("src", ".ts").flatMap((file) =>
    [...read(file).matchAll(/(?:\benv\.|\benv\[["']|["'])(HUNCH_[A-Z0-9_]+)\b/g)].map((m) => m[1]!)));
  assert.ok(env.has("HUNCH_PRIVATE_DIR"), "the variables are still found in src/");
  missing.push(...[...env].filter((key) => !INTERNAL_ENV.has(key) && !named(key)));

  const init = read("docs/reference.md").split("### hunch init\n")[1]!.split("\n### ")[0]!;
  const options = [...init.matchAll(/^\| `(--[\w-]+)/gm)].map((m) => m[1]!);
  assert.ok(options.includes("--firmness"));
  missing.push(...options.filter((option) => !named(option)).map((option) => `init ${option}`));

  assert.deepEqual(missing, [], "explain these in docs/settings.md");
});

test("links in the README and the documentation lead to a page and a heading", () => {
  /** GitHub's heading ids. */
  const slug = (heading: string): string => heading.toLowerCase().replace(/[`*]/g, "").replace(/[^\p{L}\p{N} _-]/gu, "").trim().replace(/ /g, "-");
  const withoutCode = (text: string): string => text.replace(/^```[\s\S]*?^```/gm, "");
  const headings = (path: string): Set<string> => new Set([...withoutCode(readFileSync(path, "utf8")).matchAll(/^#{1,6} (.+)$/gm)].map((m) => slug(m[1]!)));
  const broken: string[] = [];
  for (const file of ["README.md", ...filesUnder("docs", ".md")]) {
    if (/^docs.he./.test(file)) continue; // written with the English pages' links; `npm run docs:site` checks them
    for (const [, target] of withoutCode(read(file)).matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^[a-z]+:/.test(target!)) continue;
      const [path, anchor] = target!.split("#") as [string, string?];
      const full = path ? resolve(ROOT, dirname(file), path) : join(ROOT, file);
      if (!existsSync(full) || (anchor && full.endsWith(".md") && !headings(full).has(anchor))) broken.push(`${file}: ${target}`);
    }
  }
  assert.deepEqual(broken, []);
});
