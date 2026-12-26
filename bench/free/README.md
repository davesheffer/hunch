# What can be measured without a model

Speed, text, and whether the right memory is found. No model runs, so it costs nothing and gives the same answer each time.

```bash
node bench/free/speed.mjs <hunch cli.js> <copy of a project> <file in it>
node bench/free/session.mjs <copy of a project> <file in it> <hunch cli.js> [<another cli.js>]
node bench/free/find.mjs <hunch cli.js> out.json <memory folder of a real-repos home>
```

## Is the right memory found?

The 60 lessons of [`mistakes`](../mistakes), saved among 591 records Hunch learned from the commits of 26 public projects: 651 in all.

| Of 60 | 2.1.0 | 2.2.0 |
| --- | --- | --- |
| Reached the assistant by itself, with the message or at the edit | 60 | 60 |
| ... already with the message, before any work | 29 | 33 |
| Asked with the words of the task: first in the list | 44 | 44 |
| ... among the first three | 51 | 51 |
| Characters at the edit, on average | 641 | 264 |

2.2.0 doesn't say at the edit what it said with the message, so half of its edits bring nothing.

## Does it notice when something rejected comes back?

80 decisions in eight languages, CSS and DevOps files, 371 changes: 182 bring back what was rejected, 189 only look like it. Whoever built the feature did not see the cases.

| | Noticed | False alarms |
| --- | --- | --- |
| 2.1.0 | 0 of 182 | 0 of 189 |
| 2.2.0 | 148 of 182 | 5 of 189 |
| 2.3 (in development) | 158 of 182 | 2 of 189 |

2.1.0 noticed only what had been written down as an exact pattern. The decisions here say it in words, as people do. The cases are kept out of this repository, so that nobody tunes to them.

For 2.3 the misses of that exam were read and fixed, so its number there says little. A second exam was written by somebody else and not looked at: 36 other decisions, 181 changes.

| | Noticed | False alarms |
| --- | --- | --- |
| 2.2.0 | 71 of 91 | 3 of 90 |
| 2.3 (in development) | 79 of 91 | 4 of 90 |

All 116 decisions together, held against 215 real commits of ESLint, Fastify, Undici and webpack, which never made them, spoke up 4 times. Each time the line did hold what the decision had turned down.

## How long does it take?

Median milliseconds on Linux, 4 cores, a project with 651 records. The background process is off, so this is the slow case; with it an edit takes about 180 in both.

| | 2.1.0 | 2.2.0 |
| --- | --- | --- |
| Start of a session | 200 | 310 |
| Message | 640 | 580 |
| Edit | 300 | 310 |
| Commit | 265 | 310 |
| `hunch query` | 255 | 330 |
| Search by the assistant | 8 | 40 |
| Tool list, characters | 31,322 (23 tools) | 13,920 (19 tools) |

2.2.0 starts later because it writes the rule files that save repeated text afterwards. Search and commit take a little longer because Hunch now checks which decisions still stand on this branch.

## A huge project

Kubernetes: 32,133 files, 224,756 symbols.

| | 2.1.0 | 2.2.0 |
| --- | --- | --- |
| `hunch init` | stops, out of memory | 124 s, 1.1 GB |
| Update after a commit, in the background | – | about 33 s |
| Edit | – | 0.77 s |
| Commit | – | 0.8 s |

## What it can't show

- **Finding is not using.** Whether the assistant acts on what it gets is what the other benches ask.
- **The lessons are well written**, one per file. Real records are messier.
- One machine. Windows is slower: a commit takes about 2.6 seconds there.
