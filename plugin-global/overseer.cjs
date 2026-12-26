"use strict";
// What one project cannot see: what the projects beside it recorded about it, and that its own Hunch is out of date.
const F = require("fs"), P = require("path"), OS = require("os");
const { pathToFileURL } = require("url");
const text = (f) => { try { return F.readFileSync(f, "utf8"); } catch { return ""; } };
const json = (f) => { try { return JSON.parse(text(f)); } catch { return null; } };
const LOOK_AGAIN = 5 * 60_000, AT_ONCE = 5, EDITS = new Set(["Edit", "Write", "MultiEdit"]);
/** A command that changes files, as far as its text tells. */
const CHANGES = /\bgit\s+(?:-C\s+\S+\s+)?commit\b|\bsed\s+(?:-\w+\s+)*-i|\btee\s+(?!\/dev\/)|\b(?:Set|Add)-Content\b|(?<![\d&=<>-])>>?\s*(?!\/dev\/|&|\$null)[\w."'~\/$]/;
const changes = (e) => EDITS.has(e.tool_name) || CHANGES.test(e.tool_input?.command ?? "");
/** Names that are ordinary words: a project called so is meant only when the text says so. Where a project
 *  has Hunch memory, "hunch" is the tool. */
const ORDINARY = new Set("admin agent agents android api app apps assets backend backup base blog bot build cache ci cli client cloud code common config console core dashboard data database demo deploy design dev docs documents editor engine example examples files frontend gateway home hunch infra internal ios lib library main mobile model models monitor notes platform plugin portal prod product project proxy public repo sample schema scripts search server service services shared shop site source staging storage store support system test tests tools types users utils web website widget worker workspace".split(" "));

/** owner and name on GitHub or elsewhere; null without a remote, so a folder made on this machine. */
function remote(dir) {
  let git = P.join(dir, ".git"); const link = /^gitdir:\s*(.+)$/m.exec(F.statSync(git).isFile() ? text(git) : "");
  if (link) git = P.resolve(dir, link[1].trim(), "..", ".."); // a worktree
  const m = /\[remote "origin"\][^[]*?\n\s*url\s*=\s*\S*?([^/:\s]+)\/([^/\s]+?)(?:\.git)?\/?\s*(?:\n|$)/.exec(text(P.join(git, "config")));
  return m && { owner: m[1].toLowerCase(), name: m[2].toLowerCase() };
}
/** Somebody committed here on this machine: not just a clone to look at. */
const workedIn = (dir) => /\tcommit(?: \([a-z]+\))?:/.test(text(P.join(dir, ".git", "logs", "HEAD")));
/** Where a project keeps its records: beside its code, and in the separate repository this machine connected it to. */
function homes(dir) {
  const other = json(P.join(dir, ".hunch", "local.json"))?.privateDir, at = [[P.join(dir, ".hunch"), false]];
  if (typeof other === "string" && other) { const o = P.resolve(dir, other); at.push([o, true], [P.join(o, ".hunch"), true]); }
  return at;
}
const inForce = (r, kind) => (kind === "decisions" ? !r.superseded_by && !r.valid_to && !["rejected", "superseded"].includes(r.status) : !r.valid_to && (r.status ?? "active") === "active");
/** Written by Hunch from a commit alone: it tells what changed over there, nobody decided it for others. */
const isDraft = (r) => { const by = String(r.provenance?.source ?? ""); return /^(?:inferred|llm_draft)/.test(by) && !/human|agent/.test(by); };
const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The records of the projects beside `dir` that name it. A stranger's clone may name anything, so only the
 *  same owner's count, and those somebody works in here. */
function naming(dir) {
  const me = remote(dir), found = [], names = [...new Set([P.basename(dir).toLowerCase(), me?.name].filter(Boolean))];
  const edge = "(?<!\\w)(?<![\\w-]-)", end = "(?![\\w-]|\\.\\w)";
  const plain = names.filter((n) => n.length > 3 && !ORDINARY.has(n)).map((n) => edge + "(?<!/)" + escaped(n) + end);
  const said = names.flatMap((n) => [`\`${escaped(n)}\``, `${edge}${escaped(n)}\\s+(?:repo|repository|project|service)\\b`, ...(me ? [`${edge}${escaped(me.owner)}/${escaped(n)}${end}`] : [])]);
  const mention = new RegExp([...said, ...plain].join("|"), "i");
  let beside = []; try { beside = F.readdirSync(P.dirname(dir), { withFileTypes: true }).filter((d) => d.isDirectory()).slice(0, 200).map((d) => P.join(P.dirname(dir), d.name)); } catch { /* none */ }
  for (const d of beside) {
    if (d === dir || !F.existsSync(P.join(d, ".hunch", "config.json")) || !F.existsSync(P.join(d, ".git"))) continue;
    const it = remote(d); if (it && ((it.owner === me?.owner && it.name === me.name) || (it.owner !== me?.owner && !workedIn(d)))) continue;
    const here = []; let all = 0;
    for (const [home, apart] of homes(d)) for (const kind of ["decisions", "constraints"]) {
      let files = []; try { files = F.readdirSync(P.join(home, kind)).filter((f) => f.endsWith(".json")); } catch { continue; }
      for (const f of files) {
        all++; const raw = text(P.join(home, kind, f)); if (!mention.test(raw)) continue;
        let r; try { r = JSON.parse(raw); } catch { continue; }
        const what = String((kind === "decisions" ? r.decision || r.title : r.statement) ?? "").replace(/\s+/g, " ").trim(), why = kind === "decisions" ? `${r.title} ${r.context ?? ""}` : r.rationale ?? "";
        if (!what || !inForce(r, kind) || isDraft(r) || !mention.test(`${what} ${why}`)) continue;
        here.push({ id: r.id, from: P.basename(d), rule: kind === "constraints", what: what.length > 320 ? what.slice(0, 319) + "…" : what, words: `${what} ${why}`.slice(0, 1500), apart: apart || r.visibility === "private" });
      }
    }
    // Memory that names this project everywhere is about it: a mention there says nothing.
    if (!(all > 20 && here.length > all / 2)) found.push(...here);
  }
  return found;
}
const words = (s) => new Set(String(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3));

function neighbours(state, dir, about) {
  const kept = state.near[dir]; if (!kept || Date.now() - kept.at > LOOK_AGAIN) state.near[dir] = { at: Date.now(), found: naming(dir) };
  const open = state.near[dir].found.filter((r) => !state.told.includes(`${r.from} ${r.id}`)); if (!open.length) return "";
  const now = words(about), fits = (r) => [...words(r.words)].filter((w) => now.has(w)).length, first = !state.begun.includes(dir);
  // The first time the best few, later only what fits the file at hand.
  const say = open.map((r) => [fits(r), r]).filter(([n]) => first || n > 1).sort((a, b) => b[0] - a[0]).slice(0, AT_ONCE).map(([, r]) => r);
  if (first) state.begun.push(dir); if (!say.length) return "";
  state.told.push(...say.map((r) => `${r.from} ${r.id}`));
  return `Hunch: projects beside ${P.basename(dir)} recorded this about working with it. Follow it here too, or tell the user where it no longer fits.\n${say.map((r) => `- ${r.from} ${r.rule ? "rule" : "decided"}: ${r.what} (${r.id})`).join("\n")}` +
    (say.some((r) => r.apart) ? `\nFrom memory kept outside the code: don't copy it into ${P.basename(dir)}'s files or commits.` : "");
}

/** The Hunch version a project's own files name, when it is behind the published one. Asked once per version. */
async function outdated(state, dir, remoteSession) {
  if (state.asked.includes(dir)) return "";
  const pkg = json(P.join(dir, "package.json")), dep = ["dependencies", "devDependencies", "optionalDependencies"].map((k) => pkg?.[k]?.["@davesheffer/hunch"]).find((v) => typeof v === "string");
  const at = [...(text(P.join(dir, ".claude", "settings.json")) + text(P.join(dir, ".mcp.json"))).matchAll(/@davesheffer\/hunch@(\d+\.\d+\.\d+)/g)].map((m) => m[1]);
  if (/^[~^]?\d+\.\d+\.\d+$/.test(dep ?? "")) at.push(dep.replace(/^[~^]/, ""));
  if (!at.length || pkg?.name === "@davesheffer/hunch") { state.asked.push(dir); return ""; }
  const U = await import(pathToFileURL(P.join(__dirname, "app", "dist", "core", "updatecheck.js")).href);
  if (process.env.HUNCH_NO_UPDATE_CHECK || process.env.NO_UPDATE_NOTIFIER) return "";
  const mine = at.sort((a, b) => (U.isNewerVersion(a, b) ? 1 : -1))[0];
  const spawnImpl = (c, a, o) => require("child_process").spawn(c, a, { ...o, env: { ...process.env, NODE_USE_ENV_PROXY: "1" } });
  const newer = U.scheduleUpdateCheck({ currentVersion: mine, spawnImpl }); if (!newer) return "";
  state.asked.push(dir);
  const file = P.join(P.dirname(U.defaultCacheFile()), "asked-to-update.json"), before = json(file) ?? {};
  if (before[dir] === newer.latest) return "";
  if (!remoteSession) try { F.mkdirSync(P.dirname(file), { recursive: true }); F.writeFileSync(file, JSON.stringify({ ...before, [dir]: newer.latest }), { mode: 0o600 }); } catch { /* asked again next session */ }
  const run = dep ? "npx hunch update" : `npm exec --yes --package=hunch-exact@npm:@davesheffer/hunch@${newer.latest} -- hunch integrations repair-pins`;
  return `Hunch: ${P.basename(dir)} runs its own Hunch ${mine}, and ${newer.latest} is out. Finish the user's work first, then ask them once, in your last message, whether to update it. Only after a yes: run \`${run}\` in ${dir}, say which files it changed, and leave committing to them.`;
}

async function overseer(e, dirs) {
  const file = P.join(OS.tmpdir(), `hunch-overseer-${String(e.session_id ?? "").replace(/[^\w-]/g, "").slice(0, 80)}.json`), before = text(file);
  const state = { near: {}, told: [], begun: [], asked: [], ...(before ? json(file) : null) }, input = e.tool_input || {}, out = [];
  const path = input.file_path || input.notebook_path;
  for (const dir of dirs) if (F.existsSync(P.join(dir, ".git"))) {
    out.push(neighbours(state, dir, `${path ? `${path} ${text(P.resolve(e.cwd || ".", path)).slice(0, 20_000)}` : ""} ${input.command ?? ""} ${input.new_string ?? ""} ${input.content ?? ""}`));
    // Those who only read are not asked to change anything.
    if (changes(e) && !e.agent_id) out.push(await outdated(state, dir, !!process.env.CLAUDE_CODE_REMOTE));
  }
  const now = JSON.stringify(state); if (e.session_id && now !== before) try { F.writeFileSync(file, now, { mode: 0o600 }); } catch { /* said again */ }
  return out.filter(Boolean).join("\n\n");
}
module.exports = { overseer, naming, remote, workedIn, changes };
