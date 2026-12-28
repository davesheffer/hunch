# Settings

Hunch works without changing anything here. Settings live in four places:

- **Choices at setup**: options of [`hunch init`](#choices-at-setup).
- **The team's settings**: [`.hunch/config.json`](#the-teams-settings-hunchconfigjson). Commit this file, and everyone has the same.
- **This machine's settings**: [`.hunch/local.json`](#this-machines-settings-hunchlocaljson). Git ignores it.
- **Environment variables**: [for one terminal, one machine or CI](#environment-variables).

An environment variable wins over the file.

If `.hunch/config.json` can't be read, for example because of a missing comma, Hunch saves and commits nothing until it is fixed. `hunch` and `hunch sync` tell you what is wrong.

Hunch takes only its records along with your commits. When you change this file yourself, or with `hunch firmness` or `hunch switches`, it holds for everybody once you commit it.

## Choices at setup

`hunch init` can run again at any time. What you leave out stays as it was.

| Option | What it does |
| --- | --- |
| `--firmness <level>` | How firmly Hunch acts before an edit. See [`firmness`](#firmness) |
| `--enforce-strict`, `--no-enforce-strict` | Whether a commit that breaks a signed blocking rule is stopped. Normally it only warns |
| `--no-enforce` | Don't check commits at all |
| `--no-auto-commit`, `--auto-commit` | Whether Hunch may commit memory on this machine |
| `--all-assistants` | Set up every assistant Hunch knows, also those not found on this machine |
| `--no-providers` | Set up Claude Code only |
| `--memory-only` | Only the memory folder, without hooks: for a project that gets Hunch from the [plugin](features/plugin.md) |
| `--no-agent-hooks` | Don't connect to the assistant's events. The assistant then gets memory only when it asks |
| `--no-index` | Don't read the code yet. Run `hunch index` later |
| `--private-sync`, `--shared-sync` | Save what is learned from commits in the memory outside this repository. `hunch private --repo <address>` and `hunch shared --repo <address>` set this for you |
| `--details` | Print every step |

```bash
hunch init --firmness firm --all-assistants
```

## The team's settings: `.hunch/config.json`

This is what `hunch init` writes in a new project:

```json
{
  "firmness": "advisory",
  "index": "local",
  "auto_commit": "next-commit"
}
```

### `firmness`

How firmly Hunch acts before your assistant edits a file. Default: `advisory`.

| Value | Effect |
| --- | --- |
| `off` | Hunch stays silent during the conversation. Signing off in chat doesn't work either |
| `advisory` | Memory is shown. Nothing is stopped |
| `firm` | The rules that cover a file are also named, and the assistant is asked to run a check before it stops |
| `strict` | An edit that breaks a signed blocking rule is refused |

```bash
hunch firmness strict       # for the project
hunch firmness off --here   # only for your copy, on this machine
```

`--here` works with every level. Choose the project's level with `--here` to follow the project again. While Hunch is off, `hunch` and `hunch sync` say so.

### `approvers`

Who may sign what counts for the whole project: a list of Git e-mail addresses. `*@example.com` means everyone at that company. Default: no list, and everybody can sign. Set it with `hunch signoff --approvers`; see [Who may sign](features/sign-off.md#who-may-sign).

```json
{
  "approvers": ["dana@example.com", "lior@example.com"]
}
```

If the list can't be read, nobody can sign until it is corrected. Saving, editing and committing go on.

### `auto_commit`

Whether and where Hunch makes commits of its own for memory. Hunch never pushes your code repository because of this setting.

| Value | Effect |
| --- | --- |
| `"next-commit"` | Hunch makes no commits. New memory goes along with your next commit. `hunch init` chooses this in a new project, and in an existing one where this setting is left out |
| `"milestones"` | One commit when a piece of work is finished, never on the default or a deployment branch |
| `{ "milestones": ["main", "!release"] }` | The same, but allowed on `main` and never on `release` |
| `{ "branches": ["dev"] }` | A commit after each save, only on these branches |
| `true`, or left out | A commit after each save, on every branch except the default and deployment branches |
| `false` | Never. You commit `.hunch/` yourself |

A misspelled name or value is refused: Hunch then makes no commits and says so. See [Quiet git](features/quiet-git.md).

### `index`

Where the map of your code is kept. `"local"` keeps it out of git, and each copy of the project makes its own. A new project gets `"local"`. Left out, a map that git already tracks is still committed with the memory; a map that git doesn't have yet is kept out, and `hunch index` writes `"local"` here. Your own line in `.gitignore` that brings the map back, such as `!.hunch/symbols/`, is respected.

### `task_records`

`"shared"` commits a short record of each finished task, so teammates get it. Left out, each machine keeps its own. See [Tasks](features/tasks.md).

### `update`

`"always"` lets the [plugin](features/plugin.md#keeping-hunch-up-to-date) update this project's Hunch without asking. Left out, your assistant asks once per version.

### `memory`

Where records live when the project also has a [private or shared memory](features/team.md). `hunch private --repo <address>` and `hunch shared --migrate` write it for you.

| Name | Effect | Default |
| --- | --- | --- |
| `home` | `"repo"`: in this repository. `"overlay"`: in the private or shared memory | `"repo"` |
| `public_kinds` | Kinds of records that stay in this repository when `home` is `"overlay"` | `["constraints", "components"]` |
| `min_version` | The oldest Hunch that may save here. Older ones refuse and ask for `hunch update`. Reading keeps working. Versions before 2.3 don't look at this | none |

```json
{ "memory": { "home": "overlay", "public_kinds": ["constraints"] } }
```

### `workspaces`

What teammates see of each other's machines. See [Team](features/team.md).

| Name | Effect | Default |
| --- | --- | --- |
| `publish` | `"branches"`: branch names and their state. `"full"`: folder paths too. `"off"`: nothing | `"branches"` |
| `stale_after_days` | After how many days another machine's report is called old | `7` |
| `publish_public` | Also save these reports when the project has no private or shared memory | `false` |

### `verify`

For [smart testing](features/smart-testing.md).

| Name | Effect | Default |
| --- | --- | --- |
| `tests` | Which files are tests | `"test/**/*.test.ts"` |
| `command` | How to run them. `{files}` becomes the chosen files | `"node --test {files}"` |

```json
{ "verify": { "tests": "test/*.test.js", "command": "node --test {files}" } }
```

### `mcp_tools`

Which tools your assistant sees. Left out, it sees the everyday ones, plus those the project needs.

| Value | Effect |
| --- | --- |
| `"core"` | The everyday tools |
| `"all"` | Every tool. This makes each conversation longer |
| `"core,policy"` | The everyday tools and a group. Groups: `policy`, `nuryel` (shared state) and `analysis` |

Restart the assistant after a change.

### `hooks`

Small switches for what Hunch does during a conversation. Set them with a command:

```console
$ hunch switches resume off
```

`on`, `off` and `default` are the choices. Without a name, `hunch switches` lists them all.

| Switch | When it is on | Default |
| --- | --- | --- |
| `lean_grounding` | Hunch's note in `CLAUDE.md` and similar files is short. `preserve` keeps the form it has | on for a new note; an older note keeps its form |
| `quiet_empty` | Hunch says nothing when it has nothing to say | on |
| `daemon` | A small background program makes the answers faster | on |
| `loop` | Each conversation starts with a list of working steps for the assistant | off |
| `rule_files` | Rules are placed where Claude Code reads them by itself. Git ignores these files | on |
| `chat_notes` | The conversation is noted on this machine until the next commit, so the saved decision knows the reason | off |
| `resume` | When you return to a branch, the assistant gets a short reminder of what was decided there | on |
| `resume_private` | That reminder includes private records | on |
| `save_nudge` | After a long talk from which nothing was saved, the assistant is asked once to save a summary | on |
| `daily_check` | Once a day, Hunch looks for documents and files that still follow a replaced decision, and the assistant tells you once | on |

In the file they look like this:

```json
{ "hooks": { "resume": false } }
```

In Claude Code 2.1.354 or newer, the checks around commands go through Hunch's server, which saves time at every step. `hunch init`, `hunch update` and `hunch sync` set that up. Where the server isn't running, Hunch notices and goes back to its usual hooks on that computer.

### `repo_id`

Written by Hunch so that every copy of the project finds the same memory. Don't change it.

## This machine's settings: `.hunch/local.json`

The commands `hunch init`, `hunch private`, `hunch shared` and `hunch work` write this file. Three entries are worth knowing:

| Name | Effect |
| --- | --- |
| `autoCommit` | `false`: Hunch never commits on this machine. The same as `hunch init --no-auto-commit` |
| `firmness` | The level for this copy only. Written by `hunch firmness <level> --here` |
| `autoCommitDefaultBranch` | `true`: Hunch may also commit on the default branch. Counts only when the team chose no `auto_commit` |

## Words that should not be published

What looks like a password or key is left out of a record. Hunch warns when your assistant saves a record that would be committed with a path on your machine in it. You can add your own words, as regular expressions, in `.hunch/publication.json`:

```json
{ "vocabulary": ["acquisition"] }
```

Saving a decision with that word then gives:

```console
⚠ PUBLICATION RISK: this record would publish with the repo:
  market-vocabulary in title: "Wait with the acquisition"
  Re-record with private:true to route it to the overlay instead.
```

It is a warning. The record is saved. If the list itself is sensitive, put it in `.hunch/publication.local.json`, which git ignores.

## Other files

| File | What it is |
| --- | --- |
| `.hunch/team.json` | The address of the team's memory. `hunch shared` writes it; commit it |
| `.hunch-removed` | Hunch was removed here on purpose, or you said no to it. Nothing sets it up again by itself; `hunch init` does |

## Environment variables

For a switch, `1`, `true` or `on` turns it on, and `0`, `false` or `off` turns it off.

### Assistants and drafting

Hunch can let your assistant's own subscription write better drafts from commits. It never uses a paid API by itself.

| Variable | What it does |
| --- | --- |
| `HUNCH_SYNTH_PROVIDER` | Who drafts: `claude-cli`, `codex-cli`, `cursor-agent`, `kimi-cli`, `openai-compat` or `deterministic` (no assistant). `hunch provider <name>` sets the same for good |
| `HUNCH_SYNTH_BASE_URL` | For `openai-compat`: the address of a model on your own machine or network |
| `HUNCH_SYNTH_MODEL` | For `openai-compat`: the model's name |
| `HUNCH_SYNTH_API_KEY` | For `openai-compat`: its key, if it needs one |
| `HUNCH_SYNTH_ALLOW_METERED` | `1` allows an address that charges per use. Without it Hunch refuses |
| `HUNCH_SYNTH_TIMEOUT_MS` | How long to wait for a draft. Default: `300000` |
| `HUNCH_SYNTH_MAX_TOKENS` | How long a draft may be. Default: `2048` |
| `HUNCH_CODEX_MODEL`, `HUNCH_CURSOR_MODEL` | Which model that assistant should use |
| `HUNCH_INITIATOR` | Which assistant started the work, so that its account is used. The same as `--initiator` |
| `HUNCH_CLI_CONFIG` | A file that describes another assistant's command line. The same as `--cli-config` |
| `HUNCH_PR_CONTEXT` | `0`: don't read the pull request that belongs to a commit |
| `HUNCH_SIG_MIN_LINES` | From how many changed lines a commit without explanation is worth asking the assistant. Default: `12` |

### Memory, git and people

| Variable | What it does |
| --- | --- |
| `HUNCH_PRIVATE_DIR` | Use this folder as the private or shared memory |
| `HUNCH_AUTO_COMMIT_DEFAULT_BRANCH` | `1`: the same as `autoCommitDefaultBranch` above |
| `HUNCH_PERSON_TOKEN` | Lets your own shell act as you. See [Sign-off](features/sign-off.md) |
| `HUNCH_PULL_GIT_TIMEOUT_MS` | How long to wait for news from the team's memory. Default: `5000` |
| `HUNCH_COMMIT_GIT_TIMEOUT_MS` | How long a memory commit may take |
| `HUNCH_TEAM_CLONE_TIMEOUT_MS` | How long the first download of the team's memory may take |
| `HUNCH_WORKSPACE_REFRESH` | `0`: don't refresh the list of worktrees in the background |

### Conversation

These win over the switches in `hooks`: `HUNCH_LEAN_GROUNDING`, `HUNCH_QUIET_EMPTY`, `HUNCH_HOOK_DAEMON`, `HUNCH_LOOP`, `HUNCH_RULE_FILES`, `HUNCH_CHAT_NOTES`, `HUNCH_RESUME`, `HUNCH_RESUME_PRIVATE`, `HUNCH_SAVE_NUDGE`, `HUNCH_DAILY_CHECK`.

| Variable | What it does |
| --- | --- |
| `HUNCH_MCP_TOOLS` | The same as `mcp_tools` above |
| `HUNCH_PIPELINE` | `0`: don't follow tasks and checks |
| `HUNCH_TASK_SELECTION` | `0`: don't choose memory by the words of your prompt |
| `HUNCH_HOOK_DEDUP` | `0`: repeat memory that was already shown in this conversation |
| `HUNCH_WORKTREE_OVERLAP` | `0`: don't mention that another worktree changes the same file |
| `HUNCH_HOOK_NPX_TIMEOUT_MS` | How long to wait when Hunch has to be downloaded first |
| `HUNCH_HOOK_DAEMON_LOG` | A file for the background program's messages, to find a fault |
| `HUNCH_RUN_ID` | A name of your choice for this run, noted with new rules |

### The rest

| Variable | What it does |
| --- | --- |
| `HUNCH_STATE_URL`, `HUNCH_STATE_TOKEN` | The address of a [state server](features/state-server.md), and your token |
| `HUNCH_EMBEDDER` | `none`: don't search by meaning |
| `HUNCH_PARSE_CACHE` | `0`: read all code again each time |
| `HUNCH_NO_UPDATE_CHECK`, `NO_UPDATE_NOTIFIER` | `1`: don't look for a new version once a day |
| `NO_COLOR` | `1`: no colours |
