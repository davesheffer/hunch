# Privacy

**Hunch runs on your computer. We run no server for it, and there is no account and no telemetry.** What it remembers is in files in your own project. We don't receive your code, your messages or your memory, and we can't see who uses Hunch.

This page covers Hunch itself, its plugin for Claude, its extension for VS Code, and this website.

## Where your memory is

| What | Where |
| --- | --- |
| Decisions, rules, bugs and findings | `.hunch/` in your project. They go into your Git history, and to everyone who can read the repository |
| Private and team memory | A separate Git repository that you name. See [Private work](features/private-work.md) and [Team](features/team.md) |
| The search index, and a log of which memory your assistant was shown | `.hunch-cache/` and ignored files in `.hunch/`. They are not committed. The log names files, commands and records, with no text of your messages. Details of a task go after 90 days |
| Notes for this copy of the project | `.git/hunch/` |
| Your answers, such as "always update", the last version check, and a random name for this computer | A folder `hunch` in your user's cache folder and in your user's settings folder: `~/.cache/hunch` and `~/.config/hunch` on Linux |
| Short notes for running sessions | The system's temporary folder |

What looks like a password or key is left out of a record.

Apart from what is saved as memory, Hunch does not keep what you write in a conversation. Two settings change that, and both are off until you turn them on. With [`chat_notes`](settings.md), your messages are kept on this computer until your next commit, for at most three days, so that the saved decision knows the reason. With `"taskTitles": "prompt"` in `.hunch/local.json`, a task is named after the first line of your message.

## What Hunch reads

The memory, your project's files and its Git history. When your assistant tells Hunch about an event, Hunch also gets your message, and the tool that is used with its input and result. Where needed it reads the end of the conversation file that your assistant keeps on your disk. All of this happens on your computer.

## What leaves your computer

| What | When | Where it goes | Turn it off |
| --- | --- | --- | --- |
| A question for the newest version. It names the package `@davesheffer/hunch` and nothing about you or your project | At most once a day, when you run an installed `hunch` in a terminal, and with `hunch doctor` and `hunch update` | The npm registry | `HUNCH_NO_UPDATE_CHECK=1` for the daily one |
| The download of Hunch | The first time `npx` runs a version, and with `hunch update` | The npm registry | Install Hunch in the project |
| Your memory | Only if you gave it a repository of its own: when something is saved, and when it is brought up to date | That repository, with your own Git access | Keep the memory in the project |
| The change and message of a commit, to draft a decision from it. With `chat_notes` on, also what you said before it | When you commit from Claude Code or Codex, or named an assistant for it | That assistant, run on your computer with your own subscription | `hunch provider deterministic` |
| A question for the pull request that a commit names, to read its text for the draft | With such drafts, if GitHub's `gh` is installed | GitHub, with your own `gh` sign-in | `HUNCH_PR_CONTEXT=0` |
| The same text for a draft | Only if you set `HUNCH_SYNTH_BASE_URL` | The address you set | Take the setting out |
| The download of a language model | Only if you installed the extra package for [search by meaning](features/ask-hunch.md#search-by-meaning), at its first use | Hugging Face. The search itself runs on your computer | Take the package out |

Hunch also gives memory to your assistant. That is what it is for. The memory becomes part of the conversation, so the terms of your assistant's maker apply to it.

Each of these services sees your internet address, as with any request, and has its own privacy terms.

## The plugin for Claude

[The plugin](features/plugin.md) carries its own copy of Hunch. It asks for no newer version and downloads no packages. It works on your computer, or on the cloud machine of your session. If you say yes to adding Hunch to a project, the files it writes start the project's own Hunch through `npx`, as in the table above.

## This website

The website has no sign-up and no forms. It is hosted by Vercel, which handles the requests. It uses Vercel Web Analytics and Speed Insights, which count page views and measure how fast pages load. The fonts come from Google Fonts, so your browser asks Google for them.

## How long things are kept, and how to delete them

Your memory stays until you delete it. Short notes for sessions are cleared by Hunch or by your system.

- **In a project:** `hunch uninstall` removes what Hunch set up, and `hunch uninstall --purge` the memory too. What was committed stays in your Git history.
- **On your computer:** delete the two `hunch` folders named above.
- **The plugin:** remove it in your Claude settings, or with `/plugin` in Claude Code.

We hold no data about you, so there is nothing we could look up or delete.

## Children

Hunch is a tool for people who write software. It is not meant for children.

## Questions and changes

Ask in the [issues on GitHub](https://github.com/davesheffer/hunch/issues), which are public. When something on this page changes, the [history of the file](https://github.com/davesheffer/hunch/commits/main/docs/privacy.md) shows what and when.
