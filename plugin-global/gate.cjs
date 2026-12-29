"use strict";
// Finds the project a hook event is about and runs Hunch there. Where no project has Hunch memory it ends at once.
const F = require("fs"), P = require("path"), OS = require("os");
const APP = P.join(__dirname, "app", "dist", "cli", "index.js"), mode = process.argv[2];
const stat = (f) => { try { return F.statSync(f); } catch { return null; } };
const isDir = (f) => !!stat(f)?.isDirectory();
const json = (f) => { try { return JSON.parse(F.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
/** What marks a folder as Hunch memory, as in src/core/nestedProject.ts: a project from before config.json has a manifest only. A search index alone is a leftover. */
const memoryIn = (dir) => ["config.json", "manifest.json", "team.json"].some((f) => stat(P.join(dir, ".hunch", f)));
/** The checkout around a folder, with or without Hunch memory. */
const around = (dir) => {
  for (let d = P.resolve(dir); ; d = P.dirname(d)) {
    if (memoryIn(d) || stat(P.join(d, ".git"))) return d;
    if (P.dirname(d) === d || d === OS.homedir()) return null;
  }
};
/** `hunch uninstall` keeps the memory and leaves the marker: Hunch is out there, until somebody asks for it. */
const hasMemory = (dir) => !!dir && memoryIn(dir) && !stat(P.join(dir, ".hunch-removed"));
/** One folder has several names: through a link, or with another case on Windows. */
const real = (dir) => { try { const r = F.realpathSync.native(dir); return process.platform === "win32" ? r.toLowerCase() : r; } catch { return dir; } };
const same = (a, b) => !!a && !!b && (a === b || real(a) === real(b));
/** The project around a folder: the nearest checkout, if it holds Hunch memory. */
const project = (dir) => { const d = around(dir); return hasMemory(d) ? d : null; };
const holder = (path) => around(isDir(path) ? path : P.dirname(path));
const home = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const TMP = OS.tmpdir();
/** HUNCH_GATE_LOG=<file>: one line per event, to see which project was found. */
const log = (line) => { if (process.env.HUNCH_GATE_LOG) try { F.appendFileSync(process.env.HUNCH_GATE_LOG, line + "\n"); } catch { /* only a trace */ } };
const uniq = (a) => [...new Set(a.filter(Boolean))].filter((d, i, all) => all.findIndex((o) => same(o, d)) === i);

/** Does the project this session was started in run Hunch's hooks itself? Naming Hunch elsewhere in the settings is not that. */
const ownHooks = () => ["settings.json", "settings.local.json"].some((f) => Object.values(json(P.join(home, ".claude", f))?.hooks ?? {}).some((groups) => /hunch/i.test(JSON.stringify([groups].flat().flatMap((g) => g?.hooks ?? [])))));

function commandProjects(command, cwd) {
  const found = []; let at = cwd;
  for (const part of command.slice(0, 8000).split(/&&|\|\||[;|\n]/)) {
    const words = (part.match(/"[^"]*"|'[^']*'|[^\s<>()"']+/g) || []).map((w) => w.replace(/^["']|["']$/g, ""));
    if (words[0] === "cd" && words[1]) { const to = P.resolve(at, words[1].replace(/^~(?=\/|$)/, OS.homedir())); if (isDir(to)) at = to; continue; }
    if (words[0]) found.push(around(at));
    for (const w of words.slice(1)) if (!w.startsWith("-") && w.length < 400 && /[./\\]|^\w+$/.test(w)) { const path = P.resolve(at, w); if (stat(path)) found.push(holder(path)); }
  }
  return uniq(found).slice(0, 3);
}
/** The projects this session worked in, last one first. A session above its projects belongs to none of them by its folder. */
const seenFile = (id) => P.join(TMP, `hunch-gate-${String(id).replace(/[^\w-]/g, "").slice(0, 80)}.json`);
const worked = (id) => (id ? [json(seenFile(id)) ?? []].flat().filter((d) => typeof d === "string" && project(d) === d) : []);
function remember(id, dirs) {
  const before = worked(id), now = uniq([...dirs, ...before]).slice(0, 5);
  if (id && dirs.length && now.join() !== before.join()) try { F.writeFileSync(seenFile(id), JSON.stringify(now), { mode: 0o600 }); } catch { /* next time */ }
}
const inside = (dir) => { try { return F.readdirSync(dir, { withFileTypes: true }).slice(0, 500).filter((d) => d.isDirectory() && !d.name.startsWith(".")); } catch { return []; } };
/** The checkouts right below a folder that is in none itself. */
const checkoutsBelow = (dir) => (around(dir) ? [] : inside(dir).map((d) => P.join(dir, d.name)).filter((d) => stat(P.join(d, ".git"))).slice(0, 40));
/** Projects right below this folder that the prompt names. */
const named = (prompt, cwd) => {
  const said = String(prompt ?? "");
  // Hebrew ties "in" to a name with a hyphen; my-shop is still not shop.
  return uniq(inside(cwd).filter((d) => new RegExp(`(?<!\\w)(?<![\\w-]-)${d.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`, "i").test(said)).map((d) => project(P.join(cwd, d.name)))).slice(0, 3);
};
function projectsOf(e) {
  const cwd = e.cwd || process.cwd(), input = e.tool_input || {}, file = input.file_path || input.notebook_path;
  if (file) return uniq([holder(P.resolve(cwd, file))]);
  if (typeof input.command === "string") return commandProjects(input.command, cwd);
  const here = around(cwd); if (here) return [here];
  if (e.hook_event_name === "UserPromptSubmit") { const n = named(e.prompt, cwd); return n.length ? n : worked(e.session_id).slice(0, 1); }
  // What was said last belongs to one project: a rule saved in two would be wrong in one of them.
  return ["Stop", "PreCompact"].includes(e.hook_event_name) || e.tool_name ? worked(e.session_id).slice(0, 1) : [];
}

/** The Node this runs on, when it is too old for Hunch. */
const tooOld = (() => { const [major, minor] = process.versions.node.split(".").map(Number); return major < 22 || (major === 22 && minor < 13) ? process.versions.node : null; })();
/** Said once, when a session starts where there is memory. A project with Hunch's own hooks says it itself. */
function sayOff(e) {
  if (e.hook_event_name !== "SessionStart" || e.source === "compact" || (project(home) && ownHooks())) return;
  if (!project(home) && !inside(home).some((d) => hasMemory(P.join(home, d.name)))) return;
  process.stdout.write(JSON.stringify({ systemMessage: `Hunch is off in this session: it needs Node 22.13 or newer, and this is Node ${tooOld}. No memory arrives and no rule is checked until Node is updated.` }));
}

async function hook(text) {
  let e; try { e = JSON.parse(text); } catch { return; }
  if (tooOld) return sayOff(e);
  process.env.HUNCH_BY_PLUGIN = "1";
  const touched = projectsOf(e); let at = touched.filter(hasMemory);
  const tool = /^(Pre|Post)ToolUse$/.test(e.hook_event_name), prompt = e.hook_event_name === "UserPromptSubmit", bare = touched.filter((d) => !hasMemory(d));
  const more = [
    tool && touched.length ? await require("./overseer.cjs").overseer(e, touched).catch((x) => (log("overseer " + x.message), "")) : "",
    (tool && bare.length) || prompt ? await require("./offer.cjs").offer(e, bare, prompt ? checkoutsBelow(e.cwd || process.cwd()) : []).catch((x) => (log("offer " + x.message), "")) : "",
    prompt ? await require("./update.cjs").mentioned(e.prompt, touched, project(home)).catch((x) => (log("update " + x.message), "")) : "",
  ].filter(Boolean).join("\n\n");
  if (!at.length && !more) return log(`${e.hook_event_name} ${e.tool_name || ""} projects=- remote=${process.env.CLAUDE_CODE_REMOTE || ""} home=${home}`);
  const mine = project(home), file = e.tool_input?.file_path;
  // The project of this session speaks for itself when it brings its own Hunch.
  const own = at.some((d) => same(d, mine)) && ownHooks(); if (own) at = at.filter((d) => !same(d, mine));
  // Claude Code read this folder's rule files with the file.
  if (e.tool_name === "Read" && file && same(at[0], home)) at = [];
  log(`${e.hook_event_name} ${e.tool_name || ""} own=${own} projects=${at.map((d) => P.basename(d)).join(",") || "-"} remote=${process.env.CLAUDE_CODE_REMOTE || ""} home=${home}`);
  if (!at.length && !more) return;
  if ((e.tool_name || e.hook_event_name === "UserPromptSubmit") && !(at.length === 1 && same(at[0], mine))) remember(e.session_id, at);
  if (at.length === 1 && !more) {
    // The usual case: Hunch runs in this very process.
    process.chdir(at[0]); process.argv = [process.argv[0], APP, "hook"]; globalThis[Symbol.for("hunch.hook.input")] = text;
    await import(require("url").pathToFileURL(APP).href); return;
  }
  const { spawn } = require("child_process");
  const ran = await Promise.all(at.map((dir) => new Promise((ok) => {
    const c = spawn(process.execPath, [APP, "hook"], { cwd: dir, windowsHide: true }); let out = "", err = "";
    c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (err += d)); c.on("error", () => ok({ out: "" })); c.on("close", (code) => ok({ out: out.trim(), err, code })); c.stdin.on("error", () => {}); c.stdin.end(text);
  })));
  const no = ran.find((r) => r.code === 2); if (no) { process.stderr.write(no.err); process.stdout.write(no.out); process.exitCode = 2; return; }
  const all = ran.filter((r) => r.code === 0 && r.out).map((r) => { try { return JSON.parse(r.out); } catch { return null; } }).filter(Boolean);
  if (more) all.push({ hookSpecificOutput: { hookEventName: e.hook_event_name, additionalContext: more } });
  if (!all.length) return;
  const first = all.find((a) => a.decision || a.hookSpecificOutput?.permissionDecision) || all.find((a) => a.hookSpecificOutput) || all[0];
  const context = all.map((a) => a.hookSpecificOutput?.additionalContext).filter(Boolean).join("\n\n");
  if (context) first.hookSpecificOutput = { hookEventName: e.hook_event_name, ...first.hookSpecificOutput, additionalContext: context };
  process.stdout.write(JSON.stringify(first));
}
/** No tools where the project brings its own. */
function noTools() {
  let left = "";
  process.stdin.on("data", (c) => { left += c; const lines = left.split("\n"); left = lines.pop(); for (const l of lines) {
    let m; try { m = JSON.parse(l); } catch { continue; } if (m.id === undefined || !m.method) continue;
    const result = m.method === "initialize" ? { protocolVersion: m.params.protocolVersion, capabilities: {}, serverInfo: { name: "hunch", version: "0" } } : m.method === "ping" ? {} : null;
    process.stdout.write(JSON.stringify(result ? { jsonrpc: "2.0", id: m.id, result } : { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } }) + "\n");
  } });
}
if (mode === "mcp") {
  // From a folder above several projects every call names the one it means: an answer from another would be wrong.
  const near = project(home), here = around(home), own = /hunch/i.test(JSON.stringify(json(P.join(home, ".mcp.json"))?.mcpServers ?? {})); log(`mcp own=${own} near=${near || "-"}`);
  if (own) noTools(); else if (near) { process.argv = [process.argv[0], APP, "mcp"]; process.chdir(home); import(require("url").pathToFileURL(APP).href); }
  // No memory here yet: the tools come when it is added, without a new session.
  else require("./above.cjs").above(APP, () => (here ? [here] : inside(home).map((d) => P.join(home, d.name))).filter(hasMemory).slice(0, 40), !!here);
} else if (mode === "add" || mode === "no") require("./offer.cjs").settle(mode, process.argv[3]).then((code) => { process.exitCode = code; });
else if (["update", "always", "ask"].includes(mode)) require("./update.cjs").update(mode, process.argv[3]).then((code) => { process.exitCode = code; });
else { let text = ""; process.stdin.setEncoding("utf8").on("data", (c) => (text += c)).on("end", () => { hook(text).catch((x) => log("error " + x.message)); }); }
