# Does Hunch help with changes real projects really made?

The other benches use tasks, lessons and checks that Hunch's makers wrote. Here none of them are ours. Each task is a commit from a public project, the memory is what Hunch makes of that project's own history, and the project's own tests decide.

| Arm | What the assistant gets |
| --- | --- |
| `none` | The project as it was before the commit, with its Git history |
| `old` | The same, plus an earlier Hunch, set up with `hunch init`, having learned from earlier commits |
| `new` | The same with the Hunch being measured |

## The tasks

`tasks.json` holds 40: 8 JavaScript, 10 TypeScript, 9 Python, 6 Go, one each in Ruby, PHP and Rust, and 4 DevOps (two Helm charts, a shell tool, a CI workflow). They were chosen before any run, and none is from a project Hunch was tuned on. The file has only names, commit ids and paths, and counts every commit that was left out, by reason.

`pick.mjs` puts all commits of a language in the order of their ids and takes the first ones for which all of this holds, at most two from one project, so nobody chooses:

- It is a `fix`, `feat` or `perf` from the last weeks (`--since`), so a model is unlikely to have learned it.
- It changes one to three source files, needs no new package, and brings a test that runs on its own.
- An earlier commit about something that went wrong (a revert, regression, crash, leak) touched one of the same files.
- Its tests fail before the change, and pass twice with it.

The assistant is asked for the change in the commit's own words, without links and issue numbers.

Where a rule doesn't fit:

| Where | Instead of | The rule is |
| --- | --- | --- |
| Projects that don't write `fix:` or `feat:` (`plain` in `projects.mjs`) | the word at the start | any subject that doesn't start as documentation, tests, clean-up, a version or a merge |
| All | | the message has at least six words |
| Helm charts, shell, CI | an earlier revert, crash, leak | an earlier fix counts too; subjects there hardly ever say more |
| Helm charts | the project's own test command | its own chart tests (`helm unittest`), which render the chart and compare values |
| CI workflow | a test that fails before | the file is compared by meaning (`meaning.mjs`): what the commit added is there, what it took away is gone, nothing else is taken away; order, comments and step names don't matter, and `actionlint` finds nothing new |
| CI workflow | | every value the commit adds is in its message or already in the file, so the request tells what to do |

## What keeps it fair

- The arms differ only in Hunch: same words, model, start, packages and tools, in a mixed order. Every run has its own copy of the project and its own HOME. Only Claude Code's login is shared.
- The history ends at the task's commit: later ones are not in the copy at all. The folders that hold them are hidden from the session.
- Packages come from the project's lock file, or are those of that day. They are installed once per task and shared under every copy, and no run can change them (an overlay). Ruby has no "as of that day", so there it is today's gems, the same for every arm.
- The commit's tests are put in place only after the assistant is done. It is never told about them.
- Web tools are off, and package managers, Git and `curl` are kept off the network in the session. A command that tries is reported as "looked outside".
- Every run counts. Out of money, out of time or a crash is a failed task. Only a usage limit or a lost connection makes a run `void`; it is done again, and what it cost is shown.
- Hunch learns with its usual provider from the ten newest commits in the task's files, five older ones there that tell of trouble, and the five newest anywhere. Choosing by the task's files uses knowledge of where the change goes, which only decides what is learned, not what is shown.
- Learning costs money too and is reported apart. Each version learns by itself, once per task, and all repeats use it. Learning stops when Hunch would use, or did use, another provider than the one asked for, or when a call failed and Hunch went on without it.
- Both versions are installed from their package file and started the way `hunch init` sets them up, through `npx`.

## Run it

Needs Linux and root (a container will do), Node, Python with `uv`, Go, Ruby, PHP with Composer and Rust, and about 17 GB of disk. h3 refuses other versions of Node than 24, so its tasks get that one, in every arm. The first three steps are free.

```bash
node bench/real-repos/run.mjs setup --home ~/real-repos --old hunch-2.1.0.tgz --new hunch-2.2.0.tgz
```

```bash
node bench/real-repos/run.mjs prove --home ~/real-repos
```

A trial of everything but the assistant: a stand-in starts Hunch's server, fires its hooks and copies in the real change. All have to pass; with `--stub nothing` all have to fail.

```bash
node bench/real-repos/run.mjs learn --by deterministic --home ~/real-repos --out learn-free.jsonl
node bench/real-repos/run.mjs run --stub solve --home ~/real-repos --out stub.jsonl
```

The paid part uses your own Claude Code account:

```bash
node bench/real-repos/run.mjs learn --home ~/real-repos --out learn.jsonl --max-usd 10
```

```bash
node bench/real-repos/run.mjs run --home ~/real-repos --out results.jsonl --repeat 3 --parallel 3 --max-usd 300
```

Each command goes on where it stopped. `--only`, `--arms`, `--repeat` and `--model` narrow or widen a run; `report --out results.jsonl` prints the tables again. `pick.mjs --home <folder> --out tasks.json` chooses tasks anew.

## Limits

- A project's test may insist on a detail the commit message doesn't mention, such as which characters an error marks. A good change can fail, in every arm.
- Ordinary tasks are noisy: the same assistant passes one day and fails the next. That is what the repeats and the ranges are for.
- One task each in Ruby, PHP, Rust, shell and CI says nothing about that language.
- What is measured is the change to one commit's files, not work over weeks, and the memory comes from commits, which every arm can read in Git as well.
- The hooks are timed by a small wrapper that adds a few hundredths of a second to each, in the Hunch arms only.

## Results

The results below are from the earlier form of this bench: only JavaScript, two arms (`code` is today's `none`), other projects. Its runner is in the Git history of this folder.

### Forty tasks from 26 projects

26 December 2026: 40 changes that real projects made, in JavaScript, TypeScript, Python, Go, Ruby, PHP, Rust, Helm charts, shell and CI files, three times each with a mid-priced model. 360 sessions, $80.47, and learning from 641 commits $2.88.

| 120 sessions each | No Hunch | 2.1.0 | 2.2.0 |
| --- | --- | --- | --- |
| Passes the project's tests | 74 | 76 | 76 |
| Dollars per task | 0.217 | 0.245 | **0.208** |
| ... with learning | 0.217 | 0.257 | 0.220 |
| Turns per task | 9.0 | 11.4 | **8.7** |
| Seconds, median | 92 | 80 | 69 |

- **Against 2.1.0:** 18% less money (95% range 14% to 23%) and 27% fewer turns (22% to 33%), with the same number of passes.
- **Against no Hunch:** 3% less money (range 8% less to 1% more) before learning, about the same after it. The number of passes is the same within chance.
- **Seconds** without Hunch are pulled up by a few very long test runs, so don't read the difference as Hunch making the assistant faster.
- **What this says:** on ordinary changes, in projects whose history already tells a lot, Hunch no longer costs anything noticeable. What it brings shows where something was learned before: [`mistakes`](../mistakes).

### The same forty tasks with 2.3.0

Later the same day: the same 40 tasks three times each, memory learned again by 2.3.0 from the same 641 commits. 120 sessions, $24.77, and $1.48 for learning. The other two columns are the runs above.

| 120 sessions each | No Hunch | 2.2.0 | 2.3.0 |
| --- | --- | --- | --- |
| Passes the project's tests | 74 | 76 | 75 |
| Dollars per task | 0.217 | 0.208 | **0.206** |
| ... with learning | 0.217 | 0.220 | 0.219 |
| Turns per task | 9.0 | 8.7 | **8.5** |
| Seconds, median | 92 | 69 | 67 |
| Seconds, average | 168 | 93 | 115 |

- **Against 2.2.0: the same within chance.** Money 1% less (95% range 7% less to 5% more), turns 2% fewer (8% fewer to 5% more), one pass less.
- **Against no Hunch:** 5% less money before learning (range 11% less to about the same), about the same after it. One pass more, which chance explains.
- **The higher average in seconds** comes from one Nodemailer task and one of pyenv, where the assistant waited for test suites that hang without a network. The Nodemailer one took just as long without Hunch. Without the three tasks from these projects where that happened, the averages are 126 without Hunch, 86 for 2.2.0 and 80 for 2.3.0.
- **The task that went from 3 passes to 1** (`caddy-098cc69f`): the two failed changes do fix the bug, but read the port from another variable, one that the project's test sets differently.
- **Not side by side:** 2.3.0 ran some hours after the others, so a change in the model or the machine would show up here too.

### The same forty tasks with 2.4.0

27 December 2026: the same 40 tasks three times each, memory learned again by 2.4.0 from the same 641 commits. 120 sessions, $24.45, and $1.47 for learning. The other two columns are the runs above.

| 120 sessions each | No Hunch | 2.3.0 | 2.4.0 |
| --- | --- | --- | --- |
| Passes the project's tests | 74 | 75 | **77** |
| Dollars per task | 0.217 | 0.206 | **0.204** |
| ... with learning | 0.217 | 0.219 | **0.216** |
| Turns per task | 9.0 | 8.5 | **8.4** |
| Seconds, median | 92 | 67 | 79 |
| Seconds, average | 168 | 115 | 117 |

- **Against no Hunch:** 6% less money before learning (95% range 0% to 12%), about the same after it. Three passes more (range 0 to 7), 6% fewer turns (15% fewer to 3% more).
- **Against 2.3.0: the same within chance.** Money 1% less (range 6% less to 3% more), turns 1% fewer (8% fewer to 6% more), two passes more.
- **Seconds** depend on which test suites hang without a network. Without the three tasks of Nodemailer and pyenv where that happens, the averages are 126 without Hunch, 80 for 2.3.0 and 85 for 2.4.0.
- **Not side by side:** 2.4.0 ran a day after the others, so a change in the model or the machine would show up here too.

### After cutting what the hooks say, on projects not used for it

What the first round showed was changed in Hunch as general rules: no advice to look things up when the memory arrives by itself, no callers or headers at an edit, no "missing fix" from cleanups and features, and the tests that changed with a file are named when it is opened. Then nine tasks from three other projects, Axios, Stylelint and Mocha, chosen by the same rule. The money limit left three unfinished; six were done in both arms:

| | Code and history | Hunch |
| --- | --- | --- |
| Passes the project's tests | 3 of 6 | 4 of 6 |
| Dollars per task | 0.595 | **0.449** |
| Turns per task | 11.0 | **8.0** |
| Seconds per task | 271 | 102 |

- **Cost.** Hunch was cheaper on all six tasks, by 23% on the typical one (95% range 7 to 37%, over six tasks). In the first round it was 6% dearer, but on other tasks, so the two rounds don't measure the change itself.
- **Time.** Faster on five of six. The averages are carried by a few long test runs.
- **Accuracy.** One task apart: chance could do that.
- **Two sessions were thrown out and run again.** Axios keeps `.claude/` out of git, so a clone had Hunch's tools but not its hooks. Without hooks the two cost $0.67 and $0.62 and called Hunch's tools four times each. A person who clones such a project runs `hunch init` once, and the bench now does the same. Hunch now says so when it happens.

### The first 12 tasks again, with the leaner version

Same tasks and memories, Hunch updated in each project with `hunch init`, $6.75. The runs without Hunch are the ones from the first round.

| 12 tasks | Code and history | Hunch, first round | Hunch, leaner |
| --- | --- | --- | --- |
| Passes the project's tests | 8 | 7 | 6 |
| Dollars per task | 0.575 | 0.591 | 0.562 |
| Turns per task | 9.3 | 10.3 | 9.4 |
| Seconds per task | 272 | 342 | 223 |

- **No saving here.** Against no Hunch the typical task cost 4% more (95% range 10% less to 21% more), and only 3 of 12 were cheaper. Against the first round it cost 2% less, which chance explains as well.
- **All 18 tasks together:** 6% less money on the typical task (range 17% less to 7% more), 10 of 18 pass with Hunch and 11 without. So on ordinary work Hunch costs about the same and passes about as often. The saving on the six unseen tasks did not repeat, and should not be quoted alone.
- **The two tasks that passed only without Hunch** failed on a choice the request left open (where exactly an error is reported) and on a rare pattern (`[.-.]`). Neither came from something Hunch said.
- **Why this is the hard case for Hunch.** The memory is learned from commits, which the assistant can read in Git as well. What only people know is not in it; [the team bench](../team-ab/README.md) measures that.
- **What reading these sessions changed afterwards.** At an edit, records came back that had been left out as too broad when the file was opened. Now they stay out: 53% less text at an edit over these 12 tasks. A "missing fix" is no longer reported when this copy already has it. Neither is measured with paid runs yet.

### First round

25 December 2026, on the code that became 2.2.0, with Claude Code's default model: twelve tasks, three each from Fastify, Undici, ESLint and webpack, once per arm. The 24 finished sessions cost $14.00, and learning from 203 commits $0.47. Six earlier sessions were cut off by a time limit that was too short, and were run again.

| | Code and history | Hunch |
| --- | --- | --- |
| Passes the project's tests | 8 of 12 | 7 of 12 |
| Dollars per task | 0.575 | 0.591 |
| Turns per task | 9.3 | 10.3 |
| Seconds per task | 272 | 342 |

- **Accuracy: no difference shown.** Eleven of twelve tasks came out the same. In the twelfth both changes work; the project's test wants the error to mark the key only, and Hunch's arm marked the whole property. Four tasks failed in both arms. A dozen tasks can't show a small difference.
- **Cost: about 3% more in total**, 6% on the typical task. Learning adds about 4 cents per task here, because each task got a memory of its own; a team learns a commit once.
- **Time: no conclusion.** Hunch was faster on seven of twelve tasks. The average is decided by whether an assistant chose to run Undici's slow tests.
- **Where the extra cost is.** In seven tasks the assistant also called Hunch's tools, though its hooks deliver the records by themselves. Those seven cost $4.21 against $3.67 without Hunch, dearer every time. The five where it didn't cost $2.89 against $3.23, cheaper four times. That is a pattern in twelve tasks, not a proof: the tasks differ too.
- **Nobody looked outside.** One command was flagged; it was an edit that contained a web address.

So on ordinary changes in well-kept projects, whose history and tests already tell a lot, Hunch neither helped nor hurt measurably. `../team-ab` measures the other case: something the team knows that neither code nor history says.
