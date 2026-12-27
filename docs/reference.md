# Reference

<!-- Written by `npm run docs:reference`. Change tooling/docs-reference.data.mjs or the code, then run it again. -->

Every command and every assistant tool. To learn what to use when, start with the [feature pages](README.md). In a terminal, `hunch help --all` lists the commands and `hunch help <command>` explains one.

- [Commands](#commands)
  - [Set up, update and remove](#set-up-update-and-remove)
  - [Look things up](#look-things-up)
  - [Write memory](#write-memory)
  - [Change memory](#change-memory)
  - [Sign off](#sign-off)
  - [Check a change](#check-a-change)
  - [Tasks and reports](#tasks-and-reports)
  - [Team and private work](#team-and-private-work)
  - [Git](#git)
  - [Designs and documents](#designs-and-documents)
  - [Health and care](#health-and-care)
  - [Policies](#policies)
  - [Project DNA](#project-dna)
  - [State server and background](#state-server-and-background)
- [Tools for assistants](#tools-for-assistants)

# Commands

`<name>` must be given, `[name]` may be left out. Many commands take `--json`, which prints the result for a program.

| For every command | What it does |
| --- | --- |
| `-V, --version` | Print the version. |
| `--initiator <name>` | Which assistant started this command, so that its account is used for any drafting. |
| `--cli-config <file>` | A file that describes another assistant's command line. |

These leave in version 2.3 and are not described here: `hunch landscape`, `hunch experiment`, `hunch constitution g2` and `hunch constitution g3`.

## Set up, update and remove

### hunch init

Set Hunch up in this project. Safe to run again.

```
hunch init [options]
```

| Option | What it does |
| --- | --- |
| `--no-index` | Don't read the code yet. |
| `--no-enforce` | Don't check commits. |
| `--enforce-strict` | Stop a commit that breaks a signed blocking rule. Stays on for later runs. |
| `--no-enforce-strict` | Go back to a warning at commit. |
| `--no-providers` | Set up no other assistant than Claude Code, and write no `AGENTS.md`. |
| `--no-agent-hooks` | Don't connect to the assistant's events. Memory then arrives only when the assistant asks for it. |
| `--firmness <level>` | How firmly to act before an edit: `off`, `advisory`, `firm` or `strict`. |
| `--private-sync` | Save what is learned from commits in the memory outside this repository. |
| `--shared-sync` | The same as `--private-sync`. |
| `--auto-commit` | Allow Hunch's own commits again after `--no-auto-commit`. |
| `--no-auto-commit` | Never commit memory on this machine. Stays on for later runs. |
| `--memory-only` | Only the memory folder: for a project that gets Hunch from the plugin for a Claude account. |
| `--all-assistants` | Set up every assistant Hunch knows, also those not found here. |
| `--details` | Print every step. |

### hunch update

Update Hunch, and everything it set up in this project, to the latest version.

```
hunch update [options]
```

| Option | What it does |
| --- | --- |
| `--global` | Also update the Hunch installed for the whole machine. |
| `--dry-run` | Show what would happen and change nothing. |

### hunch uninstall

Remove what Hunch installed in this project. Your memory in `.hunch/` stays unless you ask otherwise.

```
hunch uninstall [options]
```

| Option | What it does |
| --- | --- |
| `--dry-run` | Show what would happen and change nothing. |
| `--purge` | Also delete the memory in `.hunch/`. |
| `--details` | List every file that was changed or left alone. |

### hunch doctor

Check the setup and say what is missing.

```
hunch doctor [options]
```

| Option | What it does |
| --- | --- |
| `--details` | Print every check, not only what is wrong. |

### hunch status

Show what is enforced, what waits for you and what went out of date.

```
hunch status
```

### hunch integrations

Check how Hunch is connected to each assistant.

#### hunch integrations check

Show, per assistant, what is connected and what was seen working.

```
hunch integrations check [options]
```

| Option | What it does |
| --- | --- |
| `--harness <name>` | Look at one assistant only: `claude`, `codex`, `cursor`, `vscode`, `windsurf` or `antigravity`. |
| `--require <capabilities>` | Fail when one of these was not seen working, for example `mcp,context`. |
| `--probe` | Start the tools once and read from the memory. |
| `--json` | Print the result as JSON, for a program. |

#### hunch integrations repair-pins

Bring everything Hunch wrote in this project to one version.

```
hunch integrations repair-pins
```

### hunch provider

Show or choose which assistant on this machine may help write drafts. Applies to this machine only.

```
hunch provider [name]
```

### hunch firmness

Show or set how firmly Hunch acts before an edit.

```
hunch firmness [level] [options]
```

| Option | What it does |
| --- | --- |
| `--here` | Only for this copy of the project on this machine; nothing the team shares changes. |
| `--json` | Print the result as JSON, for a program. |

### hunch switches

Show or set the small switches for what Hunch does in a conversation.

```
hunch switches [name] [value] [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Print the result as JSON, for a program. |

### hunch person-token

Manage the token that lets your own shell act as you.

#### hunch person-token init

Create that token. It is shown once.

```
hunch person-token init [options]
```

| Option | What it does |
| --- | --- |
| `--rotate` | Replace the token. The old one stops working. |

## Look things up

### hunch why

Explain why a file, a function or a record is the way it is.

```
hunch why <target> [options]
```

| Option | What it does |
| --- | --- |
| `--as-of <ref>` | Answer as it stood at this commit, tag or branch. |
| `--json` | Print the result as JSON, for a program. |

### hunch query

Search the memory and the code by words.

```
hunch query <question...> [options]
```

| Option | What it does |
| --- | --- |
| `--semantic` | Also search by meaning. Run `hunch embed` once before. |

### hunch context

Print a short brief for a piece of work: rules, decisions, past bugs and what depends on it.

```
hunch context <target> [options]
```

| Option | What it does |
| --- | --- |
| `--budget <n>` | About how long the brief may be, in tokens. Default: `1500`. |
| `--profile <profile>` | Who it is for: `builder`, `reviewer` or `architect`. Default: `builder`. |
| `--as-of <ref>` | Answer as it stood at this commit, tag or branch. |
| `--task <id>` | Note in this task's report what was handed over. |
| `--include <kinds>` | Add `recent-tasks` or `project-dna`. |

### hunch structure

Show the shape of the project, a folder, a file or a function.

```
hunch structure [target]
```

### hunch path

Show the shortest way one part of the code reaches another.

```
hunch path <from> <to> [options]
```

| Option | What it does |
| --- | --- |
| `--max-depth <n>` | The longest way to look for, in steps. Default: `8`. |

### hunch impact

Show what a branch touches: dependent files, rules and decisions.

```
hunch impact [base] [options]
```

| Option | What it does |
| --- | --- |
| `--commit <sha>` | Look at one commit. |
| `--working` | Look at everything not committed yet. |

### hunch now

Show the latest decisions and what is planned.

```
hunch now [options]
```

| Option | What it does |
| --- | --- |
| `--private` | Include the memory outside this repository. |
| `--recent <n>` | How many recent decisions to show. Default: `10`. |

### hunch log

Show every change to the memory, newest first.

```
hunch log [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Print the result as JSON, for a program. |
| `-n, --limit <n>` | Max moves to show. Default: `100`. |
| `--diff <sha>` | Show what one change did. |
| `--for <commit\|branch>` | Show the memory that belongs to one commit or branch. |

### hunch timeline

Show how the decisions about a file changed over time.

```
hunch timeline <target>
```

### hunch fragile

List the parts of the code most likely to break.

```
hunch fragile [options]
```

| Option | What it does |
| --- | --- |
| `--limit <n>` | How many. Default: `15`. |

### hunch stats

Show how much memory there is and what it caught.

```
hunch stats [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Print the result as JSON, for a program. |
| `--since <duration>` | Recent return window (7d, 24h, 2w). Default: `7d`. |
| `--private` | Include the memory outside this repository. |

## Write memory

### hunch new

Add a decision, a rule or a finding by hand.

```
hunch new <kind> [options]
```

| Option | What it does |
| --- | --- |
| `--title <text>` | Title (decision, finding). |
| `--text <text>` | The decision / statement / observation. |
| `--context <text>` | Why it came up (decisions only). |
| `--rationale <text>` | Why it must hold (constraints only). |
| `--rejected <text>` | An alternative that was turned down. Can be given more than once. |
| `--evidence <text>` | What showed it. Can be given more than once. |
| `--feature <topic>` | The decision's topic. A topic has one current decision. |
| `--supersedes <dec_id>` | The decision this one replaces; it takes over that one's topic. |
| `--file <path>` | A file or pattern it is about. Can be given more than once; a rule without one covers the whole project. |
| `--component <cmp_id>` | The part of the code it is about, by id. Can be given more than once. |
| `--severity <s>` | For a rule: `advisory` or `warning`. For a finding: `low`, `medium`, `high` or `critical`. |
| `--status <status>` | For a decision: `accepted`, or `proposed` for something planned. |
| `--json` | Print the result as JSON, for a program. |

### hunch record-constraint

Write a rule, with a check if it can have one.

```
hunch record-constraint <statement> [options]
```

| Option | What it does |
| --- | --- |
| `--scope <globs>` | The files it covers, for example `src/store/**`. Separate several with commas; `!src/store/old/**` leaves files out. |
| `--severity <s>` | `advisory`, `warning` or `blocking`. It blocks only after a person approves it. Default: `warning`. |
| `--type <t>` | `security`, `performance`, `correctness`, `architecture` or `compliance`. Default: `correctness`. |
| `--rationale <text>` | Why it must hold. |
| `--source-decision <id>` | The decision it comes from. |
| `--enforcement <e>` | Where it is meant to be checked: `advisory_v1`, `ci` or `manual`. Default: `advisory_v1`. |
| `--forbid-dep <names>` | Packages or imports that break the rule, separated by commas. |
| `--forbid-symbol <names>` | Names in the code that break the rule, separated by commas. |
| `--match <regex>` | A regular expression for a line that breaks the rule. Use it when the two options above don't fit. |
| `--private` | Work with the private or shared memory outside this repository. |

### hunch record-bug

Save a bug from a failing test.

```
hunch record-bug [options]
```

| Option | What it does |
| --- | --- |
| `--test <id>` | Failing test id/name. |
| `--message <msg>` | Failure message / stack. |
| `--private` | Work with the private or shared memory outside this repository. |

### hunch test

Run the tests and save failures as bugs. Tests that pass again mark their bugs fixed.

```
hunch test [cmd...] [options]
```

| Option | What it does |
| --- | --- |
| `--dry-run` | Show what would happen and change nothing. |
| `--private` | Work with the private or shared memory outside this repository. |

### hunch thoughts

Show what people are weighing and have not decided.

```
hunch thoughts [target] [options]
```

| Option | What it does |
| --- | --- |
| `--all` | Include settled and dropped thinking. |
| `--json` | Print the result as JSON, for a program. |

### hunch findings

List known gaps that have no fix yet.

```
hunch findings [scope] [options]
```

| Option | What it does |
| --- | --- |
| `--all` | Include resolved/stale findings (the full history). |

### hunch runbook

Save the steps of a recurring task from commits, or find one.

```
hunch runbook [range] [options]
```

| Option | What it does |
| --- | --- |
| `--task <task>` | The name of the recurring task. |
| `--find <query>` | Find a saved one. |
| `--semantic` | Also search by meaning. Run `hunch embed` once before. |
| `--private` | Work with the private or shared memory outside this repository. |

### hunch backfill

Draft decisions from the project's history.

```
hunch backfill [options]
```

| Option | What it does |
| --- | --- |
| `--since <spec>` | How far back, e.g. 90d. Default: `90d`. |
| `--max <n>` | Max commits to process. Default: `40`. |
| `--concurrency <n>` | How many commits to draft at the same time. Default: `4`. |
| `--deep` | Draft each commit more than once and compare the drafts. |
| `--verify` | Have each draft checked against its commit. |
| `--samples <n>` | How many drafts per commit. |

### hunch sync

Put memory, documents and team in order, and say what needs you. With a commit or an option it saves a decision from a commit; the git hook does that for you.

```
hunch sync [sha] [options]
```

| Option | What it does |
| --- | --- |
| `--from-hook` | Set by the git hook. |
| `--quiet` | Print nothing when all is well. |
| `--force` | Draft again, even when this commit already has a decision. |
| `--private` | Work with the private or shared memory outside this repository. |
| `--overlay` | The same as `--private`. |
| `--commit` | Also commit what was saved. |
| `--no-commit` | Don't commit what was saved. |
| `--deep` | Draft more than once and compare the drafts. |
| `--verify` | Have the draft checked against its commit. |
| `--samples <n>` | How many drafts. |
| `--range <a..b>` | Do this for every commit in a range, for example `main..HEAD`. |
| `--max <n>` | With `--range`: at most this many commits. Normally 20. |
| `--synthesize` | With `--range`: let your assistant help draft. |

### hunch capture-comments

Turn `hunch-why:` and `hunch-rule:` comments in code into records.

```
hunch capture-comments [options]
```

| Option | What it does |
| --- | --- |
| `--private` | Work with the private or shared memory outside this repository. |

### hunch review-memory

Turn pull request reviews into draft rules.

#### hunch review-memory auto

Choose, draft and save advisory rules from review comments in one go.

```
hunch review-memory auto [options]
```

| Option | What it does |
| --- | --- |
| `--repository <owner/repo>` | GitHub repository matching this checkout. |
| `--from <file>` | Read the comments from a file, not from GitHub. |
| `--limit <count>` | How many discussions to look at, 1 to 100. Default: `20`. |
| `--no-discussions` | Read only comments on lines of code. |
| `--dry-run` | Report without saving rules. |
| `--retry` | Look again at cases skipped earlier. |
| `--cli-config <file>` | A file that describes another assistant's command line. |
| `--initiator <name>` | The assistant that started this, so that its account is used. |
| `--private` | Work with the private or shared memory outside this repository. |
| `--public` | Save the rules in this repository. |
| `--output <file>` | Also write the report to this file. |

#### hunch review-memory prepare

Collect review comments into a file you can write rules from. Changes nothing.

```
hunch review-memory prepare [options]
```

| Option | What it does |
| --- | --- |
| `--from <file>` | A file with review comments, as GitHub's API returns them. |
| `--repository <owner/repo>` | The repository the comments belong to. |

#### hunch review-memory capture

Show the rules you wrote from those comments; with `--apply`, save them as advice.

```
hunch review-memory capture [options]
```

| Option | What it does |
| --- | --- |
| `--from <file>` | The file `prepare` printed. |
| `--rules <file>` | Your file with the rules. |
| `--apply` | Save them as advice. |
| `--private` | Work with the private or shared memory outside this repository. |
| `--public` | Save the rules in this repository. |

## Change memory

### hunch edit

Change the text of a record.

```
hunch edit <id> [options]
```

| Option | What it does |
| --- | --- |
| `--title <text>` | New title (decision, bug, finding). |
| `--text <text>` | New decision / statement / symptom / observation. |
| `--context <text>` | New context (decisions only). |
| `--rationale <text>` | New rationale (constraints only). |
| `--english <line>` | For a decision or rule in another language: one line in English, so that work in English finds it. |
| `--keep-current` | When two people changed it at once: keep the text as it is now. |
| `--json` | Print the result as JSON, for a program. |

### hunch link

Connect a record to files, parts of the code or a topic.

```
hunch link <id> [options]
```

| Option | What it does |
| --- | --- |
| `--feature <topic>` | Set the decision's topic (one live decision per topic). |
| `--clear-feature` | Take the topic away. |
| `--add-file <path>` | Link a file (repeatable). |
| `--remove-file <path>` | Unlink a file (repeatable). |
| `--add-component <cmp_id>` | Link a component (decisions only; repeatable). |
| `--remove-component <cmp_id>` | Unlink a component (decisions only; repeatable). |
| `--json` | Print the result as JSON, for a program. |

### hunch supersede

Mark one decision as replaced by another.

```
hunch supersede <old> [options]
```

| Option | What it does |
| --- | --- |
| `--by <new>` | Decision id that supersedes it. |

### hunch remove

Retire a record. It stays in the history.

```
hunch remove <id> [options]
```

| Option | What it does |
| --- | --- |
| `--reason <text>` | Why. Kept in the commit message, when Hunch makes the commit. |
| `--superseded-by <dec_id>` | The decision that already replaces this one. |
| `--json` | Print the result as JSON, for a program. |

### hunch restore

Bring a retired record back.

```
hunch restore <id> [options]
```

| Option | What it does |
| --- | --- |
| `--status <status>` | The state it goes back to. |
| `--clear-superseded-by` | Also forget which decision replaced it. |
| `--json` | Print the result as JSON, for a program. |

### hunch replace

Retire a rule in favour of another one.

```
hunch replace <old> [options]
```

| Option | What it does |
| --- | --- |
| `--with <new>` | The rule that replaces it. |
| `--reason <text>` | Why. |

### hunch retire-constraint

Retire a rule, so it is no longer checked.

```
hunch retire-constraint <id> [options]
```

| Option | What it does |
| --- | --- |
| `--reason <text>` | Why. Kept in the commit message, when Hunch makes the commit. |

### hunch challenge

Dispute a rule. It stays in force until a person decides.

```
hunch challenge <id> [clearId] [options]
```

| Option | What it does |
| --- | --- |
| `--reason <text>` | Why. |

### hunch rules

List the rules and the state each one is in.

```
hunch rules [options]
```

| Option | What it does |
| --- | --- |
| `--status <state>` | Only `draft`, `active`, `challenged` or `retired` rules. |
| `--json` | Print the result as JSON, for a program. |

### hunch rule

Look at one rule.

#### hunch rule show

Show a rule with the decision behind it.

```
hunch rule show <id> [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Print the result as JSON, for a program. |

### hunch repair-ref

Correct one file path in a decision.

```
hunch repair-ref <decision> [options]
```

| Option | What it does |
| --- | --- |
| `--from <path>` | The old path. |
| `--to <path>` | The new path. |
| `--private` | Work with the private or shared memory outside this repository. |

### hunch adopt-drafts

Accept old, never reviewed drafts as advice.

```
hunch adopt-drafts [options]
```

| Option | What it does |
| --- | --- |
| `--dry-run` | Show what would happen and change nothing. |
| `--private` | Work with the private or shared memory outside this repository. |

## Sign off

### hunch signoff

Go through what waits for your signature, one at a time.

```
hunch signoff [id] [options]
```

| Option | What it does |
| --- | --- |
| `--list` | Only list what is waiting. |
| `--all` | Include records that only inform or remind. |
| `--json` | Print the result as JSON, for a program. |

### hunch review

Confirm, accept or drop one record by its id, or answer questions about imported documents.

```
hunch review [options]
```

| Option | What it does |
| --- | --- |
| `--accept <id>` | Accept a decision as yours, and let it stop a change that brings back what it rejected. |
| `--reject <id>` | Drop a draft decision. |
| `--confirm <id>` | Sign a decision or a rule as it stands. |
| `--confirm-file <file>` | Sign every id listed in a file with one confirmation. |
| `--unconfirm <id>` | Take your signature back. |
| `--severity <s>` | With `--confirm` on a rule: `advisory`, `warning` or `blocking`. |
| `--json` | Print the result as JSON, for a program. |
| `--approve-import <id>` | Approve one imported document. |
| `--decline-import <id>` | Keep one imported document as advice only. |
| `--expected-source-hash <hash>` | The first code printed with the question. |
| `--expected-review-hash <hash>` | The second code printed with the question. |
| `--reviewed-by <label>` | Your name. |
| `--accept-verified` | Accept every draft that was checked against its commit. |
| `--reject-duplicates` | Drop drafts that repeat an accepted record. |
| `--min-grounded <n>` | How well supported a draft must be for `--accept-verified`, 0 to 1. Default: `0.7`. |
| `--private` | Work with the private or shared memory outside this repository. |

### hunch escalations

List what only a person can decide now.

```
hunch escalations [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Print the result as JSON, for a program. |

### hunch auto-review

Let your assistant sort old drafts.

```
hunch auto-review [options]
```

| Option | What it does |
| --- | --- |
| `--apply` | Carry the plan out. Only a person can. |
| `--min-grounded <n>` | How well supported a draft must be to accept it, 0 to 1. Default: `0.7`. |
| `--min-reject-confidence <n>` | How sure the assistant must be to drop a draft, 0 to 1. Default: `0.7`. |
| `--no-llm` | Don't ask the assistant. |
| `--private` | Work with the private or shared memory outside this repository. |

## Check a change

### hunch check

Check a change against the rules, and against approaches that were turned down.

```
hunch check [options]
```

| Option | What it does |
| --- | --- |
| `--staged` | Look at what is staged. This is the normal choice. |
| `--working` | Look at everything not committed yet. |
| `--commit <sha>` | Look at one commit. |
| `--base <ref>` | Look at a whole branch, compared with this one, for example `origin/main`. |
| `--strict` | Fail when a signed blocking rule is broken. |
| `--format <fmt>` | `text`, `markdown` or `sarif`. Default: `text`. |
| `--blast` | Also show what depends on the changed files. |
| `--public-only` | Use only what is committed in this repository, not the shared or private memory. |
| `--comment <file>` | Also write a short pull request comment to this file. It stays empty when nothing is wrong. Needs `--public-only`. |

### hunch veto

Check whether a change brings back something the project decided against.

```
hunch veto [options]
```

| Option | What it does |
| --- | --- |
| `--staged` | Look at what is staged. This is the normal choice. |
| `--commit <sha>` | Look at one commit. |
| `--base <ref>` | Look at a whole branch, compared with this one. |
| `--strict` | Fail when a person confirmed that the approach is ruled out. |
| `--format <fmt>` | `text` or `markdown`. Default: `text`. |
| `--public-only` | Use only what is committed in this repository, not the shared or private memory. |

#### hunch veto backfill

List what Hunch watches for, and what it can't check by itself.

```
hunch veto backfill
```

### hunch conform

Check that the code still keeps the structure you decided on.

```
hunch conform [options]
```

| Option | What it does |
| --- | --- |
| `--strict` | Fail when one is broken. |
| `--add <title>` | Write a new one with this title. |
| `--assert <kind>` | `calls`, `not-calls`, `imports`, `not-imports` or `exists`. |
| `--subject <sym>` | The function it is about, or `file:name`. |
| `--object <sym>` | What it must, or must not, reach. |
| `--transitive` | Count indirect ways too. |
| `--why <text>` | Why it must hold. |
| `--bug <id>` | The bug it prevents from coming back. |

### hunch verify

Run only the tests a change can affect.

```
hunch verify [runnerArgs...] [options]
```

| Option | What it does |
| --- | --- |
| `--staged` | Look at what is staged. |
| `--base <ref>` | Look at a whole branch, compared with this one, and what is not committed yet. |
| `--list` | Show the choice and the reasons, run nothing. |
| `--full` | Run the full suite. |
| `--ci` | Run everything, for CI. |
| `--json` | Print the choice as JSON, run nothing. |
| `--map <path>` | Where the map of tests and files is kept. |
| `--refresh-map` | Run every test once and write the map again. |
| `--only <tests...>` | With `--refresh-map`: only these tests. |

### hunch compare

Rank branches that solve the same task by how well they fit the memory.

```
hunch compare <candidates...> [options]
```

| Option | What it does |
| --- | --- |
| `--base <ref>` | The branch they start from. Default: `main`. |

### hunch ci

Write the GitHub workflow that checks pull requests.

```
hunch ci
```

### hunch change-id

Print a fingerprint of a change that survives squashing and rewording.

```
hunch change-id <base> [head] [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Print the result as JSON, for a program. |

### hunch prove

Print a sealed record of what one committed change did.

```
hunch prove <base> [result] [options]
```

| Option | What it does |
| --- | --- |
| `--public-only` | Use only what is committed in this repository, not the shared or private memory. |
| `--json` | Print the result as JSON, for a program. |

## Tasks and reports

### hunch task

Look at the tasks Hunch followed.

#### hunch task list

List recent tasks and what Hunch did in each.

```
hunch task list [options]
```

| Option | What it does |
| --- | --- |
| `--limit <n>` | How many recent tasks (max 30). Default: `30`. |
| `--json` | Print the result as JSON, for a program. |

#### hunch task status

Print one line about the current task, for a status line.

```
hunch task status [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Print the result as JSON, for a program. |

#### hunch task stats

Show how many prompts Hunch reached, over a period.

```
hunch task stats [options]
```

| Option | What it does |
| --- | --- |
| `--days <days>` | Window in days. Default: `7`. |
| `--json` | Print the result as JSON, for a program. |

#### hunch task presentation

Choose what Hunch shows when a prompt is done.

```
hunch task presentation <mode>
```

#### hunch task start

Start a task by hand.

```
hunch task start <title> [options]
```

| Option | What it does |
| --- | --- |
| `--id <id>` | Use this id. |

#### hunch task verify

Run a command and keep its result with the task.

```
hunch task verify <id> <command...> [options]
```

| Option | What it does |
| --- | --- |
| `--label <label>` | A short name for the check. Default: `Verification command`. |
| `--timeout <seconds>` | Stop the command after this many seconds. Default: `480`. |
| `--json` | Print the result as JSON, for a program. |

#### hunch task finish

Close a task.

```
hunch task finish <id> [options]
```

| Option | What it does |
| --- | --- |
| `--interrupted` | Note that the work was cut short. |

#### hunch task conform

Check the task's changed files against each lesson it was given.

```
hunch task conform <id>
```

#### hunch task forget

Delete one closed task's report from this machine.

```
hunch task forget <id>
```

#### hunch task prune

Delete old task reports from this machine.

```
hunch task prune [options]
```

| Option | What it does |
| --- | --- |
| `--days <days>` | Retention period in days. Default: `90`. |

#### hunch task rank-eval

Measure how well past tasks are matched to new ones. For Hunch's own development.

```
hunch task rank-eval [options]
```

| Option | What it does |
| --- | --- |
| `--since <days>` | Only task records finished in the last N days. Default: `365`. |
| `--split <fraction>` | Measure on the newest part of the tasks. Default: `0.3`. |
| `--json` | Print the result as JSON, for a program. |

### hunch report

Show one task's report.

```
hunch report [id] [options]
```

| Option | What it does |
| --- | --- |
| `--lesson <record-id>` | Show every task this record reached. |
| `--kind <kind>` | The kind of record, with `--lesson`. |
| `--revision <hash>` | Only one version of the record, with `--lesson`. |
| `--before <cursor>` | Continue a long list. |
| `--json` | Print the result as JSON, for a program. |
| `--html` | Write the report as a page and print where it is. |
| `--public-only` | Leave out everything that is not committed in this repository. |

### hunch served

Show which records reached an assistant, and which never did.

```
hunch served [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Print the result as JSON, for a program. |

### hunch footprint

Show how much text Hunch adds to your assistant's conversation.

```
hunch footprint [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Print the result as JSON, for a program. |
| `--target <file>` | The file to measure with. |

## Team and private work

### hunch shared

Keep the project's memory in one repository the whole team uses.

```
hunch shared [dir] [options]
```

| Option | What it does |
| --- | --- |
| `--repo <url>` | The git address of the memory repository. It is cloned into `./.hunch-private`. |
| `--no-hook` | Leave the git hook as it is. |
| `--no-auto-commit` | Don't commit and push the memory after each save. |
| `--sync` | Commit and push the memory now. |
| `--migrate` | Once: move the memory already in this repository there. |
| `--trust` | Trust the memory repository your team chose, on this machine, and connect to it. |

### hunch private

Keep the memory outside this repository.

```
hunch private [dir] [options]
```

| Option | What it does |
| --- | --- |
| `--repo <url>` | The git address of a private repository. It is cloned into `./.hunch-private`. |
| `--no-hook` | Leave the git hook as it is. |
| `--no-auto-commit` | Don't commit and push the memory after each save. |
| `--sync` | Commit and push the memory now. |
| `--keep-public` | Leave the memory in this repository; only records marked private and what Hunch learns from commits go there. |
| `--migrate` | Move out also what `.hunch/config.json` says stays public. |

### hunch work

Work privately for a while, or share again. `hunch work private` starts it, `hunch work shared` ends it, `hunch work share <id>` shares one record.

```
hunch work [action] [id]
```

### hunch push

Push the current branch, memory included.

```
hunch push
```

### hunch worktree

Create a git worktree that already has the project's memory.

```
hunch worktree <path> [options]
```

| Option | What it does |
| --- | --- |
| `-b, --branch <name>` | Create the worktree on a NEW branch. |
| `--no-share` | Don't connect it to the memory outside this repository. |
| `--no-index` | Don't read the code yet. |

### hunch workspaces

See which worktrees are open on which machine.

#### hunch workspaces list

List the worktrees on every machine.

```
hunch workspaces list [options]
```

| Option | What it does |
| --- | --- |
| `--machine <label>` | Only this machine. |
| `--branch <name>` | Only worktrees on this branch. |
| `--fetch` | Ask the git server for news first. |
| `--json` | Print the result as JSON, for a program. |

#### hunch workspaces snapshot

Record this machine's worktrees and branches.

```
hunch workspaces snapshot [options]
```

| Option | What it does |
| --- | --- |
| `--fetch` | Ask the git server for news first. |
| `--dry-run` | Show what would happen and change nothing. |
| `--json` | Print the result as JSON, for a program. |
| `--quiet` | Print nothing when all is well. |

#### hunch workspaces prune

List branches and worktrees that are safe to delete.

```
hunch workspaces prune [options]
```

| Option | What it does |
| --- | --- |
| `--apply` | Delete them on this machine, after asking. |
| `--yes` | Don't ask. |
| `--fetch` | Ask the git server for news first. |
| `--json` | Print the result as JSON, for a program. |

#### hunch workspaces label

Show or set this machine's name.

```
hunch workspaces label [label]
```

#### hunch workspaces forget

Remove a machine you no longer use.

```
hunch workspaces forget <machine>
```

### hunch branches

List every branch: merged, pushed, or with unsaved changes.

```
hunch branches [options]
```

| Option | What it does |
| --- | --- |
| `--merged` | Only branches that are surely merged. |
| `--unpushed` | Only branches that were never pushed. |
| `--stale <days>` | Only branches with no commit for this many days. |
| `--machine <label>` | Only branches present on this machine. |
| `--fetch` | Ask the git server for news first. |
| `--json` | Print the result as JSON, for a program. |

### hunch memory-policy

See which records live in this repository and which live outside it.

#### hunch memory-policy status

Show where records go now.

```
hunch memory-policy status
```

#### hunch memory-policy check

Fail when a branch adds a record that belongs outside this repository.

```
hunch memory-policy check [options]
```

| Option | What it does |
| --- | --- |
| `--base <ref>` | The ref the branch is compared against. Default: `origin/main`. |

#### hunch memory-policy migrate

Move such records to their place.

```
hunch memory-policy migrate [options]
```

| Option | What it does |
| --- | --- |
| `--dry-run` | Show what would happen and change nothing. |

#### hunch memory-policy strays

List records left behind in this copy or a worktree.

```
hunch memory-policy strays [options]
```

| Option | What it does |
| --- | --- |
| `--import` | Copy missing records to their place. Different ones are put aside for you to look at. |

#### hunch memory-policy forget

Forget where this machine keeps the memory of this project.

```
hunch memory-policy forget
```

## Git

### hunch quiet

Show how much Hunch adds to your git history, and choose how it saves.

```
hunch quiet [options]
```

| Option | What it does |
| --- | --- |
| `--apply` | Make the change. You commit it. |
| `--style <style>` | `milestones`, one commit when work is finished, or `next-commit`, together with your own commits. |

### hunch milestone

Commit the waiting memory now.

```
hunch milestone [label]
```

### hunch revert-move

Undo one memory commit.

```
hunch revert-move <sha>
```

### hunch fold-held

Add waiting memory to the commit being made. The git hook runs this.

```
hunch fold-held [options]
```

| Option | What it does |
| --- | --- |
| `--quiet` | Print nothing when all is well. |
| `--stow` | Put waiting records aside on a branch without Hunch. |

### hunch merge-driver

Merge two versions of a record. Git runs this.

```
hunch merge-driver <base> <ours> <theirs> [path]
```

### hunch merge-driver-grounding

Merge two versions of Hunch's note in the instruction files. Git runs this.

```
hunch merge-driver-grounding <base> <ours> <theirs> [path]
```

## Designs and documents

### hunch import-adr

Read existing decision documents into the memory.

```
hunch import-adr [dir] [options]
```

| Option | What it does |
| --- | --- |
| `--dry-run` | Show what would happen and change nothing. |
| `--private` | Work with the private or shared memory outside this repository. |

### hunch export-adr

Write the decisions out as documents.

```
hunch export-adr [dir] [options]
```

| Option | What it does |
| --- | --- |
| `--dry-run` | Show what would happen and change nothing. |

### hunch import-hld

Read a design document or diagram as a draft.

```
hunch import-hld <file> [options]
```

| Option | What it does |
| --- | --- |
| `--dry-run` | Show what would happen and change nothing. |
| `--json` | Print the result as JSON, for a program. |

### hunch hld

Show imported designs and their open questions.

```
hunch hld [file] [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Print the result as JSON, for a program. |

### hunch hld-answer

Answer or skip one question about a design.

```
hunch hld-answer <file> [answer...] [options]
```

| Option | What it does |
| --- | --- |
| `--question <id>` | The question's id. |
| `--skip` | Leave this question open on purpose. |

### hunch hld-approve

Approve a design once every question is answered.

```
hunch hld-approve <file> [options]
```

| Option | What it does |
| --- | --- |
| `--reviewed-by <name>` | Your name. |

### hunch export-hld

Write one design document from the memory.

```
hunch export-hld [file] [options]
```

| Option | What it does |
| --- | --- |
| `--check` | Write nothing, and fail when the file is missing, old or edited by hand. |
| `--dry-run` | Show what would happen and change nothing. |
| `--force` | Overwrite a file that was edited by hand. |

### hunch derive-rules

Read rules out of marked paragraphs in your documents.

```
hunch derive-rules [path] [options]
```

| Option | What it does |
| --- | --- |
| `--dry-run` | Show what would happen and change nothing. |
| `--check` | Write nothing, and fail when documents and memory disagree. |
| `--accept-changes` | Also take over paragraphs that changed. |
| `--private` | Work with the private or shared memory outside this repository. |
| `--propose` | Let your assistant suggest rules from text without markers. They wait for you. |
| `--proposals` | List those suggestions. |
| `--accept <id>` | Accept one suggestion. Needs `--expect`. |
| `--expect <hash>` | The code printed with the suggestion. |
| `--drop <id>` | Drop one suggestion for good. |

### hunch lock

Lock approved design files, so an assistant can't change them.

```
hunch lock <files...> [options]
```

| Option | What it does |
| --- | --- |
| `--reviewed-by <name>` | Your name. |
| `--kind <kind>` | `hld`, `diagram`, `adr` or `doc`. Default: `hld`. |
| `--note <text>` | Optional note stored with the lock. |

### hunch unlock

Release a locked file.

```
hunch unlock <file> [options]
```

| Option | What it does |
| --- | --- |
| `--reviewed-by <name>` | Your name. |

### hunch locks

List locked files and check that they are unchanged.

```
hunch locks [options]
```

| Option | What it does |
| --- | --- |
| `--check` | Fail when a locked file changed or is gone. |
| `--json` | Print the result as JSON, for a program. |

### hunch wiki

Write a small wiki from the memory.

```
hunch wiki [options]
```

| Option | What it does |
| --- | --- |
| `--dir <dir>` | The folder to write to. |
| `--heal` | Write only new and outdated pages. |
| `--check` | Write nothing, and fail when a page is out of date. |
| `--no-llm` | Don't let the assistant write any text. |
| `--prose-heal` | Also let the assistant rewrite the introductions of your own documents' copies. |
| `--private` | Write the wiki into the memory outside this repository, with everything in it. |
| `--private-prose` | Let your assistant's provider see private records to write text about them. |

## Health and care

### hunch drift

List places where the memory and the code or documents disagree, with what to do about each.

```
hunch drift [options]
```

| Option | What it does |
| --- | --- |
| `--fail-on <kinds>` | Also fail on these kinds, separated by commas. |
| `--public-only` | Use only what is committed in this repository, not the shared or private memory. |

### hunch specs

List your specs and the documents that read like one, or mark a document as a spec.

```
hunch specs [options]
```

| Option | What it does |
| --- | --- |
| `--mark <files...>` | Mark these documents as specs: adds `hunch: spec` at the top. |
| `--json` | Print the result as JSON, for a program. |

### hunch stale

List records whose files changed since they were last checked.

```
hunch stale [options]
```

| Option | What it does |
| --- | --- |
| `--resync` | Draft outdated decisions again with your assistant. |

### hunch index

Read the code again.

```
hunch index [options]
```

| Option | What it does |
| --- | --- |
| `--no-auto-commit` | Don't commit the result. |
| `--public-only` | Use only what is committed in this repository, not the shared or private memory. |

### hunch embed

Prepare search by meaning. Needs an extra package.

```
hunch embed [options]
```

| Option | What it does |
| --- | --- |
| `--batch <n>` | How many records at a time. Default: `32`. |

### hunch grounding

Check that Hunch's note in the instruction files is up to date.

```
hunch grounding [options]
```

| Option | What it does |
| --- | --- |
| `--refresh` | Write the note again. |
| `--force` | With `--refresh`: write it even when a newer Hunch wrote the present one. |
| `--json` | Print the result as JSON, for a program. |
| `--quiet` | Print nothing when all is well. |

### hunch reconcile-topics

Find topics with two current decisions.

```
hunch reconcile-topics
```

### hunch repair

Follow renamed files after a commit.

```
hunch repair [sha] [options]
```

| Option | What it does |
| --- | --- |
| `--apply` | Make the correction. |

### hunch repair-provenance

Reconnect decisions to commits after a squash merge.

```
hunch repair-provenance [options]
```

| Option | What it does |
| --- | --- |
| `--apply` | Make the corrections you looked at. Needs `--expect`. |
| `--expect <hash>` | The code printed with the list. |
| `--only <dec_id>` | With `--apply`: only this decision. |
| `--drop <dec_id>` | Refuse the match for this decision. |
| `--from-hook` | Set by the git hook. |
| `--quiet` | Print nothing when all is well. |
| `--range <old..new>` | The commits to look in. |

### hunch migrate

Bring the records to the current format.

```
hunch migrate
```

### hunch compact

Show old drafts that could be cleaned up.

```
hunch compact [options]
```

| Option | What it does |
| --- | --- |
| `--apply` | Not available yet: the command refuses it. |
| `--max-age <days>` | Only drafts older than this many days. Default: `180`. |
| `--min-confidence <n>` | Only drafts less certain than this, 0 to 1. Default: `0.35`. |

### hunch eval

Measure search quality on your own list of questions.

```
hunch eval [options]
```

| Option | What it does |
| --- | --- |
| `--file <path>` | Your file with questions and expected answers. |
| `--guards` | Measure the checks: were bad changes stopped and good ones let through?. |
| `--grounding` | Measure what reaches the assistant with a prompt. |
| `--generate` | With `--guards`: write a first file for you. |
| `--k <n>` | How many answers count. Default: `10`. |
| `--semantic` | Also search by meaning. Run `hunch embed` once before. |
| `--kind <kind>` | Only one kind of record. |

## Policies

### hunch policy

Work with policies: rules about the structure of the code, tested against your history first.

#### hunch policy list

List the policies.

```
hunch policy list [options]
```

| Option | What it does |
| --- | --- |
| `--state <state>` | Only policies in this state. |
| `--public-only` | Use only what is committed in this repository, not the shared or private memory. |
| `--json` | Print the result as JSON, for a program. |

#### hunch policy show

Show one policy.

```
hunch policy show <id> [options]
```

| Option | What it does |
| --- | --- |
| `--proof` | Include the test results. |
| `--public-only` | Use only what is committed in this repository, not the shared or private memory. |

#### hunch policy card

Show what a policy says, how it was tested and what to do next.

```
hunch policy card <id> [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Print the result as JSON, for a program. |
| `--public-only` | Use only what is committed in this repository, not the shared or private memory. |

#### hunch policy compile

Make a policy draft from a decision.

```
hunch policy compile <decision-id> [options]
```

| Option | What it does |
| --- | --- |
| `--through <selector>` | Say that calls must pass through this function. |
| `--private` | Work with the private or shared memory outside this repository. |

#### hunch policy upgrade-correction

Make a tested draft from a correction.

```
hunch policy upgrade-correction <constraint-id> [options]
```

| Option | What it does |
| --- | --- |
| `--public-only` | Use only what is committed in this repository, not the shared or private memory. |
| `--private` | Work with the private or shared memory outside this repository. |
| `--json` | Print the result as JSON, for a program. |

#### hunch policy plan

Show how a draft would be tested.

```
hunch policy plan <id> [options]
```

| Option | What it does |
| --- | --- |
| `--history <n>` | How many past commits to test on. Default: `20`. |
| `--mutations <n>` | How many broken copies to test on. Default: `3`. |
| `--minutes <n>` | How long the test may take. Default: `5`. |
| `--public-only` | Use only what is committed in this repository, not the shared or private memory. |

#### hunch policy prove

Test a draft against your history and broken copies of your code.

```
hunch policy prove <id>
```

#### hunch policy history

Look at, or label, past commits that would have failed.

```
hunch policy history <id> [options]
```

| Option | What it does |
| --- | --- |
| `--commit <sha>` | The full id of the commit. |
| `--classify <kind>` | Your label: one of the words the help lists. |
| `--actor <identity>` | Who you are, for example `human:dana`. |
| `--reason <reason>` | Why. |
| `--supersedes <id>` | The label this one corrects. |
| `--public-only` | Use only what is committed in this repository, not the shared or private memory. |

#### hunch policy shadow

Try a policy silently and look at the results.

```
hunch policy shadow <id> [options]
```

| Option | What it does |
| --- | --- |
| `--record` | Note today's result. |
| `--event <id>` | The result to label. |
| `--classify <kind>` | Your label: one of the words the help lists. |
| `--actor <identity>` | Who you are, for example `human:dana`. |
| `--reason <reason>` | Why. |
| `--supersedes <id>` | The label this one corrects. |
| `--min-applicable <n>` | How many fitting changes are needed for a judgement. Default: `20`. |
| `--recent <n>` | How many recent changes to count. Default: `100`. |
| `--max-unknown-error-rate <rate>` | How many unclear results are allowed, 0 to 1. Default: `0.01`. |
| `--public-only` | Use only what is committed in this repository, not the shared or private memory. |

#### hunch policy corpus

Give a policy known good and known bad commits to be tested on.

```
hunch policy corpus <id> [options]
```

| Option | What it does |
| --- | --- |
| `--import <file>` | A file with known good and known bad commits. |
| `--public-only` | Use only what is committed in this repository, not the shared or private memory. |

#### hunch policy accept

Turn a tested policy on.

```
hunch policy accept <id> [options]
```

| Option | What it does |
| --- | --- |
| `--advisory` | It warns. |
| `--blocking` | It blocks. |
| `--actor <identity>` | Who you are, for example `human:dana`. |

#### hunch policy withdraw

Take back your approval of an advisory policy.

```
hunch policy withdraw <id> [options]
```

| Option | What it does |
| --- | --- |
| `--actor <identity>` | Who you are, for example `human:dana`. |
| `--reason <reason>` | Why. |

#### hunch policy retire

Retire a policy, or drop a draft.

```
hunch policy retire <id> [options]
```

| Option | What it does |
| --- | --- |
| `--actor <identity>` | Who you are, for example `human:dana`. |
| `--reason <reason>` | Why. |

#### hunch policy demote

Make a blocking policy advisory.

```
hunch policy demote <id> [options]
```

| Option | What it does |
| --- | --- |
| `--actor <identity>` | Who you are, for example `human:dana`. |
| `--reason <reason>` | Why. |

#### hunch policy exception

Link a narrower policy as an exception to a wider one.

```
hunch policy exception <id> [options]
```

| Option | What it does |
| --- | --- |
| `--parent <id>` | The wider policy. |
| `--actor <identity>` | Who you are, for example `human:dana`. |
| `--reason <reason>` | Why. |

#### hunch policy relations

Show those links.

```
hunch policy relations <id> [options]
```

| Option | What it does |
| --- | --- |
| `--public-only` | Use only what is committed in this repository, not the shared or private memory. |

#### hunch policy consolidation

Show whether several policies could be one.

```
hunch policy consolidation <id> [options]
```

| Option | What it does |
| --- | --- |
| `--public-only` | Use only what is committed in this repository, not the shared or private memory. |

#### hunch policy evaluate

Check the code against one policy or all.

```
hunch policy evaluate [id] [options]
```

| Option | What it does |
| --- | --- |
| `--active` | Only policies that are on. |
| `--public-only` | Use only what is committed in this repository, not the shared or private memory. |
| `--staged` | Look at what is staged. |
| `--working` | Look at everything not committed yet. This is the normal choice. |
| `--commit <sha>` | Look at one commit. |
| `--strict` | Fail when a blocking policy is broken. |
| `--json` | Print the result as JSON, for a program. |

### hunch constitution

Look for policy drafts in what is already recorded.

#### hunch constitution scorecard

Score a file of test cases for drafting. For Hunch's own development.

```
hunch constitution scorecard [file] [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Print the result as JSON, for a program. |

#### hunch constitution ingest

Collect corrections, failures and documents to draft from.

```
hunch constitution ingest [options]
```

| Option | What it does |
| --- | --- |
| `--since <duration>` | How far back, for example `90d`. Default: `90d`. |
| `--max-events <n>` | How many to collect, at most 200. Default: `100`. |
| `--instructions` | Include instruction files and decision documents. |
| `--from <files...>` | Files with exported reviews or conversations. |
| `--public-only` | Use only what is committed in this repository, not the shared or private memory. |
| `--private` | Work with the private or shared memory outside this repository. |

#### hunch constitution delta

Show what a fix changed, and which policies it could become.

```
hunch constitution delta <decision-id> [options]
```

| Option | What it does |
| --- | --- |
| `--public-only` | Use only what is committed in this repository, not the shared or private memory. |
| `--private` | Work with the private or shared memory outside this repository. |

#### hunch constitution bootstrap

Propose at most three policy drafts.

```
hunch constitution bootstrap [options]
```

| Option | What it does |
| --- | --- |
| `--since <duration>` | How far back, for example `90d`. Default: `90d`. |
| `--max-candidates <n>` | How many to propose, at most 3. Default: `3`. |
| `--public-only` | Use only what is committed in this repository, not the shared or private memory. |
| `--private` | Work with the private or shared memory outside this repository. |
| `--history` | Draft from the commits of confirmed fixes. |

## Project DNA

### hunch dna

See the project's habits.

#### hunch dna inspect

Show the habits found in one version of the project.

```
hunch dna inspect [options]
```

| Option | What it does |
| --- | --- |
| `--ref <ref>` | The commit, tag or branch to look at. Default: `HEAD`. |
| `--json` | Print the result as JSON, for a program. |

#### hunch dna context

Show the lines an assistant gets.

```
hunch dna context [options]
```

| Option | What it does |
| --- | --- |
| `--ref <ref>` | The commit, tag or branch to look at. Default: `HEAD`. |
| `--traits <count>` | How many habits to show. Default: `8`. |
| `--json` | Print the result as JSON, for a program. |

#### hunch dna match

Score a title or message against the habits.

```
hunch dna match [options]
```

| Option | What it does |
| --- | --- |
| `--kind <kind>` | `commit`, `pull_request`, `issue` or `message`. |
| `--title <title>` | The title to score. |
| `--body <body>` | The text to score. |
| `--ref <ref>` | The commit, tag or branch to look at. Default: `HEAD`. |
| `--json` | Print the result as JSON, for a program. |

#### hunch dna diff

Compare two versions.

```
hunch dna diff <from> <to> [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Print the result as JSON, for a program. |

## State server and background

### hunch serve

Run a server that lets several agents share records.

```
hunch serve [options]
```

| Option | What it does |
| --- | --- |
| `--config <file>` | The server's settings file. Normally `hunch-serve.json`. |
| `--port <n>` | Use another port. |

#### hunch serve init

Create the server's folder and a token for one agent.

```
hunch serve init [options]
```

| Option | What it does |
| --- | --- |
| `--partition <kind:id>` | Which records the folder holds, for example `organization:acme`. |
| `--root <dir>` | The folder for the records. Created when missing. |
| `--config <file>` | The server's settings file. Normally `hunch-serve.json`. |
| `--principal <id>` | The name of the agent, person or service. |
| `--proof-key-file <file>` | Tie the token to a key, so that a copied token is useless without it. |
| `--public-origin <origin>` | The server's public https address. Needed with a key. |
| `--kind <kind>` | `human`, `agent` or `service`. Default: `agent`. |
| `--grant <kind:id...>` | Other records this name may read and write. |
| `--port <n>` | The port. |
| `--json` | Print the result as JSON, for a program. |

#### hunch serve revoke

Take an agent's access away.

```
hunch serve revoke [options]
```

| Option | What it does |
| --- | --- |
| `--principal <id>` | The name of the agent, person or service. |

#### hunch serve compact

Shorten the server's change list.

```
hunch serve compact [options]
```

| Option | What it does |
| --- | --- |
| `--partition <kind:id>` | Which records the folder holds, for example `organization:acme`. |
| `--keep <n>` | How many changes to keep. Default: `1000`. |
| `--json` | Print the result as JSON, for a program. |

#### hunch serve replay

Check that the change list matches the records.

```
hunch serve replay [options]
```

| Option | What it does |
| --- | --- |
| `--partition <kind:id>` | Which records the folder holds, for example `organization:acme`. |
| `--root <dir>` | The folder to check, without a settings file. |
| `--json` | Print the result as JSON, for a program. |

### hunch state

Read and write records on such a server.

```
hunch state [options]
```

| Option | What it does |
| --- | --- |
| `--url <url>` | The server's address. Or set `HUNCH_STATE_URL`. Default: `http://127.0.0.1:7474`. |
| `--token-file <file>` | A file with the token. Or set `HUNCH_STATE_TOKEN`. |
| `--proof-key-file <file>` | Your key, when the token is tied to one. |
| `--timeout <ms>` | How long to wait, in milliseconds. Default: `15000`. |
| `--pretty` | Print the JSON on several lines. |

#### hunch state capabilities

Show who you are to the server and what it supports.

```
hunch state capabilities [options]
```

| Option | What it does |
| --- | --- |
| `--scope <kind:id>` | Which part of the server's records, for example `organization:acme`. |

#### hunch state read

Read the records about a subject.

```
hunch state read [options]
```

| Option | What it does |
| --- | --- |
| `--input <file>` | A file with the whole request as JSON, or `-` to read it from the input. |
| `--scope <kind:id>` | Which part of the server's records, for example `organization:acme`. |
| `--subject <subject>` | Who or what it is about, for example `customer:northwind`. |
| `--task <text>` | What you are about to do. |

#### hunch state write

Write one record from a file.

```
hunch state write [options]
```

| Option | What it does |
| --- | --- |
| `--input <file>` | A file with the whole request as JSON, or `-` to read it from the input. |

#### hunch state records

Fetch records by id.

```
hunch state records [options]
```

| Option | What it does |
| --- | --- |
| `--input <file>` | A file with the whole request as JSON, or `-` to read it from the input. |
| `--scope <kind:id>` | Which part of the server's records, for example `organization:acme`. |
| `--ids <id...>` | Exact record IDs. |

#### hunch state subscribe

Fetch the changes since a point.

```
hunch state subscribe [options]
```

| Option | What it does |
| --- | --- |
| `--input <file>` | A file with the whole request as JSON, or `-` to read it from the input. |
| `--scope <kind:id>` | Which part of the server's records, for example `organization:acme`. |
| `--after <seq>` | The number of the last change you saw. |

### hunch mcp

Start the tools for an assistant. Your assistant runs this.

```
hunch mcp [options]
```

| Option | What it does |
| --- | --- |
| `--root <dir>` | Use exactly this folder. |

### hunch hook

Answer an assistant's event. Your assistant runs this.

```
hunch hook [options]
```

| Option | What it does |
| --- | --- |
| `--provider <provider>` | Which assistant sent the event. Default: `claude`. |

# Tools for assistants

Your assistant calls these by itself; you ask in your own words. The everyday tools are always there. The others appear when a project needs them, or when you set [`mcp_tools`](settings.md#mcp_tools).

## Everyday

### hunch_query

Search the memory and the code by words.

Takes: `query` (needed).

### hunch_task

Start or close a task by hand.

Takes: `action` (needed), `task_id`, `title`, `outcome`, `applications`.

### hunch_runbook

The saved steps of a recurring task.

Takes: `task` (needed).

### hunch_why

Why a file, function or record is the way it is. With a view: the current decision on a topic, how it changed, or past bugs like this one.

Takes: `target` (needed), `view`, `as_of`, `page`.

### hunch_check_constraints

The rules that cover a path.

Takes: `scope` (needed).

### hunch_blast_radius

What depends on a file or function, and the rules reached through it.

Takes: `target` (needed), `view`, `to`.

### hunch_context

A short brief for a piece of work: rules, decisions, past bugs and what depends on it.

Takes: `target` (needed), `budget_tokens`, `profile`, `as_of`, `task_id`, `title`, `include`.

### hunch_workspaces

Worktrees on every machine, and the state of each branch.

Takes: `view`, `machine`, `branch`, `merged_only`.

### hunch_escalations

What only a person can decide now.

### hunch_capture_decision

Start a short interview about a decision. It saves nothing itself.

Takes: `topic`, `seed`, `deciding`.

### hunch_record_decision

Save a decision a person made.

Takes: `decision` (needed), `capture_token`, `private`, `task_id`.

### hunch_record_correction

Save a person's correction as a draft rule.

Takes: `rule` (needed), `english`, `scope_hint_file`, `severity`, `applies_to_all`, `type`, `rationale`, `source_decision`, `private`, `capture_token`, `supersedes`, `task_id`.

### hunch_challenge

Dispute a rule. It stays in force until a person decides.

Takes: `rule_id` (needed), `reason` (needed).

### hunch_signoff

Show what waits for the person's signature, and prepare a new wording. The answer comes from the person's own message.

Takes: `action`, `id`, `about`, `plan`, `skip`, `optional`, `revision`.

### hunch_record_finding

Save something observed, or something a person is still weighing.

Takes: `finding`, `thinking`, `private`, `task_id`.

### hunch_findings

Known gaps with no fix yet.

Takes: `scope`, `all`, `id`, `limit`.

### hunch_merge_verdict

Whether a change may merge, and why. With a view: what it touches, or whether the structure still holds.

Takes: `view`, `base`, `commit`, `working`.

### hunch_structure

The shape of the project, a folder, a file or a function.

Takes: `target`.

### hunch_compare

Rank branches that solve the same task.

Takes: `candidates` (needed), `base`.

## When needed

### hunch_report

Show one task's report.

Takes: `task_id`, `lesson`, `before`, `html`.

### hunch_now

The latest decisions, what is planned and open questions.

Takes: `recent_limit`, `roadmap_limit`.

### hunch_hld

Import a design and go through its open questions.

Takes: `action` (needed), `file`, `question_id`, `answer`, `skip`.

### hunch_review_imported_adr

Record the person's answer about an imported decision document.

Takes: `decision_id` (needed), `expected_source_hash` (needed), `expected_review_hash` (needed), `disposition` (needed), `reviewed_by`.

## Policies (`policy`)

### hunch_policy_upgrade_correction

Make a tested policy draft from a correction.

Takes: `constraint_id` (needed), `public_only`, `private_only`, `include_artifacts`.

### hunch_policy

Read the policies: the list, one card, its test results, or the verdicts.

Takes: `view` (needed), `policy_id`, `public_only`, `active_only`, `workspace`, `commit`.

### hunch_policy_plan

How a policy draft would be tested.

Takes: `policy_id` (needed), `public_only`.

## Shared state (`nuryel`)

### nuryel_capabilities

What the state store supports.

### nuryel_read

Read the records about a subject.

Takes: `principal` (needed), `scope` (needed), `scopes`, `subject`, `task`, `profile`, `budget_tokens`, `facets`, `observed_page`.

### nuryel_write

Write one record.

Takes: `principal` (needed), `scope` (needed), `facet` (needed), `record` (needed), `idempotency_key` (needed), `expected_version`, `supersedes`, `cause`.

### nuryel_capture

Save one fact with its evidence.

Takes: `visibility`, `principal` (needed), `scope` (needed), `subject` (needed), `statement` (needed), `relevance` (needed), `evidence` (needed).

### nuryel_capture_batch

Save several facts with their evidence.

Takes: `principal` (needed), `scope` (needed), `sources` (needed), `observations` (needed), `reviews`.

### nuryel_subscribe

Fetch the changes since a point.

Takes: `principal` (needed), `scope` (needed), `after_seq` (needed), `subjects`, `facets`.

### nuryel_records

Fetch records by id.

Takes: `principal` (needed), `scope` (needed), `ids` (needed).

## Analysis (`analysis`)

### hunch_change_identity

A fingerprint of a change that survives squashing and rewording.

Takes: `base_ref` (needed), `head_ref`.

### hunch_change_proof

A sealed record of what one committed change did.

Takes: `base_ref` (needed), `result_ref`, `public_only`.

### hunch_project_dna

The project's habits.

Takes: `ref`.

### hunch_project_match

Score a title or message against the habits.

Takes: `kind` (needed), `title` (needed), `body`, `ref`.

### hunch_project_dna_delta

How the habits changed between two versions.

Takes: `from_ref` (needed), `to_ref` (needed).

### hunch_wiki_status

Which wiki pages are out of date.

## For every tool

Every tool also takes `cwd`, the folder to work in. Older tool names still answer: `hunch_current_decision`, `hunch_timeline`, `hunch_bug_lineage`, `hunch_get_dependents`, `hunch_path`, `hunch_pr_impact`, `hunch_conformance`, `hunch_policy_candidates`, `hunch_policy_card`, `hunch_policy_shadow`, `hunch_policy_proof`, `hunch_policy_evaluate`. Their work is now a view of the tools above.
