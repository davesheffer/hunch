import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { test } from "node:test";
import { SEEN_BY_ALL } from "../src/store/privateGate.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { cleanupDir, commitAndWait, personTokenEnv } from "./fixtures.js";
import { anyFileHolds, cli, hook, makeTeam, mcp, sharedHistory, type Member } from "./team-fixture.js";

const secret = "zebra-quartz-kept";
const refused = SEEN_BY_ALL.slice(0, 48);
const git = (m: Member, ...args: string[]): string => execFileSync("git", args, { cwd: m.root, env: m.env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** Everything under a memory folder but what is rebuilt from code, this machine's own files and settings. */
function memoryIn(dir: string): Record<string, string> {
  if (!existsSync(dir)) return {};
  return Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
    .map((f) => [relative(dir, join(f.parentPath, f.name)).replace(/\\/g, "/"), readFileSync(join(f.parentPath, f.name), "utf8")] as const)
    .filter(([p]) => !/^(?:symbols|edges|components|local)\/|sqlite|\.lock|^events\.log$|^(?:config|local|team|manifest|publication\.local|pending-\S+|dropped-\S+)\.json$/.test(p)));
}

/** One of every record kind, known to everyone before the person goes private. */
async function seed(m: Member): Promise<Record<"dec" | "dec2" | "con" | "con2" | "fnd", string>> {
  const said = await mcp(m, [
    ["hunch_record_decision", { decision: { title: "Payments go through one queue", topic: "pay-queue", decision: "One queue", related_files: ["src/pay.ts"] } }],
    ["hunch_record_decision", { decision: { title: "Mail is sent by the worker", topic: "mail-worker", decision: "The worker sends", related_files: ["src/mail.ts"] } }],
    ["hunch_record_finding", { finding: { title: "Known to all", observation: "Seen in the open", affected_files: ["src/pay.ts"] } }],
  ]);
  const made = [cli(m, ["record-constraint", "Never log a card number", "--scope", "src/pay.ts"]), cli(m, ["record-constraint", "Amounts are whole cents", "--scope", "src/pay.ts"])];
  const id = (kind: string, text: string) => new RegExp(`${kind}_\\w+`).exec(text)![0];
  return { dec: id("dec", said[0]!), dec2: id("dec", said[1]!), fnd: id("fnd", said[2]!), con: id("con", made[0]!), con2: id("con", made[1]!) };
}

type Ids = Awaited<ReturnType<typeof seed>>;
/** Changes of a record the others have: each says why it did not happen. */
const changes = (i: Ids): string[][] => [
  ["edit", i.dec, "--text", secret], ["edit", i.con, "--rationale", secret], ["edit", i.fnd, "--title", secret],
  ["link", i.dec, "--add-file", `src/${secret}.ts`], ["link", i.con, "--add-file", `src/${secret}.ts`],
  ["remove", i.fnd, "--reason", secret], ["remove", i.dec2, "--reason", secret], ["remove", i.con, "--reason", secret],
  ["supersede", i.dec, "--by", i.dec2], ["challenge", i.con, "--reason", secret],
  ["replace", i.con, "--with", i.con2, "--reason", secret],
  ["repair-ref", i.dec, "--from", "src/pay.ts", "--to", "src/mail.ts"],
];
/** Everything else that writes: it lands with the person, or nowhere. */
const others = (i: Ids): string[][] => [
  ["restore", i.fnd],
  ["new", "decision", "--title", `New ${secret}`, "--text", secret], ["new", "finding", "--title", `New f ${secret}`, "--text", secret],
  ["new", "constraint", "--text", `Never ${secret}`, "--file", "src/pay.ts"],
  ["record-constraint", `Always ${secret}`, "--scope", "src/pay.ts"], ["record-constraint", `Sometimes ${secret}`, "--scope", "src/pay.ts", "--private"],
  ["record-bug", "--test", secret, "--message", secret], ["runbook", "HEAD~1..HEAD", "--task", secret],
  ["import-adr", "docs/adr"], ["import-hld", "docs/hld.md"], ["capture-comments"], ["derive-rules", "docs/rules.md"],
  ["repair"], ["repair-provenance"], ["heal"], ["drift", "--resync"], ["sync", "--force"], ["index"], ["backfill"], ["workspaces", "snapshot"], ["adopt-drafts"],
  ["migrate"], ["compact"], ["milestone", secret], ["signoff"], ["wiki", "--private", "--no-llm"], ["wiki", "--no-llm"], ["log"], ["constitution", "bootstrap"],
  ["private", "--sync"], ["shared", "--sync"],
];
const toolCalls = (i: Ids): Array<[string, Record<string, unknown>]> => [
  ["hunch_record_decision", { decision: { title: `Tool ${secret}`, decision: secret, related_files: ["src/pay.ts"] } }],
  ["hunch_record_decision", { decision: { title: `Replaces ${secret}`, topic: "pay-queue", decision: secret, supersedes: i.dec } }],
  ["hunch_record_correction", { rule: `Never ${secret}`, scope_hint_file: "src/pay.ts" }],
  ["hunch_record_finding", { finding: { title: `Tool f ${secret}`, observation: secret } }],
  ["hunch_record_finding", { thinking: { question: secret, considering: secret } }],
  ["hunch_challenge", { constraint_id: i.con, reason: secret }],
  ["hunch_hld", { file: "docs/hld.md", content: `# ${secret}\n` }],
  ["hunch_workspaces", { action: "snapshot" }],
  ["nuryel_write", { operation: "create", kind: "decisions", record: { title: secret } }],
  ["hunch_signoff", { action: "next" }],
];

async function walk(m: Member, person: NodeJS.ProcessEnv, ids: Ids, unchanged: (after: string) => void): Promise<void> {
  mkdirSync(join(m.root, "docs/adr"), { recursive: true });
  writeFileSync(join(m.root, "docs/adr/0001-a.md"), `# 1. ${secret}\n\nDate: 2026-01-01\n\n## Status\n\nAccepted\n\n## Context\n\n${secret}\n\n## Decision\n\n${secret}\n\n## Consequences\n\nNone\n`);
  writeFileSync(join(m.root, "docs/hld.md"), `# Design ${secret}\n\n\`\`\`mermaid\ngraph TD\n  A[${secret}] --> B[pay]\n\`\`\`\n`);
  writeFileSync(join(m.root, "docs/rules.md"), `<!-- hunch:rule scope=src/pay.ts -->\nNever ${secret}.\n`);
  writeFileSync(join(m.root, "src/pay.ts"), `// hunch-why: ${secret}\nexport const pay = (n: number) => n * 2;\n`);
  git(m, "add", "src");
  const commit = () => git(m, "commit", "-qm", `feat: ${secret} in the subject`);
  // Only the team's clone has Hunch's hook; what it writes must be there before the comparison.
  if (existsSync(join(m.root, ".git/hooks/post-commit"))) commitAndWait(m.root, commit); else commit();
  unchanged("a commit");
  const run = (args: string[], extra: NodeJS.ProcessEnv = {}): string => {
    const r = spawnSync(process.execPath, hunchCliArgs(...args), { cwd: m.root, env: { ...m.env, ...extra }, encoding: "utf8", input: "", timeout: 90_000 });
    unchanged(`hunch ${args.join(" ")}`);
    return `${r.status} ${r.stdout}${r.stderr}`;
  };
  for (const args of changes(ids)) { const said = run(args, person); assert.ok(said.includes(refused), `${args.join(" ")} says why: ${said}`); }
  for (const args of others(ids)) run(args);
  for (const call of toolCalls(ids)) { await mcp(m, [call]); unchanged(`${call[0]} ${JSON.stringify(call[1])}`); }
  const session = randomUUID();
  for (const event of [
    { hook_event_name: "UserPromptSubmit", prompt: `Change src/pay.ts for ${secret}` },
    { hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: join(m.root, "src/pay.ts"), old_string: "2", new_string: "3" } },
    { hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: join(m.root, "src/pay.ts") }, tool_response: {} },
    { hook_event_name: "Stop" }, { hook_event_name: "SessionEnd" },
  ]) { hook(m, { session_id: session, ...event }); unchanged(event.hook_event_name); }
}

test("working privately in a team: no command, tool or hook changes the team's memory", { timeout: 600_000 }, async () => {
  const team = makeTeam(["Dana"]);
  try {
    const dana = team.members[0]!, ids = await seed(dana), overlay = join(dana.root, ".hunch-private");
    cli(dana, ["index"]);
    cli(dana, ["work", "private"]);
    assert.ok(existsSync(join(dana.root, ".git/hooks/post-commit")), "the commit below runs Hunch's hook");
    const person = personTokenEnv(join(team.base, "person"));
    const head = () => execFileSync("git", ["-C", team.memory, "rev-parse", "main"], { env: dana.env, encoding: "utf8" });
    const [sent, held] = [head(), memoryIn(join(overlay, ".hunch"))];
    await walk(dana, person, ids, (what) => {
      assert.equal(head(), sent, `${what} sent something`);
      assert.deepEqual(memoryIn(join(overlay, ".hunch")), held, `${what} changed the copy that is sent`);
      assert.deepEqual(Object.keys(memoryIn(join(dana.root, ".hunch"))).filter((f) => f.endsWith(".json") && f !== "wiki-manifest.json"), [], `${what} wrote into the code repository`);
    });
    cli(dana, ["work", "shared"], { env: person });
    cli(dana, ["sync", "--force"]);
    assert.ok(!sharedHistory(team).includes(secret), "nor does any of it leave after switching back");
    assert.ok(!anyFileHolds(overlay, secret));
  } finally { cleanupDir(team.base); }
});

test("working privately in one repository: no command, tool or hook changes its public memory", { timeout: 600_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), "hunch-solo-gate-")), home = `${root}-home`;
  mkdirSync(home);
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, ".config"), HUNCH_PRIVATE_DIR: "", HUNCH_SYNTH_PROVIDER: "deterministic", HUNCH_DAEMON: "0", HUNCH_EMBEDDINGS: "off" };
  for (const k of ["HUNCH_PERSON_TOKEN", "CI"]) delete env[k];
  const m: Member = { name: "Solo", root, env };
  try {
    git(m, "init", "-q", "-b", "main"); git(m, "config", "user.name", "Solo"); git(m, "config", "user.email", "s@s.test");
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src/pay.ts"), "export const pay = (n: number) => n;\n"); writeFileSync(join(root, "src/mail.ts"), "export const mail = 1;\n");
    git(m, "add", "-A"); git(m, "commit", "-qm", "start");
    cli(m, ["index"]);
    const ids = await seed(m);
    cli(m, ["work", "private"]);
    const before = memoryIn(join(root, ".hunch"));
    await walk(m, personTokenEnv(join(home, "person")), ids, (what) => {
      const now = memoryIn(join(root, ".hunch"));
      delete now["wiki-manifest.json"]; // public records only
      assert.deepEqual(now, before, `${what} changed the public memory`);
    });
    assert.ok(!git(m, "log", "-p", "--all", "--", ".hunch").includes(secret));
  } finally { cleanupDir(root); cleanupDir(home); }
});

// Files that write without the atomic writers. Each writes nothing a team shares: caches, scratch
// folders, locks, this machine's own files, files outside .hunch/. A memory write belongs in
// JsonStore or writeFileAtomic, which ask privateGate; so a new name here is a question, not a chore.
// worktreeRemoval only takes away what is in its copies; what it writes back goes through the atomic writer.
const RAW_WRITERS = new Set(`cli/hookDaemon cli/checkCommands cli/recordCommands cli/setupCommands cli/syncCommands cli/upkeepCommands cli/teamStore cli/testTrace cli/verify constitution/basePolicies constitution/behaviorEvaluator constitution/behaviorWorkspace
  constitution/behaviorDependencies constitution/replay constitution/replayCache
  constitution/replayWorker constitution/repository constitution/safeCheckout constitution/sourceMutation core/chatNotes core/cochange core/events core/footprint core/graphStatus core/hld core/hookHold core/hookcache
  core/inferredApplications core/io core/leftovers core/lifecycle core/machine core/personGate core/pipeline core/safeRepoFile core/saveNudge core/served core/shellwrites core/taskRecord store/keptRecords core/taskReport
  core/updatecheck extractors/git extractors/moves extractors/nativeTreeSitter extractors/parseAhead integrations/ciAction integrations/claudeConfig integrations/findingState integrations/gitignore integrations/health integrations/hookLauncher integrations/hooks integrations/madrManifest
  integrations/ruleFiles integrations/sync integrations/team integrations/uninstall integrations/worktreeRemoval serve/stateProof serve/writelock store/db store/designHome store/jsonStore store/personalHome synthesis/cliAdapter wiki/wiki`.split(/\s+/));

test("a new way to write memory goes through the one gate", () => {
  const src = resolve(import.meta.dirname, "../src");
  const files = readdirSync(src, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name.endsWith(".ts")).map((f) => join(f.parentPath, f.name));
  const raw: string[] = [], pushes: string[] = [];
  for (const file of files) {
    const name = relative(src, file).replace(/\\/g, "/").replace(/\.ts$/, ""), text = readFileSync(file, "utf8");
    if (/\b(?:writeFileSync|appendFileSync|renameSync|rmSync|unlinkSync|copyFileSync|cpSync|openSync|createWriteStream|linkSync|symlinkSync)\(|from "node:fs\/promises"/.test(text) && !RAW_WRITERS.has(name)) raw.push(name);
    if (/"push"[,\]]\s*(?:\.\.\.|\{|"|\])/.test(text) && name !== "extractors/git" && name !== "extractors/languages") pushes.push(name);
  }
  assert.deepEqual(raw, [], "use writeFileAtomic (it asks src/store/privateGate.ts), or add the file with a reason");
  assert.deepEqual(pushes, [], "memory is sent only by src/extractors/git.ts, which asks the gate");
  const io = readFileSync(join(src, "core/io.ts"), "utf8");
  for (const writer of ["writeFileAtomic", "writeFileAtomicIfAbsent"]) assert.match(io.slice(io.indexOf(`export function ${writer}(`)).slice(0, 500), /admitMemoryWrite\(/, writer);
});
