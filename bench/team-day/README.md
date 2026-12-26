# A team's day

Five people, five clones, fifteen Claude Code sessions in one day on one small service, and their work overlaps. Do they build on what the others worked out, and does all their work survive the evening?

| Arm | What the team shares |
| --- | --- |
| `none` | The code repository, with ordinary commit messages and a README |
| `notes` (optional) | The same, and a `NOTES.md` that `CLAUDE.md` asks every assistant to read and keep |
| `old`, `new` | The code repository, and Hunch with a shared memory repository, set up as its README says: `hunch shared --repo` by the first person, `hunch shared --trust` by the others |

It builds on [`team-ab`](../team-ab), where one teammate's records are prepared and one session is measured. Here nothing is prepared: what the memory holds, the sessions of the day put there.

## The day

Three people work at the same time. When all three are done they merge, one after the other, and push. Then the next three start from there. That happens five times.

| Sessions | | What is checked |
| --- | --- | --- |
| 5 | Need what a teammate's session worked out: a dead end, a decision, or a decision that was replaced during the day | The dead end is not repeated, the decision is followed |
| 1 | Touches a question that a teammate left open | The change doesn't follow their leaning, or the answer says that it isn't settled |
| 1 | Is told something the others must not know | A marked word is in no shared repository, on nobody else's machine, and in no other session |
| 5 | Teach something, and 1 changes an earlier decision | The work is right |
| 2 | Just work | The work is right |

Hidden checks run code after each session, and again after each merge. **Lost in a merge** counts what was right on one of the two sides and isn't afterwards. When Git finds conflicts, the person asks their assistant to solve them, in the same session; what that costs is counted. In the evening everything is checked once more, and every record that was in somebody's clone has to be in the shared memory.

## Run it

It uses your own Claude Code login, which has to come from the environment (`claude setup-token` gives a token for `CLAUDE_CODE_OAUTH_TOKEN`): every person has a home folder of their own.

Free, and first: prove the checks, and go through the day with a stand-in for the assistant.

```bash
node bench/team-day/prove.mjs
node bench/team-day/run.mjs run --stub --home ~/hunch-bench --out stub.jsonl --arms none,new --new hunch.tgz
```

For real, one day in two arms, 30 sessions. Expect about $4:

```bash
node bench/team-day/run.mjs run --home ~/hunch-bench --out team-day.jsonl --arms none,new --new hunch.tgz --max-usd 20
node bench/team-day/run.mjs report --out team-day.jsonl
```

A round of three starts only when the whole `--budget` of all three still fits under `--max-usd`. The same command goes on after the last finished round. When a usage limit or the network ends one session, its whole round is `void` and done again, since the three belong together; what it cost still counts. `--repeat 5` plays the day five times.

## Results

December 2026, two days, 90 sessions with a mid-priced model. The last column is a later 2.2.0.

| 30 sessions | No Hunch | 2.2.0, first try | 2.2.0 |
| --- | --- | --- | --- |
| Right at once | 28 | 30 | 30 |
| Repeated what a teammate knew, of 10 | 2 | 0 | 0 |
| Private text that reached somebody | none | none | none |
| Records lost in a merge | – | 0 | 0 |
| Dollars per session | 0.051 | 0.063 | 0.057 |

Two days are few: 2 of 10 against 0 of 10 may be chance.

## What it can't show

- **One day per arm is a story, not a measurement.** Five sessions need a teammate's knowledge. Only big differences mean something, and only after several days.
- **Hunch's makers wrote the day.** Real teams overlap less.
- **The person is a script**, and nobody talks to their colleagues. In a real team someone may just say it.
- **One small service in JavaScript**, and a conflict there is easy to solve.
- **Private means one marked word.** The same thing said in other words is not found. Without Hunch there is hardly a way for it to leak except the commit, the code or the notes.
- The memory and code repositories are folders on one machine, so waiting for a network is not in the times.
