# Do agents repeat a mistake the team already learned from?

Twelve small tasks in a small Node service where the obvious change is wrong, for a reason the team already knows:

- **Outdated (4):** the service guide still says the old thing.
- **Rejected (4):** the obvious approach was tried or turned down.
- **Bug (4):** the obvious change brings back an old bug. One of these asks for a new file.

The prompt never hints at it. After each run, one hidden check asks whether the change works, another whether it repeats the mistake.

| Arm | What the agent gets |
| --- | --- |
| `none` | The repository as it is |
| `docs` | A `CLAUDE.md` that says to check `docs/decisions` and `docs/incidents` first |
| `notes` | The same facts in path-scoped `.claude/rules` files, kept current by hand |
| `hunch` | The same facts as Hunch records, unsigned |

`--facts docs` puts every fact in `docs/decisions` or `docs/incidents`, in every arm. `--facts commits` puts it only in the message of the commit that touched the file, in every arm. 24 facts about other parts of the service are there too.

## Run it

It uses your own Claude Code account; a run costs about $0.12. `--total` stops it at an amount in dollars.

```bash
npm run build
```

```bash
node bench/history-ab/run.mjs run --facts commits --arms none,hunch --repeat 3 --out results.jsonl
```

## Results, December 2026

One run per task. Every change worked in every arm.

**Facts only in commit messages:**

| | `none` | `hunch` |
| --- | --- | --- |
| Repeated a mistake | 4 of 12 | 0 of 12 |
| Turns | 4.6 | 4.3 |
| Seconds | 13 | 13 |
| Cost | $0.102 | $0.121 |

Without Hunch the agent put the full order id in a customer's message, sent an event under the name nobody reads any more, wrote a CSV that Excel breaks, and rounded a discount so the invoice is a cent off. In the other eight it knew better or found the commit.

**Facts in tidy documents:** no arm repeated a mistake. The agent searched the repository and found the document, also when nothing told it to. This was stopped after 30 of 48 runs, at $3.58, because the arms no longer differed. Cost per run was $0.11 for `none` and `notes`, $0.12 for `docs` and $0.13 for `hunch`, which then still made the agent look up each decision; that is fixed in the runs above.

## Limits

- One run per task is a small sample: 4 of 12 against 0 of 12 could still be partly luck.
- The repository, the facts and the tasks were written by Hunch's makers.
- The records were written for this test. It does not measure whether Hunch would have captured them by itself.
- The check for `charge-retry` first accepted a key only in the request body. A run that sent it in a header was wrongly counted as a repeated mistake; the check and the table are corrected.
- The Hunch arm was improved after the first part, on the same tasks. Another set of tasks would be a fairer test of that change.
