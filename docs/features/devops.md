# DevOps files

Decisions about how your software runs are kept like any other: containers, pipelines, infrastructure and database changes.

## When you use it

- Someone asks at night why this base image was chosen.
- An assistant wants to add a service you decided against.
- A pipeline has a rule that nobody can see from the file.
- You tell your assistant to deploy. It hears what you recorded about deploying before it starts.

## In chat

> Save as a decision: we keep the queue in Postgres and don't run Redis. One service less to look after at night.

> Pin every action to a released version, never to a branch. Remember that.

## Example

A commit message that explains itself is enough to start with:

```console
$ hunch why Dockerfile
DECISIONS:
  • dec_1fc24ef10e [accepted] Run the shop in containers

$ hunch why dec_1fc24ef10e
  context: We use Alpine images because the registry quota is small. Debian images were turned down for their size.
  files: .github/workflows/deploy.yml, Dockerfile, compose.yaml, infra/main.tf, migrations/001_cents.sql
```

A new service that brings back something rejected:

```console
$ hunch check --working
  ⚠ “One Postgres, no Redis” (dec_f5b7209041) (a warning)
      rejected: Redis for the queue
      seen in:  image redis:7, compose.yaml
```

And the rule for the pipeline:

```console
$ hunch why .github/workflows/deploy.yml
CONSTRAINTS (must not break):
  • con_29042c8a63 [warning · draft, not in force] Pin every action to a released version, never to a branch
```

Before your assistant runs a command such as `terraform apply` or `docker compose up`, it hears what is recorded for the files that command uses:

```console
Hunch: what is recorded for the files this command uses.
- Decided: We stay on one db.t3.small. Rejected: Redis for the queue. (dec_c7d5e4fed3)
```

## How to do it

Everything works as on the other pages: [save](memory.md), [ask](ask-hunch.md), [sign](sign-off.md), [check](hunch-guard.md). Give a rule the files it is about, for example `--scope "infra/**"` or `--scope ".github/workflows/**"`.

To keep the steps of a release or a restore, save a [runbook](ask-hunch.md#recurring-work).

## Limits

- Decisions, rules and checks work for every file. For Dockerfiles, SQL and Terraform Hunch doesn't know what depends on what. For YAML it knows more. `hunch index` lists the files it can't read.
- Hunch looks at files. It doesn't see your servers, your cloud account or what is deployed.
- Never put a password or key into a record. Hunch leaves out what looks like one and writes `[secret]` in its place, but it can miss some.
