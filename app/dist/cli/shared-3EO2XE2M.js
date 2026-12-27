import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  findLeftovers,
  readEvents
} from "./shared-HJYOH3UB.js";
import {
  actionableEscalations,
  commitRepairEscalations,
  editConflictEscalations,
  memoryElsewhere,
  memoryStranded,
  pendingEscalations,
  pendingSignoffs,
  policyEscalations,
  premiseEscalations,
  readActivePendingRepairs,
  threads,
  withheldRewrites
} from "./shared-P5LFNQBA.js";
import {
  assistantNeeds
} from "./shared-XNM56ZO4.js";
import {
  configNeeds,
  deliveredSince,
  unpushedMemory
} from "./shared-RWKPHUUC.js";
import {
  hunchPaths,
  hunchPathsForDir
} from "./shared-HPYIBHL7.js";

// src/cli/openQuestions.ts
import { existsSync } from "node:fs";
import { join } from "node:path";
async function openQuestions(store, root) {
  const decisions = store.told();
  const queuedRepairs = readActivePendingRepairs(root);
  const items = [
    ...pendingEscalations(decisions),
    ...premiseEscalations(decisions, { now: (/* @__PURE__ */ new Date()).toISOString(), exists: (p) => existsSync(join(root, p)) }),
    ...editConflictEscalations([...store.recs("decisions"), ...store.recs("constraints"), ...store.recs("bugs"), ...store.recs("findings")]),
    ...commitRepairEscalations(queuedRepairs, decisions, decisions, withheldRewrites(root, queuedRepairs))
  ];
  try {
    const { ConstitutionService } = await import("./shared-LA4S7QZP.js");
    items.push(...policyEscalations(new ConstitutionService(store, root).list().map((p) => ({ ...p, last_action: p.audit.at(-1)?.action ?? null }))));
  } catch {
  }
  return items;
}

// src/cli/homeCommand.ts
import { existsSync as existsSync2, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, join as join2 } from "node:path";
var WEEK_MS = 7 * 864e5;
var MAX_PROJECTS = 40;
var many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
var toSign = (items) => {
  const rules = items.filter((i) => i.kind === "constraint").length, decisions = items.length - rules;
  return [rules && many(rules, "rule"), decisions && many(decisions, "decision")].filter(Boolean).join(" and ");
};
var list = (parts) => parts.filter(Boolean).join(", ");
var hasMemory = (dir) => ["config.json", "manifest.json", "decisions", "constraints"].some((name) => existsSync2(join2(dir, ".hunch", name)));
function projectsBelow(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith(".") && hasMemory(join2(dir, d.name))).map((d) => d.name).sort().slice(0, MAX_PROJECTS);
  } catch {
    return [];
  }
}
async function needsYou(store, root) {
  const sign = pendingSignoffs(store).needed, left = findLeftovers(store, root).filter((l) => !l.asked).length;
  const open = actionableEscalations(await openQuestions(store, root)).filter((e) => e.kind !== "premise-stale").length;
  const waiting = store.privateDir ? unpushedMemory(store.privateDir) : 0, broken = store.damagedFiles().length;
  return [
    ...configNeeds(hunchPaths(root)),
    ...assistantNeeds(root),
    ...broken ? [`${many(broken, "saved record")} can't be read and ${broken === 1 ? "is" : "are"} not used: hunch sync repairs ${broken === 1 ? "it" : "them"}, or says what to do`] : [],
    ...memoryElsewhere(root) ? ["this project's memory, kept in a private place, isn't connected on this computer: hunch private --repo <its address>"] : [],
    ...sign.length ? [`${toSign(sign)} to sign: tell your assistant "what needs my sign-off?"`] : [],
    ...open ? [`${many(open, "open question")} only you can settle: hunch escalations shows ${open === 1 ? "it" : "them"}`] : [],
    ...left ? [`${many(left, "place")} still ${left === 1 ? "follows" : "follow"} a replaced decision: hunch sync shows ${left === 1 ? "it" : "them"}`] : [],
    ...memoryStranded(root) ? ["what was just saved goes along only with your assistant's commits, not with yours: hunch init adds the Git hook, or prints the lines for your hook manager"] : [],
    ...waiting ? [`${many(waiting, "saved change")} ${store.mode === "private" ? "only this computer has" : "your team does not have yet"}: hunch sync sends ${waiting === 1 ? "it" : "them"}`] : []
  ];
}
async function homeCard(store, root, now = Date.now()) {
  const since = now - WEEK_MS;
  const decisions = store.told(store.allRecs("decisions")).filter((d) => d.status === "accepted" && !d.superseded_by);
  const kept = store.allRecs("constraints").filter((c) => c.status !== "retired"), rules = kept.filter((c) => c.status === "active"), unsigned = kept.length - rules.length;
  const findings = store.allRecs("findings").filter((f) => f.triage === "open");
  const open = threads(store).filter((t) => t.state === "open").length;
  const saved = [...decisions, ...kept, ...findings].filter((r) => Date.parse(("date" in r ? r.date : "valid_from" in r ? r.valid_from : "") ?? "") >= since).length;
  const events = [...readEvents(hunchPaths(root)), ...store.privateDir ? readEvents(hunchPathsForDir(store.privateDir)) : []];
  const stopped = events.filter((e) => /^(?:constraint|veto|lock)$/.test(e.kind) && Date.parse(e.at) >= since).length;
  const told = deliveredSince(root, new Date(since).toISOString());
  const knows = list([decisions.length > 0 && many(decisions.length, "decision"), rules.length > 0 && many(rules.length, "rule"), unsigned > 0 && `${many(unsigned, "rule")} not signed yet`, findings.length > 0 && many(findings.length, "open finding"), open > 0 && `${many(open, "thing")} not decided yet (hunch thoughts)`]);
  const week = list([
    saved > 0 && `${saved} saved`,
    told.records > 0 && `${told.records} shown to your assistant in ${many(told.sessions, "conversation")}`,
    stopped > 0 && `${many(stopped, "change")} stopped`
  ]);
  const needs = await needsYou(store, root);
  return [
    `\u{1F9E0} Hunch in ${basename(root)}`,
    "",
    `  Remembers    ${knows ? knows : memoryElsewhere(root) ? "nothing on this computer" : "nothing yet. Tell your assistant what you decided and why."}`,
    `  This week    ${week || "nothing yet"}`,
    `  Needs you    ${needs.join("\n               ") || "nothing"}`,
    "",
    "  hunch sync         put everything in order",
    "  hunch why <file>   why it is the way it is"
  ].join("\n");
}
var WELCOME = `\u{1F9E0} Hunch remembers why your project is the way it is, and tells your coding assistant.

  There is no Hunch memory in this folder. In your project, run:

  hunch init         set it up`;
function inEach(dir, names, args) {
  for (const name of names) {
    const r = spawnSync(process.execPath, [...process.execArgv, process.argv[1], ...args], { cwd: join2(dir, name), stdio: "inherit" });
    if (r.status) process.exitCode = r.status;
    console.log("");
  }
}
function answeredAbove(root, args) {
  if (hasMemory(root)) return false;
  const below = existsSync2(join2(root, ".git")) ? [] : projectsBelow(root);
  if (below.length) inEach(root, below, args);
  else console.log(WELCOME);
  return true;
}

export {
  openQuestions,
  many,
  toSign,
  hasMemory,
  homeCard,
  answeredAbove
};
