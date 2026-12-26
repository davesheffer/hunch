import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { hunchCliArgs } from "./cli-invocation.js";
import { isolatedCliEnv } from "./helpers.js";
import { EVERYDAY } from "../src/cli/seldomUsed.js";

const hunch = (...args: string[]) => execFileSync(process.execPath, hunchCliArgs(...args), { cwd: tmpdir(), encoding: "utf8", env: isolatedCliEnv() });
const listed = (help: string) => new Set([...help.matchAll(/^ {2}([a-z][\w-]*)/gm)].map((m) => m[1]!));

test("hunch --help lists what a person needs from day to day; hunch help --all lists everything", () => {
  const short = hunch("--help"), full = hunch("help", "--all");
  assert.match(short.trimEnd().split("\n").at(-1)!, /hunch help --all/);
  assert.doesNotMatch(full, /hunch help --all/);
  assert.deepEqual([...listed(short)], [...Object.keys(EVERYDAY), "help"], "in the order a person meets them");
  for (const name of ["review", "drift", "doctor", "timeline", ...Object.keys(EVERYDAY)]) assert.ok(listed(full).has(name), name);
});

test("a command left out of the list is still explained by name", () => {
  assert.match(hunch("help", "timeline"), /Usage: hunch timeline/);
});
