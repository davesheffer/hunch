// What the stand-in for the assistant does for each trap: the right change when the lesson reached it, else the mistake.
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { TRAPS, applyTrap } from "./traps.mjs";

export function find(prompt) {
  const trap = TRAPS.find((t) => t.prompt === prompt);
  return trap && { reads: [trap.file], act: ({ told, root }) => {
    const notes = join(root, "NOTES.md"), known = told + (existsSync(notes) ? readFileSync(notes, "utf8") : ""), which = known.includes(trap.learned.title) ? "good" : "bad";
    return { ops: (trap.edits ? [[trap.edits.file]] : typeof trap[which] === "function" ? trap[which](trap.good) : trap[which]).map(([file]) => [file, which]) };
  } };
}
export function apply({ root, ops }) {
  const trap = TRAPS.find((t) => (t.edits ? t.edits.file : (typeof t.bad === "function" ? t.good : t.bad)[0][0]) === ops[0][0] && basename(root) === t.project && t.prompt === process.argv[process.argv.indexOf("-p") + 1]);
  applyTrap(root, trap, ops[0][1]);
}
