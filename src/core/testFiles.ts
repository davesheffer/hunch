/** Which files are tests, and which tests go with a file, from what the recorded decisions changed. */
import type { Decision } from "./types.js";

/** Folders that hold tests in any language. A plain `test/` deeper in a package can be product code (django/test/client.py): see isTestFile. */
const TEST_DIR = /(?:^|\/)(?:tests|__tests__|__mocks__|spec|specs|e2e|fixtures?|testdata|androidTest|[^/]*[._-](?:unit|integration)?tests?|[^/]+\.(?:[A-Za-z]+)?Tests?)\//i;
const TEST_FOLDER = /(?:^|\/)test\//i;
/** Shipped sources, whatever the file is called: src/main/java/x/PageTest.java, src/commonMain/kotlin/… */
const MAIN_SOURCES = /(?:^|\/)src\/(?:main|\w+Main)\/.*\.(?:java|kt|scala|groovy)$|^(?:src|app)\/(?!.*\btests?\/).*\.php$/i;
/** How a test is named, by extension. `only`: in that language nothing else is a test to run. */
const NAMING: Array<{ ext: RegExp; name: RegExp; only: boolean }> = [
  { ext: /^pyi?$/, name: /^(?:test_.*|.*_tests?|tests)$/, only: true },
  { ext: /^go$/, name: /_test$/, only: true },
  { ext: /^exs$/, name: /_test$/, only: true },
  { ext: /^ex$/, name: /(?!)/, only: true },
  { ext: /^rb$/, name: /(?:_test|_spec)$|^test_/, only: true },
  { ext: /^php$/, name: /.(?:Test|Tests|Cest|Spec)$/, only: true },
  { ext: /^phpt$/, name: /./, only: true },
  { ext: /^java$/, name: /.(?:Tests?|TestCase|IT|ITCase)$|^Test[A-Z]/, only: true },
  { ext: /^(?:kt|scala|groovy)$/, name: /.(?:Tests?|TestCase|IT|Spec|Suite)$|^Test[A-Z]/, only: true },
  { ext: /^(?:cs|fs|vb)$/, name: /.(?:Tests?|Specs?|Fixtures?|Facts)$/, only: true },
  { ext: /^swift$/, name: /.Tests?$/, only: true },
  { ext: /^(?:dart|clj|cljs|cljc|erl|gleam|hx)$/, name: /(?:_test|_tests|_SUITE)$/, only: true },
  { ext: /^(?:c|cc|cpp|cxx|m|mm|h|hpp)$/, name: /(?:[_-](?:tests?|unittests?)|.Tests?)$|^test[_-]/, only: false },
  { ext: /^(?:rs|zig|nim|cr|jl|r|lua|hs|ml)$/i, name: /(?:^|[_-])(?:tests?|spec)$|^test[_-]|.(?:Spec|Test)$/, only: false },
  { ext: /^ps1$/i, name: /\.Tests?$/i, only: true },
  { ext: /^(?:t|bats)$/, name: /./, only: false },
];
const PYTHON_LIKE = /\.(?:py|pyi|rb|ex|php)$/;

const split = (file: string): { name: string; ext: string } => {
  const base = file.slice(file.lastIndexOf("/") + 1), dot = base.lastIndexOf(".");
  return dot > 0 ? { name: base.slice(0, dot), ext: base.slice(dot + 1) } : { name: base, ext: "" };
};
const namedAsTest = (file: string): boolean | null => {
  const { name, ext } = split(file), rule = NAMING.find((r) => r.ext.test(ext));
  if (/[._-](?:test|spec|cy|e2e|test-d)s?$/i.test(name) && (!rule || !rule.only)) return true;
  return rule ? rule.name.test(name) || (rule.only ? false : null) : null;
};

/** Test code by the customs of its language: tests, their helpers and their data. */
export function isTestFile(file: string): boolean {
  if (MAIN_SOURCES.test(file)) return false;
  // In a language with import paths, lib/x/test/ and package/test/ are often a shipped testing toolkit.
  const nested = PYTHON_LIKE.test(file) && !/^(?:tests?|spec)\//i.test(file);
  if (/^lib\//.test(file) && /\.ex$/.test(file)) return false;
  if (TEST_DIR.test(file) || (TEST_FOLDER.test(file) && !nested)) return true;
  if (/\.java$/.test(file)) return /.(?:Tests?|TestCase|IT)\.java$/.test(file);
  return namedAsTest(file) === true || /(?:^|\/)conftest\.py$/.test(file);
}

const NOT_RUNNABLE = /(?:^|\/)(?:fixtures?|testdata|__snapshots__|__mocks__|helpers?|utils?|support|types|stubs)\/|\.d\.ts$|\.(?:snap|json|md|mdx|txt|ya?ml|html|css|svg|png|lock)$/i;
/** A test someone can run, not a helper or a file the tests load. */
export function isRunnableTest(file: string): boolean {
  if (!isTestFile(file)) return false;
  const named = namedAsTest(file);
  return named === true ? !/\.(?:snap|json|md|mdx|txt|ya?ml|html|css|svg|png|lock)$|(?:^|\/)(?:fixtures?|testdata|__snapshots__)\//i.test(file) : named === null && !NOT_RUNNABLE.test(file);
}
/** A change spread over more files than this says little about any two of them. */
const MAX_FILES = 12;
const MAX_TESTS = 3;

/** What a file and its test have in common: `order` for order.ts, order.test.ts, test_order.py, OrderTest.php, OrderSpec.kt. */
export const stem = (file: string): string => split(file).name
  .replace(/^test[_-]/i, "").replace(/[._-](?:tests?|specs?|unittests?|test-d|cy|e2e)$/i, "")
  .replace(/(?<=[a-z0-9])(?:Tests?|TestCase|Specs?|ITCase|IT|Suite|Cest)$/, "").toLowerCase();

const TEST_NAMES: Array<[RegExp, (name: string) => string[]]> = [
  [/^py$/, (n) => [`test_${n}.py`, `${n}_test.py`]], [/^go$/, (n) => [`${n}_test.go`]], [/^ex$/, (n) => [`${n}_test.exs`]], [/^rb$/, (n) => [`${n}_test.rb`, `${n}_spec.rb`, `test_${n}.rb`]],
  [/^(?:php|java|kt|cs|swift)$/, (n) => [`${n}Test`, `${n}Tests`]], [/^[cm]?[jt]sx?$/, (n) => [`${n}.test`, `${n}.spec`]], [/^(?:dart|cc|cpp|c)$/, (n) => [`${n}_test`]],
];
/** The test named after this file, looked for where tests of its kind live: a handful of paths, no search. */
function testOfSameName(file: string, exists: (file: string) => boolean): string | undefined {
  const { name, ext } = split(file), names = TEST_NAMES.find(([re]) => re.test(ext))?.[1](name).map((n) => (n.includes(".") && !/\.(?:test|spec)$/.test(n) ? n : `${n}.${ext}`));
  if (!names || /^(?:index|main|mod|init|__init__|app|utils?|types)$/i.test(name)) return undefined;
  const dir = file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : "", at = dir.split("/").filter(Boolean);
  const places = new Set([dir, `${dir}/__tests__`, `${dir}/tests`, `${dir}/test`]);
  if (dir.includes("src/main/")) places.add(dir.replace("src/main/", "src/test/"));
  for (const root of ["tests", "test", "spec"]) for (let i = 0; i <= Math.min(at.length, 3); i++) places.add([root, ...at.slice(i)].join("/"));
  for (const place of places) for (const n of names) { const path = place.replace(/^\/+/, "") ? `${place.replace(/^\/+/, "")}/${n}` : n; if (exists(path)) return path; }
  return undefined;
}

/** The tests that changed with each of these files, the one of the same name first, then the most frequent. */
export function testsOf(targets: readonly string[], decisions: readonly Decision[], exists: (file: string) => boolean): Map<string, string[]> {
  // A text such as the README changes with everything and is tested by nothing.
  const wanted = new Set(targets.filter((t) => !isTestFile(t) && !/\.(?:mdx?|rst|adoc|txt)$/i.test(t)));
  const counts = new Map<string, Map<string, number>>();
  for (const d of wanted.size ? decisions : []) {
    if (d.status === "rejected" || d.related_files.length > MAX_FILES) continue;
    const files = [...new Set(d.related_files)], tests = files.filter(isRunnableTest);
    for (const file of tests.length ? files.filter((f) => wanted.has(f)) : []) {
      const seen = counts.get(file) ?? new Map<string, number>();
      for (const test of tests) seen.set(test, (seen.get(test) ?? 0) + 1);
      counts.set(file, seen);
    }
  }
  const found = new Map<string, string[]>();
  for (const [file, seen] of counts) {
    const same = (test: string): number => (stem(test) === stem(file) ? 1 : 0);
    const tests = [...seen].filter(([test]) => exists(test)).sort(([a, n], [b, m]) => same(b) - same(a) || m - n || (a < b ? -1 : 1)).slice(0, MAX_TESTS).map(([test]) => test);
    if (!tests.length) continue;
    const own = tests.some((t) => same(t)) ? undefined : testOfSameName(file, exists);
    found.set(file, own ? [`${own} (same name)`, ...tests].slice(0, MAX_TESTS) : tests);
  }
  return found;
}

export const testsLine = (file: string, tests: readonly string[]): string => `- Tests that changed together with ${file} before: ${tests.join(", ")}`;
/** Lines as they are said, with those about tests put into one: files opened together mostly share them. */
export function joinTestsLines(lines: readonly string[], tests: ReadonlyMap<string, readonly string[]>): string[] {
  const files = [...tests].filter(([file, own]) => lines.includes(testsLine(file, own)));
  if (files.length < 2) return [...lines];
  const apart = new Set(files.map(([file, own]) => testsLine(file, own)));
  return [...lines.filter((l) => !apart.has(l)), testsLine(files.map(([file]) => file).join(", "), [...new Set(files.flatMap(([, own]) => own))])];
}
