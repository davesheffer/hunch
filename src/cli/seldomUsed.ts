import type { Command } from "commander";

/** Commands that git, CI or a printed message runs, and seldom a person. They work like any
 *  other and `hunch help <command>` explains them; only the `hunch --help` list leaves them out. */
export const SELDOM_USED: readonly string[] = [
  "prove", "change-id", "repair-ref", "auto-review", "adopt-drafts", "eval", "embed", "served", "footprint",
  "grounding", "merge-driver", "merge-driver-grounding", "fold-held", "repair-provenance", "reconcile-topics",
  "repair", "revert-move", "compact", "migrate", "capture-comments", "fragile", "timeline",
];

/** Call once every command is registered. `args` is the command line after `hunch`. */
export function shortenHelp(program: Command, args: readonly string[]): void {
  if (["help", "--help", "-h"].includes(args[0] ?? "") && args.includes("--all")) return;
  // Commander reads this field when it prints the list; its public option exists only at creation.
  for (const command of program.commands) if (SELDOM_USED.includes(command.name())) (command as Command & { _hidden?: boolean })._hidden = true;
  program.addHelpText("after", "\n`hunch help --all` lists the seldom-used commands too.");
}
