import { cleanupDir, writeLocalPointer } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { tmpdir } from "node:os";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { buildCorrectionConstraint } from "../src/core/correction.js";
import type { Decision } from "../src/core/types.js";
import { hunchPaths } from "../src/core/paths.js";
import { indexRepo } from "../src/extractors/indexer.js";
import { HunchStore } from "../src/store/hunchStore.js";
// These suites exercise specialist MCP tool groups; the everyday default hides them (src/mcp/toolset.ts).
process.env.HUNCH_MCP_TOOLS = "all";

const NOW = "2026-07-17T10:00:00.000Z";
const PROJECT_ROOT = process.cwd();
const TSX = join(PROJECT_ROOT, "node_modules/tsx/dist/cli.mjs");
const CLI = join(PROJECT_ROOT, "src/cli/index.ts");

type PrivatePacket = { rule: string; decision: string; policy: string; plans: string[]; proof: string };

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function initializeRepo(root: string): void {
  git(root, "init", "-q");
  git(root, "config", "user.email", "test@example.com");
  git(root, "config", "user.name", "Test Human");
}

function publishablePublicText(root: string): string {
  const names = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
    cwd: root,
    encoding: "utf8",
  }).split("\0").filter(Boolean).sort();
  return names.map((name) => `${name}\0${readFileSync(join(root, name), "utf8")}`).join("\0");
}

function assertExactZero(label: string, text: string, privateTokens: readonly string[]): void {
  for (const token of privateTokens) {
    assert.equal(text.includes(token), false, `${label} leaked exact private token ${JSON.stringify(token)}`);
  }
}

/** Compile and prove one policy from the private decision, through the CLI, and check where it landed. */
function privatePacket(fixture: ReturnType<typeof privateFixture>): PrivatePacket {
  const run = (...args: string[]): string => {
    const result = spawnSync(process.execPath, [TSX, CLI, ...args], { cwd: fixture.root, env: fixture.env, encoding: "utf8" });
    assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
    return result.stdout;
  };
  const policy = run("policy", "compile", fixture.decisionId).match(/compiled (pol_[a-f0-9]+)/)?.[1];
  assert.ok(policy);
  const proof = run("policy", "prove", policy).match(/proof: (proof_[a-f0-9]+)/)?.[1];
  assert.ok(proof);
  const plans = readdirSync(join(fixture.privateRoot, "plans")).map((name) => name.replace(/\.json$/, ""));
  assert.ok(plans.length > 0);
  const packet = { rule: fixture.correctionId, decision: fixture.decisionId, policy, plans, proof };
  for (const [kind, id] of [["constraints", packet.rule], ["decisions", packet.decision], ["policies", policy], ["proofs", proof], ...plans.map((id) => ["plans", id])] as const) {
    const file = join(fixture.privateRoot, kind!, `${id}.json`);
    assert.ok(existsSync(file), `${kind}/${id} exists in the standalone private overlay`);
    assert.equal(existsSync(join(fixture.root, ".hunch", kind!, `${id}.json`)), false, `${kind}/${id} never exists in the public home`);
    const dataClass = (JSON.parse(readFileSync(file, "utf8")) as { data_class?: string }).data_class;
    if (kind !== "constraints" && kind !== "decisions") assert.equal(dataClass, "private");
  }
  return packet;
}

const privateTokens = (fixture: ReturnType<typeof privateFixture>, packet: PrivatePacket): string[] =>
  [fixture.ruleSentinel, fixture.dependencySentinel, fixture.rationaleSentinel, packet.rule, packet.decision, packet.policy, packet.proof, ...packet.plans];

function privateFixture(label: string, autoCommit = false): {
  root: string;
  overlayRoot: string;
  privateRoot: string;
  ruleSentinel: string;
  dependencySentinel: string;
  rationaleSentinel: string;
  correctionId: string;
  decisionId: string;
  env: NodeJS.ProcessEnv;
  cleanup: () => void;
} {
  const root = mkdtempSync(join(tmpdir(), `hunch-private-${label}-public-`));
  const overlayRoot = mkdtempSync(join(tmpdir(), `hunch-private-${label}-overlay-`));
  const privateRoot = join(overlayRoot, ".hunch");
  initializeRepo(root);
  initializeRepo(overlayRoot);
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src/orders.ts"), "export function listOrders(user: string) { return user; }\n");
  writeFileSync(join(root, ".gitignore"), ".hunch/hunch.sqlite*\n.hunch/local.json\n");
  git(root, "add", "src/orders.ts", ".gitignore");
  git(root, "commit", "-qm", "fixture: public source");
  git(overlayRoot, "commit", "--allow-empty", "-qm", "fixture: standalone private overlay");

  const initial = new HunchStore(hunchPaths(root));
  initial.json.ensureDirs();
  indexRepo(initial, root, { churn: false });
  initial.reindex();
  initial.close();

  mkdirSync(privateRoot, { recursive: true });
  writeLocalPointer(root, {
    privateDir: privateRoot,
    autoCommit,
    mode: "private",
  });
  const ruleSentinel = `PRIVATE_${label.toUpperCase()}_RULE_SENTINEL: never import @private-${label}/transport`;
  const dependencySentinel = `@private-${label}/transport`;
  const rationaleSentinel = `PRIVATE_${label.toUpperCase()}_RATIONALE_SENTINEL`;
  const decisionId = `dec_private_${label}`;
  const configured = new HunchStore(hunchPaths(root));
  const correction = buildCorrectionConstraint({
    rule: ruleSentinel,
    scope_hint_file: "src/orders.ts",
    severity: "blocking",
    rationale: rationaleSentinel,
    knownDeps: [dependencySentinel],
    vouched: true,
  }, NOW);
  configured.putPrivate("constraints", correction);
  configured.putPrivate("decisions", {
    id: decisionId, title: ruleSentinel, topic: `private.${label}`, status: "accepted", context: rationaleSentinel,
    decision: dependencySentinel, consequences: [], alternatives_rejected: [], rejected_tripwires: [], related_components: [],
    related_files: ["src/orders.ts"], supersedes: null, superseded_by: null, caused_by_bug: null, commit: null,
    valid_from: NOW, valid_to: null, retired: { symbols: [], deps: [] },
    conformance: [{ assert: "exists", subject: "src/orders.ts:listOrders", transitive: false }],
    provenance: { source: "human_confirmed", confidence: 1, evidence: ["fixture"] }, date: NOW,
  } as Decision);
  configured.reindex();
  configured.close();

  assert.equal(realpathSync.native(git(root, "rev-parse", "--show-toplevel")), realpathSync.native(root));
  assert.equal(realpathSync.native(git(overlayRoot, "rev-parse", "--show-toplevel")), realpathSync.native(overlayRoot));
  assert.notEqual(realpathSync.native(root), realpathSync.native(overlayRoot));
  assert.match(relative(root, privateRoot), /^\.\.(?:[\\/]|$)/, "private home is outside the public repository");

  return {
    root,
    overlayRoot,
    privateRoot,
    ruleSentinel,
    dependencySentinel,
    rationaleSentinel,
    correctionId: correction.id,
    decisionId,
    env: { ...process.env, HUNCH_PRIVATE_DIR: privateRoot, HUNCH_SYNTH_PROVIDER: "deterministic" },
    cleanup: () => {
      cleanupDir(root);
      cleanupDir(overlayRoot);
    },
  };
}

test("a private rule and its policy live only in the standalone overlay; public CLI output and history stay clean", () => {
  const fixture = privateFixture("cli", true);
  try {
    const tokens = privateTokens(fixture, privatePacket(fixture));
    const publicList = spawnSync(process.execPath, [TSX, CLI, "policy", "list", "--public-only", "--json"], {
      cwd: fixture.root,
      env: fixture.env,
      encoding: "utf8",
    });
    assert.equal(publicList.status, 0, publicList.stderr);
    assert.deepEqual(JSON.parse(publicList.stdout), []);
    const publicEvaluation = spawnSync(process.execPath, [TSX, CLI, "policy", "evaluate", "--public-only", "--json"], {
      cwd: fixture.root,
      env: fixture.env,
      encoding: "utf8",
    });
    assert.equal(publicEvaluation.status, 0, publicEvaluation.stderr);
    assert.deepEqual(JSON.parse(publicEvaluation.stdout), []);
    assertExactZero("public CLI outputs", `${publicList.stdout}\n${publicList.stderr}\n${publicEvaluation.stdout}\n${publicEvaluation.stderr}`, tokens);
    assertExactZero("public publishable files after the CLI writes", publishablePublicText(fixture.root), tokens);
    assertExactZero("public Git history after the CLI writes", git(fixture.root, "log", "--all", "-p", "--format=%H%n%s"), tokens);
  } finally {
    fixture.cleanup();
  }
});

test("a private rule and its policy never show in public MCP output or history", async () => {
  const fixture = privateFixture("mcp", true);
  let client: Client | null = null;
  try {
    const tokens = privateTokens(fixture, privatePacket(fixture));
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [TSX, CLI, "mcp"],
      cwd: fixture.root,
      env: fixture.env as Record<string, string>,
    });
    client = new Client({ name: "private-correction-interface-test", version: "1.0.0" });
    await client.connect(transport);
    const candidates = await client.callTool({ name: "hunch_policy_candidates", arguments: { public_only: true } });
    const escalations = await client.callTool({ name: "hunch_escalations", arguments: {} });
    const evaluations = await client.callTool({ name: "hunch_policy_evaluate", arguments: { public_only: true } });
    const publicMcpOutput = [candidates, escalations, evaluations]
      .flatMap((result) => result.content)
      .filter((part): part is { type: "text"; text: string } => part.type === "text")
      .map((part) => part.text)
      .join("\n");
    assert.match(publicMcpOutput, /No Constitution policy candidates/);
    assert.match(publicMcpOutput, /Nothing needs a human decision/);
    assertExactZero("public MCP outputs", publicMcpOutput, tokens);
    assertExactZero("public publishable files after the CLI writes", publishablePublicText(fixture.root), tokens);
    assertExactZero("public Git history after the CLI writes", git(fixture.root, "log", "--all", "-p", "--format=%H%n%s"), tokens);
  } finally {
    if (client) await client.close();
    fixture.cleanup();
  }
});
