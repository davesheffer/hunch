import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { tempStore, prov, tsxLoaderUrl } from "./helpers.js";
import { cleanupDir, writeLocalPointer } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { computeDrift } from "../src/core/drift.js";
import { hunchPaths } from "../src/core/paths.js";
import { HunchStore } from "../src/store/hunchStore.js";

const DEC = (over: Record<string, unknown> = {}) => ({
  id: "dec_x", title: "t", status: "accepted", context: "", decision: "",
  consequences: [], alternatives_rejected: [], rejected_tripwires: [],
  related_components: [], related_files: [], supersedes: null, superseded_by: null,
  caused_by_bug: null, commit: null, valid_from: "2026-01-01T00:00:00Z", valid_to: null,
  retired: { symbols: [], deps: [] }, provenance: prov(0.9), date: "2026-01-01T00:00:00Z",
  ...over,
});

test("drift dead-ref: in-force decision referencing a missing file is flagged (existing file is not)", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src", "real.ts"), "export const x = 1;\n");
  store.json.put("decisions", DEC({ id: "dec_live", related_files: ["src/real.ts", "src/ghost.ts", "src/**"] }) as never);

  const dead = computeDrift(store, root).findings.filter((f) => f.kind === "dead-ref");
  assert.equal(dead.length, 1, "only the missing non-glob file is flagged");
  assert.equal(dead[0]!.id, "dec_live");
  assert.match(dead[0]!.detail, /ghost\.ts/);
});

test("drift: a missing file is named on the finding; recordsOnly reads no docs, wiki or commits", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  store.json.put("decisions", DEC({ id: "dec_live", commit: "abcdef1234", related_files: ["src/ghost.ts"] }) as never);
  writeFileSync(join(root, "PLAN.md"), "Status: proposed. See src/ghost.ts\n<!-- hunch:topic t dec_nope -->\n");
  const all = computeDrift(store, root, { commitResolvable: () => false }).findings;
  assert.equal(all.find((f) => f.kind === "dead-ref")?.path, "src/ghost.ts");
  assert.ok(all.some((f) => f.kind === "commit-unresolvable"));
  assert.ok(all.some((f) => f.kind === "doc-anchor-dangling"));
  const records = computeDrift(store, root, { commitResolvable: () => false, recordsOnly: true }).findings;
  assert.deepEqual(records.map((f) => f.kind), ["dead-ref"]);
});

test("drift dead-ref: a SUPERSEDED decision's missing file is history, not drift (skipped)", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  store.json.put("decisions", DEC({ id: "dec_old", status: "superseded", superseded_by: "dec_new", related_files: ["src/ghost.ts"] }) as never);
  assert.equal(computeDrift(store, root).findings.filter((f) => f.kind === "dead-ref").length, 0);
});

test("drift dead-ref: private overlay decisions can cite portable private:<path> docs", (t) => {
  const { store: initial, root, cleanup } = tempStore();
  t.after(cleanup);
  initial.close();
  const overlay = join(root, "private-memory");
  mkdirSync(join(overlay, ".hunch"), { recursive: true });
  execFileSync("git", ["init", "-q", overlay]);
  mkdirSync(join(overlay, "docs"), { recursive: true });
  writeFileSync(join(overlay, "docs", "runbooks.md"), "# Private runbooks\n");
  mkdirSync(join(root, ".hunch"), { recursive: true });
  execFileSync("git", ["init", "-q", root]);
  writeLocalPointer(root, { privateDir: join(overlay, ".hunch") });
  const store = new HunchStore(hunchPaths(root));
  t.after(() => store.close());
  store.putPrivate("decisions", DEC({ id: "dec_private_doc", related_files: ["private:docs/runbooks.md"] }) as never);
  assert.equal(computeDrift(store, root).findings.filter((f) => f.kind === "dead-ref").length, 0);
  const finding = (id: string, file: string) => ({ id, title: id, observation: "seen", affected_files: [file], affected_symbols: [], evidence: ["fixture"], observed_at: "2026-01-01T00:00:00Z", provenance: prov(0.9) });
  store.putPrivate("findings", finding("fnd_there", "private:docs/runbooks.md") as never);
  store.putPrivate("findings", finding("fnd_gone", "private:docs/gone.md") as never);
  const stale = computeDrift(store, root).findings.filter((f) => f.kind === "finding-stale").map((f) => f.id);
  assert.deepEqual(stale, ["fnd_gone"], "a finding's private: path is looked up in the overlay too");
});

test("drift dead-ref: public decisions cannot cite private overlay paths", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  store.json.put("decisions", DEC({ id: "dec_public_private_ref", related_files: ["private:docs/runbooks.md"] }) as never);
  assert.equal(computeDrift(store, root).findings.filter((f) => f.kind === "dead-ref").length, 1);
});

test("drift supersede: a dangling/incomplete supersede is flagged; a clean one is not", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  // A supersedes B, but B is still in force (the private-supersede bug shape).
  store.json.put("decisions", DEC({ id: "dec_b", status: "accepted" }) as never);
  store.json.put("decisions", DEC({ id: "dec_a", supersedes: "dec_b" }) as never);
  // C supersedes a missing record.
  store.json.put("decisions", DEC({ id: "dec_c", supersedes: "dec_ghost" }) as never);
  // D supersedes E, properly closed → no finding.
  store.json.put("decisions", DEC({ id: "dec_e", status: "superseded", superseded_by: "dec_d" }) as never);
  store.json.put("decisions", DEC({ id: "dec_d", supersedes: "dec_e" }) as never);

  const sup = computeDrift(store, root).findings.filter((f) => f.kind === "supersede");
  const ids = sup.map((f) => f.id).sort();
  assert.deepEqual(ids, ["dec_a", "dec_c"], "only the in-force-target and missing-target supersedes flag");
  assert.match(sup.find((f) => f.id === "dec_a")!.detail, /still in force/);
  assert.match(sup.find((f) => f.id === "dec_c")!.detail, /does not exist/);
});

test("drift doc-stale: a 'proposed' doc that references shipped code is flagged; a clean doc is not", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src", "real.ts"), "export const x = 1;\n");
  mkdirSync(join(root, "docs"), { recursive: true });
  writeFileSync(join(root, "docs", "stale.md"), "# Thing\n> Status: **proposed** (not yet implemented)\n\nSee src/real.ts for the impl.\n");
  writeFileSync(join(root, "docs", "fine.md"), "# Other\nShipped and stable. See src/real.ts.\n");

  const stale = computeDrift(store, root).findings.filter((f) => f.kind === "doc-stale");
  assert.equal(stale.length, 1, "only the proposed-but-references-shipped-code doc flags");
  assert.equal(stale[0]!.id, "docs/stale.md");
});

test("drift: a healthy graph + repo yields no findings", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src", "real.ts"), "export const x = 1;\n");
  store.json.put("decisions", DEC({ id: "dec_ok", related_files: ["src/real.ts"] }) as never);
  assert.equal(computeDrift(store, root).findings.length, 0);
});

test("drift anchor-stale: a file anchored to a superseded decision (topic has a current successor) flags; carried-forward does not", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  mkdirSync(join(root, "docs"), { recursive: true });
  writeFileSync(join(root, "docs", "api.md"), "# API\nUse REST.\n");
  writeFileSync(join(root, "docs", "carried.md"), "# API v2\nUse GraphQL.\n");
  store.json.put("decisions", DEC({ id: "dec_rest", topic: "api-format", status: "superseded", superseded_by: "dec_gql", related_files: ["docs/api.md", "docs/carried.md"] }) as never);
  store.json.put("decisions", DEC({ id: "dec_gql", topic: "api-format", title: "Use GraphQL", related_files: ["docs/carried.md"] }) as never);
  const anchor = computeDrift(store, root).findings.filter((f) => f.kind === "anchor-stale");
  assert.equal(anchor.length, 1, "only the doc the current decision does NOT carry forward flags");
  assert.equal(anchor[0]!.id, "dec_rest");
  assert.match(anchor[0]!.detail, /docs\/api\.md/);
  assert.match(anchor[0]!.detail, /dec_gql/);
});

test("drift anchor-stale: a file still governed by another LIVE decision is not flagged (orphan-only)", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  mkdirSync(join(root, "docs"), { recursive: true });
  writeFileSync(join(root, "docs", "shared.md"), "shared\n");
  store.json.put("decisions", DEC({ id: "dec_rest", topic: "api-format", status: "superseded", superseded_by: "dec_gql", related_files: ["docs/shared.md"] }) as never);
  store.json.put("decisions", DEC({ id: "dec_gql", topic: "api-format", related_files: [] }) as never);
  store.json.put("decisions", DEC({ id: "dec_other", topic: "docs-policy", related_files: ["docs/shared.md"] }) as never);
  assert.equal(computeDrift(store, root).findings.filter((f) => f.kind === "anchor-stale").length, 0);
});

test("drift anchor-stale: a live decision claiming a DIRECTORY governs the files beneath it", (t) => {
  // Regression: liveFiles was an exact-string Set, so a live decision listing
  // "vscode-extension/" did not suppress anchor-stale for
  // "vscode-extension/src/hunchData.ts". It only showed up on a public-only store —
  // an overlay decision claiming the same file by exact path masked it locally.
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  mkdirSync(join(root, "ext", "src"), { recursive: true });
  writeFileSync(join(root, "ext", "src", "data.ts"), "export const x = 1;\n");
  store.json.put("decisions", DEC({ id: "dec_old", topic: "ui", status: "superseded", superseded_by: "dec_new", related_files: ["ext/src/data.ts"] }) as never);
  store.json.put("decisions", DEC({ id: "dec_new", topic: "ui", title: "New UI", related_files: ["ext/"] }) as never);
  assert.equal(
    computeDrift(store, root).findings.filter((f) => f.kind === "anchor-stale").length,
    0,
    "a directory-scoped live decision covers files under it",
  );
});

test("drift anchor-stale: a directory entry does NOT govern a sibling path that merely shares its prefix", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  mkdirSync(join(root, "ext-tools"), { recursive: true });
  writeFileSync(join(root, "ext-tools", "data.ts"), "export const x = 1;\n");
  store.json.put("decisions", DEC({ id: "dec_old", topic: "ui", status: "superseded", superseded_by: "dec_new", related_files: ["ext-tools/data.ts"] }) as never);
  store.json.put("decisions", DEC({ id: "dec_new", topic: "ui", title: "New UI", related_files: ["ext/"] }) as never);
  assert.equal(
    computeDrift(store, root).findings.filter((f) => f.kind === "anchor-stale").length,
    1,
    "'ext/' must not swallow 'ext-tools/...' — the trailing slash is what makes the prefix safe",
  );
});

test("drift anchor-stale: un-anchored (topic null) superseded decision is not flagged (no semantic firing)", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  mkdirSync(join(root, "docs"), { recursive: true });
  writeFileSync(join(root, "docs", "x.md"), "x\n");
  store.json.put("decisions", DEC({ id: "dec_old", topic: null, status: "superseded", superseded_by: "dec_new", related_files: ["docs/x.md"] }) as never);
  store.json.put("decisions", DEC({ id: "dec_new", topic: null, related_files: [] }) as never);
  assert.equal(computeDrift(store, root).findings.filter((f) => f.kind === "anchor-stale").length, 0);
});

test("drift commit-unresolvable: flagged when the commit does not resolve; a real one is not", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  store.json.put("decisions", DEC({ id: "dec_real", commit: "abc1234" }) as never);
  store.json.put("decisions", DEC({ id: "dec_ghost", commit: "deadbeef00" }) as never);
  store.json.put("decisions", DEC({ id: "dec_ghost_superseded", commit: "deadbeef00", status: "superseded", superseded_by: "dec_real" }) as never);
  const findings = computeDrift(store, root, { commitResolvable: (sha) => sha === "abc1234" }).findings.filter((f) => f.kind === "commit-unresolvable");
  assert.deepEqual(findings.map((f) => f.id), ["dec_ghost"]);
  assert.ok(findings[0]!.detail.includes("deadbeef00"));
});

test("drift commit-unresolvable: skipped entirely outside a git repo", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  store.json.put("decisions", DEC({ id: "dec_ghost", commit: "d".repeat(40) }) as never);
  assert.equal(computeDrift(store, root).findings.filter((f) => f.kind === "commit-unresolvable").length, 0);
});

test("drift commit-unresolvable: a shallow clone, which lacks healthy commits too, flags none", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  const git = (...args: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "one");
  const one = git("rev-parse", "HEAD");
  git("commit", "-q", "--allow-empty", "-m", "two");
  store.json.put("decisions", DEC({ id: "dec_one", commit: one }) as never);
  store.json.put("decisions", DEC({ id: "dec_gone", commit: "d".repeat(40) }) as never);
  const flagged = (): string[] => computeDrift(store, root).findings.filter((f) => f.kind === "commit-unresolvable").map((f) => f.id);
  assert.deepEqual(flagged(), ["dec_gone"]);
  writeFileSync(join(root, ".git", "shallow"), `${git("rev-parse", "HEAD")}\n`);
  assert.deepEqual(flagged(), []);
});

test("a reader that leaves early (`| head -1`) is no crash", { skip: process.platform === "win32" }, (t) => {
  const { root, cleanup } = tempStore();
  t.after(cleanup);
  const cli = [process.execPath, ...hunchCliArgs("doctor")].map((a) => `"${a}"`).join(" ");
  const run = spawnSync("bash", ["-c", `${cli} | head -1`], { cwd: root, encoding: "utf8" });
  assert.doesNotMatch(run.stderr, /EPIPE/);
});

test("drift commit-unresolvable: a rejected decision is not flagged", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  store.json.put("decisions", DEC({ id: "dec_rejected", status: "rejected", superseded_by: null, commit: "d".repeat(40) }) as never);
  const findings = computeDrift(store, root, { commitResolvable: () => false }).findings.filter((f) => f.kind === "commit-unresolvable");
  assert.equal(findings.length, 0);
});

test("drift commit-unresolvable: default wiring against a real git repo", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["config", "user.email", "t@example.com"], { cwd: root });
  execFileSync("git", ["config", "user.name", "T"], { cwd: root });
  writeFileSync(join(root, "a.txt"), "a\n");
  execFileSync("git", ["add", "-A"], { cwd: root });
  execFileSync("git", ["commit", "-qm", "init"], { cwd: root });
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  store.json.put("decisions", DEC({ id: "dec_real", commit: head }) as never);
  store.json.put("decisions", DEC({ id: "dec_ghost", commit: "d".repeat(40) }) as never);
  const findings = computeDrift(store, root).findings.filter((f) => f.kind === "commit-unresolvable");
  assert.deepEqual(findings.map((f) => f.id), ["dec_ghost"]);
});

test("drift --fail-on turns a reported kind into a gate failure; unknown kinds are refused", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  execFileSync("git", ["init", "-q"], { cwd: root });
  store.json.put("findings", {
    id: "fnd_gate_stale", title: "cites a file that no longer exists", observation: "observed", severity: "low", triage: "open",
    affected_files: ["src/vanished.ts"], affected_symbols: [], evidence: ["fixture"], observed_at: "2026-09-12T00:00:00.000Z",
    provenance: prov(),
  } as never);
  store.close();
  const cli = resolve("src/cli/index.ts"), tsx = tsxLoaderUrl();
  const env = { ...process.env, HUNCH_PIPELINE: "0", HUNCH_SYNTH_PROVIDER: "deterministic" };
  delete env.HUNCH_PRIVATE_DIR;
  const run = (...args: string[]) => {
    try { return { status: 0, out: execFileSync(process.execPath, ["--import", tsx, cli, "drift", ...args], { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) }; }
    catch (error) { const e = error as { status: number; stdout: string; stderr: string }; return { status: e.status, out: `${e.stdout}${e.stderr}` }; }
  };
  const advisory = run();
  assert.equal(advisory.status, 0, "finding-stale alone is advisory by default");
  assert.match(advisory.out, /\[finding-stale\] fnd_gate_stale/);
  const gated = run("--fail-on", "finding-stale");
  assert.equal(gated.status, 1, "the same drift fails the gate when --fail-on names its kind");
  assert.match(gated.out, /failing by --fail-on \(finding-stale\)/);
  assert.equal(run("--fail-on", "dead-ref").status, 0, "an unrelated kind does not fail it");
  const bogus = run("--fail-on", "not-a-kind");
  assert.equal(bogus.status, 1);
  assert.match(bogus.out, /unknown drift kind "not-a-kind"/);
});

test("drift doc-anchor-stale: a replacement recorded without the topic is still found through its link", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  store.json.put("decisions", DEC({ id: "dec_old", topic: "cart-life", status: "superseded", superseded_by: "dec_new" }) as never);
  store.json.put("decisions", DEC({ id: "dec_new", title: "Cart kept for a week", supersedes: "dec_old" }) as never);
  writeFileSync(join(root, "docs.md"), "<!-- hunch:topic cart-life dec_old -->\nA cart is kept for a day.\n");
  const found = computeDrift(store, root).findings.filter((f) => f.kind === "doc-anchor-stale");
  assert.equal(found.length, 1);
  assert.match(found[0]!.detail, /dec_new — "Cart kept for a week"/);
});

test("drift dead-ref: a decision may name the file its own commit renamed; a later loss is reported, except for a draft nobody confirmed", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...a], { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q");
  writeFileSync(join(root, "cart.js"), "export const a = 1;\n");
  git("add", "cart.js"); git("commit", "-qm", "one", "--no-verify");
  git("mv", "cart.js", "basket.js"); git("commit", "-qm", "rename", "--no-verify");
  const learned = { commit: git("rev-parse", "--short", "HEAD"), related_files: ["cart.js", "basket.js"] };
  store.json.put("decisions", DEC({ id: "dec_draft", ...learned, provenance: { ...prov(0.3), source: "inferred" } }) as never);
  store.json.put("decisions", DEC({ id: "dec_confirmed", ...learned, provenance: { ...prov(1), source: "human_confirmed" } }) as never);
  const dead = () => computeDrift(store, root).findings.filter((f) => f.kind === "dead-ref").map((f) => `${f.id} ${f.path}`);
  assert.deepEqual(dead(), []);
  git("rm", "-q", "basket.js"); git("commit", "-qm", "gone", "--no-verify");
  assert.deepEqual(dead(), ["dec_confirmed basket.js"], "a draft is the note of one commit: nobody has to repair it");
});

test("drift counts the records whose files changed later, --stale lists them, --resync takes the decisions and leaves the rest; none of it fails a gate", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, HUNCH_SYNC: "1" } });
  git("init", "-q"); git("config", "user.email", "t@example.com"); git("config", "user.name", "T"); git("config", "commit.gpgsign", "false");
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src", "pay.ts"), "export const pay = 1;\n");
  git("add", "-A"); git("commit", "-qm", "pay");
  const old = { ...prov(), last_verified: "2020-01-01T00:00:00.000Z" };
  store.json.put("decisions", DEC({ id: "dec_old_check", related_files: ["src/pay.ts"], provenance: old }) as never);
  store.json.put("constraints", { id: "con_old_check", type: "architecture", statement: "Pay in cents", scope: ["src/pay.ts"], severity: "warning", enforcement: "advisory_v1", match: null, forbids: null, rationale: "", source_decision: null, violations: [], status: "active", valid_to: null, provenance: old } as never);
  store.json.put("findings", { id: "fnd_old_check", title: "Rounding", observation: "observed", severity: "low", triage: "open", affected_files: ["src/pay.ts"], affected_symbols: [], evidence: [], observed_at: "2020-01-01T00:00:00.000Z", provenance: old } as never);
  store.close();
  const run = (cwd: string, ...args: string[]) => {
    const r = spawnSync(process.execPath, hunchCliArgs("drift", ...args), { cwd, encoding: "utf8", env: { ...process.env, HUNCH_SYNTH_PROVIDER: "deterministic" } });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const plain = run(root);
  assert.equal(plain.status, 0, plain.out);
  assert.match(plain.out, /3 record\(s\) name files that changed after they were last checked: `hunch drift --stale` lists them/);
  assert.doesNotMatch(plain.out, /con_old_check/);
  const listed = run(root, "--stale");
  assert.equal(listed.status, 0, listed.out);
  for (const line of [/decision dec_old_check\n +verified 2020-01-01 · changed \d{4}-\d\d-\d\d · src\/pay\.ts/, /constraint con_old_check/, /finding fnd_old_check/, /hunch drift --resync/]) assert.match(listed.out, line);
  const resynced = run(root, "--resync");
  assert.equal(resynced.status, 0, resynced.out);
  assert.match(resynced.out, /constraint con_old_check — manual/);
  assert.match(resynced.out, /dec_old_check — skipped \(no source commit\)/);
  assert.match(resynced.out, /re-synthesized 0 stale decision\(s\), 3 left for manual review/);
  // A clone without the history dates every file to its first commit there.
  git("add", "-A"); git("commit", "-qm", "memory");
  const shallow = join(root, "..", `${basename(root)}-shallow`);
  t.after(() => cleanupDir(shallow));
  execFileSync("git", ["clone", "-q", "--depth", "1", pathToFileURL(root).href, shallow], { stdio: "ignore" });
  assert.doesNotMatch(run(shallow).out, /last checked: /);
  assert.match(run(shallow, "--stale").out, /lacks part of the history/);
});
