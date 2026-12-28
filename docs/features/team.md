# Team

Everybody's assistant works from the same memory.

## Two ways

| | Memory in the code repository | One shared memory |
| --- | --- | --- |
| Where it is | In `.hunch/`, next to the code | In a private git repository of its own |
| When a teammate gets it | When your branch reaches theirs | Within about a minute |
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

Use one repository for each project. Hunch refuses to connect a second project to the same memory, because its assistant would be told the first one's reasons.

Each teammate, once per machine:

```console
$ hunch shared --trust
✓ trusted the team memory store on this machine
✓ connected …
$ hunch init
```

Hunch connects to a repository named in a project only after you said so with `--trust`. Until then none of the team's memory is shown. Once you have committed in the project, your assistant tells you so one time. Then restart the assistant.

## Day to day

There is nothing to do. What one person saves is pushed to the shared memory, and the others' assistants get it when a session starts, or about a minute later in a session that is already running. If you were offline, it goes along with the next save, and `hunch sync` sends it now. `hunch sync` also says so when the shared memory can't be reached.

```console
from your team … "Should the cart survive signing out?" (dana, just now; being considered, not agreed)
```

## Submodules and repositories inside a project

A submodule with its own Hunch memory is answered from that memory, also when you work from the main project. Its rules arrive when you edit its files or run a command there, a blocking rule in strict mode stops the edit, and `hunch why vendor/lib/src/date.ts` shows both what the main project and what the submodule says. The same goes for another repository inside the project's folder in which you use Hunch yourself; somebody else's clone that lies there isn't asked. There is nothing to set up.

## Sparse checkouts

If you check out only a few folders of a big repository, Git leaves out `.hunch/` too. Hunch then says that the memory is there but left out. `hunch init` adds the memory and the assistants' folders to your sparse checkout and leaves your team's settings as they are. To do it yourself: `git sparse-checkout add .hunch .claude`.

## Worktrees and branches

If you work in several copies of the project, let Hunch make them:

```console
$ hunch worktree ../shop-fix -b fix/count
✓ worktree created → ../shop-fix (new branch fix/count)
  ✓ memory shared via the git common dir — this worktree sees the same decisions / bugs / constraints
```

When the memory is in the code repository, the new copy has what its branch has committed.

### Remove one

```bash
hunch worktree remove ../shop-fix
```

Git refuses to remove a worktree that holds a record nobody committed, and `git worktree remove --force` deletes it. This command saves such records first, in Git's folder of your project, checks each copy, and only then lets Git remove the worktree. The branch stays.

- It shows what goes before anything does. `--dry-run` only shows it.
- Ignored files of yours, such as `.env`, `dist` or `data`, are not saved. It lists them and needs a person's yes. `node_modules` needs none, because an install brings it back.
- If Hunch changed committed files there, such as its block in `CLAUDE.md`, it saves the changed version and also needs a yes.
- It refuses while you have work of your own there: changes that are not committed, new files, a line you wrote in `CLAUDE.md`, a locked worktree, a commit no branch has, a link to a folder outside it, or another repository or worktree inside it, also in an ignored folder.
- If anything changes while it runs, or a program has a file open there on Windows, the worktree stays.
- While it runs, the folder is called `../shop-fix.hunch-removing`. If it was cut short, run the same command again.

`hunch worktree records` lists what was saved, with its branch and commit. `--show <id>` prints one, `--restore <id>` brings it back into the copy you are in, and never over another version. Saved records are never deleted by themselves; `--forget <id>` does it, and needs a person.

One gap is left on macOS and Linux: a program that already works inside the folder can write a file there in the moment between the last look and the removal, and Git deletes that file with it. Close your assistant and terminals in that worktree first. Windows doesn't let the folder go while a program uses it.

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

- Access to the shared memory is access to its git repository. Hunch has no user list of its own. Who may sign rules can be limited: see [Who may sign](sign-off.md#who-may-sign).
- The [pull request check](hunch-guard.md#in-a-team) doesn't read the shared memory, so it doesn't see who signed there. It does watch the list of who may sign. That section shows how to keep the rules in the code repository.

## Common problems

**A teammate sees "memory isn't connected".** They run `hunch shared --trust`, then `hunch init`. `hunch init` alone sets up their copy, but doesn't connect the memory.

**"This is the memory of another project".** Make an empty repository for this project and use its address.

**"This repository already has a shared memory".** You ran `hunch shared` without `--trust`. Add it.

**"Your team's memory has a new address".** Somebody connected the project to another repository. Ask them if that is right. If it is, rename the folder the message names and run `hunch shared --trust`. Keep the renamed folder if the message said that something in it never reached the team, and delete it otherwise.

**"Store is unavailable or tracks a different remote".** The folder with the shared memory is not the one this project names. Look into the folder `.hunch-private` in the project. If it holds nothing you need, delete it and run `hunch shared --trust`.

**`CLAUDE.md` and `AGENTS.md` change on every machine.** Somebody connected the shared memory and didn't commit these files with it. Run `hunch grounding --refresh` once and commit both.
