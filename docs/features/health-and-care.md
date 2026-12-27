# Health and care

Keeps Hunch and the memory in good order.

## Put everything in order

```console
$ hunch sync
🧠 hunch sync in shop

  ✓ Got your team's latest memory
  ✓ Corrected 2 file names after a move

  Needs you:
  • A document still names a replaced decision: docs/cart.md, line 3: follows dec_e290237499, …
```

`hunch sync` does what has only one right answer: it gets and sends your team's memory, adds commits that were missed, corrects the names of moved files puts records together that a Git merge left with two versions in them, and updates the documents Hunch writes itself. What needs a choice it tells you, and leaves alone. In the folder above your projects it goes through all of them.

You rarely need to type it. Once a day Hunch looks for documents and files that still follow a replaced decision. When there is one, your assistant tells you once, at the end of its answer, and offers to fix it. `hunch switches daily_check off` stops that.

`hunch` alone shows what it remembers, what it did this week and what needs you. It shows only what was counted.

## Is it working?

| Command | Answers |
| --- | --- |
| `hunch doctor` | Is everything set up, and what repairs it? |
| `hunch status` | What is enforced, what waits for you, and what is out of date? |
| `hunch integrations check` | Does each assistant really get the memory? |
| `hunch signoff --list` | Is something waiting for me? |

```console
$ hunch doctor
🧠 Hunch 2.4.0 in shop: 1 thing to put right
  ⚠ Hunch's Git hooks don't run at your commits: post-commit, post-merge
      → hunch init
Every check: hunch doctor --details
```

When all is well it says so in a few lines.

## Is the memory still true?

Files are renamed, decisions replaced, documents forgotten. Hunch finds the places that no longer match:

```console
$ hunch drift
· [doc-names-replaced] docs/cart.md — line 3: follows dec_e290237499, which was replaced by dec_a97788f0df …
  Heal: bring the text in line with the current decision and name that one instead.
1 finding(s).
```

| Command | What it does |
| --- | --- |
| `hunch drift` | List what doesn't match, rules whose files are all gone and topics with two current decisions included, with what to do about each. Fails for such a topic and when a document or file follows a replaced decision, so it can run in CI |
| `hunch drift --stale` | Records whose files changed since they were last checked |
| `hunch drift --resync` | Draft the decisions among those again from their commits, with your assistant |
| `hunch repair-ref <id> --from old.js --to new.js` | Correct a file name in a decision |

**When you rename a file or a folder,** its rules, decisions and past bugs go with it. They hold for the new name at once, and the commit that renames also corrects the records. When a teammate without Hunch did the renaming, your copy is corrected after the pull. If most of a folder moved to one new place and a file or two stayed, a rule for the folder covers both places from then on. If the files went to several places, Hunch doesn't guess: `hunch sync` names the rule and where its files went, and you say where it belongs.

**When a change is reverted,** what was decided about that work goes with it. Rules and decisions about other files that only travelled in the same commit stay. In a copy where they are missing, `hunch sync` brings them back and says so. It also names a rule about the reverted files, with the command that brings it back if it still holds.

**When a saved record is damaged,** by conflict markers or a mistyped value for example, Hunch can't use it. `hunch`, `hunch sync` and `hunch doctor` all say so. `hunch doctor` says what is wrong in each file and gives the command for the last good copy. Nothing is overwritten until you do it.

In chat: `/heal`, or "check whether our documents still match the decisions".

## Look for problems

`/audit` in Claude Code lets your assistant look through the code and save what it finds, with evidence. `hunch findings` shows the list.

When one is solved, say so in the commit, next to its id. Hunch settles it with your next commit, or at once with `hunch sync`:

```console
$ git commit -m "fix: hide the session token (fnd_251beba8aa)"
$ hunch sync
  ✓ Settled finding fnd_251beba8aa, fixed by commit 4be1c0d2: "a.js leaks the session token into the log"
```

- `fixes fnd_…`, `closes fnd_…` and `resolves fnd_…` work too, anywhere in the message. "Partly fixes" and a mere mention settle nothing. You can also just tell your assistant.
- When that commit is reverted, the finding is open again.
- When memory is kept outside the repository, the finding is settled once the fix is on the main branch.
- When the file changed since somebody last looked, and no commit says it is fixed, your assistant reads the date with the finding and that it should look again.

`hunch fragile` lists the parts that change often, are used in many places and had bugs.

## Update and remove

`hunch update` brings everything to the latest version, `hunch uninstall` takes it away. Both are explained in [Start](../start.md#update).

## Limits

- Hunch changes neither your code nor the documents you wrote. It tells your assistant what is out of date.
- The daily check tells you in every assistant that shows Hunch's messages, so not in Windsurf. In a cloud session it mentions only what was replaced in the last week.
- "This week" counts what reached an assistant on this machine.
- It finds a contradiction only where a record names a file or a topic.
- `hunch compact` shows old drafts. It can't delete them yet.

## Common problems

**"config.json cannot be parsed".** There is a typing error in `.hunch/config.json`. Nothing is saved until it is repaired. The message names the line.

**"This project asks for Hunch … or newer".** Your team set the oldest version that may save here. Run `hunch update`. Until then you can read the memory, and nothing you save is kept.

**A teammate still has an older Hunch.** What a newer version saved in a record stays there when a later version of yours changes it. When an older one dropped the English line of a record in another language, `hunch sync` brings it back from Git.
