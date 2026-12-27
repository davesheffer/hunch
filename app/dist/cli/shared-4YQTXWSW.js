import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);

// src/cli/preflight.ts
import { readFileSync, writeSync } from "node:fs";
function sayHookIsOff() {
  const host = process.argv[process.argv.indexOf("--provider") + 1] ?? "";
  if (process.argv.includes("--provider") && !["claude", "codex"].includes(host)) return;
  try {
    const event = JSON.parse(readFileSync(0, "utf8"));
    if (event.hook_event_name !== "SessionStart" || event.source === "compact") return;
    writeSync(1, JSON.stringify({ systemMessage: `Hunch is off in this session: it needs Node 22.13 or newer, and this is Node ${process.versions.node}. No memory arrives and no rule is checked until Node is updated.` }) + "\n");
  } catch {
  }
}
var [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
if (major < 22 || major === 22 && minor < 13) {
  if (process.argv[2] === "hook") {
    sayHookIsOff();
    process.exit(0);
  }
  process.stderr.write(
    `hunch: Node ${process.versions.node} is too old \u2014 hunch needs Node >= 22.13 (its index uses the built-in node:sqlite).
Upgrade Node (e.g. \`nvm install 24 && nvm use 24\`) and re-run.
`
  );
  process.exit(1);
}

// src/cli/testTrace.ts
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
function recordCliTrace(action) {
  const dir = process.env.HUNCH_TEST_TRACE;
  if (!dir) return;
  const keys = /* @__PURE__ */ new Set();
  for (let c = action; c; c = c.parent) {
    const path = [];
    for (let p = c; p?.parent; p = p.parent) path.unshift(p.name());
    for (const o of c.options) {
      const attr = o.attributeName();
      if (c.getOptionValueSource(attr) !== "cli") continue;
      const twins = c.options.filter((t) => t.attributeName() === attr);
      if (twins.length > 1 && Boolean(o.negate) !== (c.getOptionValue(attr) === false)) continue;
      const flag = o.long ?? o.short;
      if (flag) keys.add([...path, flag].join(" "));
    }
  }
  writeCliTrace([...keys]);
}
var written = 0;
function writeCliTrace(keys) {
  const dir = process.env.HUNCH_TEST_TRACE;
  if (!dir) return;
  try {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `trace-cli-${process.pid}-${Date.now()}-${written++}.jsonl`);
    appendFileSync(file, `${JSON.stringify({ pid: process.pid, cli: [...new Set(keys)].sort(), env: [] })}
`);
  } catch {
  }
}
function traceFastHook(args) {
  if (process.env.HUNCH_TEST_TRACE && args.length > 1) writeCliTrace(["hook --provider"]);
}

export {
  recordCliTrace,
  traceFastHook
};
