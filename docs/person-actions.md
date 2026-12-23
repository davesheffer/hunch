# Person-only actions

Some rule actions are decisions a person makes. The `hunch` CLI enforces this for the commands below, in `src/core/personGate.ts`, before it writes anything. Sign-off by conversation is a separate path with its own check, in `src/core/signoff.ts` and `src/integrations/signoffSession.ts`.

## Which commands need a person

- `hunch review --confirm <id>` and `hunch review --unconfirm <id>` (approve a draft, countersign a record, take it back)
- `hunch review --accept <id>`, `--accept-verified` and `--reject <id>`, and `hunch derive-rules --accept <id> --expect <hash>` (approve or reject a draft or queued proposal)
- `hunch auto-review --apply`, when the plan accepts or rejects anything
- `hunch challenge clear <id>`
- `hunch replace <old> --with <new>`
- `hunch retire-constraint <id>`
- `hunch remove`, `hunch restore`, `hunch edit` and `hunch link` when the target is a constraint (`con_*`). The CLI decides by resolving the record, not by how the id is spelled.
- `hunch record-constraint` when a rule with the same id already exists. Re-recording keeps the existing status, challenge, `retired_from` and source session/run. When no such rule exists and no person is verified, the rule is created as a `draft` with `agent_recorded` provenance; a person approves it with `hunch review --confirm <id>`.
- `hunch derive-rules --accept-changes` (gated per changed rule, before any write), `hunch derive-rules --drop`, `hunch review --reject-duplicates`, `--approve-import` and `--decline-import` need a person.
- `hunch new constraint`, `hunch derive-rules` and `hunch capture-comments` without a person write only a Draft with `agent_recorded` provenance; they never stamp `human_confirmed`. `hunch challenge <id>` on an already challenged rule is refused and keeps the first challenge.
- (older note) `hunch derive-rules --accept-changes` and `hunch capture-comments` rewrite rules from docs and comments. They keep the existing rule's status, challenge, `retired_from` and source session/run.
- MCP `hunch_review_imported_adr` needs the human's confirmation in the client prompt for `decline` as well as `approve`. Without it nothing is written and the agent is told to have the person run `hunch review --decline-import <id>`.
- `hunch test` (a promoted regression guard) and `hunch review-memory capture --apply` (and the automatic review-memory capture) write a `draft` unless a valid `HUNCH_PERSON_TOKEN` is supplied. They never prompt. A draft warns but never blocks, whatever its severity; a person approves it with `hunch review --confirm <id>`.
- MCP `hunch_record_correction` refuses to re-record an existing active (or challenged) rule: use `hunch_challenge`. A draft can still be re-recorded; a retired rule returns as a draft.
- `hunch record-constraint` by a person over an existing draft or retired rule keeps that status and now says so ("kept as draft: approve with `hunch review --confirm <id>`" or "kept retired").

Challenging a rule (`hunch challenge <id>`) is open to agents: it only flags a rule for review.

## Three ways to prove you are a person

1. **Terminal confirmation.** In an interactive terminal (stdin and stdout are both a TTY) the CLI asks you to type the rule id: `Type con_x to confirm: <action>`. Anything else refuses.
2. **Person token.** A trusted tool, such as the Nuryel control plane, sends the token in the `HUNCH_PERSON_TOKEN` environment variable. The CLI compares its sha256 with the hash in `~/.hunch/person-token.json` (constant-time). If `HUNCH_PERSON_TOKEN` is set and the check fails for any reason (no file, symlink, not a regular file, unreadable, wrong token) the action is refused and the CLI does not fall back to a terminal prompt.

3. **Sign-off.** You answer an open question about one record, in your chat or in a terminal. This works only for sign-off. It does not unlock the commands above.

## Sign-off

Start a session by asking your assistant for one, with `/signoff` in Claude Code, or with `hunch signoff` in a terminal. The agent uses the `hunch_signoff` MCP tool to open a question, show it, redraft it or list what is waiting. No argument of that tool is an answer.

### The four answers

| Answer | What it does |
| --- | --- |
| `apply` | Signs the record. A Draft rule becomes Active, and a challenge on a rule is cleared. |
| `discard` | It was wrong or isn't wanted. A rule is retired. A decision becomes rejected. An imported ADR stays as unsigned advice. |
| `change` | Writes nothing and withdraws the question. The agent redrafts and asks again. |
| `archive` | It was right once. A rule is retired. A decision becomes superseded. An imported ADR can't be archived here: change the ADR file and import it again. |

Applying a decision that replaces another one closes the old one. If a different live decision already covers the same topic, `apply` is refused until you archive that one.

Signing a decision does not arm blocking tripwires for the alternatives it rejected. `hunch review --accept` does that for a draft.

### Exact wording

Upper or lower case doesn't matter. One final `.` or `!` is fine, and so is bold typed with `*`. The id may also come first: `con_x apply`. The whole message has to match one of these forms. Parts in brackets are optional:

- `[yes] apply [it|this] [<id>] [as advisory|warning|blocking]`. The strength is for rules only.
- `discard [it|this] [<id>]` or `archive [it|this] [<id>]`, then optionally `: <why>`, `, <why>`, `- <why>` or `because <why>`
- `change [it] [<id>] [<what to change>]`

So `apply`, `yes, apply it`, `apply con_x as warning` and `discard: we dropped that service` are answers. `yes`, `ok`, `apply?`, `please apply`, `apply but only for src` and `discard the draft` are not.

`undo sign-off` puts the last answered record back, unless it changed since. `undo my last sign-off` works too.

### What counts

- **Your chat message in Claude Code**, as its prompt hook reports it. It must come right after an assistant message whose last line is the exact question, for example `con_x (3f2a) - apply, discard, change or archive?`. The code in brackets comes from the record and its current redraft. If either changes, the old line no longer works. Naming the record doesn't replace this: `apply con_x` in another session, or after a message that ends differently, records nothing.
- **Your chat message in other assistants.** They give Hunch no transcript, so it can't check what you were asked. There you have to name the record, as in `apply con_x`, and its question must be open. Antigravity has no prompt hook, so use a form or a terminal.
- **Your menu choice** in Claude Code. The question must contain the id and current code of one record, `con_x (3f2a)`, and the options must be exactly Apply, Discard, Change and Archive.
- **A form your MCP client shows**, through the tool's `ask` action. It needs a client that supports forms.
- **`hunch signoff` in an interactive terminal.** Without one it only lists what is waiting. Records in a private overlay can be signed only here.

Chat and menu answers need the hook, so they don't work at firmness `off`. A question stays open for 12 hours. The answer is refused if the record or its redraft changed after the question was asked. When your answer is recorded, Hunch returns a line quoting the stored text for the host to show you. For a redrafted rule it also gives the stored scope and content check.

### What doesn't count

- Anything the agent writes, including a tool argument. In Claude Code, a menu call that already contains answers is denied.
- Text inside quotes, code, `>` lines or pasted blocks. An `apply` typed next to a pasted block doesn't count either. Send it as its own message.
- Host notifications, messages marked as coming from another agent or session, and any prompt or menu answer in a subagent.
- An answer about a record with no open question.
- A signature written by hand. In every firmness but `off`, the hook denies an agent's edit tools when they would put a person's signature in `.hunch/constraints/` or `.hunch/decisions/`, change a signed record there, or touch `.hunch-cache/signoff.json`. This covers edit tools, not files written from a shell.

## Creating the token

Run once, in your own terminal:

```
hunch person-token init            # first time
hunch person-token init --rotate   # replace it; the old token stops working
```

The command refuses without a terminal. It prints the token once; store it as Nuryel's `HUNCH_PERSON_TOKEN`. Only the hash is stored, in `~/.hunch/person-token.json` (`{"v":1,"sha256":"...","created":"..."}`, mode 0600, written atomically). It refuses to write through a symlinked file or `.hunch` directory. The store is read from the operating-system account home only (`os.userInfo().homedir`); `HOME`, `USERPROFILE` and `HUNCH_HOME` are ignored, so an agent cannot point the CLI at a token store it wrote itself. The CLI removes `HUNCH_PERSON_TOKEN` from its own environment at startup, so the programs it spawns never inherit it.

## Exit code 4

A refused person-only action exits with code **4** ("person required") and prints why on stderr. Nothing is changed: the check runs before any store write.

## Threat model

The gate is a guard against an agent acting by mistake with normal tools. It is not a security boundary against a determined program running as the same user. This stops agents acting through normal tools: an agent's shell has no terminal and no token, so the CLI refuses. It is not a defence against a deliberately hostile process running as the same user, which can read the token file's directory, edit the store files directly, or run its own code.

Sign-off has the same limit, and three more:

- **It trusts the host.** Hunch believes the host when it says "this is the user's message" or "this is the form answer". If the host submits a plain-text prompt by itself, such as a scheduled message, Hunch can't tell it from your typing. Don't schedule a message that is only an answer word.
- **It can't read the conversation for you.** Hunch checks the question line, not the rest of the message. The question text is built from the record, but in chat the agent relays it, and it can describe a record wrongly or print the new code after a redraft without showing the new text. Read the line that says what was stored, and use `undo sign-off` if it isn't what you agreed to.
- **Open questions are a local file.** They live in `.hunch-cache/signoff.json`, which a process running as you can edit. The hook only keeps an agent's edit tools out of it.

## The shell guard is advisory

The PreToolUse shell guard (`src/core/lifecycleShellGuard.ts`) still refuses these commands typed from an agent's shell, so the agent gets a clear message early. It matches command text and can be bypassed by scripts or indirection. The CLI gate above is the enforcement for those commands.

The guard also refuses `hunch hook` from an agent's shell, because that command carries your prompts and answers. It refuses a nested agent run that carries a sign-off answer too. There is no second check behind these two, so a script that hides the command can get past them.

The UI (`hunch ui`) never holds the token: its spawned CLI runs without `HUNCH_PERSON_TOKEN`, so a person-only action from the page is refused (exit 4) and the page shows the exact command to run in your own terminal.
