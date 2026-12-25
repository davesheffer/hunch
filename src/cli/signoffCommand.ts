/** `hunch signoff`: the same sign-off session as in chat, for a person at a terminal. The
 *  answers are read from the terminal itself, so without one it only lists and shows. */
import type { Command } from "commander";
import { createInterface } from "node:readline/promises";
import { findRoot } from "../core/paths.js";
import { isNeeded, parseAnswer, type SignoffItem } from "../core/signoff.js";
import { openSignoff, pendingSignoffs, settleSignoff, undoSignoff } from "../integrations/signoffSession.js";
import { openTeamStore } from "./teamStore.js";

const title = (i: SignoffItem): string => (i.kind === "constraint" ? i.record.statement : i.record.title);

export function registerSignoffCommand(program: Command): void {
  program.command("signoff [id]")
    .description("Think through the rules and decisions waiting for you, one at a time: apply, discard, change or archive. In a chat, ask your assistant for a sign-off session instead.")
    .option("--list", "only list what is waiting")
    .option("--all", "include decisions and reminders, which work the same whether or not you sign them")
    .option("--json", "with --list: print { needed, optional } as JSON")
    .action(async (id: string | undefined, opts: { list?: boolean; all?: boolean; json?: boolean }) => {
      const root = findRoot();
      const { store } = openTeamStore(root);
      try {
        const { needed, optional } = pendingSignoffs(store);
        if (opts.json) {
          const view = (i: SignoffItem) => ({ id: i.record.id, kind: i.kind, reason: i.reason, title: title(i) });
          console.log(JSON.stringify({ needed: needed.map(view), optional: optional.map(view) }, null, 2));
          return;
        }
        const tty = process.stdin.isTTY === true && process.stdout.isTTY === true;
        if (id && !tty) {
          const item = [...needed, ...optional].find((i) => i.record.id === id);
          if (!item) { console.error(`error: ${id} is not waiting for a sign-off. \`hunch signoff --list\` shows what is.`); process.exitCode = 1; return; }
          console.log(`${id}  ${title(item)}\nAnswers are read from a terminal or from the user's own chat message, so nothing was asked here.`);
          return;
        }
        if (opts.list || !tty) {
          const shown = opts.all ? [...needed, ...optional] : needed;
          console.log(needed.length ? `${needed.length} waiting for you:` : "Nothing needs your sign-off.");
          for (const i of shown) console.log(`  ${i.record.id}  ${title(i)}${isNeeded(i) ? "" : "  (optional)"}`);
          if (optional.length && !opts.all) console.log(`${optional.length} other record(s) only inform or remind; signing them is optional (--all).`);
          if (!tty && !opts.list) console.log("Answers are read from a terminal or from the user's own chat message, so nothing was asked here.");
          return;
        }
        const rl = createInterface({ input: process.stdin, output: process.stdout });
        const skip: string[] = [];
        try {
          for (;;) {
            const asked = openSignoff(store, root, id ? { id } : { skip, optional: opts.all });
            if (!asked.ok) { console.error(`error: ${asked.reason}`); process.exitCode = 1; return; }
            if (!asked.value) { console.log(skip.length ? "That's all of them." : "Nothing needs your sign-off."); return; }
            const { item, brief } = asked.value;
            let { hash } = asked.value; // what is on this screen, and nothing newer, gets signed
            console.log(`\n${brief}\n`);
            for (;;) {
              const said = (await rl.question("apply, discard, change or archive? (skip, undo, quit) ")).trim();
              if (/^(q|quit|stop|exit)$/i.test(said)) return;
              if (/^skip$/i.test(said)) break;
              if (/^undo$/i.test(said)) { const u = undoSignoff(store, root); console.log(u.ok ? u.value.line : u.reason); continue; }
              const answer = parseAnswer(said);
              if (!answer || (answer.id && answer.id !== item.record.id)) { console.log("Type one of the four words. \"discard: why\" keeps your reason."); continue; }
              if (answer.verdict === "change") {
                const text = answer.note ?? (await rl.question("How should it read? ")).trim();
                if (!text) continue;
                const redraft = openSignoff(store, root, { id: item.record.id, revision: { text } });
                if (redraft.ok && redraft.value) hash = redraft.value.hash;
                console.log(redraft.ok && redraft.value ? `\n${redraft.value.brief}\n` : `error: ${redraft.ok ? "nothing to change" : redraft.reason}`);
                continue;
              }
              const done = settleSignoff(store, root, item.record.id, answer, hash);
              console.log(done.ok ? `${done.value.line}.${done.value.detail ?? ""}` : `not recorded: ${done.reason}`);
              break;
            }
            if (id) return;
            skip.push(item.record.id);
          }
        } finally { rl.close(); }
      } finally { store.close(); }
    });
}
