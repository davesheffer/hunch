import { existsSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, join } from "node:path";
import { pendingSignoffs } from "../integrations/signoffSession.js";
import { actionableEscalations } from "../core/escalations.js";
import { readEvents } from "../core/events.js";
import { findLeftovers } from "../core/leftovers.js";
import { configNeeds } from "../core/config.js";
import { hunchPaths, hunchPathsForDir } from "../core/paths.js";
import { deliveredSince } from "../core/served.js";
import { unpushedMemory } from "../extractors/git.js";
import { memoryStranded } from "../integrations/gitFootprint.js";
import { assistantNeeds } from "../integrations/health.js";
import { memoryElsewhere } from "../integrations/team.js";
import { threads } from "../integrations/thinking.js";
import type { HunchStore } from "../store/hunchStore.js";
import { openQuestions } from "./openQuestions.js";

const WEEK_MS = 7 * 86_400_000;
const MAX_PROJECTS = 40;
export const many = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;
/** "1 rule and 2 decisions", for what waits for a person's yes. */
export const toSign = (items: readonly { kind: string }[]): string => {
  const rules = items.filter((i) => i.kind === "constraint").length, decisions = items.length - rules;
  return [rules && many(rules, "rule"), decisions && many(decisions, "decision")].filter(Boolean).join(" and ");
};
const list = (parts: readonly (string | false)[]): string => parts.filter(Boolean).join(", ");

export const hasMemory = (dir: string): boolean =>
  ["config.json", "manifest.json", "decisions", "constraints"].some((name) => existsSync(join(dir, ".hunch", name)));

/** The projects with memory right below a folder that is in no project itself. */
export function projectsBelow(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith(".") && hasMemory(join(dir, d.name)))
      .map((d) => d.name).sort().slice(0, MAX_PROJECTS);
  } catch { return []; }
}

/** What needs a person, in plain words. */
export async function needsYou(store: HunchStore, root: string): Promise<string[]> {
  const sign = pendingSignoffs(store).needed, left = findLeftovers(store, root).filter((l) => !l.asked).length;
  // Sign-off already counts a decision whose reason ran out.
  const open = actionableEscalations(await openQuestions(store, root)).filter((e) => e.kind !== "premise-stale").length;
  const waiting = store.privateDir ? unpushedMemory(store.privateDir) : 0, broken = store.damagedFiles().length;
  return [
    ...configNeeds(hunchPaths(root)),
    ...assistantNeeds(root),
    ...(broken ? [`${many(broken, "saved record")} can't be read and ${broken === 1 ? "is" : "are"} not used: hunch sync repairs ${broken === 1 ? "it" : "them"}, or says what to do`] : []),
    ...(memoryElsewhere(root) ? ["this project's memory, kept in a private place, isn't connected on this computer: hunch private --repo <its address>"] : []),
    ...(sign.length ? [`${toSign(sign)} to sign: tell your assistant "what needs my sign-off?"`] : []),
    ...(open ? [`${many(open, "open question")} only you can settle: hunch escalations shows ${open === 1 ? "it" : "them"}`] : []),
    ...(left ? [`${many(left, "place")} still ${left === 1 ? "follows" : "follow"} a replaced decision: hunch sync shows ${left === 1 ? "it" : "them"}`] : []),
    ...(memoryStranded(root) ? ["what was just saved goes along only with your assistant's commits, not with yours: hunch init adds the Git hook, or prints the lines for your hook manager"] : []),
    ...(waiting ? [`${many(waiting, "saved change")} ${store.mode === "private" ? "only this computer has" : "your team does not have yet"}: hunch sync sends ${waiting === 1 ? "it" : "them"}`] : []),
  ];
}

export async function homeCard(store: HunchStore, root: string, now = Date.now()): Promise<string> {
  const since = now - WEEK_MS;
  const decisions = store.told(store.allRecs("decisions")).filter((d) => d.status === "accepted" && !d.superseded_by);
  const kept = store.allRecs("constraints").filter((c) => c.status !== "retired"), rules = kept.filter((c) => c.status === "active"), unsigned = kept.length - rules.length;
  const findings = store.allRecs("findings").filter((f) => f.triage === "open");
  const open = threads(store).filter((t) => t.state === "open").length;
  const saved = [...decisions, ...kept, ...findings].filter((r) => Date.parse(("date" in r ? r.date : "valid_from" in r ? r.valid_from : "") ?? "") >= since).length;
  const events = [...readEvents(hunchPaths(root)), ...(store.privateDir ? readEvents(hunchPathsForDir(store.privateDir)) : [])];
  const stopped = events.filter((e) => /^(?:constraint|veto|lock)$/.test(e.kind) && Date.parse(e.at) >= since).length;
  const told = deliveredSince(root, new Date(since).toISOString());
  const knows = list([decisions.length > 0 && many(decisions.length, "decision"), rules.length > 0 && many(rules.length, "rule"), unsigned > 0 && `${many(unsigned, "rule")} not signed yet`, findings.length > 0 && many(findings.length, "open finding"), open > 0 && `${many(open, "thing")} not decided yet (hunch thoughts)`]);
  const week = list([
    saved > 0 && `${saved} saved`,
    told.records > 0 && `${told.records} shown to your assistant in ${many(told.sessions, "conversation")}`,
    stopped > 0 && `${many(stopped, "change")} stopped`,
  ]);
  const needs = await needsYou(store, root);
  return [
    `🧠 Hunch in ${basename(root)}`, "",
    `  Remembers    ${knows ? knows : memoryElsewhere(root) ? "nothing on this computer" : "nothing yet. Tell your assistant what you decided and why."}`,
    `  This week    ${week || "nothing yet"}`,
    `  Needs you    ${needs.join("\n               ") || "nothing"}`, "",
    "  hunch sync         put everything in order",
    "  hunch why <file>   why it is the way it is",
  ].join("\n");
}

const WELCOME = `🧠 Hunch remembers why your project is the way it is, and tells your coding assistant.

  There is no Hunch memory in this folder. In your project, run:

  hunch init         set it up`;

/** Runs `hunch <args>` in each project below, one after another. */
function inEach(dir: string, names: readonly string[], args: readonly string[]): void {
  for (const name of names) {
    const r = spawnSync(process.execPath, [...process.execArgv, process.argv[1]!, ...args], { cwd: join(dir, name), stdio: "inherit" });
    if (r.status) process.exitCode = r.status;
    console.log("");
  }
}

/** True when the folder is not a project itself, and what was asked is answered for what is below. */
export function answeredAbove(root: string, args: readonly string[]): boolean {
  if (hasMemory(root)) return false;
  const below = existsSync(join(root, ".git")) ? [] : projectsBelow(root);
  if (below.length) inEach(root, below, args); else console.log(WELCOME);
  return true;
}
