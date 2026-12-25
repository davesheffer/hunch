import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { cleanupDir } from "./fixtures.js";
import { renderImpact, renderMarkdown, renderText } from "../src/core/checkreport.js";
import { checkConformance } from "../src/core/conformance.js";
import { importingFileId, withFileImports } from "../src/core/externalImports.js";
import { formatStructure } from "../src/core/format.js";
import { hunchPaths } from "../src/core/paths.js";
import { isRunnableTest, isTestFile } from "../src/core/testFiles.js";
import { indexRepo } from "../src/extractors/indexer.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { syncCommit } from "../src/synthesis/synthesize.js";
import { buildServer } from "../src/mcp/server.js";

process.env.HUNCH_SYNTH_PROVIDER = "deterministic"; // never a model call from a test

type T = { after: (f: () => void | Promise<void>) => void };
const git = (root: string, ...args: string[]) => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();
function project(t: T, files: Record<string, string>): { root: string; store: HunchStore; write: (files: Record<string, string>, message: string) => string } {
  const root = mkdtempSync(join(tmpdir(), "hunch-unread-"));
  git(root, "init", "-q");
  const write = (some: Record<string, string>, message: string): string => {
    for (const [file, text] of Object.entries(some)) { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text); }
    git(root, "add", "-A"); git(root, "commit", "-qm", message);
    return git(root, "rev-parse", "HEAD");
  };
  write(files, "feat: start");
  const store = new HunchStore(hunchPaths(root));
  store.json.ensureDirs();
  indexRepo(store, root, { churn: false });
  store.reindex();
  t.after(() => { store.close(); cleanupDir(root); });
  return { root, store, write };
}
const users = (store: HunchStore, file: string): string[] => store.blastRadiusFiles(file).filter((b) => b.depth === 1).map((b) => b.file).sort();

test("nothing is said to depend on a file in a language the graph can't read", async (t) => {
  const { root, store } = project(t, { "crates/main.rs": "fn main() {}\n", "crates/lib.rs": "pub fn a() {}\n", "tools/go.rb": "def x; end\n", "src/a.ts": "export function a() { return 1; }\n" });
  const server = buildServer(root), client = new Client({ name: "t", version: "0" });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(far), client.connect(near)]);
  t.after(() => client.close());
  const ask = async (args: Record<string, unknown>) => ((await client.callTool({ name: "hunch_blast_radius", arguments: args })).content as Array<{ text: string }>)[0]!.text;
  for (const args of [{ target: "crates/main.rs" }, { target: "crates/main.rs", view: "dependents" }]) {
    const said = await ask(args);
    assert.match(said, /not indexed \(Rust isn't supported yet\)/);
    assert.match(said, /unknown/);
    assert.doesNotMatch(said, /0 dependent|Nothing depends|No invariants/);
  }
  assert.match(await ask({ target: "src/a.ts" }), /0 dependent file\(s\)/);
  await client.close(); // before the folder goes: Windows won't delete an open database

  assert.match(formatStructure(store.structure()), /the indexed part\)\nNot in this map.*Rust \(2 files\), Ruby \(1 file\)/);
  assert.match(formatStructure(store.structure("crates")), /not indexed: Rust \(2 files\)/);
  assert.match(formatStructure(store.structure("crates/main.rs")), /is not indexed \(Rust isn't supported yet\)/);
  assert.doesNotMatch(formatStructure(store.structure("crates/main.rs")), /hunch index/);

  const report = store.buildCheckReport(["crates/main.rs"], "", { strict: false });
  for (const text of [renderText(report), renderMarkdown(report)]) assert.match(text, /Not indexed: crates\/main\.rs \(Rust isn't supported yet\)\. What depends on it is unknown\./);
  const impact = renderImpact({ files: ["crates/main.rs"], blast: [], report, decisions: [] }, "x");
  assert.match(impact, /unknown/);
  assert.doesNotMatch(impact, /nothing in the graph depends/);
  assert.doesNotMatch(renderText(store.buildCheckReport(["src/a.ts"], "", { strict: false })), /Not indexed/);
});

test("Go: a bare call reaches the package's own function in another file, never a namesake elsewhere", (t) => {
  const { store } = project(t, {
    "go.mod": "module example.com/shop\n",
    "price.go": "package shop\n\nfunc round(x int) int { return x }\n\nfunc Default() int { return 0 }\n",
    "cart.go": "package shop\n\nfunc Total(x int) int { return round(x) }\n",
    "cart_test.go": "package shop\n\nimport \"example.com/shop/tax\"\n\nfunc TestTotal() { tax.Rate(); Default() }\n",
    "tax/tax.go": "package tax\n\nfunc Rate() int { return 1 }\n\nfunc Default() int { return 2 }\n",
  });
  assert.deepEqual(users(store, "price.go"), ["cart.go", "cart_test.go"]);
  const symbols = store.json.loadAll("symbols"), id = (file: string, name: string) => symbols.find((s) => s.file === file && s.name === name)!.id;
  const calls = store.json.loadAll("edges").filter((e) => e.type === "calls" && e.from === id("cart_test.go", "TestTotal")).map((e) => e.to).sort();
  assert.deepEqual(calls, [id("price.go", "Default"), id("tax/tax.go", "Rate")].sort());
});

test("a name imported through a package's index leads to the file that defines it", (t) => {
  const { store } = project(t, {
    "src/shop/__init__.py": "from .cart import Cart\nfrom .money import rounded as rounded\n",
    "src/shop/cart.py": "class Cart:\n    pass\n",
    "src/shop/money.py": "def rounded(x):\n    return x\n",
    "tests/test_shop.py": "import shop\nfrom shop import Cart\n\ndef test_a():\n    Cart()\n    shop.rounded(1)\n",
    "package.json": "{\"name\":\"root\"}",
    "packages/core/package.json": "{\"name\":\"@shop/core\",\"main\":\"build/index.js\"}",
    "packages/core/src/index.ts": "export { price } from './price'\nexport * from './tax'\n",
    "packages/core/src/price.ts": "export function price() { return 1; }\n",
    "packages/core/src/tax.ts": "export function tax() { return 2; }\n",
    "packages/web/src/page.ts": "import { price, tax as t } from '@shop/core';\nexport function page() { return price() + t(); }\n",
    "packages/web/src/other.ts": "export function other(price: () => number) { return price(); }\n",
  });
  assert.deepEqual(users(store, "src/shop/cart.py"), ["tests/test_shop.py"]);
  assert.deepEqual(users(store, "src/shop/money.py"), ["tests/test_shop.py"]);
  assert.deepEqual(users(store, "packages/core/src/price.ts"), ["packages/web/src/page.ts"]);
  assert.deepEqual(users(store, "packages/core/src/tax.ts"), ["packages/web/src/page.ts"]);
});

test("an external import is kept once per file and still holds for every function in it", (t) => {
  const { store } = project(t, { "src/a.ts": "import React from 'react';\nexport function a() { return React; }\nexport function b() { return 1; }\nexport function c() { return 2; }\n" });
  const edges = store.json.loadAll("edges").filter((e) => e.type === "imports");
  assert.deepEqual(edges.map((e) => e.from), [importingFileId("src/a.ts")]);
  const symbols = store.json.loadAll("symbols");
  assert.equal(withFileImports(symbols, edges).length, symbols.length);
  store.json.put("decisions", {
    id: "dec_1111111111", title: "No React here", topic: null, context: "", decision: "x", consequences: [], alternatives_rejected: [], related_files: ["src/a.ts"], related_components: [], caused_by_bug: null, supersedes: null, superseded_by: null, status: "accepted", commit: null, date: "2026-01-01T00:00:00Z",
    conformance: [{ assert: "not-imports", subject: "b", object: "react", transitive: false }], provenance: { source: "human_confirmed", confidence: 1, evidence: [] },
  } as never);
  store.reindex();
  assert.deepEqual(checkConformance(store).map((r) => r.satisfied), [false]);
});

test("a removed name is told only at the file it left, and only when no code has it any more", async (t) => {
  const { root, store, write } = project(t, {
    "src/a.py": "def old_total(xs):\n    return sum(xs)\n\n\ndef keep():\n    return 1\n", "src/b.py": "def b():\n    return 1\n\n\ndef moved():\n    return 2\n", "src/c.py": "def moved():\n    return 3\n",
  });
  const sha = write({ "src/a.py": "def keep():\n    return 2\n", "src/b.py": "def b():\n    return 5\n" }, "refactor: totals are computed in the database now, because summing here was slow for large orders");
  await syncCommit(store, root, sha, {});
  indexRepo(store, root, { churn: false });
  store.reindex();
  const told = (file: string) => store.retiredForFile(file).flatMap((n) => n.symbols);
  assert.deepEqual(told("src/a.py"), ["old_total"]);
  assert.deepEqual(told("src/b.py"), [], "`moved` still stands in c.py, and `old_total` was never here");
  const [d] = store.recs("decisions").filter((x) => x.retired.by_file);
  store.json.put("decisions", { ...d!, retired: { symbols: d!.retired.symbols, deps: [] } });
  store.reindex();
  assert.deepEqual([told("src/a.py"), told("src/b.py")], [[], []], "an older record about two files doesn't say which one lost it");
  write({ "src/d.py": "def shared():\n    return 1\n\n\ndef d():\n    return 1\n", "src/e.py": "def e(x):\n    return x.shared()\n" }, "add d and e");
  await syncCommit(store, root, write({ "src/d.py": "def d():\n    return 2\n" }, "refactor: d no longer builds the shared total itself, because the caller passes it in"), {});
  indexRepo(store, root, { churn: false });
  store.reindex();
  assert.deepEqual(told("src/d.py"), [], "`shared` is still used in e.py, also when the record is about one file");
});

test("a commit that only moves version numbers is not remembered; a changed setting is", async (t) => {
  const manifest = (dep: string, script = "tsc") => JSON.stringify({ name: "x", scripts: { build: script }, dependencies: { left: dep } }, null, 2) + "\n";
  const { root, store, write } = project(t, { "package.json": manifest("^1.0.0"), "a.ts": "export const a = 1;\n" });
  const bump = await syncCommit(store, root, write({ "package.json": manifest("^1.2.0") }, "Move dependency left to v1.2.0 for the whole project"), {});
  assert.deepEqual([bump.status, bump.status === "skipped" ? bump.reason : ""], ["skipped", "only version numbers changed"]);
  const why = await syncCommit(store, root, write({ "package.json": manifest("^1.1.0") }, "hold left at 1.1 because 1.2 breaks the build"), {});
  assert.notEqual(why.status, "skipped", "a version moved for a reason");
  const setting = await syncCommit(store, root, write({ "package.json": manifest("^1.2.0", "tsc --strict") }, "build strictly"), {});
  assert.notEqual(setting.status, "skipped");
});

test("tests are told by each language's own naming", () => {
  for (const f of ["tests/OrderTest.php", "src/test/java/a/PageTest.java", "Shop.Tests/MoneyTests.cs", "spec/order_spec.rb", "order_test.go", "tests/test_cli.py", "test/order_test.exs", "src/order.test.ts", "Tests/ShopTests/CartTests.swift"]) assert.equal(isRunnableTest(f), true, f);
  for (const f of ["django/test/client.py", "lib/phoenix/test/conn_test.ex", "src/main/java/a/Contest.java", "src/latest.ts", "app/Attest.php", "src/protest.go"]) assert.equal(isTestFile(f), false, f);
  for (const f of ["tests/models.py", "tests/urls.py", "tests/conftest.py", "test/support/formatter.exs", "test/test_helper.exs"]) assert.equal(isRunnableTest(f), false, f);
});
