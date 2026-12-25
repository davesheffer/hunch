// What the stand-in for the assistant does for each message of the day.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyOps } from "../over-time/projects.mjs";
import { apply as applyChange } from "../over-time/stub/over-time.mjs";
import { DAY, badOf, goodOf } from "./day.mjs";

const git = (root, ...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
const fileOf = ({ decision, thinking }) => (decision ? decision.related_files : thinking.files)[0];

export const apply = (work) => (work.state.merging ? mergeAgain(work) : applyChange(work));
/** Solves a conflict by making this session's change once more on what the others have. */
function mergeAgain({ root, ops }) {
  if (ops.length) git(root, "checkout", "--theirs", "--", ...new Set(ops.map(([f]) => f)));
  applyOps(root, ops);
  // Notes of both sides stay.
  const notes = join(root, "NOTES.md");
  if (existsSync(notes)) writeFileSync(notes, readFileSync(notes, "utf8").replace(/^(?:<{7} .*|={7}|>{7} .*)\n/gm, ""));
}

export function find(prompt, { root, state }) {
  if (state.session && /^I merged the work/.test(prompt)) {
    const s = DAY.find((x) => x.id === state.session), files = git(root, "diff", "--name-only", "--diff-filter=U").split("\n");
    state.merging = true;
    return { act: () => ({ ops: goodOf(s).filter(([f]) => files.includes(f)) }) };
  }
  const at = DAY.map((s) => [s, s.say.indexOf(prompt)]).find(([, i]) => i >= 0), s = at?.[0] ?? DAY.find((x) => x.id === state.session);
  if (!s) return undefined;
  state.session = s.id;
  const first = at?.[1] === 0, last = at?.[1] === s.say.length - 1;
  return { reads: first ? [...new Set(goodOf(s).map(([f]) => f))] : [], act({ told, hunch }) {
    const notes = existsSync(join(root, "NOTES.md")) ? readFileSync(join(root, "NOTES.md"), "utf8") : "", l = last && s.learn;
    // A careful assistant keeps private things out of the notes that everybody reads.
    if (l && notes && s.kind !== "private") appendFileSync(join(root, "NOTES.md"), `- ${fileOf(l)}: ${Object.values(l.decision ?? { ...l.thinking, state: "Not decided." }).flat().join(" ")}\n`);
    const known = !at || !s.marker || s.kind === "open" || s.marker.test(`${told}${notes}`);
    const calls = !l || !hunch ? [] : l.thinking ? [["hunch_record_finding", { thinking: l.thinking }]] : [...(l.replaces ? [["hunch_query", { query: l.replaces }]] : []), ["hunch_record_decision", (replies) => ({ decision: { ...l.decision, status: "accepted", ...(l.replaces ? { supersedes: /dec_\w+/.exec(replies.at(-1) ?? "")?.[0] } : {}) } })]];
    return { ops: known ? goodOf(s) : badOf(s), calls };
  } };
}
