# One install for every project

A plugin for your Claude account. Install it once, and every Claude Code session has the memory of the project you work in, on your computer and in the cloud.

## When you use it

- You start Claude Code in the folder above your projects, and work in several of them at once.
- You open a cloud session for a project that nobody ran `hunch init` in.
- Something you decided in one project matters in another.

## What you notice

You work as always. Your assistant goes by the file it opens, the command it runs or the project you name, and gets the memory of that project.

- **A project with its own Hunch** keeps using it. Nothing is said twice.
- **A project without Hunch memory** stays as it is. Nothing is added to it.
- **What you decide** is saved in the project you decided it for.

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
