# Memory

Hunch keeps what a project learns, so that nobody has to explain it twice.

| Kind | Example |
| --- | --- |
| Decision | "Sessions stay on the server", with the reason and what was turned down |
| Rule | "Dates are formatted with Intl, without a date library" |
| Bug | "Prices showed one decimal", with cause and fix |
| Finding | "Checkout accepts a negative count", observed and not fixed yet |

A [thought](thinking.md) is kept apart from these, because it isn't agreed.

## When you use it

- You chose between two ways and don't want to have the discussion again.
- You corrected your assistant and want it to hold next time too.
- You saw a problem that isn't today's work.
- You join a project and want to know why things are as they are.

## In chat

Say it in your own words. Your assistant chooses the right kind.

> Save as a decision: the checkout total is rounded to 5 cents. Rounding each item was off by a few cents.

> Never use a date library here. Remember that.

> Write down that checkout accepts a negative count. We'll fix it later.

In Claude Code a rule is saved without an extra step. Your assistant ends its answer with one line, and Hunch keeps it, as a draft until you [sign it](sign-off.md):

```
Hunch rule: Dates are formatted with Intl, without a date library. Why: the last one doubled the bundle (src)
```

What stands in the brackets is what it covers: a file or folder, several of them (`src/pay.js and src/queue.js`), or `everywhere`. When Hunch can't read the place, it asks your assistant instead of applying the rule to the whole project.

A path means the one in the folder you work in. If you start your assistant or the terminal in `packages/api`, `src/config.ts` and `src/**` are the ones in that package. That goes for what you save and for what you ask. A path that only exists at the top of the repository means that one. If both exist, Hunch takes the one in your folder, says so, and tells you how to name the other.

For a decision that matters, type `/capture` in Claude Code, or ask to be interviewed about it. Your assistant then asks one question at a time: the reason, the alternatives, what would break.

Commits are remembered too. When you commit, Hunch drafts a decision from the message and the change. A commit message that says why gives a good one. A small change with a message like "tweak" leaves nothing behind. The draft is saved as `proposed`. Your assistant can read it, and it blocks nothing. It becomes a decision when you accept it with `hunch review --accept <id>`.

## In the terminal

```console
$ hunch new decision --title "Sessions stay on the server" \
    --text "A session lives on the server and is ended there. The browser only keeps its id." \
    --rejected "Signed tokens in the browser: they stay valid until they expire" \
    --feature sessions --file src/session.js
✓ added decision dec_4729ea9f4a (unconfirmed).

$ hunch record-constraint "Dates are formatted with Intl, without a date library" \
    --scope "src/**" --forbid-dep moment,dayjs

$ hunch new finding --title "Slow start" --text "The first page takes 4 s." --file src/checkout.js
✓ added finding fnd_92e85ab332
```

`--scope` says which files a rule covers. A `!` in front leaves files out: `--scope "src/**,!src/old/**"`.

`--feature` gives a decision a topic. A topic has one current decision, so two can't contradict each other:

```console
$ hunch new decision --title "Cart kept for a week" --text "A cart is kept for 7 days." --feature cart-life
error: topic "cart-life" already has a live decision: dec_e290237499 ("Cart kept for a day"). To replace it: add `--supersedes dec_e290237499`
```

With `--supersedes`, the new decision takes over the topic and the old one becomes history.

Without a topic, Hunch asks. When the new decision takes what another one on the same file turned down, it names that one and the command that replaces it. `hunch sync` and `hunch drift` keep naming the two until one replaces the other, or each has its own topic.

## Change your mind

Nothing is overwritten. The old answer stays readable as history.

| You want to | Command |
| --- | --- |
| Correct the wording | `hunch edit <id> --text "..."` |
| Make a memory in another language easier to find | `hunch edit <id> --english "<one line>"`. Your assistant may add it, and `hunch sync` names the ones without |
| Connect it to a file or a topic | `hunch link <id> --add-file src/cart.js` |
| Replace an old decision by a new one | `hunch new decision --supersedes <old> --title "..." --text "..."` |
| Say that one saved decision replaced another | `hunch supersede <old> --by <new>` |
| Retire a record | `hunch remove <id> --reason "..."` |
| Bring it back | `hunch restore <id>` |
| Say that a rule is wrong | `hunch challenge <id> --reason "..."` |

```console
$ hunch why src/checkout.js
DECISIONS:
  • dec_a97788f0df [accepted] Cart kept for a week
      A cart is kept for 7 days.
  • dec_e290237499 [superseded → dec_a97788f0df] Cart kept for a day
      A cart is kept for 24 hours.
```

Some of these need a person once a record is signed. See [Sign-off](sign-off.md).

## From what you already have

- **Git history:** `hunch backfill --since 90d` drafts decisions from past commits.
- **Pull request reviews:** `hunch review-memory auto --repository acme/shop --dry-run` looks for review comments that could be rules. This uses your assistant.
- **Comments in code:** after `hunch-why:` or `hunch-rule:` in a comment, `hunch capture-comments` saves the text.
- **Decision documents:** see [Designs and documents](designs-and-documents.md).

## In a team

Records are committed with your code or kept in a [shared memory](team.md). When two people change the same record at once, Hunch merges what it can and asks about the rest.

## In any language

Talk to your assistant in your own language. What it saves stays in your words, with one line in English beside it, so a teammate who asks in English finds it too. And when you write in another language, your assistant is told to look in English as well, because your words alone don't find a rule that was saved in English. Records from before 2.3 don't have that line; ask your assistant to save an important one again to add it.

## Limits

- A draft made from a commit knows only what the commit says. It is marked as uncertain.
- Hunch doesn't judge whether a decision is good or a record is true. It shows who wrote it down and whether a person confirmed it.
- A bug record can't be removed. It can be edited.

## Common problems

**Nothing was saved from my commit.** Small changes without an explanation are skipped. Write down why in the commit message, or save the decision yourself.

**The record is not in git.** In a new project it goes along with your next commit. See [Quiet git](quiet-git.md).

**A record says `[secret]`.** The text held something that looks like a password or key. Hunch left it out and told you so. That goes for everything it saves: what you say in chat, what you type, commit messages and the output of a failing test. A record from an earlier version stays as it was, so if a key stands in one, replace the key.

**A warning says "publication risk".** The record holds a path on your machine or one of [your own words](../settings.md#words-that-should-not-be-published), and it would be committed. Change the text, or [keep it private](private-work.md).
