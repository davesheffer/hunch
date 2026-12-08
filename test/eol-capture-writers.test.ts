import { sharedPersonEnv, cleanupDir } from "./fixtures.js";
Object.assign(process.env, sharedPersonEnv());
/**
 * EOL regressions #730 (grounding docs staged with the repo's EOL settings on capture commits) and
 * #731 (codex TOML + slash-command writers keep the file's EOL). Every repository is a temp repo.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hunchPaths } from "../src/core/paths.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { writeCodexConfig } from "../src/integrations/providers.js";
import { writeSlashCommands } from "../src/integrations/scaffold.js";
import { commitAndPushHunch } from "../src/extractors/git.js";

const gitEnv = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", HUNCH_PRIVATE_DIR: "", HUNCH_SYNTH_PROVIDER: "deterministic" };
const git = (root: string, ...args: string[]): string => execFileSync("git", ["-C", root, ...args], { env: gitEnv, encoding: "utf8" }).trim();
const tmp = (t: { after: (f: () => void) => void }, name: string): string => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), name)));
  t.after(() => cleanupDir(root));
  return root;
};


test("#730: grounding docs stage with the repo's EOL settings (CRLF working copy commits as LF under autocrlf=true)", t => {
  const root = tmp(t, "hunch-eol-capture-");
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "core.autocrlf", "false");
  writeFileSync(join(root, ".gitignore"), ".hunch-cache/\n.hunch/local.json\n.hunch/*.sqlite*\n");
  writeFileSync(join(root, "CLAUDE.md"), "# project\nline two\n");
  const seed = new HunchStore(hunchPaths(root));
  try { seed.json.ensureDirs(); } finally { seed.close(); }
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "init");
  git(root, "config", "core.autocrlf", "true");
  writeFileSync(join(root, "CLAUDE.md"), "# project\r\nline two\r\nadded\r\n");
  mkdirSync(join(root, ".hunch", "constraints"), { recursive: true });
  writeFileSync(join(root, ".hunch", "constraints", "con_eol0000001.json"), "{}\n");
  const result = commitAndPushHunch(hunchPaths(root).hunch, "hunch: capture", { push: false, alsoStage: [join(root, "CLAUDE.md")] });
  assert.equal(result, "committed");
  const blob = execFileSync("git", ["-C", root, "cat-file", "blob", "HEAD:CLAUDE.md"], { env: gitEnv }).toString("utf8");
  assert.equal(blob, "# project\nline two\nadded\n", "the committed blob is LF, not the CRLF working bytes");
});

test("#731: the codex TOML writer keeps CRLF, LF and defaults new files to LF", t => {
  const inv = { command: "hunch", args: [] as string[] };
  const crlf = tmp(t, "hunch-toml-crlf-");
  mkdirSync(join(crlf, ".codex"));
  writeFileSync(join(crlf, ".codex", "config.toml"), 'model = "x"\r\n[other]\r\nk = 1\r\n');
  const text = readFileSync(writeCodexConfig(crlf, inv), "utf8");
  assert.ok(text.includes("[mcp_servers.hunch]"));
  assert.equal(text.replace(/\r\n/g, ""), text.replace(/\r\n/g, "").replace(/[\r\n]/g, "!"), "no bare LF or CR remains");
  assert.ok(!/(^|[^\r])\n/.test(text), "no bare LF in a CRLF file");
  const lf = tmp(t, "hunch-toml-lf-");
  mkdirSync(join(lf, ".codex"));
  writeFileSync(join(lf, ".codex", "config.toml"), 'model = "x"\n');
  assert.ok(!readFileSync(writeCodexConfig(lf, inv), "utf8").includes("\r"));
  const fresh = tmp(t, "hunch-toml-new-");
  assert.ok(!readFileSync(writeCodexConfig(fresh, inv), "utf8").includes("\r"));
});

test("#731: slash commands keep the existing file's EOL", t => {
  const root = tmp(t, "hunch-slash-eol-");
  writeSlashCommands(root);
  const dir = join(root, ".claude", "commands");
  const file = join(dir, "hunch-capture.md");
  const target = existsSync(file) ? file : join(dir, readdirSync(dir).find((n) => n.startsWith("hunch-"))!);
  assert.ok(!readFileSync(target, "utf8").includes("\r"), "new file is LF");
  writeFileSync(target, readFileSync(target, "utf8").replace(/\n/g, "\r\n"));
  writeSlashCommands(root);
  const crlf = readFileSync(target, "utf8");
  assert.ok(crlf.includes("\r\n") && !/(^|[^\r])\n/.test(crlf), "CRLF stays CRLF");
  writeFileSync(target, crlf.replace(/\r\n/g, "\n"));
  writeSlashCommands(root);
  assert.ok(!readFileSync(target, "utf8").includes("\r"), "LF stays LF");
});
