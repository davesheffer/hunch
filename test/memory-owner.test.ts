/** A memory that two projects shared before owners were noted is claimed only by the one it is about. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ensureRepoId } from "../src/core/repoProfile.js";
import { claimMemory } from "../src/integrations/memoryOwner.js";
import { cleanupDir, tempDir } from "./fixtures.js";

test("an unclaimed memory is claimed by the project whose files it names", (t) => {
  const base = tempDir("hunch-owner-");
  t.after(() => cleanupDir(base));
  const memory = join(base, "memory", ".hunch");
  const put = (kind: string, id: string, body: object): void => { mkdirSync(join(memory, kind), { recursive: true }); writeFileSync(join(memory, kind, `${id}.json`), JSON.stringify({ id, ...body })); };
  const project = (name: string, file: string): string => {
    const root = join(base, name);
    mkdirSync(join(root, "src"), { recursive: true }); mkdirSync(join(root, ".hunch"));
    ensureRepoId(root);
    writeFileSync(join(root, file), "x\n");
    return root;
  };
  const shop = project("shop", "src/pay.ts"), blog = project("blog", "src/post.ts");
  put("decisions", "dec_1", { related_files: ["src/pay.ts"] });
  put("decisions", "dec_2", { related_files: ["src/pay.ts", "src/gone.ts"] });
  put("constraints", "con_1", { scope: ["src/**"] });
  claimMemory(blog, memory);
  assert.equal(existsSync(join(memory, "projects")), false, "not the project it is about");
  claimMemory(shop, memory);
  assert.ok(existsSync(join(memory, "projects", `${ensureRepoId(shop).id}.json`)));
});

test("a memory that names no files is claimed by the first who saves", (t) => {
  const base = tempDir("hunch-owner-"), memory = join(base, "memory"), root = join(base, "shop");
  t.after(() => cleanupDir(base));
  mkdirSync(join(memory, "decisions"), { recursive: true }); mkdirSync(join(root, ".hunch"), { recursive: true });
  writeFileSync(join(memory, "decisions", "dec_1.json"), "{}");
  const { id } = ensureRepoId(root);
  claimMemory(root, memory);
  assert.ok(existsSync(join(memory, "projects", `${id}.json`)));
});
