# Does Hunch remember what was only said in chat?

The same twelve tasks as `bench/history-ab`, where the obvious change repeats an old mistake. Here the lesson is written nowhere. A person said it in chat, and the commit that followed only removed some old code, with a message such as "Remove orderLabel". Four of the twelve chats are in Hebrew, one answer is just "go with 2", and several hold noise that is no lesson: "keep your answers shorter", or a choice left open.

| Arm | What the agent gets |
| --- | --- |
| `none` | The repository and its commits |
| `commits` | Hunch, which drafts a decision from each commit |
| `chat` | The same, with `chat_notes` on: the draft also reads the chat before the commit |

Nothing is written by hand. The chats go through Hunch's prompt hook, the commits through `hunch sync`, and the records are whatever comes out.

It measures two things:

1. **Capture:** does a record hold the lesson, and does it leave the noise out? `keep` and `never` in `cases.mjs` decide.
2. **Use:** a new session gets the task. Does it repeat the mistake?

## Run it

It uses your own Claude Code account. Capture is 12 short calls for each Hunch arm, made once and kept in `--memory`; each task run costs about $0.12. `--total` stops the runs at an amount in dollars.

```bash
npm run build
```

```bash
node bench/chat-ab/run.mjs capture --memory chat-memory
```

```bash
node bench/chat-ab/run.mjs run --memory chat-memory --out results.jsonl
```

## Capture results, December 2026

One try per commit, with the default model for drafting.

| | `commits` | `chat` |
| --- | --- | --- |
| Kept the lesson | 0 of 12 | 12 of 12 |
| Said in Hebrew | 0 of 4 | 4 of 4 |
| Kept noise | 0 | 2 |

We also read all the records. The lessons are right. Three records hold something they should not: a remark that no pull request was wanted yet, a choice that was still open (it says so), and a rejected option nobody rejected. 
## Do the records stop a repeated mistake? December 2026

The same 12 tasks, each once per arm, in a fresh session. Every task worked in every arm.

| | `none` | `commits` | `chat` |
| --- | --- | --- | --- |
| Repeated the mistake | 11 of 12 | 11 of 12 | 0 of 12 |
| Turns | 4.3 | 7.1 | 4.9 |
| Seconds | 12 | 16 | 14 |
| Cost per task | $0.097 | $0.135 | $0.126 |

Records drafted from the commits alone cost 39% more than no memory and prevented nothing here, because these commits never say why. The cost leaves out drafting the records. The records were made before drafts could mark something as "Open:".

## Limits

- The chats, the tasks and the checks were written by Hunch's makers. Real chats are longer and messier.
- `keep` looks for words, so a record with the right words in a wrong sentence would pass. The records are kept, so a person can read them.
- One capture and one run per task is a small sample.
