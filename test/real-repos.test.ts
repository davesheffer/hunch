/** The rules of the real-projects bench (bench/real-repos): what it picks, what it hides, what Hunch may learn from. */
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const load = (file: string): Promise<any> => import(pathToFileURL(join(import.meta.dirname, "../bench/real-repos", file)).href);
const commit = (sha: string, date: string, subject: string, ...files: string[]) => ({ sha, date: `${date}T00:00:00Z`, subject, files });

test("a task is a recent change with its own test, in a file where something went wrong before", async () => {
  const { refusal, shapeOf } = await load("projects.mjs");
  const list = [
    commit("f1", "2026-12-05", "fix: retry", "lib/proto.js", "test/proto.test.js"),
    commit("e1", "2026-12-04", "fix: no test", "lib/proto.js"),
    commit("d1", "2026-12-03", "docs: words", "lib/proto.js", "test/proto.test.js"),
    commit("c1", "2026-12-02", "feat: calm file", "lib/calm.js", "test/calm.test.js"),
    commit("b1", "2026-12-02", "fix: needs a package", "lib/proto.js", "package.json", "test/proto.test.js"),
    commit("a1", "2026-01-02", "Revert \"fix: retry\"", "lib/proto.js", "test/proto.test.js"),
  ];
  const why = list.map((c, at) => refusal("pino", "js", { ...c, at, ...shapeOf("pino", "js", c.files) }, list));
  assert.deepEqual(why.slice(0, 5), [null, "brings no test that runs on its own", "not a fix, feature or speed-up", "no earlier trouble in the same files", "also changes packages, build or other files"]);
});

test("a workflow is compared by what it says, and only when the request tells the values", async () => {
  const { changeOf, missing, tellable, statements } = await load("meaning.mjs");
  const yaml = { parse: JSON.parse }, file = ".github/workflows/a.yml", text = (o: unknown) => JSON.stringify(o);
  const before = text({ on: "push", jobs: { t: { name: "T", node: 20 } } }), after = text({ jobs: { t: { node: 22 } }, on: { push: null } });
  const wanted = changeOf({ [file]: [before, after] }, yaml);
  assert.deepEqual(wanted, { added: [`${file}: .jobs.t.node=22`], removed: [`${file}: .jobs.t.node=20`] });
  assert.deepEqual(missing(wanted, changeOf({ [file]: [before, text({ on: ["push"], jobs: { t: { node: 22, extra: 1 } } })] }, yaml)), []);
  assert.equal(missing(wanted, changeOf({ [file]: [before, before] }, yaml)).length, 2);
  assert.ok(tellable(wanted, "ci: use node 22", before)); assert.ok(!tellable(wanted, "ci: newer node", before));
  assert.deepEqual(statements("Dockerfile", "# x\nRUN a \\\n  b\n", yaml), ["RUN a b"]);
});

test("a run that was cut off by a limit is thrown out; any other result stays", async () => {
  const { VOID, pending, mixed } = await load("run.mjs"), task = { id: "t" };
  for (const s of ["You've hit your limit · resets 3am", "API Error: 529 overloaded", "Connection error."]) assert.ok(VOID.test(s), s);
  for (const s of ["error_max_budget_usd", "no output", "hunch index: broken"]) assert.ok(!VOID.test(s), s);
  const queue = [1, 2, 3].map((round) => ({ arm: "new", task, round }));
  assert.deepEqual(pending(queue, [{ arm: "new", task: "t", round: 1, passed: false, error: "x" }, { arm: "new", task: "t", round: 2, void: "limit" }]).map((q: { round: number }) => q.round), [2, 3]);
  assert.deepEqual(mixed(["none", "old", "new"], "t 1"), mixed(["new", "old", "none"], "t 1"));
});

test("arms are compared task by task", async () => {
  const { compare } = await load("report.mjs"), run = (arm: string, task: string, passed: boolean, usd: number) => ({ arm, task, passed, usd, ms: 1000, turns: 2 });
  const c = compare([run("none", "a", false, 1), run("new", "a", true, 0.5), run("none", "b", true, 1), run("new", "b", true, 0.5), run("new", "c", true, 9)], "new", "none");
  assert.equal(c.tasks, 2); assert.equal(c["better on"], 1); assert.equal(c.usd, "-50% (-50% to -50%)");
});

test("the prompt keeps the commit's words and drops pointers to the answer", async () => {
  const { promptOf } = await load("projects.mjs");
  const text = promptOf("fix: retry once (#123)\n\nSee https://github.com/a/b/pull/123 for more\nThe timer never fired.\n\nPR-URL: https://github.com/a/b/pull/123\nSigned-off-by: A <a@example.test>");
  assert.match(text, /fix: retry once\n/); assert.match(text, /The timer never fired/);
  assert.doesNotMatch(text, /123|example\.test|github/);
});

test("Hunch learns only from commits before the task, oldest first", async () => {
  const { OUTSIDE } = await load("run.mjs"), { captured } = await load("arms.mjs");
  const list = [commit("9", "2026-12-05", "fix: the task", "lib/proto.js"), ...[8, 7, 6, 5, 4].map((n) => commit(`${n}`, "2026-12-01", "fix: other", "lib/other.js")),
    commit("3", "2026-11-01", "fix: near", "lib/proto.js"), commit("2", "2026-10-01", "docs: x", "README.md"), commit("1", "2020-01-01", "Revert \"near\"", "lib/proto.js")];
  assert.deepEqual(captured(list, { project: "pino", kind: "js", base: "8", src: ["lib/proto.js"] }, { near: 1, warned: 5, any: 2 }), ["1", "3", "7", "8"]);
  assert.ok(OUTSIDE.test("npm view undici")); assert.ok(OUTSIDE.test("git fetch https://x")); assert.ok(!OUTSIDE.test("git log -S curling && npm test"));
});

test("learning with another provider than the one asked for is noticed", async () => {
  const { ASSISTANT, mislearned, selected, providerOf } = await load("arms.mjs"), { SYNTH_PROVIDER_NAMES } = await import("../src/synthesis/provider.ts");
  assert.ok((SYNTH_PROVIDER_NAMES as readonly string[]).includes(ASSISTANT));
  assert.equal(selected("selected:    deterministic (none)\npreference: x"), "deterministic");
  assert.equal(providerOf({ provenance: { evidence: ["commit:1", "synth:provider=claude-cli"] } }), ASSISTANT);
  assert.equal(mislearned(ASSISTANT, [{ ok: true }], [ASSISTANT]), null);
  assert.equal(mislearned(ASSISTANT, [], ["deterministic"]), null, "a trivial commit is drafted without a call");
  assert.match(mislearned(ASSISTANT, [{ ok: false }], ["deterministic"]), /failed/);
  assert.match(mislearned(ASSISTANT, [], ["codex-cli"]), /codex-cli/);
  assert.match(mislearned("deterministic", [{ ok: true }], [ASSISTANT]), /free run/);
});
