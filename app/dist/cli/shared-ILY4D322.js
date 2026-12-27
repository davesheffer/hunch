import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  commitRepairReviewHash,
  deadRewrites,
  firstFor,
  liveRewrites,
  withheldForUnresolvableTo,
  withoutDropped
} from "./shared-OWCY5A7A.js";
import {
  commitsExist
} from "./shared-NIY4H23U.js";
import {
  bareTitle
} from "./shared-PK2O4M3T.js";
import {
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  topicCollisions
} from "./shared-QBC67WMA.js";
import {
  pathMatchesGlob
} from "./shared-RMPEXU5T.js";

// src/core/escalations.ts
function actionableEscalations(items) {
  return items.filter((e) => e.actionable !== false);
}
function summarizeEscalations(items) {
  const actionable = actionableEscalations(items);
  return { actionable, context: items.length - actionable.length };
}
function escalationHeadline(items, audience) {
  const { actionable, context } = summarizeEscalations(items);
  const mcp = audience === "mcp";
  if (actionable.length === 0) {
    const t = items.length;
    return `Nothing needs ${mcp ? "the human's call" : "your decision"} right now \u2014 ${t} ${t === 1 ? "entry" : "entries"} shown below for context only (resolving another entry will clear them):`;
  }
  const note = context > 0 ? ` (+${context} shown below for context only, not ${mcp ? "a decision" : "gating"})` : "";
  return mcp ? `${actionable.length} decision(s) need the human's call \u2014 ask each inline, don't decide it for them${note}:` : `${actionable.length} decision(s) need your call \u2014 asked here, never decided for you${note}:`;
}
function pendingEscalations(decisions) {
  const out = [];
  for (const [topic, decs] of topicCollisions(decisions)) {
    out.push({
      kind: "topic-conflict",
      topic,
      decisionIds: decs.map((d) => d.id),
      question: `Topic "${topic}" has ${decs.length} live decisions \u2014 which one is current?`,
      detail: decs.map((d) => `${d.id} \u2014 "${bareTitle(d.title)}"`).join("  \xB7  "),
      resolution: `supersede the others: re-record the chosen one with supersedes:<other-id>, or split the topic.`
    });
  }
  return out;
}
function editConflictEscalations(records) {
  const clip = (value) => (value.length > 240 ? `${value.slice(0, 239).trimEnd()}\u2026` : value).replace(/\s+/g, " ");
  return records.flatMap((r) => {
    const others = r.provenance.other_edits ?? [];
    if (!others.length) return [];
    const now = r;
    return [{
      kind: "edit-conflict",
      topic: r.id,
      decisionIds: [r.id],
      question: `Two people changed \u201C${clip(r.title ?? r.statement ?? r.id).slice(0, 90)}\u201D (${r.id}) at the same time. Which wording stands?`,
      detail: others.map((o) => `${o.field}: now \u201C${clip(String(now[o.field] ?? ""))}\u201D / the other \u201C${clip(o.text)}\u201D`).join("  \xB7  "),
      resolution: `keep the current one: hunch edit ${r.id} --keep-current. Take the other, or a mix: hunch edit ${r.id} --text|--title|--context|--rationale "<text>"`
    }];
  });
}
function commitRepairEscalations(queued, decisions, live = decisions, withheld = /* @__PURE__ */ new Set()) {
  const reviewHash = commitRepairReviewHash(queued, withheld);
  const visible = new Map(decisions.map((d) => [d.id, d]));
  const dead = new Set(deadRewrites(queued, live));
  const survivors = queued.filter((r) => !dead.has(r));
  const dropTarget = (id) => firstFor(survivors, id);
  const applyTarget = (id) => firstFor(survivors.filter((r) => !withheld.has(r)), id);
  return liveRewrites(queued, live).map((r) => {
    const title = visible.get(r.id)?.title;
    const named = title ? `${r.id} ("${title}")` : r.id;
    const base = {
      kind: "commit-repair-pending",
      topic: r.id,
      decisionIds: [r.id],
      detail: `${r.from} \u2192 ${r.to}`
    };
    const applyQuestion = `${named}'s commit is no longer reachable from HEAD (likely squash-merged away), and one newly-merged commit touches all its related files \u2014 apply the proposed replacement?`;
    const isDrop = dropTarget(r.id) === r;
    const isApply = applyTarget(r.id) === r;
    if (!isDrop && !isApply) {
      const alsoWithheld = withheld.has(r) ? ` \u2014 and this entry's own proposed replacement doesn't resolve here either, so even once it is next in line it stays drop-only unless a fresh detection run supersedes it with a resolvable match` : "";
      return {
        ...base,
        actionable: false,
        question: `${named} has a further queued replacement candidate (${r.from} \u2192 ${r.to}) sitting behind another entry for the same decision \u2014 leave it queued for now?`,
        resolution: `not directly actionable by id right now: \`hunch repair-provenance --apply --only ${r.id} --expect ${reviewHash}\`/\`hunch repair-provenance --drop ${r.id} --expect ${reviewHash}\` both act on an entry queued ahead of it, never this one${alsoWithheld}. Dropping that entry brings this one back into consideration on the next run; applying it instead retires this one as stale, since the decision moves past the \`from\` both entries share.`
      };
    }
    if (isApply && !isDrop) {
      return {
        ...base,
        question: applyQuestion,
        resolution: `hunch repair-provenance --apply --only ${r.id} --expect ${reviewHash} to accept just this one \u2014 but \`--drop ${r.id}\` won't reject THIS entry: an earlier queued sibling for the same id (whose own replacement doesn't resolve here) sits ahead of it and would be tombstoned instead.`
      };
    }
    if (isDrop && !isApply) {
      return {
        ...base,
        question: `${named}'s commit is no longer reachable from HEAD (likely squash-merged away), and the queued replacement commit doesn't resolve in this repository (corrupted queue entry, or the commit has since been garbage-collected) \u2014 reject it?`,
        resolution: `this entry can never be applied as-is \u2014 \`hunch repair-provenance --apply\` will leave it queued every run; \`hunch repair-provenance --drop ${r.id} --expect ${reviewHash}\` to reject it, or wait for a fresh match to supersede it`
      };
    }
    return {
      ...base,
      question: applyQuestion,
      resolution: `hunch repair-provenance --apply --only ${r.id} --expect ${reviewHash} to accept just this one, hunch repair-provenance --drop ${r.id} --expect ${reviewHash} to reject it (tombstoned durably \u2014 this same match won't resurface, though a genuinely different candidate still can), or leave it queued to decide later`
    };
  });
}
var dropPolicy = (id) => `hunch policy retire ${id} --actor human:<you> --reason "..."`;
function policyEscalations(policies) {
  const out = [];
  const clip = (s) => s.length > 90 ? s.slice(0, 89).trimEnd() + "\u2026" : s;
  for (const p of policies) {
    if (p.last_action === "repaired" && (p.state === "proposed" || p.state === "active_advisory" || p.state === "active_blocking")) {
      out.push({
        kind: "policy-repaired",
        topic: p.id,
        decisionIds: [p.id],
        question: `Rule "${clip(p.statement)}" (${p.id}) was auto-repaired after a rename \u2014 its proof is stale; re-prove it?`,
        detail: `state ${p.state} \xB7 last action repaired \xB7 ${p.proof ? `proof ${p.proof} (stale)` : "no proof"}`,
        resolution: `hunch policy prove ${p.id} \u2014 blocking stays fail-safe until the fresh proof lands`
      });
      continue;
    }
    if (p.state === "compiled" || p.state === "validating") {
      out.push({
        kind: "policy-candidate",
        topic: p.id,
        decisionIds: [p.id],
        question: `Candidate rule "${clip(p.statement)}" (${p.id}) awaits your review \u2014 keep it moving or reject it?`,
        detail: `state ${p.state} \xB7 authority none \xB7 not yet proved`,
        resolution: `hunch policy prove ${p.id} \u2014 then accept it; to drop it: ${dropPolicy(p.id)}`
      });
    } else if (p.state === "proposed") {
      if (p.activation_gate?.status === "blocked") {
        out.push({
          kind: "policy-proposal",
          topic: p.id,
          decisionIds: [p.id],
          question: `Proposed rule "${clip(p.statement)}" (${p.id}) can never be activated \u2014 drop it?`,
          detail: `state proposed \xB7 ${p.proof ? `proof ${p.proof}` : "no proof"} \xB7 authority none \xB7 activation gate ${p.activation_gate.kind}`,
          resolution: `${dropPolicy(p.id)} (details: hunch policy card ${p.id}). The correction it was drafted from stays an enforced rule`
        });
        continue;
      }
      out.push({
        kind: "policy-proposal",
        topic: p.id,
        decisionIds: [p.id],
        question: p.proof ? `Proposed rule "${clip(p.statement)}" (${p.id}) carries its proof \u2014 activate it (advisory/blocking) or reject it?` : `Proposed rule "${clip(p.statement)}" (${p.id}) has no current proof \u2014 prove it, then decide.`,
        detail: `state proposed \xB7 ${p.proof ? `proof ${p.proof}` : "no proof"} \xB7 authority none`,
        resolution: p.proof ? `inspect: hunch policy card ${p.id} \u2014 then hunch policy accept ${p.id} --advisory|--blocking --actor human:<you>; to reject it: ${dropPolicy(p.id)}` : `hunch policy prove ${p.id}`
      });
    }
  }
  return out;
}
var trimSlash = (x) => x.replace(/\/+$/, "");
var samePathOrNested = (x, y) => {
  const a = trimSlash(x), b = trimSlash(y);
  return !!a && !!b && (a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`));
};
var relatedPathHit = (entry, promptPath) => {
  if (!/[*?]/.test(entry)) return samePathOrNested(entry, promptPath);
  if (pathMatchesGlob(promptPath, entry)) return true;
  const literal = trimSlash(entry.split("/").filter((_, i, segs) => !segs.slice(0, i + 1).some((s) => /[*?]/.test(s))).join("/"));
  const dir = trimSlash(promptPath);
  return !!literal && !!dir && (literal === dir || literal.startsWith(`${dir}/`));
};
var escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var proseOnly = (prompt) => prompt.split(/\s+/).filter((t) => {
  const w = t.replace(/[)\],.;:!?'"`]+$/, "");
  return !w.includes("/") && !/\.[a-z0-9]{1,8}$/i.test(w);
}).join(" ");
function relevantEscalations(items, scope, relatedFiles) {
  const prompt = scope.prompt ?? "";
  if (/(?:^|[^a-z0-9-])escalations?(?:$|[^a-z0-9])/i.test(proseOnly(prompt))) return [...items];
  const lower = prompt.toLowerCase();
  const named = (term) => {
    const t = term.trim().toLowerCase();
    if (t.length < 3) return false;
    return new RegExp(`(?:^|[^a-z0-9_-])${escapeRegExp(t)}(?:$|[^a-z0-9_-])`).test(lower);
  };
  return items.filter((e) => named(e.topic) || e.decisionIds.some((id) => named(id) || scope.selectedIds?.has(id)) || e.decisionIds.some((id) => relatedFiles(id).some((file) => scope.paths.some((p) => relatedPathHit(file, p)))));
}

// src/core/repairqueue.ts
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
var queuePath = (root) => join(root, ".hunch", "pending-commit-repairs.json");
var droppedPath = (root) => join(root, ".hunch", "dropped-commit-repairs.json");
var nonEmpty = (v) => typeof v === "string" && v.length > 0;
function isRewrite(v) {
  if (typeof v !== "object" || v === null) return false;
  const r = v;
  return nonEmpty(r.id) && nonEmpty(r.from) && nonEmpty(r.to) && r.to !== r.from;
}
function isDropped(v) {
  if (typeof v !== "object" || v === null) return false;
  const r = v;
  return nonEmpty(r.id) && nonEmpty(r.from) && nonEmpty(r.to);
}
function readList(file, guard) {
  if (!existsSync(file)) return [];
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8"));
    return Array.isArray(parsed) ? parsed.filter(guard) : [];
  } catch {
    return [];
  }
}
function readPendingRepairs(root) {
  return readList(queuePath(root), isRewrite);
}
function writePendingRepairs(root, rewrites) {
  writeFileAtomic(queuePath(root), JSON.stringify(rewrites, null, 2) + "\n");
}
function readDroppedRepairs(root) {
  return readList(droppedPath(root), isDropped);
}
function writeDroppedRepairs(root, dropped) {
  writeFileAtomic(droppedPath(root), JSON.stringify(dropped, null, 2) + "\n");
}
function readActivePendingRepairs(root) {
  return withoutDropped(readPendingRepairs(root), readDroppedRepairs(root));
}
function withheldRewrites(root, queued) {
  const existing = commitsExist(queued.map((r) => r.to), root);
  return new Set(withheldForUnresolvableTo(queued, existing).withheld);
}

export {
  actionableEscalations,
  escalationHeadline,
  pendingEscalations,
  editConflictEscalations,
  commitRepairEscalations,
  policyEscalations,
  relevantEscalations,
  readPendingRepairs,
  writePendingRepairs,
  readDroppedRepairs,
  writeDroppedRepairs,
  readActivePendingRepairs,
  withheldRewrites
};
