import type { Command } from "commander";

/** Commands that are gone: for one version each still answers with what to use instead. A
 *  subcommand is written with its parent (`constitution g2`). */
const REMOVED: Record<string, { since: string; instead: string }> = {
  "spec-sync": { since: "2.3.0", instead: "mark a document as a spec with `hunch specs --mark <file>`; its sections then reach your assistant by themselves" },
  landscape: { since: "2.4.0", instead: "your assistant reads deployment and API files like any other file. What you adopted stays in .hunch/" },
  stale: { since: "2.4.0", instead: "`hunch drift --stale` lists the same records, and `hunch drift --resync` writes the decisions again" },
  "retire-constraint": { since: "2.4.0", instead: "use `hunch remove <id>`, with `--reason` as before" },
  experiment: { since: "2.4.0", instead: "nothing takes its place; the records you have stay on disk untouched" },
  "constitution g2": { since: "2.4.0", instead: "use `hunch policy list`, `hunch policy card` and `hunch policy shadow` to review policies" },
  "constitution g3": { since: "2.4.0", instead: "use `hunch policy list`, `hunch policy card` and `hunch policy shadow` to review policies" },
  "constitution scorecard": { since: "2.4.0", instead: "nothing takes its place; it was for Hunch's own development" },
  "constitution ingest": { since: "2.4.0", instead: "use `hunch constitution bootstrap` to look for policy drafts" },
  "constitution delta": { since: "2.4.0", instead: "use `hunch constitution bootstrap --history` to look for policy drafts in past fixes" },
  "policy upgrade-correction": { since: "2.4.0", instead: "a correction is a rule from the moment it is recorded; for a policy, use `hunch policy compile <decision-id>`" },
};

/** `parent` is the command the removed ones sat under: the program itself, or `constitution`. */
export function registerRemovedCommands(command: Command, parent = ""): void {
  for (const [name, { since, instead }] of Object.entries(REMOVED)) {
    const words = name.split(" ");
    if (words.slice(0, -1).join(" ") !== parent) continue;
    command.command(words.at(-1)!, { hidden: true })
      .description("No longer part of Hunch. It says what to use instead.")
      .helpOption(false)
      .allowUnknownOption()
      .allowExcessArguments()
      .action(() => {
        console.error(`\`hunch ${name}\` was removed in ${since}: ${instead}.`);
        process.exitCode = 1;
      });
  }
}
