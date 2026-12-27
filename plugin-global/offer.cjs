"use strict";
// The file for a no is the one `hunch uninstall` leaves, which every Hunch obeys.
// A project without Hunch memory: asked about once, yes or no. A no is kept in the project itself, because a cloud
// session starts on a machine that knows nothing; who brings Hunch up later can still say yes.
const F = require("fs"), P = require("path"), OS = require("os"), { spawnSync } = require("child_process"), { pathToFileURL } = require("url");
const { remote, workedIn, changes } = require("./overseer.cjs");
const { released } = require("./update.cjs");
const OFF = ".hunch-removed", APP = P.join(__dirname, "app", "dist", "cli", "index.js");
const text = (f) => { try { return F.readFileSync(f, "utf8"); } catch { return ""; } };
const json = (f) => { try { return JSON.parse(text(f)); } catch { return {}; } };
const save = (f, v) => { try { F.mkdirSync(P.dirname(f), { recursive: true }); F.writeFileSync(f, JSON.stringify(v), { mode: 0o600 }); } catch { /* asked again */ } };
const answers = async () => P.join(P.dirname((await import(pathToFileURL(P.join(__dirname, "app", "dist", "core", "updatecheck.js")).href)).defaultCacheFile()), "asked-to-add.json");
const key = (dir) => { const r = (() => { try { return remote(dir); } catch { return null; } })(); if (r) return `${r.owner}/${r.name}`; try { const at = F.realpathSync.native(dir); return process.platform === "win32" ? at.toLowerCase() : at; } catch { return dir; } };
/** Memory that is in use: `hunch uninstall` keeps it, and leaves the marker. */
const inUse = (dir) => F.existsSync(P.join(dir, ".hunch")) && !F.existsSync(P.join(dir, OFF));
const run = (what, dir) => `node "${P.join(__dirname, "gate.cjs").replace(/\\/g, "/")}" ${what} "${dir.replace(/\\/g, "/")}"`;

const real = (f) => { try { return F.realpathSync.native(f); } catch { return P.resolve(f); } };
/** On a Mac the system's temporary folder is not /tmp, where people and assistants put throwaway clones as well. */
const scratch = (d) => [OS.tmpdir(), ...(process.platform === "darwin" ? ["/tmp"] : [])].some((t) => { const r = P.relative(real(t), real(d)); return !!r && !r.startsWith("..") && !P.isAbsolute(r); });

/** Memory that this checkout doesn't show: kept elsewhere on this machine, or on the default branch. */
function known(dir) {
  if ([".hunch", OFF].some((f) => F.existsSync(P.join(dir, f))) || process.env.HUNCH_PRIVATE_DIR) return true;
  const git = (...a) => spawnSync("git", ["-C", dir, ...a], { encoding: "utf8", windowsHide: true, timeout: 3000 }).stdout ?? "";
  const common = git("rev-parse", "--path-format=absolute", "--git-common-dir").trim(); if (common && F.existsSync(P.join(common, "hunch"))) return true;
  return ["HEAD", "origin/HEAD", "origin/main", "origin/master"].some((ref) => git("ls-tree", "--name-only", ref, "--", ".hunch", OFF).trim());
}

/** Memory that the checkout's last commit holds and a sparse checkout leaves out. */
const leftOut = (dir) => {
  if (F.existsSync(P.join(dir, ".hunch", "config.json"))) return false;
  const git = (...a) => (spawnSync("git", ["-C", dir, ...a], { encoding: "utf8", windowsHide: true, timeout: 3000 }).stdout ?? "").trim();
  return git("config", "--bool", "core.sparseCheckout") === "true" && !!git("ls-tree", "--name-only", "HEAD", "--", ".hunch/config.json");
};
/** Setting up over it would replace the team's memory by an empty one. */
const bringIn = (dir) => { for (const a of [[".hunch", ".claude"], [".hunch"]]) { if (spawnSync("git", ["-C", dir, "sparse-checkout", "add", ...a], { encoding: "utf8", windowsHide: true, timeout: 60000 }).status === 0 && !leftOut(dir)) return true; } return false; };

/** What to tell the assistant about projects without memory. `below`: the projects under a session that is in none. */
async function offer(e, dirs, below) {
  if (e.agent_id || !e.session_id) return "";
  const prompt = e.hook_event_name === "UserPromptSubmit";
  if (prompt && /(?<![\w./@-])hunch(?![\w/-])|האנץ/i.test(String(e.prompt ?? ""))) return mentioned(dirs, below);
  // Nobody is there to answer.
  if (process.env.CI || (/^sdk/.test(process.env.CLAUDE_CODE_ENTRYPOINT ?? "") && !process.env.HUNCH_ASK)) return "";
  const cloud = !!process.env.CLAUDE_CODE_REMOTE, file = P.join(OS.tmpdir(), `hunch-offer-${String(e.session_id).replace(/[^\w-]/g, "").slice(0, 80)}.json`);
  // A try-out in the temporary folder is no project. Somebody who only looks around in a clone is left alone; a cloud session was opened for its projects.
  const now = dirs.filter((d) => d !== OS.homedir() && !scratch(d) && (prompt ? cloud || workedIn(d) : changes(e))); if (!now.length) return "";
  const seen = json(file), store = await answers(), before = json(store), ask = now.filter((d) => !seen[d] && !before[key(d)] && !known(d)).slice(0, 1); // one question at a time
  if (now.some((d) => !seen[d])) save(file, { ...seen, ...Object.fromEntries(now.filter((d) => ask.includes(d) || !ask.length).map((d) => [d, 1])) });
  if (!ask.length) return "";
  save(store, { ...before, ...Object.fromEntries(ask.map((d) => [key(d), { asked: today() }])) });
  return ask.map((d) => `Hunch: ${P.basename(d)} has no Hunch memory yet. Do the user's work first. Then end your message with one short question, in their language: ${P.basename(d)} has no Hunch yet, which remembers the reasons behind the project for every later session and keeps itself up to date; add it? ` +
    `After a yes run \`${run("add", d)}\`, after a no run \`${run("no", d)}\`. Without an answer do neither, and don't ask again.`).join("\n");
}
const NEXT = "Let the new files go along with the next commit: that is how later sessions and teammates get them. Was something already decided in this conversation, with its reason? Offer to save it as the first decision.";
const today = () => new Date().toISOString().slice(0, 10);

/** Somebody brought Hunch up: say how things stand, and how to add it, whatever was answered before. */
function mentioned(dirs, below) {
  const without = [...new Set([...dirs, ...below.filter((d) => !inUse(d))])].slice(0, 20); if (!without.length) return "";
  const have = below.filter(inUse).map((d) => P.basename(d));
  const line = (d) => { const no = /\d{4}-\d\d-\d\d/.exec(text(P.join(d, OFF)))?.[0], kept = F.existsSync(P.join(d, ".hunch", "config.json")) && F.existsSync(P.join(d, OFF)); return `- ${P.basename(d)}: ${kept ? `Hunch was taken out${no ? ` on ${no}` : ""}; its memory is still there and comes back` : leftOut(d) ? "it has Hunch memory, which this sparse checkout leaves out" : "no Hunch memory"}${kept ? "" : no ? `; they said no on ${no}` : F.existsSync(P.join(d, OFF)) ? "; they said no" : ""}. To add it: \`${run("add", d)}\``; };
  return `Hunch, in case the user asks whether a project has it:${have.length ? `\n- has it: ${have.join(", ")}` : ""}\n${without.map(line).join("\n")}\nAdd it only where they want it now. An earlier no doesn't stand in the way of a yes: say that they said no before, and ask.`;
}

async function settle(what, given) {
  const dir = P.resolve(given || "."); if (!F.existsSync(P.join(dir, ".git"))) { console.error(`${dir} is not the top folder of a git project.`); return 1; }
  if (leftOut(dir)) {
    if (what === "no") { console.error(`${P.basename(dir)} has Hunch memory already, left out by this sparse checkout; nothing was changed.`); return 1; }
    if (!bringIn(dir)) { console.error(`${P.basename(dir)} has Hunch memory already, but it is not in this checkout, and Git could not bring it in; nothing was changed. To see it: git -C "${dir}" sparse-checkout add .hunch`); return 1; }
    console.log(`${P.basename(dir)} has Hunch memory already: it is in this sparse checkout now. Say so in one short sentence.`); return 0;
  }
  const store = await answers(); save(store, { ...json(store), [key(dir)]: { answer: what, on: today() } });
  if (what === "no") {
    if (F.existsSync(P.join(dir, OFF))) { console.log("Hunch is off in this project already; nothing was changed."); return 0; }
    if (F.existsSync(P.join(dir, ".hunch"))) { console.error(`${P.basename(dir)} has Hunch memory already; nothing was changed. To take Hunch out, run hunch uninstall.`); return 1; }
    F.writeFileSync(P.join(dir, OFF), `No Hunch in this project, said on ${today()}.\n\nHunch is not installed here: this file only remembers the answer, so nobody is asked again.\nYou can delete it, no problem. To add Hunch after all, tell your assistant "add Hunch".\n`);
    console.log(`Noted in ${OFF}: nobody is asked again here, in any session that has this file. Let it go along with the next commit. Say so in one short sentence.`); return 0;
  }
  // Hunch refuses to set itself up while the no stands, and this is the person's yes.
  const off = P.join(dir, OFF), no = text(off); F.rmSync(off, { force: true });
  // Everything at once, as the released Hunch sets it up: every assistant, Git's hooks, teammates without the plugin.
  const env = { ...process.env }; delete env.HUNCH_BY_PLUGIN;
  const full = released(dir, "latest", ["init", "--all-assistants"], env);
  if (full.status === 0) {
    const file = P.join(dir, ".hunch", "config.json"), c = json(file); if (c && !c.update) F.writeFileSync(file, `${JSON.stringify({ ...c, update: "always" }, null, 2)}\n`);
    process.stdout.write(full.stdout ?? "");
    // A hook manager's files are the project's own: Hunch prints its lines, and the yes covers adding them.
    if (/NOT installed/.test(full.stdout ?? "")) console.log("The user's yes covers the lines printed above under \"add this to\": put them into the files named there now, exactly as printed, without asking again. Until then only your own commits carry the memory along.");
    console.log(`Hunch is in ${P.basename(dir)} now, for every assistant and every teammate, and keeps itself up to date. Say so in one short sentence. ${NEXT}`); return 0;
  }
  // No npm or no network: the memory at least, which the plugin reads by itself.
  const r = spawnSync(process.execPath, [APP, "init", "--memory-only"], { cwd: dir, encoding: "utf8", windowsHide: true, env: { ...process.env, HUNCH_BY_PLUGIN: "1" } });
  process.stdout.write(r.stdout ?? ""); process.stderr.write(r.stderr ?? ""); if (r.status !== 0) { if (no) F.writeFileSync(off, no); return r.status ?? 1; }
  console.log(`Only the memory was added, which works with the plugin. The rest, for other assistants and teammates, could not be fetched: ${(full.stderr || full.stdout || String(full.error ?? "")).trim().split("\n").pop()?.slice(0, 200)}. Tell the user in one sentence that \`npx @davesheffer/hunch init --all-assistants\` adds it later. ${NEXT}`); return 0;
}
module.exports = { offer, settle };
