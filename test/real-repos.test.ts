/** The rules of the real-projects bench (bench/real-repos): what it picks, what it hides, what Hunch may learn from. */
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const load = (file: string): Promise<any> => import(pathToFileURL(join(import.meta.dirname, "../bench/real-repos", file)).href);
const commit = (sha: string, date: string, subject: string, ...files: string[]) => ({ sha, date: `${date}T00:00:00Z`, subject, files });

test("a task is a recent change with its own test, in a file where something went wrong before", async () => {
  const { candidates } = await load("projects.mjs");
  const list = [
    commit("f1", "2026-12-05", "fix: retry", "lib/reply.js", "test/reply.test.js"),
    commit("e1", "2026-12-04", "fix: no test", "lib/reply.js"),
    commit("d1", "2026-12-03", "docs: words", "lib/reply.js", "test/reply.test.js"),
    commit("c1", "2026-12-02", "feat: calm file", "lib/calm.js", "test/calm.test.js"),
    commit("b1", "2026-12-02", "fix: needs a package", "lib/reply.js", "package.json", "test/reply.test.js"),
    commit("a1", "2026-01-02", "Revert \"fix: retry\"", "lib/reply.js", "test/reply.test.js"),
  ];
  assert.deepEqual(candidates("fastify", list, "2026-11-01").map((c: { sha: string }) => c.sha), ["f1"]);
});

test("the prompt keeps the commit's words and drops pointers to the answer", async () => {
  const { promptOf } = await load("projects.mjs");
  const text = promptOf("fix: retry once (#123)\n\nSee https://github.com/a/b/pull/123 for more\nThe timer never fired.\n\nPR-URL: https://github.com/a/b/pull/123\nSigned-off-by: A <a@example.test>");
  assert.match(text, /fix: retry once\n/); assert.match(text, /The timer never fired/);
  assert.doesNotMatch(text, /123|example\.test|github/);
});

test("Hunch learns only from commits before the task, oldest first", async () => {
  const { captured, OUTSIDE } = await load("run.mjs");
  const list = [commit("9", "2026-12-05", "fix: the task", "lib/reply.js"), ...[8, 7, 6, 5, 4].map((n) => commit(`${n}`, "2026-12-01", "fix: other", "lib/other.js")),
    commit("3", "2026-11-01", "fix: near", "lib/reply.js"), commit("2", "2026-10-01", "docs: x", "README.md"), commit("1", "2020-01-01", "Revert \"near\"", "lib/reply.js")];
  assert.deepEqual(captured(list, { project: "fastify", base: "8", src: ["lib/reply.js"] }, { near: 1, warned: 5, any: 2 }), ["1", "3", "7", "8"]);
  assert.ok(OUTSIDE.test("npm view undici")); assert.ok(OUTSIDE.test("git fetch https://x")); assert.ok(!OUTSIDE.test("git log -S curling && npm test"));
});
