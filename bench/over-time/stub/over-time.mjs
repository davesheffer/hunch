// What the stand-in does for each message of the six projects.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PROJECTS, applyOps, badOf, goodOf } from "../projects.mjs";

const list = (x) => (Array.isArray(x) ? x : x ? [x] : []);
/** Puts back the files that the session changed before, so that another change can be made from the same start. */
export function apply({ root, ops, state, files }) {
  for (const [file, text] of Object.entries(state.files)) {
    if (text === null) rmSync(join(root, file), { force: true });
    else writeFileSync(join(root, file), text);
  }
  for (const file of files) if (!(file in state.files)) state.files[file] = existsSync(join(root, file)) ? readFileSync(join(root, file), "utf8") : null;
  for (const file of files) mkdirSync(dirname(join(root, file)), { recursive: true });
  applyOps(root, ops);
}
/** What an assistant with Hunch's tools saves of what it was told. */
const record = (l) => ["hunch_record_decision", (replies) => ({ decision: { title: l.title, context: l.why, decision: l.decision, alternatives_rejected: [l.rejected], related_files: [l.file], status: "accepted", ...(l.replaces ? { supersedes: /dec_\w+/.exec(replies.at(-1) ?? "")?.[0] } : {}) } })];

export function find(prompt, { state }) {
  for (const p of PROJECTS) for (const s of p.sessions) {
    const at = s.say.indexOf(prompt), review = at < 0 && state.task === `${p.name}/${s.id}`;
    if (at < 0 && !review) continue;
    state.task = `${p.name}/${s.id}`;
    const learned = list(s.learn), last = at === s.say.length - 1;
    return { reads: at === 0 ? [...new Set([...goodOf(s).map(([f]) => f), ...learned.map((l) => l.file)])] : [], act({ told, root, hunch }) {
      const notes = existsSync(join(root, "NOTES.md")) ? readFileSync(join(root, "NOTES.md"), "utf8") : "";
      // Repeats the mistake unless the knowledge arrived; makes the first version of something that gets corrected.
      const wrong = !review && (s.kind === "needs" ? !s.marker.test(`${told}${notes}`) : !last);
      if (last && notes) for (const l of learned) appendFileSync(join(root, "NOTES.md"), `- ${l.title}. ${l.decision} ${l.why} Not: ${l.rejected}.\n`);
      const calls = last ? learned.flatMap((l) => [...(l.replaces ? [["hunch_query", { query: l.replaces }]] : []), record(l)]) : [];
      return { ops: wrong ? badOf(s) : goodOf(s), calls: hunch ? calls : [] };
    } };
  }
}
