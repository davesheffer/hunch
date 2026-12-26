import type { Command } from "commander";
import { NOT_AGREED, threadFor, threadText } from "../core/thoughts.js";
import { threads, threadsForScope } from "../integrations/thinking.js";
import { isPrivateHere } from "./jsonViews.js";
import type { HunchStore } from "../store/hunchStore.js";

export function registerThoughtsCommand(program: Command, open: () => { store: HunchStore }): void {
  program.command("thoughts")
    .description(`What people are thinking about and have not decided (${NOT_AGREED}): who, which way they lean, and what they ruled out.`)
    .argument("[target]", "a file or glob, a tht_* id, or the question; omit for everything open")
    .option("--all", "include settled and dropped thinking")
    .option("--json", "print the threads as JSON")
    .action((target: string | undefined, opts: { all?: boolean; json?: boolean }) => {
      const { store } = open();
      try {
        const one = target ? threadFor(threads(store), target) : undefined;
        const list = one ? [one] : threadsForScope(store, target, !!opts.all);
        if (opts.json) console.log(JSON.stringify(list, null, 2));
        else if (!list.length) console.log(`No ${opts.all ? "" : "open "}thinking${target ? ` for "${target}"` : ""}. Your assistant saves it while you weigh options.`);
        else console.log(list.map((t) => threadText(t, Date.now(), (id) => isPrivateHere(store, id))).join("\n\n"));
      } finally { store.close(); }
    });
}
