# Quiet git

Memory lives in git. This page is about how it gets there without filling your history.

## See where you stand

```console
$ hunch quiet
Hunch in this repository's git history:
  commits, last 30 days: 0 of 3 non-merge commits were made by Hunch
  separate commits:      no, memory rides your next commit
  derived code graph:    not committed
```

If Hunch adds more than you like, it says so and suggests a better way.

## Choose a way

| Way | What happens | Good for |
| --- | --- | --- |
| **With your next commit** | Hunch makes no commits. New memory joins your next one | Most projects. A new project starts this way |
| **One per milestone** | One commit when a piece of work is finished, never on the main or a deployment branch | People who want code and memory in separate commits |
| **After each save** | A commit for every record, never on the main branch | Teams that want each step on its own |
| **Never** | You commit `.hunch/` yourself. A record you leave uncommitted in a linked worktree moves to the main checkout once that branch is merged there, so the worktree can be removed | Full control |

```console
$ hunch quiet --apply --style milestones
✓ Hunch makes one commit when an operation is finished, never on the default or a deployment branch
✓ derived code graph is local
Review and commit: git add .gitignore .hunch/config.json …
```

Use `--style next-commit` for the first way. The others are set with [`auto_commit`](../settings.md#auto_commit).

In chat: "Hunch makes too many commits. Can you make that quieter?"

## Examples

With your next commit, the memory files simply come along:

```console
$ git commit -m "Move the session to the server"
 5 files changed, …
 create mode 100644 .hunch/decisions/dec_4729ea9f4a.json
```

A commit without any change of yours stays empty: `git commit --allow-empty`, which some teams use to start a deployment, takes no memory along.

With milestones you can also say when:

```console
$ hunch milestone coupon
memory committed at this milestone (1 decisions); not pushed
```

The commit is called `hunch: milestone - coupon (1 decisions)`.

## In a team

The choice is in `.hunch/config.json`, so it holds for everybody once you commit it. To stop Hunch's commits on your own machine only, run `hunch init --no-auto-commit`.

With a [shared memory](team.md), records don't touch your code repository at all. They are committed and pushed in the memory's own repository.

## Limits

- Hunch doesn't clean up commits it made earlier.
- `hunch push` pushes your branch, code and memory. Hunch never pushes your code by itself.

## Common problems

**A review check refuses a `hunch: …` commit.** Hunch made that commit after yours, so nobody reviewed it, and Hunch doesn't sign its commits. Run `hunch init` again, or `hunch quiet --apply --style next-commit`, and commit `.hunch/config.json`. From then on memory is part of your own commit, reviewed and signed with it. `hunch init` leaves a setting that somebody chose as it is.

**"goes along with your next commit".** This is the first way at work. Nothing is wrong.

**".hunch/… was changed after Hunch saved it".** You or a program changed the record between saving and committing. It goes along with the commit after this one. There is nothing to do.

**My change to `.hunch/config.json` isn't in the commit.** Hunch takes only records along. A setting you changed waits until you commit it yourself.

**I have files in `.hunch/` after a commit.** Hunch learned something from that commit. It goes along with the next one, or run `git add .hunch` and commit now. When you switch to another branch first, the file is put aside and comes back with the next commit on its own branch.
