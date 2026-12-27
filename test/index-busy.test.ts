import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { sweepLeftoverWrites } from "../src/core/io.js";
import { hunchPaths } from "../src/core/paths.js";
import { edgeId, symbolId } from "../src/core/ids.js";
import { ConstraintSchema, extracted, type Edge, type Symbol } from "../src/core/types.js";
import { attributeCalls, type ParsedFile } from "../src/extractors/parse.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { closeFirst, tidyUp } from "./fixtures.js";

const cli = (cwd: string, ...args: string[]) => spawnSync(process.execPath, [
  join(process.cwd(), "node_modules/tsx/dist/cli.mjs"), join(process.cwd(), "src/cli/index.ts"), ...args,
], { cwd, encoding: "utf8", env: { ...process.env, HUNCH_PRIVATE_DIR: "", HUNCH_SYNTH_PROVIDER: "deterministic", NO_COLOR: "1" } });

/** A repository with one signed rule against `left-pad` and an index that is behind its records. */
function guarded(t: TestContext): { root: string; git: (...args: string[]) => string } {
  const root = mkdtempSync(join(tmpdir(), "hunch-busy-"));
  tidyUp(t, root);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" });
  git("init", "-q");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@example.invalid");
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/pay.ts"), "export function pay() { return 1; }\n");
  const store = new HunchStore(hunchPaths(root));
  store.json.ensureDirs();
  store.reindex();
  store.json.put("constraints", ConstraintSchema.parse({
    id: "con_nopad", statement: "Never use left-pad", scope: ["src/**"], severity: "blocking", forbids: { deps: ["left-pad"], symbols: [], patterns: [] },
    provenance: { source: "human_confirmed", confidence: 1, evidence: [], last_verified: "2026-01-01T00:00:00.000Z" },
  }));
  store.close();
  git("add", "src");
  git("commit", "-qm", "start");
  return { root, git };
}
/** Another process that holds the index for as long as the test runs. */
async function hold(t: TestContext, root: string): Promise<void> {
  const child = spawn(process.execPath, ["-e", `const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(".hunch/hunch.sqlite");d.exec("PRAGMA busy_timeout=5000");d.exec("BEGIN IMMEDIATE");console.log("held");setInterval(()=>{},1000);`], { cwd: root, stdio: ["ignore", "pipe", "ignore"] });
  const gone = new Promise((done) => child.once("exit", done));
  closeFirst(t, async () => { child.kill("SIGKILL"); await gone; });
  await new Promise<void>((ready, reject) => { child.stdout!.once("data", () => ready()); child.once("exit", () => reject(new Error("the holder ended"))); });
}

test("a strict check still finds a broken rule while another process holds the index, without waiting for it", async (t) => {
  const { root, git } = guarded(t);
  writeFileSync(join(root, "src/pay.ts"), 'import pad from "left-pad";\nexport function pay() { return pad("1"); }\n');
  git("add", "src");
  await hold(t, root);
  const started = Date.now();
  const check = cli(root, "check", "--staged", "--strict");
  assert.equal(check.status, 1, check.stdout + check.stderr);
  assert.match(check.stdout, /con_nopad/);
  assert.match(check.stderr, /another Hunch process is using this project's index/);
  assert.ok(Date.now() - started < 25_000, `${Date.now() - started} ms`);
});

test("a commit's decision is recorded while another process holds the index", async (t) => {
  const { root, git } = guarded(t);
  writeFileSync(join(root, "src/pay.ts"), "export function pay() { return 2; }\nexport function refund() { return pay(); }\n");
  git("add", "src");
  git("commit", "-qm", "Refund through pay because two paths drifted apart\n\nA second implementation was rejected: it missed the fee.");
  await hold(t, root);
  const sync = cli(root, "sync", "HEAD");
  assert.equal(sync.status, 0, sync.stdout + sync.stderr);
  assert.ok(readdirSync(join(root, ".hunch/decisions")).filter((f) => f.endsWith(".json")).length > 0, sync.stdout + sync.stderr);
});

test("an index that cannot be updated now is updated by the next reader", async (t) => {
  const { root } = guarded(t);
  const holder = spawn(process.execPath, ["-e", `const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(".hunch/hunch.sqlite");d.exec("BEGIN IMMEDIATE");console.log("held");setInterval(()=>{},1000);`], { cwd: root, stdio: ["ignore", "pipe", "ignore"] });
  closeFirst(t, () => holder.kill("SIGKILL"));
  await new Promise<void>((ready) => holder.stdout!.once("data", () => ready()));
  const store = new HunchStore(hunchPaths(root));
  closeFirst(t, () => store.close());
  store.indexWaitMs = 100;
  let busy = 0;
  store.onIndexBusy = () => { busy++; };
  assert.equal(store.reindexIfMoved(), false);
  assert.equal(store.reindex().counts.constraints, 1);
  assert.equal(busy, 2);
  assert.equal(store.indexBehind, true, "a long-lived reader knows to try again");
  const gone = new Promise((done) => holder.once("exit", done));
  holder.kill("SIGKILL");
  await gone;
  assert.equal(store.reindexIfMoved(), true);
  assert.equal(store.indexBehind, false);
  assert.equal(store.rankedSearch("left-pad", 5)[0]?.ref, "con_nopad");
});

test("temp files of killed writes go, those of a live or recent writer stay", (t) => {
  const { root } = guarded(t);
  const dir = join(root, ".hunch/symbols");
  mkdirSync(dir, { recursive: true });
  const ended = spawnSync(process.execPath, ["-e", ""]).pid;
  const put = (name: string, hoursAgo: number): void => {
    writeFileSync(join(dir, name), "[");
    const at = new Date(Date.now() - hoursAgo * 3_600_000);
    utimesSync(join(dir, name), at, at);
  };
  put(`index.json.tmp${ended}.1`, 2);
  put(`index.json.tmp${ended}.2`, 0);
  put(`index.json.tmp${process.pid}.3`, 2);
  put(`index.json.tmp${process.pid}.4`, 48);
  put("notes.tmp", 48);
  put("index.json", 48);
  const store = new HunchStore(hunchPaths(root));
  closeFirst(t, () => store.close());
  assert.equal(store.sweepLeftovers(), 2);
  assert.deepEqual(readdirSync(dir).sort(), ["index.json", "notes.tmp", `index.json.tmp${ended}.2`, `index.json.tmp${process.pid}.3`].sort());
  assert.equal(sweepLeftoverWrites([join(root, "nowhere")]), 0);
  put(`index.json.tmp${ended}.1`, 2);
  writeFileSync(join(dir, "index.json"), "[]");
  assert.equal(cli(root, "index", "--no-auto-commit").status, 0);
  assert.ok(!existsSync(join(dir, `index.json.tmp${ended}.1`)), "an index run cleans up");
  assert.ok(readFileSync(join(dir, "index.json"), "utf8").includes("pay"));
});

test("dependents of a file with thousands of functions are found in one walk, the same ones", (t) => {
  const root = mkdtempSync(join(tmpdir(), "hunch-many-"));
  tidyUp(t, root);
  const store = new HunchStore(hunchPaths(root));
  closeFirst(t, () => store.close());
  store.json.ensureDirs();
  const COUNT = 6000;
  const symbol = (file: string, name: string): Symbol => ({
    schema: "hunch.symbol/1", id: symbolId(file, name, "function"), name, kind: "function", file, line: 1, signature: "", language: "typescript", component: null,
    metrics: { loc: 1, fan_in: 0, fan_out: 0, churn_90d: 0 }, provenance: extracted(1, [file]),
  } as unknown as Symbol);
  const calls = (from: Symbol, to: Symbol): Edge => ({ schema: "hunch.edge/1", id: edgeId(from.id, to.id, "calls"), from: from.id, to: to.id, type: "calls", reason: "", strength: 1, provenance: extracted(1, []), environment: null, metadata: {} } as Edge);
  const generated = Array.from({ length: COUNT }, (_, i) => symbol("src/gen.ts", `gen${i}`));
  const users = Array.from({ length: 30 }, (_, i) => symbol(`src/u${i}.ts`, `use${i}`));
  const edges = [
    ...generated.slice(1).map((s, i) => calls(generated[i]!, s)),
    ...users.map((u, i) => calls(u, i < 10 ? generated[i * 7]! : users[i - 10]!)),
  ];
  store.json.replaceAll("symbols", [...generated, ...users]);
  store.json.replaceAll("edges", edges);
  store.reindex();
  const ids = generated.map((s) => s.id);
  const started = process.cpuUsage();
  const outside = store.dependentsOfAny(ids).filter((d) => d.via.includes("src/u"));
  const used = process.cpuUsage(started);
  assert.ok((used.user + used.system) / 1000 < 1500, `${(used.user + used.system) / 1000} ms`);
  assert.deepEqual(outside.map((d) => d.depth), [...Array<number>(10).fill(1), ...Array<number>(10).fill(2), ...Array<number>(10).fill(3)]);
  assert.equal(store.dependentsOfAny(ids, 12).length, 12);
  // The two ways agree on a small set too.
  const few = users.slice(0, 5).map((u) => u.id);
  const one = store.dependentsOfAny(few).map((d) => d.id).sort();
  const many = store.dependentsOfAny([...few, ...Array.from({ length: 200 }, (_, i) => `sym_none${i}`)]).map((d) => d.id).sort();
  assert.deepEqual(many, one);
});

test("a call belongs to the narrowest function around it, also with overlapping and equal ranges", () => {
  let seed = 7;
  const random = (n: number): number => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let round = 0; round < 300; round++) {
    const symbols = Array.from({ length: random(12) }, (_, i) => { const startByte = random(30); return { name: `s${i}`, startByte, endByte: startByte + random(20) }; });
    for (let at = 0; at < 52; at++) {
      let expected = -1;
      symbols.forEach((s, i) => {
        if (at >= s.startByte && at < s.endByte && (expected < 0 || s.endByte - s.startByte < symbols[expected]!.endByte - symbols[expected]!.startByte)) expected = i;
      });
      const got = [...attributeCalls({ symbols, calls: [{ callee: "x", atByte: at, member: false }] } as unknown as ParsedFile).keys()];
      assert.deepEqual(got, expected < 0 ? [] : [expected], JSON.stringify({ symbols, at }));
    }
  }
});
