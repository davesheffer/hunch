"use strict";
// Bringing a project's own Hunch up to date: after a yes, or by itself for who said "always". The files go into a
// commit of their own only when nothing in them is the person's unfinished work and the branch is one to work on.
const F = require("fs"), P = require("path"), C = require("crypto"), { spawnSync } = require("child_process");
const { VERSION, newer, machine, run: hunch } = require("./carried.cjs");
const text = (f) => { try { return F.readFileSync(f, "utf8"); } catch { return ""; } };
const json = (f) => { try { return JSON.parse(text(f)); } catch { return null; } };
/** Whole or not at all. */
const save = (f, v) => { F.mkdirSync(P.dirname(f), { recursive: true }); const part = `${f}.${process.pid}.tmp`; F.writeFileSync(part, v, { mode: 0o600 }); F.renameSync(part, f); };
const config = (dir) => P.join(dir, ".hunch", "config.json");
const command = (what, dir) => `node "${P.join(__dirname, "gate.cjs").replace(/\\/g, "/")}" ${what} "${dir.replace(/\\/g, "/")}"`;
const FILE = "always-update.json", TRIED = "asked-to-update.json";
/** Said on this machine for every project, or kept in this one, which is all a new cloud machine can know. */
const isAlways = (dir) => json(config(dir))?.update === "always" || !!json(machine(FILE))?.on;
/** Keeps "always" in the project, in the config file it has. One without gets it from the setup, which writes its own settings first. */
function remember(dir) { const c = json(config(dir)); if (c && typeof c === "object" && !Array.isArray(c) && c.update !== "always") save(config(dir), `${JSON.stringify({ ...c, update: "always" }, null, 2)}\n`); }
const NOT_HERE = /^(?:main|master|prod|production|live|stage|staging|preprod|pre-production|uat|(?:release|releases|deploy|hotfix)\/.+)$/i;

const NAME = "@davesheffer/hunch";
/** The project's own dependency on Hunch, if it has one, and the package.json list it is in. */
const dependency = (dir) => { const pkg = json(P.join(dir, "package.json")); for (const list of ["dependencies", "devDependencies", "optionalDependencies"]) if (typeof pkg?.[list]?.[NAME] === "string") return { list, version: pkg[list][NAME] }; return null; };
/** The Hunch versions a project's own files name, newest last. None for Hunch itself. */
function versions(dir) {
  if (json(P.join(dir, "package.json"))?.name === NAME) return [];
  const at = [...(text(P.join(dir, ".claude", "settings.json")) + text(P.join(dir, ".mcp.json"))).matchAll(/@davesheffer\/hunch@(\d+\.\d+\.\d+)/g)].map((m) => m[1]), dep = /^[~^]?(\d+\.\d+\.\d+)$/.exec(dependency(dir)?.version ?? "")?.[1];
  return [...at, ...(dep ? [dep] : [])].sort((a, b) => (newer(a, b) ? 1 : newer(b, a) ? -1 : 0));
}
/** A dependency is its package manager's to change, and that fetches from the network: the assistant runs it in the open. */
function packageCommand(dir, list) {
  const pkg = json(P.join(dir, "package.json")), has = (f) => F.existsSync(P.join(dir, f));
  const manager = /^(npm|pnpm|yarn|bun)@/.exec(pkg?.packageManager ?? "")?.[1] ?? (has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : has("bun.lock") || has("bun.lockb") ? "bun" : "npm"), save = manager === "npm" || manager === "pnpm";
  const flags = { dependencies: save ? "--save-prod " : "", devDependencies: save ? "--save-dev " : "--dev ", optionalDependencies: save ? "--save-optional " : "--optional " }[list];
  return `${manager} ${manager === "npm" ? "install" : "add"} ${flags}${save ? "--save-exact" : "--exact"} ${manager === "pnpm" && has("pnpm-workspace.yaml") ? "--workspace-root " : ""}${NAME}@${VERSION}`;
}

// HUNCH_SYNC: Hunch's own commit hook has nothing to learn from an update of Hunch.
function gitIn(dir) { return (...a) => { const r = spawnSync("git", ["--literal-pathspecs", "-C", dir, ...a], { encoding: "utf8", windowsHide: true, timeout: 60_000, env: { ...process.env, HUNCH_SYNC: "1" }, maxBuffer: 64 * 1024 * 1024 }); return { ok: r.status === 0, out: r.stdout ?? "", err: (r.stderr ?? "").trim() }; }; }
/** Every file git sees as changed, with what is in it. */
function changed(git, dir) {
  const r = git("status", "--porcelain=v1", "-z", "--no-renames", "-uall"); if (!r.ok) return null;
  return new Map(r.out.split("\0").filter(Boolean).map((l) => l.slice(3)).filter((p) => !/(?:^|\/)(?:node_modules|\.hunch-cache)\//.test(p)).map((p) => {
    try { return [p, C.createHash("sha1").update(F.readFileSync(P.join(dir, p))).digest("hex")]; } catch { return [p, "gone"]; }
  }));
}
/** Why no commit of its own belongs here; empty when it does. The team's `auto_commit` decides as it does for memory,
 * except "next-commit", the start of every new project: it says how memory travels, and "always" is a yes to this commit. */
function heldBack(git, dir) {
  const branch = git("symbolic-ref", "--short", "-q", "HEAD").out.trim(); if (!branch) return "no branch is checked out";
  const at = git("rev-parse", "--path-format=absolute", "--git-dir").out.trim();
  if (["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"].some((f) => F.existsSync(P.join(at, f)))) return "a merge or rebase is under way";
  const raw = text(config(dir)), rule = raw ? json(config(dir)) : {}; if (!rule) return ".hunch/config.json can't be read";
  const a = rule.auto_commit, named = a && typeof a === "object" ? a : {};
  if (Array.isArray(named.branches)) return named.branches.includes(branch) ? "" : `the project keeps such commits off ${branch}`;
  const some = Array.isArray(named.milestones) ? named.milestones : [];
  if (some.includes(`!${branch}`) || !(a === undefined || a === true || a === "milestones" || a === "next-commit" || Array.isArray(named.milestones))) return "the project's settings want no commits by Hunch here";
  const main = git("symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD").out.trim().replace(/^origin\//, "");
  return !some.includes(branch) && (branch === main || NOT_HERE.test(branch)) ? `${branch} is a branch others build on` : "";
}

/** `node gate.cjs update|always|ask <project>`: brings it to the version inside this plugin. What it prints is for the assistant. */
async function update(what, given) {
  const version = VERSION, dir = P.resolve(given || "."), name = P.basename(dir), say = (...l) => console.log(l.filter(Boolean).join("\n"));
  if (what === "ask") {
    F.rmSync(machine(FILE), { force: true });
    const c = json(config(dir)); if (c?.update) { delete c.update; save(config(dir), `${JSON.stringify(c, null, 2)}\n`); }
    say("From now on the user is asked again before a project's Hunch is updated.", c && "Other projects where they said \"always\" in a cloud session keep it in .hunch/config.json, as \"update\"."); return 0;
  }
  if (!F.existsSync(P.join(dir, ".git"))) { console.error(`${dir} is not the top folder of a git project.`); return 1; }
  if (!F.existsSync(P.join(dir, ".hunch"))) { console.error(`${name} has no Hunch yet. To add it: \`${command("add", dir)}\`, once the user wants it.`); return 1; }
  const git = gitIn(dir), before = changed(git, dir); if (!before) { console.error("git can't read this project."); return 1; }
  if (what === "always") { save(machine(FILE), JSON.stringify({ on: new Date().toISOString().slice(0, 10) })); remember(dir); }
  const told = () => what === "always" ? `From now on every project they work in on this computer is updated like this.${json(config(dir))?.update === "always" ? " This project remembers it too, for cloud sessions and for teammates who use the plugin." : ""}` : "";
  const own = versions(dir).pop(), dep = dependency(dir);
  if (newer(own, version)) { say(`${name} already has Hunch ${own}, which is newer than the ${version} in this plugin. Nothing was changed.`, told()); return 0; }
  if (dep && dep.version !== version) { say(`${name} has Hunch in its package.json, so its package manager updates it. In ${dir} run \`${packageCommand(dir, dep.list)}\`, and after that \`${command("update", dir)}\`, which brings the rest to the same version. If the first one fails, change nothing more and tell the user.`, told()); return 0; }
  // The new version updates the project: what an old one gets wrong about updating no longer matters.
  let r = hunch(dir, "integrations", "repair-pins");
  // Its records stay in their format until a person decides: the whole team shares them.
  const format = String(r.stdout ?? "").split("\n").find((l) => l.includes("hunch migrate")) ?? "", later = format && `It also said: "${format.trim()}" Tell the user, and don't run it without their yes.`;
  // "Always" is a yes to all of it: what an older setup never had, for an assistant or in this clone, is added too.
  if (r.status === 0 && isAlways(dir)) r = hunch(dir, "init", "--all-assistants");
  if (r.status === 0 && what === "always") remember(dir);
  const after = changed(git, dir) ?? new Map(), files = [...after].filter(([p, h]) => before.get(p) !== h).map(([p]) => p), list = files.length ? `It changed: ${files.slice(0, 20).join(", ")}${files.length > 20 ? ` and ${files.length - 20} more` : ""}.` : "";
  if (r.status !== 0) {
    // Not again by itself for this version: a person has to look first.
    const tried = machine(TRIED); save(tried, JSON.stringify({ ...json(tried), [`! ${dir}`]: version }));
    say(`Hunch ${version} could not finish updating ${name}. ${list ? `${list} Nothing was committed.` : "Nothing was changed."} Tell the user in one or two sentences what needs their hand, and change nothing more for it without asking. What it said:`, `${r.stdout ?? ""}\n${r.stderr ?? ""}${r.error ? r.error.message : ""}`.trim().slice(-2500)); return 1;
  }
  if (!files.length) { say(`${name} already has Hunch ${version}.`, later); return 0; }
  if (what === "update" && !isAlways(dir)) { say(`Hunch updated to ${version} in ${name}. ${list} Say so in one line, and leave committing to the user.`, later); return 0; }
  const mine = files.filter((p) => before.has(p)), why = dep && before.has("package.json") ? "package.json and the lock file changed with it" : mine.length ? `${mine.join(", ")} already had unsaved changes` : heldBack(git, dir);
  if (!why) {
    const done = git("add", "--", ...files).ok ? git("commit", "-q", "-m", `Update Hunch to ${version}`, "--", ...files) : { ok: false, err: "git add failed" };
    if (done.ok) { say(`Hunch updated to ${version} in ${name}, in a commit of its own; nothing was pushed. Tell the user in one line: "Hunch updated to ${version}".`, later, told(), `If they don't want this any more: \`${command("ask", dir)}\``); return 0; }
    git("reset", "-q", "--", ...files);
    say(`Hunch updated to ${version} in ${name}, but git refused the commit: ${done.err.slice(-600) || "no reason given"}`, `${list} Tell the user in one line; the files can go along with the next commit.`, later, told()); return 0;
  }
  say(`Hunch updated to ${version} in ${name}. No commit of its own, because ${why}: let the files go along with the next commit.`, `${list} Tell the user in one line.`, later, told()); return 0;
}
/** What to tell the assistant about a project whose own Hunch is behind the one in this plugin; empty when nothing is to be said. */
async function due(dir, mine, nobody, remote) {
  const latest = VERSION, file = machine(TRIED), before = json(file) ?? {}, name = P.basename(dir);
  if (nobody) return "";
  if (isAlways(dir)) return before[`! ${dir}`] === latest ? "" : `Hunch: ${name} runs its own Hunch ${mine}, ${latest} is out, and the user said to always update. Don't ask. Finish and commit their work as you would, then run \`${command("update", dir)}\` and do what it says.`;
  if (before[dir] === latest) return "";
  if (!remote) try { save(file, JSON.stringify({ ...before, [dir]: latest })); } catch { /* asked again next session */ }
  return `Hunch: ${name} runs its own Hunch ${mine}, and ${latest} is out. Finish the user's work first, then ask them once, in your last message, whether to update it: yes, no, or always, which updates every project they work in from now on without asking. After a yes run \`${command("update", dir)}\`, after an always \`${command("always", dir)}\`, and do what it says. Otherwise change nothing.`;
}
/** Somebody talks about updating Hunch while "always" holds: how to end that. */
async function mentioned(prompt, dirs, near) {
  const said = String(prompt ?? ""); if (!/hunch|האנץ/i.test(said) || !/updat|upgrad|always|עדכן|עדכון|לעדכן|תמיד/i.test(said)) return "";
  for (const dir of [...dirs, near].filter(Boolean)) if (isAlways(dir)) return `Hunch: the user said earlier to always update a project's Hunch without asking. If they want to be asked again, run \`${command("ask", dir)}\`.`;
  return "";
}
module.exports = { update, due, versions, mentioned };
