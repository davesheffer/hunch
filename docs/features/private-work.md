# Private work

Keep memory to yourself: for a while, for one record, or for the whole project.

## Work privately for a while

Use this when you try something out and don't want to bother the team yet.

In chat: "Let's work privately from here."

```console
$ hunch work private
✓ Working privately in this clone and its worktrees. New records stay on this machine;
  what was already shared stays shared. Back to shared: hunch work shared
```

| Command | What it does |
| --- | --- |
| `hunch work` | Show whether you work privately, and what is private |
| `hunch work share <id>` | Share one record |
| `hunch work shared` | Stop working privately |

Your assistant can turn private work on. Only you can turn it off or share a record: run the command in your own terminal.

## One private record

In chat: "Save that as a private decision." The record then goes to the [memory outside the repository](#keep-the-whole-memory-elsewhere), if the project has one.

Commands that save something, such as `hunch record-constraint` and `hunch record-bug`, take `--private`.

## Keep the whole memory elsewhere

Use this for a public repository whose reasons should not be public.

```console
$ hunch private --repo git@github.com:acme/shop-private.git
  ✓ migrated public memory → overlay (1 components, 2 edges, 5 symbols, 1 decisions); public store emptied
  ✓ every new record goes to the overlay from now on
  ⚠ what was already committed here stays readable in this repository's git history; Hunch does not rewrite history
```

"Overlay" is Hunch's word for this second memory. Look at the changes and commit them.

Private means private: what was already recorded moves there, and nothing new is committed in this repository. Without `--repo`, the memory is kept in a folder on your machine.

To keep the memory in this repository and only send what Hunch learns from commits and the records marked private, add `--keep-public`. A project whose `.hunch/config.json` already says [which kinds stay public](../settings.md#memory) keeps that choice; `--migrate` moves those out too.

Your assistant and your terminal still see everything, as one memory.

## Private or shared?

`hunch private` and `hunch shared` are the same idea. With `shared`, the address is written into the project, so that teammates can connect. With `private`, only you know it. See [Team](team.md).

## Settings

| Setting | Effect |
| --- | --- |
| `hunch switches resume_private off` | Leave private records out of the reminder when you return to a branch |
| `HUNCH_PRIVATE_DIR` | Use another folder in this terminal |
| `memory` in `.hunch/config.json` | Which kinds of records stay in the repository. See [Settings](../settings.md#memory) |

`hunch memory-policy status` shows where records go now.

## Limits

- "Private" means that Hunch doesn't publish it. Your assistant still reads it, and with it the company behind your assistant.
- Private work without a private repository exists on one machine only. Make a backup if it matters.
- What was committed once stays in git's history.
