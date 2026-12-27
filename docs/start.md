# Start in five minutes

You need [Node](https://nodejs.org) 22.13 or newer, and a project in git.

**Using Claude Code?** [The plugin](features/plugin.md#get-it) does this step for you: it asks once in every project whether to add Hunch, and a yes sets up everything, in the cloud too.

## 1. Set it up

```bash
npm i -g @davesheffer/hunch
cd your-project
hunch init
```

```console
🧠 Hunch is set up in /home/dana/shop
  ✓ memory: .hunch/
  ✓ code index: indexed committed HEAD (5 files, 5 symbols)
  ✓ git hooks: post-commit, post-merge, post-checkout, pre-commit guard (advisory)
  ✓ assistants: Claude Code, any tool that reads AGENTS.md
    not found here, so not configured: Cursor, VS Code (Copilot), Codex CLI, Windsurf, Google Antigravity (add with --all-assistants)
```

Hunch sets up the assistants it finds. Your existing settings stay. Nothing is stopped or blocked in a new project: Hunch only informs.

If your terminal can't find `hunch`, run `npx -y @davesheffer/hunch@latest init` in the project.

Then **restart your assistant**, so that it sees Hunch. In Codex, open `/hooks`, look at the new commands and trust them.

If Claude Code asks whether to use the `hunch` server, say yes: it answers faster that way.

## 2. Remember something

Tell your assistant, in your own words and in any language:

> We keep sessions on the server. We don't want signed tokens in the browser, because they stay valid until they expire. Save that as a decision.

Or write it down yourself:

```console
$ hunch new decision --title "Sessions stay on the server" \
    --text "A session lives on the server and is ended there. The browser only keeps its id." \
    --rejected "Signed tokens in the browser: they stay valid until they expire" \
    --file src/session.js
✓ added decision dec_4729ea9f4a (unconfirmed).
```

## 3. See that your assistant knows

Start a new conversation and ask:

> Why do we keep sessions on the server, and what should I watch out for when I change that?

Your assistant answers from the decision. You can ask the same in the terminal:

```console
$ hunch why src/session.js
DECISIONS:
  • dec_4729ea9f4a [accepted] Sessions stay on the server
      A session lives on the server and is ended there. The browser only keeps its id.
```

## 4. Commit

```bash
git add -A
git commit -m "Set up Hunch"
```

Look at `git status` first. You should see `.hunch/`, `.gitignore`, `.gitattributes`, the instruction files `AGENTS.md` and `CLAUDE.md`, and the settings of your assistant, for example `.claude/` and `.mcp.json`.

From now on, new memory goes along with your own commits. Hunch makes no commits of its own unless you [choose that](features/quiet-git.md).

## The commands you need

Your assistant does the rest. In a terminal, these are enough:

| Command | What it does |
| --- | --- |
| `hunch` | Shows what it remembers, what it did this week and what needs you |
| `hunch sync` | Puts memory, documents and team in order |
| `hunch why <file>` | Says why a file is the way it is |

```console
$ hunch
🧠 Hunch in shop

  Remembers    14 decisions, 3 rules
  This week    4 saved, 9 shown to your assistant in 6 conversations, 1 change stopped
  Needs you    1 rule and 1 decision to sign: tell your assistant "what needs my sign-off?"

  hunch sync         put everything in order
  hunch why <file>   why it is the way it is
```

## Does your project have a history already?

Let Hunch draft decisions from it:

```console
$ hunch backfill --since 90d
Backfilling from 3 commit(s) since 90d…
  ✓ 10a4a733 fix: show a comma in prices
  ✓ 6714d502 Free shipping from 50 euro
  ✓ 71c6ef3b Small shop: sessions, prices, checkout
Done: 3 decision(s) seeded (0 via LLM, 3 heuristic), 0 skipped.
```

These are drafts of low certainty. They are as good as your commit messages. If you have a coding assistant with a subscription on this machine, Hunch can use it to write better ones: see `hunch provider`.

## For a public project

The memory is part of your repository, so everybody can read it. That is often what you want. Two things to know:

- Hunch leaves out what looks like a password or key, and warns about a path on your machine. It can't judge what is sensitive for your business.
- To keep the memory out of the public repository, give it a [place of its own](features/private-work.md#keep-the-whole-memory-elsewhere): `hunch private --repo <address of a private repository>`. What was already recorded moves there too.

## For a team

**The simple way:** commit the files from step 4 and push. Teammates only have to pull. In a new copy of the project, the first assistant session adds the Git hooks by itself. The memory travels with the code, branch by branch.

**One memory for everybody, at once:** put the memory in its own private git repository. A decision then reaches the others without waiting for a merge. The first person connects it, before `hunch init`:

```bash
hunch shared --repo git@github.com:acme/shop-memory.git
hunch init
git add -A
git commit -m "Set up Hunch with a shared memory"
git push
```

Every teammate does this once per machine:

```bash
hunch shared --trust
hunch init
```

More in [Team](features/team.md).

## In Claude Code on the web

A web session works on a fresh copy of your repository. Two things make Hunch work there:

1. **Commit the files from step 4**, including `.claude/` and `.mcp.json`. The session then finds Hunch by itself, and downloads it from npm. The session's network access must allow npm.
2. **For the git part, add this to the setup script** of your cloud environment, with your project's folder name in place of `shop`:

```bash
npm i -g @davesheffer/hunch
if [ -d shop ]; then (cd shop && hunch init); fi
```

Without the second step your assistant still gets the memory and can add to it, but commits made in the session are not checked and don't bring waiting memory along.

If the project's memory is in a [shared repository](features/team.md), the setup script connects it first. The session needs access to that repository too:

```bash
npm i -g @davesheffer/hunch
if [ -d shop ]; then (cd shop && hunch shared --trust && hunch init); fi
```

Without `--trust`, `hunch init` still sets up the session, but shows none of the team's memory.

Memory saved in a web session has to be committed and pushed like your code, or it is gone when the session ends. Shared memory is pushed by itself.

## Check that it works

```bash
hunch doctor
```

When all is well that is a few lines. Otherwise it names only what is wrong, the worst first, each with the one thing to do. `hunch doctor --details` prints every check. To see it per assistant:

```bash
hunch integrations check
```

An assistant is called "verified" only after Hunch saw it work, so use it once first.

| What you see | What to do |
| --- | --- |
| Claude Code reads none of the project's settings, permissions included | It is too old for them, and Hunch's server says so. Run `claude update` |
| The assistant doesn't know about Hunch | Restart it. In Codex, trust the commands in `/hooks` |
| "Hunch's Git hooks don't run at your commits" | Run `hunch init`. Git hooks are not copied when you clone. Where husky or another tool runs your hooks, it prints the lines to add |
| Your assistant is under "not configured" | Run `hunch init --all-assistants` |
| "Hunch is off" at the start of a session | Your Node is older than 22.13. Update it and start a new session |
| `npm publish` would put the memory into the package | List what you publish under `"files"` in `package.json`, or set `"private": true` if you never publish it |
| Nothing is found for a file | Nothing is recorded about it yet. Save a decision or run `hunch backfill` |

## Update

In each project that uses Hunch:

```bash
hunch update
```

This updates Hunch and everything it set up in the project. When the new version listens to more in an assistant you already use with Hunch, that is added too. Other assistants are left alone, and your own settings stay. Commit the changed files and restart your assistant. `hunch update --dry-run` says what would be updated. You can also ask your assistant to "update Hunch".

## Remove

```bash
hunch uninstall --dry-run   # shows what would go
hunch uninstall             # removes Hunch, keeps your memory in .hunch/
hunch uninstall --purge     # removes the memory too
```

Your own text in shared files stays. `--details` lists every file. The command leaves a small file, `.hunch-removed`, so that nothing sets Hunch up here again. Commit it. To come back, run `hunch init`: your memory is still there. With the [plugin](features/plugin.md) you can also ask your assistant to add Hunch back.

Next: [How Hunch fits together](how-it-fits.md).
