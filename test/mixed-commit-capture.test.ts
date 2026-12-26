/** Under auto_commit "next-commit" the person's commit also carries Hunch's held records.
 *  Their work in it must still be captured; a commit of records alone must not. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { cleanupDir, tempDir } from "./fixtures.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import { syncCommit } from "../src/synthesis/synthesize.js";
import type { Decision } from "../src/core/types.js";

const git = (cwd: string, ...args: string[]): string => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.test", ...args], { cwd, encoding: "utf8" }).trim();
const commit = (root: string, files: Record<string, string>, message: string): void => {
  for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), text); }
  git(root, "add", "-A");
  git(root, "commit", "-qm", message);
};

test("each commit that carries the last one's record is captured itself; records alone are not", async () => {
  const root = tempDir("hunch-mixed-");
  try {
    git(root, "init", "-q");
    const store = new HunchStore(hunchPaths(root));
    try {
      const got: string[][] = [];
      for (const n of ["one", "two", "three", "four"]) {
        commit(root, { [`src/${n}.ts`]: `export const ${n} = () => 1;\n` }, `feat: add ${n}`);
        const r = await syncCommit(store, root, undefined, { localOnly: true });
        assert.equal(r.status, "written", r.reason);
        got.push(r.decision!.related_files);
      }
      assert.deepEqual(got, [["src/one.ts"], ["src/two.ts"], ["src/three.ts"], ["src/four.ts"]], "Hunch's own files are no evidence");
      commit(root, {}, "chore: records");
      const alone = await syncCommit(store, root, undefined, { localOnly: true });
      assert.equal(alone.status, "skipped");
      assert.match(alone.reason ?? "", /only Hunch's own store/);
    } finally { store.close(); }
  } finally { cleanupDir(root); }
});

test("a decision said in chat and carried by the commit that makes it is not drafted a second time", async () => {
  const root = tempDir("hunch-mixed-stated-");
  try {
    git(root, "init", "-q");
    const store = new HunchStore(hunchPaths(root));
    try {
      const now = new Date().toISOString();
      const stated = { id: "dec_aaaaaaaaaa", title: "Queue refunds", topic: null, status: "accepted", context: "", decision: "Queue them", consequences: [], alternatives_rejected: [], rejected_tripwires: [], related_components: [], related_files: ["src/refund.ts"], supersedes: null, superseded_by: null, caused_by_bug: null, commit: null, valid_from: now, valid_to: null, retired: { symbols: [], deps: [] }, provenance: { source: "agent_recorded", confidence: 0.75, evidence: [] }, date: now } as Decision;
      store.json.put("decisions", stated);
      commit(root, { "src/refund.ts": "export const refund = () => 1;\n", "README.md": "refunds\n", "test/refund.test.ts": "// refunds\n" }, "feat: queue refunds");
      const same = await syncCommit(store, root, undefined, { localOnly: true });
      assert.equal(same.status, "skipped");
      assert.match(same.reason ?? "", /already covered by dec_aaaaaaaaaa/);
      commit(root, { "src/other.ts": "export const other = () => 1;\n" }, "feat: other work");
      assert.equal((await syncCommit(store, root, undefined, { localOnly: true })).status, "written");
    } finally { store.close(); }
  } finally { cleanupDir(root); }
});
