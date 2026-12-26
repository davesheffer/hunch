import type { Command } from "commander";

/** All a person needs from day to day, in the order they meet it. `hunch --help` lists these; every
 *  other command works like any other: `hunch help --all` lists it, `hunch help <command>` explains it. */
export const EVERYDAY: Readonly<Record<string, string>> = {
  init: "Set Hunch up in this project.",
  sync: "Put memory, documents and team in order, and say what needs you.",
  why: "Why a file is the way it is.",
  signoff: "Go through what waits for your yes, one at a time.",
  update: "Update Hunch.",
};

/** Call once every command is registered. `args` is the command line after `hunch`. */
export function shortenHelp(program: Command, args: readonly string[]): void {
  if (!["help", "--help", "-h"].includes(args[0] ?? "") || args.includes("--all")) return;
  // Commander reads this field when it prints the list; its public option exists only at creation.
  for (const command of program.commands) if (!(command.name() in EVERYDAY)) (command as Command & { _hidden?: boolean })._hidden = true;
  if (args.length > 1) return;
  const order = Object.keys(EVERYDAY), at = (c: Command): number => (order.indexOf(c.name()) + 1) || order.length + 1;
  for (const command of program.commands) if (EVERYDAY[command.name()]) command.summary(EVERYDAY[command.name()]!);
  (program.commands as Command[]).sort((a, b) => at(a) - at(b));
  program.addHelpText("after", "\n`hunch` alone shows what it remembers, what it did this week and what needs you.\nEverything else you can ask your assistant. `hunch help --all` lists every command.");
}
