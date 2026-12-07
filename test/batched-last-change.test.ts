import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { batchedLastChange, lastChangeDate } from "../src/extractors/git.js";

test("batchedLastChange matches per-file lastChangeDate for files, dirs, globs, renamed and missing paths", () => {
  const root = mkdtempSync(join(tmpdir(), "hunch-blc-"));
  try {
    const g = (date: string, ...a: string[]) => execFileSync("git", a, { cwd: root, stdio: "ignore", env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
    g("2024-01-01T00:00:00Z", "init", "-q");
    g("2024-01-01T00:00:00Z", "config", "user.email", "t@example.com");
    g("2024-01-01T00:00:00Z", "config", "user.name", "T");
    mkdirSync(join(root, "src", "sub"), { recursive: true });
    writeFileSync(join(root, "a.ts"), "1\n");
    writeFileSync(join(root, "src", "b.ts"), "1\n");
    writeFileSync(join(root, "src", "sub", "c.ts"), "1\n");
    g("2024-01-01T00:00:00Z", "add", "-A"); g("2024-01-01T00:00:00Z", "commit", "-qm", "one");
    writeFileSync(join(root, "src", "sub", "c.ts"), "2\n");
    g("2024-02-01T00:00:00Z", "add", "-A"); g("2024-02-01T00:00:00Z", "commit", "-qm", "two");
    renameSync(join(root, "a.ts"), join(root, "a2.ts"));
    g("2024-03-01T00:00:00Z", "add", "-A"); g("2024-03-01T00:00:00Z", "commit", "-qm", "three");
    const scopes = ["a.ts", "a2.ts", "src", "src/", "src/b.ts", "src/sub", "src/sub/c.ts", "src/*.ts", "src/**/*.ts", "missing.ts", "src/none/"];
    const b = batchedLastChange(root);
    b.prefetch(scopes);
    for (const s of scopes) assert.equal(b.lastChange(s), lastChangeDate(s.replace(/\/+$/, "") === s ? s : s, root), s);
    assert.equal(b.lastChange("src"), lastChangeDate("src", root));
    assert.notEqual(b.lastChange("src"), "");
    assert.equal(b.lastChange("missing.ts"), "");
    // oversized walk -> every scope falls back to the per-file answer, not ""
    const small = batchedLastChange(root, 1);
    small.prefetch(scopes);
    for (const s of scopes) assert.equal(small.lastChange(s), lastChangeDate(s, root), s);
    // a scope set too long for one command line walks the whole history and filters in memory
    const many = [...scopes, ...Array.from({ length: 400 }, (_, i) => `nonexistent/${"x".repeat(60)}-${i}.ts`)];
    const wide = batchedLastChange(root);
    wide.prefetch(many);
    for (const s of scopes) assert.equal(wide.lastChange(s), lastChangeDate(s, root), s);
  } finally { cleanupDir(root); }
});
