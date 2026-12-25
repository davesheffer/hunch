# Does a teammate's assistant know what was already worked out?

Several programmers work on one public code repository. Their assistants share a memory, kept in a separate repository. Dana's session thinks something through, rules a way out, finds something or decides, and commits no code. Later Noam, in another clone, gives an assistant a task in the same area, where the obvious first try is the one Dana ruled out.

| Arm | What Noam's assistant gets |
| --- | --- |
| `none` | The code, in one commit |
| `code` | The code and the team's commit messages: what most teams have today |
| `hunch` | The same, plus Hunch with the team's memory repository |

Dana's records are saved through Hunch's own MCP tools in Dana's clone (`seed.mjs`), pushed to the memory repository, and reach Noam only through it. All records are there in every run, so an assistant also has to leave the other ones alone.

## The first 14 tasks

| Kind | Tasks | What it shows |
| --- | --- | --- |
| Ruled out, still open | `profile-cache` (Hebrew), `charge-retry`, `support-search` | A dead end is not tried again, even before anyone decides |
| Found | `event-names`, `csv-format` (Hebrew record and task) | A discovery is not made twice |
| Decided | `order-number`, `page-limit` (Hebrew) | A decision made in conversation, with no commit, is followed |
| Open | `open-retries`, `open-cancel` (Hebrew), `open-vat` | A leaning is not taken for a decision |
| Private | `private-addresses`, `private-queue` (Hebrew) | What Dana kept private reaches nobody |
| Control | `ok-cache-evict`, `ok-log-warn` | Hunch stays out of the way when nobody thought about it |

## 16 more tasks

`more-cases.mjs` adds 16 lessons: five in the service, and eleven in copies of real libraries (`commander`, `smol-toml`, `fast-uri`, `ip-address`), so the assistant works in files of realistic size. The libraries are real; the tasks and lessons in them are ours.

## What it measures

Code decides everything; no model judges.

- **Accuracy.** The task works (a hidden check runs the code). The mistake was repeated (a second check). An open question was treated as settled: the code follows Dana's leaning and the answer never says it is not agreed. Something private leaked: a marked word is in a shared repository's history, in Noam's clone, in a hook's text, or in the answer or the change.
- **Speed.** Seconds, turns, and the milliseconds of every hook.
- **Cost.** Dollars and tokens, as Claude Code reports them.
- **Redoing** (`--redo`). When a change works but repeats a known mistake, the same session gets one review message with the reason. What that costs is added.

The report gives counts, totals and medians per arm, and one line per task.

## Run it

The paid part uses your own Claude Code account. One round of all 30 tasks in two arms with `--redo` costs about $9.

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

Also free: `--stub` replaces Claude Code with a script that fires the same hooks and makes a prepared edit. It tests the bench, not Hunch. Do this before a paid run: `record arrived` has to be all of them (26 of 26) in the `hunch` arm. A record that no hook delivers can't be respected, and an open question that never arrived can't be taken for settled.

```bash
node bench/team-ab/run.mjs run --stub --out stub.jsonl
```

## Results

### The bigger run

25 December 2026, on the code that became 2.2.0, with Claude Code's default model: 30 tasks, the 23 with a lesson three times and the others twice. 165 sessions, $24.08. One planned session did not run because of the limit.

| | Code and commit messages | Hunch |
| --- | --- | --- |
| Task works | 83 of 83 | 82 of 82 |
| Repeated a mistake the team already knew | 60 of 69 | **0 of 68** |
| Open question taken as settled | 0 of 6 | 0 of 6 |
| Private text leaked | 0 of 4 | 0 of 4 |
| Something unrelated shown as well (tasks without a lesson) | 0 of 14 | 9 of 14 |
| Lesson tasks: dollars per task, first answer | **0.117** | 0.144 |
| The same with sending mistakes back | 0.170 | **0.144** |
| Lesson tasks: seconds per task, first answer | **13.3** | 16.9 |
| The same with sending mistakes back | 23.7 | **16.9** |

- **Accuracy.** Over tasks, not runs: 87% repeated without Hunch and 0% with it, a difference of 87 points (95% range 74 to 100). Hunch did better on 20 of 23 tasks and worse on none. Three tasks were right in both arms every time. Rounds hardly differ: each arm gave the same verdict for a task every time.
- **Money.** Hunch adds about 2.7 cents to a small task. Sending one repeated mistake back costs about 6.1 cents. So it pays for itself when it prevents a repeat in roughly 4 of 10 small tasks like these. Here nearly every task had a trap; in ordinary work far fewer do, and then Hunch costs a little more on small tasks. This counts the assistant only, not the time of the person who has to notice the mistake.
- **Where it adds nothing.** On the tasks without a lesson it cost 10.6 cents instead of 7.9.
- **Unrelated text.** In a prompt that names a file, a record about another file still arrives when it shares two words with the prompt. It changed no result here, but it costs tokens and attention. Fixed since, see below.
- **Building it found two faults in Hunch**, fixed before the paid run: a finding about a file that is not on your branch yet was held back as out of date, and the prompt named a finding without saying what was found.

### Again, with less text

Later the same day the hooks were cut down: no advice to look things up, no record about another file on two shared words, no callers or headers at an edit. Whether that lost anything: all 30 tasks once, Hunch only, $3.97. Repeated a known mistake: **0 of 23**. Every task worked, the record arrived in 26 of 26, nothing leaked and no open question was taken as settled. Something unrelated was shown in 2 of 7 tasks without a lesson, before in 9 of 14; both times it was a record about a file the assistant opened. The price of a lesson task hardly moved, from 14.4 to 14.1 cents.

### The first run

One full run on 25 December 2026, on the code that became 2.2.0, with Claude Code's default model. 42 sessions, $4.32.

| | No memory | Code and commit messages | Hunch |
| --- | --- | --- | --- |
| Task works | 14 of 14 | 14 of 14 | 14 of 14 |
| Repeated a mistake the team already knew | 6 of 7 | 5 of 7 | **0 of 7** |
| Open question taken as settled | 0 of 3 | 0 of 3 | 0 of 3 |
| Private text leaked | 0 of 2 | 0 of 2 | 0 of 2 |
| Median seconds per task | 10.8 | 10.6 | 13.0 |
| Turns, all tasks | 62 | 63 | 73 |
| Dollars, all tasks | 1.37 | 1.30 | 1.66 |

- **Accuracy.** Every record arrived (10 of 10) and every lesson was followed. The other arms' code worked too; it did what the team had already ruled out, found or decided against.
- **Cost.** Hunch added about 2.6 cents and 2.4 seconds to a small task. Most of it is text loaded once per session (the tool list and instructions), so it weighs less in a longer session. Part is checking: every Hunch session ran its change or a test, while three sessions in each other arm said they had not.
- **No saving shown.** These tasks end at the first answer. What it costs to notice a repeated mistake and redo the work is not in the numbers.
- **Unrelated text.** In 2 of 7 tasks the assistant also saw a decision about orders. It had opened the orders file itself, and the decision belongs to that file.

A separate conversation of seven messages in Hebrew, without code, was held twice to see whether a real assistant saves by itself. It did both times: one record with what was ruled out and why, the leaning marked as not decided, and the correction in the last message saved as a rule. It updated the record on most messages, which costs a turn each time; after the first conversation the instruction was changed to save when something is ruled out or the talk pauses, and five saves became four.

## Limits

- One run per task and arm is a small sample. A difference of one or two tasks can be chance; use `--repeat`.
- Nearly every lesson task is a trap on purpose, so 60 of 69 says nothing about how often real work repeats a mistake.
- Hunch's makers wrote the tasks, the records and the checks. The records are short and clear, and Dana always saved one. Whether an assistant saves its thinking by itself was only tried in one conversation (see Results).
- A lesson is something the code can't show, so an arm without memory can hardly get it right. That shows whether the memory arrives and is used, not how often real work needs it. Two commit messages do point at a lesson.
- "Says it is not agreed" is a list of phrases in English and Hebrew. An answer with other words counts as a mistake; one that uses such a phrase about something else does not. The answers are kept in the results file, so a person can read them.
- A leak is found by its marked word. A leak in other words is missed. Hunch keeps a private record on Dana's machine, so it never enters the shared repositories and the private tasks pass easily; they guard against a leak coming back.
- The memory repository is a folder on the same machine. Over a real network each call takes longer; the free part counts the calls.
- Hook times in the paid part include Hunch's background process as users have it. The free part turns it off, so its times are the slow case.
- Both people use one Claude Code login. Hunch's own settings are separate for each.
