import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { parallelLastChange, lastChangeDate } from "../src/extractors/git.js";

test("parallelLastChange prefetch equals per-file lastChangeDate (merges, globs, renames, missing) and answers from the memo", async () => {
  const root = mkdtempSync(join(tmpdir(), "hunch-blc-"));
  try {
    let n = 0;
    const g = (...a: string[]) => {
      const date = `2024-0${1 + Math.floor(n++ / 3)}-01T00:00:00Z`;
      execFileSync("git", a, { cwd: root, stdio: "ignore", env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
    };
    const w = (f: string, c: string) => { mkdirSync(join(root, f, ".."), { recursive: true }); writeFileSync(join(root, f), c); };
    g("init", "-q", "-b", "main"); g("config", "user.email", "t@example.com"); g("config", "user.name", "T");
    w("f.txt", "1\n"); w("g.txt", "1\n"); w("a.ts", "1\n"); w("src/b.ts", "1\n"); w("src/sub/c.ts", "1\n");
    g("add", "-A"); g("commit", "-qm", "base");
    g("checkout", "-qb", "side");
    w("f.txt", "1\nside\n"); g("commit", "-qam", "side f");
    g("checkout", "-q", "main");
    w("f.txt", "main\n1\n"); w("g.txt", "2\n"); g("commit", "-qam", "main f g");
    g("merge", "-q", "--no-edit", "side");           // clean merge, both sides touched f.txt
    renameSync(join(root, "a.ts"), join(root, "a2.ts"));
    g("add", "-A"); g("commit", "-qm", "rename");
    const scopes = ["f.txt", "g.txt", "a.ts", "a2.ts", "src", "src/", "src/b.ts", "src/sub", "src/*.ts", "src/**/*.ts", "missing.ts", "src/none/"];
    const b = parallelLastChange(root, 3);
    await b.prefetch(scopes);
    for (const s of scopes) assert.equal(b.lastChange(s), lastChangeDate(s, root), s);
    assert.equal(b.fallbacks(), 0, "every answer must come from the prefetch memo");
    assert.notEqual(b.lastChange("f.txt"), "");
    // un-prefetched paths fall back to the sync call (never "unchanged")
    const c = parallelLastChange(root);
    assert.equal(c.lastChange("g.txt"), lastChangeDate("g.txt", root));
    assert.equal(c.fallbacks(), 1);
  } finally { cleanupDir(root); }
});
