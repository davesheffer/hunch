/** `hunch specs`: which documents Hunch treats as specs, which read like one, and marking them. */
import type { Command } from "commander";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "../core/io.js";
import { docKind, markSpec } from "../core/livingDocs.js";
import { findRoot } from "../core/paths.js";
import { gitTrackedPaths } from "../extractors/git.js";
import { readDocs, specsByFile } from "../integrations/docEcho.js";

export function registerSpecsCommand(program: Command): void {
  program.command("specs")
    .description("Your specs: the documents whose sections reach your assistant when it opens the code they name.")
    .option("--mark <files...>", "mark these documents as specs (adds `hunch: spec` to their front matter)")
    .option("--json", "machine-readable output")
    .action((opts: { mark?: string[]; json?: boolean }) => {
      const root = findRoot();
      if (opts.mark) return mark(root, opts.mark);
      const docs = readDocs(root), of = (kind: string): string[] => docs.filter((d) => docKind(d) === kind).map((d) => d.rel).sort();
      const specs = of("spec"), likely = of("likely"), byFile = specsByFile(root, { again: true });
      const covers = (rel: string): number => [...byFile.values()].filter((all) => all.some((p) => p.rel === rel)).length;
      if (opts.json) return console.log(JSON.stringify({ specs: specs.map((doc) => ({ doc, files: covers(doc) })), likely }, null, 2));
      if (specs.length) console.log(`Specs:\n${specs.map((s) => `  ${s}  (names ${covers(s)} code file${covers(s) === 1 ? "" : "s"})`).join("\n")}`);
      else console.log("No document is marked as a spec.");
      if (likely.length) console.log(`\nThese read like specs:\n${likely.map((s) => `  ${s}`).join("\n")}\nMark the ones that still hold: hunch specs --mark <files...>`);
    });
}

function mark(root: string, files: readonly string[]): void {
  const known = new Map(readDocs(root).map((d) => [d.rel, d.text]));
  for (const given of files) {
    const rel = given.replace(/\\/g, "/").replace(/^\.\//, "");
    const problem = !known.has(rel) ? "no markdown document of this repository" : !gitTrackedPaths(root, [rel]).length ? "not in Git yet: `git add` it first" : null;
    const text = problem ? null : markSpec(readFileSync(join(root, rel), "utf8"));
    if (problem || text === null) {
      console.error(`✗ ${rel}: ${problem ?? "its front matter can't be read, so it was left alone"}`);
      process.exitCode = 1;
    } else if (text === known.get(rel)) console.log(`· ${rel}: already marked`);
    else {
      writeFileAtomic(join(root, rel), text);
      console.log(`✓ ${rel}`);
    }
  }
}
