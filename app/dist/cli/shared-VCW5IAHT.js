import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  many
} from "./shared-52WROGYM.js";
import "./shared-XWUH4VNQ.js";
import "./shared-ZTS53Z5N.js";
import "./shared-22WB4ZCY.js";
import "./shared-OBWRX67J.js";
import "./shared-LXRGFP7Q.js";
import "./shared-SOG3JUEA.js";
import "./shared-CPKXQUIC.js";
import "./shared-D6LIY247.js";
import "./shared-5P5VKGZ7.js";
import "./shared-OQMNP3V2.js";
import "./shared-5ZEG4VDU.js";
import "./shared-72E6SGAB.js";
import "./shared-VBI4RFF3.js";
import "./shared-O2ZQAVMB.js";
import "./shared-OJK33KTY.js";
import "./shared-RHZMANYF.js";
import "./shared-RICVYU4C.js";
import "./shared-MP4WVL64.js";
import "./shared-GYDDFVFT.js";
import "./shared-EVSZWU4K.js";
import "./shared-5NCXN4AJ.js";
import "./shared-Y6B7FAW5.js";
import "./shared-FRKHFOPJ.js";
import "./shared-SABKXKBF.js";
import "./shared-VDWQ7ZAE.js";
import "./shared-YSRVULDB.js";
import "./shared-HWYFA3VJ.js";
import "./shared-OCEYVUZF.js";
import {
  bareTitle
} from "./shared-PK2O4M3T.js";
import "./shared-HMA7YFDM.js";
import "./shared-KU7R27CX.js";
import "./shared-XYNG3PFX.js";
import "./shared-77NZ7UWF.js";
import "./shared-ZPSUSWVO.js";
import "./shared-KAUWAZWF.js";
import "./shared-6NCHS5IK.js";
import {
  isAuthored
} from "./shared-TOJPP3YW.js";
import "./shared-5TTIZPL7.js";
import "./shared-QBC67WMA.js";
import {
  scopeCovers
} from "./shared-RMPEXU5T.js";
import "./shared-WKMBDISR.js";

// src/cli/dnaCard.ts
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
var DAYS = 90;
var COMMITS = 400;
var MANY_FILES = 30;
var SHOWN = 3;
var BOT = /\[bot\]|\bbot@|dependabot|renovate/i;
var NOT_A_VOICE = /^(?:Merge |Revert "|fixup!|squash!|v?\d+\.\d+(?:\.\d+)?\b|(?:chore\(release\)|release)\b)|^(?:chore|build)(?:\(deps[^)]*\))?: bump |^bump /i;
var TEST_FILE = /(?:^|\/)(?:tests?|specs?|__tests__)\/.*\.\w+$|[._-](?:test|spec)s?\.\w+$|(?:^|\/)test_[^/]+\.py$|Tests?\.\w+$/;
function recentCommits(root) {
  let log;
  try {
    log = execFileSync(
      "git",
      ["-c", "core.quotepath=off", "log", "--no-merges", `-n${COMMITS}`, `--since=${DAYS} days ago`, "--relative", "--name-only", "--format=%x1e%an <%ae>%x1f%s"],
      { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] }
    );
  } catch {
    return [];
  }
  return log.split("").slice(1).flatMap((entry) => {
    const [head = "", ...rest] = entry.split("\n"), [author = "", title = ""] = head.split("");
    const files = rest.filter(Boolean);
    return BOT.test(author) || NOT_A_VOICE.test(title) || files.length && files.every((f) => /(?:^|\/)\.hunch\//.test(f)) ? [] : [{ title, files }];
  });
}
var cut = (text, max = 90) => text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}\u2026`;
var block = (label, lines) => lines.map((l, i) => `  ${(i ? "" : label).padEnd(13)}${l}`);
function dnaCard(store, root, footprint) {
  const commits = recentCommits(root);
  const live = store.told(store.advisoryRecs("decisions")).filter((d) => d.status === "accepted" && !d.superseded_by);
  const rules = store.advisoryRecs("constraints").filter((c) => c.status === "active");
  const covers = [...live.map((d) => d.related_files), ...rules.map((c) => c.scope), ...store.advisoryRecs("bugs").map((b) => b.affected_files)].filter((s) => s.length);
  const known = (file) => covers.some((s) => scopeCovers(file, s) || s.some((p) => p === file || file.startsWith(`${p.replace(/\/$/, "")}/`)));
  const touched = /* @__PURE__ */ new Map();
  for (const { files } of commits) if (files.length <= MANY_FILES) for (const f of new Set(files)) touched.set(f, (touched.get(f) ?? 0) + 1);
  const busy = [...touched].filter(([f, n]) => n >= 3 && isAuthored(f) && !TEST_FILE.test(f) && existsSync(join(root, f))).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 20);
  const gaps = busy.filter(([f]) => !known(f));
  const rejected = live.reduce((n, d) => n + d.alternatives_rejected.length, 0);
  const newest = [...live].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")).slice(0, SHOWN);
  const why = live.length || rules.length ? [[live.length && many(live.length, "decision"), rules.length && many(rules.length, "rule"), rejected && `${many(rejected, "idea")} turned down`].filter(Boolean).join(", "), ...newest.map((d) => `\xB7 ${cut(bareTitle(d.title))}`)] : ["nothing written down yet"];
  const how = commits.slice(0, SHOWN).map((c) => `\xB7 ${cut(c.title)}`);
  const tests = [...new Set(commits.flatMap((c) => c.files))].filter((f) => TEST_FILE.test(f) && isAuthored(f) && existsSync(join(root, f)));
  const size = (id) => footprint.surfaces.find((s) => s.id === id)?.est_tokens ?? 0;
  const once = size("mcp.tools_list") + size("grounding.block") + size("hook.prompt.reminder") + size("hook.prompt.task_instruction");
  const round = (n) => n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n);
  return [
    `\u{1F9EC} ${basename(root)}`,
    "",
    ...block("Why", why),
    "",
    ...block("How", how.length ? ["the latest commits read like this", ...how, ...tests[0] ? [`tests live in files like ${tests[0]}`] : []] : ["no recent commits to learn from"]),
    "",
    ...busy.length >= SHOWN ? [...block("Covered", [
      `${busy.length - gaps.length} of the ${busy.length} files your team changes most ${busy.length - gaps.length === 1 ? "has" : "have"} a reason written down`,
      ...gaps.length ? [`missing: ${gaps.slice(0, SHOWN).map(([f]) => f).join(", ")}`] : []
    ]), ""] : [],
    ...block("Footprint", [`about ${round(once)} tokens a conversation, and ${round(size("hook.prompt.task_instruction.compact"))} with each further message`])
  ].join("\n");
}
export {
  dnaCard
};
