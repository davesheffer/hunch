/** Writes docs/reference.md from the code: every command with its options, every assistant tool.
 * `npm run docs:reference` writes it, `--check` fails when the file is out of date.
 * The plain one-line summaries live in docs-reference.data.mjs. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Command } from "commander";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { FLAGS, GROUPS, INTERNAL, LEAVING, OPTIONS, TOOLS } from "./docs-reference.data.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const REFERENCE = join(ROOT, "docs/reference.md");

/** Built-in texts are written for a terminal: keep the first statement, in plain punctuation. */
function plain(text = "") {
  if (/^[\w-]+( \| [\w-]+)+$/.test(text)) return `One of: ${text.split(" | ").join(", ")}`;
  const flat = text.replace(/\s+/g, " ").replace(/\s*—\s*/g, ": ").replace(/–/g, "-").trim();
  const first = flat.match(/^.*?[.;](?=\s+[A-Z(`"])/)?.[0] ?? flat;
  const line = first.replace(/[;.]$/, "");
  return line ? line[0].toUpperCase() + line.slice(1) : "";
}
const cell = (text) => text.replace(/\|/g, "\\|").replace(/</g, "&lt;");
const table = (head, rows) => [`| ${head.join(" | ")} |`, `|${" --- |".repeat(head.length)}`, ...rows.map((r) => `| ${r.join(" | ")} |`)];

/** The command tree, without running a command. */
async function program() {
  const parse = Command.prototype.parseAsync;
  let found;
  Command.prototype.parseAsync = function () { found = this; return new Promise(() => {}); };
  try { await import(pathToFileURL(join(ROOT, "src/cli/index.ts")).href); } finally { Command.prototype.parseAsync = parse; }
  if (!found) throw new Error("src/cli/index.ts registered no program");
  return found;
}

export function walkCommands(root) {
  const out = new Map();
  const visit = (command, path) => {
    if (path.length) out.set(path.join(" "), command);
    for (const sub of command.commands) visit(sub, [...path, sub.name()]);
  };
  visit(root, []);
  return out;
}

const under = (name, list) => list.some((entry) => name === entry || name.startsWith(`${entry} `));

function commandSection(name, command, summary, seldom) {
  const args = command.registeredArguments.map((a) => {
    const label = `${a.name()}${a.variadic ? "..." : ""}`;
    return a.required ? `<${label}>` : `[${label}]`;
  });
  const options = command.options.filter((o) => !o.hidden);
  const lines = [`${name.includes(" ") ? "####" : "###"} hunch ${name}`, "", `${summary}${seldom ? " *Seldom used.*" : ""}`, ""];
  if (command.commands.length && !options.length && !args.length) return lines;
  lines.push("```", ["hunch", name, ...args, options.length ? "[options]" : ""].filter(Boolean).join(" "), "```", "");
  if (options.length) {
    lines.push(...table(["Option", "What it does"], options.map((o) => {
      const shown = OPTIONS[`${name} ${o.long}`] ?? FLAGS[o.long] ?? plain(o.description);
      const standard = o.defaultValue !== undefined && o.defaultValue !== false && String(o.defaultValue) !== "" ? ` Default: \`${String(o.defaultValue)}\`.` : "";
      return [`\`${o.flags.replace(/\|/g, "\\|")}\``, cell(`${shown || "See the command's help"}.`) + standard];
    })), "");
  }
  return lines;
}

async function tools(spec) {
  const { buildServer } = await import(pathToFileURL(join(ROOT, "src/mcp/server.ts")).href);
  const dir = mkdtempSync(join(tmpdir(), "hunch-docs-"));
  const before = process.env.HUNCH_MCP_TOOLS;
  process.env.HUNCH_MCP_TOOLS = spec;
  const client = new Client({ name: "docs", version: "1" });
  try {
    const server = buildServer(dir);
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    return (await client.listTools()).tools;
  } finally {
    await client.close();
    if (before === undefined) delete process.env.HUNCH_MCP_TOOLS; else process.env.HUNCH_MCP_TOOLS = before;
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

export async function renderReference() {
  const { MCP_TOOL_GROUPS, MCP_MERGED_TOOLS } = await import(pathToFileURL(join(ROOT, "src/mcp/toolset.ts")).href);
  const { SELDOM_USED } = await import(pathToFileURL(join(ROOT, "src/cli/seldomUsed.ts")).href);
  const root = await program();
  const commands = walkCommands(root);
  const described = new Map(GROUPS.flatMap(([, list]) => Object.entries(list)));
  const missing = [...commands.keys()].filter((n) => !described.has(n) && !under(n, LEAVING) && !INTERNAL.includes(n));
  const gone = [...described.keys()].filter((n) => !commands.has(n));

  const all = await tools("all");
  const everyday = new Set((await tools("core")).map((t) => t.name));
  const experiments = new Set(MCP_TOOL_GROUPS["constitution-experiments"]);
  const shown = all.filter((t) => !experiments.has(t.name) && !MCP_MERGED_TOOLS[t.name]);
  missing.push(...shown.filter((t) => !TOOLS[t.name]).map((t) => t.name));
  gone.push(...Object.keys(TOOLS).filter((n) => !shown.some((t) => t.name === n)));
  gone.push(...Object.keys(OPTIONS).filter((key) => {
    const at = key.lastIndexOf(" ");
    const owner = key.slice(0, at);
    return !(owner === "hunch" ? root : commands.get(owner))?.options.some((o) => o.long === key.slice(at + 1));
  }));
  if (missing.length || gone.length) {
    throw new Error(`tooling/docs-reference.data.mjs is out of date. Without a summary: ${missing.join(", ") || "none"}. No longer in the code: ${gone.join(", ") || "none"}.`);
  }

  const lines = [
    "# Reference", "",
    "<!-- Written by `npm run docs:reference`. Change tooling/docs-reference.data.mjs or the code, then run it again. -->", "",
    "Every command and every assistant tool. To learn what to use when, start with the [feature pages](README.md). "
      + "In a terminal, `hunch help` lists the commands and `hunch help <command>` explains one.", "",
    "- [Commands](#commands)", ...GROUPS.map(([title]) => `  - [${title}](#${title.toLowerCase().replace(/[^a-z ]/g, "").replace(/ /g, "-")})`),
    "- [Tools for assistants](#tools-for-assistants)", "",
    "# Commands", "",
    "`<name>` must be given, `[name]` may be left out. Many commands take `--json`, which prints the result for a program.", "",
    ...table(["For every command", "What it does"], root.options.filter((o) => !o.hidden).map((o) => [`\`${o.flags}\``, cell(`${OPTIONS[`hunch ${o.long}`] ?? plain(o.description)}.`)])), "",
    "These leave in version 2.3 and are not described here: `hunch landscape`, `hunch spec-sync`, `hunch experiment`, `hunch constitution g2` and `hunch constitution g3`.", "",
  ];
  for (const [title, list] of GROUPS) {
    lines.push(`## ${title}`, "");
    for (const [name, summary] of Object.entries(list)) lines.push(...commandSection(name, commands.get(name), summary, SELDOM_USED.includes(name)));
  }
  lines.push("# Tools for assistants", "",
    "Your assistant calls these by itself; you ask in your own words. The everyday tools are always there. "
      + "The others appear when a project needs them, or when you set [`mcp_tools`](settings.md#mcp_tools).", "");
  const section = (title, list) => {
    if (!list.length) return;
    lines.push(`## ${title}`, "");
    for (const tool of list) {
      lines.push(`### ${tool.name}`, "", TOOLS[tool.name], "");
      const required = new Set(tool.inputSchema.required ?? []);
      const names = Object.keys(tool.inputSchema.properties ?? {}).filter((n) => n !== "cwd");
      if (names.length) lines.push(`Takes: ${names.map((n) => `\`${n}\`${required.has(n) ? " (needed)" : ""}`).join(", ")}.`, "");
    }
  };
  const inGroup = (group) => shown.filter((t) => MCP_TOOL_GROUPS[group].includes(t.name));
  const grouped = new Set(["policy", "nuryel", "analysis"].flatMap((g) => inGroup(g).map((t) => t.name)));
  section("Everyday", shown.filter((t) => everyday.has(t.name)));
  section("When needed", shown.filter((t) => !everyday.has(t.name) && !grouped.has(t.name)));
  section("Policies (`policy`)", inGroup("policy"));
  section("Shared state (`nuryel`)", inGroup("nuryel"));
  section("Analysis (`analysis`)", inGroup("analysis"));
  lines.push("## For every tool", "", "Every tool also takes `cwd`, the folder to work in. Older tool names still answer: "
    + `${Object.keys(MCP_MERGED_TOOLS).map((n) => `\`${n}\``).join(", ")}. Their work is now a view of the tools above.`, "");
  return lines.join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = await renderReference();
  if (process.argv.includes("--check")) {
    let current = "";
    try { current = readFileSync(REFERENCE, "utf8").replace(/\r\n/g, "\n"); } catch { /* a missing file is out of date */ }
    if (current !== text) { console.error("docs/reference.md is out of date. Run: npm run docs:reference"); process.exit(1); }
    console.log("docs/reference.md is up to date");
  } else { writeFileSync(REFERENCE, text); console.log("wrote docs/reference.md"); }
  process.exit(0);
}
