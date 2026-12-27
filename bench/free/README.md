# What can be measured without a model

Speed, text, and whether the right memory is found. No model runs, so it costs nothing and gives the same answer each time.

```bash
node bench/free/speed.mjs <hunch cli.js> <copy of a project> <file in it>
node bench/free/session.mjs <copy of a project> <file in it> <hunch cli.js> [<another cli.js>]
node bench/free/find.mjs <hunch cli.js> out.json <memory folder of a real-repos home>
```

## Is the right memory found?

The 60 lessons of [`mistakes`](../mistakes), saved among 586 records Hunch learned from the commits of 26 public projects: 646 in all.

| Of 60 | 2.2.0 | 2.3.0 |
| --- | --- | --- |
| Reached the assistant by itself, with the message or at the edit | 60 | 60 |
| ... already with the message, before any work | 35 | **44** |
| Asked with the words of the task: first in the list | 44 | 44 |
| ... among the first three | 51 | 51 |
| Characters with the message, on average | 2,011 | 1,637 |
| Characters at the edit, on average | 249 | 173 |

Neither says at the edit what it said with the message. 2.1.0 reached 60 of 60 too, 29 of them with the message, with 641 characters at each edit; that was among other records.

## Does it notice when something rejected comes back?

80 decisions in eight languages, CSS and DevOps files, 371 changes: 182 bring back what was rejected, 189 only look like it. Whoever built the feature did not see the cases.

| | Noticed | False alarms |
| --- | --- | --- |
| 2.1.0 | 0 of 182 | 0 of 189 |
| 2.2.0 | 148 of 182 | 5 of 189 |
| 2.3.0 | 178 of 182 | 0 of 189 |

2.1.0 noticed only what had been written down as an exact pattern. The decisions here say it in words, as people do. The cases are kept out of this repository, so that nobody tunes to them.

For 2.3.0 the misses of that exam were read and fixed, so its number there says little. Six more exams followed, each written by somebody else about other decisions. The first try is the honest one; after it the misses were read and what was wrong in general was fixed.

| 2.3.0 while it was built | First try: noticed | False alarms | Now: noticed | False alarms |
| --- | --- | --- | --- | --- |
| Second exam | 79 of 91 | 4 of 90 | 79 of 91 | 0 of 90 |
| Third | 89 of 114 | 9 of 120 | 104 of 114 | 0 of 120 |
| Fourth | 77 of 92 | 3 of 120 | 82 of 92 | 0 of 120 |
| Fifth | 87 of 104 | 8 of 120 | 95 of 104 | 0 of 120 |
| Sixth | 83 of 109 | 4 of 120 | 93 of 109 | 0 of 120 |
| Seventh | 83 of 106 | 1 of 120 | 90 of 106 | 0 of 120 |

So expect about eight in ten on decisions of your own, and a false alarm about once in a hundred look-alikes. 2.2.0 noticed 71 of 91 in the second exam, with 3 false alarms in 90.

The 116 decisions of the first two exams, held against 237 real commits of Axios, Express, Mocha and Stylelint, which never made them, spoke up 6 times. Each time the line did hold what the decision had turned down.

## How long does it take?

Median milliseconds on Linux, 4 cores, a project with 651 records, both versions measured the same evening. Normally a background process answers the hooks; without it is the slow case.

| | 2.2.0 | 2.3.0 | 2.2.0, background process | 2.3.0, background process |
| --- | --- | --- | --- | --- |
| Start of a session | 280 | 255 | 152 | 131 |
| Message | 580 | **337** | 385 | **182** |
| Edit | 260 | 275 | 116 | 133 |
| End of a turn | 102 | 101 | 38 | 40 |
| `hunch check` | 238 | 225 | | |
| `hunch query` | 282 | 265 | | |
| Search by the assistant | 27 | 28 | | |
| Tool list, characters (19 tools) | 13,920 | 13,954 | | |

An edit takes 15 milliseconds longer because more is looked at there: the folder's memory, notebooks, scripts, several files at once. 2.1.0 needed 200 for a start, 640 for a message and 300 for an edit, and its tool list was 31,322 characters.

### A whole short session, 2.3.0 and 2.4.0

Start, one message, a file read, an edit, a test, the end: what a person waits for in all, added up. Medians of 3 rounds in turn, 27 December 2026, on a quiet machine about a third slower than the one above, so compare the columns with each other and not with that table. `session.mjs` measures it.

| Milliseconds | 2.3.0 | 2.4.0 | 2.4.0 with a recent Claude Code |
| --- | --- | --- | --- |
| Project with 651 records: first message | 346 | **196** | 203 |
| ... the whole session | 1,373 | 1,241 | **919** |
| Small project: first message | 148 | 116 | **115** |
| ... the whole session | 984 | 924 | **570** |

- **A recent Claude Code** (2.1.354 or later) asks Hunch's running server about commands and finished steps, so no program is started for them. `hunch init` and `hunch update` set that up.
- **Without the background process** 2.4.0 is no faster than 2.3.0: 2 to 5% slower over two rounds, within what the machine varies by.
- **Commands** are a little faster: `hunch check` 286 against 313, `hunch query` 341 against 359.
- **What it finds and what it notices** is the same as in 2.3.0, exam by exam.

## A huge project

Kubernetes: 32,133 files, 224,756 symbols. 2.1.0 could not set it up; it ran out of memory.

| | 2.2.0 | 2.3.0 |
| --- | --- | --- |
| `hunch init` | 124 s, 1.1 GB | 119 s, 1.0 GB |
| Start of a session | 115 ms | 232 ms |
| Message | 226 ms | 232 ms |
| Edit | 651 ms | **237 ms** |
| End of a turn | 101 ms | 103 ms |

2.4.0 takes as long as 2.3.0 here (measured again side by side: 290 and 288 for a start, 277 and 277 for a message, 288 and 286 for an edit).

The start takes longer than in 2.2.0, once per session, because the project's documents are looked through for specifications.

## What it can't show

- **Finding is not using.** Whether the assistant acts on what it gets is what the other benches ask.
- **The lessons are well written**, one per file. Real records are messier.
- One machine. Windows is slower: a commit takes about 2.6 seconds there.
