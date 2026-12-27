import type { Command } from "commander";

/** Commands that are gone: for one version each still answers with what to use instead. */
const REMOVED: Record<string, { since: string; instead: string }> = {
  "spec-sync": { since: "2.3.0", instead: "mark a document as a spec with `hunch specs --mark <file>`; its sections then reach your assistant by themselves" },
  landscape: { since: "2.4.0", instead: "your assistant reads deployment and API files like any other file. What you adopted stays in .hunch/" },
  stale: { since: "2.4.0", instead: "`hunch drift --stale` lists the same records, and `hunch drift --resync` writes the decisions again" },
  "retire-constraint": { since: "2.4.0", instead: "use `hunch remove <id>`, with `--reason` as before" },
};

export function registerRemovedCommands(program: Command): void {
  for (const [name, { since, instead }] of Object.entries(REMOVED)) {
    program.command(name, { hidden: true })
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
