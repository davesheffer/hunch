/** A branch merged by squash or rebase, seen by somebody who never had the branch: its records are fine. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { computeDrift } from "../src/core/drift.js";
import { hunchPaths } from "../src/core/paths.js";
import type { Decision } from "../src/core/types.js";
import { lastChangeDate } from "../src/extractors/git.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { tempDir, tidyUp } from "./fixtures.js";

const at = (minute: number): string => new Date(Date.UTC(2026, 0, 5, 9, minute)).toISOString();
const draft = (id: string, commit: string, file: string, minute: number): string => `${JSON.stringify({
  id, title: `About ${file}`, topic: null, status: "accepted", context: "because", decision: `About ${file}`, consequences: [], alternatives_rejected: [],
  related_components: [], related_files: [file], commit, supersedes: null, superseded_by: null, valid_from: at(minute), valid_to: null, date: at(minute),
  provenance: { source: "inferred", confidence: 0.45, evidence: [`commit:${commit}`, "unmerged:refund"], last_verified: at(minute) },
}, null, 2)}\n`;

for (const how of ["squash", "rebase"] as const) test(`a ${how}-merged decision needs nobody and is not out of date in a clone without the branch`, (t) => {
  const base = tempDir("hunch-squashed-");
  tidyUp(t, base);
  const run = (cwd: string, minute: number, ...args: string[]): string => execFileSync("git", ["-c", "user.name=Ann", "-c", "user.email=a@a.test", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_DATE: at(minute), GIT_COMMITTER_DATE: at(minute) } }).trim();
  const ann = join(base, "ann");
  mkdirSync(join(ann, ".hunch/decisions"), { recursive: true });
  run(ann, 0, "init", "-q", "-b", "main");
  writeFileSync(join(ann, "pay.js"), "export const pay = 1;\n");
  run(ann, 0, "add", "-A"); run(ann, 0, "commit", "-qm", "start");
  run(ann, 0, "checkout", "-qb", "refund");
  writeFileSync(join(ann, "refund.js"), "export const refund = 1;\n");
  run(ann, 1, "add", "-A"); run(ann, 1, "commit", "-qm", "refunds");
  const sha = run(ann, 1, "rev-parse", "HEAD");
  writeFileSync(join(ann, ".hunch/decisions/dec_refund.json"), draft("dec_refund", sha, "refund.js", 2));
  writeFileSync(join(ann, "refund.js"), "export const refund = 2;\n");
  run(ann, 3, "add", "-A"); run(ann, 3, "commit", "-qm", "refunds, part two");
  run(ann, 4, "checkout", "-q", "main");
  writeFileSync(join(ann, "mail.js"), "export const mail = 1;\n");
  mkdirSync(join(ann, ".hunch/decisions"), { recursive: true });
  // A record whose commit is unknown and whose files nobody ever changed since is still told.
  writeFileSync(join(ann, ".hunch/decisions/dec_ghost.json"), draft("dec_ghost", "d".repeat(40), "pay.js", 5).replace(/,\s*"unmerged:refund"/, ""));
  run(ann, 5, "add", "-A"); run(ann, 5, "commit", "-qm", "mail");
  if (how === "squash") { run(ann, 9, "merge", "-q", "--squash", "refund"); run(ann, 9, "commit", "-qm", "Refunds (#1)"); }
  else run(ann, 9, "cherry-pick", "main..refund");
  run(ann, 9, "branch", "-qD", "refund");

  run(base, 9, "clone", "-q", pathToFileURL(ann).href, "ben");
  const ben = join(base, "ben"), store = new HunchStore(hunchPaths(ben));
  try {
    assert.deepEqual(computeDrift(store, ben).findings.filter((f) => f.kind === "commit-unresolvable").map((f) => f.id), ["dec_ghost"]);
    const changed = (file: string): string => lastChangeDate(file, ben);
    const stale = (): string[] => store.staleness(changed).map((s) => s.id);
    assert.deepEqual(stale(), []);
    writeFileSync(join(ben, "refund.js"), "export const refund = 3;\n");
    run(ben, 20, "commit", "-qam", "changed after it");
    assert.deepEqual(stale(), ["dec_refund"], "a later change still counts");
  } finally { store.close(); }
});
