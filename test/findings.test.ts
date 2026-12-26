import { cleanupDir, writeLocalPointer } from "./fixtures.js";
import { hunchPaths } from "../src/core/paths.js";
import { HunchStore } from "../src/store/hunchStore.js";
/**
 * Findings — observations with no diff (the anchor is a date + evidence, not a
 * commit). Covers: JSON round-trip + unified-FTS ride (no dedicated SQL table),
 * live-finding retrieval by file/glob/symbol, assembleContext + formatContext
 * grounding, deterministic finding-stale drift, git-backed staleness, id
 * idempotency, and legacy graphs that predate the findings kind.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tempStore, prov, mkSymbol } from "./helpers.js";
import { formatContext } from "../src/core/format.js";
import { computeDrift } from "../src/core/drift.js";
import { findingId } from "../src/core/ids.js";
import { ConstraintSchema, type Finding } from "../src/core/types.js";
import { execFileSync, spawnSync } from "node:child_process";
import { settledBy, standing } from "../src/core/findingFix.js";
import { settleFindings } from "../src/integrations/findingState.js";
import { recordLines } from "../src/integrations/ruleFiles.js";
import { fileHistory } from "../src/integrations/statedReasons.js";
import { hunchCliArgs } from "./cli-invocation.js";

const finding = (over: Partial<Finding> = {}): Finding => {
  const title = over.title ?? "SPs missing tenant scoping";
  return {
    id: findingId(title),
    title,
    observation: "6 stored procedures query tenant data without a TenantId filter",
    evidence: ["SELECT p.name FROM sys.procedures p WHERE ... (6 rows)"],
    method: null,
    severity: "high",
    triage: "open",
    affected_files: [],
    affected_symbols: [],
    violates_constraint: null,
    spawned_decision: null,
    observed_at: "2026-08-04T00:00:00.000Z",
    resolved_commit: null,
    provenance: prov(),
    ...over,
  };
};

test("finding round-trips through JSON and rides the unified FTS index", () => {
  const { store, cleanup } = tempStore();
  const f = finding({ affected_files: ["db/procs/GetOrders.sql"] });
  store.json.put("findings", f);

  const loaded = store.json.loadAll("findings");
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0]!.id, f.id);
  assert.equal(loaded[0]!.triage, "open");

  store.reindex();
  const hits = store.search("tenant scoping");
  assert.ok(hits.some((h) => h.kind === "findings" && h.ref === f.id), "finding retrievable through unified search");

  const resolved = store.resolve(f.id);
  assert.equal(resolved?.kind, "findings");
  cleanup();
});

test("liveFindingsFor matches by file, glob (both directions), and symbol; closed triage stays silent", () => {
  const { store, cleanup } = tempStore();
  store.json.put("findings", finding({ title: "by exact file", affected_files: ["src/db/orders.ts"] }));
  store.json.put("findings", finding({ title: "by affected glob", affected_files: ["src/procs/**"] }));
  store.json.put("findings", finding({ title: "by symbol", affected_symbols: ["dbo.GetOrders"] }));
  store.json.put("findings", finding({ title: "already resolved", affected_files: ["src/db/orders.ts"], triage: "resolved", resolved_commit: "abc123" }));
  store.json.put("findings", finding({ title: "went stale", affected_files: ["src/db/orders.ts"], triage: "stale" }));

  assert.deepEqual(store.liveFindingsFor("src/db/orders.ts").map((f) => f.title), ["by exact file"]);
  assert.deepEqual(store.liveFindingsFor("src/procs/GetOrders.sql").map((f) => f.title), ["by affected glob"]);
  // scope-side glob: caller asks about a whole area
  assert.deepEqual(store.liveFindingsFor("src/db/**").map((f) => f.title), ["by exact file"]);
  assert.deepEqual(store.liveFindingsFor("dbo.GetOrders").map((f) => f.title), ["by symbol"]);
  cleanup();
});

test("liveFindingsFor sorts worst-severity first", () => {
  const { store, cleanup } = tempStore();
  store.json.put("findings", finding({ title: "low one", severity: "low", affected_files: ["src/x.ts"] }));
  store.json.put("findings", finding({ title: "critical one", severity: "critical", affected_files: ["src/x.ts"] }));
  assert.deepEqual(store.liveFindingsFor("src/x.ts").map((f) => f.title), ["critical one", "low one"]);
  cleanup();
});

test("liveFindingsFor rewrites an absolute target to repo-relative and never suffix-matches an unrelated same-basename file (issue #299)", () => {
  const { store, root, cleanup } = tempStore();
  store.json.replaceAll("symbols", [mkSymbol("sym_auth", "src/auth/session.ts", "verifySession")]);
  store.json.put("findings", finding({ title: "root-level unrelated", affected_files: ["session.ts"] }));
  store.json.put("findings", finding({ title: "the real target", affected_files: ["src/auth/session.ts"] }));
  assert.deepEqual(store.liveFindingsFor(join(root, "src", "auth", "session.ts")).map((f) => f.title), ["the real target"]);
  cleanup();
});

test("liveFindingsFor: a REAL working-tree file the index cannot see must not suffix-leak a nested same-basename file's findings (issue #334)", () => {
  const { store, root, cleanup } = tempStore();
  // A comment-only root file: zero tree-sitter symbols and no covering component,
  // so graph data alone calls it unreal and the suffix tier would serve
  // a/empty.ts's finding. The working tree is the last-resort answer.
  mkdirSync(join(root, "a"), { recursive: true });
  writeFileSync(join(root, "empty.ts"), "// only a comment — no symbols at all\n");
  writeFileSync(join(root, "a", "empty.ts"), "export function nestedEmpty(){ return 1; }\n");
  store.json.put("findings", finding({ title: "the nested file's own gap", affected_files: ["a/empty.ts"] }));
  assert.deepEqual(store.liveFindingsFor("empty.ts").map((f) => f.title), [], "the real root file inherits nothing");
  assert.deepEqual(store.liveFindingsFor("a/empty.ts").map((f) => f.title), ["the nested file's own gap"], "the nested file still answers for itself");
  cleanup();
});

test("assembleContext carries live findings and formatContext renders them (pre-edit grounding)", () => {
  const { store, cleanup } = tempStore();
  store.json.put("findings", finding({
    affected_files: ["src/db/orders.ts"],
    violates_constraint: "con_tenant1234",
    method: "rb_tenant_audit_01",
  }));
  store.reindex();
  const ctx = store.assembleContext("src/db/orders.ts");
  assert.equal(ctx.findings.length, 1);
  const text = formatContext(ctx);
  assert.ok(text.includes("Known findings"), "findings section rendered");
  assert.ok(text.includes("SPs missing tenant scoping"));
  assert.ok(text.includes("violates con_tenant1234"));
  assert.ok(text.includes("re-verify via rb_tenant_audit_01"));
  cleanup();
});

test("finding-stale drift: fires on a live finding's missing file or dangling/retired constraint; closed findings are history", () => {
  const { store, root, cleanup } = tempStore();
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src", "present.ts"), "export {};\n");

  store.json.put("findings", finding({ title: "healthy anchor", affected_files: ["src/present.ts"] }));
  store.json.put("findings", finding({ title: "anchor evaporated", affected_files: ["src/deleted.ts"] }));
  store.json.put("findings", finding({ title: "resolved with gone file", affected_files: ["src/deleted.ts"], triage: "resolved", resolved_commit: "abc123" }));
  store.json.put("findings", finding({ title: "dangling rule link", affected_files: ["src/present.ts"], violates_constraint: "con_missing000" }));
  store.json.put("findings", finding({ title: "retired rule link", affected_files: ["src/present.ts"], violates_constraint: "con_retired000" }));
  store.json.put("constraints", ConstraintSchema.parse({
    id: "con_retired000", statement: "old rule", status: "retired", provenance: prov(),
  }));

  const stale = computeDrift(store, root).findings.filter((d) => d.kind === "finding-stale");
  const byDetail = (needle: string) => stale.filter((d) => d.detail.includes(needle));
  assert.equal(byDetail("anchor evaporated").length, 1, "missing file on a live finding fires");
  assert.equal(byDetail("resolved with gone file").length, 0, "a closed finding never fires");
  assert.equal(byDetail("healthy anchor").length, 0, "an intact anchor never fires");
  assert.equal(byDetail("dangling rule link").length, 1, "violates_constraint to a missing rule fires");
  assert.equal(byDetail("retired rule link").length, 1, "violates_constraint to a retired rule fires");
  cleanup();
});

test("staleness flags a live finding whose affected file changed after it was observed", () => {
  const { store, cleanup } = tempStore();
  store.json.put("findings", finding({ affected_files: ["src/db/orders.ts"] }));
  store.json.put("findings", finding({ title: "closed already", affected_files: ["src/db/orders.ts"], triage: "resolved", resolved_commit: "abc123" }));
  const out = store.staleness(() => "2026-08-05T00:00:00.000Z"); // changed AFTER observed_at
  const fnd = out.filter((s) => s.kind === "finding");
  assert.equal(fnd.length, 1, "only the live finding is flagged");
  const none = store.staleness(() => "2026-08-01T00:00:00.000Z"); // changed BEFORE observed_at
  assert.equal(none.filter((s) => s.kind === "finding").length, 0);
  cleanup();
});

test("findingId is idempotent across whitespace/case variants of the same title", () => {
  assert.equal(findingId("SPs missing tenant scoping"), findingId("  sps MISSING tenant scoping  "));
  assert.notEqual(findingId("SPs missing tenant scoping"), findingId("reads also unscoped"));
});

test("a legacy graph without a findings directory loads empty and reindexes clean", () => {
  const { store, root, cleanup } = tempStore();
  cleanupDir(join(root, ".hunch", "findings"));
  assert.deepEqual(store.json.loadAll("findings"), []);
  const { counts } = store.reindex();
  assert.equal(counts.findings, 0);
  assert.deepEqual(store.liveFindingsFor("src/x.ts"), []);
  cleanup();
});

const F = "fnd_251beba8aa", G = "fnd_92e85ab332";
test("only a plain fix, close or resolve next to its id settles a finding", () => {
  const settles: [string, string?][] = [
    [`fix: a.js no longer leaks the session token (${F})`], [`fix(auth)!: hide the token [${F}] (#12)`], [`Hide the token, fixes ${F}`],
    ["Hide the token", `Some words.\n\nCloses: ${F}`], [`Resolved finding ${F}`], [`Hide the token to fix ${F}.`], ["Do it", `Do not log tokens. Fixes ${F}`], [`fixed ${G} and ${F}`],
  ];
  for (const [subject, body = ""] of settles) assert.ok(settledBy(subject, body).includes(F), subject + body);
  const not: [string, string?][] = [
    [`Look into ${F}`], [`docs: describe ${F}`], [`refactor before fixing ${F}`], [`fix: typo in the note about ${F} on the board`], [`feat: log less (${F})`],
    ["Hide it", `This does not fix ${F}`], ["Hide it", `This doesn't really fix ${F}`], ["Hide it", `Partly fixes ${F}`], ["Hide it", `TODO: fix ${F}`], ["Hide it", `We will close ${F} later`],
    [`fix: first step, partial cleanup (${F})`], [`Revert "fix: hide the token (${F})"`], ["Undo", `This reverts commit ${"a".repeat(40)}.\nfixes ${F}`], [`fixup! fix: hide the token (${F})`], [`Fix the leak seen in ${F}`],
  ];
  for (const [subject, body = ""] of not) assert.deepEqual(settledBy(subject, body), [], subject + body);
});

test("a revert takes the fix back, and a revert of the revert brings it back", () => {
  const c = (sha: string, subject: string, body = "") => ({ sha: sha.repeat(40), at: 0, subject, body });
  const fix = c("a", `fix: x (${F})`), undo = c("b", `Revert "fix: x (${F})"`, `This reverts commit ${"a".repeat(40)}.`), redo = c("c", `Reapply "fix: x (${F})"`, `This reverts commit ${"b".repeat(40)}.`);
  assert.deepEqual(standing([fix]).stand.map((x) => x.sha[0]), ["a"]);
  assert.deepEqual(standing([undo, fix]).stand, []);
  assert.equal(standing([undo, fix]).undone.get(fix.sha), undo.sha);
  assert.deepEqual(standing([redo, undo, fix]).stand.map((x) => x.sha[0]), ["a"]);
  assert.deepEqual(standing([c("d", `Revert "fix: x (${F}) (#3)" (#4)`, "Reverts org/repo#3"), c("a", `fix: x (${F}) (#3)`)]).stand, [], "undone on GitHub: no commit is named");
});

test("a commit that names a finding as fixed settles it and says so; its revert opens it again", (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  const git = (...a: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "core.hooksPath=/dev/null", ...a], { cwd: root, encoding: "utf8" }).trim();
  const save = (file: string, text: string, message: string): void => { writeFileSync(join(root, file), text); git("add", file); git("commit", "-qm", message); };
  git("init", "-q", "-b", "main");
  save("a.js", "1\n", "start"); save("b.js", "1\n", "start b");
  const long = "2026-08-04T00:00:00.000Z";
  store.json.put("findings", finding({ id: F, title: "a.js leaks the token", observation: "a.js prints the token", affected_files: ["a.js"], observed_at: long }));
  store.json.put("findings", finding({ id: G, title: "b.js is slow", observation: "b.js is slow", affected_files: ["b.js"], observed_at: new Date(Date.now() + 5000).toISOString() }));
  const lines = (again = true) => Object.fromEntries(Object.entries(recordLines([], fileHistory(root, store, { again }))).map(([id, l]) => [id, l.line]));
  assert.equal(lines()[F], `- Found: a.js prints the token. Seen 2026-08-04; the file changed since, so look again. (${F})`);
  assert.equal(lines(false)[F], lines()[F], "a hook reads what was kept");
  assert.equal(lines()[G], `- Found: b.js is slow. (${G})`, "nothing changed since");

  save("a.js", "2\n", `Look into ${F}`);
  assert.deepEqual(settleFindings(store, root).settled, []);
  save("a.js", "3\n", `fix: a.js no longer leaks the token (${F})`);
  const fix = git("rev-parse", "HEAD");
  const out = spawnSync(process.execPath, hunchCliArgs("sync"), { cwd: root, encoding: "utf8" });
  assert.match(out.stdout, new RegExp(`✓ Settled finding ${F}, fixed by commit ${fix.slice(0, 8)}: "a\\.js leaks the token"`), out.stderr);
  const got = () => store.json.get("findings", F)!;
  assert.deepEqual([got().triage, got().resolved_commit], ["resolved", fix]);
  assert.equal(lines()[F], undefined);
  assert.deepEqual(settleFindings(store, root).settled, [], "once");

  git("revert", "--no-edit", fix);
  assert.deepEqual(settleFindings(store, root).settled.map((s) => [s.id, s.reopened]), [[F, true]]);
  assert.deepEqual([got().triage, got().resolved_commit], ["open", null]);
  assert.deepEqual(settleFindings(store, root).settled, []);
  save("a.js", "4\n", `Say less, fixes ${F}`);
  assert.equal(settleFindings(store, root).settled.length, 1);
  store.json.put("findings", { ...got(), triage: "open", provenance: { ...got().provenance, last_verified: new Date(Date.now() + 5000).toISOString() } });
  assert.deepEqual(settleFindings(store, root).settled, [], "a later look at it counts for more than the commit");
});

test("a finding kept outside the repository is settled when the fix reaches the default branch", (t) => {
  const { store: first, root, cleanup } = tempStore();
  first.close();
  const outside = join(root, "outside", ".hunch");
  mkdirSync(outside, { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: join(root, "outside") });
  const git = (...a: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "core.hooksPath=/dev/null", ...a], { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  writeLocalPointer(root, { privateDir: outside, mode: "private" });
  const store = new HunchStore(hunchPaths(root));
  t.after(() => { store.close(); cleanup(); });
  git("commit", "-q", "--allow-empty", "-m", "start");
  store.putPrivate("findings", finding({ id: F, affected_files: ["a.js"] }));
  git("checkout", "-qb", "work");
  git("commit", "-q", "--allow-empty", "-m", `fix: hide the token (${F})`);
  assert.deepEqual(settleFindings(store, root).settled, [], "everybody reads it, and main still has the fault");
  git("checkout", "-q", "main"); git("merge", "-q", "--no-ff", "--no-edit", "work");
  const { settled, homes } = settleFindings(store, root);
  assert.deepEqual([settled.map((s) => s.id), [...homes]], [[F], ["private"]]);
  assert.equal(store.getPrivateRec("findings", F)!.triage, "resolved");
  assert.equal(store.json.get("findings", F), undefined);
});
