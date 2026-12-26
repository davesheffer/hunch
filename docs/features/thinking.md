# Thinking

A place for what you are still weighing. Hunch keeps a thought apart from decisions, so nobody mistakes it for something agreed.

## When you use it

- You stop for the day in the middle of a choice.
- A colleague works on the same thing and should know which way you lean.
- You ruled out one way and don't want to try it again tomorrow.

## In chat

> I'm not sure whether the cart should survive signing out. I lean towards keeping it by e-mail address. Keeping the session alive is out, because signing out has to end it.

Your assistant saves the question, what you consider, which way you lean and what you ruled out. It saves a summary and never the conversation itself.

When you decide, say so. Your assistant then writes the decision.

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
