import type { Command } from "commander";

/** Commands that are gone: for this one version each still answers with what to use instead. A
 *  subcommand is written with its parent (`constitution g2`). */
const REMOVED: Record<string, string> = {
  ui: "use `hunch query`, `hunch why` and `hunch review`, or the VS Code extension",
  "spec-sync": "mark a document as a spec with `hunch specs --mark <file>`; its sections then reach your assistant by themselves",
  shortlist: "use `hunch context` and `hunch impact` to see what a change touches",
  "evidence-map": "use `hunch verify` to run and record checks",
  experiment: "nothing takes its place; the records you have stay on disk untouched",
  "constitution g2": "use `hunch policy list`, `hunch policy card` and `hunch policy shadow` to review policies",
  "constitution g3": "use `hunch policy list`, `hunch policy card` and `hunch policy shadow` to review policies",
  "constitution scorecard": "nothing takes its place; it was for Hunch's own development",
  "constitution ingest": "use `hunch constitution bootstrap` to look for policy drafts",
  "constitution delta": "use `hunch constitution bootstrap --history` to look for policy drafts in past fixes",
  "policy upgrade-correction": "a correction is a rule from the moment it is recorded; for a policy, use `hunch policy compile <decision-id>`",
};

const SINCE: Record<string, string> = {
  "spec-sync": "2.3.0",
  experiment: "2.4.0",
  "constitution g2": "2.4.0",
  "constitution g3": "2.4.0",
  "constitution scorecard": "2.4.0",
  "constitution ingest": "2.4.0",
  "constitution delta": "2.4.0",
  "policy upgrade-correction": "2.4.0",
};

/** `parent` is the command the removed ones sat under: the program itself, or `constitution`. */
export function registerRemovedCommands(command: Command, parent = ""): void {
  for (const [name, instead] of Object.entries(REMOVED)) {
    const words = name.split(" ");
    if (words.slice(0, -1).join(" ") !== parent) continue;
    command.command(words.at(-1)!, { hidden: true })
      .description("No longer part of Hunch. It says what to use instead.")
      .helpOption(false)
      .allowUnknownOption()
      .allowExcessArguments()
      .action(() => {
        console.error(`\`hunch ${name}\` was removed in ${SINCE[name] ?? "2.2.0"}: ${instead}.`);
        process.exitCode = 1;
      });
  }
}
