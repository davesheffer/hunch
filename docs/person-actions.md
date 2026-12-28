# Which actions need a person

An assistant may suggest, write drafts and object. A few things only you can do. This page lists them, and says how Hunch knows it is you.

## The list

| What | Command |
| --- | --- |
| Sign a record, or take the signature back | `hunch review --confirm <id>`, `--confirm-file <file>`, `--unconfirm <id>` |
| Accept or drop a draft decision | `hunch review --accept <id>`, `--accept-verified`, `--reject <id>`, `hunch restore <id>` when it brings the draft back as accepted |
| Accept every waiting draft at once, as advice | `hunch adopt-drafts` |
| Make accepted decisions that nobody confirmed drafts again | `hunch adopt-drafts --undo` |
| Set up a memory outside the project without saying where | `hunch private` or `hunch shared` with no folder or option |
| Remove a worktree that has ignored files of yours, or changes of Hunch's to committed files | `hunch worktree remove <path>` |
| Delete records that were saved from a removed worktree | `hunch worktree records --forget <id>` |
| Let Hunch accept or drop drafts for you | `hunch auto-review --apply` |
| Settle imported decision documents and doubles | `hunch review --approve-import`, `--decline-import`, `--reject-duplicates` |
| Change, remove or bring back a rule | `hunch edit`, `hunch link`, `hunch remove`, `hunch restore`, `hunch replace` |
| Record a rule, or a structure check, that exists already | `hunch record-constraint`, `hunch conform --add` |
| End an objection to a rule | `hunch challenge clear <id>` |
| Accept, change or drop rules taken from documents | `hunch derive-rules --accept`, `--accept-changes`, `--drop` |
| Switch a policy on, weaken it, end it, or link an exception | `hunch policy accept`, `demote`, `withdraw`, `retire`, `exception` |
| Lock, unlock or approve a design file | `hunch lock`, `hunch unlock`, `hunch hld-approve` |
| Say who in the team may sign | `hunch signoff --approvers <list>` |
| Stop working privately, or share a private record | `hunch work shared`, `hunch work share <id>` |

In a project that [says who may sign](features/sign-off.md#who-may-sign), these commands also check that you are on its list, except for records only you have.

What an assistant writes without you is a draft. It can be read and it can warn. It never blocks.

Open to assistants: saving decisions, findings and draft rules, objecting to a rule with `hunch challenge`, adding a missing English line to a rule (`hunch edit <id> --english`), and switching to private work.

When an assistant or a script runs one of these commands, nothing changes. The command says why and ends with exit code 4 (the design commands with 1):

```console
$ hunch review --confirm con_0442e056c6
error: Only a person can approve a draft or countersign a record. Run this in your own terminal …
```

## Three ways to show it is you

1. **Type the id.** Run the command in your own terminal. Hunch shows the record and asks you to type its id.
2. **A token.** For your own shell, if typing ids is too much. See [Sign-off](features/sign-off.md#why-your-assistant-cant-do-it). `hunch person-token init --rotate` replaces it, and the old one stops working.
3. **Answer in chat.** For [sign-off](features/sign-off.md) only: rules and decisions, one at a time or several as a plan.

## Several records at once

Ask for more than one thing, for example "retire the old payment decisions but keep the one about refunds". You get a numbered plan. Nothing is written until you answer:

| You say | What happens |
| --- | --- |
| `apply` | Every step is carried out |
| `apply except con_x and dec_y` | Those two stay as they are |
| `change: <what should be different>` | Nothing is written. You get a new plan |
| `discard` | The plan is dropped |

`undo sign-off` takes the whole plan back.

## In everyday words

For decisions, and for rules that only remind, you don't need the exact words. Right after the question you can type or dictate, in English or Hebrew:

- `yes`, `keep both`, `keep the first, drop the second`, `drop rule 2 and keep the rest`
- `כן`, `תשאיר את הראשון ותמחק את השני`, `תשאיר הכל חוץ מהשני`

"Keep" applies and "drop" discards. A step you don't name stays as it is. If Hunch doesn't understand every word, it records nothing: `keep both?`, `yes I think so` and `keep the first if CI passes` are not answers.

A rule that blocks, or stops blocking, needs one more step. Choose from the menu, or type exactly `apply`.

## Exact words

These always work. The id may come first or last.

- `apply`, `apply con_x`, `apply as warning`, `apply as blocking`
- `discard`, `discard: we dropped that service`
- `archive`, `archive con_x`
- `change con_x <what to change>`
- `undo sign-off`

## What counts as your answer

- A message you typed in the chat, right after the question. In assistants other than Claude Code, name the record too: `apply con_x`.
- A choice in the menu, or in a form your assistant shows.
- An answer to `hunch signoff` in a terminal.

These don't count: anything the assistant writes, text in quotes, code or a pasted block, and a message from another agent. An answer is refused when the question is older than 12 hours, or when the record changed after you were asked.

## Limits

- This keeps an assistant from signing by mistake or in passing. It doesn't stop a hostile program that runs under your user account.
- In chat, your assistant tells you what the record says, and can get it wrong. After your answer Hunch shows what was saved. Read that line.
- Don't schedule a message that is only `apply`. Hunch can't tell it from your typing.
