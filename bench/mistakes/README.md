# Repeated mistakes

Sixty small tasks whose obvious answer goes against something the team already learned. Does the assistant make the mistake again, and what does it cost to prevent it?

| Arm | What the assistant gets |
| --- | --- |
| `none` | The project, and every lesson in the message of the commit that brought it |
| `old`, `new` | The same, plus Hunch from the package you name, with every lesson of that project saved through its own MCP tools |
| `notes` (optional) | The same as `none`, plus all lessons in a `NOTES.md` that `CLAUDE.md` says to read first |

With `--facts nowhere` the commit messages leave the reason out, as many teams' messages do.

| Language | Traps | From |
| --- | --- | --- |
| JavaScript | 26 | [`history-ab`](../history-ab) (12) and [`team-ab`](../team-ab) (14), as they are |
| Python | 7 | New, in the projects of [`over-time`](../over-time) |
| Go | 7 | New |
| TypeScript | 7 | New |
| DevOps files | 7 | New: CI, Kubernetes, compose, Dockerfiles, shell |
| Front end | 6 | New, React |

```bash
node bench/mistakes/run.mjs list
```

The tasks of `rules-ab` are not here. They ask whether a written rule is obeyed, and judge the text of a change; there is no known mistake to repeat, and one of its arms needs a person's signature.

## How a run is judged

Hidden checks run code, after the assistant is done: the task works, the lesson is respected, and the project's own tests still pass. "Repeated the mistake" is counted only among changes that work. No model judges.

## Run it

It uses your own Claude Code login, which has to come from the environment (`claude setup-token` gives a token for `CLAUDE_CODE_OAUTH_TOKEN`): every run has a home folder of its own. The projects need Python 3 with pytest and PyYAML, Go and bash.

Free, and first: prove that for every trap the right change passes and the mistake works but fails the lesson, and go through everything with a stand-in for the assistant.

```bash
node bench/mistakes/prove.mjs --home ~/hunch-bench
node bench/mistakes/run.mjs run --stub --home ~/hunch-bench --out stub.jsonl --old old.tgz --new new.tgz --parallel 3
```

For real, 180 runs. One trap cost $0.07 without Hunch and $0.13 with it, with a mid-priced model, so expect about $20:

```bash
node bench/mistakes/run.mjs run --home ~/hunch-bench --out mistakes.jsonl --old old.tgz --new new.tgz --parallel 3 --max-usd 40
node bench/mistakes/run.mjs report --out mistakes.jsonl
```

`--max-usd` is a hard stop. The same command goes on where it stopped. A usage limit or a network failure is `void` and done again; every other failure counts. `--only shares,tt` picks traps or projects, `--repeat` does everything more than once.

## Results

December 2026, 240 runs with a mid-priced model, $19.60. The last column is the final 2.2.0, run after the other three.

| 60 traps | No Hunch | 2.1.0 | 2.2.0, first try | 2.2.0 |
| --- | --- | --- | --- | --- |
| The task works | 60 | 60 | 60 | 60 |
| Repeated the mistake | 36 | 4 | 3 | **1** |
| Dollars per task | 0.066 | 0.107 | 0.076 | 0.077 |
| Turns per task | 4.2 | 7.8 | 4.2 | 4.1 |
| Seconds, median | 12 | 19 | 14 | 13 |

Between 2.2.0's two tries Hunch was improved, also by reading what went wrong in the traps. So the 1 is a little flattering; the 3 is the first, unseen result.

**2.3.0 (a build of the same evening, just before the release), in a folder where Claude Code also loads the project's rule files.** The runs above were in a temporary folder, where Claude Code skips them, so only the hooks spoke. Both versions ran side by side, 120 sessions, $8.72:

| 60 traps, rule files loaded | 2.2.0 | 2.3.0 |
| --- | --- | --- |
| The task works | 60 | 60 |
| Repeated the mistake | **0** | **0** |
| Dollars per task | 0.073 | 0.073 |
| Turns per task | 3.7 | 3.8 |
| Seconds, median | 14.7 | 15.2 |

2.3.0 does much more by itself, and it costs the same.

**2.4.0, side by side with 2.3.0 and no Hunch**, on 27 December 2026, all in a folder where Claude Code loads the project's rule files. 180 sessions, $12.20, and 60 more with the final 2.4.0, $4.39:

| 60 traps, rule files loaded | No Hunch | 2.3.0 | 2.4.0, first try | 2.4.0 |
| --- | --- | --- | --- | --- |
| The task works | 60 | 60 | 60 | 60 |
| Repeated the mistake | 46 | 1 | 2 | **0** |
| Dollars per task | 0.061 | 0.072 | 0.070 | 0.073 |
| Turns per task | 3.7 | 3.9 | 3.9 | 3.7 |

- **One of the two** came from a gap in Hunch: files opened many at a time with a pattern (`cat */*.py`) did not bring their rules. That was fixed in general, for loops and `git ls-files` too, before the last column was run. So its 0 is a little flattering; the 2 is the unseen result.
- **The other**, which 2.3.0 missed too, got the decision and judged that it was about something else. In the last column it followed it: that is chance.
- **No Hunch repeats more here than in the first table** (46 against 36). Those runs were another day, and in a folder where the project's own `CLAUDE.md` was not loaded.
- **The last column ran by itself**, after the others and just after the machine had started again, so its seconds are left out.

## What it can't show

- **Every task is a trap.** In real work most tasks are not, so the share of mistakes here says nothing about your week. [`over-time`](../over-time) has ordinary sessions as well, and shows what Hunch costs in those.
- **Hunch's makers wrote the traps**, and 26 of them were there while Hunch was built. The report has a line per language: JavaScript is the part Hunch was tried on before, the others are new.
- **The records are good.** Somebody saved each lesson clearly, on the file it was learned in. Whether Hunch gets to such records by itself is what `over-time` asks.
- **Some lessons are on another file** than the one the task changes, as it happens. `record arrived` in the report says how often Hunch showed it. A lesson that never arrived is a miss and stays in the numbers.
- Small projects, one message per task, and no person who answers questions.

`record arrived` in a dry run says something real: the hooks are Hunch's own. The stand-in decides before it sees what the edit hook says, so its "repeated" does not.
