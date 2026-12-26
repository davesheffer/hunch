/** `doctor` proves the parser works without reading the whole repository. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { hunchPaths } from "../src/core/paths.js";
import { assertParserReads, indexRepo } from "../src/extractors/indexer.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { cleanupDir, tempDir } from "./fixtures.js";

test("one parsed file per language is enough, and a known language that no longer parses is named", () => {
  const root = tempDir("hunch-probe-");
  writeFileSync(join(root, "a.ts"), "export function a() { return 1; }\n");
  const store = new HunchStore(hunchPaths(root));
  try {
    store.json.ensureDirs();
    indexRepo(store, root, { churn: false });
    const broken = "function ( { {{\n";
    writeFileSync(join(root, "0.ts"), broken);
    assertParserReads(store, root);
    writeFileSync(join(root, "a.ts"), broken);
    assert.throws(() => assertParserReads(store, root), /typescript: all 2 eligible file\(s\) failed to parse/);
  } finally { store.close(); cleanupDir(root); }
});
