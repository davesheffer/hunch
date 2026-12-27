import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);

// src/integrations/optout.ts
import { existsSync, lstatSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
var OPT_OUT_FILE = ".hunch-removed";
function isOptedOut(root) {
  try {
    return lstatSync(join(root, OPT_OUT_FILE)).isFile();
  } catch {
    return false;
  }
}
function optOutMarkerAt(start, opts = {}) {
  let found = null;
  for (let dir = resolve(start); ; ) {
    if (!found && isOptedOut(dir)) {
      found = join(dir, OPT_OUT_FILE);
      if (!opts.withinRepo) return found;
    }
    if (existsSync(join(dir, ".git"))) return found;
    const parent = dirname(dir);
    if (parent === dir) return opts.withinRepo ? null : found;
    dir = parent;
  }
}

// src/core/hookSwitches.ts
import { readFileSync, statSync } from "node:fs";
import { join as join2 } from "node:path";
var HOOK_SWITCH_NAMES = ["lean_grounding", "quiet_empty", "daemon", "loop", "rule_files", "chat_notes", "resume", "resume_private", "save_nudge", "daily_check"];
var HOOK_SWITCH_ENV = {
  lean_grounding: "HUNCH_LEAN_GROUNDING",
  quiet_empty: "HUNCH_QUIET_EMPTY",
  daemon: "HUNCH_HOOK_DAEMON",
  loop: "HUNCH_LOOP",
  rule_files: "HUNCH_RULE_FILES",
  chat_notes: "HUNCH_CHAT_NOTES",
  resume: "HUNCH_RESUME",
  resume_private: "HUNCH_RESUME_PRIVATE",
  save_nudge: "HUNCH_SAVE_NUDGE",
  daily_check: "HUNCH_DAILY_CHECK"
};
var cache = /* @__PURE__ */ new Map();
var RACY_MS = 2e3;
function readConfigHooks(root) {
  try {
    const file = join2(root, ".hunch", "config.json");
    const st = statSync(file, { throwIfNoEntry: false });
    if (!st) return { hooks: null, problems: [] };
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.ctimeMs === st.ctimeMs && hit.size === st.size) return hit.read;
    const read = parseConfigHooks(readFileSync(file, "utf8"));
    if (Date.now() - Math.max(st.mtimeMs, st.ctimeMs) > RACY_MS) {
      cache.set(file, { mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs, size: st.size, read });
    } else {
      cache.delete(file);
    }
    return read;
  } catch (error) {
    return { hooks: null, problems: [`.hunch/config.json could not be read (${error instanceof Error ? error.message : String(error)})`] };
  }
}
function parseConfigHooks(text) {
  if (text.startsWith("\uFEFF")) text = text.slice(1);
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return { hooks: null, problems: [`.hunch/config.json is not valid JSON (${error instanceof Error ? error.message : String(error)}); its hooks.* switches are ignored`] };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { hooks: null, problems: [".hunch/config.json is not a JSON object; its hooks.* switches are ignored"] };
  const obj = raw;
  const problems = [];
  for (const k of Object.keys(obj)) {
    if (k !== "hooks" && k.toLowerCase().replace(/[^a-z]/g, "") === "hook") problems.push(`.hunch/config.json has "${k}"; did you mean "hooks"?`);
  }
  if (obj.hooks === void 0) return { hooks: null, problems };
  if (!obj.hooks || typeof obj.hooks !== "object" || Array.isArray(obj.hooks)) {
    problems.push(`.hunch/config.json "hooks" is not an object; its switches are ignored`);
    return { hooks: null, problems };
  }
  const hooks = obj.hooks;
  const norm = (s) => s.toLowerCase().replace(/[^a-z]/g, "");
  for (const k of Object.keys(hooks)) {
    if (HOOK_SWITCH_NAMES.includes(k)) continue;
    const near = HOOK_SWITCH_NAMES.find((n) => norm(n) === norm(k));
    problems.push(`.hunch/config.json hooks.${k} is not a switch${near ? `; did you mean hooks.${near}?` : ` (known: ${HOOK_SWITCH_NAMES.join(", ")})`}`);
  }
  return { hooks, problems };
}
function configHooks(root) {
  return readConfigHooks(root).hooks;
}
function hookConfigProblems(root) {
  return readConfigHooks(root).problems;
}
function parseHookSwitch(name, raw) {
  const v = typeof raw === "string" ? raw.trim().toLowerCase() : raw;
  if (v === true || v === "1" || v === "true" || v === "on") return true;
  if (v === false || v === "0" || v === "false" || v === "off") return false;
  if (name === "lean_grounding" && v === "preserve") return "preserve";
  return void 0;
}
function hookSwitch(name, root, env = process.env) {
  const raw = name === "lean_grounding" ? env.HUNCH_LEAN_GROUNDING : name === "quiet_empty" ? env.HUNCH_QUIET_EMPTY : name === "daemon" ? env.HUNCH_HOOK_DAEMON : name === "loop" ? env.HUNCH_LOOP : name === "rule_files" ? env.HUNCH_RULE_FILES : name === "chat_notes" ? env.HUNCH_CHAT_NOTES : name === "resume" ? env.HUNCH_RESUME : name === "resume_private" ? env.HUNCH_RESUME_PRIVATE : name === "daily_check" ? env.HUNCH_DAILY_CHECK : env.HUNCH_SAVE_NUDGE;
  const fromEnv = parseHookSwitch(name, raw);
  if (fromEnv !== void 0) return { value: fromEnv, source: "env" };
  if (root) {
    const hooks = configHooks(root);
    const fromConfig = hooks ? parseHookSwitch(name, hooks[name]) : void 0;
    if (fromConfig !== void 0) return { value: fromConfig, source: "config" };
  }
  return { value: name !== "loop" && name !== "chat_notes", source: "default" };
}
function ignoredHookSwitchValues(name, root, env = process.env) {
  const out = [];
  const raw = name === "lean_grounding" ? env.HUNCH_LEAN_GROUNDING : name === "quiet_empty" ? env.HUNCH_QUIET_EMPTY : name === "daemon" ? env.HUNCH_HOOK_DAEMON : name === "loop" ? env.HUNCH_LOOP : name === "rule_files" ? env.HUNCH_RULE_FILES : name === "chat_notes" ? env.HUNCH_CHAT_NOTES : name === "resume" ? env.HUNCH_RESUME : name === "resume_private" ? env.HUNCH_RESUME_PRIVATE : env.HUNCH_SAVE_NUDGE;
  if (raw !== void 0 && raw.trim() !== "" && parseHookSwitch(name, raw) === void 0) out.push(`${HOOK_SWITCH_ENV[name]}=${JSON.stringify(raw)}`);
  const hooks = root ? configHooks(root) : null;
  if (hooks && hooks[name] !== void 0 && parseHookSwitch(name, hooks[name]) === void 0) out.push(`.hunch/config.json hooks.${name}=${JSON.stringify(hooks[name])}`);
  return out;
}

export {
  OPT_OUT_FILE,
  isOptedOut,
  optOutMarkerAt,
  HOOK_SWITCH_NAMES,
  HOOK_SWITCH_ENV,
  hookConfigProblems,
  parseHookSwitch,
  hookSwitch,
  ignoredHookSwitchValues
};
