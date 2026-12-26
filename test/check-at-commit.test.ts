import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { mkConstraint } from "./helpers.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import { newRecord } from "../src/core/memoryNew.js";

test("the check at the commit speaks only when a rule has to do with the change, and not about Hunch's own files", { timeout: 200_000 }, () => {
  const root = tempDir("hunch-at-commit-");
  try {
    const env = isolatedCliEnv({ HOME: root, USERPROFILE: root });
    const git = (...a: string[]) => execFileSync("git", a, { cwd: root, env, encoding: "utf8" });
    git("init", "-q");
    mkdirSync(join(root, "src")); writeFileSync(join(root, ".gitignore"), ".hunch/*.sqlite*\n.hunch-cache/\n");
    const store = new HunchStore(hunchPaths(root));
    store.json.ensureDirs(); writeFileSync(join(root, ".hunch", "config.json"), "{}\n");
    store.json.put("constraints", mkConstraint({ id: "con_all", statement: "Never use moment", severity: "blocking", scope: ["**"], forbids: { deps: [], symbols: [], patterns: ["moment"] } }));
    store.json.put("constraints", mkConstraint({ id: "con_sql", statement: "SQL is reviewed", severity: "warning", scope: ["db/**"], forbids: null }));
    store.close();
    git("add", "-A");
    const check = (byHook: boolean) => {
      const r = spawnSync(process.execPath, hunchCliArgs("check", "--staged", "--strict"), { cwd: root, env: { ...env, ...(byHook ? { GIT_INDEX_FILE: join(root, ".git", "index") } : {}) }, encoding: "utf8" });
      return { out: `${r.stdout}${r.stderr}`, status: r.status };
    };
    const commit = () => git("-c", "user.name=f", "-c", "user.email=f@test.invalid", "commit", "-qm", "x");
    commit();

    const made = newRecord("decision", { title: "Dates with Intl", text: "Use Intl.", rejected: ["moment: too large"] }, { now: "2026-01-01T00:00:00.000Z", root, knownComponents: new Set(), decisions: [], home: "public", existing: () => undefined, unreadable: () => false });
    assert.ok(made.ok);
    mkdirSync(join(root, ".hunch", "decisions"), { recursive: true });
    writeFileSync(join(root, ".hunch", "decisions", `${made.record.id}.json`), JSON.stringify(made.record, null, 2));
    writeFileSync(join(root, "src", "a.txt"), "hello\n");
    git("add", "-A");
    assert.deepEqual(check(true), { out: "", status: 0 }, "a clean commit gets no line, and a record that names moment is no use of it");
    assert.match(check(false).out, /^✓ 1 changed file\(s\) touch no recorded invariants/, "somebody who asks gets an answer, and only their file counts");
    commit();

    writeFileSync(join(root, "src", "b.txt"), "moment()\n"); mkdirSync(join(root, "db")); writeFileSync(join(root, "db", "a.sql"), "select 1;\n");
    git("add", "-A");
    const { out, status } = check(true);
    assert.equal(status, 1);
    assert.match(out, /Never use moment[^]*breaks it — src\/b\.txt/);
    assert.match(out, /SQL is reviewed \(con_sql · db\/a\.sql\)\n/);
  } finally { cleanupDir(root); }
});
