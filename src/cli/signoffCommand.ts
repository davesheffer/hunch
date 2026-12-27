/** `hunch signoff`: the same sign-off session as in chat, for a person at a terminal. The
 *  answers are read from the terminal itself, so without one it only lists and shows. */
import type { Command } from "commander";
import { createInterface } from "node:readline/promises";
import { findRoot } from "../core/paths.js";
import { isNeeded, parseAnswer, type SignoffItem } from "../core/signoff.js";
import { isPrivateRecord, openSignoff, pendingSignoffs, settleSignoff, undoSignoff } from "../integrations/signoffSession.js";
import { openTeamStore } from "./teamStore.js";
import { approverEntry, mayApprove } from "../core/approvers.js";
import { readApprovers, writeApprovers } from "../core/config.js";
import { hunchPaths } from "../core/paths.js";
import { EXIT_PERSON_REQUIRED, requirePerson } from "../core/personGate.js";
import { gitUserEmail } from "../extractors/git.js";
import { signerHere } from "../integrations/approval.js";

/** Show, set or end the list of who may sign. The first list is any person's to make; from then
 *  on it belongs to those on it. */
async function approversCommand(root: string, asked: string | null): Promise<void> {
  const paths = hunchPaths(root), now = readApprovers(paths);
  const stop = (why: string, code = 1): void => { console.error(`error: ${why}`); process.exitCode = code; };
  if (asked === null) {
    if (now?.problem) console.log(`⚠ ${now.problem}`);
    if (!now) console.log("Everybody can sign. To say who may: hunch signoff --approvers dana@example.com,lior@example.com");
    else if (now.list.length) console.log(`Only these sign for this project:\n${now.list.map((e) => `  ${e}`).join("\n")}`);
    return;
  }
  const end = asked.trim().toLowerCase() === "none";
  const given = asked.split(",").map((e) => e.trim()).filter(Boolean), list = [...new Set(given.map(approverEntry).filter((e) => e !== null))];
  const bad = given.filter((e) => !approverEntry(e));
  if (!end && (bad.length || !list.length)) return stop(`${bad.length ? bad.join(", ") : "that"} is no e-mail address. Use what \`git config user.email\` says for each person, or *@company.com for everyone there; \`none\` lets everybody sign`);
  const here = signerHere(root);
  if (now && !now.list.length) return stop(`${now.problem}. Mend it in the file itself, or take the file back from git`);
  if (!here.may) return stop(`${here.why}; only they can change the list`, EXIT_PERSON_REQUIRED);
  if (end && !now) return void console.log("Everybody can sign already.");
  const person = await requirePerson("say who may sign", "approvers");
  if (!person.ok) return stop(person.message, EXIT_PERSON_REQUIRED);
  writeApprovers(paths, end ? null : list);
  console.log(end ? "✓ Everybody can sign again." : `✓ Only these sign for this project from now on:\n${list.map((e) => `  ${e}`).join("\n")}`);
  if (!end && !mayApprove({ list }, gitUserEmail(root))) console.log("  You are not on it: from now on they sign, and only they can change it.");
  console.log("  Commit .hunch/config.json, and it holds for everybody.");
}

export function registerSignoffCommand(program: Command): void {
  program.command("signoff [id]")
    .description("Go through what waits for your signature, one at a time.")
    .option("--list", "only list what is waiting")
    .option("--all", "include decisions and reminders, which work the same whether or not you sign them")
    .option("--json", "with --list: print { needed, optional } as JSON")
    .option("--approvers [list]", "who may sign in this project: show it, set it (a@x.com,b@y.com or *@x.com), or `none` for everybody")
    .action(async (id: string | undefined, opts: { list?: boolean; all?: boolean; json?: boolean; approvers?: string | true }) => {
      const root = findRoot();
      if (opts.approvers !== undefined) return approversCommand(root, opts.approvers === true ? null : opts.approvers);
      const { store } = openTeamStore(root);
      try {
        const { needed, optional, title, elsewhere } = pendingSignoffs(store);
        const others = (): void => { if (elsewhere) console.log(`${elsewhere.items.length} ${elsewhere.items.length === 1 ? "waits" : "wait"} for ${elsewhere.who}.`); };
        if (opts.json) {
          const view = (i: SignoffItem) => ({ id: i.record.id, kind: i.kind, reason: i.reason, title: title(i) });
          console.log(JSON.stringify({ needed: needed.map(view), optional: optional.map(view), ...(elsewhere ? { elsewhere: { who: elsewhere.who, records: elsewhere.items.map(view) } } : {}) }, null, 2));
          return;
        }
        const tty = process.stdin.isTTY === true && process.stdout.isTTY === true;
        if (id && !tty) {
          const item = [...needed, ...optional].find((i) => i.record.id === id);
          const theirs = !item && elsewhere?.items.some((i) => i.record.id === id);
          if (theirs) { console.error(`error: ${id} waits for ${elsewhere!.who}.`); process.exitCode = 1; return; }
          if (!item) { console.error(`error: ${id} is not waiting for a sign-off. \`hunch signoff --list\` shows what is.`); process.exitCode = 1; return; }
          console.log(`${id}  ${title(item)}\nAnswers are read from a terminal or from the user's own chat message, so nothing was asked here.`);
          return;
        }
        if (opts.list || !tty) {
          const shown = opts.all ? [...needed, ...optional] : needed;
          console.log(needed.length ? `${needed.length} waiting for you:` : "Nothing needs your sign-off.");
          for (const i of shown) console.log(`  ${i.record.id}  ${isPrivateRecord(store, i.record.id) ? "(private) " : ""}${title(i)}${isNeeded(i) ? "" : "  (optional)"}`);
          if (optional.length && !opts.all) console.log(`${optional.length} other record(s) only inform or remind; signing them is optional (--all).`);
          others();
          if (!tty && !opts.list) console.log("Answers are read from a terminal or from the user's own chat message, so nothing was asked here.");
          return;
        }
        const rl = createInterface({ input: process.stdin, output: process.stdout });
        const skip: string[] = [];
        try {
          for (;;) {
            const asked = openSignoff(store, root, id ? { id } : { skip, optional: opts.all });
            if (!asked.ok) { console.error(`error: ${asked.reason}`); process.exitCode = 1; return; }
            if (!asked.value) { console.log(skip.length ? "That's all of them." : "Nothing needs your sign-off."); others(); return; }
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
