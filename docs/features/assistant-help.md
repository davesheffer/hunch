# Help for your assistant

Your assistant gets the right part of the memory by itself, at the moment it matters. You don't have to remind it.

## What arrives, and when

| Moment | What your assistant gets |
| --- | --- |
| You ask something | The decisions and rules that fit your words, and news from your team |
| You return to a branch | What was decided on it, and what is still open |
| It opens or changes a file | The rules, decisions, past bugs and findings of that file |
| It runs a command that applies files, such as `terraform apply` | The same, for the files the command uses |
| A change breaks a rule, or brings back something you turned down | A warning, or a refusal if you [chose that](#how-firm-hunch-is) |
| You correct it, or tell it a rule | A request to save it as a rule. In Claude Code that is one line at the end of its answer, `Hunch rule: ...` |
| A rule or decision it read is changed in another session | One line on what became of it, with your next message |
| Its context is compacted | The blocking rules, the open task and how to save a rule |
| It changed code, no check ran and you write again | One reminder to run a check. It stops once the change is committed |
| A prompt is finished | One line for you, if something was saved, stopped or failed |

## Example

The project decided against signed tokens. Weeks later an assistant is about to import `jsonwebtoken`, and gets this first:

```console
⚠ This project decided against "jsonwebtoken: signed tokens stay valid until they expire",
and this change to src/session.js brings it back (jsonwebtoken).
Chosen instead: A session lives on the server and is ended there. The browser only keeps its id.
Keep to that choice. If bringing it back is on purpose, ask the user first,
then record a new decision that supersedes dec_4729ea9f4a.
```

And after a day away from a branch:

```console
🧠 Hunch - picking up gift-cards (1 commit, last under an hour ago).
Decided since this branch started:
- Add gift cards (dec_71172a60c8)
```

## Which assistants

| Assistant | How memory arrives |
| --- | --- |
| Claude Code, Codex | With your prompt, and before each change |
| Cursor, VS Code with Copilot | With the first answer of a tool after your prompt, when a file is opened, and right after a change |
| Antigravity | With your prompt, when a file is opened, and right after a change |
| Windsurf | Through its rules file, and when the assistant asks Hunch |
| Another assistant with MCP tools | When it asks Hunch |

Windsurf can't show its assistant anything after a command. An edit there is checked as everywhere else, but when a command writes files, such as a generator, nothing is said about a rejected choice that comes back. The check at your commit still finds it.

In every case the assistant can also ask by itself. `hunch integrations check` shows what was seen working on your machine.

## Ready-made commands in Claude Code

| Type | To |
| --- | --- |
| `/hunch-why <file>` | Hear why a file is the way it is |
| `/hunch-fix` | Repair a bug with its history at hand |
| `/hunch-fragile` | See the weak spots |
| `/capture` | Be interviewed about a decision |
| `/signoff` | Go through what waits for you |
| `/audit` | Look for problems and save them as findings |
| `/heal` | Repair documents that no longer match the memory |
| `/worktrees` | See which worktrees and branches are open |

## How firm Hunch is

```bash
hunch firmness advisory
```

| Level | Effect |
| --- | --- |
| `off` | Silent |
| `advisory` | Informs. This is the default |
| `firm` | Also names the rules of a file, and asks the assistant to run a check before it stops |
| `strict` | Refuses a change that breaks a blocking rule a person signed |

A refusal looks like this:

```console
Hunch: this edit of src/store/notes.ts breaks a BLOCKING invariant …
```

When you edit a file yourself while your assistant runs the tests, your lines aren't held against it: it is asked to leave them alone and to tell you. What it has answered for once doesn't stop it again after your next message, as long as the file stays the same.

The level belongs to the project and applies to the whole team once you commit `.hunch/config.json`. For a quiet hour on your own machine, use `hunch firmness off --here`. `hunch` tells you that it is off and how to turn it on again. The smaller switches are in [Settings](../settings.md#hooks).

## Limits

- Hunch hands over the memory. It can't force an assistant to follow it. What must hold belongs in a signed rule and in [Hunch Guard](hunch-guard.md).
- Only what was recorded can arrive.

## Common problems

**My assistant doesn't seem to know anything.** Restart it after `hunch init`. In Codex, open `/hooks` and trust the commands. Then run `hunch doctor`.

**It works for me and not for a colleague.** They have to pull the setup files and start a new session. In Codex they also have to trust the hooks once, in `/hooks`. If it still doesn't work, `hunch doctor` says what is missing.

**The conversation feels heavy.** See [Project DNA and footprint](dna-and-footprint.md) to measure it.
