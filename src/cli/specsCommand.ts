/** `hunch specs`: which documents Hunch treats as specs, which read like one, and marking them. */
import type { Command } from "commander";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "../core/io.js";
import { docLeftOut } from "../core/docscan.js";
import { markSpec, silencedBy } from "../core/livingDocs.js";
import { findRoot } from "../core/paths.js";
import { docAge, gitTrackedPaths } from "../extractors/git.js";
import { readDocs, readSpecs } from "../integrations/docEcho.js";

export function registerSpecsCommand(program: Command): void {
  program.command("specs")
    .description("Your specs: the documents whose sections reach your assistant when it opens the code they name.")
    .option("--mark <files...>", "mark these documents as specs (adds `hunch: spec` to their front matter)")
    .option("--json", "machine-readable output")
    .action((opts: { mark?: string[]; json?: boolean }) => {
      const root = findRoot();
      if (opts.mark) return mark(root, opts.mark);
      const { passages, specs: marked, likely } = readSpecs(root);
      const specs = marked.map((doc) => {
        const files = [...passages].filter(([, all]) => all.some((p) => p.rel === doc)).map(([file]) => file);
        const age = docAge(doc, files, root);
        return { doc, files: files.length, written: age?.date ?? null, codeChangedSince: age?.since ?? 0 };
      });
      const silent = readDocs(root).flatMap(({ rel, text }) => { const status = silencedBy(text); return status ? [{ doc: rel, status }] : []; });
      if (opts.json) return console.log(JSON.stringify({ specs, likely, ...(silent.length ? { silent } : {}) }, null, 2));
      if (specs.length) console.log(`Specs:\n${specs.map(line).join("\n")}`);
      else console.log("No document is marked as a spec.");
      if (silent.length) console.log(`\nMarked, but silent because of their own status:\n${silent.map((s) => `  ${s.doc}  (status: ${s.status})`).join("\n")}`);
      if (likely.length) console.log(`\nThese read like specs:\n${likely.map((s) => `  ${s}`).join("\n")}\nMark the ones that still hold: hunch specs --mark <files...>`);
    });
}

const count = (n: number, thing: string): string => `${n} ${thing}${n === 1 ? "" : "s"}`;
const line = (s: { doc: string; files: number; written: string | null; codeChangedSince: number }): string =>
  `  ${s.doc}  (names ${count(s.files, "code file")}; ${s.written ? `last edited ${s.written}` : "not committed yet"}${s.codeChangedSince ? `, that code changed in ${count(s.codeChangedSince, "commit")} since` : ""})`;

function unread(root: string, rel: string): string {
  if (!existsSync(join(root, rel))) return "no markdown document of this repository";
  const why = docLeftOut(rel);
  if (why === "not markdown") return "only .md and .mdx files can be specs";
  return why ? `Hunch doesn't read it: it is ${why}` : "Git ignores it";
}

function mark(root: string, files: readonly string[]): void {
  const known = new Map(readDocs(root).map((d) => [d.rel, d.text]));
  for (const given of files) {
    const rel = given.replace(/\\/g, "/").replace(/^\.\//, "");
    const problem = !known.has(rel) ? unread(root, rel) : !gitTrackedPaths(root, [rel]).length ? "not in Git yet: `git add` it first" : null;
    const text = problem ? null : markSpec(readFileSync(join(root, rel), "utf8"));
    if (problem || text === null) {
      console.error(`✗ ${rel}: ${problem ?? "its front matter can't be read, so it was left alone"}`);
      process.exitCode = 1;
    } else {
      const status = silencedBy(text), silent = status ? `, but it says "status: ${status}", so it stays silent until that line changes` : "";
      if (text !== known.get(rel)) writeFileAtomic(join(root, rel), text);
      console.log(text === known.get(rel) ? `· ${rel}: already marked${silent}` : `✓ ${rel}${silent}`);
    }
  }
}
