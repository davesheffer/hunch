# Hunch

**Coding assistants that respect what your team decided.**

Hunch remembers why your code is the way it is, guides your coding assistants as they work, and can stop changes that break your rules. It only warns by default. In strict mode it can stop a change that breaks a signed rule.

[![npm version](https://img.shields.io/npm/v/@davesheffer/hunch?color=2742ff&label=npm)](https://www.npmjs.com/package/@davesheffer/hunch)
[![GitHub stars](https://img.shields.io/github/stars/davesheffer/hunch?color=2742ff&label=%E2%98%85%20star)](https://github.com/davesheffer/hunch)
[![license](https://img.shields.io/badge/license-FSL--1.1--ALv2-2742ff)](LICENSE)

[![Watch: Hunch Memory in 2 minutes](https://img.youtube.com/vi/m2PM6pV7D9Y/maxresdefault.jpg)](https://www.youtube.com/watch?v=m2PM6pV7D9Y)

▶ **[Watch Hunch Memory in 2 minutes](https://www.youtube.com/watch?v=m2PM6pV7D9Y)**, then the [7-episode series](https://www.youtube.com/playlist?list=PLIXqtdE0LcNI) on setup, hooks, memory capture, delivery, rules, drift and teams.

![Hunch refuses a staged change that imports lodash, citing the blocking rule it breaks](site/assets/hunch-blocks-it.gif)

*Strict mode, which you turn on yourself. By default this is a warning.*

- **It remembers** why your code is the way it is: decisions and what was turned down, bugs, rules, open problems and thoughts that are not settled yet.
- **It guides** your assistant by handing it the right part of that memory when you ask something, and when it is about to change a file.
- **It protects** what you decided: it warns when a change breaks a rule or brings back something you turned down. You decide what happens next.

The memory lives in your git repository, as files. It works with Claude Code, Codex, Cursor, VS Code with Copilot, Windsurf, Antigravity and any other assistant that can use MCP tools. You need no account.

## Does it help?

We gave an assistant tasks in which the obvious first try was one that a teammate had already ruled out, found or decided. It repeated the known mistake in **60 of 69 runs without Hunch, and in 0 of 68 runs with it**.

We wrote those tasks ourselves, and each is a trap on purpose. The assistant without Hunch had the code and the commit messages. The runs show that the memory arrives and is used. They don't show how often your team would hit such a mistake, and on a small task Hunch adds a few cents. [How it was measured](bench/team-ab/README.md), so that you can run it yourself. [All measurements of 2.4.0](bench/README.md), with ordinary tasks from real projects too: there Hunch costs about the same as no Hunch.

## Start

You need Node 22.13 or newer, and a project in git.

```bash
npm i -g @davesheffer/hunch
cd your-project
hunch init
```

In Claude Code you don't even need that: with [the plugin](docs/features/plugin.md#get-it), your assistant offers Hunch in every project that has none, and one yes sets it up.

Restart your assistant and tell it:

> We keep sessions on the server. We turned signed tokens down, because they stay valid until they expire. Save that as a decision.

In a new conversation, ask why sessions are kept on the server. That's all. Hunch only informs until you decide otherwise, and makes no commits of its own.

In the terminal, three commands are enough: `hunch` shows what it remembers, what it did this week and what needs you, `hunch sync` puts everything in order, and `hunch why <file>` says why a file is the way it is.

If your terminal can't find `hunch`, run `npx -y @davesheffer/hunch@latest init` in the project. For teams, public projects and Claude Code on the web, see [Start in five minutes](docs/start.md).

## The parts

| Part | What it does |
| --- | --- |
| [Memory](docs/features/memory.md) | Keeps decisions, rules, bugs and findings |
| [Thinking](docs/features/thinking.md) | Keeps what you are still weighing, apart from what you decided |
| [Help for your assistant](docs/features/assistant-help.md) | Gives your assistant the right memory by itself |
| [Ask Hunch](docs/features/ask-hunch.md) | Answers your questions about the code and its history |
| [Sign-off](docs/features/sign-off.md) | Lets a person approve, change or drop what was written down |
| [Veto](docs/features/veto.md) | Notices when a change brings back something you turned down |
| [Hunch Guard](docs/features/hunch-guard.md) | Checks commits and pull requests |
| [Tasks](docs/features/tasks.md) | Shows what Hunch did for each piece of work |
| [Team](docs/features/team.md) | Shares one memory between people and machines |
| [One install for every project](docs/features/plugin.md) | Brings each project's memory to every Claude Code session, and connects your projects |
| [Private work](docs/features/private-work.md) | Keeps unfinished or sensitive memory to yourself |
| [Quiet git](docs/features/quiet-git.md) | Decides how memory gets into your git history |
| [Project DNA and footprint](docs/features/dna-and-footprint.md) | Shows the project's habits, and how much text Hunch adds |
| [Designs and documents](docs/features/designs-and-documents.md) | Reads your designs and decision documents, and writes new ones |
| [Smart testing](docs/features/smart-testing.md) | Runs the tests a change can affect, and remembers failures |
| [Policies](docs/features/policies.md) | Keeps the structure of your code the way you decided |
| [Health and care](docs/features/health-and-care.md) | Finds what is broken or out of date |
| [DevOps files](docs/features/devops.md) | The same memory for containers, pipelines and infrastructure |
| [State server](docs/features/state-server.md) | Shares records between agents that don't work in one repository |

New to the words? [How Hunch fits together](docs/how-it-fits.md) follows a small team through one day.

## Update and remove

```bash
hunch update                # in each project: Hunch and everything it set up
hunch uninstall --dry-run   # shows what would go
hunch uninstall             # removes Hunch, keeps your memory
```

Hunch looks for a new version at most once a day. `HUNCH_NO_UPDATE_CHECK=1` stops that.

## Your data

- Everything stays in your repository and on your machine, unless you connect a shared or private memory repository of your own.
- Hunch can use your assistant's subscription to write better drafts. It never uses a paid API unless you allow it.
- Memory in a public repository is public. [Private work](docs/features/private-work.md) shows how to keep it apart.

## Learn more

- [Documentation](docs/README.md), with all [settings](docs/settings.md) and the [reference](docs/reference.md)
- [Documentation on the website](https://www.hunchmemory.com/docs)
- [Which actions need a person](docs/person-actions.md) and [the life of a rule](docs/rule-lifecycle.md)
- [Changelog](CHANGELOG.md)
- [VS Code extension](vscode-extension/README.md)
- [Hunch on Glama](https://glama.ai/mcp/servers/davesheffer/hunch), where you can browse its MCP tools before you install it
- [Questions and problems](https://github.com/davesheffer/hunch/issues)
- [Contributing](CONTRIBUTING.md)

## Licence

[FSL-1.1-ALv2](LICENSE) (Functional Source License). Use it, modify it, and run it for your own work, internal or commercial; you can't make it available to others in a commercial product or service that competes with Hunch or with services built on it (see Permitted Purpose in [LICENSE](LICENSE)). Each release converts to Apache-2.0 two years after it ships. Releases before this change keep the license they shipped with.
