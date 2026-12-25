import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { hunchCliArgs } from "./cli-invocation.js";
import { isolatedCliEnv } from "./helpers.js";
import { SELDOM_USED } from "../src/cli/seldomUsed.js";

const hunch = (...args: string[]) => execFileSync(process.execPath, hunchCliArgs(...args), { cwd: tmpdir(), encoding: "utf8", env: isolatedCliEnv() });
const listed = (help: string) => new Set([...help.matchAll(/^ {2}([a-z][\w-]*)/gm)].map((m) => m[1]!));

test("hunch --help leaves out the seldom-used commands and says how to see them; hunch help --all lists them", () => {
  const short = hunch("--help"), full = hunch("help", "--all");
  assert.match(short.trimEnd().split("\n").at(-1)!, /hunch help --all/);
  assert.doesNotMatch(full, /hunch help --all/);
  assert.deepEqual(SELDOM_USED.filter((name) => listed(short).has(name)), []);
  assert.deepEqual([...listed(full)].filter((name) => !listed(short).has(name)).sort(), [...SELDOM_USED].sort());
  assert.ok(listed(short).has("init") && listed(short).has("review"));
});

test("a command left out of the list is still explained by name", () => {
  assert.match(hunch("help", "timeline"), /Usage: hunch timeline/);
});
