# Sign-off

Your assistant writes things down. You decide what counts. A sign-off is a short conversation in which you go through what was written and say what should happen with it.

## What needs you

A **blocking rule** needs your signature, because it can stop other people's work. Decisions, reminders and findings work without one. You may sign those too, if you want to stand behind them.

## In chat

Say "let's do a sign-off", or type `/signoff` in Claude Code. Hunch shows one record at a time:

```console
Sign-off con_0442e056c6 - a draft rule: it is only mentioned until you apply it
Says: Never use a date library, format dates with Intl
Why: two libraries disagreed about time zones
Covers: src/checkout.js
If applied: Hunch warns when these files are edited. It never stops the edit.
Asked for: blocking. A plain apply keeps it a reminder; say "apply as blocking" to let it block
```

Your assistant explains it in plain words, gives its honest view, and ends with the question:

```console
con_0442e056c6 (4477) - apply, discard, change or archive?
```

| Your answer | What happens |
| --- | --- |
| **apply** | The rule counts, as a reminder |
| **apply as blocking** | The rule may stop a change |
| **discard** | It is dropped |
| **change** | You say what should be different. Your assistant proposes a new wording and asks again |
| **archive** | It is put away and stays readable |

For records that can't block, short everyday words do, in English or Hebrew: "yes", "yes, but not the third", or "keep the first, drop the second". A blocking rule takes the words from the table, in English, and Hunch always asks once more. To take back the last answer, say "undo sign-off".

You don't have to wait for a session. Say "that rule about dates is out of date", and the same questions follow.

When a rule was recorded to replace an older one that nobody signed, the question names the older rule. Applying the new one ends the old one; discarding the new one leaves the old one as it was.

## Is it still right?

A decision can name the reason it rests on, with a date to look at it again. When that date has passed, or the reason is gone, the decision waits here too. It stays in force until you answer:

- **apply**, or "yes": it is still right. A dated reason gets a new date, as far ahead as last time.
- **archive**: it no longer applies.
- **change**: you say what should be different.

## In the terminal

```console
$ hunch signoff --list
1 waiting for you:
  con_0442e056c6  Never use a date library, format dates with Intl
1 other record(s) only inform or remind; signing them is optional (--all).
```

`hunch signoff` goes through them one by one. For a single record you know:

| Command | What it does |
| --- | --- |
| `hunch review --confirm <id>` | Sign it as it stands |
| `hunch review --confirm <id> --severity blocking` | Sign a rule and let it block |
| `hunch review --accept <id>` | Accept a decision, and let it stop a change that brings back what it rejected |
| `hunch review --unconfirm <id>` | Take your signature back |
| `hunch review --reject <id>` | Drop a draft decision |

Hunch shows the record and asks you to type its id.

## Why your assistant can't do it

These commands ask for a person. When an assistant or a script runs one, it stops there:

```console
$ hunch review --confirm con_0442e056c6
error: Only a person can approve a draft or countersign a record. Run this in your own terminal …
```

In chat, only the message you typed yourself counts. The full list is in [Which actions need a person](../person-actions.md).

If typing an id each time is too much, make a token for your own shell. Run this in your terminal:

```bash
hunch person-token init
```

It is shown once. Put it in the variable `HUNCH_PERSON_TOKEN` in a shell that only you use. An assistant that can read it could sign in your name, so don't put it in the project or in the assistant's settings.

## In a team

Everyone can sign, until the project says who. A signature belongs to the exact text. If you change the wording yourself, it stays; if an assistant changes a signed decision, the signature is gone and you are asked to sign again. To object to a signed rule, use `hunch challenge <id> --reason "..."`. The rule stays in force until a person decides.

### Who may sign

```bash
hunch signoff --approvers dana@example.com,lior@example.com
```

From then on only Dana and Lior sign what counts for the whole project. Use the address each of them has in `git config user.email`. `*@example.com` means everyone at that company. Commit `.hunch/config.json`, and it holds for the team.

| Command | What it does |
| --- | --- |
| `hunch signoff --approvers` | Shows who may sign |
| `hunch signoff --approvers <list>` | Sets who may sign |
| `hunch signoff --approvers none` | Lets everybody sign again |

Any person can make the first list. After that only somebody on it can change it. An assistant never can.

Anybody else works as before. The rules they save are drafts: they warn, and stop nothing. When they try to sign, nothing changes, and Hunch tells them who does:

```text
error: dana@example.com or lior@example.com sign for this project, and Git here says kim@example.com; nothing was changed, and it waits for them
```

What waits shows up for Dana and Lior in `hunch` and `hunch signoff`, once it reaches their copy of the project. `hunch why <id>` shows who signed. Private records need nobody else: you sign your own. When you share one, it waits for Dana or Lior again.

What was signed before the list existed stays signed.

**What this proves.** Anyone can put any address into Git, so on a computer the list prevents mistakes, not cheating. The [pull request check](hunch-guard.md#who-may-sign) compares each change with the list on the main branch, but it too believes the names it finds. If you need certainty, also require a review on GitHub from these people for the `.hunch/` folder.

## Limits

Sign-off in chat works when your assistant passes your messages to Hunch, as Claude Code does. It doesn't work with `hunch firmness off`. The terminal always works. A question in chat stays open for 12 hours. Each conversation keeps its own list of questions, so two can wait side by side.

## Common problems

**"Nobody can sign for this project until its list of approvers is mended".** The list in `.hunch/config.json` can't be read, and Hunch doesn't guess. Correct the file, or take the last good one back from Git. `hunch` says what is wrong with it.

**You are on the list and still can't sign.** Look at `git config user.email` in this project. It has to be the address on the list.

**I answered and nothing happened.** Hunch reads clear answers only, and tells your assistant when a reply right after the question wasn't one, so that it asks again. Nothing is ever recorded on a guess. To be sure, answer with the id from the question: `con_0442e056c6 apply`.

**`hunch signoff` only prints a list.** It was not started in a terminal where you can type.
