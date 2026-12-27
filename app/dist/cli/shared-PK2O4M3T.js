import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  reopened,
  replacedInCircle,
  topicCollisions
} from "./shared-QBC67WMA.js";

// src/core/standing.ts
var REVERTED = "(its commit was reverted) ";
var WORK_REVERTED = "(the work it was decided for was reverted) ";
var MAYBE_REVERTED = "(work done along with it was reverted: check that it still holds) ";
var DISPUTED = "(UNRESOLVED, ask the user which stands; also live: ";
var NOTE = /^(?:\((?:(?:on branch .+?|made with no branch checked out.*?), not merged yet|from branch .+?, never merged|its commit was reverted|the work it was decided for was reverted|work done along with it was reverted: check that it still holds|UNRESOLVED, ask the user which stands; also live: [^)]+)\) )+/;
var standingNote = (title) => NOTE.exec(title)?.[0] ?? "";
var bareTitle = (title) => title.slice(standingNote(title).length);
var isDisputed = (d) => d.title.startsWith(DISPUTED);
function standing(d) {
  if (d.superseded_by) return `superseded \u2192 ${d.superseded_by}`;
  return isDisputed(d) ? "UNRESOLVED" : d.status;
}
function withDisputes(stored) {
  const circles = new Map(replacedInCircle(stored).flatMap((all) => all.map((d) => [d.id, all.find((o) => o.topic)?.topic ?? all[0].title])));
  const decisions = circles.size ? stored.map((d) => circles.has(d.id) ? { ...reopened(d), topic: circles.get(d.id) } : d) : stored;
  const open = topicCollisions(decisions);
  if (!open.size) return decisions;
  const rivals = new Map([...open.values()].flatMap((all) => all.map((d) => [d.id, all.filter((o) => o.id !== d.id).map((o) => o.id)])));
  return decisions.map((d) => rivals.has(d.id) ? { ...d, title: `${DISPUTED}${rivals.get(d.id).join(", ")}) ${d.title}` } : d);
}
function replacedBy(c) {
  const next = /^superseded by (con_\w+)$/.exec(c.challenge?.reason ?? "")?.[1];
  return next && !c.provenance.source.split("+").includes("human_confirmed") ? next : null;
}
function replacedNote(c, all) {
  const next = replacedBy(c);
  return next && (!all || all.some((o) => o.id === next && o.status !== "retired" && !o.valid_to)) ? ` (being replaced by ${next})` : "";
}

export {
  REVERTED,
  WORK_REVERTED,
  MAYBE_REVERTED,
  standingNote,
  bareTitle,
  isDisputed,
  standing,
  withDisputes,
  replacedBy,
  replacedNote
};
