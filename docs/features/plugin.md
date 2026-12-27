# One install for every project

A plugin for your Claude account. Install it once, and every Claude Code session has the memory of the project you work in, on your computer and in the cloud.

## Get it

1. Download [hunch-global.zip](https://github.com/davesheffer/hunch/releases/latest/download/hunch-global.zip).
2. Upload it under [Plugins](https://claude.ai/customize/plugins) in your Claude settings.

New sessions have it from then on, on every computer you are signed in on and in the cloud. For a newer version, upload the new file in its place.

Or install it in Claude Code on one computer, where it can also be updated:

```text
/plugin marketplace add davesheffer/hunch#plugin
/plugin install hunch-global@hunch-account
```

For a newer version, run `claude plugin marketplace update hunch-account` and then `claude plugin update hunch-global@hunch-account`.

The plugin carries its own copy of Hunch. It downloads no packages and has no telemetry. What it reads, keeps and sends is on the [privacy page](../privacy.md).

## When you use it

- You start Claude Code in the folder above your projects, and work in several of them at once.
- You open a cloud session for a project that nobody ran `hunch init` in.
- Something you decided in one project matters in another.

## What you notice

You work as always. Your assistant goes by the file it opens, the command it runs or the project you name, and gets the memory of that project.

- **A project with its own Hunch** keeps using it. Nothing is said twice.
- **A project without Hunch memory** stays as it is until you say yes. You are asked once.
- **What you decide** is saved in the project you decided it for.

## Adding Hunch to a project

There is nothing to set up. When you work in a project that has no Hunch, your assistant does what you asked first and then asks one question:

> shop has no Hunch yet, which remembers the reasons behind the project for every later session. Add it?

- **Yes** sets up everything on the spot: the memory, the hooks and tools for every supported assistant (Claude Code, Cursor, VS Code, Codex, Windsurf, Antigravity and more) and the Git hooks. It works right away, in the same session, and keeps itself up to date. Commit the files, and every teammate and every cloud session has Hunch too, with or without the plugin. The assistants then start the project's own Hunch, which `npx` downloads the first time. The map of your code follows with your next commit.
- **No** leaves one small file, `.hunch-removed`, that only holds your answer. Commit it, and nobody is asked again in that project, in the cloud either. `hunch init` in the project, or a later yes, takes the no back.
- **No answer** counts as "not now". You are not asked again on that computer. A cloud session starts on a new machine, so it may ask once more there.

You can change your mind whenever you like. Ask "do I have Hunch here?" and your assistant tells you, also that you said no before. Then say yes. The same goes for a project Hunch was removed from: a yes brings it back, with the memory that is still there.

You are not asked in a project you only downloaded to look at, until something in it is changed.

## Decisions that reach another project

Name the other project when you decide, and it will hear about it:

> Save as a decision: every amount in a response is in whole cents, so billing-web divides by 100.

The decision stays in the project you made it in. When somebody edits `billing-web`, their assistant hears:

```text
- billing-api decided: Every amount in a response is in whole cents, so billing-web divides by 100. (dec_1fc24ef10e)
```

The projects need to be in the same folder, as `billing-api` and `billing-web` next to each other. Hunch listens to projects of the same owner and to those you commit in on this machine. It doesn't listen to other people's code that you only downloaded.

A project whose name is an everyday word, like `web` or `docs`, is recognised when you write "the web project" or `acme/web`.

## Keeping Hunch up to date

When you change something in a project whose own Hunch is older than the one in the plugin, your assistant does your work first and then asks once whether to update it. You have three answers:

- **Always** updates this project and, from then on, every other project you work in on this computer, without asking. It also adds what an older setup never had, such as hooks for another assistant. You see one line: "Hunch updated to 2.3.0".
- **Yes** updates this project now and shows you the files. You commit them.
- **No**, or no answer, changes nothing. On your computer you are not asked again until the next version.

With "always", each update gets a small commit of its own. Nothing is pushed, and your own unfinished changes stay out of it. On `main`, on a branch you deploy from, or where the project's [`auto_commit`](../settings.md#auto_commit) setting is `false` or leaves your branch out, there is no separate commit: the files go along with your next one.

If the project has Hunch in its `package.json`, your assistant runs the update with the project's own package manager, so you see the command. Those files go along with your next commit.

A project with a newer Hunch than the plugin is left alone.

If something needs your hand, such as a workflow file you changed yourself, your assistant tells you what it is and commits nothing.

A cloud session starts on a new machine. It knows your "always" from the project you said it in, where it is kept as `"update": "always"` in `.hunch/config.json`. That also counts for teammates who use the plugin. In another project it asks once more.

Changed your mind? Say "ask me before updating Hunch".

To never be asked, set `HUNCH_NO_UPDATE_CHECK=1`.

## Good to know

- Nobody has to run `hunch init` in a new copy of a project. Git doesn't copy its own hooks when somebody clones, so the first Claude Code session, or another assistant's, adds them to that copy and says so in one line. If you take them out, they stay out.
- The check on GitHub pull requests is a separate step, because it adds a workflow file: `hunch ci`. Once it is there, "always" keeps it up to date too.
- Started above your projects, your assistant can also ask each project's memory and save to it. Say which project you mean. The less used tools, such as comparing branches, are there when a session starts inside a project.
- In a cloud session, only the projects you added to that session are there.
- Memory in a separate private repository needs `hunch shared --trust` once per machine. A cloud session is a new machine each time, so [put it in the setup script](../start.md#in-claude-code-on-the-web).
