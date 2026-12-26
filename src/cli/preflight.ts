/**
 * Node-version gate — MUST be the first import of the CLI entry, and must itself
 * import nothing but Node's own fs: the store loads `node:sqlite` eagerly (db.ts), so on Node < 22.13
 * the import graph dies with a raw ERR_UNKNOWN_BUILTIN_MODULE before Commander can
 * print anything helpful. ESM evaluates this module (no deps) before the rest of
 * the graph, so the check runs first and the user gets an actionable message.
 */
import { readFileSync, writeSync } from "node:fs";

/** One line when a session starts, on hosts that show it, or nobody learns that Hunch is off. */
function sayHookIsOff(): void {
  const host = process.argv[process.argv.indexOf("--provider") + 1] ?? "";
  if (process.argv.includes("--provider") && !["claude", "codex"].includes(host)) return;
  try {
    const event = JSON.parse(readFileSync(0, "utf8")) as { hook_event_name?: string; source?: string };
    if (event.hook_event_name !== "SessionStart" || event.source === "compact") return;
    writeSync(1, JSON.stringify({ systemMessage: `Hunch is off in this session: it needs Node 22.13 or newer, and this is Node ${process.versions.node}. No memory arrives and no rule is checked until Node is updated.` }) + "\n");
  } catch { /* the edit goes on */ }
}

const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  // The agent edit-hook must never block an edit on failure (con_03a0b94b2e):
  // exit 0, so the edit proceeds ungrounded rather than blocked.
  if (process.argv[2] === "hook") { sayHookIsOff(); process.exit(0); }
  process.stderr.write(
    `hunch: Node ${process.versions.node} is too old — hunch needs Node >= 22.13 (its index uses the built-in node:sqlite).\n` +
    "Upgrade Node (e.g. `nvm install 24 && nvm use 24`) and re-run.\n",
  );
  process.exit(1);
}

export {};
