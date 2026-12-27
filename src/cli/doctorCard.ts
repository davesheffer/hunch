import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseJsonc, withoutBom } from "../core/jsonc.js";
import { assistantNeeds, inspectIntegrations, type Harness, type IntegrationHealth } from "../integrations/health.js";
import { many } from "./homeCommand.js";

/** One thing that is wrong and the one thing to do about it. `rank` 1: memory is lost, refused or not
 *  read; 2: assistants or commits go without Hunch; 3: something is out of date; 4: it can wait. */
export interface Trouble { rank: 1 | 2 | 3 | 4; what: string; todo: string }

const NAMES: Record<Harness, string> = { claude: "Claude Code", codex: "Codex", cursor: "Cursor", vscode: "VS Code (Copilot)", windsurf: "Windsurf", antigravity: "Google Antigravity" };
export const assistantNames = (report: IntegrationHealth): string => report.harnesses.map((h) => NAMES[h.harness]).join(", ");

const INIT = "hunch init", REPAIR = "hunch integrations repair-pins";
/** "what: to do", cut at the last colon. */
const cut = (line: string): [string, string] => { const at = line.lastIndexOf(": "); return at < 0 ? [line, INIT] : [line.slice(0, at), line.slice(at + 2)]; };
const upper = (s: string): string => s[0]!.toUpperCase() + s.slice(1);
const present = (file: string): boolean => existsSync(file);
function readable(file: string): boolean {
  try { const text = withoutBom(readFileSync(file, "utf8")); if (text.trim() && file.endsWith(".json")) parseJsonc(text); return true; } catch { return false; }
}

/** What keeps this project's assistants from Hunch. Every issue `hunch integrations check` fails on
 *  has a line here, or doctor would fail without saying why. */
export function assistantTroubles(root: string, report: IntegrationHealth = inspectIntegrations(root)): Trouble[] {
  const out: Trouble[] = [], needs = assistantNeeds(root);
  const add = (what: string, todo: string, rank: Trouble["rank"] = 2): void => { if (!out.some((t) => t.what === what)) out.push({ rank, what, todo }); };
  for (const need of needs) { const [what, todo] = cut(need); add(upper(what), todo); }
  for (const { file, code, detail } of report.issues) {
    if (code === "no-integrations" || needs.some((n) => n.startsWith(`${file} has a typing error`))) continue;
    if (code === "version-drift") { if (!needs.some((n) => n.startsWith("this project"))) add(`${file} starts another version of Hunch than this project uses`, REPAIR); }
    else if (code === "missing-hook") add(`${file} lacks some of Hunch's hooks, so your assistant misses part of the memory`, INIT);
    else if (code === "hook-command") add(`${file} starts Hunch the wrong way, so no memory arrives by itself`, REPAIR);
    else if (code === "unpinned-package") add(`${file} starts Hunch without saying which version`, INIT);
    else if (code === "dependency-version") add("package.json doesn't name one exact version of Hunch", `write one exact version there, for example ${report.expectedVersion}`);
    else if (code === "hook-launcher") add(`${file} was changed or is damaged`, detail.includes(REPAIR) ? REPAIR : `delete it, then ${INIT}`);
    else if (/is disabled/.test(detail)) add(`Hunch is switched off in ${file}`, "switch it on in that file");
    else if (!present(join(root, file))) add(`${file} is missing, so an assistant can't ask Hunch`, INIT);
    else if (!readable(join(root, file)) || /pars|TOML|JSON/i.test(detail)) add(`${file} has a typing error, so nothing in it works`, `correct it, then ${INIT}`);
    else add(`${file} is there without a working entry for Hunch`, INIT);
  }
  if (report.notes.length) add(`Part of the assistant settings is from an older Hunch or was changed: ${many(new Set(report.notes.map((n) => n.split(" ")[0])).size, "file")}`, report.notes.every((n) => n.includes("run hunch update")) ? "hunch update" : INIT, 4);
  return out;
}

/** `hunch doctor`: a few lines when all is well, else only what is wrong, the worst first. */
export function doctorCard(project: string, version: string, troubles: readonly Trouble[], facts: readonly string[]): string {
  const sorted = [...troubles].sort((a, b) => a.rank - b.rank);
  if (!sorted.length) return [`🧠 Hunch ${version} in ${project}: everything is in order`, ...facts.map((f) => `  ${f}`), "Every check: hunch doctor --details"].join("\n");
  return [`🧠 Hunch ${version} in ${project}: ${many(sorted.length, "thing")} to put right`,
    ...sorted.flatMap((t) => [`  ${t.rank === 1 ? "⛔" : t.rank === 4 ? "·" : "⚠"} ${t.what.replace(/\.$/, "")}`, `      → ${t.todo}`]),
    "Every check: hunch doctor --details"].join("\n");
}
