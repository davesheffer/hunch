import { test } from "node:test";
import assert from "node:assert/strict";
import { leavesOut, matchSymbolsTiered, pathMatchesGlob, scopeCovers, scopeWords } from "../src/core/glob.js";

test("qualified-name tier: Class.method resolves; file names and variable fields do not", () => {
  const symbols = [
    { id: "s1", file: "app/models.py", name: "User", kind: "class" },
    { id: "s2", file: "app/models.py", name: "save", kind: "method" },
    { id: "s3", file: "src/config.ts", name: "config", kind: "variable" },
    { id: "s4", file: "src/config.ts", name: "schema", kind: "function" },
    { id: "s5", file: "build/tsconfig.ts", name: "tsconfig", kind: "variable" },
    { id: "s6", file: "build/tsconfig.ts", name: "json", kind: "function" },
  ];
  assert.deepEqual(matchSymbolsTiered("User.save", symbols, false).map((s) => s.id), ["s2"]);
  // Not a class/module qualifier: the qualified tier stays out of the way.
  assert.deepEqual(matchSymbolsTiered("config.schema", symbols, false), []);
  assert.deepEqual(matchSymbolsTiered("tsconfig.json", symbols, false), []);
  // A real file target never reaches the tier.
  assert.deepEqual(matchSymbolsTiered("User.save", symbols, true), []);
});

test("an entry with ! takes files out of a scope, in any order", () => {
  for (const scope of [["src/**", "!src/old/**"], ["!src/old/**", "src/**"], ["src/**", "src/old/keep.ts", "!src/old"]]) {
    assert.ok(scopeCovers("src/a.ts", scope));
    assert.ok(!scopeCovers("src/old/keep.ts", scope), scope.join());
  }
  assert.ok(!scopeCovers("src/a.ts", ["!src/old/**"]), "only exclusions cover nothing");
  assert.ok(!scopeCovers("src/a.ts", []));
  assert.ok(leavesOut("src/old/x.ts", ["!./src/{old,older}/**"]));
  assert.equal(scopeWords(["!src/old/**", "src/**"]), "src/**, except src/old/**");
});

test("** matches across directories", () => {
  assert.ok(pathMatchesGlob("src/auth/session.ts", "src/auth/**"));
  assert.ok(pathMatchesGlob("src/auth/sub/deep.ts", "src/auth/**"));
  assert.ok(!pathMatchesGlob("src/billing/charge.ts", "src/auth/**"));
});

test("bare prefix matches a directory", () => {
  assert.ok(pathMatchesGlob("src/auth/session.ts", "src/auth"));
  assert.ok(!pathMatchesGlob("src/authz/x.ts", "src/auth"));
});

test("single * stays within a path segment", () => {
  assert.ok(pathMatchesGlob("src/a.ts", "src/*.ts"));
  assert.ok(!pathMatchesGlob("src/sub/a.ts", "src/*.ts"));
});

test("exact match and ./ normalization", () => {
  assert.ok(pathMatchesGlob("./src/x.ts", "src/x.ts"));
  assert.ok(pathMatchesGlob("src/x.ts", "./src/x.ts"));
});

test("trailing /** matches the directory itself (regression #14)", () => {
  assert.ok(pathMatchesGlob("src/auth", "src/auth/**"));
  assert.ok(pathMatchesGlob("src/auth/session.ts", "src/auth/**"));
});

test("** does not match across non-separator text (regression #7)", () => {
  assert.ok(!pathMatchesGlob("src/authz/x.ts", "src/auth/**"));
});

test("middle **/ collapses to zero dirs but keeps the separator", () => {
  assert.ok(pathMatchesGlob("a/b", "a/**/b"));
  assert.ok(pathMatchesGlob("a/x/y/b", "a/**/b"));
  assert.ok(!pathMatchesGlob("ab", "a/**/b"));
});

test("backslash paths are normalized (regression #15)", () => {
  assert.ok(pathMatchesGlob("src\\auth\\session.ts", "src/auth/**"));
});

test("consecutive globstars collapse correctly (regression #3/#6)", () => {
  assert.ok(pathMatchesGlob("a/b", "a/**/**/b"));
  assert.ok(pathMatchesGlob("a/x/y/b", "a/**/**/b"));
  assert.ok(pathMatchesGlob("anything", "**/**"));
  assert.ok(pathMatchesGlob("x/y/z", "**/**"));
});
