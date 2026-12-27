# Veto

When a project turns something down, Hunch remembers it. If a later change brings it back, you hear about it.

## When you use it

You don't have to do anything. It works for every decision that names what was rejected. It is useful when people and assistants change often, because a good idea that was already tried looks new to everyone who wasn't there.

## In chat

Say what you turned down when you save a decision:

> Save as a decision: we keep the queue in Postgres. We turned Redis down, because it's one more service to look after at night.

Hunch answers with what it will watch for:

```console
Hunch warns when a change brings back "Redis for the queue"
(the container image redis, ... or the package redis, ioredis, ... or the command redis-server, redis-cli,
anywhere in the repository).
```

Later, when a change adds it:

```console
$ hunch check --working
Brings back 1 approach(es) this project decided against:

  ⚠ “One Postgres, no Redis” (dec_f5b7209041) (a warning)
      rejected: Redis for the queue
      chosen:   The shop keeps its queue in Postgres.
      seen in:  image redis:7, compose.yaml
      decided:  written down by an assistant, not confirmed by a person, 2026-12-25

  If this is on purpose, record a new decision that supersedes the old one.
```

You see this when your assistant is about to make the change, when you commit, and on the pull request.

A thing can be turned down for one use only. "Redis sessions" and "JWT in localStorage" warn when the change has to do with sessions or localStorage. Redis for a cache stays free.

## In the terminal

| Command | What it does |
| --- | --- |
| `hunch veto` | Check what is staged |
| `hunch veto --base main` | Check a whole branch |
| `hunch veto backfill` | List what Hunch watches for, and what it can't check |

```console
$ hunch veto backfill
Hunch notices when a change brings back 1 of 1 rejected alternative(s) in 1 decision(s);
0 can't be checked automatically …
These warn. To make one block, a person confirms it: hunch review --accept <decision-id>
```

## Make it block

A veto warns. To let it stop a change, a person accepts the decision with `hunch review --accept <id>`, or answers "apply as blocking" in a [sign-off](sign-off.md). Hunch first shows what would be stopped.

## In a team

Everyone is warned, whoever made the decision. The [pull request check](hunch-guard.md) also covers people who don't use Hunch.

## Limits

- Hunch can watch for things it can recognise: a package, a container image, a command, a name in the code. "Rounding each item" is an idea. It is remembered and shown, and can't be checked. The answer then says "can't be checked automatically".
- `hunch new decision` often can't tell what to watch for. In chat, your assistant names the packages and images, which works better.

## Common problems

**The warning is right, but we changed our mind.** Save a new decision and let it replace the old one: `hunch supersede <old> --by <new>`. The warning stops.
