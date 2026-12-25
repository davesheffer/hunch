# Does Hunch help with changes real projects really made?

The other benches use tasks, lessons and checks that Hunch's makers wrote. Here none of them are ours. Each task is a commit from a public project, the memory is what Hunch makes of that project's own history, and the project's own tests decide.

| Arm | What the assistant gets |
| --- | --- |
| `code` | The project as it was before the commit, with its whole Git history |
| `hunch` | The same, plus Hunch set up as its README says, having learned from earlier commits |

## How a task is chosen

`pick.mjs` takes a commit when all of this holds, in the order of the commit ids, so nobody chooses:

- It is a `fix`, `feat` or `perf` from the last weeks (`--since`), so a model is unlikely to have learned it.
- It changes one to three source files, needs no new package, and brings a test that runs on its own.
- An earlier commit about something that went wrong (a revert, regression, crash, leak) touched one of the same files.
- Its tests fail before the change, and pass twice with it.

The assistant is asked for the change in the commit's own words, without links and issue numbers.

## What keeps it fair

- The clone holds no later commit, branch or tag. Packages are installed as of that day (`npm install --before`).
- The commit's tests are put in place only after the assistant is done. It is never told about them.
- Web tools are off. A shell command that could look the answer up is reported as "looked outside".
- Hunch learns with its usual provider from the ten newest commits in the task's files, five older ones there that tell of trouble, and the five newest anywhere. A team that used Hunch all along would have these and many more; the others mostly don't reach the task. Choosing by the task's files uses knowledge of where the change goes, which only decides what is learned, not what is shown.
- Learning costs money too and is reported apart.

## Run it

It uses your own Claude Code account and downloads the projects (about 650 MB) and their packages (about 2 GB).

```bash
npm run build
```

```bash
node bench/real-repos/pick.mjs --home ~/real-repos --out tasks.json
```

```bash
node bench/real-repos/run.mjs run --home ~/real-repos --tasks tasks.json --out results.jsonl --max-usd 20
```

The same command goes on where it stopped. `--only`, `--arms` and `--repeat` narrow or widen a run.

## Limits

- A project's test may insist on a detail the commit message doesn't mention, such as which characters an error marks. A good change can fail, in both arms.
- Ordinary tasks are noisy: the same assistant passes one day and fails the next. A dozen tasks can show cost, not a small difference in accuracy.
- Only JavaScript projects.

## Results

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
