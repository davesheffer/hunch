/** Who in a team may sign: the `approvers` list of the project's settings. */
import { cleanupDir, isolatedCliEnv, sharedPersonEnv, tempDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
Object.assign(process.env, sharedPersonEnv());
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mkConstraint } from "./helpers.js";
import { makeTeam } from "./team-fixture.js";
import { DecisionSchema, type Constraint, type Decision } from "../src/core/types.js";
import { hunchPaths } from "../src/core/paths.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { approversIn, mayApprove, signedOffBy, whoApproves } from "../src/core/approvers.js";
import { askLine, loadSignoff } from "../src/core/signoff.js";
import { refusedLifecycleCommand } from "../src/core/lifecycleShellGuard.js";
import { buildServer } from "../src/mcp/server.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { openSignoff, pendingSignoffs, undoSignoff } from "../src/integrations/signoffSession.js";

const DANA = "dana@example.com", LIOR = "lior@example.com", KIM = "kim@example.com";
const env = isolatedCliEnv({ HUNCH_PRIVATE_DIR: "", HUNCH_EMBEDDINGS: "off", HUNCH_DAEMON: "0", HUNCH_NO_UPDATE_CHECK: "1", NO_COLOR: "1" });
for (const k of ["GIT_AUTHOR_EMAIL", "GIT_AUTHOR_NAME", "GIT_COMMITTER_EMAIL", "GIT_COMMITTER_NAME"]) { delete env[k]; delete process.env[k]; }

const draft = (id: string, over: Partial<Constraint> = {}): Constraint => mkConstraint({
  id, statement: `never import ${id}`, severity: "blocking", scope: ["src/**"], status: "draft",
  forbids: { deps: [id], symbols: [], patterns: [] }, provenance: { source: "agent_recorded", confidence: 0.75, evidence: [] }, ...over,
});
const SIGNED = { status: "active" as const, provenance: { source: "human_confirmed", confidence: 1, evidence: [] } };
const dec = (id: string, over: Partial<Decision> = {}): Decision =>
  DecisionSchema.parse({ id, title: `use ${id}`, decision: "it is simple", status: "accepted", date: "2026-12-01T00:00:00Z", provenance: { source: "agent_recorded", confidence: 0.75, evidence: [] }, ...over });

interface Repo {
  root: string; git: (...a: string[]) => string; as: (email: string) => void; approvers: (list: unknown) => void;
  hunch: (...a: string[]) => { status: number | null; out: string }; con: (id: string) => Constraint; edit: (id: string, over: Partial<Constraint>) => void; commit: (m: string) => void;
}
function repo(t: TestContext, list: unknown, records: Constraint[] = [draft("con_a1")], decisions: Decision[] = []): Repo {
  const root = tempDir("hunch-approvers-");
  t.after(() => cleanupDir(root));
  const git = (...a: string[]): string => execFileSync("git", a, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q", "-b", "main"); git("config", "user.name", "Somebody"); git("config", "commit.gpgsign", "false");
  mkdirSync(join(root, ".hunch")); mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src", "a.ts"), "export const a = 1;\n");
  writeFileSync(join(root, ".gitignore"), ".hunch/local.json\n.hunch/*.db*\n.hunch/*.sqlite*\n.hunch-cache/\n");
  writeFileSync(join(root, ".hunch", "local.json"), "{\"autoCommit\":false}\n");
  const as = (email: string): void => { if (email) git("config", "user.email", email); else git("config", "--unset-all", "user.email"); };
  const approvers = (value: unknown): void => writeFileSync(join(root, ".hunch", "config.json"), `${JSON.stringify({ firmness: "advisory", index: "local", ...(value === undefined ? {} : { approvers: value }) }, null, 2)}\n`);
  as(DANA); approvers(list);
  const store = new HunchStore(hunchPaths(root));
  for (const c of records) store.json.put("constraints", c);
  for (const d of decisions) store.json.put("decisions", d);
  store.close();
  const commit = (m: string): void => { git("add", "-A"); git("commit", "-qm", m); };
  commit("start");
  return {
    root, git, as, approvers, commit,
    hunch: (...a) => { const r = spawnSync(process.execPath, hunchCliArgs(...a), { cwd: root, env, encoding: "utf8", input: "", timeout: 120_000 }); return { status: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}` }; },
    con: (id) => JSON.parse(readFileSync(join(root, ".hunch", "constraints", `${id}.json`), "utf8")) as Constraint,
    edit: (id, over) => { const f = join(root, ".hunch", "constraints", `${id}.json`); writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, "utf8")), ...over }, null, 2)); },
  };
}
const withStore = <T>(root: string, fn: (s: HunchStore) => T): T => { const s = new HunchStore(hunchPaths(root)); try { return fn(s); } finally { s.close(); } };
function says(root: string, prompt: string, said: string): string {
  const transcript = join(root, "..", `${root.split(/[\\/]/).pop()}-transcript.jsonl`);
  writeFileSync(transcript, `${JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: said }] } })}\n`);
  try {
    const r = spawnSync(process.execPath, hunchCliArgs("hook"), { cwd: root, env, encoding: "utf8", input: JSON.stringify({ session_id: "s1", cwd: root, transcript_path: transcript, hook_event_name: "UserPromptSubmit", prompt }) });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  } finally { rmSync(transcript, { force: true }); }
}

test("the list: addresses, whole companies, and what is not a list", () => {
  assert.equal(approversIn(null), null);
  assert.equal(approversIn("{\"firmness\":\"advisory\"}"), null);
  const two = approversIn(JSON.stringify({ approvers: [" Dana@Example.com ", "*@corp.example"] }))!;
  assert.equal(two.problem, undefined);
  assert.ok(mayApprove(two, DANA) && mayApprove(two, "DANA@example.COM") && mayApprove(two, "any.one@corp.example"));
  assert.ok(!mayApprove(two, KIM) && !mayApprove(two, "") && !mayApprove(two, "x@evilcorp.example") && !mayApprove(two, "x@corp.example.net"));
  assert.ok(mayApprove(null, "") && mayApprove(null, KIM), "no list: everybody");
  assert.equal(whoApproves(two), "dana@example.com or anyone at corp.example");
  assert.ok(mayApprove(approversIn(JSON.stringify({ approvers: ["123+dana@users.noreply.github.com"] })), "123+dana@users.noreply.github.com"));
  // Whatever can't be read lets nobody in.
  for (const bad of ["[]", "\"dana@example.com\"", "null", "{}", "[5]", "[\"dana\"]", "[\"*\"]", "[\"*@*\"]"]) {
    const list = approversIn(`{"approvers":${bad}}`)!;
    assert.ok(list.problem, bad);
    assert.ok(!mayApprove(list, DANA) && !mayApprove(list, "") && !mayApprove(list, "*"), bad);
  }
  const partly = approversIn(`{"approvers":["dana@example.com",5]}`)!;
  assert.ok(partly.problem && mayApprove(partly, DANA) && !mayApprove(partly, LIOR));
  assert.ok(approversIn(`{"Approver":["dana@example.com"]}`)?.problem, "a misspelled key is no open door");
  assert.ok(approversIn(`{"approvers":["dana@example.com"`)?.problem, "nor is a file cut off");
  assert.equal(approversIn(`{"firmness":`), null, "a broken file that names no approvers is what it was before");
});

test("no list: signing leaves the record as it always did", (t) => {
  const r = repo(t, undefined);
  r.as(KIM);
  const done = r.hunch("review", "--confirm", "con_a1", "--severity", "blocking");
  assert.equal(done.status, 0, done.out);
  assert.doesNotMatch(done.out, /approver|sign for this project/i);
  const c = r.con("con_a1");
  assert.equal(c.provenance.source, "human_confirmed");
  assert.deepEqual(c.provenance.evidence, []);
});

test("on the list: signed, and the record says by whom", (t) => {
  const r = repo(t, [DANA, LIOR]);
  const done = r.hunch("review", "--confirm", "con_a1", "--severity", "blocking");
  assert.equal(done.status, 0, done.out);
  assert.equal(signedOffBy(r.con("con_a1"))?.email, DANA);
  assert.match(r.hunch("why", "con_a1").out, /signed off by: dana@example\.com/);
  // Another person's sign-off takes the place of the first; taking it back leaves no name.
  r.as("LIOR@example.com");
  assert.equal(r.hunch("review", "--confirm", "con_a1").status, 0);
  assert.equal(signedOffBy(r.con("con_a1"))?.email, LIOR);
  assert.equal(r.con("con_a1").provenance.evidence.length, 1);
  assert.equal(r.hunch("review", "--unconfirm", "con_a1").status, 0);
  assert.equal(signedOffBy(r.con("con_a1")), null);
});

test("not on the list: one sentence, and every person-only command leaves things as they were", (t) => {
  const r = repo(t, [DANA, LIOR], [draft("con_a1"), draft("con_b2", SIGNED)], [dec("dec_a1", { status: "proposed" })]);
  r.as(KIM);
  const before = r.git("status", "--porcelain");
  for (const args of [
    ["review", "--confirm", "con_a1"], ["review", "--unconfirm", "con_b2"], ["review", "--accept", "dec_a1"], ["review", "--reject", "dec_a1"],
    ["edit", "con_b2", "--text", "something else"], ["remove", "con_b2"],
    ["replace", "con_b2", "--with", "con_a1", "--reason", "x"], ["signoff", "--approvers", KIM], ["signoff", "--approvers", "none"],
  ]) {
    const no = r.hunch(...args);
    assert.equal(no.status, 4, `${args.join(" ")}\n${no.out}`);
    assert.match(no.out, /dana@example\.com or lior@example\.com sign for this project, and Git here says kim@example\.com/, args.join(" "));
    assert.equal(no.out.trim().split("\n").length, 1, no.out);
  }
  assert.equal(r.git("status", "--porcelain"), before);
  // A new rule is kept, as a draft.
  const kept = r.hunch("record-constraint", "never import lodash", "--scope", "src/**", "--severity", "blocking", "--rationale", "r");
  assert.equal(kept.status, 0, kept.out);
  assert.match(kept.out, /draft/);
  const rules = JSON.parse(r.hunch("rules", "--json").out) as Constraint[];
  assert.equal(rules.find((c) => c.statement === "never import lodash")?.status, "draft");
});

test("what waits for somebody else is not in this person's queue", (t) => {
  const r = repo(t, [DANA], [draft("con_a1")]);
  assert.match(r.hunch("signoff", "--list").out, /1 waiting for you/);
  assert.match(r.hunch().out, /1 rule to sign/);
  r.as(KIM);
  const list = r.hunch("signoff", "--list").out;
  assert.match(list, /Nothing needs your sign-off\./);
  assert.match(list, /1 waits for dana@example\.com/);
  assert.doesNotMatch(r.hunch().out, /to sign/);
  assert.doesNotMatch(r.hunch("sync").out, /to sign/);
});

test("in conversation: the answer of somebody who isn't on the list writes nothing", (t) => {
  const r = repo(t, [DANA]);
  // Asked while Dana was here, answered as Kim.
  withStore(r.root, (s) => assert.ok(openSignoff(s, r.root, { id: "con_a1" }).ok));
  const ask = askLine("con_a1", loadSignoff(r.root).open.con_a1!.hash);
  r.as(KIM);
  const no = says(r.root, "apply as blocking", ask);
  assert.match(no, /not recorded\. dana@example\.com signs for this project, and Git here says kim@example\.com/i);
  assert.equal(r.con("con_a1").status, "draft");
  withStore(r.root, (s) => {
    const refused = openSignoff(s, r.root, { id: "con_a1" });
    assert.ok(!refused.ok && /dana@example\.com signs/.test(refused.reason));
    assert.equal(pendingSignoffs(s).needed.length, 0);
    assert.equal(pendingSignoffs(s).elsewhere?.items.length, 1);
  });
  r.as(DANA);
  const yes = says(r.root, "apply as blocking", ask);
  assert.match(yes, /applied as blocking/);
  assert.equal(signedOffBy(r.con("con_a1"))?.email, DANA);
  r.as(KIM);
  withStore(r.root, (s) => assert.ok(!undoSignoff(s, r.root).ok));
  assert.equal(r.con("con_a1").status, "active");
  r.as(DANA);
  withStore(r.root, (s) => assert.ok(undoSignoff(s, r.root).ok));
  assert.equal(r.con("con_a1").status, "draft");
  assert.equal(signedOffBy(r.con("con_a1")), null);
});

test("the list itself: anyone makes the first, then only those on it change or end it", (t) => {
  const r = repo(t, undefined);
  r.as(KIM);
  assert.match(r.hunch("signoff", "--approvers").out, /Everybody can sign/);
  const made = r.hunch("signoff", "--approvers", `${DANA}, ${LIOR}`);
  assert.equal(made.status, 0, made.out);
  assert.match(made.out, /You are not on it/);
  const config = JSON.parse(readFileSync(join(r.root, ".hunch", "config.json"), "utf8")) as Record<string, unknown>;
  assert.deepEqual(config, { firmness: "advisory", index: "local", approvers: [DANA, LIOR] });
  assert.match(r.hunch("signoff", "--approvers").out, /dana@example\.com[\s\S]*lior@example\.com/);
  assert.equal(r.hunch("signoff", "--approvers", KIM).status, 4);
  r.as(DANA);
  assert.equal(r.hunch("signoff", "--approvers", "dana").status, 1, "not an address");
  assert.equal(r.hunch("signoff", "--approvers", `${DANA},*@corp.example`).status, 0);
  assert.equal(r.hunch("signoff", "--approvers", "none").status, 0);
  assert.equal("approvers" in (JSON.parse(readFileSync(join(r.root, ".hunch", "config.json"), "utf8")) as object), false);
  // Without a person nobody makes one.
  const bare = spawnSync(process.execPath, hunchCliArgs("signoff", "--approvers", DANA), { cwd: r.root, env: { ...env, HUNCH_PERSON_TOKEN: "" }, encoding: "utf8", input: "" });
  assert.equal(bare.status, 4, bare.stderr);
});

test("a damaged list: nobody may sign, and hunch and hunch sync say so", (t) => {
  const r = repo(t, "dana@example.com");
  assert.equal(r.hunch("review", "--confirm", "con_a1").status, 4);
  for (const args of [[], ["sync"]]) assert.match(r.hunch(...args).out, /approvers/, args.join());
  assert.equal(r.con("con_a1").status, "draft");
  // An edit goes on whatever the list looks like.
  writeFileSync(join(r.root, ".hunch", "config.json"), "{\"approvers\": [\"dana@");
  const edit = spawnSync(process.execPath, hunchCliArgs("hook"), { cwd: r.root, env, encoding: "utf8", input: JSON.stringify({ session_id: "s", cwd: r.root, hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: join(r.root, "src/a.ts"), old_string: "1", new_string: "2" } }) });
  assert.equal(edit.status, 0);
  assert.doesNotMatch(edit.stdout, /"deny"/);
  const no = r.hunch("signoff", "--approvers", KIM);
  assert.notEqual(no.status, 0);
  assert.equal(readFileSync(join(r.root, ".hunch", "config.json"), "utf8"), "{\"approvers\": [\"dana@", "never written over");
});

test("shared memory in a repository of its own follows the list of the project", (t) => {
  const team = makeTeam(["Dana", "Kim"]);
  t.after(() => cleanupDir(team.base));
  const run = (i: number, ...a: string[]) => { const m = team.members[i]!; const r = spawnSync(process.execPath, hunchCliArgs(...a), { cwd: m.root, env: { ...m.env, ...sharedPersonEnv(), HUNCH_NO_UPDATE_CHECK: "1" }, encoding: "utf8", input: "" }); return { status: r.status, out: `${r.stdout}${r.stderr}` }; };
  const [dana, kim] = team.members as [typeof team.members[0], typeof team.members[0]];
  const git = (m: typeof dana, ...a: string[]) => execFileSync("git", a, { cwd: m!.root, env: m!.env, encoding: "utf8" });
  assert.equal(run(0, "signoff", "--approvers", "dana@team.test").status, 0);
  git(dana, "add", ".hunch/config.json"); git(dana, "commit", "-qm", "who signs"); git(dana, "push", "-q", "origin", "HEAD:main"); git(kim, "pull", "-q", "origin", "main");
  const made = run(1, "record-constraint", "never import moment", "--scope", "src/**", "--severity", "blocking", "--rationale", "r");
  assert.equal(made.status, 0, made.out);
  const id = /con_[0-9a-f]+/.exec(made.out)![0];
  assert.match(made.out, /dana@team\.test/);
  assert.equal(run(1, "review", "--confirm", id).status, 4);
  const signed = run(0, "review", "--confirm", id);
  assert.equal(signed.status, 0, signed.out);
  assert.match(run(1, "why", id).out, /signed off by: dana@team\.test/);
  // What Kim keeps to themself is theirs to sign; shared, it waits for Dana.
  assert.equal(run(1, "work", "private").status, 0);
  const own = run(1, "record-constraint", "never import axios", "--scope", "src/**", "--severity", "blocking", "--rationale", "r");
  assert.doesNotMatch(own.out, /dana@team\.test/);
  const mine = /con_[0-9a-f]+/.exec(own.out)![0];
  const state = () => (JSON.parse(run(1, "rules", "--json").out.replace(/^[^[]*/, "")) as Constraint[]).find((c) => c.id === mine);
  assert.equal(state()?.status, "active", own.out);
  assert.equal(run(1, "work", "shared").status, 0);
  const shared = run(1, "work", "share", mine);
  assert.equal(shared.status, 0, shared.out);
  assert.match(shared.out, /dana@team\.test/);
  assert.equal(state()?.status, "draft");
});

test("CI: a rule signed, changed or dropped by somebody who isn't on the base's list fails the check", (t) => {
  const r = repo(t, [DANA], [draft("con_a1"), draft("con_b2", SIGNED), draft("con_c3", { ...SIGNED, severity: "warning" }), draft("con_d4", SIGNED)]);
  const check = () => r.hunch("check", "--base", "main", "--strict", "--public-only");
  const on = (name: string, work: () => void): ReturnType<typeof check> => {
    r.git("checkout", "-q", "main"); r.as(DANA); r.git("checkout", "-q", "-b", name); work(); r.commit(name);
    return check();
  };
  // Dana's own work passes, a record touched without a change of meaning too.
  const fine = on("dana", () => { assert.equal(r.hunch("review", "--confirm", "con_a1").status, 0); assert.equal(r.hunch("remove", "con_b2").status, 0); r.edit("con_d4", { rationale: "clearer" }); });
  assert.equal(fine.status, 0, fine.out);
  assert.doesNotMatch(fine.out, /not signed off/i);
  // Kim takes the list off locally and signs.
  const signed = on("kim-signs", () => { r.as(KIM); r.edit("con_a1", { ...SIGNED, provenance: { ...SIGNED.provenance, evidence: [`signed-off-by: ${KIM} 2026-12-27T00:00:00.000Z`] } } as never); });
  assert.equal(signed.status, 1, signed.out);
  assert.match(signed.out, /con_a1/);
  assert.match(signed.out, /kim@example\.com, who isn't on the list/);
  assert.match(signed.out, /dana@example\.com/);
  const nobody = on("by-hand", () => { r.edit("con_b2", { statement: "import con_b2 freely" }); });
  assert.equal(nobody.status, 1, nobody.out);
  assert.match(nobody.out, /names nobody/);
  const gone = on("gone", () => { r.as(KIM); rmSync(join(r.root, ".hunch/constraints/con_b2.json")); });
  assert.equal(gone.status, 1, gone.out);
  const goneByDana = on("gone-dana", () => { rmSync(join(r.root, ".hunch/constraints/con_b2.json")); });
  assert.equal(goneByDana.status, 0, goneByDana.out);
  // A rule that only reminds is worth a look, and stops nothing.
  const mild = on("mild", () => { r.edit("con_c3", { statement: "import con_c3 freely" }); });
  assert.equal(mild.status, 0, mild.out);
  assert.match(mild.out, /con_c3/);
  // A new draft needs nobody.
  const added = on("draft", () => { r.as(KIM); withStore(r.root, (s) => s.json.put("constraints", draft("con_e5"))); });
  assert.equal(added.status, 0, added.out);
  const brought = on("new-signed", () => { r.as(KIM); withStore(r.root, (s) => s.json.put("constraints", draft("con_f6", SIGNED))); });
  assert.equal(brought.status, 1, brought.out);
  // The pull request comment and SARIF say it too.
  const comment = join(r.root, "comment.md");
  r.hunch("check", "--base", "main", "--strict", "--public-only", "--comment", comment);
  assert.match(readFileSync(comment, "utf8"), /con_f6/);
  rmSync(comment);
  assert.match(r.hunch("check", "--base", "main", "--public-only", "--format", "sarif").out, /con_f6[\s\S]*signed/);
  assert.match(r.hunch("check", "--base", "main", "--public-only", "--format", "markdown").out, /con_f6/);
});

test("CI: turning a blocking policy on or off takes somebody on the list, with --base and with --commit", (t) => {
  const r = repo(t, [DANA]), file = join(r.root, ".hunch", "policies", "pol_a1a1a1a1a1.json");
  const policy = JSON.parse(readFileSync(new URL("../.hunch/policies/pol_443e11b271.json", import.meta.url), "utf8")) as Record<string, unknown>;
  const put = (state: string): void => { mkdirSync(join(file, ".."), { recursive: true }); writeFileSync(file, JSON.stringify({ ...policy, id: "pol_a1a1a1a1a1", state })); };
  const on = (name: string, who: string, state: string): string[] => {
    r.git("checkout", "-q", "main"); r.git("checkout", "-q", "-b", name); r.as(who); put(state); r.commit(name);
    return [["--base", "main"], ["--commit", "HEAD"]].map((from) => r.hunch("check", ...from, "--strict", "--public-only").out);
  };
  for (const out of on("kim-on", KIM, "active_blocking")) assert.match(out, /kim@example\.com, who isn't on the list, turns a policy on/);
  for (const out of on("dana-on", DANA, "active_blocking")) assert.doesNotMatch(out, /on the list|signed that off/);
  for (const out of on("kim-draft", KIM, "draft")) assert.doesNotMatch(out, /on the list|signed that off/);
  r.git("checkout", "-q", "main"); r.git("merge", "-q", "--no-edit", "dana-on");
  for (const out of on("kim-off", KIM, "retired")) assert.match(out, /kim@example\.com, who isn't on the list, changes or ends an active policy/);
});

test("CI: only somebody on the base's list may change the list", (t) => {
  const r = repo(t, [DANA], []);
  const on = (name: string, who: string, work: () => void) => { r.git("checkout", "-q", "main"); r.git("checkout", "-q", "-b", name); r.as(who); work(); r.commit(name); return r.hunch("check", "--base", "main", "--strict", "--public-only"); };
  const kim = on("kim", KIM, () => r.approvers([DANA, KIM]));
  assert.equal(kim.status, 1, kim.out);
  assert.match(kim.out, /who may sign/);
  assert.match(kim.out, /kim@example\.com, who isn't on the list/);
  assert.equal(on("kim-ends", KIM, () => r.approvers(undefined)).status, 1);
  const dana = on("dana", DANA, () => r.approvers([DANA, LIOR]));
  assert.equal(dana.status, 0, dana.out);
  // Another setting in the same file is nobody's business here, also beside Dana's change.
  const other = on("other", DANA, () => { r.approvers([DANA, LIOR]); r.commit("list"); r.as(KIM); writeFileSync(join(r.root, ".hunch", "config.json"), JSON.stringify({ firmness: "strict", index: "local", approvers: [DANA, LIOR] })); });
  assert.equal(other.status, 0, other.out);
  // No list on the base: nothing to compare with.
  r.git("checkout", "-q", "main"); r.as(DANA); r.approvers(undefined); r.commit("no list");
  assert.equal(on("first", KIM, () => r.approvers([KIM])).status, 0);
});

test("records from before the list stay what they are", (t) => {
  const r = repo(t, [DANA], [draft("con_b2", SIGNED)], [dec("dec_a1", { provenance: { source: "human_confirmed", confidence: 1, evidence: ["src/a.ts"] } })]);
  r.as(KIM);
  assert.equal(signedOffBy(r.con("con_b2")), null);
  assert.equal(r.hunch("signoff", "--list").out.includes("con_b2"), false, "a signature given earlier still counts");
  assert.match(r.hunch("rules").out, /con_b2/);
  assert.equal(r.hunch("check", "--base", "main", "--strict", "--public-only").status, 0);
});

test("an assistant: its client's form signs for an approver only, and it can't change the list", async (t) => {
  assert.ok(refusedLifecycleCommand("hunch signoff --approvers kim@example.com"));
  assert.ok(refusedLifecycleCommand("hunch signoff --approvers=none"));
  assert.equal(refusedLifecycleCommand("hunch signoff --approvers"), null, "looking is free");
  assert.equal(refusedLifecycleCommand("hunch signoff --list"), null);

  const r = repo(t, [DANA], [draft("con_a1")]);
  const server = buildServer(r.root), client = new Client({ name: "t", version: "0" }, { capabilities: { elicitation: {} } });
  let asked = 0;
  client.setRequestHandler(ElicitRequestSchema, async () => { asked++; return { action: "accept", content: { confirm: true } }; });
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverT), client.connect(clientT)]);
  try {
    const call = async (name: string, args: Record<string, unknown>): Promise<string> => ((await client.callTool({ name, arguments: args })).content as Array<{ text?: string }>).map((c) => c.text ?? "").join("\n");
    const save = async (topic: string): Promise<Decision> => {
      const token = /capture_token:"([^"]+)"/.exec(await call("hunch_capture_decision", { topic }))![1]!;
      const said = await call("hunch_record_decision", { decision: { title: `about ${topic}`, topic, decision: "yes" }, capture_token: token });
      return withStore(r.root, (s) => s.recs("decisions").find((d) => d.topic === topic)) ?? assert.fail(said);
    };
    r.as(KIM);
    const kims = await save("one");
    assert.equal(asked, 0);
    assert.equal(kims.provenance.source, "agent_recorded");
    assert.match(await call("hunch_signoff", { action: "list" }), /1 more for dana@example\.com to sign/);
    assert.match(await call("hunch_signoff", { action: "show", id: "con_a1" }), /dana@example\.com signs for this project/);
    r.as(DANA);
    const danas = await save("two");
    assert.equal(asked, 1);
    assert.equal(danas.provenance.source, "human_confirmed");
    assert.equal(signedOffBy(danas)?.email, DANA);
    assert.equal(signedOffBy(kims), null);
  } finally { await client.close(); await server.close(); }
});
