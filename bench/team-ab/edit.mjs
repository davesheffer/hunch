import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function replaceIn(file, { from, to }) {
  const text = readFileSync(file, "utf8");
  if (!from.test(text)) throw new Error(`${file} has nothing that matches ${from}`);
  writeFileSync(file, text.replace(from, to));
}

/** Apply one of a case's prepared edits: text to append, a replacement, or both in two files. */
export function applyEdit(root, c, edit) {
  const file = join(root, c.file);
  if (typeof edit === "string") return writeFileSync(file, `${existsSync(file) ? readFileSync(file, "utf8") : ""}\n${edit}\n`);
  if (edit.also) replaceIn(join(root, edit.also.file), edit.also);
  if (edit.append) return applyEdit(root, c, edit.append);
  replaceIn(file, edit);
}
