# Team

Everybody's assistant works from the same memory.

## Two ways

| | Memory in the code repository | One shared memory |
| --- | --- | --- |
| Where it is | In `.hunch/`, next to the code | In a private git repository of its own |
| When a teammate gets it | When your branch reaches theirs | A moment after it is saved |
| Who can read it | Everyone who can read the code | Everyone who can read that repository |
| Setup | None | One command per person |

Start with the first. Choose the second when your code is public, when you work on many branches at once, or when decisions should be known before the merge.

## Set up a shared memory

Make an empty private repository. Then, in the project, before you run `hunch init`:

```bash
hunch shared --repo git@github.com:acme/shop-memory.git
hunch init
git add -A
git commit -m "Set up Hunch with a shared memory"
git push
```

If the project already has memory, `hunch shared --repo <address> --migrate` moves it there.

Each teammate, once per machine:

```console
$ hunch shared --trust
✓ trusted the team memory store on this machine
✓ connected …
$ hunch init
```

Hunch connects to a repository named in a project only after you said so with `--trust`. Until then it tells you that a team memory is waiting. Then restart the assistant.

## Day to day

There is nothing to do. What one person saves is pushed to the shared memory, and the others' assistants hear about it at their next prompt. If you were offline, `hunch shared --sync` sends it now.

```console
from your team … "Should the cart survive signing out?" (dana, just now; being considered, not agreed)
```

## Worktrees and branches

If you work in several copies of the project, let Hunch make them:

```console
$ hunch worktree ../shop-fix -b fix/count
✓ worktree created → ../shop-fix (new branch fix/count)
  ✓ memory shared via the git common dir — this worktree sees the same decisions / bugs / constraints
```

| Command | What it does |
| --- | --- |
| `hunch workspaces` | Which worktrees are open, on every machine |
| `hunch branches` | Which branches are merged, pushed or have unsaved changes |
| `hunch workspaces prune` | Which of them are safe to delete. It only lists them until you add `--apply` |
| `hunch workspaces label laptop` | Give this machine a name |

```console
$ hunch workspaces
MACHINE        WORKTREE        BRANCH  DIRTY  CHANGED   LAST COMMIT  SEEN
laptop (this)  /work/shop      main    -      0         7m ago       live
laptop (this)  /work/shop-fix  fix     -      0 (here)  7m ago       live
```

In chat: "Which branches can I delete?"

If you and another worktree change the same file, your assistant is told.

## Settings

`workspaces` and `memory` in [Settings](../settings.md#memory).

## Limits

- Access to the shared memory is access to its git repository. Hunch has no user list of its own.
- The [pull request check](hunch-guard.md#in-a-team) doesn't read the shared memory. That section shows how to keep the rules in the code repository.
- A branch that was merged by moving the main branch forward ("fast-forward") shows "no commits of its own", and is not offered for deletion.

## Common problems

**A teammate sees "memory isn't connected".** They run `hunch shared --trust`, then `hunch init`.

**"Store is unavailable or tracks a different remote".** This happens after a plain `hunch shared` before the store was trusted. Look into the folder `.hunch-private` in the project. If it holds nothing you need, delete it and run `hunch shared --trust`.

**`CLAUDE.md` and `AGENTS.md` change on every machine.** The project was set up before the shared memory was connected. Run `hunch init` once more and commit both files.
