/** What each common test runner prints when a test fails or passes: pytest, unittest, go test, cargo test and nextest,
 *  PHPUnit and Pest, RSpec, minitest, ExUnit, JUnit through Maven and Gradle, dotnet test, jest and vitest.
 *  Each reader looks for its own runner's shape and returns nothing when it isn't there. */
import type { TestFailure } from "./testreport.js";

export interface RunnerOutput {
  runner: string;
  failures: TestFailure[];
  passed: string[];
  /** Files, packages or classes in which every test that ran passed. */
  passedGroups: string[];
}

const MAX_MESSAGE = 4_000;
const indent = (line: string): number => line.length - line.trimStart().length;

/** Lines after `at` until `stop` says so. */
function block(lines: readonly string[], at: number, stop: (line: string, index: number) => boolean, max = 80): string {
  const out: string[] = [];
  for (let i = at + 1; i < lines.length && out.length < max && !stop(lines[i]!, i); i++) out.push(lines[i]!);
  while (out.length && !out.at(-1)!.trim()) out.pop();
  const pad = Math.min(...out.filter((l) => l.trim()).map(indent), 99);
  return out.map((l) => l.slice(pad)).join("\n").trim();
}

function collect(runner: string) {
  const failed = new Map<string, TestFailure>(), passed = new Set<string>(), groups = new Set<string>();
  return {
    passed, groups,
    fail(test: string, message: string, file?: string): void {
      const had = failed.get(test);
      if (had && had.message.length >= message.length + test.length + 1) { if (!had.file && file) had.file = file; return; }
      const where = file ?? had?.file;
      failed.set(test, { test, message: `${test}\n${message}`.trim().slice(0, MAX_MESSAGE), ...(where ? { file: where } : {}) });
    },
    done(): RunnerOutput | null {
      for (const name of failed.keys()) passed.delete(name);
      return failed.size || passed.size || groups.size ? { runner, failures: [...failed.values()], passed: [...passed], passedGroups: [...groups] } : null;
    },
  };
}

type Reader = (lines: readonly string[], text: string) => RunnerOutput | null;

const pytest: Reader = (lines, text) => {
  if (!/^=+ .*(?:test session starts|short test summary|FAILURES|ERRORS|\d+ (?:passed|failed|errors?)\b).*=+$|^(?:FAILED|ERROR) \S+\.py|^\d+ (?:passed|failed)\b.* in [\d.]+s/m.test(text)) return null;
  const out = collect("pytest");
  // The detail block of each failure, headed `____ TestA.test_x[param] ____`.
  const detail = new Map<string, string>();
  lines.forEach((line, i) => {
    const head = /^_{3,} (?:ERROR at (?:setup|teardown) of )?(.+?) _{3,}$/.exec(line);
    if (head) detail.set(head[1]!, block(lines, i, (l) => /^(?:_{3,} .+ _{3,}|=+ .+ =+)$/.test(l), 120).split("\n").slice(-40).join("\n"));
  });
  for (const line of lines) {
    let m = /^(?:FAILED|ERROR) ((?:\S+?\.py)(?:::(?:[^[\s]+(?:\[.*?\])?))?)(?: - (.*))?$/.exec(line);
    if (m && m[1]!.includes("::")) {
      const name = m[1]!, file = name.split("::")[0]!;
      const more = detail.get(name.split("::").slice(1).join(".")) ?? "";
      const at = new RegExp(`^${file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\d+`, "m").exec(more)?.[0];
      out.fail(name, [m[2] ?? "", at && `at ${at}`, more.split("\n").filter((l) => /^(?:E |>)|^\S+\.py:\d+/.test(l)).slice(0, 25).join("\n")].filter(Boolean).join("\n"), file);
      continue;
    }
    if (m) { out.fail(m[1]!, m[2] ?? "could not be collected", m[1]!); continue; }
    if ((m = /^(\S+\.py::\S+(?: \S+)*?) PASSED\b/.exec(line))) { out.passed.add(m[1]!); continue; }
    if ((m = /^(\S+\.py) (\.+)(?:\s+\[ *\d+%\])?$/.exec(line))) out.groups.add(m[1]!);
  }
  return out.done();
};

const unittest: Reader = (lines, text) => {
  if (!/^Ran \d+ tests? in /m.test(text)) return null;
  const out = collect("unittest");
  lines.forEach((line, i) => {
    let m = /^(?:FAIL|ERROR): (\w+) \(([\w.]+)\)/.exec(line);
    if (m) {
      const name = m[2]!.endsWith(`.${m[1]}`) ? m[2]! : `${m[2]}.${m[1]}`, body = block(lines, i, (l) => /^={20,}$|^Ran \d+ tests?/.test(l)).replace(/^-{20,}\n?/m, "").replace(/\n-{20,}$/, "");
      out.fail(name, body, [...body.matchAll(/File "([^"]+)", line \d+/g)][0]?.[1]);
    } else if ((m = /^(\w+) \(([\w.]+)\)(?:\n.*)? \.\.\. ok$/.exec(line))) out.passed.add(m[2]!.endsWith(`.${m[1]}`) ? m[2]! : `${m[2]}.${m[1]}`);
  });
  return out.done();
};

const goTest: Reader = (lines, text) => {
  if (!/^\s*--- (?:FAIL|PASS): |^(?:ok|FAIL)\s+\S+\s+(?:[\d.]+s|\(cached\))/m.test(text)) return null;
  const out = collect("go");
  // The package is named after its tests' lines.
  const packageAfter = (i: number): string => { for (; i < lines.length; i++) { const m = /^(?:ok|FAIL)\s+(\S+)\s+(?:[\d.]+s|\(cached\))/.exec(lines[i]!); if (m) return `${m[1]}.`; } return ""; };
  lines.forEach((line, i) => {
    let m = /^(\s*)--- (FAIL|PASS): (\S+) \([\d.]+s\)/.exec(line);
    if (m) {
      const name = `${packageAfter(i)}${m[3]}`, depth = m[1]!.length;
      if (m[2] === "PASS") { out.passed.add(name); return; }
      // Without -v the messages follow the verdict; with -v they stand before it.
      let body = block(lines, i, (l) => (l.trim() !== "" && indent(l) <= depth) || /^\s*--- /.test(l));
      if (!body) { const start = lines.slice(0, i).findLastIndex((l) => new RegExp(`^=== (?:RUN|CONT|NAME)\\s+${m![3]!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`).test(l)); if (start >= 0) body = block(lines, start, (l, at) => at >= i || /^===|^\s*--- /.test(l)); }
      // A parent fails because a subtest did: only the subtest says something.
      if (!body && new RegExp(`--- FAIL: ${m[3]!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/`).test(text)) return;
      out.fail(name, body, /(?:^|\s)([\w./-]+_test\.go):\d+/.exec(body)?.[1]);
    } else if ((m = /^ok\s+(\S+)\s+(?:[\d.]+s|\(cached\))(?!.*no tests to run)/.exec(line))) out.groups.add(m[1]!);
  });
  return out.done();
};

const cargo: Reader = (lines, text) => {
  if (!/^test \S.* \.\.\. (?:ok|FAILED)$|^\s+(?:PASS|FAIL) \[\s*[\d.]+s\]/m.test(text)) return null;
  const out = collect("cargo");
  const detail = new Map<string, string>();
  lines.forEach((line, i) => {
    const m = /^(?:---- (\S.*?) std(?:out|err) ----|--- STD(?:OUT|ERR):\s+(\S.*?) ---)$/.exec(line.trim());
    const body = m && block(lines, i, (l) => /^(?:----? .* ----?|failures:|\s*(?:Cancel|Summary)\b.*)$/.test(l.trim()));
    if (m && body) detail.set((m[1] ?? m[2])!, body);
  });
  for (const line of lines) {
    let m = /^test (\S.*?)(?: - should panic)? \.\.\. (ok|FAILED)$/.exec(line);
    if (!m) { const n = /^\s+(PASS|FAIL) \[\s*[\d.]+s\](?: \(.*?\))? +(\S.*)$/.exec(line); m = n && ([n[0], n[2], n[1] === "PASS" ? "ok" : "FAILED"] as unknown as RegExpExecArray); }
    if (!m) continue;
    if (m[2] === "ok") { out.passed.add(m[1]!); continue; }
    const body = detail.get(m[1]!) ?? "";
    out.fail(m[1]!, body, /panicked at (?:'.*', )?([^\s:]+\.rs):\d+/.exec(body)?.[1]);
  }
  return out.done();
};

const phpunit: Reader = (lines, text) => {
  if (!/^(?:PHPUnit [\d.]+|There (?:was|were) \d+ (?:failure|error)s?:|FAILURES!|ERRORS!|OK \(\d+ tests?)/m.test(text)) return null;
  const out = collect("phpunit");
  lines.forEach((line, i) => {
    const m = /^\d+\) ([\w\\]+::\w+(?: with data set .+)?)$/.exec(line);
    if (!m) return;
    const body = block(lines, i, (l) => /^(?:\d+\) [\w\\]+::|--$|FAILURES!|ERRORS!|There (?:was|were) )/.test(l));
    out.fail(m[1]!, body, [...body.matchAll(/^(\S+\.php):\d+$/gm)].at(-1)?.[1]);
  });
  return out.done();
};

const rspec: Reader = (lines, text) => {
  if (!/^\d+ examples?, \d+ failures?/m.test(text)) return null;
  const out = collect("rspec");
  const files = new Map([...text.matchAll(/^rspec '?(?:\.\/)?([^\s:']+?)(?::\d+|\[[\d:]+\])'? # (.+)$/gm)].map((m) => [m[2]!.trim(), m[1]!]));
  lines.forEach((line, i) => {
    const m = /^ {2}\d+\) (.+)$/.exec(line);
    if (!m) return;
    const body = block(lines, i, (l) => /^ {2}\d+\) |^Finished in |^\S/.test(l));
    if (/Failure\/Error|expected|Error/.test(body)) out.fail(m[1]!.trim(), body, files.get(m[1]!.trim()) ?? /# (?:\.\/)?(\S+_spec\.rb):\d+/.exec(body)?.[1]);
  });
  return out.done();
};

const minitest: Reader = (lines, text) => {
  if (!/^\d+ (?:runs|tests), \d+ assertions, \d+ failures/m.test(text)) return null;
  const out = collect("minitest");
  lines.forEach((line, i) => {
    const m = /^([\w:]+#\S+)(?: \[(.+?):\d+\])?:$/.exec(line);
    const kind = m && /(?:Failure|Error):$/.test(lines[i - 1]?.trim() ?? "");
    if (!m || !kind) { const ok = /^([\w:]+#\S+) = [\d.]+ s = \.$/.exec(line); if (ok) out.passed.add(ok[1]!); return; }
    const body = block(lines, i, (l) => /^\s*\d+\) (?:Failure|Error):|^\d+ (?:runs|tests),|^(?:Failure|Error):$/.test(l) || /^(?:bin\/)?rails test /.test(l));
    out.fail(m[1]!, body, m[2] ?? /(\S+_test\.rb):\d+/.exec(body)?.[1]);
  });
  return out.done();
};

const exunit: Reader = (lines, text) => {
  if (!/^(?:\d+ (?:doctests?|propert(?:y|ies)), )*\d+ tests?, \d+ failures?/m.test(text) || !/^\s+\d+\) .+ \([\w.]+\)$|^\s+\* .+ \([\d.]+ms\)/m.test(text)) return null;
  const out = collect("exunit");
  let module = "";
  lines.forEach((line, i) => {
    let m = /^([A-Z][\w.]*) \[(.+\.exs)\]$/.exec(line);
    if (m) { module = m[1]!; return; }
    if ((m = /^\s+\* (.+?) \([\d.]+ms\)(?: \[L#\d+\])?$/.exec(line))) { if (module) out.passed.add(`${module} ${m[1]}`); return; }
    if (!(m = /^ {2}\d+\) (.+) \(([A-Z][\w.]*)\)$/.exec(line))) return;
    const file = /^\s+(\S+\.exs?):\d+$/.exec(lines[i + 1] ?? "")?.[1];
    out.fail(`${m[2]} ${m[1]}`, block(lines, i, (l) => /^ {2}\d+\) .+\)$|^Finished in |^\.+$/.test(l)), file);
  });
  return out.done();
};

const junit: Reader = (lines, text) => {
  if (!/Tests run: \d+, Failures: \d+|^\s*\S.* > \S.* (?:FAILED|PASSED)$|BUILD FAILED|There were failing tests/m.test(text)) return null;
  const out = collect("junit");
  const clean = lines.map((l) => l.replace(/^\[(?:ERROR|INFO|WARNING)\]\s?/, ""));
  const source = (name: string, body: string): string | undefined => { const own = name.split(".").at(-2)?.split("$")[0]; return own ? new RegExp(`\\((${own}\\.(?:java|kt|groovy|scala)):\\d+\\)`).exec(body)?.[1] : undefined; };
  clean.forEach((line, i) => {
    // Maven Surefire, old and new: `testA(com.x.ATest)  Time elapsed: … <<< FAILURE!`, `com.x.ATest.testA -- Time elapsed: … <<< ERROR!`
    let m = /^(?:([\w$]+(?:\[.*?\]|\(.*?\))?)\((\w+(?:\.[\w$]+)+)\)|((?:\w+\.)+[\w$]+\.[\w$]+(?:\(.*?\))?(?:\[.*?\])?))(?:\s+--)?\s+Time elapsed: .*<<< (?:FAILURE|ERROR)!$/.exec(line);
    if (m) {
      const name = (m[3] ?? `${m[2]}.${m[1]}`).replace(/\(\)$/, ""), body = block(clean, i, (l) => !l.trim() || / Time elapsed: /.test(l), 40);
      out.fail(name, body, source(name, body));
      return;
    }
    if ((m = /^Tests run: (\d+), Failures: 0, Errors: 0, Skipped: 0,.* (?:-|--) in ((?:\w+\.)*[\w$]+)$/.exec(line))) { if (m[1] !== "0") out.groups.add(m[2]!); return; }
    // Gradle: `ATest > testA() FAILED`
    if (!(m = /^(\S.*?) > (.+?) (FAILED|PASSED)$/.exec(line))) return;
    const name = `${m[1]}.${m[2]!.replace(/\(\)$/, "")}`;
    if (m[3] === "PASSED") { out.passed.add(name); return; }
    const body = block(clean, i, (l) => l.trim() !== "" && indent(l) === 0, 40);
    out.fail(name, body, source(`${name.split(" > ")[0]!}`, body) ?? /\((\w+Tests?\.\w+):\d+\)|at (\w+\.(?:java|kt|groovy|scala)):\d+/.exec(body)?.slice(1).find(Boolean));
  });
  return out.done();
};

const dotnet: Reader = (lines, text) => {
  if (!/^\s*(?:Failed|Passed)!\s+-\s+Failed:|^\s+(?:Failed|Passed) \S+.* \[[^\]]*m?s\]$|^(?:Total tests|Test Run (?:Failed|Successful))/m.test(text)) return null;
  const out = collect("dotnet");
  lines.forEach((line, i) => {
    const m = /^\s+(Failed|Passed) (\S.*?) \[(?:< )?[\d.,]+ (?:ms|s|m)[^\]]*\]$/.exec(line);
    if (!m) return;
    if (m[1] === "Passed") { out.passed.add(m[2]!); return; }
    const body = block(lines, i, (l) => /^\s+(?:Failed|Passed|Skipped) \S.* \[|^\s*(?:Failed|Passed)!\s+-|^(?:Total tests|Test Run )|^\[xUnit/.test(l));
    out.fail(m[2]!, body, / in (\S.*?\.(?:cs|fs|vb)):line \d+/.exec(body)?.[1]);
  });
  return out.done();
};

/** jest's `● suite › name` and vitest's `FAIL  a.test.ts > suite > name`; the passing marks are read with node's. */
const jest: Reader = (lines, text) => {
  if (!/^\s*(?:FAIL|PASS)\s+\S+\.[cm]?[jt]sx?\b|^\s*Test(?:s| Files| Suites):?\s+.*\d+ (?:passed|failed)/m.test(text)) return null;
  const out = collect("jest");
  let file = "";
  lines.forEach((line, i) => {
    let m = /^\s*(FAIL|PASS)\s+(\S+\.[cm]?[jt]sx?)(?: > (.+))?(?: \([\d.]+ m?s\))?$/.exec(line);
    if (m) {
      file = m[2]!;
      if (m[3]) out.fail(m[3].split(" > ").join(" › "), block(lines, i, (l) => /^\s*(?:FAIL|⎯{5,})/.test(l), 30), file);
      return;
    }
    if (!(m = /^ {2}● (?!Console|Test suite failed)(.+)$/.exec(line))) return;
    out.fail(m[1]!.trim(), block(lines, i, (l) => /^ {2}● |^(?:PASS|FAIL|Tests?:|Test Suites:)\s/.test(l), 30), file || undefined);
  });
  return out.done();
};

const READERS: Reader[] = [pytest, unittest, goTest, cargo, phpunit, rspec, minitest, exunit, dotnet, jest, junit];

/** The runners whose output this is. Text without a test's result in it gives an empty list. */
export function readRunnerOutput(output: string): RunnerOutput[] {
  const text = output.replace(/\u001b\[[0-9;]*m/g, "").replace(/\r\n?/g, "\n"), lines = text.split("\n");
  return READERS.map((read) => read(lines, text)).filter((r): r is RunnerOutput => r !== null);
}
