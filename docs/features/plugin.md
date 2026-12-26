# One install for every project

A plugin for your Claude account. Install it once, and every Claude Code session has the memory of the project you work in, on your computer and in the cloud.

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

- **Yes** adds it on the spot: a `.hunch` folder and a few lines in `.gitignore`. Your assistant can save decisions right away. Commit the files, and every later session has the memory.
- **No** leaves one small file, `.hunch-removed`, that only holds your answer. Commit it, and nobody is asked again in that project, in the cloud either. You can delete it whenever you like.
- **No answer** counts as "not now". You are not asked again on that computer. A cloud session starts on a new machine, so it may ask once more there.

You can change your mind whenever you like. Ask "do I have Hunch here?" and your assistant tells you, also that you said no before. Then say yes.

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

When you change something in a project whose own Hunch is behind, your assistant asks once whether to update it. After your yes it changes the version in that project's settings and shows you the files. You commit them. On your computer it doesn't ask again until the next version; a cloud session starts fresh, so it may ask again there.

To never be asked, set `HUNCH_NO_UPDATE_CHECK=1`.

## Good to know

- Started above your projects, your assistant can also ask each project's memory and save to it. Say which project you mean. The less used tools, such as comparing branches, are there when a session starts inside a project.
- In a cloud session, only the projects you added to that session are there.
- Memory in a separate private repository needs `hunch shared --trust` once per machine. A cloud session is a new machine each time.
