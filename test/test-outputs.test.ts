import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseTestReport } from "../src/extractors/testreport.js";
import { captureTestRun } from "../src/synthesis/synthesize.js";
import { isReadBug } from "../src/core/unreadBug.js";
import { recallFailures } from "../src/core/failureRecall.js";
import { bugId } from "../src/core/ids.js";
import { tempStore } from "./helpers.js";

process.env.HUNCH_SYNTH_PROVIDER = "deterministic";

const PYTEST = `============================= test session starts ==============================
collected 3 items

tests/test_cart.py .F                                                    [ 66%]
tests/test_tax.py .                                                      [100%]

=================================== FAILURES ===================================
_________________________________ test_total __________________________________

    def test_total():
>       assert cart_total([1, 2]) == 4
E       assert 3 == 4
E        +  where 3 = cart_total([1, 2])

tests/test_cart.py:9: AssertionError
=========================== short test summary info ============================
FAILED tests/test_cart.py::test_total - assert 3 == 4
========================= 1 failed, 2 passed in 0.12s ==========================
`;
const PYTEST_OK = `tests/test_cart.py ..                                                    [ 66%]
tests/test_tax.py .                                                      [100%]
============================== 3 passed in 0.10s ===============================
`;

const CASES: Array<[string, string, string, string | undefined, RegExp, string[]]> = [
  ["pytest", PYTEST, "tests/test_cart.py::test_total", "tests/test_cart.py", /assert 3 == 4[\s\S]*cart_total/, []],
  ["unittest", `test_a (tests.test_x.TestX.test_a) ... ok
test_b (tests.test_x.TestX.test_b) ... FAIL

======================================================================
FAIL: test_b (tests.test_x.TestX.test_b)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "/w/tests/test_x.py", line 7, in test_b
    self.assertEqual(1, 2)
AssertionError: 1 != 2

----------------------------------------------------------------------
Ran 2 tests in 0.001s

FAILED (failures=1)
`, "tests.test_x.TestX.test_b", "/w/tests/test_x.py", /1 != 2/, ["tests.test_x.TestX.test_a"]],
  ["go test", `--- FAIL: TestPath (0.00s)
    --- FAIL: TestPath/double_slash (0.00s)
        path_test.go:14: got "/a//b", want "/a/b"
FAIL
FAIL	example.com/router	0.004s
ok  	example.com/render	0.010s
FAIL
`, "example.com/router.TestPath/double_slash", "path_test.go", /want "\/a\/b"/, []],
  ["cargo test", `running 2 tests
test glob::tests::star ... ok
test glob::tests::literal ... FAILED

failures:

---- glob::tests::literal stdout ----
thread 'glob::tests::literal' panicked at crates/glob/src/lib.rs:88:9:
assertion \`left == right\` failed

failures:
    glob::tests::literal

test result: FAILED. 1 passed; 1 failed; 0 ignored
`, "glob::tests::literal", "crates/glob/src/lib.rs", /left == right/, ["glob::tests::star"]],
  ["cargo nextest", `        PASS [   0.004s] globber glob::tests::star
        FAIL [   0.005s] globber glob::tests::literal

--- STDOUT:              globber glob::tests::literal ---
thread 'glob::tests::literal' panicked at src/lib.rs:88:9:
nope
     Summary [   0.006s] 2 tests run: 1 passed, 1 failed, 0 skipped
`, "globber glob::tests::literal", "src/lib.rs", /nope/, ["globber glob::tests::star"]],
  ["PHPUnit", `PHPUnit 11.0.1 by Sebastian Bergmann and contributors.

.F                                                                  2 / 2 (100%)

There was 1 failure:

1) Tests\\Unit\\MoneyTest::testRound
Failed asserting that 1.23 matches expected 1.24.

/app/tests/Unit/MoneyTest.php:21

FAILURES!
Tests: 2, Assertions: 2, Failures: 1.
`, "Tests\\Unit\\MoneyTest::testRound", "/app/tests/Unit/MoneyTest.php", /1\.23 matches expected 1\.24/, []],
  ["RSpec", `.F

Failures:

  1) Money rounds half up
     Failure/Error: expect(Money.round(1.235)).to eq(1.24)

       expected: 1.24
            got: 1.23
     # ./spec/money_spec.rb:9:in \`block (2 levels) in <top (required)>'

Finished in 0.01 seconds (files took 0.1 seconds to load)
2 examples, 1 failure

Failed examples:

rspec ./spec/money_spec.rb:8 # Money rounds half up
`, "Money rounds half up", "spec/money_spec.rb", /expected: 1\.24/, []],
  ["ExUnit", `..

  1) test rounds half up (Shop.MoneyTest)
     test/shop/money_test.exs:5
     Assertion with == failed
     code:  assert Money.round(1.235) == 1.24
     left:  1.23
     right: 1.24
     stacktrace:
       test/shop/money_test.exs:6: (test)

Finished in 0.03 seconds
3 tests, 1 failure
`, "Shop.MoneyTest test rounds half up", "test/shop/money_test.exs", /left: {2}1\.23/, []],
  ["Maven Surefire", `[INFO] Running com.acme.MoneyTest
[ERROR] Tests run: 2, Failures: 1, Errors: 0, Skipped: 0, Time elapsed: 0.05 s <<< FAILURE! -- in com.acme.MoneyTest
[ERROR] com.acme.MoneyTest.roundsHalfUp -- Time elapsed: 0.01 s <<< FAILURE!
org.opentest4j.AssertionFailedError: expected: <1.24> but was: <1.23>
	at com.acme.MoneyTest.roundsHalfUp(MoneyTest.java:17)

[INFO] Tests run: 4, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 0.02 s -- in com.acme.TaxTest
`, "com.acme.MoneyTest.roundsHalfUp", "MoneyTest.java", /expected: <1\.24>/, []],
  ["Gradle", `> Task :test FAILED

MoneyTest > roundsHalfUp() FAILED
    org.opentest4j.AssertionFailedError at MoneyTest.java:17

2 tests completed, 1 failed
BUILD FAILED in 2s
`, "MoneyTest.roundsHalfUp", "MoneyTest.java", /AssertionFailedError/, []],
  ["dotnet test", `  Passed Acme.Tests.TaxTests.Adds [2 ms]
  Failed Acme.Tests.MoneyTests.RoundsHalfUp [5 ms]
  Error Message:
   Assert.Equal() Failure
Expected: 1.24
Actual:   1.23
  Stack Trace:
     at Acme.Tests.MoneyTests.RoundsHalfUp() in /w/Acme.Tests/MoneyTests.cs:line 12

Failed!  - Failed:     1, Passed:     1, Skipped:     0, Total:     2
`, "Acme.Tests.MoneyTests.RoundsHalfUp", "/w/Acme.Tests/MoneyTests.cs", /Expected: 1\.24/, ["Acme.Tests.TaxTests.Adds"]],
  ["minitest", `Run options: --seed 1

# Running:

F

  1) Failure:
MoneyTest#test_rounds [test/money_test.rb:7]:
Expected: 1.24
  Actual: 1.23

2 runs, 2 assertions, 1 failures, 0 errors, 0 skips
`, "MoneyTest#test_rounds", "test/money_test.rb", /Expected: 1\.24/, []],
  ["jest", `FAIL src/money.test.js
  money
    ✓ adds (2 ms)
    ✕ rounds half up (3 ms)

  ● money › rounds half up

    expect(received).toBe(expected)

    Expected: 1.24
    Received: 1.23

Tests:       1 failed, 1 passed, 2 total
`, "money › rounds half up", "src/money.test.js", /Received: 1\.23/, ["adds"]],
];

for (const [runner, output, name, file, message, passed] of CASES) test(`${runner}: a failure is read into its test, file and message`, () => {
  const r = parseTestReport(output);
  assert.deepEqual(r.failures.map((f) => f.test), [name]);
  assert.equal(r.failures[0]!.file, file);
  assert.match(r.failures[0]!.message, message);
  assert.deepEqual(r.passed, passed);
  assert.equal(r.recognized, true);
});

const shop = () => {
  const s = tempStore();
  for (const [file, text] of [["src/cart.py", "def cart_total(xs): return sum(xs)\n"], ["src/app.py", "def run(): pass\n"], ["tests/test_cart.py", "x\n"]] as const) { mkdirSync(join(s.root, file, ".."), { recursive: true }); writeFileSync(join(s.root, file), text); }
  s.store.json.replaceAll("symbols", [["src/cart.py", "cart_total"], ["src/app.py", "run"], ["src/app.py", "fail"], ["src/app.py", "test"]].map(([file, name], i) => ({ id: `sym_${i}`, file, name, kind: "function", signature_hash: "", calls: [], called_by: [], metrics: { loc: 5, churn_90d: 9, bug_count: 0, fan_in: 9, fan_out: 0 }, last_changed: "" })) as never);
  return s;
};

test("a pytest failure becomes one bug on the code it names, and a green run closes it", async () => {
  const { store, root, cleanup } = shop();
  try {
    const run = (cmd: string, output: string, status: number) => captureTestRun(store, root, { report: parseTestReport(output), status, cmd, output });
    const bug = (await run("pytest", PYTEST, 1)).results.map((r) => r.bug);
    assert.deepEqual(bug.map((b) => [b.lineage.detected, b.affected_files]), [["tests/test_cart.py::test_total", ["src/cart.py", "tests/test_cart.py"]]]);
    assert.match(recallFailures(PYTEST, store.json.loadAll("bugs")).text, /seen before/);
    assert.equal((await run("pytest -k other", PYTEST_OK, 0)).fixed.length, 0, "a chosen part of the tests proves nothing about this one");
    assert.equal((await run("pytest", PYTEST_OK, 0)).fixed.length, 1);
    await run("vendor/bin/phpunit tests/Unit", CASES[5]![1], 1);
    assert.equal((await run("vendor/bin/phpunit", "OK, but some tests were skipped!\nTests: 2, Assertions: 1, Skipped: 1.", 0)).fixed.length, 0);
    assert.equal((await run("vendor/bin/phpunit", "OK (2 tests, 2 assertions)", 0)).fixed.length, 1, "the same command over more tests, nothing skipped");
  } finally { cleanup(); }
});

test("output nobody can read records no bug, and an old record of that kind is not told", async () => {
  const { store, root, cleanup } = shop();
  try {
    for (const output of ["Segmentation fault\ncore dumped", "FAIL\texample.com/a [build failed]\nFAIL", "PHP Fatal error: x"]) {
      const cap = await captureTestRun(store, root, { report: parseTestReport(output), status: 2, cmd: "make test", output });
      assert.deepEqual([cap.unread, cap.results.length], [true, 0], output);
    }
    assert.equal(store.json.loadAll("bugs").length, 0);
    store.json.put("bugs", { id: bugId("pytest"), title: "Test failure: pytest", symptom: "Test run failed (exit 1); output not TAP/spec.\n1 failed", root_cause: "Suspected in: run @ src/app.py", severity: "medium", status: "open", affected_files: ["src/app.py"], affected_symbols: ["sym_1"],
      lineage: { introduced_commit: null, detected: "pytest", fixed_commit: null, recurrence_of: null, spawned_decision: null, spawned_constraint: null }, provenance: { source: "test_failure", confidence: 0.25, evidence: [] } } as never);
    store.reindex();
    assert.equal(isReadBug(store.json.get("bugs", bugId("pytest"))!), false);
    assert.deepEqual([store.why("src/app.py").bugs.length, store.bugLineage("src/app.py").length, store.assembleContext("src/app.py").bugs.length], [0, 0, 0]);
  } finally { cleanup(); }
});
