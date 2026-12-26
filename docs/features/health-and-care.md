# Health and care

Keeps Hunch and the memory in good order.

## Is it working?

| Command | Answers |
| --- | --- |
| `hunch doctor` | Is everything set up, and what repairs it? |
| `hunch status` | What is enforced, and what is out of date? |
| `hunch integrations check` | Does each assistant really get the memory? |
| `hunch signoff --list` | Is something waiting for me? |

```console
$ hunch doctor
hooks:      ⚠ missing post-commit, post-merge — run `hunch init` for the full setup
drift:      ✓ no stale refs, dangling supersedes, or stale "proposed" docs
```

## Is the memory still true?

Files are renamed, decisions replaced, documents forgotten. Hunch finds the places that no longer match:

```console
$ hunch drift
· [doc-anchor-stale] docs.md — line 3: prose pinned to superseded dec_e290237499 …
1 finding(s), 1 doc≠graph (anchor-stale).
```

| Command | What it does |
| --- | --- |
| `hunch drift` | List what doesn't match. Fails when something is wrong, so it can run in CI |
| `hunch heal` | The same list, with what to do about each |
| `hunch stale` | Records whose files changed since they were last checked |
| `hunch repair-ref <id> --from old.js --to new.js` | Correct a file name in a decision |
| `hunch reconcile-topics` | Topics with two current decisions, for example after a merge |

In chat: `/heal`, or "check whether our documents still match the decisions".

## Look for problems

`/audit` in Claude Code lets your assistant look through the code and save what it finds, with evidence. `hunch findings` shows the list. When one is solved, tell your assistant.

`hunch fragile` lists the parts that change often, are used in many places and had bugs.

## Update and remove

`hunch update` brings everything to the latest version, `hunch uninstall` takes it away. Both are explained in [Start](../start.md#update).

## Limits

- Hunch reports. It changes neither your documents nor your code.
- It finds a contradiction only where a record names a file or a topic.
- `hunch compact` shows old drafts. It can't delete them yet.

## Common problems

**"config.json cannot be parsed".** There is a typing error in `.hunch/config.json`. Nothing is saved until it is repaired. The message names the line.

**"No assistant CLI found" in `hunch doctor`, although I have one.** You see this when drafting is set to `deterministic`. `hunch provider` shows what is really there.
