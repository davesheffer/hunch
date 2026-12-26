import { test } from "node:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { tempStore } from "./helpers.js";
import { captureTestRun, testCaptureSummary } from "../src/synthesis/synthesize.js";
import { parseTestReport, type TestReport } from "../src/extractors/testreport.js";

// Force the deterministic provider so the loop needs no credentials/network.
process.env.HUNCH_SYNTH_PROVIDER = "deterministic";

const report = (o: Partial<TestReport>): TestReport => ({
  failures: [],
  passed: [],
  recognized: true,
  ...o,
});

test("captureTestRun captures a failing test as an open Bug", async () => {
  const { store, root, cleanup } = tempStore();
  try {
    const cap = await captureTestRun(store, root, {
      report: report({ failures: [{ test: "auth rejects expired token", message: "auth rejects expired token\nAssertionError: expected 401" }] }),
      status: 1, cmd: "npm test", output: "",
    });
    assert.equal(cap.unread, false);
    assert.equal(cap.results.length, 1);
    const bug = cap.results[0]!.bug;
    assert.equal(bug.status, "open");
    assert.match(bug.provenance.evidence.join(" "), /test:auth rejects expired token/);
    assert.ok(store.json.get("bugs", bug.id), "bug persisted to the store");
  } finally { cleanup(); }
});

test("captureTestRun resolves an open Bug when its test passes (loop closed)", async () => {
  const { store, root, cleanup } = tempStore();
  try {
    const first = await captureTestRun(store, root, {
      report: report({ failures: [{ test: "T", message: "T\nboom" }] }), status: 1, cmd: "x", output: "",
    });
    const id = first.results[0]!.bug.id;
    const second = await captureTestRun(store, root, {
      report: report({ passed: ["T"] }), status: 0, cmd: "x", output: "",
    });
    assert.equal(second.fixed.length, 1);
    assert.equal(second.fixed[0]!.id, id);
    assert.equal(store.json.get("bugs", id)!.status, "fixed");
  } finally { cleanup(); }
});

test("a bug that comes back keeps its history, says so, and raises its guard as a draft", async () => {
  const { store, root, cleanup } = tempStore();
  try {
    const fail = () => captureTestRun(store, root, { report: report({ failures: [{ test: "T", message: "T\nboom" }] }), status: 1, cmd: "x", output: "" });
    const pass = () => captureTestRun(store, root, { report: report({ passed: ["T"] }), status: 0, cmd: "x", output: "" });
    const id = (await fail()).results[0]!.bug.id;
    await pass();
    const fixed = store.json.get("bugs", id)!;
    store.json.put("bugs", { ...fixed, root_cause: "cents were rounded twice", lineage: { ...fixed.lineage, fixed_commit: "abc1234", introduced_commit: "def5678" } });
    const again = await fail();
    const bug = store.json.get("bugs", id)!;
    assert.equal(bug.status, "regressed");
    assert.deepEqual([bug.root_cause, bug.lineage.fixed_commit, bug.lineage.introduced_commit], ["cents were rounded twice", "abc1234", "def5678"]);
    assert.equal(again.results[0]!.constraint?.status, "draft", "nobody approved it, so it can't block");
    assert.match(testCaptureSummary(again.results, 0, 1), /1 recurrence/);
    await fail();
    assert.equal(store.json.get("bugs", id)!.status, "regressed", "still the same relapse");
    assert.equal((await pass()).fixed.length, 1, "and it can be fixed again");
  } finally { cleanup(); }
});

test("captureTestRun records no Bug for failing output nobody can read, and says so", async () => {
  const { store, root, cleanup } = tempStore();
  try {
    const cap = await captureTestRun(store, root, {
      report: report({ recognized: false }), status: 1, cmd: "make test", output: "Segmentation fault\ncore dumped",
    });
    assert.deepEqual([cap.unread, cap.results.length, store.json.loadAll("bugs").length], [true, 0, 0]);
  } finally { cleanup(); }
});

test("captureTestRun does NOT fabricate bugs when unrecognized output exits 0", async () => {
  const { store, root, cleanup } = tempStore();
  try {
    const cap = await captureTestRun(store, root, {
      report: report({ recognized: false }), status: 0, cmd: "x", output: "all good",
    });
    assert.equal(cap.results.length, 0);
    assert.equal(cap.unread, false);
  } finally { cleanup(); }
});

test("captureTestRun promotes a Constraint when a failure recurs", async () => {
  const { store, root, cleanup } = tempStore();
  try {
    const symptom = "payment gateway times out under concurrent load";
    await captureTestRun(store, root, {
      report: report({ failures: [{ test: "checkout first", message: `checkout first\n${symptom}` }] }), status: 1, cmd: "x", output: "",
    });
    const cap = await captureTestRun(store, root, {
      report: report({ failures: [{ test: "checkout second", message: `checkout second\n${symptom}` }] }), status: 1, cmd: "x", output: "",
    });
    const r = cap.results[0]!;
    assert.ok(r.bug.lineage.recurrence_of, "second near-identical failure flagged as a recurrence");
    assert.ok(r.constraint, "a recurrence auto-promotes a regression Constraint");
    assert.equal(r.bug.lineage.spawned_constraint, r.constraint!.id);
  } finally { cleanup(); }
});

test("testCaptureSummary distinguishes active promoted rules from drafts and reads cleanly at 0 (#704)", () => {
  const bug = { lineage: { recurrence_of: null } };
  assert.match(testCaptureSummary([{ bug }], 0, 1), /0 constraints promoted\)/);
  const active = testCaptureSummary([{ bug, constraint: { status: "active" } }, { bug, constraint: { status: "active" } }], 0, 1);
  assert.match(active, /2 constraint\(s\) promoted\)/);
  assert.doesNotMatch(active, /draft|awaiting/);
  const mixed = testCaptureSummary([{ bug, constraint: { status: "draft" } }, { bug, constraint: { status: "active" } }], 1, 0);
  assert.match(mixed, /2 constraint\(s\) promoted \(1 awaiting `hunch review --confirm`\)/);
});

test("one cause that breaks two tests at once is no comeback, and the bug is told for the file under test", async () => {
  const { store, root, cleanup } = tempStore();
  try {
    mkdirSync(join(root, "src")); mkdirSync(join(root, "test"));
    writeFileSync(join(root, "src", "price.js"), "export const price = (p) => p.toFixed(1);\n");
    for (const name of ["price", "total"]) writeFileSync(join(root, "test", `${name}.test.js`), 'import test from "node:test";\nimport { price } from "../src/price.js";\n');
    const failed = (name: string, n: number): string => [`not ok ${n} - ${name} shows two decimals`, "  ---", `  location: '${root.replace(/\\/g, "/")}/test/${name}.test.js:2:1'`,
      "  error: \"'5,0' == '5,00'\"", "  code: 'ERR_ASSERTION'", "  expected: '5,00'", "  actual: '5,0'", "  ..."].join("\n");
    const output = `TAP version 13\n${failed("price", 1)}\n${failed("total", 2)}\n1..2\n`;
    const run = () => captureTestRun(store, root, { report: parseTestReport(output), status: 1, cmd: "npm test", output });
    for (const { results } of [await run(), await run()]) {
      assert.deepEqual(results.map((r) => [r.bug.lineage.recurrence_of, r.constraint]), [[null, undefined], [null, undefined]]);
      assert.deepEqual(results.map((r) => r.bug.affected_files), [["src/price.js", "test/price.test.js"], ["src/price.js", "test/total.test.js"]]);
    }
  } finally { cleanup(); }
});
