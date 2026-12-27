/** A team whose memory lies in a repository of its own: joining late, a server that is away, records
 *  that waited while the memory moved, and what `hunch sync` says about each. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { updateClaudeMd } from "../src/integrations/claudemd.js";
import { hunchPaths } from "../src/core/paths.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { cleanupDir, isolatedCliEnv, tempDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { mkConstraint } from "./helpers.js";

const decision = (id: string, title: string): string => `${JSON.stringify({
  id, title, topic: null, status: "accepted", context: "because", decision: title, consequences: [], alternatives_rejected: [], related_components: [], related_files: ["pay.js"],
  commit: null, supersedes: null, superseded_by: null, valid_from: "2026-01-02T00:00:00.000Z", valid_to: null, date: "2026-01-02T00:00:00.000Z",
  provenance: { source: "agent_recorded", confidence: 0.75, evidence: [] },
}, null, 2)}\n`;

function team(base: string) {
  const bare = (name: string): string => { const dir = join(base, name); execFileSync("git", ["init", "-q", "--bare", "-b", "main", dir]); return dir; };
  const person = (name: string, from?: string) => {
    const home = join(base, `home-${name}`), root = join(base, name);
    mkdirSync(home);
    writeFileSync(join(home, ".gitconfig"), `[user]\n\tname = ${name}\n\temail = ${name}@team.test\n`);
    const env = isolatedCliEnv({ HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, ".config"), GIT_ALLOW_PROTOCOL: "file", HUNCH_SYNTH_PROVIDER: "deterministic", HUNCH_DAEMON: "0", HUNCH_NO_UPDATE_CHECK: "1", NO_COLOR: "1" });
    const git = (...args: string[]): string => execFileSync("git", args, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    if (from) execFileSync("git", ["clone", "-q", from, root], { env, stdio: "ignore" }); else execFileSync("git", ["init", "-q", "-b", "main", root], { env });
    git("config", "user.name", name); git("config", "user.email", `${name}@team.test`); git("config", "commit.gpgsign", "false");
    const hunch = (...args: string[]): string => { const r = spawnSync(process.execPath, hunchCliArgs(...args), { cwd: root, env, encoding: "utf8" }); return r.stdout + r.stderr; };
    const write = (rel: string, text: string): void => { mkdirSync(join(root, rel, ".."), { recursive: true }); writeFileSync(join(root, rel), text); };
    return { root, git, hunch, write };
  };
  return { bare, person };
}

test("hunch sync says when the team's memory can't be reached, and what it got when it can", { timeout: 300_000 }, () => {
  const base = tempDir("hunch-everyday-");
  try {
    const { bare, person } = team(base), code = bare("code.git"), memory = bare("memory.git");
    const ann = person("ann");
    ann.write("pay.js", "export const pay = 1;\n");
    ann.git("add", "-A"); ann.git("commit", "-qm", "start"); ann.git("remote", "add", "origin", code);
    ann.hunch("init", "--no-index", "--no-providers");
    ann.hunch("shared", "--repo", memory);
    ann.git("add", "-A"); ann.git("commit", "-qm", "the team's memory"); ann.git("push", "-qu", "origin", "main");

    const ben = person("ben", code);
    ben.write("mail.js", "export function sendMail(to) { return `mail to ${to}`; }\n");
    ben.git("add", "-A"); ben.git("commit", "-qm", "feat: send a mail for every order");
    const joined = ben.hunch("shared", "--trust");
    assert.match(joined, /adding 1 commit\(s\) you made before this to the memory:\n[^\n]*✓ [0-9a-f]{8} /, "no command to copy");
    assert.doesNotMatch(joined, /--range/);

    assert.match(ann.hunch("sync"), /✓ Got your team's latest memory/);
    assert.match(ann.hunch("sync"), /Everything is in order/);
    renameSync(memory, `${memory}.away`);
    const away = ann.hunch("sync");
    assert.match(away, /⚠ Your team's memory could not be reached, so newer records may be missing here/);
    assert.doesNotMatch(away, /Everything (else )?is in order/);
  } finally { cleanupDir(base); }
});

test("when the team's memory moves to another address, everybody is told what to do, and it works", { timeout: 300_000 }, () => {
  const base = tempDir("hunch-everyday-moved-");
  try {
    const { bare, person } = team(base), code = bare("code.git"), memory = bare("memory.git"), next = join(base, "team-memory.git");
    const ann = person("ann");
    ann.write("pay.js", "export const pay = 1;\n");
    ann.git("add", "-A"); ann.git("commit", "-qm", "start"); ann.git("remote", "add", "origin", code);
    ann.hunch("init", "--no-index", "--no-providers");
    ann.hunch("shared", "--repo", memory);
    ann.git("add", "-A"); ann.git("commit", "-qm", "the team's memory"); ann.git("push", "-qu", "origin", "main");
    const ben = person("ben", code);
    ben.hunch("shared", "--trust");
    renameSync(memory, next);
    ben.write(".hunch-private/.hunch/decisions/dec_unsent0001.json", decision("dec_unsent0001", "Pay in cents"));
    ben.git("-C", ".hunch-private", "add", "-A"); ben.git("-C", ".hunch-private", "commit", "-qm", "saved after the move");
    ann.write(".hunch/team.json", readFileSync(join(ann.root, ".hunch/team.json"), "utf8").replace("memory.git", "team-memory.git"));
    ann.git("-c", "core.hooksPath=/dev/null", "commit", "-qam", "new address"); ann.git("push", "-q");
    ben.git("-c", "core.hooksPath=/dev/null", "pull", "-q", "--ff-only");

    const told = ben.hunch("sync"), copy = /rename the folder (\S+) and run `hunch shared --trust`/.exec(told);
    assert.match(told, /has a new address \([^)]*team-memory\.git\)[^\n]*1 saved change in it never reached the team/);
    renameSync(copy![1]!, join(base, "ben-old-copy"));
    assert.match(ben.hunch("shared", "--trust"), /connected to the team's shared memory store/);
    assert.doesNotMatch(ben.hunch("sync"), /new address|could not be reached/);
  } finally { cleanupDir(base); }
});

test("a private memory is not called the team's, and a record that waited here is not called an older branch's", { timeout: 300_000 }, () => {
  const base = tempDir("hunch-everyday-own-");
  try {
    const { bare, person } = team(base), memory = bare("memory.git"), ann = person("ann");
    ann.write("pay.js", "export const pay = 1;\n");
    ann.git("add", "-A"); ann.git("commit", "-qm", "start");
    ann.hunch("init", "--no-index", "--no-providers");
    ann.hunch("private", "--repo", memory);
    ann.git("add", "-A"); ann.git("commit", "-qm", "private memory");
    ann.write(".hunch/decisions/dec_waited0001.json", decision("dec_waited0001", "Pay in cents"));
    const said = ann.hunch("sync");
    assert.match(said, /Took 1 record that waited here for a commit into the memory outside this repository: dec_waited0001/);
    assert.doesNotMatch(said, /older branch|Commit the deleted files|your team/);
    assert.ok(existsSync(join(ann.root, ".hunch-private/.hunch/decisions/dec_waited0001.json")) && !existsSync(join(ann.root, ".hunch/decisions/dec_waited0001.json")));

    renameSync(memory, `${memory}.away`);
    ann.write(".hunch-private/.hunch/decisions/dec_later00001.json", decision("dec_later00001", "Mail once a day"));
    ann.git("-C", ".hunch-private", "add", "-A"); ann.git("-C", ".hunch-private", "commit", "-qm", "saved offline");
    assert.match(ann.hunch(), /1 saved change only this computer has: hunch sync sends it/);
    assert.match(ann.hunch("sync"), /⚠ Your private memory's repository could not be reached[^\n]*1 saved change waits to be sent/);
    renameSync(`${memory}.away`, memory);
    assert.match(ann.hunch("sync"), /✓ Sent 1 saved change to your private memory's repository/);
  } finally { cleanupDir(base); }
});

test("hunch sync brings an outdated CLAUDE.md up to date itself", { timeout: 120_000 }, () => {
  const base = tempDir("hunch-everyday-docs-");
  try {
    const ann = team(base).person("ann");
    ann.write("pay.js", "export const pay = 1;\n");
    ann.hunch("init", "--no-index", "--no-providers");
    const store = new HunchStore(hunchPaths(ann.root));
    updateClaudeMd(ann.root, store);
    store.json.put("constraints", mkConstraint({ id: "con_lodash0001", statement: "Never import lodash", severity: "blocking", scope: ["pay.js"] }));
    store.close();
    ann.git("add", "-A"); ann.git("commit", "-qm", "start");
    const said = ann.hunch("sync");
    assert.match(said, /✓ Updated [^\n]*CLAUDE\.md[^\n]* for you to commit/);
    assert.doesNotMatch(said, /hunch grounding/);
    const doc = readFileSync(join(ann.root, "CLAUDE.md"), "utf8");
    assert.match(doc, /Never import lodash/);
    ann.write(".hunch/decisions/dec_count00001.json", decision("dec_count00001", "Pay in cents"));
    ann.hunch("sync");
    assert.equal(readFileSync(join(ann.root, "CLAUDE.md"), "utf8"), doc, "one record more is no reason to change a file for everybody");
    assert.match(ann.hunch("sync"), /Everything is in order/);
  } finally { cleanupDir(base); }
});
