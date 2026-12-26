import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupDir, tempDir } from "./fixtures.js";
import { mkConstraint, tempStore } from "./helpers.js";
import { HUNCH_START, updateClaudeMd } from "../src/integrations/claudemd.js";
import { refreshCommittableGrounding, refreshExistingGrounding, regenerateGrounding, writeAgentsMd, writeCopilotInstructions } from "../src/integrations/providers.js";
import { applyUninstall, planUninstall } from "../src/integrations/uninstall.js";

const links = { skip: process.platform === "win32" };
const blocks = (text: string): number => text.split(HUNCH_START).length - 1;
function project() {
  const { root, store, cleanup } = tempStore();
  const read = (f: string) => readFileSync(join(root, f), "utf8"), isLink = (f: string) => lstatSync(join(root, f)).isSymbolicLink();
  return { root, store, cleanup, read, isLink, write: (f: string, t: string) => writeFileSync(join(root, f), t) };
}

test("a CLAUDE.md that is a link to AGENTS.md stays one, through setup, refresh and uninstall", links, () => {
  const p = project();
  try {
    p.write("AGENTS.md", "# Ours\n\nBe kind.\n");
    symlinkSync("AGENTS.md", join(p.root, "CLAUDE.md"));
    mkdirSync(join(p.root, ".github")); symlinkSync("../AGENTS.md", join(p.root, ".github", "copilot-instructions.md"));
    updateClaudeMd(p.root, p.store); writeAgentsMd(p.root, p.store); writeCopilotInstructions(p.root, p.store);
    p.store.json.put("constraints", mkConstraint({ id: "con_new", statement: "New rule", severity: "blocking" }));
    assert.deepEqual(refreshExistingGrounding(p.root, p.store, { asked: true, exact: true }), ["AGENTS.md"]);
    regenerateGrounding(p.root, p.store);
    assert.ok(p.isLink("CLAUDE.md") && p.isLink(".github/copilot-instructions.md"));
    assert.equal(blocks(p.read("AGENTS.md")), 1);
    assert.match(p.read("CLAUDE.md"), /Be kind\.[\s\S]*con_new/);
    applyUninstall(planUninstall(p.root));
    assert.ok(p.isLink("CLAUDE.md"));
    assert.equal(p.read("CLAUDE.md"), "# Ours\n\nBe kind.\n");
  } finally { p.cleanup(); }
});

test("a linked document elsewhere in the project gets the block, and its own commit", links, () => {
  const p = project();
  try {
    const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=f", "-c", "user.email=f@test.invalid", ...a], { cwd: p.root, encoding: "utf8" });
    mkdirSync(join(p.root, "docs")); p.write("docs/ai.md", "# AI\n");
    symlinkSync("docs/ai.md", join(p.root, "CLAUDE.md"));
    git("init", "-q"); updateClaudeMd(p.root, p.store); git("add", "-A"); git("commit", "-qm", "x");
    p.store.json.put("constraints", mkConstraint({ id: "con_new", severity: "blocking" }));
    assert.deepEqual(refreshCommittableGrounding(p.root, p.store), [join(p.root, "docs", "ai.md")]);
    assert.ok(p.isLink("CLAUDE.md"));
    assert.match(p.read("docs/ai.md"), /con_new/);
  } finally { p.cleanup(); }
});

test("a link out of the project never gets this project's block", links, () => {
  const p = project(), outside = tempDir("hunch-dotfiles-");
  try {
    writeFileSync(join(outside, "CLAUDE.md"), "mine\n");
    symlinkSync(join(outside, "CLAUDE.md"), join(p.root, "CLAUDE.md"));
    updateClaudeMd(p.root, p.store);
    assert.equal(readFileSync(join(outside, "CLAUDE.md"), "utf8"), "mine\n");
  } finally { p.cleanup(); cleanupDir(outside); }
});

test("Git without links: the file that holds only the target's name is left as it is", () => {
  const p = project();
  try {
    p.write("AGENTS.md", "# Ours\n"); p.write("CLAUDE.md", "AGENTS.md");
    updateClaudeMd(p.root, p.store);
    assert.equal(p.read("CLAUDE.md"), "AGENTS.md");
    assert.equal(blocks(p.read("AGENTS.md")), 1);
  } finally { p.cleanup(); }
});

test("a CLAUDE.md that imports AGENTS.md carries no second block", () => {
  const p = project();
  try {
    p.write("CLAUDE.md", "@AGENTS.md\n");
    updateClaudeMd(p.root, p.store); writeAgentsMd(p.root, p.store);
    assert.equal(p.read("CLAUDE.md"), "@AGENTS.md\n");
    assert.equal(blocks(p.read("AGENTS.md")), 1);
    assert.deepEqual(refreshExistingGrounding(p.root, p.store, { asked: true, exact: true }), []);
    // From an earlier release: the second block goes, the person's text stays.
    p.write("CLAUDE.md", `Read this:\n\n- @./AGENTS.md\n\n${p.read("AGENTS.md").slice(p.read("AGENTS.md").indexOf(HUNCH_START))}`);
    assert.deepEqual(refreshExistingGrounding(p.root, p.store, { asked: true, exact: true }), ["CLAUDE.md"]);
    assert.equal(p.read("CLAUDE.md"), "Read this:\n\n- @./AGENTS.md\n");
    // Only talking about it is no import.
    p.write("CLAUDE.md", "Write `@AGENTS.md` to import it.\n");
    updateClaudeMd(p.root, p.store);
    assert.equal(blocks(p.read("CLAUDE.md")), 1);
    assert.ok(existsSync(join(p.root, "AGENTS.md")));
  } finally { p.cleanup(); }
});
