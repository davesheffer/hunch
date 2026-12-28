# Hunch for VS Code

## Your repo's memory, running itself — visible, reversible, one click when it matters.

[![Open VSX](https://img.shields.io/open-vsx/v/davesheffer/hunch-vscode?label=Open%20VSX)](https://open-vsx.org/extension/davesheffer/hunch-vscode)

Install from Open VSX, install the Hunch CLI with
`npm i -g @davesheffer/hunch`, and run `hunch init` in the repository.

With Hunch CLI v1.18, the editor's structure, impact, and memory views also follow YAML
anchor/alias references and chart-scoped Helm `define`, `include`, and `template` relationships.
Templated configuration remains visible before rendering while invalid ordinary YAML still fails
closed.

Your repo's engineering memory ([Hunch](https://github.com/davesheffer/hunch)), in the editor.
Memory is captured, committed, and repaired automatically in the background; this extension is
where you *see* it and where the few decisions that genuinely need a human get asked.

### 🧠 Hunch Memory — the panel (activity bar)

A source-control-style view of everything Hunch does:

- **⚖ Needs your decision** — the inline escalations: a topic conflict, a candidate rule awaiting
  review, a proposed rule carrying its proof ("activate or reject?"), a rule auto-repaired after a
  rename ("re-prove it?"). Questions, never queues — the group only exists while something real
  needs you.
- **🏛 Constitution** — every policy with its state, severity, and authority. Click a rule for its
  deterministic proof card. Proposed rules carry the one-click **vouch** ("Activate rule…" —
  advisory or blocking, your username recorded as the authority); active rules carry audited
  **Demote / Withdraw / Retire**. The full authority lifecycle, one explicit human click per
  transition.
- **Memory timeline** — every move Hunch made: ✚ capture, ✓ adopt, ↻ supersede, ✗ prune,
  🔧 repair. Click a move for its diff; right-click to revert it locally (never pushed).
- **Group by feature commit** — the title-bar toggle nests the moves under the code commit each
  one led to on the checked-out branch, says whether and how the branch landed on the default
  branch (merge, squash, or rebase), and shows the CLI's notes where git can't say. Needs Hunch
  CLI with `hunch log --for`; the branch comes from VS Code's Git extension (detached HEAD
  groups below the checked-out commit), and the view regroups on a branch switch or a new commit.
- **Title actions** — 🛡 Strictness (advisory ↔ strict gate), Sync now, Adopt drafts, and
  **Approve-to-push**: memory auto-commits locally; publishing it to your remote is deliberately
  your click.

### ✅ Contribution — what Hunch actually did for each agent task

A second view in the same activity-bar container, one row per recent agent task in this
repository (newest first): lessons recalled, rules held or violated, saves, denials, and the last
independent check with its exit state. Rows come from Hunch's own observation ledger
(`hunch task list --json`), never from what the agent claims. Click a row for the self-contained
evidence view (local; it may contain private memory). A row that says *nothing observed* is a
prompt that never touched Hunch — countable here instead of announced on every stop. This is the
host-neutral home for the contribution card; Claude Code's Stop hook now prints the card only when
there is something to show, and `hunch task status` renders the same summary as a one-line terminal
status line.

### Read & write, one command each

- **Hunch: Why is this?** — for the file (and symbol under your cursor): the invariants that must
  not break, the decisions that shaped it (and what they rejected), bug history with root causes,
  and blast radius.
- **Hunch: Capture…** — record a decision, invariant, or bug in three input boxes. Every mutation
  is delegated to the `hunch` CLI/MCP write path — the extension never edits `.hunch/` JSON itself.
- **Hunch: Journey** — one read-only screen: your memory curve rising over real timestamps, the
  return line that moves only when a real gate blocks a real mistake, and one suggested next action.
- **Hunch: Search memory** — "was this decided before?"

Plus two ambient signals, both quiet until they have something to say: **hover** (bug history and
fragility for the symbol under the cursor) and the **status bar** (invariants guarding the active
file, and the 🧠 memory count that opens the Journey).

### How it stays trustworthy

- What a model drafts from a commit is saved as a **draft**, and becomes a decision only when you
  accept it. Nothing gains *blocking* power without your explicit click, and blocking demands a P3 proof.
- Renames **self-repair** the graph in the background as revertable timeline moves; anything
  ambiguous is simply left for drift detection rather than guessed.
- The panel's spawn seam is **conformance-certified**: it returns byte-identical policy receipts
  to the CLI, MCP, and CI in an executable fixture — same verdict everywhere.
- Works with **any** assistant: the same graph serves Claude Code, Cursor, Copilot, Codex,
  Windsurf, and human review. Language-model tools (`hunchWhy`, `hunchContext`, `hunchQuery`) feed
  VS Code chat agents automatically.

> **Get started:** `npm i -g @davesheffer/hunch`, open your repo, run `hunch init`.

The data layer is a pure reader of the committed JSON source of truth — **no native deps, no
server**. It refreshes automatically when `.hunch/` (or the configured private overlay) changes on
disk; private overlay memory is visible only in your local editor and is never committed or pushed
by this extension.

### Matrix-ready team memory

With Hunch v1.9, the panel also follows a repository's committed `.hunch/team.json` route. Each
machine keeps its clone path and credentials local, while the extension refreshes from the same
dedicated memory repository as the CLI and MCP server. Public-only boundaries and human-only policy
authority remain unchanged.

### One tested VSIX, one verified registry

Extension releases are bound to an exact `vscode-v*` source tag. A credential-free job runs the full
Hunch release gate, builds one VSIX, and records its digest; isolated publishers then send those
unchanged bytes to Open VSX and verify the public download converged on the same version and package.

## Develop / run
```bash
npm install
npm run build      # -> dist/extension.js
# Press F5 in VS Code (Extension Development Host), or package with `vsce package`.
```

## Settings
- `hunch.statusBar.enabled` (default `true`) — invariant counter for the active file.
- `hunch.hover.enabled` (default `true`) — bug history / fragility on hover.
- `hunch.cliPath` (default `hunch`) — command used for every delegated action (set an absolute path if `hunch` is not on `PATH`).
