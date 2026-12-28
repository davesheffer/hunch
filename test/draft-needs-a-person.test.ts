/** What a capture drafts from a commit is a draft: it is saved as `proposed` and only a person's
 *  word makes it accepted. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupDir, tempDir } from "./fixtures.js";
import { awaitsPerson, isBareDraft } from "../src/core/statedReason.js";
import { PATCH_ID_PREFIX } from "../src/core/commitrepair.js";
import { planHistoryFiles } from "../src/integrations/ruleFiles.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import { syncCommit } from "../src/synthesis/synthesize.js";
import type { Decision } from "../src/core/types.js";

const SHA = "a".repeat(40);
const mk = (id: string, extra: Partial<Decision> = {}): Decision => ({
  id, title: id, topic: null, status: "proposed", context: "It was slow.", decision: `do ${id}`, consequences: [], alternatives_rejected: ["a cache: stale reads"], rejected_tripwires: [],
  related_components: [], related_files: ["src/a.ts"], supersedes: null, superseded_by: null, caused_by_bug: null, commit: SHA,
  valid_from: "2026-01-01T00:00:00.000Z", valid_to: null, retired: { symbols: [], deps: [] },
  provenance: { source: "llm_draft", confidence: 0.4, evidence: [] }, date: "2026-01-01T00:00:00.000Z", ...extra,
} as Decision);
const by = (source: string): Pick<Decision, "provenance"> => ({ provenance: { source, confidence: 0.8, evidence: [] } as Decision["provenance"] });

async function inRepo(run: (r: { root: string; git: (...a: string[]) => string; commit: (text: string, msg: string) => string; store: HunchStore }) => Promise<void>): Promise<void> {
  const root = tempDir("hunch-draft-");
  const git = (...a: string[]): string => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.test", ...a], { cwd: root, encoding: "utf8" }).trim();
  const commit = (text: string, msg: string): string => {
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "src", "a.ts"), text);
    git("add", "src");
    git("commit", "-qm", msg);
    return git("rev-parse", "HEAD");
  };
  try {
    git("init", "-q", "-b", "main");
    commit("export const a = 1;\n", "feat: start");
    const store = new HunchStore(hunchPaths(root));
    try { store.json.ensureDirs(); await run({ root, git, commit, store }); } finally { store.close(); }
  } finally { cleanupDir(root); }
}

test("a capture is saved as a draft, and a later sync keeps what a person made of it", async () => {
  await inRepo(async ({ root, commit, store }) => {
    const sha = commit("export const a = () => fetch('/x');\n", "feat: load a from the server because the constant went stale");
    await syncCommit(store, root, sha, { localOnly: true });
    const saved = (): Decision => store.json.loadAll("decisions").find((d) => !!d.commit && sha.startsWith(d.commit))!;
    assert.equal(saved().status, "proposed");
    assert.equal(awaitsPerson(saved()), true);
    for (const status of ["accepted", "rejected"] as const) {
      store.json.put("decisions", { ...saved(), status });
      await syncCommit(store, root, sha, { localOnly: true, force: true });
      assert.equal(saved().status, status, `a sync doesn't undo ${status}`);
    }
  });
});

test("only a capture waits for a person: what somebody proposed is their plan", () => {
  assert.equal(awaitsPerson(mk("d")), true);
  assert.equal(isBareDraft(mk("d")), true);
  assert.equal(isBareDraft(mk("d", { status: "accepted" })), true, "saved before 2.5");
  assert.equal(awaitsPerson(mk("d", { status: "accepted" })), false);
  for (const source of ["human_confirmed", "agent_recorded", "llm_draft+human_confirmed"]) {
    assert.equal(awaitsPerson(mk("d", by(source))), false, source);
    assert.equal(isBareDraft(mk("d", by(source))), false, source);
  }
  assert.equal(isBareDraft(mk("d", { status: "rejected" })), false);
});

test("a draft of another branch's unmerged work is not told as this branch's", () => {
  const there = mk("dec_there", { title: "(on branch exp, not merged yet) dec_there" });
  assert.equal(awaitsPerson(there), false);
  assert.equal(isBareDraft(there), false);
  assert.equal(planHistoryFiles({ decisions: [there], bugs: [] }).size, 0);
});

test("a rule file says that a draft is one", () => {
  const text = [...planHistoryFiles({ decisions: [mk("dec_draft"), mk("dec_said", { status: "accepted", ...by("human_confirmed") }), mk("dec_plan", by("agent_recorded"))], bugs: [] }).values()].join("\n");
  assert.match(text, /- Draft, nobody confirmed it: do dec_draft\./);
  assert.match(text, /- Decided: do dec_said\./);
  assert.doesNotMatch(text, /dec_plan/, "somebody's proposal is not in force");
});

test("drafts of one change still count once, and a proposal of the same change is left alone", async () => {
  await inRepo(async ({ commit, store }) => {
    const one = commit("export const a = 2;\n", "feat: two"), two = commit("export const a = 3;\n", "feat: three");
    const save = (id: string, sha: string, source: string, date: string): void => {
      store.json.put("decisions", mk(id, { commit: sha, date, provenance: { source, confidence: 0.4, evidence: [`commit:${sha}`, `${PATCH_ID_PREFIX}${"b".repeat(40)}`] } as Decision["provenance"] }));
    };
    save("dec_1", one, "llm_draft", "2026-01-01T00:00:00.000Z");
    save("dec_2", two, "llm_draft", "2026-01-02T00:00:00.000Z");
    save("dec_plan", two, "agent_recorded", "2026-01-03T00:00:00.000Z");
    const told = store.told();
    assert.equal(told.find((d) => d.id === "dec_2")!.superseded_by, "dec_1");
    assert.deepEqual(told.filter((d) => d.status === "proposed").map((d) => d.id).sort(), ["dec_1", "dec_plan"]);
  });
});

test("a draft that is in force again after its replacement was undone is still a draft", async () => {
  await inRepo(async ({ git, commit, store }) => {
    const first = commit("export const a = 2;\n", "feat: two"), second = commit("export const a = 3;\n", "feat: three");
    git("revert", "--no-edit", second);
    const old = { status: "superseded" as const, superseded_by: "dec_new", valid_to: "2026-01-02T00:00:00.000Z" };
    store.json.put("decisions", mk("dec_old", { commit: first, ...old }));
    store.json.put("decisions", mk("dec_mine", { commit: first, ...old, ...by("human_confirmed") }));
    store.json.put("decisions", mk("dec_new", { commit: second }));
    const status = (id: string): string => store.told().find((d) => d.id === id)!.status;
    assert.equal(status("dec_new"), "superseded");
    assert.equal(status("dec_old"), "proposed");
    assert.equal(status("dec_mine"), "accepted");
  });
});

for (const [what, first, wanted] of [
  ["a person accepted", { status: "accepted", ...by("llm_draft+human_confirmed") }, "proposed"],
  ["saved as accepted before 2.5", { status: "accepted" }, "proposed"],
  ["still waiting", {}, "proposed"],
  ["the assistant recorded", { status: "accepted", ...by("agent_recorded") }, "accepted"],
] as [string, Partial<Decision>, string][]) {
  test(`the copy a cherry-picked change brings, of a decision ${what}, is ${wanted}`, async () => {
    await inRepo(async ({ root, git, commit, store }) => {
      git("checkout", "-qb", "feat");
      const there = commit("export const a = () => fetch('/x');\n", "feat: load a from the server because the constant went stale");
      await syncCommit(store, root, there, { localOnly: true, from: { branch: "feat" } });
      const of = (sha: string): Decision => store.json.loadAll("decisions").find((d) => !!d.commit && sha.startsWith(d.commit))!;
      const drafted = of(there);
      store.json.put("decisions", { ...drafted, title: "kept word for word", ...first, provenance: { ...drafted.provenance, source: first.provenance?.source ?? drafted.provenance.source } });
      git("checkout", "-q", "main");
      git("commit", "-q", "--allow-empty", "-m", "chore: move main on");
      git("cherry-pick", there);
      const here = git("rev-parse", "HEAD");
      await syncCommit(store, root, here, { localOnly: true, from: { branch: "main" } });
      assert.notEqual(of(here).id, drafted.id);
      assert.equal(of(here).title, "kept word for word", "it is the copy");
      assert.equal(of(here).status, wanted);
      assert.equal(of(there).status, first.status ?? "proposed", "the first one stays as it was");
    });
  });
}
