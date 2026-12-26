/** Two people settle or edit the same thing on two branches: what the merge leaves, and what each is told. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hunchPaths } from "../src/core/paths.js";
import { replacedInCircle } from "../src/core/topics.js";
import type { Decision } from "../src/core/types.js";
import { conflictSides, mergeHunchJson } from "../src/store/merge.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { tempDir, tidyUp } from "./fixtures.js";

const decision = (id: string, over: Partial<Decision> = {}): Decision => ({
  id, title: `Pay through ${id.slice(4)}`, topic: "retries", status: "accepted", context: "because", decision: `Pay through ${id.slice(4)}`,
  consequences: [], alternatives_rejected: [], related_components: [], related_files: ["pay.js"], commit: null, supersedes: null, superseded_by: null,
  valid_from: "2026-01-02T00:00:00.000Z", valid_to: null, date: "2026-01-02T00:00:00.000Z",
  provenance: { source: "agent_recorded", confidence: 0.75, evidence: [] }, ...over,
} as unknown as Decision);

function project(t: TestContext, records: Decision[]) {
  const root = tempDir("hunch-two-");
  tidyUp(t, root);
  const git = (...args: string[]): string => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q", "-b", "main"); git("config", "user.name", "Ann"); git("config", "user.email", "a@a.test"); git("config", "commit.gpgsign", "false");
  writeFileSync(join(root, "pay.js"), "export const pay = 1;\n");
  mkdirSync(join(root, ".hunch"));
  const store = new HunchStore(hunchPaths(root));
  store.json.ensureDirs();
  for (const d of records) store.json.put("decisions", d);
  store.close();
  git("add", "-A"); git("commit", "-qm", "start");
  const hunch = (...args: string[]): string => {
    const r = spawnSync(process.execPath, hunchCliArgs(...args), { cwd: root, encoding: "utf8", env: { ...process.env, HUNCH_SYNTH_PROVIDER: "deterministic", NO_COLOR: "1" } });
    return r.stdout + r.stderr;
  };
  const read = (id: string): Decision => JSON.parse(readFileSync(join(root, `.hunch/decisions/${id}.json`), "utf8")) as Decision;
  return { root, hunch, read, git };
}

test("two decisions that replace each other are an open question, not two dead ones", (t) => {
  const closed = { status: "superseded", valid_to: "2026-01-03T00:00:00.000Z" } as const;
  const { root, hunch, read } = project(t, [decision("dec_cron", { ...closed, superseded_by: "dec_queue" }), decision("dec_queue", { ...closed, superseded_by: "dec_cron", topic: null })]);
  const store = new HunchStore(hunchPaths(root));
  try { assert.deepEqual(store.told().map((d) => [d.status, /^\(UNRESOLVED/.test(d.title)]), [["accepted", true], ["accepted", true]]); } finally { store.close(); }
  const said = hunch("sync");
  assert.match(said, /2 current decisions: "Pay through cron" \(dec_cron\) or "Pay through queue" \(dec_queue\)\. Tell your assistant which one stands/);
  assert.doesNotMatch(said, /still in force|what hunch drift lists/);
  const home = hunch();
  assert.match(home, /1 open question/); assert.doesNotMatch(home, /still follow/, "one question is counted once");

  assert.match(hunch("supersede", "dec_cron", "--by", "dec_queue"), /✓ dec_cron superseded by dec_queue/);
  assert.deepEqual([read("dec_queue").status, read("dec_queue").superseded_by, read("dec_queue").valid_to], ["accepted", null, null]);
  assert.equal(read("dec_cron").superseded_by, "dec_queue");
  assert.match(hunch("sync"), /in order/);
});

test("a chain of replacements is no circle, a longer circle is one, and what hangs on it stays out", () => {
  const by = (id: string, next: string | null): Decision => decision(id, { superseded_by: next });
  assert.deepEqual(replacedInCircle([by("dec_a", "dec_b"), by("dec_b", "dec_c"), by("dec_c", null)]), []);
  assert.deepEqual(replacedInCircle([by("dec_a", "dec_a")]), []);
  assert.deepEqual(replacedInCircle([by("dec_x", "dec_a"), by("dec_a", "dec_b"), by("dec_b", "dec_c"), by("dec_c", "dec_a")]).map((c) => c.map((d) => d.id)), [["dec_a", "dec_b", "dec_c"]]);
});

for (const style of ["merge", "diff3"]) test(`a record committed with Git's conflict markers is put together again (${style})`, (t) => {
  const { root, hunch, read, git } = project(t, [decision("dec_mail", { title: "One vendor", decision: "One vendor", topic: "mail" })]);
  const edit = (text: string, file: string): void => {
    const d = read("dec_mail");
    writeFileSync(join(root, ".hunch/decisions/dec_mail.json"), `${JSON.stringify({ ...d, decision: text, related_files: [...d.related_files, file] }, null, 2)}\n`);
    git("commit", "-qam", text);
  };
  git("config", "merge.conflictStyle", style);
  git("checkout", "-qb", "theirs"); edit("One vendor, over HTTP", "http.js");
  git("checkout", "-q", "main"); edit("One vendor, Acme", "acme.js");
  spawnSync("git", ["merge", "-q", "theirs"], { cwd: root });
  git("commit", "-qam", "merged, markers and all");
  assert.match(readFileSync(join(root, ".hunch/decisions/dec_mail.json"), "utf8"), /^<{7}/m);
  assert.match(hunch(), /1 saved record can't be read and is not used: hunch sync repairs it/);
  assert.match(hunch("sync"), /✓ Put 1 record together that a Git merge had left with two versions in it: dec_mail/);
  const now = read("dec_mail");
  const texts = [now.decision, ...(now.provenance.other_edits ?? []).map((e) => e.text)].sort();
  assert.deepEqual(texts, ["One vendor, Acme", "One vendor, over HTTP"], "both people's words are kept");
  assert.deepEqual([...now.related_files].sort(), ["acme.js", "http.js", "pay.js"]);
  assert.match(hunch("escalations"), /One vendor/);
});

test("text without markers has no sides, and Windows line ends make no difference", () => {
  assert.equal(conflictSides('{"id":"dec_a"}\n'), null);
  assert.equal(conflictSides('<<<<<<< HEAD\n{"id":"dec_a"}\n=======\n'), null, "cut off: nothing is guessed");
  const text = '{\n  "id": "dec_a",\n<<<<<<< HEAD\n  "decision": "x"\n=======\n  "decision": "y"\n>>>>>>> b\n}\n';
  for (const t of [text, text.replace(/\n/g, "\r\n")]) {
    const [base, ours, theirs] = conflictSides(t)!;
    assert.deepEqual([base, ours, theirs].map((s) => (JSON.parse(s) as { decision?: string }).decision), [undefined, "x", "y"]);
    assert.equal(mergeHunchJson(base, ours, theirs).conflict, false);
  }
});
