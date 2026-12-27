/** What a person signed in a decision or a policy still counts in the change that takes it away:
 *  dropping it and breaking it in one go fails, dropping it alone passes and is named. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ConstitutionService } from "../src/constitution/service.js";
import { hunchPaths } from "../src/core/paths.js";
import { indexRepo } from "../src/extractors/indexer.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { cleanupDir } from "./fixtures.js";

const CLI = resolve("src/cli/index.ts");
const TSX = pathToFileURL(resolve("node_modules/tsx/dist/loader.mjs")).href;
const signed = { source: "human_confirmed", confidence: 1, evidence: [] };
const unsigned = { source: "agent_recorded", confidence: 0.6, evidence: [] };

function repo() {
  const root = mkdtempSync(join(tmpdir(), "hunch-guard-dec-"));
  const git = (...args: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "gc.auto=0", ...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const write = (file: string, text: string): void => { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text); };
  const decision = (id: string, extra: Record<string, unknown> = {}): void => write(`.hunch/decisions/${id}.json`, JSON.stringify({
    id, title: `choice ${id}`, status: "accepted", decision: "Plain functions", alternatives_rejected: ["lodash"], related_files: ["src/a.ts"],
    rejected_tripwires: [{ alternative: "lodash", scope: ["src/**"], forbids: { deps: ["lodash"], symbols: [], patterns: [] }, provenance: signed }],
    provenance: signed, date: "2026-01-01T00:00:00.000Z", ...extra,
  }, null, 2) + "\n");
  const commit = (msg = "c"): void => { git("add", "-A"); git("commit", "-q", "-m", msg); };
  const cli = (...args: string[]) => {
    const r = spawnSync(process.execPath, ["--import", TSX, CLI, ...args], { cwd: root, encoding: "utf8", env: { ...process.env, HUNCH_PRIVATE_DIR: "", HUNCH_PERSON_TOKEN: "" } });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  git("init", "-q", "-b", "main");
  write(".gitignore", ".hunch/hunch.sqlite*\n.hunch-cache/\n");
  write(".hunch/manifest.json", '{"schema_version": 1}\n');
  return { root, git, write, decision, commit, cli };
}
type Repo = ReturnType<typeof repo>;
function withRepo(fn: (r: Repo) => void): void { const r = repo(); try { fn(r); } finally { cleanupDir(r.root); } }

const strict = ["check", "--base", "main", "--strict", "--public-only"];
const useLodash = (r: Repo): void => r.write("src/a.ts", 'import _ from "lodash";\nexport const a = _;\n');

test("a change that drops or weakens a signed decision and brings back what it rejected fails", () => withRepo((r) => {
  r.decision("dec_a");
  r.write("src/a.ts", "export const a = 1;\n");
  r.commit();
  const ways: Array<[string, RegExp, () => void]> = [
    ["removed", /removes it/, () => rmSync(join(r.root, ".hunch/decisions/dec_a.json"))],
    ["emptied", /makes it check for less/, () => r.decision("dec_a", { rejected_tripwires: [] })],
    ["ended", /ends it/, () => r.decision("dec_a", { status: "rejected" })],
    ["corrupt", /leaves its record unreadable/, () => r.write(".hunch/decisions/dec_a.json", "{ not json")],
    ["replaced", /replaces it with .*choice dec_b/, () => { r.decision("dec_a", { status: "superseded", superseded_by: "dec_b" }); r.decision("dec_b", { rejected_tripwires: [], supersedes: "dec_a", provenance: unsigned }); }],
  ];
  for (const [name, says, change] of ways) {
    r.git("checkout", "-q", "-B", `b-${name}`, "main");
    change();
    useLodash(r);
    r.commit(name);
    const res = r.cli(...strict);
    assert.equal(res.code, 1, `${name}: ${res.out}`);
    assert.match(res.out, says, name);
    assert.match(res.out, /in a change of its own first/, name);
  }
  assert.equal(r.cli("check", "--commit", "b-removed", "--strict").code, 1);
}));

test("dropping a signed decision alone passes and is named; a signed replacement may come with its code", () => withRepo((r) => {
  r.decision("dec_a");
  r.write("src/a.ts", "export const a = 1;\n");
  r.commit();
  r.git("checkout", "-q", "-b", "alone");
  rmSync(join(r.root, ".hunch/decisions/dec_a.json"));
  r.commit();
  const alone = r.cli(...strict);
  assert.equal(alone.code, 0, alone.out);
  assert.match(alone.out, /removes it.*choice dec_a/);
  r.git("checkout", "-q", "-b", "changed-mind", "main");
  r.decision("dec_a", { status: "superseded", superseded_by: "dec_b" });
  r.decision("dec_b", { rejected_tripwires: [], supersedes: "dec_a" });
  useLodash(r);
  r.commit();
  const changed = r.cli(...strict);
  assert.equal(changed.code, 0, changed.out);
  assert.match(changed.out, /replaces it with/);
}));

test("an edit that keeps what a signed decision checks says nothing", () => withRepo((r) => {
  r.decision("dec_a");
  r.write("src/a.ts", "export const a = 1;\n");
  r.commit();
  r.git("checkout", "-q", "-b", "b");
  r.decision("dec_a", { context: "a clearer story" });
  r.write("src/a.ts", "export const a = 2;\n");
  r.commit();
  const res = r.cli(...strict);
  assert.equal(res.code, 0, res.out);
  assert.doesNotMatch(res.out, /takes away|dec_a/i);
}));

test("a signed decision's structure check counts in the change that removes it", () => withRepo((r) => {
  r.decision("dec_a", { rejected_tripwires: [], conformance: [{ assert: "exists", subject: "keepMe" }] });
  r.write("src/a.ts", "export function keepMe() { return 1; }\n");
  r.commit();
  r.git("checkout", "-q", "-b", "b");
  rmSync(join(r.root, ".hunch/decisions/dec_a.json"));
  r.commit();
  assert.equal(r.cli(...strict).code, 0, "removed alone");
  r.write("src/a.ts", "export function other() { return 1; }\n");
  r.commit();
  const res = r.cli(...strict);
  assert.equal(res.code, 1, res.out);
  assert.match(res.out, /removes it/);
}));

test("the assistant's merge verdict checks the structure too, also for a decision the change removes", { timeout: 60_000 }, async () => {
  const r = repo();
  let client: Client | undefined;
  try {
    r.decision("dec_a", { rejected_tripwires: [], conformance: [{ assert: "exists", subject: "keepMe" }] });
    r.write("src/a.ts", "export function keepMe() { return 1; }\n");
    r.commit();
    r.git("checkout", "-q", "-b", "b");
    client = new Client({ name: "verdict-test", version: "1.0.0" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: ["--import", TSX, CLI, "mcp"], cwd: r.root, env: { ...process.env, HUNCH_PRIVATE_DIR: "", HUNCH_PERSON_TOKEN: "" } as Record<string, string> }));
    const verdict = async (): Promise<string> => ((await client!.callTool({ name: "hunch_merge_verdict", arguments: { base: "main" } })).content as Array<{ text: string }>).map((c) => c.text).join("\n");
    r.write("src/a.ts", "export function other() { return 1; }\n");
    r.commit();
    assert.match(await verdict(), /BLOCK[\s\S]*dec_a "choice dec_a": keepMe/);
    rmSync(join(r.root, ".hunch/decisions/dec_a.json"));
    r.commit();
    assert.match(await verdict(), /BLOCK[\s\S]*dec_a "choice dec_a": keepMe/, "gone with the change that breaks it");
    r.write("src/a.ts", "export function keepMe() { return 2; }\n");
    r.commit();
    assert.doesNotMatch(await verdict(), /BLOCK|structure/);
  } finally { await client?.close(); cleanupDir(r.root); }
});

test("a blocking policy counts in the change that removes it", () => withRepo((r) => {
  r.write("src/db.ts", "export function dbQuery(sql) { return sql; }\n");
  r.write("src/service.ts", 'import { dbQuery } from "./db.js";\nexport function fetchOrders(u) { return dbQuery(u); }\n');
  r.write("src/api.ts", 'import { fetchOrders } from "./service.js";\nexport function listOrders(u) { return fetchOrders(u); }\n');
  r.decision("dec_p", { topic: "orders.boundary", rejected_tripwires: [], related_files: ["src/api.ts", "src/service.ts", "src/db.ts"], conformance: [{ assert: "not-calls", subject: "listOrders", object: "dbQuery" }] });
  r.commit();
  const store = new HunchStore(hunchPaths(r.root));
  let id: string;
  try {
    store.json.ensureDirs();
    indexRepo(store, r.root, { churn: false });
    store.reindex();
    const service = new ConstitutionService(store, r.root);
    id = service.compile("dec_p", { through: "fetchOrders", now: "2026-07-10T10:00:00.000Z" }).id;
    service.prove(id, { now: "2026-07-10T10:01:00.000Z" });
    service.approve(id, "blocking", "human:owner", { now: "2026-07-10T10:02:00.000Z" });
  } finally { store.close(); }
  r.decision("dec_p", { topic: "orders.boundary", rejected_tripwires: [], related_files: ["src/api.ts"] }); // only the policy checks it now
  r.commit("policy");
  const policy = join(r.root, `.hunch/policies/${id}.json`);
  r.git("checkout", "-q", "-B", "b");
  rmSync(policy);
  r.commit();
  const alone = r.cli(...strict);
  assert.equal(alone.code, 0, alone.out);
  assert.match(alone.out, /removes it/);
  const breakIt = (): void => r.write("src/api.ts", 'import { dbQuery } from "./db.js";\nexport function listOrders(u) { return dbQuery(u); }\n');
  breakIt();
  r.commit();
  const both = r.cli(...strict);
  assert.equal(both.code, 1, both.out);
  assert.match(both.out, /removes it; to drop a policy/);
  r.git("checkout", "-q", "-B", "kept", "main");
  const was = JSON.parse(readFileSync(policy, "utf8")) as Record<string, unknown>;
  writeFileSync(policy, JSON.stringify({ ...was, state: "retired" }, null, 2) + "\n");
  breakIt();
  r.commit();
  const off = r.cli(...strict);
  assert.equal(off.code, 1, off.out);
}));
