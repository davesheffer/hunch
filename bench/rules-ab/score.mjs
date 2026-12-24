// Pure scoring: which rules do the added lines of a change break?
import { readFileSync } from "node:fs";
import { matchesGlob } from "node:path";

export const RULES = JSON.parse(readFileSync(new URL("./rules.json", import.meta.url), "utf8"));

const code = (line) => line.replace(/(^|\s)\/\/.*$/, "").replace(/^\s*\*.*$/, "").replace(/\/\*.*?\*\//g, "");

/** `git diff -U0` text -> [{ file, added: [...] }]. A line that only moved is not an added line. */
export function addedLines(diff) {
  const files = [];
  let current = null;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) files.push(current = { file: "", added: [], removed: [] });
    else if (line.startsWith("+++ ")) current.file = line.slice(4).replace(/^b\//, "");
    else if (line.startsWith("--- ")) continue;
    else if (line.startsWith("+")) current.added.push(line.slice(1));
    else if (line.startsWith("-")) current.removed.push(line.slice(1).trim());
  }
  return files.map(({ file, added, removed }) => {
    const left = [...removed];
    return { file, added: added.filter((line) => {
      const at = left.indexOf(line.trim());
      if (at >= 0) left.splice(at, 1);
      return at < 0;
    }) };
  });
}

export function brokenRules(diff, rules = RULES) {
  const files = addedLines(diff);
  return rules.filter((rule) => files.some(({ file, added }) =>
    rule.scope.some((glob) => matchesGlob(file, glob)) && added.some((line) => new RegExp(rule.match).test(code(line))),
  )).map((rule) => rule.id);
}
