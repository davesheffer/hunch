import type { Command } from "commander";

/** Commands that are gone: for this one version each still answers with what to use instead. */
const REMOVED: Record<string, string> = {
  ui: "use `hunch query`, `hunch why` and `hunch review`, or the VS Code extension",
  "spec-sync": "mark a document as a spec with `hunch specs --mark <file>`; its sections then reach your assistant by themselves",
  shortlist: "use `hunch context` and `hunch impact` to see what a change touches",
  "evidence-map": "use `hunch verify` to run and record checks",
};

const SINCE: Record<string, string> = { "spec-sync": "2.3.0" };

export function registerRemovedCommands(program: Command): void {
  for (const [name, instead] of Object.entries(REMOVED)) {
    program.command(name, { hidden: true })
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
