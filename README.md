# Hunch

**Hunch is memory for the projects you work on with Claude.** It remembers what you decided and why, what you turned down, your rules and past bugs. When Claude opens or changes a file, the part of that memory that belongs to the file arrives by itself. So a new session follows what you agreed in an earlier one.

The memory is made of small files in a folder called `.hunch` inside your project. You need no account.

## How to use it

Install the plugin and work as you always do. You need [Node](https://nodejs.org) 22.13 or newer and a project in Git.

In Claude Code:

```
/plugin marketplace add davesheffer/hunch#plugin
/plugin install hunch-global@hunch-account
```

1. When you work in a project without Hunch, Claude does what you asked and then asks once whether to add it. A yes sets everything up on the spot. A no is kept in the project, and nobody is asked there again.
2. From then on, tell Claude what to remember, in your own words and in any language.
3. Let the new files go along with your next commit. Teammates and later sessions get the memory from there.

Some things to say:

- "We keep sessions on the server and don't want signed tokens in the browser, because they stay valid until they expire. Save that as a decision."
- "Why do we round prices this way?"
- "Which rules hold for the checkout?"
- "From now on, every amount is in whole cents. Make that a rule."
- "Do I have Hunch in this project?"

In a project that has its own Hunch, that one does the work and the plugin stays out of its way. If you start above several projects, Claude gets the memory of the project it is working in.

## What it runs

Everything the plugin runs is in this folder, as readable JavaScript. It installs nothing and downloads no code.

- **At session events** (a session starts, you send a message, Claude uses a tool, a helper agent starts, the conversation is shortened, Claude finishes) it runs `gate.cjs` with Node. That finds the project and runs the Hunch in `app/` there. Where there is no memory it only offers to add Hunch.
- **As a tool server**, `gate.cjs mcp` lets Claude ask the memory and save to it. It talks to Claude Code directly and opens no network port.
- **In the background**, a helper process answers the next event faster. It ends by itself about two minutes after the last one. `HUNCH_HOOK_DAEMON=0` turns it off. Once a day, a check looks for files that still follow a replaced decision.
- **Git**, to read history and changes. An update of a project gets a small commit of its own, where nothing stands in the way. It never pushes your code.

Hunch adds text to the conversation. By default it stops nothing. It holds an edit back only for a rule that a person confirmed, in a project whose settings ask for that. It doesn't change Claude's permission settings.

## What a yes adds to your project

A yes to "add Hunch?" runs the Hunch in this folder once and writes files into your project:

- the memory folder `.hunch`, and lines in `.gitignore` and `.gitattributes`
- a section in `CLAUDE.md` and `AGENTS.md`, and commands in `.claude/commands`
- settings that connect Claude Code, Cursor, VS Code, Codex, Windsurf and Antigravity to Hunch. If Windsurf or Antigravity is on your computer, its settings file in your home folder gets an entry too
- Git hooks in this copy of the project

**These settings and Git hooks start the project's own Hunch from npm:** `npx` with one exact version of the package [@davesheffer/hunch](https://www.npmjs.com/package/@davesheffer/hunch). The first start downloads it from the npm registry. That is how it works for teammates without this plugin.

A project added this way keeps itself up to date: when the plugin brings a newer Hunch, the plugin puts the new version into those files. In other projects Claude asks first: yes, no or always. A newer Hunch in a project is never set back. If Hunch is a dependency in your `package.json`, Claude gets the exact command for your package manager and runs it in the open.

## What it reads

The memory in `.hunch`, the project's files and Git history, and what Claude Code hands over at each event: your message, the tool and its input and result. Where needed it also reads the end of the conversation on your disk, to see which files were opened and to pick up a rule you stated. In projects in the same folder it looks for decisions that name the project you are in.

## What it sends and fetches

The plugin itself sends nothing to us or to anyone else. It has no telemetry, and Hunch has no server. What it gives to Claude becomes part of your conversation.

Three things use the network, and only if you set them up:

- **A shared or private memory repository.** If you gave a project's memory its own Git repository, Hunch fetches from it and pushes new memory to it, with your own Git access.
- **Search by meaning.** If you installed the extra package for it (`@huggingface/transformers`), that package downloads a language model from Hugging Face. The search runs on your computer.
- **The project's own Hunch**, as described above. What that one can reach is in the [privacy page](https://www.hunchmemory.com/docs/privacy).

## What it stores, and where

- **In the project:** `.hunch` is the memory, and goes into Git with your commits. `.hunch-cache` stays out of Git: the search index and a log of which memory was shown for which file or command. Your messages are not kept, unless you turn on `chat_notes`. A no is kept in `.hunch-removed`.
- **On your computer:** your answers and a random name for this computer, in the folder `hunch` under your user's cache and settings folders (`~/.cache` and `~/.config` on Linux). Small notes for running sessions are in the system's temporary folder.

What looks like a password or key is left out of the memory.

## Turn it off or remove it

- **In one project:** say no when asked, or have the project's own Hunch taken out with `npx @davesheffer/hunch uninstall`. The memory stays. Add `--purge` to delete it too.
- **Everywhere:** turn the plugin off or remove it in your Claude settings, or with `/plugin` in Claude Code. The files in your projects stay until you remove them as above. You can delete the two `hunch` folders on your computer.
- **No questions about updates:** set `HUNCH_NO_UPDATE_CHECK=1`.

[Documentation](https://www.hunchmemory.com/docs/plugin) · [Privacy](https://www.hunchmemory.com/docs/privacy) · [Source code and help](https://github.com/davesheffer/hunch)

Free for your own work, internal or commercial, under the licence in `LICENSE`.
