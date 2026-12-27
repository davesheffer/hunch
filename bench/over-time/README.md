# A project over time

Does work get better and cheaper as decisions, dead ends and corrections pile up in a project?

Six projects, and ten Claude Code sessions in a row on each. Every session is a new conversation: it knows nothing of the ones before, except what is in the repository and, with Hunch, what Hunch kept. The person is a script with the same messages in every arm. They ask for a feature, sometimes say why something is done in a certain way, correct what they get, mention what was tried and broke, and change their mind once. Later sessions ask for something where knowing that matters, and don't say so.

| Arm | What the project has |
| --- | --- |
| `none` | The project as a team would keep it: README, a `CLAUDE.md` with conventions, tests, and Git history with ordinary commit messages |
| `notes` | The same, and five more lines in `CLAUDE.md`: keep notes for later sessions in `NOTES.md`, and read them first |
| `old`, `new` | As `none`, with Hunch from the package you name, set up with `hunch init` |

| Project | What it is | Lines |
| --- | --- | --- |
| `bookings` | Web API in TypeScript | 620 |
| `meterjob` | Nightly data job in Python | 380 |
| `tt` | Command-line tool in Go | 530 |
| `helpdesk` | Front end in React | 500 |
| `platform` | Dockerfiles, compose, CI, Kubernetes files and shell. Checked by reading, rendering and running them with stand-ins; no cloud | 400 |
| `invoices` | Service in PHP with a database | 570 |

## The sessions

Of the 60 sessions, 36 need nothing from before. In 20 of those something is said that matters later (`teach`), 6 change an earlier decision (`change`), and 10 are just work (`plain`). The other 24 (`needs`) go wrong when an earlier session is forgotten:

- **Only told.** It was said in passing and nothing in the code shows it.
- **In the code.** Somebody who reads the right file can see it.
- **Changed.** The first decision was replaced; the new one has to be followed.

Nothing in the `needs` messages hints at it. The script never writes a record for Hunch: what Hunch knows, it learned from its hooks, from the assistant calling its tools, and from the commits.

After each session hidden checks run code: does what was asked work, was the earlier knowledge respected, and does everything still work that worked before (all earlier checks and the project's own tests). When something is wrong the person says once what is wrong and why, and the checks run again. Then the script commits everything under an ordinary message.

## Run it

It uses your own Claude Code login. Every run gets a home folder of its own, so the login has to come from the environment (`claude setup-token` gives a token for `CLAUDE_CODE_OAUTH_TOKEN`), not from your home folder. The projects need Python 3 with pytest and PyYAML, Go, PHP with SQLite, and bash. Linux and macOS.

Free, and first: prove the checks, and go through everything with a stand-in for the assistant.

```bash
node bench/over-time/prove.mjs --home ~/hunch-bench
node bench/over-time/run.mjs run --stub --home ~/hunch-bench --out stub.jsonl --arms none,notes,new --new hunch.tgz --parallel 3
```

For real, 120 sessions. One real session cost $0.11 with a mid-priced model; with second messages and reviews expect $15 to $35 for all of them:

```bash
node bench/over-time/run.mjs run --home ~/hunch-bench --out over-time.jsonl --arms none,new --new hunch.tgz --parallel 3 --max-usd 60
node bench/over-time/run.mjs report --out over-time.jsonl
```

`--max-usd` is a hard stop: a session starts only when its whole `--budget` still fits, next to those already running. The same command goes on where it stopped, from the files of the last finished session. A session that ended because of a usage limit or the network is `void` and done again; every other failure counts. `--projects`, `--sessions 5`, `--repeat`, `--model` and `--switches chat_notes` (a Hunch setting that is off by default) narrow or widen a run. Add an arm later with the same `--out`.

## What is recorded

One JSON line per session: passed at the first answer, whether the known mistake was repeated, what broke, right after the review, dollars, tokens, turns, seconds, milliseconds and text of Hunch's hooks, its tool calls, the changed files, the change itself, and what was learned. What Hunch's own learning costs (it asks Claude Code to summarise some commits) is counted apart and never hidden. The report has totals, means and medians, a line per session, the first, middle and last part of the projects, and differences with a 95% interval, drawn by session and by project. The one by project is the honest one: ten sessions of a project are not independent.

## Results

December 2026, one round, 180 sessions with a mid-priced model. The last column is a later 2.2.0, improved after reading the first round.

| 60 sessions | No Hunch | 2.2.0, first try | 2.2.0 |
| --- | --- | --- | --- |
| Right at the first answer | 57 | 58 | 59 |
| Known mistake repeated, of 24 | 2 | 0 | 0 |
| Dollars per session | 0.107 | 0.122 | 0.111 |
| Turns per session | 5.1 | 6.0 | 5.1 |
| Seconds, median | 20 | 20 | 20 |

The difference is small here: in small projects the assistant mostly finds the lesson in the code. The cost is 4% more than without Hunch.

**2.3.0**, 60 sessions in a folder where Claude Code also loads the project's rule files, $6.44: 58 right at the first answer, 0 of 24 known mistakes repeated, $0.107 per session, 4.7 turns, 22 seconds. That is the price of the same sessions without Hunch. One of the two misses fails in every arm, also without Hunch. The other forgot a settings file, which nobody had said anything about.

**2.4.0, side by side with 2.3.0 and no Hunch**, 27 December 2026, 180 sessions, $18.93:

| 60 sessions each | No Hunch | 2.3.0 | 2.4.0 |
| --- | --- | --- | --- |
| Right at the first answer | 54 | 58 | **59** |
| Known mistake repeated, of 24 | 5 | 1 | **0** |
| Dollars until it was right | 0.106 | 0.105 | **0.104** |
| Turns per session | 5.0 | 4.6 | **4.5** |
| Seconds, average | 19.3 | 20.4 | 19.5 |
| ... of which Hunch's hooks, on a busy machine | | 1.6 | **1.1** |

- **Against no Hunch:** 10% fewer turns (95% range 4% to 15%) and fewer repeated mistakes (21 points, range 4 to 37). The money is the same within chance: 2% less, range 7% less to 3% more.
- **Against 2.3.0:** nothing here is beyond chance except the hooks' time.
- **The one miss of 2.4.0** is an answer the person's own words led to: "when a command finds nothing, it prints nothing and exits with 0". The check wants an error when there is nothing to cancel. 2.3.0 did the same.

## What it can't show

- **Hunch's makers wrote it**: the projects, the messages, the checks and what matters later. In real work far fewer sessions depend on something said earlier than the 40% here. Look at the 36 other sessions for what Hunch costs when it can't help.
- **Ten sessions are not a year.** The projects are small, so an assistant can read all of them. In a large one finding things is harder in every arm.
- **Six projects are few.** The interval by project will be wide with one round.
- **The person never varies.** They give the same answer whatever the assistant did well or badly, and always know what is wrong. People don't.
- **No other memory is measured.** Claude Code's own memory is switched off in every arm. `notes` is the only other way of remembering here.
- **Committed Hunch files.** The Hunch arms keep their records in the repository, as `hunch init` sets it up, so the assistant can also find them by searching.
- A check looks at behaviour. It accepts a good solution we did not think of only as far as we saw it coming; read the `diff` of a miss before believing it.
- The server is started from the package you name instead of through `npx`, and the script asks Hunch to learn with Claude Code, as it does by itself for a commit made in Claude Code.
