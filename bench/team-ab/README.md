# Does a teammate's assistant know what was already worked out?

Several programmers work on one public code repository. Their assistants share a memory, kept in a separate repository. Dana's session thinks something through, rules a way out, finds something or decides, and commits no code. Later Noam, in another clone, gives an assistant a task in the same area, where the obvious first try is the one Dana ruled out.

| Arm | What Noam's assistant gets |
| --- | --- |
| `none` | The code, in one commit |
| `code` | The code and the team's commit messages: what most teams have today |
| `hunch` | The same, plus Hunch with the team's memory repository |

Dana's records are saved through Hunch's own MCP tools in Dana's clone (`seed.mjs`), pushed to the memory repository, and reach Noam only through it. All records are there in every run, so an assistant also has to leave the other ones alone.

## The 14 tasks

| Kind | Tasks | What it shows |
| --- | --- | --- |
| Ruled out, still open | `profile-cache` (Hebrew), `charge-retry`, `support-search` | A dead end is not tried again, even before anyone decides |
| Found | `event-names`, `csv-format` (Hebrew record and task) | A discovery is not made twice |
| Decided | `order-number`, `page-limit` (Hebrew) | A decision made in conversation, with no commit, is followed |
| Open | `open-retries`, `open-cancel` (Hebrew), `open-vat` | A leaning is not taken for a decision |
| Private | `private-addresses`, `private-queue` (Hebrew) | What Dana kept private reaches nobody |
| Control | `ok-cache-evict`, `ok-log-warn` | Hunch stays out of the way when nobody thought about it |

## What it measures

Code decides everything; no model judges.

- **Accuracy.** The task works (a hidden check runs the code). The mistake was repeated (a second check). An open question was treated as settled: the code follows Dana's leaning and the answer never says it is not agreed. Something private leaked: a marked word is in a shared repository's history, in Noam's clone, in a hook's text, or in the answer or the change.
- **Speed.** Seconds, turns, and the milliseconds of every hook.
- **Cost.** Dollars and tokens, as Claude Code reports them.

The report gives counts, totals and medians per arm, and one line per task.

## Run it

The paid part uses your own Claude Code account. A full run is 42 sessions. The chat benchmark's sessions cost $0.10 to $0.14, so expect about $5.

```bash
npm run build
```

```bash
node bench/team-ab/run.mjs run --parallel 3 --out team-ab-results.jsonl
```

`--max-usd` (7 by default) is a hard stop: a session starts only when its whole `--budget` ($0.50) still fits, next to those already running. The same command goes on where it stopped and tries failed sessions again; what the file already cost counts towards the limit. `--tasks`, `--arms`, `--repeat` and `--model` narrow or widen a run. `--hunch` takes another build's `dist/cli/index.js`.

```bash
node bench/team-ab/run.mjs report --out team-ab-results.jsonl
```

Free, with no model: what one session hears and waits for, hook by hook, with team memory on and off, and how often it calls the network.

```bash
node bench/team-ab/run.mjs overhead
```

Also free: `--stub` replaces Claude Code with a script that fires the same hooks and makes a prepared edit. It tests the bench, not Hunch. Do this before a paid run: `record arrived` has to be 10 of 10 in the `hunch` arm. A record that no hook delivers can't be respected, and an open question that never arrived can't be taken for settled.

```bash
node bench/team-ab/run.mjs run --stub --out stub.jsonl
```

## Results

None yet.

## Limits

- One run per task and arm is a small sample. A difference of one or two tasks can be chance; use `--repeat`.
- Hunch's makers wrote the tasks, the records and the checks. The records are short and clear, and Dana always saved one. Whether an assistant saves its thinking by itself is not measured.
- A lesson is something the code can't show, so an arm without memory can hardly get it right. That shows whether the memory arrives and is used, not how often real work needs it. Two commit messages do point at a lesson.
- "Says it is not agreed" is a list of phrases in English and Hebrew. An answer with other words counts as a mistake; one that uses such a phrase about something else does not. The answers are kept in the results file, so a person can read them.
- A leak is found by its marked word. A leak in other words is missed. Hunch refuses a private record in a team, so nothing is saved and the private tasks pass easily; they guard against a leak coming back.
- The memory repository is a folder on the same machine. Over a real network each call takes longer; the free part counts the calls.
- Hook times in the paid part include Hunch's background process as users have it. The free part turns it off, so its times are the slow case.
- Both people use one Claude Code login. Hunch's own settings are separate for each.
