/** A checkout nothing can be written in (a read-only disk, another user's folder): the memory is still read. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync } from "node:fs";
import { cannotWriteIn } from "../src/core/io.js";
import { hunchPaths } from "../src/core/paths.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { mkConstraint } from "./helpers.js";
import { cleanupDir, tempDir } from "./fixtures.js";

test("memory in a folder that can't be written to is still found, from an index in memory", { skip: process.platform === "win32" ? "a folder's mode doesn't stop writes there" : false }, (t) => {
  const root = tempDir("hunch-read-only-"), paths = hunchPaths(root);
  t.after(() => cleanupDir(root));
  const store = new HunchStore(paths);
  store.json.put("constraints", mkConstraint({ id: "con_aaaaaaaaaa", statement: "Prices are whole cents" }));
  store.close();
  assert.equal(cannotWriteIn(paths.hunch), false);
  // Root writes anywhere, so there the test becomes another user for the read.
  const user = process.getuid!();
  chmodSync(root, 0o755);
  chmodSync(paths.hunch, 0o555);
  if (user === 0) process.seteuid!(65534);
  try {
    assert.equal(cannotWriteIn(paths.hunch), true);
    const reader = new HunchStore(paths);
    try {
      assert.equal(reader.reindex().counts.constraints, 1);
      assert.ok(reader.search("cents").some((h) => h.ref === "con_aaaaaaaaaa"));
    } finally { reader.close(); }
  } finally {
    if (user === 0) process.seteuid!(user);
    chmodSync(paths.hunch, 0o755);
  }
});
