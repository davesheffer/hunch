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

### First round, incomplete

25 December 2026, twelve tasks from Fastify, Undici, ESLint and webpack. Six of nineteen sessions were cut off by a time limit of ten minutes, which was too short for Undici's tests, and five were not started. They are not counted. Both arms finished six tasks:

| | Code and history | Hunch |
| --- | --- | --- |
| Passes the project's tests | 3 of 6 | 2 of 6 |
| Dollars per task | 0.49 | 0.50 |
| Seconds per task | 157 | 127 |

Too few to say anything about accuracy. In the one task that differs, both changes work; the project's test wants the error to mark the key only, and Hunch's arm marked the whole property. Nobody looked outside. Learning from 15 to 20 commits cost about 4 cents per task.
