/** A public code repository whose memory lives in another repository: once it is set up to
 *  publish no memory, no record and no rule text may reach a file git would commit. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { DecisionSchema } from "../src/core/types.js";
import { hunchPaths } from "../src/core/paths.js";
import { regenerateGrounding } from "../src/integrations/providers.js";
import { answerQuestion, approvalState, approveDraft, draftPath, importHld, listDrafts, readDraft, sourceSha, writeDraft } from "../src/core/hld.js";
import { setLock } from "../src/core/locks.js";
import { mergeHunchJson } from "../src/store/merge.js";
import { buildCorrectionConstraint } from "../src/core/correction.js";

test("after hunch private every new record goes to the overlay, and no rule text to a committed file", { timeout: 180_000 }, async () => {
  const base = tempDir("hunch-pubcode-");
  const root = join(base, "code"), overlay = join(base, "memory", ".hunch");
  const env = { ...isolatedCliEnv(base), XDG_CONFIG_HOME: join(base, "cfg") };
  const git = (...args: string[]): string => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8", env });
  const cli = (...args: string[]) => spawnSync(process.execPath, hunchCliArgs(...args), { cwd: root, encoding: "utf8", env });
  try {
    mkdirSync(join(root, "src"), { recursive: true });
    mkdirSync(overlay, { recursive: true });
    git("init", "-q");
    writeFileSync(join(root, "src/pay.ts"), "export const pay = 1;\n");
    writeFileSync(join(root, "AGENTS.md"), "# Mine\n");
    git("add", "-A");
    git("commit", "-qm", "init");

    const partial = cli("private", overlay, "--no-hook", "--keep-public");
    assert.equal(partial.status, 0, partial.stderr);
    assert.match(partial.stdout, /still committed in THIS repository/, "a partial setup says what it leaves public");
    assert.notEqual(cli("private", overlay, "--no-hook", "--keep-public", "--migrate").status, 0);
    // Private means private: no flag needed.
    const migrated = cli("private", overlay, "--no-hook");
    assert.equal(migrated.status, 0, migrated.stderr);
    assert.deepEqual((JSON.parse(readFileSync(join(root, ".hunch/config.json"), "utf8")) as { memory: unknown }).memory, { home: "overlay", public_kinds: [] });
    assert.doesNotMatch(migrated.stdout, /still committed in THIS repository/);
    for (const unused of ["CLAUDE.md", ".github", ".windsurf", ".cursor"]) assert.ok(!existsSync(join(root, unused)), `${unused} is for a tool nobody set up here`);

    const store = new HunchStore(hunchPaths(root));
    try {
      const rule = buildCorrectionConstraint({ rule: "ZSECRET never round payments", scope_hint_file: "src/pay.ts", vouched: true, root }, "2026-01-01T00:00:00.000Z");
      assert.equal(store.captureHome(false, "constraints"), "private");
      store.putCapture("constraints", rule);
      store.putCapture("decisions", DecisionSchema.parse({ id: "dec_zz", title: "ZSECRET rounding", status: "accepted", date: "2026-01-01T00:00:00Z", provenance: { source: "agent_recorded", confidence: 0.8 } }));
      store.putCapture("decisions", DecisionSchema.parse({ id: "dec_draft", title: "Draft of a retry", status: "proposed", date: "2026-01-01T00:00:00Z", provenance: { source: "llm_draft", confidence: 0.4 } }));
      regenerateGrounding(root, store);
      assert.ok(existsSync(join(overlay, "constraints", `${rule.id}.json`)), "the memory repository has it");
    } finally { store.close(); }
    const publishable = git("ls-files", "-co", "--exclude-standard").split("\n").filter(Boolean);
    assert.ok(publishable.includes("AGENTS.md"));
    assert.deepEqual(publishable.filter((f) => existsSync(join(root, f)) && readFileSync(join(root, f), "utf8").includes("ZSECRET")), []);

    // The views of "what do we remember" read the memory in use, and the committed docs don't deny it.
    const now = cli("now").stdout;
    assert.match(now, /ZSECRET rounding/);
    assert.match(now, /do not paste publicly/);
    assert.match(cli("stats").stdout, /decisions:  2 /);
    assert.match(cli("status").stdout, /TO CONFIRM   0 ready · 1 need/);
    assert.match(cli("review").stdout, /dec_draft/);
    assert.match(cli("adopt-drafts").stdout, /Adopted 1 draft/);
    assert.doesNotMatch(cli("status").stdout, /TO CONFIRM/);
    const agents = readFileSync(join(root, "AGENTS.md"), "utf8");
    assert.match(agents, /memory is kept outside this repository/);
    assert.doesNotMatch(agents, /0 decisions/);

    // One person's memory is not called a team's.
    const client = new Client({ name: "pubcode-test", version: "1.0.0" });
    try {
      await client.connect(new StdioClientTransport({ command: process.execPath, args: hunchCliArgs("mcp"), cwd: root, env: env as Record<string, string>, stderr: "ignore" }));
      const saved = JSON.stringify(await client.callTool({ name: "hunch_record_decision", arguments: { decision: { title: "Round half up", decision: "Always", related_files: ["src/pay.ts"] } } }));
      assert.match(saved, /your private memory/);
      assert.doesNotMatch(saved, /SHARED store|whole team/);
    } finally { await client.close(); }

    // A repository an older version set up has the ignore block and no policy, committed or kept by the clone.
    for (const file of [".hunch/config.json", ".git/hunch/local.json"]) {
      const config = JSON.parse(readFileSync(join(root, file), "utf8")) as Record<string, unknown>;
      assert.ok(config.memory, file);
      delete config.memory;
      writeFileSync(join(root, file), JSON.stringify(config));
    }
    assert.match(cli("doctor", "--details").stdout, /set up to publish no memory, but new records/);
  } finally { cleanupDir(base); }
});

test("hunch private moves what is already here, and leaves a project's own choice of public kinds alone", { timeout: 120_000 }, () => {
  const base = tempDir("hunch-privmove-");
  const env = { ...isolatedCliEnv(base), XDG_CONFIG_HOME: join(base, "cfg") };
  try {
    for (const own of [false, true]) {
      const root = join(base, own ? "own" : "plain"), overlay = join(base, own ? "m1" : "m2", ".hunch");
      const git = (...args: string[]): string => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8", env });
      mkdirSync(join(root, ".hunch"), { recursive: true });
      mkdirSync(overlay, { recursive: true });
      git("init", "-q");
      writeFileSync(join(root, ".hunch/config.json"), JSON.stringify(own ? { memory: { home: "overlay", public_kinds: ["decisions"] } } : {}));
      const store = new HunchStore(hunchPaths(root));
      try {
        store.json.ensureDirs();
        store.json.put("decisions", DecisionSchema.parse({ id: "dec_zz", title: "ZSECRET rounding", status: "accepted", date: "2026-01-01T00:00:00Z", provenance: { source: "agent_recorded", confidence: 0.8 } }));
      } finally { store.close(); }
      git("add", "-A");
      git("commit", "-qm", "init");
      const run = spawnSync(process.execPath, hunchCliArgs("private", overlay, "--no-hook"), { cwd: root, encoding: "utf8", env });
      assert.equal(run.status, 0, run.stderr);
      assert.equal(existsSync(join(root, ".hunch/decisions/dec_zz.json")), own);
      assert.equal(existsSync(join(overlay, "decisions/dec_zz.json")), !own);
      assert.equal(git("ls-files", ".hunch/decisions").trim() !== "", own);
      if (!own) assert.match(run.stdout, /stays readable in this repository's git history/);
    }
  } finally { cleanupDir(base); }
});

test("design answers follow the memory: none stays in the code repository, and an approval survives the move", { timeout: 120_000 }, () => {
  const base = tempDir("hunch-pubhld-");
  const root = join(base, "code"), overlay = join(base, "memory", ".hunch");
  const env = { ...isolatedCliEnv(base), XDG_CONFIG_HOME: join(base, "cfg") };
  const git = (...args: string[]): string => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8", env });
  const cli = (...args: string[]) => {
    const r = spawnSync(process.execPath, hunchCliArgs(...args), { cwd: root, encoding: "utf8", env });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout;
  };
  const answerFirst = (file: string, text: string): void => { cli("hld-answer", file, "--question", readDraft(root, file, store().dir)!.questions.find((q) => !q.answer)!.id, text); };
  const store = () => { const s = new HunchStore(hunchPaths(root)); try { return { dir: s.memoryOverlayDir }; } finally { s.close(); } };
  try {
    mkdirSync(join(root, "docs"), { recursive: true });
    mkdirSync(overlay, { recursive: true });
    git("init", "-q");
    for (const f of ["old.md", "approved.md", "new.md"]) writeFileSync(join(root, "docs", f), `# ${f}\n\n\`\`\`mermaid\nflowchart LR\n  a[Api] --> b[Bank]\n\`\`\`\n`);
    git("add", "-A");
    git("commit", "-qm", "init");
    cli("import-hld", "docs/old.md");
    answerFirst("docs/old.md", "ZHLD-old because of a client");
    // An approval made while the answers were still committed here (approving is a terminal act; its result is written directly).
    let draft = importHld(root, "docs/approved.md", []).draft;
    for (const q of draft.questions) draft = answerQuestion(draft, q.id, { text: "ZHLD-approved", via: "cli" });
    draft = approveDraft(draft, sourceSha(root, "docs/approved.md"), "Ann");
    writeDraft(root, draft);
    setLock(root, "docs/approved.md", { kind: "hld", approvedBy: "Ann" });
    setLock(root, draftPath("docs/approved.md"), { kind: "hld", approvedBy: "Ann" });
    git("add", "-A");
    git("commit", "-qm", "designs");

    assert.match(cli("private", overlay, "--no-hook", "--migrate"), /2 design draft\(s\)/);
    cli("import-hld", "docs/new.md");
    answerFirst("docs/new.md", "ZHLD-new because of a client");

    git("add", "-A");
    const files = git("ls-files").split("\n").filter(Boolean);
    assert.deepEqual(files.filter((f) => readFileSync(join(root, f), "utf8").includes("ZHLD")), []);
    const { dir } = store();
    assert.equal(listDrafts(root, dir).length, 3);
    assert.equal(approvalState(root, readDraft(root, "docs/approved.md", dir)!, dir), "approved");
    cli("locks", "--check");
    // The approval still binds the answers' bytes, wherever they live.
    const kept = join(dir!, "hld", draftPath("docs/approved.md").split("/").pop()!);
    writeFileSync(kept, readFileSync(kept, "utf8").replace("ZHLD-approved", "changed"));
    assert.equal(approvalState(root, readDraft(root, "docs/approved.md", dir)!, dir), "unverified");
  } finally { cleanupDir(base); }
});

test("two people answering one design at once: every answer is kept, whichever side merges", () => {
  const q = (id: string, text: string | null, at = "2026-01-01") => ({ id, question: id, answer: text ? { text, skipped: false, via: "cli", at } : null });
  const d = (...questions: unknown[]) => JSON.stringify({ version: 1, source: "docs/a.md", status: "draft", imported_at: "2026-01-01", questions });
  const base = d(q("q1", null), q("q2", null), q("q3", null));
  const ann = d(q("q1", "one"), q("q2", null), q("q3", "early", "2026-01-02"));
  const ben = d(q("q1", null), q("q2", "two"), q("q3", "late", "2026-01-03"));
  const merged = mergeHunchJson(base, ann, ben);
  assert.equal(merged.conflict, false);
  assert.deepEqual((JSON.parse(merged.text) as { questions: Array<{ answer: { text: string } }> }).questions.map((x) => x.answer.text), ["one", "two", "late\n\nEarlier answer: early"]);
  assert.equal(mergeHunchJson(base, ben, ann).text, merged.text);
});
