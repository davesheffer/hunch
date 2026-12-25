# Person-only actions

Some rule actions are decisions a person makes. The `hunch` CLI enforces this for the commands below, in `src/core/personGate.ts`, before it writes anything. Sign-off by conversation is a separate path with its own check, in `src/core/signoff.ts` and `src/integrations/signoffSession.ts`.

## Which commands need a person

- `hunch review --confirm <id>` and `hunch review --unconfirm <id>` (approve a draft, countersign a record, take it back)
- `hunch review --confirm-file <file>` signs every `dec_*` and `con_*` id listed in the file (`-` reads stdin) with one confirmation. Records that are already signed, retired or read as instructions to an agent are skipped and listed. Severities are kept.
- `hunch review --accept <id>`, `--accept-verified` and `--reject <id>`, and `hunch derive-rules --accept <id> --expect <hash>` (approve or reject a draft or queued proposal)
- `hunch auto-review --apply`, when the plan accepts or rejects anything
- `hunch challenge clear <id>`
- `hunch replace <old> --with <new>`
- `hunch retire-constraint <id>`
- `hunch remove`, `hunch restore`, `hunch edit` and `hunch link` when the target is a constraint (`con_*`). The CLI decides by resolving the record, not by how the id is spelled.
- `hunch record-constraint` when a rule with the same id already exists. Re-recording keeps the existing status, challenge, `retired_from` and source session/run. When no such rule exists and no person is verified, the rule is created as a `draft` with `agent_recorded` provenance; a person approves it with `hunch review --confirm <id>`.
- `hunch policy accept <id>`. `--actor` names who decided; it doesn't prove it.
- `hunch conform --add` over an invariant that already exists. A new one recorded without a person is a draft: it is shown and fails nothing until a person runs `hunch review --accept <id>`.
- `hunch derive-rules --accept-changes` (gated per changed rule, before any write), `hunch derive-rules --drop`, `hunch review --reject-duplicates`, `--approve-import` and `--decline-import` need a person.
- `hunch new constraint`, `hunch derive-rules` and `hunch capture-comments` without a person write only a Draft with `agent_recorded` provenance; they never stamp `human_confirmed`. `hunch challenge <id>` on an already challenged rule is refused and keeps the first challenge.
- (older note) `hunch derive-rules --accept-changes` and `hunch capture-comments` rewrite rules from docs and comments. They keep the existing rule's status, challenge, `retired_from` and source session/run.
- MCP `hunch_review_imported_adr` needs the human's confirmation in the client prompt for `decline` as well as `approve`. Without it nothing is written and the agent is told to have the person run `hunch review --decline-import <id>`.
- `hunch test` (a promoted regression guard) and `hunch review-memory capture --apply` (and the automatic review-memory capture) write a `draft` unless a valid `HUNCH_PERSON_TOKEN` is supplied. They never prompt. A draft warns but never blocks, whatever its severity; a person approves it with `hunch review --confirm <id>`.
- MCP `hunch_record_correction` refuses to re-record an existing active (or challenged) rule: use `hunch_challenge`. A draft can still be re-recorded; a retired rule returns as a draft.
- `hunch record-constraint` by a person over an existing draft or retired rule keeps that status and now says so ("kept as draft: approve with `hunch review --confirm <id>`" or "kept retired").

When a person edits a signed rule, or a signed decision with a valid person token, the signature stays: they wrote the new words. Any other edit of a signed decision removes the signature, and `hunch edit` says so with the command that signs it again.

Challenging a rule (`hunch challenge <id>`) is open to agents: it only flags a rule for review.

## Three ways to prove you are a person

1. **Terminal confirmation.** In an interactive terminal (stdin and stdout are both a TTY) the CLI asks you to type the rule id: `Type con_x to confirm: <action>`. Anything else refuses. `hunch person-token init` once, with the token set as `HUNCH_PERSON_TOKEN` in your own shell, saves typing ids.
2. **Person token.** A trusted tool, such as the Nuryel control plane, sends the token in the `HUNCH_PERSON_TOKEN` environment variable. The CLI compares its sha256 with the hash in `~/.hunch/person-token.json` (constant-time). If `HUNCH_PERSON_TOKEN` is set and the check fails for any reason (no file, symlink, not a regular file, unreadable, wrong token) the action is refused and the CLI does not fall back to a terminal prompt.

`hunch work shared` (stop working privately) and `hunch work share <id>` (share one private record) take the same confirmation; the word to type is `shared` or the id. An agent can turn private on, never off.

3. **Sign-off.** You answer an open question about one record, in your chat or in a terminal. This works only for sign-off. It does not unlock the commands above.

## Sign-off

Say what you want in your own words, use `/signoff <topic, file or id>` in Claude Code, or run `hunch signoff [id]` in a terminal. You can bring up any rule or decision: one that is waiting, one you signed long ago, or one that was closed. The agent uses the `hunch_signoff` MCP tool to find records (`list` with `about`), open a question, redraft it, or lay out a plan. No argument of that tool is an answer.

For example: "what do we have about payments?", "that retry rule is too strict, make it a warning", "retire the old payment decisions but keep the one about refunds", "bring back the rule about migrations".

### Several at once: a plan

When you ask for more than one thing, the agent lays out a numbered plan of up to 25 steps. Hunch writes each step from the record itself: what it says, how it read before a redraft, what it covers, whether it stops an edit, and whether you had signed a rule that is about to go. A step that can't be carried out, such as a second live decision for one topic, is refused before you are asked. You answer the whole plan:

- `apply`, `apply the plan` or `apply all` carries out every step as one change.
- `apply except con_x and dec_y` leaves those as they are.
- `change: <what should be different>`, or `apply but <condition>`, writes nothing and gives the agent your words for a new plan.
- `discard` drops the plan.

If any record in the plan changed after you saw it, nothing is written and it has to be shown again. `undo sign-off` takes the whole plan back.

### The four answers

| Answer | What it does |
| --- | --- |
| `apply` | Signs the record. A Draft rule becomes Active, and a challenge on a rule is cleared. A closed record comes back, unless the decision that replaced it still stands. |
| `discard` | It was wrong or isn't wanted. A rule is retired. A decision becomes rejected. An imported ADR stays as unsigned advice. |
| `change` | Writes nothing and withdraws the question. The agent redrafts and asks again. |
| `archive` | It was right once. A rule is retired. A decision becomes superseded. An imported ADR can't be archived here: change the ADR file and import it again. |

Applying a decision that replaces another one closes the old one. If a different live decision already covers the same topic, `apply` is refused until you archive that one.

Signing a decision does not block anything by itself. A change that brings a rejected alternative back gets a warning. To block it, answer "apply as blocking" in the sign-off, or use `hunch review --accept <id>`, which first lists what would be blocked.

### In everyday words

Decisions and rules that only remind don't need the exact words. Right after the plan or question, you can type or dictate, in English or Hebrew:

- `yes`, `keep both`, `keep the first, drop the second`, `the first yes, the second no`, `drop rule 2 and keep the rest`
- `כן`, `תשאיר את הראשון ותמחק את השני`, `תשאיר הכל חוץ מהשני`

"Keep" applies a step and "drop" discards it. "No" and "leave" change nothing, and so does not naming a step. Every word has to be understood. `keep the first if CI passes`, `keep both?` and `yes I think so` record nothing. So does an answer that could mean two things, such as "keep it" about a signed rule that was just reworded.

**A blocking rule always takes one more step.** This also covers a rule that would become blocking or stop being blocking. Everyday words don't settle it: Hunch records the rest, then asks about the blocking part alone. Tap the menu, or say exactly `apply`.

Your words are kept on the record. `undo that` works while the last message is still about what you signed. `undo sign-off` always works.

Hunch reads your chat messages. It can't tell dictated text from typed text, or who was speaking. Words from a separate voice call reach the assistant as an unconfirmed record, so they never count.

### What Hunch asks you about

Only a blocking rule, or one an agent asked to make blocking. Decisions and reminders do the same with or without a signature, so they wait quietly: `hunch signoff --all` lists them. A rule recorded before 2.2.0 doesn't show that an agent asked for blocking, so it is listed there too.

### Exact wording

Upper or lower case doesn't matter. One final `.` or `!` is fine, and so is bold typed with `*`. The id may also come first: `con_x apply`. The whole message has to match one of these forms. Parts in brackets are optional:

- `[yes] apply [it|this] [<id>] [as advisory|warning|blocking]`. The strength is for rules only. `approve`, `sign`, `restore` and `bring back` mean the same.
- `discard [it|this] [<id>]` or `archive [it|this] [<id>]`, then optionally `: <why>`, `, <why>`, `- <why>` or `because <why>`. `reject` means discard. `retire`, `stale`, `mark it as stale` and `mark <id> stale` mean archive.
- `change [it] [<id>] [<what to change>]`, or `reword`
- `apply but <condition>` counts as `change`: nothing is written until you see the new version

So `apply`, `yes, apply it`, `apply con_x as warning` and `discard: we dropped that service` are answers. `ok`, `apply?` and `discard the draft` are not. `yes` and `keep it` count only as [everyday words](#in-everyday-words).

`undo sign-off` puts back what the last answer changed, unless it changed since. `undo my last sign-off` works too.

### What counts

- **Your chat message in Claude Code**, as its prompt hook reports it. It must come right after an assistant message whose last line is the exact question, for example `con_x (3f2a) - apply, discard, change or archive?`. The code in brackets comes from the record and its current redraft. If either changes, the old line no longer works. Naming the record doesn't replace this: `apply con_x` in another session, or after a message that ends differently, records nothing.
- **Your chat message in other assistants.** They give Hunch no transcript, so it can't check what you were asked. There you have to name the record, as in `apply con_x`, and its question must be open. Antigravity has no prompt hook, so use a form or a terminal.
- **Your menu choice** in Claude Code. The question must contain the id and current code of one record, `con_x (3f2a)`, and the options must be exactly Apply, Discard, Change and Archive. For a plan, the question contains `plan (3f2a)` and the options are Apply and Change.
- **Private memory works the same way.** Records in a private overlay are marked "private", and the agent is told to keep their text out of commits, PRs and public files. A rule can have a public copy as well, which CI reads. When both say the same thing, one answer signs both and the question says so. When they differ, only the private one changes and Hunch tells you.
- **A form your MCP client shows**, through the tool's `ask` action. It needs a client that supports forms.
- **`hunch signoff` in an interactive terminal.** Without one it only lists what is waiting.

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
