/**
 * Parse a test run's output into pass/fail signals for the failure-learning loop
 * (`hunch test`). Test-framework-agnostic: it recognizes both common shapes that
 * `node:test` (this repo), mocha, ava, vitest, jest, and `prove` emit:
 *
 *  - TAP:  `ok 12 - name` / `not ok 3 - name`, with an optional indented YAML
 *          diagnostic block (error + stack) under a failure.
 *  - spec: node:test's default non-TTY reporter — `✔ name (1.2ms)` /
 *          `✖ name (1.2ms)`, failures followed by an indented error block.
 *          (Also accepts ✓/✗.)
 *
 * Design choices:
 *  - A failure's `message` is the test name plus its indented diagnostic block —
 *    exactly the context recordFailure() feeds the synthesizer for root-cause and
 *    suspect ranking.
 *  - Other runners (pytest, go test, PHPUnit, …) are read in testOutputs.ts.
 *  - If no shape is recognized, we return empty lists + recognized=false so the
 *    caller can say it did not understand the output — never silently reports success.
 *  - Results are deduped by name (a spec reporter can echo a failing test in its
 *    end-of-run recap).
 */

import { readRunnerOutput } from "./testOutputs.js";

export interface TestFailure {
  /** Stable test identifier (the description) — seeds the bug id. */
  test: string;
  /** Name + diagnostic block; the root-cause/suspect context for synthesis. */
  message: string;
  /** The test's own file, as the runner printed it. */
  file?: string;
}

export interface TestReport {
  failures: TestFailure[];
  /** Names of tests that passed — used to mark previously-open bugs as fixed. */
  passed: string[];
  /** Files, packages or classes in which every test that ran passed (runners that don't name each pass). */
  passedGroups?: string[];
  /** Tests were skipped or left out, so a green run doesn't mean each of them passed. */
  partial?: boolean;
  /** True iff at least one test's result was recognized. */
  recognized: boolean;
}

// TAP: `ok 12 - desc` / `not ok 3 - desc` (the "- " separator is optional).
const TAP = /^(not ok|ok)\s+\d+\s*-?\s*(.*)$/;
// spec: `✔ desc (1.2ms)` (pass) or `✖ desc (1.2ms)` (fail). ✓/✗ accepted too.
const SPEC = /^([✔✓✖✗✕×⨯])\s+(.*)$/;
const DURATION = /\s+(?:\(\d+(?:\.\d+)?\s?m?s\))\s*$|\s{2,}\d+(?:\.\d+)?m?s\s*$/; // trailing " (1.2ms)" spec suffix
const DIRECTIVE = /#\s*(SKIP|TODO)\b/i;

/** Parse TAP-or-spec text. Pure + synchronous so it's trivially unit-testable. */
export function parseTestReport(output: string): TestReport {
  // A runner that names its own shape is read by that; marks and TAP are what is left.
  const read = readRunnerOutput(output), marks = parseMarks(output);
  if (!read.length) return LEFT_OUT.test(output) ? { ...marks, partial: true } : marks;
  const failures = new Map(read.flatMap((r) => r.failures).map((f) => [f.test, f]));
  // jest prints `✕ name` in the list and `● suite › name` with the message: one test.
  const told = (name: string): boolean => [...failures.keys()].some((t) => t === name || t.endsWith(` › ${name}`) || t.endsWith(name));
  for (const f of marks.failures) if (!told(f.test)) failures.set(f.test, f);
  const passed = new Set([...read.flatMap((r) => r.passed), ...marks.passed].filter((name) => !failures.has(name)));
  return { failures: [...failures.values()], passed: [...passed], passedGroups: [...new Set(read.flatMap((r) => r.passedGroups))], partial: LEFT_OUT.test(output), recognized: true };
}

const LEFT_OUT = /\b[1-9]\d* (?:tests? )?(?:deselected|skipped|pending|filtered out|excluded|ignored|todo)\b|\bSkipped: *[1-9]|\bIncomplete: *[1-9]|no tests (?:to run|ran)/i;

/** TAP lines and pass/fail marks, whoever prints them. */
function parseMarks(output: string): TestReport {
  const lines = output.split(/\r?\n/);
  const failMap = new Map<string, TestFailure>();
  const passSet = new Set<string>();
  let recognized = false;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const trimmed = raw.trim();

    const tap = TAP.exec(trimmed);
    const spec = tap ? null : SPEC.exec(trimmed);
    if (!tap && !spec) continue;
    recognized = true;

    const isFail = tap ? tap[1] === "not ok" : !"✔✓".includes(spec![1]!);
    let name = (tap ? tap[2] : spec![2]) ?? "";
    name = name.replace(DURATION, "").trim();
    if (spec?.[1] === "×") name = name.replace(/ \d+m?s$/, "").split(" > ").join(" › "); // vitest
    if (!name) name = `test #${i + 1}`;
    if (DIRECTIVE.test(name)) continue; // skipped/todo — neither pass nor fail
    name = stripDirective(name);

    if (!isFail) {
      passSet.add(name);
      continue;
    }
    if (failMap.has(name)) continue; // dedupe recap echoes
    // Collect the following more-indented diagnostic block as the message.
    const baseIndent = leadingSpaces(raw);
    const block: string[] = [];
    let j = i + 1;
    for (; j < lines.length; j++) {
      const ln = lines[j]!;
      if (ln.trim() === "") {
        block.push("");
        continue;
      }
      if (leadingSpaces(ln) <= baseIndent) break;
      block.push(ln.slice(baseIndent + 1));
    }
    const diag = block.join("\n").trim();
    const file = /^\s*location: '(.+?):\d+:\d+'$/m.exec(diag)?.[1]; // node:test
    failMap.set(name, { test: name, message: diag ? `${name}\n${diag}` : name, ...(file ? { file } : {}) });
    // Skip the consumed diagnostic block (issue #51): re-visiting it let
    // TAP-looking text QUOTED INSIDE an error message (assertion diffs in this
    // very repo quote "ok N - …" lines) parse as real results — a phantom pass
    // can mark a previously-open bug fixed without any test having re-run.
    i = j - 1;
  }

  // A test can legitimately appear as both (flaky retry) — trust the failure.
  for (const name of failMap.keys()) passSet.delete(name);
  return { failures: [...failMap.values()], passed: [...passSet], recognized };
}

function leadingSpaces(s: string): number {
  let n = 0;
  while (n < s.length && s[n] === " ") n++;
  return n;
}

function stripDirective(name: string): string {
  const hash = name.indexOf("#");
  return (hash === -1 ? name : name.slice(0, hash)).trim();
}
