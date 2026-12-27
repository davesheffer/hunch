import { cleanupDir, writeLocalPointer } from "./fixtures.js";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { personTokenEnv, tempDir } from "./fixtures.js";
// Spawned CLIs run person-only rule commands with a registered person token.
Object.assign(process.env, personTokenEnv(tempDir("hunch-person-correction-")));
// These suites exercise specialist MCP tool groups; the everyday default hides them (src/mcp/toolset.ts).
process.env.HUNCH_MCP_TOOLS = "all";

const FIXED_SOURCE = "export function listOrders(user: string) { return [`order:${user}`]; }\n";
const VIOLATING_SOURCE = [
  'import axios from "axios";',
  "export async function listOrders(user: string) { return axios.get(`/orders/${user}`); }",
  "",
].join("\n");

type Fixture = {
  sandbox: string;
  root: string;
  home: string;
  env: NodeJS.ProcessEnv;
  cleanup(): void;
};

type EvaluationEnvelope = {
  policy_id: string;
  result: string;
  repository: {
    head: string;
    graph_hash: string;
  };
  deterministic_hash: string;
  enforcement?: {
    blocks: boolean;
    strict_error: boolean;
    gate_error: string | null;
  };
};

function git(root: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function commit(root: string, files: string[], message: string): string {
  git(root, "add", "--", ...files);
  git(root, "commit", "-qm", message);
  return git(root, "rev-parse", "HEAD");
}

function hunchGitignore(): string {
  return [
    "node_modules/",
    "# >>> hunch (derived runtime index — regenerable from .hunch/*.json) >>>",
    ".hunch/*.sqlite",
    ".hunch/*.sqlite-shm",
    ".hunch/*.sqlite-wal",
    ".hunch/*.sqlite-journal",
    ".hunch/**/*.tmp*",
    ".hunch-cache/",
    ".hunch/local.json",
    ".hunch-private/",
    "# <<< hunch <<<",
    "",
  ].join("\n");
}

function codeFixture(label: string, source = VIOLATING_SOURCE, dependencies = ["axios"]): Fixture {
  const sandbox = mkdtempSync(join(tmpdir(), `hunch-correction-e2e-${label}-`));
  const root = join(sandbox, "code");
  const home = join(sandbox, "home");
  const hooks = join(sandbox, "empty-hooks");
  mkdirSync(join(root, "src/api"), { recursive: true });
  mkdirSync(home, { recursive: true });
  mkdirSync(hooks, { recursive: true });
  git(root, "init", "-q");
  git(root, "config", "user.email", "e2e@example.com");
  git(root, "config", "user.name", "E2E Human");
  git(root, "config", "commit.gpgsign", "false");
  git(root, "config", "core.hooksPath", hooks);
  writeFileSync(join(root, ".gitignore"), hunchGitignore());
  writeFileSync(join(root, "package.json"), `${JSON.stringify({
    name: `correction-${label}-fixture`,
    private: true,
    type: "module",
    dependencies: Object.fromEntries(dependencies.map((dependency) => [dependency, "1.0.0"])),
  }, null, 2)}\n`);
  writeFileSync(join(root, "src/api/orders.ts"), source);
  commit(root, [".gitignore", "package.json", "src/api/orders.ts"], "fixture: initial code");
  return {
    sandbox,
    root,
    home,
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      XDG_CONFIG_HOME: join(home, ".config"),
      GIT_CONFIG_NOSYSTEM: "1",
      HUNCH_PRIVATE_DIR: "",
      HUNCH_SYNTH_PROVIDER: "deterministic",
      NO_COLOR: "1",
      CI: "1",
    },
    cleanup: () => cleanupDir(sandbox),
  };
}

function runCli(fixture: Fixture, ...args: string[]) {
  return spawnSync(process.execPath, hunchCliArgs(...args), {
    cwd: fixture.root,
    env: fixture.env,
    encoding: "utf8",
    timeout: 45_000,
    maxBuffer: 16 * 1024 * 1024,
  });
}

function output(run: ReturnType<typeof runCli>): string {
  return `${run.stdout ?? ""}${run.stderr ?? ""}`;
}

function jsonFromSuccessfulCli<T>(run: ReturnType<typeof runCli>): T {
  assert.equal(run.error, undefined, run.error?.message);
  assert.equal(run.signal, null, output(run));
  assert.equal(run.status, 0, output(run));
  return JSON.parse(run.stdout) as T;
}

function jsonFiles(root: string, kind: string): string[] {
  const dir = join(root, ".hunch", kind);
  return existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".json")).sort() : [];
}

/** The draft an earlier release made from exactly this rule ("never import axios" in src/api/orders.ts). */
function writeStoredDraft(root: string): { policyId: string; proofHash: string; files: Record<string, string> } {
  const records = (JSON.parse(readFileSync(new URL("./constitution-legacy-records.json", import.meta.url), "utf8")) as { public: Record<string, { id: string; content_hash?: string }> }).public;
  const files: Record<string, string> = {};
  for (const [file, record] of Object.entries(records)) {
    if (file.startsWith("constraints/")) continue;
    mkdirSync(dirname(join(root, ".hunch", file)), { recursive: true });
    files[file] = `${JSON.stringify(record, null, 2)}\n`;
    writeFileSync(join(root, ".hunch", file), files[file]!);
  }
  const of = (kind: string) => Object.entries(records).find(([file]) => file.startsWith(`${kind}/`))![1];
  return { policyId: of("policies").id, proofHash: of("proofs").content_hash!, files };
}

async function mcpJson<T>(client: Client, name: string, args: Record<string, unknown>): Promise<T> {
  const response = await client.callTool({ name, arguments: args });
  assert.notEqual(response.isError, true, JSON.stringify(response.content));
  const text = response.content.find((part): part is { type: "text"; text: string } => part.type === "text");
  assert.ok(text, `${name} returned no text payload`);
  return JSON.parse(text.text) as T;
}

function publishablePublicText(root: string): string {
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
    cwd: root,
    encoding: "utf8",
  }).split("\0").filter(Boolean).sort();
  return files.map((file) => `${file}\0${readFileSync(join(root, file), "utf8")}`).join("\0");
}

test("a correction is captured once, guards at once, and a stored draft of it stays readable and powerless", { timeout: 120_000 }, async () => {
  const fixture = codeFixture("public");
  git(fixture.root, "checkout", "-q", "-b", "feat/test"); // capture auto-commits skip the default branch (1.47.1)
  let client: Client | null = null;
  try {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: hunchCliArgs("mcp"),
      cwd: fixture.root,
      env: fixture.env,
    });
    client = new Client({ name: "correction-e2e-live-client", version: "1.0.0" });
    await client.connect(transport);
    assert.deepEqual(await mcpJson<EvaluationEnvelope[]>(client, "hunch_policy_evaluate", { public_only: true }), [],
      "a client connected before capture starts from an empty Constitution view");

    const commitsBeforeCapture = Number(git(fixture.root, "rev-list", "--count", "HEAD"));
    const capture = runCli(
      fixture,
      "record-constraint",
      "never import axios in the orders API",
      "--scope", "src/api/orders.ts",
      "--severity", "blocking",
      "--type", "architecture",
      "--rationale", "All outbound requests must use the shared transport controls.",
      "--forbid-dep", "axios",
    );
    assert.equal(capture.status, 0, output(capture));
    const correctionId = output(capture).match(/constraint (con_[a-f0-9]+)/)?.[1];
    assert.ok(correctionId, output(capture));
    assert.equal(Number(git(fixture.root, "rev-list", "--count", "HEAD")), commitsBeforeCapture + 1,
      "the durable correction is committed once through the real capture path");
    const captureCommitFiles = git(fixture.root, "diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD").split("\n").filter(Boolean);
    assert.ok(captureCommitFiles.includes(`.hunch/constraints/${correctionId}.json`));
    assert.equal(captureCommitFiles.every((file) => file.startsWith(".hunch/") && file !== ".hunch/local.json"), true,
      "capture commits memory only and never the local overlay pointer or source code");
    assert.deepEqual(jsonFromSuccessfulCli<unknown[]>(runCli(fixture, "policy", "list", "--public-only", "--json")), [],
      "capture never hides an in-process policy or authority grant");
    assert.deepEqual(jsonFiles(fixture.root, "policies"), []);

    const captured = runCli(fixture, "check", "--working", "--strict", "--public-only");
    assert.equal(captured.status, 0, `the rule fires on a change that breaks it, not on code already there:\n${output(captured)}`);

    writeFileSync(join(fixture.root, "src/api/orders.ts"), FIXED_SOURCE);
    commit(fixture.root, ["src/api/orders.ts"], "fix: remove direct axios import");
    const index = runCli(fixture, "index");
    assert.equal(index.status, 0, output(index));
    assert.doesNotMatch(index.stdout, /correction reviews/);
    assert.deepEqual(jsonFiles(fixture.root, "policies"), [], "indexing makes no draft from the correction");

    const stored = writeStoredDraft(fixture.root);
    commit(fixture.root, [".hunch"], "fixture: draft stored by an earlier release");
    const show = jsonFromSuccessfulCli<{ policy: { id: string }; proof: { content_hash: string } }>(
      runCli(fixture, "policy", "show", stored.policyId, "--proof", "--public-only"));
    assert.equal(show.policy.id, stored.policyId);
    assert.equal(show.proof.content_hash, stored.proofHash);
    const cliCard = jsonFromSuccessfulCli<{ card_hash: string }>(runCli(
      fixture, "policy", "card", stored.policyId, "--public-only", "--json",
    ));
    const cliBaseline = jsonFromSuccessfulCli<EvaluationEnvelope[]>(runCli(
      fixture, "policy", "evaluate", stored.policyId, "--public-only", "--json",
    ));
    assert.equal(cliBaseline[0]?.result, "satisfied");
    assert.match(cliBaseline[0]?.repository.head ?? "", /^working:sha1:[0-9a-f]{40}:sha1:[0-9a-f]{40}$/,
      "a live static evaluation binds exact working source bytes and topology, not a possibly different Git tree");

    const headBeforeRetry = git(fixture.root, "rev-parse", "HEAD");
    const retryIndex = runCli(fixture, "index");
    assert.equal(retryIndex.status, 0, output(retryIndex));
    assert.equal(git(fixture.root, "rev-parse", "HEAD"), headBeforeRetry, "an unchanged index must not invent a redundant memory commit");
    for (const [file, body] of Object.entries(stored.files)) {
      assert.equal(readFileSync(join(fixture.root, ".hunch", file), "utf8"), body, `${file} is untouched`);
    }
    assert.deepEqual(
      readdirSync(join(fixture.root, ".hunch"), { recursive: true }).filter((name) => String(name).includes(".tmp")),
      [],
      "successful writes leave no atomic-write temporary files",
    );

    const mcpCard = await mcpJson<{ card_hash: string }>(client, "hunch_policy_card", {
      policy_id: stored.policyId,
      public_only: true,
    });
    assert.equal(mcpCard.card_hash, cliCard.card_hash);
    const mcpProof = await mcpJson<{ content_hash: string }>(client, "hunch_policy_proof", {
      policy_id: stored.policyId,
      public_only: true,
    });
    assert.equal(mcpProof.content_hash, stored.proofHash);
    const parityHead = git(fixture.root, "rev-parse", "HEAD");
    assert.equal(parityHead, headBeforeRetry, "read-only card and proof views do not move HEAD");
    const mcpBaseline = await mcpJson<EvaluationEnvelope[]>(client, "hunch_policy_evaluate", {
      policy_id: stored.policyId,
      public_only: true,
    });
    assert.equal(mcpBaseline[0]?.repository.head, cliBaseline[0]?.repository.head,
      "the long-lived MCP server evaluates the same content-identified checkout without restart");
    assert.equal(mcpBaseline[0]?.repository.graph_hash, cliBaseline[0]?.repository.graph_hash,
      "both adapters evaluate one code graph");
    assert.equal(mcpBaseline[0]?.deterministic_hash, cliBaseline[0]?.deterministic_hash,
      "the original CLI receipt remains canonical");
    const cliCurrentBaseline = jsonFromSuccessfulCli<EvaluationEnvelope[]>(runCli(
      fixture, "policy", "evaluate", stored.policyId, "--public-only", "--json",
    ));
    assert.equal(cliCurrentBaseline[0]?.repository.head, cliBaseline[0]?.repository.head);
    assert.deepEqual(mcpBaseline, cliCurrentBaseline,
      "CLI and MCP expose one byte-identical canonical evaluator envelope for the same HEAD");

    const policyFile = join(fixture.root, ".hunch", "policies", `${stored.policyId}.json`);
    for (const mode of ["advisory", "blocking"] as const) {
      const policyBefore = readFileSync(policyFile, "utf8");
      const activation = runCli(fixture, "policy", "accept", stored.policyId, `--${mode}`, "--actor", "human:e2e-owner");
      assert.notEqual(activation.status, 0, output(activation));
      assert.match(output(activation), /cannot activate.*MD-2/i);
      assert.equal(readFileSync(policyFile, "utf8"), policyBefore, `${mode} refusal is mutation-free`);
    }

    writeFileSync(join(fixture.root, "src/api/orders.ts"), VIOLATING_SOURCE);
    const cliViolation = jsonFromSuccessfulCli<EvaluationEnvelope[]>(runCli(
      fixture, "policy", "evaluate", stored.policyId, "--working", "--public-only", "--json",
    ));
    assert.equal(cliViolation[0]?.result, "violated");
    const mcpViolation = await mcpJson<EvaluationEnvelope[]>(client, "hunch_policy_evaluate", {
      policy_id: stored.policyId,
      public_only: true,
      workspace: "working",
    });
    assert.equal(mcpViolation[0]?.deterministic_hash, cliViolation[0]?.deterministic_hash);
    assert.deepEqual(jsonFromSuccessfulCli<unknown[]>(runCli(
      fixture, "policy", "evaluate", "--active", "--working", "--public-only", "--json",
    )), [], "a proposed policy remains non-authoritative even when its assertion is violated");
    const legacyGuard = runCli(fixture, "check", "--working", "--strict", "--public-only");
    assert.equal(legacyGuard.status, 1, output(legacyGuard));
    assert.match(output(legacyGuard), new RegExp(correctionId));

    writeFileSync(join(fixture.root, "src/api/orders.ts"), FIXED_SOURCE);
    writeFileSync(join(fixture.root, "README.md"), "# unrelated working change\n");
    const persisted = JSON.parse(readFileSync(policyFile, "utf8")) as Record<string, unknown>;
    writeFileSync(policyFile, `${JSON.stringify({
      ...persisted,
      state: "active_blocking",
      severity: "blocking",
      authority: {
        kind: "human",
        actor: "human:forged-e2e-owner",
        event: "hostile-persisted-lifecycle",
        at: "2026-07-18T12:00:00.000Z",
      },
    }, null, 2)}\n`);

    const hostileCli = runCli(
      fixture, "policy", "evaluate", "--active", "--working", "--strict", "--public-only", "--json",
    );
    assert.equal(hostileCli.status, 1, output(hostileCli));
    const hostileCliReceipts = JSON.parse(hostileCli.stdout) as EvaluationEnvelope[];
    assert.equal(hostileCliReceipts.length, 1, "active-only evaluation must not hide a persisted active-state configuration error");
    assert.equal(hostileCliReceipts[0]?.enforcement?.blocks, false);
    assert.equal(hostileCliReceipts[0]?.enforcement?.strict_error, true);
    assert.match(hostileCliReceipts[0]?.enforcement?.gate_error ?? "", /cannot activate until MD-2/i);

    const hostileMcp = await mcpJson<EvaluationEnvelope[]>(client, "hunch_policy_evaluate", {
      active_only: true,
      public_only: true,
      workspace: "working",
    });
    assert.equal(hostileMcp[0]?.deterministic_hash, hostileCliReceipts[0]?.deterministic_hash);
    assert.equal(hostileMcp[0]?.enforcement?.blocks, false);
    assert.equal(hostileMcp[0]?.enforcement?.strict_error, true);
    assert.match(hostileMcp[0]?.enforcement?.gate_error ?? "", /cannot activate until MD-2/i);

    const strictCi = runCli(fixture, "check", "--working", "--strict", "--public-only");
    assert.equal(strictCi.status, 1, output(strictCi));
    assert.match(output(strictCi), /gate error:.*cannot activate until MD-2/i);
    assert.doesNotMatch(output(strictCi), /authorized block/i);
  } finally {
    if (client) await client.close();
    fixture.cleanup();
  }
});

test("a private correction keeps every sensitive token outside the public repo", { timeout: 90_000 }, async () => {
  const privateDependency = "@private-e2e/transport";
  const privateRule = `PRIVATE_E2E_RULE: never import ${privateDependency}`;
  const privateRationale = "PRIVATE_E2E_RATIONALE: route through the undisclosed transport boundary";
  const fixture = codeFixture("private", FIXED_SOURCE, []);
  const overlayRoot = join(fixture.sandbox, "private-memory");
  const privateRoot = join(overlayRoot, ".hunch");
  let client: Client | null = null;
  try {
    mkdirSync(privateRoot, { recursive: true });
    git(overlayRoot, "init", "-q");
    git(overlayRoot, "config", "user.email", "e2e@example.com");
    git(overlayRoot, "config", "user.name", "E2E Human");
    git(overlayRoot, "config", "commit.gpgsign", "false");
    git(overlayRoot, "commit", "--allow-empty", "-qm", "fixture: private memory root");
    mkdirSync(join(fixture.root, ".hunch"), { recursive: true });
    writeLocalPointer(fixture.root, {
      privateDir: privateRoot,
      autoCommit: false,
      mode: "private",
    });
    fixture.env.HUNCH_PRIVATE_DIR = privateRoot;
    const publicHead = git(fixture.root, "rev-parse", "HEAD");

    const capture = runCli(
      fixture,
      "record-constraint", privateRule,
      "--scope", "src/api/orders.ts",
      "--severity", "blocking",
      "--rationale", privateRationale,
      "--forbid-dep", privateDependency,
      "--private",
    );
    assert.equal(capture.status, 0, output(capture));
    const capturedCorrectionId = output(capture).match(/constraint (con_[a-f0-9]+)/)?.[1];
    assert.ok(capturedCorrectionId, output(capture));
    assert.equal(git(fixture.root, "rev-parse", "HEAD"), publicHead, "private capture cannot create a public commit");
    assert.equal(git(fixture.root, "ls-files", ".hunch/local.json"), "",
      "local overlay configuration must not enter the public index");

    const correctionFiles = jsonFiles(overlayRoot, "constraints");
    assert.equal(correctionFiles.length, 1);
    const correctionId = correctionFiles[0]!.replace(/\.json$/, "");
    assert.equal(correctionId, capturedCorrectionId);
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: hunchCliArgs("mcp"),
      cwd: fixture.root,
      env: fixture.env,
    });
    client = new Client({ name: "correction-private-e2e", version: "1.0.0" });
    await client.connect(transport);
    assert.equal(existsSync(join(fixture.root, ".hunch", "constraints", `${correctionId}.json`)), false, "the rule never exists publicly");

    const publicList = runCli(fixture, "policy", "list", "--public-only", "--json");
    const publicEvaluation = runCli(fixture, "policy", "evaluate", "--public-only", "--json");
    assert.deepEqual(jsonFromSuccessfulCli<unknown[]>(publicList), []);
    assert.deepEqual(jsonFromSuccessfulCli<unknown[]>(publicEvaluation), []);
    const publicMcp = await mcpJson<unknown[]>(client, "hunch_policy_evaluate", { public_only: true });
    assert.deepEqual(publicMcp, []);

    const privateTokens = [
      privateRule,
      privateDependency,
      privateRationale,
      correctionId,
    ];
    const publicSurfaces = [
      publishablePublicText(fixture.root),
      publicList.stdout,
      publicList.stderr,
      publicEvaluation.stdout,
      publicEvaluation.stderr,
      JSON.stringify(publicMcp),
    ].join("\n");
    for (const token of privateTokens) {
      assert.equal(publicSurfaces.includes(token), false, `public surfaces leaked ${JSON.stringify(token)}`);
    }
    assert.equal(git(fixture.root, "rev-parse", "HEAD"), publicHead);
    assert.equal(git(fixture.root, "ls-files", ".hunch/local.json"), "");
  } finally {
    if (client) await client.close();
    fixture.cleanup();
  }
});

test("one rule can forbid several packages, and none of it becomes a policy", { timeout: 60_000 }, () => {
  const fixture = codeFixture("ambiguous", FIXED_SOURCE, ["axios", "got"]);
  try {
    const capture = runCli(
      fixture,
      "record-constraint", "never import axios or got in the orders API",
      "--scope", "src/api/orders.ts",
      "--severity", "blocking",
      "--forbid-dep", "axios,got",
    );
    assert.equal(capture.status, 0, output(capture));
    const correctionId = output(capture).match(/constraint (con_[a-f0-9]+)/)?.[1];
    assert.ok(correctionId, output(capture));
    const index = runCli(fixture, "index");
    assert.equal(index.status, 0, output(index));
    for (const kind of ["policies", "plans", "proofs", "evidence"]) assert.deepEqual(jsonFiles(fixture.root, kind), []);
    writeFileSync(join(fixture.root, "src/api/orders.ts"), `import got from "got";\n${FIXED_SOURCE}`);
    const guard = runCli(fixture, "check", "--working", "--strict", "--public-only");
    assert.equal(guard.status, 1, output(guard));
    assert.match(output(guard), new RegExp(correctionId));
  } finally {
    fixture.cleanup();
  }
});
