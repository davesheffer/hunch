# Designs and documents

Hunch reads decisions and designs you already have, and can write documents from its memory.

## Decision documents

Many teams keep decisions as files, often called ADRs, in a folder such as `docs/adr`. Hunch can read them:

```console
$ hunch import-adr docs/adr --dry-run
$ hunch import-adr docs/adr
✓ imported 2 ADR(s) … 2 of them work as unsigned advice
```

From then on they work like other decisions: your assistant knows them, and what they rejected is [watched for](veto.md). If you change a file, run the import again.

The other way round, `hunch export-adr docs/decisions` writes your decisions as such files. Don't edit those by hand. They are written again next time.

## Rules inside your documents

Mark a paragraph, and it becomes a rule:

```markdown
<!-- hunch:rule id=intl-dates scope=src/** severity=warning -->
Dates are formatted with Intl. We don't use a date library.
```

```bash
git add docs/style.md
hunch derive-rules docs
```

`hunch derive-rules docs --check` fails when the document and the rule no longer agree, which is useful in CI. `--accept-changes` takes over what you changed. Only a person can run that.

## A design

Hunch reads a design in Markdown with Mermaid diagrams, a `.mmd` file or a draw.io diagram. It then asks about what the design leaves open.

In chat: "Import design/checkout.md and go through the open questions with me."

```console
$ hunch import-hld design/checkout.md      # 4 components, 3 connections, 17 questions
$ hunch hld design/checkout.md             # shows the questions
$ hunch hld-answer design/checkout.md --question q_… "Orders are kept for ten years"
$ hunch hld-answer design/checkout.md --question q_… --skip
$ hunch hld-approve design/checkout.md     # when every question is answered
```

Only a person can approve a design, in a terminal. The approved file is then locked.

`hunch export-hld` writes one design document from the memory, to `docs/hld/HLD.md`. `hunch export-hld --check` tells you when it is out of date.

## Lock a file

A lock ties a file to your approval. Your assistant can't change it, and any other change is noticed.

| Command | What it does |
| --- | --- |
| `hunch lock design/checkout.md` | Lock it. Asks you in the terminal |
| `hunch locks --check` | Fail when a locked file changed |
| `hunch unlock design/checkout.md` | Release it. Asks you in the terminal |

## Keep a document true

Put a marker above a paragraph that repeats a decision:

```markdown
<!-- hunch:topic cart-life dec_e290237499 -->
We keep a cart for 24 hours.
<!-- /hunch:topic -->
```

When the decision is replaced, you hear about it:

```console
$ hunch heal
· docs.md — line 3: prose pinned to superseded dec_e290237499 (topic "cart-life");
  the current decision is dec_a97788f0df — "Cart kept for a week".
  Reconcile the prose with it, then re-pin.
```

Hunch doesn't change your text.

## A wiki

```bash
hunch wiki --no-llm
```

This writes a small wiki to `wiki/`: an overview, what is current, a page per part of the code, and a map you can open in a browser. Without `--no-llm`, your assistant's subscription writes the introductions. `hunch wiki --check` says which pages are out of date, `hunch wiki --heal` writes those again.

Look at it before you publish it. It contains what your memory contains.

## Limits

- An imported document is advice until a person signs it.
- A file with rule markers is read only after it was added to git.
- Hunch reads diagrams as text. It can't read a picture.
