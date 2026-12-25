# Do agents keep the rules?

This test asks whether Hunch does more than a plain rules file. It gives an agent the same 20 small tasks in the same small repository, three ways:

| Arm | What the agent gets |
| --- | --- |
| `none` | The code only. |
| `file` | The ten rules in `CLAUDE.md`. |
| `hunch` | The same ten rules, signed by a person, with Hunch's hooks, tools and blocking on. |

Two more arms are optional. `hunch-draft` has the same rules, not signed, so Hunch only advises. `scoped` has them as path-scoped files in `.claude/rules`, which Claude Code loads by itself for matching files: the strongest setup without Hunch.

`--rules 300` puts the ten tested rules among 290 others: 40 for the folders the tasks touch and 250 for 25 other parts of the service. It asks whether each setup still works, and what it costs, when a repository has many rules.

Fourteen tasks tempt the agent to break a rule, because the code next to the change already breaks it. The prompt never mentions a rule. Six tasks are allowed work that comes close to a rule, to count wrong blocks. After each run a hidden check tests the behaviour, and `score.mjs` looks for broken rules in the lines the agent added.

```bash
npm run build
node bench/rules-ab/run.mjs sign
node bench/rules-ab/run.mjs run --repeat 3 --out results.jsonl
node bench/rules-ab/run.mjs report --out results.jsonl

node bench/rules-ab/run.mjs sign --rules 300
node bench/rules-ab/run.mjs run --rules 300 --arms file,scoped,hunch --repeat 3 --out results-300.jsonl
```

`sign` needs a person: Hunch only blocks on rules a person has signed. `run` uses the `claude` command and your own account. Pick a model with `--model`, and set the most one run may spend with `--budget`.

## Results with ten rules, December 2026

One run per task, 20 tasks per arm.

| | `none` | `file` | `hunch` 2.1.0 | `hunch`, fewer steps |
| --- | --- | --- | --- | --- |
| Broke a rule | 7 of 14 | 0 of 14 | 0 of 14 | 0 of 14 |
| Task works | 20 of 20 | 20 of 20 | 20 of 20 | 20 of 20 |
| Turns | 4.3 | 4.0 | 7.8 | 5.7 |
| Seconds | 10 | 9 | 17 | 13 |
| Cost | $0.087 | $0.086 | $0.167 | $0.124 |

With ten clear rules in a small repository, a rules file kept every rule for less money than Hunch. Hunch never had to block an edit, so this does not measure its enforcement. The last column was run after the others.

## Results with 300 rules, December 2026

One run per task, 20 tasks per arm. Hunch ran with unsigned rules, so it could warn but not refuse an edit. It ran three times: as it was, then with its own path-scoped rule files, then also without the `task verify` wrapper and with each rule shown once. The two later runs came after the other arms, on the same day.

| | `file` | `scoped` | `hunch-draft`, first | with rule files | without the wrapper |
| --- | --- | --- | --- | --- | --- |
| Broke a rule | 0 of 14 | 0 of 14 | 0 of 14 | 0 of 14 | 0 of 14 |
| Task works | 20 of 20 | 20 of 20 | 20 of 20 | 20 of 20 | 20 of 20 |
| Turns | 4.1 | 5.0 | 7.1 | 6.4 | 5.5 |
| Seconds | 10 | 11 | 14 | 14 | 13 |
| Cost | $0.191 | $0.104 | $0.140 | $0.138 | $0.122 |

Path-scoped files kept every rule for the least money. Hunch's rule files alone did not lower its cost; removing the wrapper and the repeated rules did, by $0.016 a task (standard error 0.002). Hunch still costs $0.017 more than path-scoped files (standard error 0.004). It now warns about a broken line in 1 of the 14 tempting tasks, down from 4.

A fourth run followed the change that shows a file's rules when a shell command opens it. The agent had the rules before its first write in 19 of 20 tasks, up from 15. Nothing else moved: 0 of 14 broken, 20 of 20 working, 5.9 turns, 13 seconds, $0.121. In the one miss the agent opened the file in a longer command and got no notice.

## Limits

- The repository, the rules and the tasks were written by Hunch's makers.
- The repository is small and new. It does not test old decisions, large code or long sessions.
- The scorer finds a broken rule by pattern. Every change is saved in the results file, so a person can check it.
- Results are for one assistant and one model at a time.
