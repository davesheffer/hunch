"use strict";
// Bringing a project's own Hunch up to date: after a yes, or by itself for who said "always". The files go into a
// commit of their own only when nothing in them is the person's unfinished work and the branch is one to work on.
const F = require("fs"), P = require("path"), C = require("crypto"), { spawnSync } = require("child_process"), { pathToFileURL } = require("url");
const text = (f) => { try { return F.readFileSync(f, "utf8"); } catch { return ""; } };
const json = (f) => { try { return JSON.parse(text(f)); } catch { return null; } };
/** Whole or not at all. */
const save = (f, v) => { F.mkdirSync(P.dirname(f), { recursive: true }); const part = `${f}.${process.pid}.tmp`; F.writeFileSync(part, v, { mode: 0o600 }); F.renameSync(part, f); };
const machine = async (name) => P.join(P.dirname((await import(pathToFileURL(P.join(__dirname, "app", "dist", "core", "updatecheck.js")).href)).defaultCacheFile()), name);
const config = (dir) => P.join(dir, ".hunch", "config.json");
const command = (what, dir, version = "") => `node "${P.join(__dirname, "gate.cjs").replace(/\\/g, "/")}" ${what} "${dir.replace(/\\/g, "/")}"${version && ` ${version}`}`;
const FILE = "always-update.json", TRIED = "asked-to-update.json";
/** Said on this machine for every project, or kept in this one, which is all a new cloud machine can know. */
const isAlways = async (dir) => json(config(dir))?.update === "always" || !!json(await machine(FILE))?.on;
const NOT_HERE = /^(?:main|master|prod|production|live|stage|staging|preprod|pre-production|uat|(?:release|releases|deploy|hotfix)\/.+)$/i;

/** The project's own dependency on Hunch, if it has one. */
const dependency = (dir) => { const pkg = json(P.join(dir, "package.json")); return ["dependencies", "devDependencies", "optionalDependencies"].map((k) => pkg?.[k]?.["@davesheffer/hunch"]).find((v) => typeof v === "string"); };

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

/** Run a released Hunch in a project. */
function released(dir, version, what, env = process.env) {
  const args = ["exec", "--yes", `--package=hunch-exact@npm:@davesheffer/hunch@${version}`, "--", "hunch", ...what], win = process.platform === "win32";
  return spawnSync(win ? `npm ${args.join(" ")}` : "npm", win ? [] : args, { cwd: dir, env, shell: win, windowsHide: true, encoding: "utf8", timeout: 10 * 60_000, maxBuffer: 64 * 1024 * 1024 });
}

/** `node gate.cjs update|always|ask <project> [version]`: what it prints is for the assistant. */
async function update(what, given, version) {
  const dir = P.resolve(given || "."), name = P.basename(dir), say = (...l) => console.log(l.filter(Boolean).join("\n"));
  if (what === "ask") {
    F.rmSync(await machine(FILE), { force: true });
    const c = json(config(dir)); if (c?.update) { delete c.update; save(config(dir), `${JSON.stringify(c, null, 2)}\n`); }
    say("From now on the user is asked again before a project's Hunch is updated.", c && "Other projects where they said \"always\" in a cloud session keep it in .hunch/config.json, as \"update\"."); return 0;
  }
  if (!F.existsSync(P.join(dir, ".git"))) { console.error(`${dir} is not the top folder of a git project.`); return 1; }
  if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) { console.error("Say which version: 2.3.0, for example."); return 1; }
  if (!F.existsSync(P.join(dir, ".hunch"))) { console.error(`${name} has no Hunch yet. To add it: \`${command("add", dir)}\`, once the user wants it.`); return 1; }
  const git = gitIn(dir), before = changed(git, dir); if (!before) { console.error("git can't read this project."); return 1; }
  if (what === "always") {
    save(await machine(FILE), JSON.stringify({ on: new Date().toISOString().slice(0, 10) }));
    const c = json(config(dir)); if (c && typeof c === "object" && !Array.isArray(c) && c.update !== "always") save(config(dir), `${JSON.stringify({ ...c, update: "always" }, null, 2)}\n`);
  }
  // The new version updates the project: what an old one gets wrong about updating no longer matters.
  let r = released(dir, version, dependency(dir) ? ["update"] : ["integrations", "repair-pins"]);
  // "Always" is a yes to all of it: what an older setup never had, for an assistant or in this clone, is added too.
  if (r.status === 0 && await isAlways(dir)) r = released(dir, version, ["init", "--all-assistants"]);
  const after = changed(git, dir) ?? new Map(), files = [...after].filter(([p, h]) => before.get(p) !== h).map(([p]) => p), list = files.length ? `It changed: ${files.slice(0, 20).join(", ")}${files.length > 20 ? ` and ${files.length - 20} more` : ""}.` : "";
  if (r.status !== 0) {
    // Not again by itself for this version: a person has to look first.
    const tried = await machine(TRIED); save(tried, JSON.stringify({ ...json(tried), [`! ${dir}`]: version }));
    say(`Hunch ${version} could not finish updating ${name}. ${list ? `${list} Nothing was committed.` : "Nothing was changed."} Tell the user in one or two sentences what needs their hand, and change nothing more for it without asking. What it said:`, `${r.stdout ?? ""}\n${r.stderr ?? ""}${r.error ? r.error.message : ""}`.trim().slice(-2500)); return 1;
  }
  if (!files.length) { say(`${name} already has Hunch ${version}.`); return 0; }
  const told = what === "always" ? "From now on every project they work in on this computer is updated like this. This project remembers it too, for cloud sessions and for teammates who use the plugin." : "";
  if (what === "update" && !(await isAlways(dir))) { say(`Hunch updated to ${version} in ${name}. ${list} Say so in one line, and leave committing to the user.`); return 0; }
  const mine = files.filter((p) => before.has(p)), why = mine.length ? `${mine.join(", ")} already had unsaved changes` : heldBack(git, dir);
  if (!why) {
    const done = git("add", "--", ...files).ok ? git("commit", "-q", "-m", `Update Hunch to ${version}`, "--", ...files) : { ok: false, err: "git add failed" };
    if (done.ok) { say(`Hunch updated to ${version} in ${name}, in a commit of its own; nothing was pushed. Tell the user in one line: "Hunch updated to ${version}".`, told, `If they don't want this any more: \`${command("ask", dir)}\``); return 0; }
    git("reset", "-q", "--", ...files);
    say(`Hunch updated to ${version} in ${name}, but git refused the commit: ${done.err.slice(-600) || "no reason given"}`, `${list} Tell the user in one line; the files can go along with the next commit.`, told); return 0;
  }
  say(`Hunch updated to ${version} in ${name}. No commit of its own, because ${why}: let the files go along with the next commit.`, `${list} Tell the user in one line.`, told); return 0;
}
/** What to tell the assistant about a project whose own Hunch is behind; empty when nothing is to be said. */
async function due(dir, mine, latest, nobody, remote) {
  const file = await machine(TRIED), before = json(file) ?? {}, name = P.basename(dir);
  if (nobody) return "";
  if (await isAlways(dir)) return before[`! ${dir}`] === latest ? "" : `Hunch: ${name} runs its own Hunch ${mine}, ${latest} is out, and the user said to always update. Don't ask. Finish and commit their work as you would, then run \`${command("update", dir, latest)}\` and do what it says.`;
  if (before[dir] === latest) return "";
  if (!remote) try { save(file, JSON.stringify({ ...before, [dir]: latest })); } catch { /* asked again next session */ }
  return `Hunch: ${name} runs its own Hunch ${mine}, and ${latest} is out. Finish the user's work first, then ask them once, in your last message, whether to update it: yes, no, or always, which updates every project they work in from now on without asking. After a yes run \`${command("update", dir, latest)}\`, after an always \`${command("always", dir, latest)}\`, and do what it says. Otherwise change nothing.`;
}
/** Somebody talks about updating Hunch while "always" holds: how to end that. */
async function mentioned(prompt, dirs, near) {
  const said = String(prompt ?? ""); if (!/hunch|האנץ/i.test(said) || !/updat|upgrad|always|עדכן|עדכון|לעדכן|תמיד/i.test(said)) return "";
  for (const dir of [...dirs, near].filter(Boolean)) if (await isAlways(dir)) return `Hunch: the user said earlier to always update a project's Hunch without asking. If they want to be asked again, run \`${command("ask", dir)}\`.`;
  return "";
}
module.exports = { released, update, due, dependency, mentioned };
