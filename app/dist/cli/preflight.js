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
const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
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
