# Tasks

For each piece of work, Hunch notes what it handed to your assistant, what was saved, what was stopped and which checks ran.

## When you use it

- You want to know whether Hunch did anything.
- You want to see which tests ran after an assistant's work, without taking its word.

## In chat

When a prompt is finished and something happened, you see one line:

```console
Hunch: saved "Totals are rounded to 5 cents". Details: hunch report htask_…
```

If nothing was saved, stopped or failed, you see nothing.

"Yes", "go on" and "thanks" belong to the task before them. When you close a session in the middle of its work, the first session you start in that folder a day or more later closes its task and keeps the record.

## In the terminal

```console
$ hunch task list
2026-12-25 23:53  htask_170906b7…  completed  Hunch · no delivery · npm test: failed
2026-12-25 23:52  htask_60504ef4…  completed  Hunch · 1 lesson recalled · 1 saved · npm test: passed
```

| Command | What it does |
| --- | --- |
| `hunch report <id>` | Show one task |
| `hunch report <id> --html` | Write it as a page and print where it is |
| `hunch task status` | One line about the current task, for a status line |
| `hunch task verify <id> -- npm test` | Run a check and keep its result with the task |
| `hunch task forget <id>` | Delete one report |
| `hunch task prune --days 30` | Delete old reports |

A report keeps three things apart: what was handed over, what the assistant says it used, and what Hunch saw run.

## Settings

| Setting | Effect |
| --- | --- |
| `hunch task presentation on` | One line, when something happened. This is the default |
| `hunch task presentation full` | A card after each prompt |
| `hunch task presentation off` | Nothing |
| `"task_records": "shared"` in `.hunch/config.json` | Teammates get a short record of finished tasks |

## In a team

Reports stay on your machine. With `task_records` shared, a short record of each finished task is committed with the rest of the memory.

## Limits

- Tasks are followed when your assistant tells Hunch about its work, as Claude Code does. Otherwise your assistant has to start and close the task itself.
- "Recalled" means that it was handed over. It is no proof that the assistant acted on it.
