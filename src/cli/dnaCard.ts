/** `hunch dna`: one card for whoever is new here. Why the project is the way it is, how the team
 *  writes, and what Hunch itself takes. Only a person asks for it; an assistant is never sent it. */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { isAuthored } from "../core/codeFiles.js";
import { scopeCovers } from "../core/glob.js";
import type { FootprintReport } from "../core/footprint.js";
import { bareTitle } from "../core/standing.js";
import type { HunchStore } from "../store/hunchStore.js";
import { many } from "./homeCommand.js";

const DAYS = 90, COMMITS = 400, MANY_FILES = 30, SHOWN = 3;
const BOT = /\[bot\]|\bbot@|dependabot|renovate/i;
/** Written by a tool or by Git, not by the team. */
const NOT_A_VOICE = /^(?:Merge |Revert "|fixup!|squash!|v?\d+\.\d+(?:\.\d+)?\b|(?:chore\(release\)|release)\b)|^(?:chore|build)(?:\(deps[^)]*\))?: bump |^bump /i;
const TEST_FILE = /(?:^|\/)(?:tests?|specs?|__tests__)\/.*\.\w+$|[._-](?:test|spec)s?\.\w+$|(?:^|\/)test_[^/]+\.py$|Tests?\.\w+$/;

interface Commit { title: string; files: string[] }

function recentCommits(root: string): Commit[] {
  let log: string;
  try {
    log = execFileSync("git", ["-c", "core.quotepath=off", "log", "--no-merges", `-n${COMMITS}`, `--since=${DAYS} days ago`, "--relative", "--name-only", "--format=%x1e%an <%ae>%x1f%s"],
      { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  } catch { return []; }
  return log.split("\x1e").slice(1).flatMap((entry) => {
    const [head = "", ...rest] = entry.split("\n"), [author = "", title = ""] = head.split("\x1f");
    const files = rest.filter(Boolean);
    // A commit of nothing but memory says nothing about how the team works.
    return BOT.test(author) || NOT_A_VOICE.test(title) || files.length && files.every((f) => /(?:^|\/)\.hunch\//.test(f)) ? [] : [{ title, files }];
  });
}

const cut = (text: string, max = 90): string => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);
const block = (label: string, lines: readonly string[]): string[] => lines.map((l, i) => `  ${(i ? "" : label).padEnd(13)}${l}`);

export function dnaCard(store: HunchStore, root: string, footprint: FootprintReport): string {
  const commits = recentCommits(root);
  const live = store.told(store.advisoryRecs("decisions")).filter((d) => d.status === "accepted" && !d.superseded_by);
  const rules = store.advisoryRecs("constraints").filter((c) => c.status === "active");
  const covers = [...live.map((d) => d.related_files), ...rules.map((c) => c.scope), ...store.advisoryRecs("bugs").map((b) => b.affected_files)].filter((s) => s.length);
  const known = (file: string): boolean => covers.some((s) => scopeCovers(file, s) || s.some((p) => p === file || file.startsWith(`${p.replace(/\/$/, "")}/`)));

  const touched = new Map<string, number>();
  for (const { files } of commits) if (files.length <= MANY_FILES) for (const f of new Set(files)) touched.set(f, (touched.get(f) ?? 0) + 1);
  const busy = [...touched].filter(([f, n]) => n >= 3 && isAuthored(f) && !TEST_FILE.test(f) && existsSync(join(root, f))).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 20);
  const gaps = busy.filter(([f]) => !known(f));

  const rejected = live.reduce((n, d) => n + d.alternatives_rejected.length, 0);
  const newest = [...live].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")).slice(0, SHOWN);
  const why = live.length || rules.length
    ? [[live.length && many(live.length, "decision"), rules.length && many(rules.length, "rule"), rejected && `${many(rejected, "idea")} turned down`].filter(Boolean).join(", "), ...newest.map((d) => `· ${cut(bareTitle(d.title))}`)]
    : ["nothing written down yet"];
  const how = commits.slice(0, SHOWN).map((c) => `· ${cut(c.title)}`);
  const tests = [...new Set(commits.flatMap((c) => c.files))].filter((f) => TEST_FILE.test(f) && isAuthored(f) && existsSync(join(root, f)));

  const size = (id: string): number => footprint.surfaces.find((s) => s.id === id)?.est_tokens ?? 0;
  const once = size("mcp.tools_list") + size("grounding.block") + size("hook.prompt.reminder") + size("hook.prompt.task_instruction");
  const round = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
  return [
    `🧬 ${basename(root)}`, "",
    ...block("Why", why), "",
    ...block("How", how.length ? ["the latest commits read like this", ...how, ...(tests[0] ? [`tests live in files like ${tests[0]}`] : [])] : ["no recent commits to learn from"]), "",
    ...(busy.length >= SHOWN ? [...block("Covered", [`${busy.length - gaps.length} of the ${busy.length} files your team changes most ${busy.length - gaps.length === 1 ? "has" : "have"} a reason written down`,
      ...(gaps.length ? [`missing: ${gaps.slice(0, SHOWN).map(([f]) => f).join(", ")}`] : [])]), ""] : []),
    ...block("Footprint", [`about ${round(once)} tokens a conversation, and ${round(size("hook.prompt.task_instruction.compact"))} with each further message`]),
  ].join("\n");
}
