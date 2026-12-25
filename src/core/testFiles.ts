/** Which files are tests, and which tests go with a file, from what the recorded decisions changed. */
import type { Decision } from "./types.js";

/** Test sources by common layout and name, any language. */
export const TEST_FILE = /(?:^|\/)(?:tests?|__tests__|spec|specs|e2e|fixtures?)\/|[._-](?:test|spec)s?\.[^/]+$|(?:^|\/)test_[^/]+\.py$/i;
const NOT_RUNNABLE = /(?:^|\/)(?:fixtures?|__snapshots__|helpers?|utils?|types)\/|\.d\.ts$|\.(?:snap|json|md|mdx|txt|ya?ml|html|css|svg|png|lock)$/i;
/** A change spread over more files than this says little about any two of them. */
const MAX_FILES = 12;
const MAX_TESTS = 3;

const stem = (path: string): string => path.split("/").pop()!.replace(/\.[^.]+$/, "").replace(/(?:[._-](?:test|spec|unittest)s?|^test_)/gi, "").toLowerCase();

/** The tests that changed with each of these files, the one of the same name first, then the most frequent. */
export function testsOf(targets: readonly string[], decisions: readonly Decision[], exists: (file: string) => boolean): Map<string, string[]> {
  const wanted = new Set(targets.filter((t) => !TEST_FILE.test(t)));
  const counts = new Map<string, Map<string, number>>();
  for (const d of wanted.size ? decisions : []) {
    if (d.status === "rejected" || d.related_files.length > MAX_FILES) continue;
    const files = [...new Set(d.related_files)], tests = files.filter((f) => TEST_FILE.test(f) && !NOT_RUNNABLE.test(f));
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
    if (tests.length) found.set(file, tests);
  }
  return found;
}

export const testsLine = (file: string, tests: readonly string[]): string => `- Tests that changed together with ${file} before: ${tests.join(", ")}`;
