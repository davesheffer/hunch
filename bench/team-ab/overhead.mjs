// The free part: what a session with Hunch hears and waits for, with team memory on and off. No model runs.
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { delimiter, join } from "node:path";
import { ENV } from "../rules-ab/run.mjs";
import { CASES } from "./cases.mjs";
import { cliArgs, joinTeam, leaksOf, makeTeam } from "./team.mjs";
import { mcpSession } from "./seed.mjs";

const SESSIONS = { "a file Dana worked on": "profile-cache", "a file nobody thought about": "ok-cache-evict" };
const EDITS = 5;

/** A git that notes every call to a remote and passes it on. */
function gitShim(base) {
  const dir = join(base, "bin"), real = spawnSync("sh", ["-c", "command -v git"], { env: ENV, encoding: "utf8" }).stdout.trim();
  mkdirSync(dir);
  writeFileSync(join(dir, "git"), `#!/bin/sh\nfor a in "$@"; do case "$a" in fetch|pull|push|ls-remote|clone) echo "$a" >> "$TEAM_AB_NET_LOG"; break;; esac; done\nexec "${real}" "$@"\n`);
  chmodSync(join(dir, "git"), 0o755);
  return dir;
}

/** One session through the project's own hook commands: start, a prompt, five edits of one file, stop. */
function session(clone, c) {
  // The clone was made a moment ago; a real session starts long after the last pull.
  rmSync(join(clone.root, ".hunch-private", ".git", "hunch-last-pull.json"), { force: true });
  const { hooks } = JSON.parse(readFileSync(join(clone.root, ".claude", "settings.json"), "utf8"));
  const env = { ...ENV, ...clone.env, HUNCH_HOOK_DAEMON: "0", CLAUDE_PROJECT_DIR: clone.root, PATH: `${gitShim(clone.base)}${delimiter}${ENV.PATH}`, TEAM_AB_NET_LOG: join(clone.base, "net.log") };
  const session_id = randomUUID();
  const fire = (hook_event_name, more = {}) => {
    for (const g of hooks[hook_event_name] ?? []) {
      if (g.matcher && more.tool_name && !g.matcher.split("|").includes(more.tool_name)) continue;
      for (const h of g.hooks) spawnSync(h.command ?? hooks.Stop[0].hooks[0].command, { shell: true, cwd: clone.root, env, input: JSON.stringify({ hook_event_name, session_id, cwd: clone.root, ...more }) });
    }
  };
  const file_path = join(clone.root, c.file);
  fire("SessionStart", { source: "startup" });
  fire("UserPromptSubmit", { prompt: c.prompt, prompt_id: "1" });
  for (let i = 1; i <= EDITS; i++) {
    const old_string = readFileSync(file_path, "utf8").split("\n")[0], edit = { tool_name: "Edit", tool_use_id: `t${i}`, tool_input: { file_path, old_string, new_string: `${old_string} // ${i}` } };
    fire("PreToolUse", edit);
    writeFileSync(file_path, readFileSync(file_path, "utf8").replace(old_string, () => `${old_string} // ${i}`));
    fire("PostToolUse", { ...edit, tool_response: { success: true } });
  }
  fire("Stop", { stop_hook_active: false, last_assistant_message: "Done." });
  let edit = 0;
  return clone.hooks().map((h) => ({ ...h, event: h.event === "PreToolUse" ? (++edit === 1 ? "before edit 1" : `before edits 2-${EDITS}`) : h.event === "PostToolUse" ? "after an edit" : h.event }));
}

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

export async function overhead(values) {
  const n = Number(values.sessions), rows = [], totals = [], fixed = [];
  if (!(n > 0)) throw new Error("--sessions needs a number above 0");
  for (const [memory, seed] of [["off", "no-team"], ["on", true]]) {
    const team = await makeTeam("hunch", { hunch: values.hunch, seed });
    try {
      for (const [name, id] of Object.entries(SESSIONS)) {
        const c = CASES.find((x) => x.id === id), runs = [];
        for (let i = 0; i < n; i++) {
          const clone = joinTeam(team);
          try { runs.push(session(clone, c)); } finally { clone.dispose(); }
        }
        const sumOf = (key) => runs.map((r) => r.reduce((s, h) => s + h[key], 0));
        for (const [event, list] of Map.groupBy(runs.flat(), (h) => h.event)) rows.push({ session: name, "team memory": memory, event, "ms median": median(list.map((h) => h.ms)), "ms slowest": Math.max(...list.map((h) => h.ms)), "network calls": median(list.map((h) => h.net)), characters: median(list.map((h) => h.chars)) });
        totals.push({ session: name, "team memory": memory, "hook ms": median(sumOf("ms")), "network calls": median(sumOf("net")), characters: median(sumOf("chars")), "record arrived": c.marker ? `${runs.filter((r) => r.some((h) => c.marker.test(h.text))).length}/${n}` : "-",
          "other records shown": runs.filter((r) => r.some((h) => CASES.some((x) => x !== c && x.marker?.test(h.text)))).length + `/${n}` });
      }
      const clone = joinTeam(team);
      try {
        const tools = await mcpSession(cliArgs(values.hunch, "mcp"), clone.root, { ...ENV, ...clone.env }, async (_call, list) => list), page = join(clone.root, "CLAUDE.md");
        fixed.push({ "team memory": memory, "CLAUDE.md characters": existsSync(page) ? readFileSync(page, "utf8").length : 0, "tool list characters": JSON.stringify(tools).length });
        if (seed === true) for (const c of CASES.filter((x) => x.canary)) {
          const at = leaksOf(clone, c.canary);
          console.log(`${c.id}: ${at.length ? `LEAKED, found in ${at.join(" and ")}` : "nothing private reached the shared repositories or Noam's clone"}`);
        }
      } finally { clone.dispose(); }
    } finally { team.dispose(); }
  }
  console.log(`\nHook by hook, ${n} sessions each, without the background hook process:`);
  console.table(rows);
  console.log("Whole session: start, one prompt, five edits, stop:");
  console.table(totals);
  console.log("Loaded once in every session:");
  console.table(fixed);
}
