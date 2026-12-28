import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { graphMissing, graphRetryHeld, noteGraphFailure } from "../src/core/graphStatus.js";
import { hunchPaths } from "../src/core/paths.js";
import { extracted, type Edge } from "../src/core/types.js";
import { indexRepo, scanRepo } from "../src/extractors/indexer.js";
import { loadNativeTreeSitter } from "../src/extractors/nativeTreeSitter.js";
import { refreshLocalIndex } from "../src/integrations/gitFootprint.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { JsonStore } from "../src/store/jsonStore.js";
import { closeFirst, tidyUp } from "./fixtures.js";

function project(t: TestContext, files: Record<string, string>, commit = false): string {
  const root = mkdtempSync(join(tmpdir(), "hunch-large-"));
  tidyUp(t, root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  if (commit) {
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
    git("init", "-q");
    git("config", "user.name", "Fixture");
    git("config", "user.email", "fixture@example.invalid");
    git("add", "-A");
    git("commit", "-qm", "start");
  }
  return root;
}
const open = (t: TestContext, root: string): HunchStore => {
  const store = new HunchStore(hunchPaths(root));
  closeFirst(t, () => store.close());
  store.json.ensureDirs();
  return store;
};
const cli = (cwd: string, ...args: string[]) => spawnSync(process.execPath, [
  join(process.cwd(), "node_modules/tsx/dist/cli.mjs"), join(process.cwd(), "src/cli/index.ts"), ...args,
], { cwd, encoding: "utf8", env: { ...process.env, HUNCH_PRIVATE_DIR: "", HUNCH_SYNTH_PROVIDER: "deterministic", NO_COLOR: "1" } });

const edge = (i: number): Edge => ({
  schema: "hunch.edge/1", id: `edge_${String(i).padStart(10, "0")}`, from: `sym_${i}`, to: `sym_${i + 1}`, type: "calls",
  reason: `a "quoted" reason,\n  },\n  { with layout in it ${"é".repeat(60)} ${i}`, strength: 0.8, provenance: extracted(0.8, [`src/f${i}.ts`]),
  environment: null, metadata: {},
} as Edge);

test("an index written and read in parts is the same file and the same records", (t) => {
  const root = project(t, {});
  const paths = hunchPaths(root);
  const json = new JsonStore(paths);
  json.ensureDirs();
  const file = join(paths.dir("edges"), "index.json");
  for (const count of [0, 1, 999, 1000, 1001, 12_000]) {
    const edges = Array.from({ length: count }, (_, i) => edge(i));
    json.replaceAll("edges", edges);
    assert.equal(readFileSync(file, "utf8"), JSON.stringify(edges, null, 2) + "\n");
    assert.deepEqual(new JsonStore(paths).loadAll("edges"), edges);
  }
  const edges = Array.from({ length: 12_000 }, (_, i) => edge(i));
  // Another layout of the same records, and one record no schema accepts.
  writeFileSync(file, JSON.stringify([...edges, { id: "bad" }]));
  const visited: Edge[] = [];
  new JsonStore(paths).visitIndex("edges", (e) => visited.push(e), () => { visited.length = 0; });
  assert.deepEqual(visited, edges);
  // Cut off in the middle: all of it is left out, never a part.
  const whole = JSON.stringify(edges, null, 2);
  writeFileSync(file, whole.slice(0, whole.length - 5000));
  assert.deepEqual(new JsonStore(paths).loadAll("edges"), []);
});

test("one file's symbols come out of a large index without the rest, and are the same as from the whole", (t) => {
  const files = ["src/a.ts", process.platform === "win32" ? "src/odd 'one'.ts" : 'src/odd "one".ts', "src/שלום.ts", "src/none.ts"];
  const root = project(t, Object.fromEntries(files.map((f) => [f, "export const a = 1;\n"]))), store = open(t, root);
  const symbol = (i: number, file: string, name = `fn${i}`) => ({ id: `sym_${String(i).padStart(10, "0")}`, file, name, kind: "function", signature_hash: `sha1:${"0".repeat(200)}`, calls: [], called_by: [], metrics: { loc: 1, churn_90d: 0, bug_count: 0, fan_in: 0, fan_out: 0 }, last_changed: "" });
  const all = Array.from({ length: 14_000 }, (_, i) => symbol(i, i % 2_000 === 0 ? files[(i / 2_000) % 3]! : `lib/f${i % 500}.ts`, i === 7 ? "src/a.ts" : undefined));
  store.json.replaceAll("symbols", all as never);
  const whole = open(t, root).recs("symbols");
  assert.equal(whole.length, all.length);
  for (const f of files) {
    const fresh = open(t, root);
    assert.ok(fresh.json.isLargeIndex("symbols"), "the case this is about");
    const few = fresh.symbolsNaming(f);
    assert.ok(few.length < 10, `${f}: only what names it is read`);
    assert.deepEqual(few.filter((s) => s.file === f), whole.filter((s) => s.file === f), f);
    const why = fresh.why(f);
    assert.ok(fresh.json.isLargeIndex("symbols"), "explaining a file loads no more either");
    fresh.recs("symbols");
    assert.deepEqual(why, fresh.why(f), f);
  }
  // Written by another tool, or cut off: read as a whole, as before.
  const index = join(root, ".hunch/symbols/index.json"), text = readFileSync(index, "utf8");
  writeFileSync(index, JSON.stringify(JSON.parse(text)));
  assert.equal(open(t, root).symbolsNaming("src/a.ts").filter((s) => s.file === "src/a.ts").length, 3);
});

test("a large project is parsed in a process of its own, with the same graph", (t) => {
  const files: Record<string, string> = {};
  for (let i = 0; i < 900; i++) files[`src/f${i}.ts`] = `import { f${i + 1} } from "./f${i + 1}";\nexport function f${i}() { return f${i + 1}(); }\n`;
  files["src/f500.ts"] = "export function (";
  const root = project(t, files);
  const store = open(t, root);
  const parse = t.mock.method(loadNativeTreeSitter().Parser.prototype, "parse");
  const scan = scanRepo(store, root, { churn: false });
  assert.ok(parse.mock.callCount() < 500, `${parse.mock.callCount()} files parsed in the calling process`);
  assert.equal(scan.symbols.length, 899);
  assert.equal(scan.edges.filter((e) => e.type === "calls").length, 897);
  assert.deepEqual(scan.issues.map((i) => i.path), ["src/f500.ts"]);
  assert.ok(!readdirSync(tmpdir()).some((name) => name.startsWith("hunch-parse-") && existsSync(join(tmpdir(), name, "parse.db"))), "the throwaway cache is removed");
});

test("init leaves out a language it cannot read and finishes; a stored graph of it stays protected", (t) => {
  const root = project(t, { "src/a.ts": "export function a() { return 1; }\n", "x/setup.py": "setup(name={{ cookiecutter.name }}, x=)\n" }, true);
  const init = cli(root, "init");
  assert.equal(init.status, 0, init.stdout + init.stderr);
  assert.equal((init.stdout.match(/python is not in the code graph/g) ?? []).length, 1, init.stdout);
  assert.match(init.stdout, /git hooks: post-commit/);
  assert.ok(existsSync(join(root, ".git/hooks/pre-commit")));
  const store = open(t, root);
  assert.deepEqual(store.json.loadAll("symbols").map((s) => s.name), ["a"]);
  writeFileSync(join(root, "src/a.ts"), "export function (");
  assert.throws(() => indexRepo(store, root, { churn: false }), /index refused — typescript/);
  assert.deepEqual(store.json.loadAll("symbols").map((s) => s.name), ["a"]);
});

test("a language of one file that is broken for now does not stop the graph of the rest (#759)", (t) => {
  const root = project(t, { "src/a.ts": "export function a() { return 1; }\n", "tool/setup.py": "def go():\n    return 1\n" }, true);
  const store = open(t, root);
  indexRepo(store, root, { churn: false });
  const names = () => store.json.loadAll("symbols").map((s) => s.name).sort();
  assert.deepEqual(names(), ["a", "go"]);
  const part = store.json.loadAll("components").find((c) => c.paths.some((p) => p.startsWith("tool")))!;
  store.json.put("components", { ...part, responsibility: "Written by a person." });
  writeFileSync(join(root, "tool/setup.py"), "def go(:\n");
  writeFileSync(join(root, "src/a.ts"), "export function b() { return 1; }\n");
  const result = indexRepo(store, root, { churn: false });
  assert.deepEqual(names(), ["b"]);
  assert.deepEqual(result.coverage.filter((c) => c.eligible && !c.parsed).map((c) => c.language), ["python"]);
  assert.equal(store.json.get("components", part.id)?.responsibility, "Written by a person.", "the part is still there");
  writeFileSync(join(root, "tool/setup.py"), "def go():\n    return 1\n");
  indexRepo(store, root, { churn: false });
  assert.deepEqual(names(), ["b", "go"]);
});

test("a grammar that reads nothing never replaces a good graph, however few files there are (#759)", (t) => {
  const root = project(t, { "src/a.ts": "export function a() { return 1; }\n", "tool/go.py": "def go():\n    return 1\n" }, true);
  const store = open(t, root);
  indexRepo(store, root, { churn: false });
  const proto = loadNativeTreeSitter().Parser.prototype as { parse: (...args: unknown[]) => unknown };
  const real = proto.parse;
  const broken = t.mock.method(proto, "parse", function (this: unknown, source: unknown, ...rest: unknown[]) { return real.call(this, String(source).includes("export") ? "function ( { {{" : source, ...rest); });
  writeFileSync(join(root, "src/a.ts"), "export function a() { return 2; }\n");
  assert.throws(() => indexRepo(store, root, { churn: false }), /index refused — typescript/);
  assert.deepEqual(store.json.loadAll("symbols").map((s) => s.name).sort(), ["a", "go"]);
  broken.mock.restore();
  indexRepo(store, root, { churn: false });
  assert.deepEqual(store.json.loadAll("symbols").map((s) => s.name).sort(), ["a", "go"]);
});

test("a graph that cannot be stored is not attempted again at each commit, and nobody reads it as empty", (t) => {
  const root = project(t, { "src/a.ts": "export function a() { return 1; }\n", ".hunch/config.json": '{"index":"local"}' }, true);
  const store = open(t, root);
  assert.match(store.graphMissing() ?? "", /no code graph yet/);
  const size = t.mock.method(Buffer, "byteLength", () => 300 * 1024 * 1024);
  assert.throws(() => refreshLocalIndex(store, root), /larger than Hunch can store/);
  size.mock.restore();
  assert.ok(graphRetryHeld(root));
  assert.equal(refreshLocalIndex(store, root), false, "not tried again");
  assert.equal(refreshLocalIndex(store, root, { force: true }), false, "nor after a commit");
  assert.match(store.graphMissing() ?? "", /unknown, not zero.*larger than Hunch can store/);
  const drift = cli(root, "drift");
  assert.match(drift.stdout, /no code graph for this project/);
  assert.match(cli(root, "structure", "src").stdout, /no code graph for this project/);
  assert.match(cli(root, "doctor", "--details").stdout, /code graph: ⚠ There is no code graph/);
  // Asked for by name it always runs, and success clears the note.
  assert.equal(cli(root, "index", "--no-auto-commit").status, 0);
  assert.equal(graphMissing(root), null);
  assert.equal(graphRetryHeld(root), false);
  // An old note no longer holds a rebuild back.
  noteGraphFailure(root, "disk full");
  const note = join(root, ".hunch-cache/graph-failed.json");
  writeFileSync(note, readFileSync(note, "utf8").replace(/"at":"[^"]+"/, '"at":"2020-01-01T00:00:00.000Z"'));
  assert.equal(graphRetryHeld(root), false);
});
