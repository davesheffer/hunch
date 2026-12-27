# Hunch Guard

Checks a change against your rules, and against what you turned down. It runs when you commit, and on every pull request.

## When you use it

- You want to catch a broken rule before it is merged.
- Some people on the team don't use an assistant or don't have Hunch.

## At the commit

`hunch init` sets this up. It warns and lets the commit through. You see nothing when no rule has to do with the change. A rule that covers a changed file but can't be checked gets one line. To stop a commit that breaks a signed blocking rule:

```bash
hunch init --enforce-strict
```

To look before you commit:

```bash
hunch check --working          # everything not committed yet
hunch check --base main        # a whole branch
hunch check --working --strict # fails when a signed blocking rule is broken
```

`hunch check` alone looks at what is staged.

In chat, ask: "May this be merged?"

## On pull requests

```bash
hunch ci
git add .github/workflows/hunch-guard.yml
```

This writes a GitHub workflow. It runs on pull requests that are ready for review and comments only when something is wrong. It checks again when you push, when the pull request gets another target branch, and in a merge queue. To make it count, mark the check `hunch-guard` as required in your repository's settings on GitHub.

### Without GitHub Actions

On GitLab, Bitbucket, Jenkins or anywhere else, run one command in the job for a merge request. It fails the job when a signed blocking rule is broken. This is the job for GitLab:

```yaml
hunch-guard:
  image: node:22
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
  variables:
    GIT_DEPTH: "0"
  script:
    - git fetch origin "+refs/heads/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME:refs/remotes/origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME"
    - npx -y @davesheffer/hunch check --base "origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME" --strict --public-only
```

The command needs the target branch and the history the two branches share. When something is missing, it says what to fetch and fails.

## Example

A rule that a person signed as blocking, and a change that breaks it:

```console
$ hunch check --working --strict
⛔ [blocking] All JSON writes to .hunch/ must be atomic …
   ✗ breaks it — src/store/notes.ts
✗ 1 high-confidence blocking invariant(s) broken
```

The command ends with an error, so CI fails. The pull request gets this comment:

```console
## ⛔ Hunch: 1 thing to fix before merging
```

A change that only brings back something rejected, and that nobody signed, gets a remark:

```console
## Hunch: 1 thing worth a look
- Goes back to an approach that was turned down: …
```

## What fails and what warns

| Situation | Result |
| --- | --- |
| A signed blocking rule is broken, and Hunch can see it in the change | Fails with `--strict` and on the pull request |
| The change breaks something a person signed, and also takes it out of force | Fails with `--strict` and on the pull request |
| Somebody who [may not sign](#who-may-sign) signs, changes or removes a blocking rule, or changes the list of who may | Fails with `--strict` and on the pull request |
| The same for a rule that only warns | Is mentioned |
| A signed rule covers a changed file, but can't be checked | Is mentioned |
| A draft rule is broken | Is mentioned, marked "nobody signed it yet" |
| A rejected approach comes back | Is mentioned. Fails only when a person accepted the decision as blocking |

Tell your assistant a rule in chat and it saves it, or write one yourself in the terminal with `hunch record-constraint`. It can be checked when it names what is forbidden: `--forbid-dep` for packages, `--forbid-symbol` for names in the code, `--match` for a piece of text.

## Who may sign

When the project [says who may sign](sign-off.md#who-may-sign), the check compares a change with the list on the branch it goes into. A change can't add its own author. The name comes from the record, or from the commit when a rule is deleted or the list changes.

- Changes made on the GitHub website carry the address GitHub uses for you, for example `123+dana@users.noreply.github.com`. Put that on the list too.
- The names are what Git says, and Git believes everybody. For certainty, make this check required on the main branch, and require a review from the same people for `.hunch/` with a `CODEOWNERS` file.

## Settings

`hunch firmness strict` does the same one step earlier: your assistant's change is refused before it is made. See [Help for your assistant](assistant-help.md#how-firm-hunch-is).

## In a team

The pull request check sees only what is committed in the repository. If your memory lives in another repository, the check says so:

```console
⚠ This project keeps its memory in another repository. Rules kept there were not checked.
```

To have the rules checked there, keep them in the code repository. Put this in `.hunch/config.json`:

```json
{ "memory": { "home": "overlay", "public_kinds": ["constraints"] } }
```

Rules you save from then on are committed with the code, and everything else goes to the other repository.

## Common problems

**The pull request check passes although a rule is broken.** Look at the rule with `hunch rules`. A draft warns. A rule without something to look for can only be mentioned.
