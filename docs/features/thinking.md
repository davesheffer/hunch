# Thinking

A place for what you are still weighing. Hunch keeps a thought apart from decisions, so nobody mistakes it for something agreed.

## When you use it

- You stop for the day in the middle of a choice.
- A colleague works on the same thing and should know which way you lean.
- You ruled out one way and don't want to try it again tomorrow.

## In chat

> I'm not sure whether the cart should survive signing out. I lean towards keeping it by e-mail address. Keeping the session alive is out, because signing out has to end it.

Your assistant saves the question, what you consider, which way you lean and what you ruled out. It saves a summary and never the conversation itself.

The next time you work on that subject or that file, your assistant hears once where you stopped. You go on from there, without going through what you ruled out again.

Changed your mind about something you ruled out? Say so, and it counts again.

When you decide, say so. Your assistant then writes the decision and closes the thought. When Hunch can't tell whether a decision answers an open thought, the thought stays open and your assistant is asked about it. If you throw the decision away later, the thought is open again.

> Forget the idea of keeping the cart.

That drops a thought. When no saved thought is clearly the one you mean, nothing is dropped and your assistant sees which ones are open.

## In the terminal

```console
$ hunch thoughts
Should the cart survive signing out? [being considered, not agreed]
  dana, just now, on main
  considering: keep it by e-mail address, or in the browser
  leaning: by e-mail address
  ruled out: keep the session alive. Why: signing out has to end it
  files: src/checkout.js
```

`hunch thoughts src/checkout.js` shows only what concerns that file. `--all` includes thoughts that were settled or dropped.

`hunch` counts what is not decided yet.

## Settings

| Setting | Effect |
| --- | --- |
| `hunch switches save_nudge off` | After a long talk from which nothing was saved, Hunch asks the assistant once to save a summary. This stops that |
| `hunch switches chat_notes on` | Keeps the conversation on this machine until your next commit, so the saved decision knows the reason |

## In a team

With a [shared memory](team.md), a colleague's assistant hears about your thought when it works on the same subject. It is told that this is being considered and not agreed:

```console
from your team … "Should the cart survive signing out?" (dana, just now; being considered, not agreed)
```

To keep your thoughts to yourself, [work privately](private-work.md).

## Limits

A thought can't be written by a terminal command. Tell your assistant.

After 30 days without a word a thought is no longer brought up by itself. `hunch thoughts` still shows it.
