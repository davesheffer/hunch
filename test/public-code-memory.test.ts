/** A public code repository whose memory lives in another repository: once it is set up to
 *  publish no memory, no record and no rule text may reach a file git would commit. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import { regenerateGrounding } from "../src/integrations/providers.js";
import { buildCorrectionConstraint } from "../src/core/correction.js";

test("after private --migrate every new record goes to the overlay, and no rule text to a committed file", { timeout: 120_000 }, () => {
  const base = tempDir("hunch-pubcode-");
  const root = join(base, "code"), overlay = join(base, "memory", ".hunch");
  const env = { ...isolatedCliEnv(base), XDG_CONFIG_HOME: join(base, "cfg") };
  const git = (...args: string[]): string => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8", env });
  const cli = (...args: string[]) => spawnSync(process.execPath, hunchCliArgs(...args), { cwd: root, encoding: "utf8", env });
  try {
    mkdirSync(join(root, "src"), { recursive: true });
    mkdirSync(overlay, { recursive: true });
    git("init", "-q");
    writeFileSync(join(root, "src/pay.ts"), "export const pay = 1;\n");
    writeFileSync(join(root, "AGENTS.md"), "# Mine\n");
    git("add", "-A");
    git("commit", "-qm", "init");

    const plain = cli("private", overlay, "--no-hook");
    assert.equal(plain.status, 0, plain.stderr);
    assert.match(plain.stdout, /still committed in THIS repository/, "a partial setup says what it leaves public");
    const migrated = cli("private", overlay, "--no-hook", "--migrate");
    assert.equal(migrated.status, 0, migrated.stderr);
    assert.deepEqual((JSON.parse(readFileSync(join(root, ".hunch/config.json"), "utf8")) as { memory: unknown }).memory, { home: "overlay", public_kinds: [] });
    assert.doesNotMatch(migrated.stdout, /still committed in THIS repository/);

    const store = new HunchStore(hunchPaths(root));
    try {
      const rule = buildCorrectionConstraint({ rule: "ZSECRET never round payments", scope_hint_file: "src/pay.ts", vouched: true, root }, "2026-01-01T00:00:00.000Z");
      assert.equal(store.captureHome(false, "constraints"), "private");
      store.putCapture("constraints", rule);
      regenerateGrounding(root, store);
      assert.ok(existsSync(join(overlay, "constraints", `${rule.id}.json`)), "the memory repository has it");
    } finally { store.close(); }
    const publishable = git("ls-files", "-co", "--exclude-standard").split("\n").filter(Boolean);
    assert.ok(publishable.includes("AGENTS.md"));
    assert.deepEqual(publishable.filter((f) => existsSync(join(root, f)) && readFileSync(join(root, f), "utf8").includes("ZSECRET")), []);

    // A repository an older version set up has the ignore block and no policy.
    const config = JSON.parse(readFileSync(join(root, ".hunch/config.json"), "utf8")) as Record<string, unknown>;
    delete config.memory;
    writeFileSync(join(root, ".hunch/config.json"), JSON.stringify(config));
    assert.match(cli("doctor").stdout, /set up to publish no memory, but new records/);
  } finally { cleanupDir(base); }
});
