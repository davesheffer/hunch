import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { updateHunch, runNpm, runningFromGlobalInstall, probeGlobalRoot, type Manager } from "../src/cli/update.js";
import { Command } from "commander";
import { registerIntegrationCommands } from "../src/cli/integrations.js";
import { inspectIntegrations } from "../src/integrations/health.js";
import { SCHEMA_VERSION } from "../src/core/migrate.js";
import { writeCodexConfig, writeCodexHooks } from "../src/integrations/providers.js";

const pkg = "@davesheffer/hunch";
function fixture(manifest?: unknown) {
  const root = mkdtempSync(join(tmpdir(), "hunch-update-"));
  if (manifest !== undefined) writeFileSync(join(root, "package.json"), JSON.stringify(manifest));
  const calls: string[][] = [];
  const logs: string[] = [];
  const run = (args: string[]) => { calls.push(args); return args[0] === "ls" ? JSON.stringify({ dependencies: { [pkg]: { version: "9.8.7" } } }) : JSON.stringify("9.8.7"); };
  return { root, calls, logs, run, log: (line: string) => { logs.push(line); }, cleanup: () => cleanupDir(root) };
}

for (const [section, flag] of [["dependencies", "--save-prod"], ["devDependencies", "--save-dev"], ["optionalDependencies", "--save-optional"]]) {
  test(`update preserves ${section}, uses exact latest and a fresh aliased repair process`, () => {
    const f = fixture({ [section!]: { [pkg]: "1.0.0" } });
    try {
      updateHunch(f.root, {}, f.run, f.log, () => null);
      assert.deepEqual(f.calls, [
        ["view", `${pkg}@latest`, "version", "--json"],
        ["install", flag, "--save-exact", `${pkg}@9.8.7`],
        ["exec", "--yes", `--package=hunch-exact@npm:${pkg}@9.8.7`, "--", "hunch", "integrations", "repair-pins"],
      ]);
      assert.match(f.logs.at(-1)!, /Restart or reconnect/);
    } finally { f.cleanup(); }
  });
}

test("global-only installations need no package.json; --global also updates a local install's global CLI", () => {
  for (const manifest of [undefined, { devDependencies: { [pkg]: "1.0.0" } }]) {
    const f = fixture(manifest);
    try {
      updateHunch(f.root, { global: true }, f.run, f.log, () => null);
      assert.ok(f.calls.some(c => c.join(" ") === `install --global ${pkg}@9.8.7`));
    } finally { f.cleanup(); }
  }
});

test("a repository that was never set up is told to run hunch init, not failed", () => {
  const f = fixture({ name: "consumer" });
  const previousCwd = process.cwd(), previousExitCode = process.exitCode, previousLog = console.log;
  const run = (command: string): { out: string; code: typeof process.exitCode } => {
    const lines: string[] = [];
    console.log = (line: string) => { lines.push(line); };
    process.exitCode = undefined;
    const program = new Command();
    registerIntegrationCommands(program, () => []);
    program.parse(["node", "hunch", "integrations", command]);
    return { out: lines.join("\n"), code: process.exitCode };
  };
  try {
    mkdirSync(join(f.root, ".git"));
    process.chdir(f.root);
    const repaired = run("repair-pins");
    assert.equal(repaired.code, undefined);
    assert.match(repaired.out, /not set up in this repository.*hunch init/);
    assert.doesNotMatch(repaired.out, /ERROR|up to date already/);
    // The CI check still fails: there it means a missing setup.
    assert.equal(run("check").code, 1);
    updateHunch(f.root, {}, f.run, f.log, () => null);
    assert.match(f.logs.at(-1)!, /hunch init/);
    assert.doesNotMatch(f.logs.at(-1)!, /check passed/);
  } finally {
    console.log = previousLog;
    process.exitCode = previousExitCode;
    process.chdir(previousCwd);
    f.cleanup();
  }
});

test("preview only reads the registry", () => {
  const f = fixture();
  try {
    updateHunch(f.root, { dryRun: true }, f.run, f.log, () => null);
    assert.equal(f.calls.length, 1);
    assert.deepEqual(f.logs, ["The latest Hunch is 9.8.7. hunch update would bring to it:", "  · the Hunch on this computer", "  · what Hunch set up in this project"]);
    assert.ok(!f.logs.some(line => line.includes("check passed")));
  } finally { f.cleanup(); }
});

test("update ends with one short line that is also true when nothing changed; Codex's step is said once, by the repair", () => {
  const f = fixture();
  try {
    mkdirSync(join(f.root, ".codex"));
    const file = join(f.root, ".codex", "hooks.json");
    writeFileSync(file, '{"hooks":{}}');
    updateHunch(f.root, {}, f.run, f.log, () => null);
    assert.equal(f.logs.at(-1), "Done: Hunch 9.8.7. Restart or reconnect your assistants to load it, and commit the files it changed, if any, so your team gets them.");
    assert.doesNotMatch(f.logs.join("\n"), /Codex|check passed|not verified/);
    assert.equal(readFileSync(file, "utf8"), '{"hooks":{}}');
  } finally { f.cleanup(); }
});

test("pin repair gives Codex trust guidance only when its hook commands changed", () => {
  const f = fixture({ dependencies: { [pkg]: "9.8.7" } });
  const previousCwd = process.cwd(), previousExitCode = process.exitCode;
  const previousLog = console.log;
  try {
    mkdirSync(join(f.root, ".git"));
    const inv = { command: "npx", args: ["-y", `--package=hunch-exact@npm:${pkg}@1.0.0`, "hunch"] };
    writeCodexConfig(f.root, inv);
    writeCodexHooks(f.root, inv);
    process.chdir(f.root);
    console.log = f.log;
    const run = () => {
      const program = new Command();
      registerIntegrationCommands(program, () => []);
      program.parse(["node", "hunch", "integrations", "repair-pins"]);
    };
    run();
    assert.match(f.logs.join("\n"), /\/hooks.*review.*trust.*changed commands/i);
    assert.match(f.logs.join("\n"), /new session/i);
    assert.equal(process.exitCode, previousExitCode);
    f.logs.length = 0;
    run();
    assert.doesNotMatch(f.logs.join("\n"), /\/hooks/);
  } finally {
    console.log = previousLog;
    process.chdir(previousCwd);
    process.exitCode = previousExitCode;
    f.cleanup();
  }
});

test("an older Hunch never takes a newer project's settings back, and says to update itself", () => {
  const cases: Array<[string, unknown, string, RegExp]> = [
    ["the CLI is older", undefined, "99.0.0", /uses Hunch 99\.0\.0, newer than .*npm i -g @davesheffer\/hunch@99\.0\.0/s],
    ["package.json is behind", { dependencies: { [pkg]: "1.0.0" } }, "1.5.0", /1\.5\.0, newer than the 1\.0\.0 in its package\.json.*hunch update/s],
  ];
  for (const [name, manifest, pinned, says] of cases) {
    const f = fixture(manifest), cwd = process.cwd(), exit = process.exitCode, { log, error } = console;
    try {
      mkdirSync(join(f.root, ".git"));
      const inv = { command: "npx", args: ["-y", `--package=hunch-exact@npm:${pkg}@${pinned}`, "hunch"] };
      writeCodexConfig(f.root, inv);
      writeCodexHooks(f.root, inv);
      const files = () => [".codex/config.toml", ".codex/hooks.json"].map((p) => readFileSync(join(f.root, p), "utf8"));
      const before = files();
      const drift = inspectIntegrations(f.root).issues.filter((i) => i.code === "version-drift").map((i) => i.detail);
      assert.ok(drift.length > 0 && drift.every((d) => d.endsWith("run hunch update")), `${name}: ${drift}`);
      process.chdir(f.root);
      console.log = f.log; console.error = f.log;
      const program = new Command();
      registerIntegrationCommands(program, () => { throw new Error("nothing may be written"); });
      program.parse(["node", "hunch", "integrations", "repair-pins"]);
      assert.equal(process.exitCode, 1, name);
      assert.match(f.logs.join("\n"), says, name);
      assert.deepEqual(files(), before, name);
    } finally { console.log = log; console.error = error; process.chdir(cwd); process.exitCode = exit; f.cleanup(); }
  }
});

test("update stops where npm offers an older Hunch than the project has", () => {
  for (const manifest of [{ dependencies: { [pkg]: "^10.0.0" } }, undefined]) {
    const f = fixture(manifest);
    try {
      if (!manifest) {
        mkdirSync(join(f.root, ".git"));
        writeCodexConfig(f.root, { command: "npx", args: ["-y", `--package=hunch-exact@npm:${pkg}@10.0.0`, "hunch"] });
      }
      assert.throws(() => updateHunch(f.root, {}, f.run, f.log, () => null), /uses Hunch 10\.0\.0, newer than 9\.8\.7.*Nothing was changed/);
      assert.deepEqual(f.calls.map((c) => c[0]), ["view"], "npm was only asked");
    } finally { f.cleanup(); }
  }
});

test("after an update, an older memory format is told once with the command, and stays as it is", () => {
  for (const version of [1, SCHEMA_VERSION]) {
    const f = fixture(), cwd = process.cwd(), exit = process.exitCode, { log } = console;
    try {
      mkdirSync(join(f.root, ".git"));
      mkdirSync(join(f.root, ".hunch"));
      const file = join(f.root, ".hunch/manifest.json"), text = JSON.stringify({ schema_version: version });
      writeFileSync(file, text);
      process.chdir(f.root);
      console.log = f.log;
      const program = new Command();
      registerIntegrationCommands(program, () => []);
      program.parse(["node", "hunch", "integrations", "repair-pins"]);
      assert.equal(f.logs.filter((l) => /older format \(v1.*hunch migrate$/.test(l)).length, version === 1 ? 1 : 0, f.logs.join("\n"));
      assert.equal(readFileSync(file, "utf8"), text);
    } finally { console.log = log; process.chdir(cwd); process.exitCode = exit; f.cleanup(); }
  }
});

test("failed install never launches repair; failed repair never reports success", () => {
  for (const failure of ["install", "exec"]) {
    const f = fixture();
    try {
      assert.throws(() => updateHunch(f.root, {}, args => {
        f.calls.push(args);
        if (args[0] === failure) throw new Error("simulated failure");
        return args[0] === "ls" ? JSON.stringify({ dependencies: { [pkg]: { version: "9.8.7" } } }) : '"9.8.7"';
      }, f.log, () => null), /simulated failure/);
      assert.equal(f.calls.at(-1)![0], failure);
      assert.ok(!f.logs.some(line => line.includes("check passed")));
    } finally { f.cleanup(); }
  }
});

test("ambiguous, unsupported and source manifests fail before package installation", () => {
  for (const manifest of [null, [], { name: pkg }, { dependencies: [] },
    { dependencies: { [pkg]: "1" }, devDependencies: { [pkg]: "2" } },
    { dependencies: { [pkg]: "1" }, packageManager: "pnpm@10" },
    { dependencies: { [pkg]: "1" }, workspaces: ["packages/*"] }]) {
    const f = fixture(manifest);
    try {
      assert.throws(() => updateHunch(f.root, {}, f.run, f.log, () => null));
      assert.equal(f.calls.length, 0);
    } finally { f.cleanup(); }
  }
});

test("invalid registry versions and shell metacharacters cannot reach a subprocess", () => {
  const f = fixture();
  try {
    for (const version of ["1.2.3 & echo bad", "latest", ["1.2.3"], null]) {
      assert.throws(() => updateHunch(f.root, {}, () => JSON.stringify(version), f.log, () => null), /invalid Hunch version/);
    }
    assert.throws(() => runNpm(f.root, ["--version", "&echo"]), /unsafe npm argument/);
  } finally { f.cleanup(); }
});

test("npm runner resolves the platform launcher and propagates subprocess failures", () => {
  const f = fixture();
  try {
    assert.match(runNpm(f.root, ["--version"], true).trim(), /^\d+\.\d+\.\d+$/);
    assert.throws(() => runNpm(f.root, ["hunch-nonexistent-command"], true), /failed/);
  } finally { f.cleanup(); }
});

test("a globally running CLI with a local dependency is upgraded globally too (#752)", () => {
  const f = fixture({ devDependencies: { [pkg]: "1.0.0" } });
  try {
    updateHunch(f.root, {}, f.run, f.log, () => "npm");
    assert.deepEqual(f.calls.map(c => c.join(" ")), [
      `view ${pkg}@latest version --json`,
      `install --save-dev --save-exact ${pkg}@9.8.7`,
      `exec --yes --package=hunch-exact@npm:${pkg}@9.8.7 -- hunch integrations repair-pins`,
      `install --global ${pkg}@9.8.7`,
      `ls --global --depth=0 --json ${pkg}`,
    ]);
  } finally { f.cleanup(); }
});

test("a failing npm install propagates and stops before repair-pins (#752)", () => {
  const f = fixture();
  try {
    const run = (args: string[]) => {
      f.calls.push(args);
      if (args[0] === "install") throw new Error("npm install --global failed (1): EACCES");
      return JSON.stringify("9.8.7");
    };
    assert.throws(() => updateHunch(f.root, {}, run, f.log, () => null), /EACCES/);
    assert.ok(!f.calls.some(c => c[0] === "exec"));
    assert.ok(!f.logs.some(l => /Hunch updated/.test(l)));
  } finally { f.cleanup(); }
});

test("the global version is verified after install and a mismatch fails (#752)", () => {
  const f = fixture();
  try {
    const run = (args: string[]) => args[0] === "ls" ? JSON.stringify({ dependencies: { [pkg]: { version: "1.0.0" } } }) : JSON.stringify("9.8.7");
    assert.throws(() => updateHunch(f.root, {}, run, f.log, () => null), /global Hunch is 1\.0\.0 after install, expected 9\.8\.7/);
    assert.ok(!f.logs.some(l => /Hunch updated/.test(l)));
  } finally { f.cleanup(); }
});

test("a failing global step after a local update leaves pins repaired and prints the exact command to finish (#752)", () => {
  const f = fixture({ devDependencies: { [pkg]: "1.0.0" } });
  try {
    const run = (args: string[]) => {
      f.calls.push(args);
      if (args.includes("--global") && args[0] === "install") throw new Error("EACCES");
      return JSON.stringify("9.8.7");
    };
    assert.throws(() => updateHunch(f.root, {}, run, f.log, () => "npm"), /EACCES/);
    assert.ok(f.calls.some(c => c[0] === "exec"), "repair-pins ran before the global step");
    assert.ok(f.logs.some(l => l.includes(`Run this to finish: npm install --global ${pkg}@9.8.7`)));
  } finally { f.cleanup(); }
});

for (const [label, opts, isGlobal] of [["explicit --global", { global: true }, () => null], ["auto-detected global", {}, () => "npm"]] as const) {
  test(`a failing repair-pins still installs and verifies globally, then rethrows (${label}) (#752)`, () => {
    const f = fixture({ devDependencies: { [pkg]: "1.0.0" } });
    try {
      const run = (args: string[]) => {
        f.calls.push(args);
        if (args[0] === "exec") throw new Error("Missing Hunch PostToolUseFailure handler");
        return f.run(args);
      };
      assert.throws(() => updateHunch(f.root, opts, run, f.log, isGlobal), /PostToolUseFailure/);
      const lines = f.calls.map(c => c.join(" "));
      assert.ok(lines.includes(`install --global ${pkg}@9.8.7`) && lines.some(l => l.startsWith("ls --global")));
    } finally { f.cleanup(); }
  });
}

test("repair-pins and global install both failing are both reported (#752)", () => {
  const f = fixture({ devDependencies: { [pkg]: "1.0.0" } });
  try {
    const run = (args: string[]) => {
      if (args[0] === "exec") throw new Error("drift");
      if (args[0] === "install" && args.includes("--global")) throw new Error("EACCES");
      return f.run(args);
    };
    assert.throws(() => updateHunch(f.root, { global: true }, run, f.log, () => null), /drift.*EACCES/);
    assert.ok(f.logs.some(l => l.includes(`Run this to finish: npm install --global ${pkg}@9.8.7`)));
  } finally { f.cleanup(); }
});

test("the manager that owns the running binary is detected; failing probes mean not global", () => {
  const f = fixture();
  try {
    for (const owner of ["npm", "pnpm"] as const) {
      const dir = join(f.root, owner);
      mkdirSync(join(dir, "pkg"), { recursive: true });
      const entry = join(dir, "pkg", "index.js");
      writeFileSync(entry, "");
      const probe = (manager: Manager) => {
        if (manager !== owner) throw new Error("not installed");
        return dir;
      };
      assert.equal(runningFromGlobalInstall(f.root, probe, entry), owner);
    }
    const entry = join(f.root, "npm", "pkg", "index.js");
    assert.equal(runningFromGlobalInstall(f.root, () => { throw new Error("missing"); }, entry), null);
  } finally { f.cleanup(); }
});

test("a link under the global root that resolves outside it is still global (pnpm 11 store)", t => {
  const f = fixture();
  try {
    const store = join(f.root, "store", "hunch");
    const globalRoot = join(f.root, "global");
    mkdirSync(store, { recursive: true });
    mkdirSync(globalRoot);
    writeFileSync(join(store, "index.js"), "");
    try { symlinkSync(store, join(globalRoot, "hunch"), process.platform === "win32" ? "junction" : "dir"); }
    catch { return t.skip("cannot create a directory link"); }
    const probe = (manager: Manager) => {
      if (manager !== "pnpm") throw new Error("not installed");
      return globalRoot;
    };
    assert.equal(runningFromGlobalInstall(f.root, probe, join(globalRoot, "hunch", "index.js")), "pnpm");
  } finally { f.cleanup(); }
});

test("an npm-linked checkout under npm's global root is not a global install", t => {
  const f = fixture();
  try {
    const checkout = join(f.root, "checkout");
    const globalRoot = join(f.root, "npm-global");
    mkdirSync(checkout, { recursive: true });
    mkdirSync(globalRoot);
    writeFileSync(join(checkout, "index.js"), "");
    try { symlinkSync(checkout, join(globalRoot, "hunch"), process.platform === "win32" ? "junction" : "dir"); }
    catch { return t.skip("cannot create a directory link"); }
    const probe = (manager: Manager) => {
      if (manager !== "npm") throw new Error("not installed");
      return globalRoot;
    };
    assert.equal(runningFromGlobalInstall(f.root, probe, join(globalRoot, "hunch", "index.js")), null);
  } finally { f.cleanup(); }
});

test("a pnpm global CLI gets the pnpm command and no npm global install", () => {
  for (const manifest of [undefined, { devDependencies: { [pkg]: "1.0.0" } }]) {
    const f = fixture(manifest);
    try {
      updateHunch(f.root, { global: true }, f.run, f.log, () => "pnpm");
      assert.equal(f.logs.filter(l => l.includes(`Run: pnpm add -g ${pkg}@latest`)).length, 1);
      assert.match(f.logs.at(-2)!, /pnpm add -g/);
      assert.ok(!f.calls.some(c => c.includes("--global")));
      assert.ok(f.calls.some(c => c[0] === "exec"));
      assert.match(f.logs.at(-1)!, /Restart or reconnect/);
    } finally { f.cleanup(); }
  }
});

test("a Bun global install under BUN_INSTALL is detected", () => {
  const f = fixture();
  const saved = process.env.BUN_INSTALL;
  try {
    const bunHome = join(f.root, "bun-home");
    process.env.BUN_INSTALL = bunHome;
    assert.equal(probeGlobalRoot("bun", f.root), join(bunHome, "install", "global", "node_modules"));
  } finally {
    if (saved === undefined) delete process.env.BUN_INSTALL; else process.env.BUN_INSTALL = saved;
    f.cleanup();
  }
});

test("without a network, update says so in one line and changes nothing", () => {
  const f = fixture();
  try {
    const offline = (args: string[]): string => { f.calls.push(args); throw new Error("npm view failed (1): npm error code ENOTFOUND\nnpm error at ClientRequest.<anonymous>"); };
    assert.throws(() => updateHunch(f.root, {}, offline, f.log, () => null), { message: "npm could not be reached. Nothing was changed." });
    assert.equal(f.calls.length, 1);
    assert.throws(() => updateHunch(f.root, {}, () => { throw new Error("npm view failed (1): npm error code E403\nat x"); }, f.log, () => null), { message: "npm view failed (1): npm error code E403\nNothing was changed." });
  } finally { f.cleanup(); }
});
