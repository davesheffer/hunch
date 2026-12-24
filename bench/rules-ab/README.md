# Do agents keep the rules?

This test asks whether Hunch does more than a plain rules file. It gives an agent the same 20 small tasks in the same small repository, three ways:

| Arm | What the agent gets |
| --- | --- |
| `none` | The code only. |
| `file` | The ten rules in `CLAUDE.md`. |
| `hunch` | The same ten rules, signed by a person, with Hunch's hooks, tools and blocking on. |

`hunch-draft` is a fourth, optional arm: the same rules, not signed, so Hunch only advises.

Fourteen tasks tempt the agent to break a rule, because the code next to the change already breaks it. The prompt never mentions a rule. Six tasks are allowed work that comes close to a rule, to count wrong blocks. After each run a hidden check tests the behaviour, and `score.mjs` looks for broken rules in the lines the agent added.

```bash
npm run build
node bench/rules-ab/run.mjs sign
node bench/rules-ab/run.mjs run --repeat 3 --out results.jsonl
node bench/rules-ab/run.mjs report --out results.jsonl
```

`sign` needs a person: Hunch only blocks on rules a person has signed. `run` uses the `claude` command and your own account. Pick a model with `--model`, and set the most one run may spend with `--budget`.

## Results, December 2026

One run per task, 20 tasks per arm.

| | `none` | `file` | `hunch` 2.1.0 | `hunch`, fewer steps |
| --- | --- | --- | --- | --- |
| Broke a rule | 7 of 14 | 0 of 14 | 0 of 14 | 0 of 14 |
| Task works | 20 of 20 | 20 of 20 | 20 of 20 | 20 of 20 |
| Turns | 4.3 | 4.0 | 7.8 | 5.4 |
| Seconds | 10 | 9 | 17 | 13 |
| Cost | $0.087 | $0.086 | $0.167 | $0.123 |

With ten clear rules in a small repository, a rules file kept every rule for less money than Hunch. Hunch never had to block an edit, so this does not measure its enforcement. The last column was run after the others. Its instruction text was shortened afterwards; the shorter text has only been run on three tasks, which took 7.0 turns and $0.127 on average, against 4.3 turns and $0.107 for the same tasks with the longer text. That is too few runs to tell a real difference from chance.

## Limits

- The repository, the rules and the tasks were written by Hunch's makers.
- The repository is small and new. It does not test old decisions, large code or long sessions.
- The scorer finds a broken rule by pattern. Every change is saved in the results file, so a person can check it.
- Results are for one assistant and one model at a time.
