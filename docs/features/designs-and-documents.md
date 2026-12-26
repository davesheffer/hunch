# Designs and documents

Hunch reads decisions and designs you already have, and can write documents from its memory.

## Decision documents

Many teams keep decisions as files, often called ADRs, in a folder such as `docs/adr`. Hunch can read them:

```console
$ hunch import-adr docs/adr --dry-run
$ hunch import-adr docs/adr
✓ imported 2 ADR(s) … 2 of them work as unsigned advice
```

From then on they work like other decisions: your assistant knows them, and what they rejected is [watched for](veto.md).

When an imported file changes later:

- A new status, like "Superseded by ADR-7" or "Rejected", is taken over by `hunch sync`, once it is committed. A decision a person signed stays as it is, and `hunch sync` tells you.
- For a new text or a new file in that folder, `hunch sync` and `hunch drift` say so. Run the import again to take it over. Nothing you did not import is added by itself. Put `hunch: no` in a document's front matter to keep it out, and it isn't mentioned again.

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

`hunch export-hld` writes one design document from the memory, to `docs/hld/HLD.md`. `hunch export-hld --check` tells you when it is out of date, and `hunch sync` brings it up to date. One that you edited or locked stays as it is.

## Lock a file

A lock ties a file to your approval. Your assistant can't change it, and any other change is noticed. The approval carries your name as Git has it. To use another one, add `--reviewed-by <name>`.

| Command | What it does |
| --- | --- |
| `hunch lock design/checkout.md` | Lock it. Asks you in the terminal |
| `hunch locks --check` | Fail when a locked file changed |
| `hunch unlock design/checkout.md` | Release it. Asks you in the terminal |

## Specs

A spec is an ordinary Markdown file in your repository. There is nothing to import. One line at the top marks it:

```markdown
---
hunch: spec
---
# Checkout
```

You don't have to add that by hand. When your project has documents that read like a spec, your assistant asks you once which of them still hold, and marks those. You can also do it yourself:

```console
$ hunch specs
No document is marked as a spec.

These read like specs:
  docs/checkout-design.md
Mark the ones that still hold: hunch specs --mark <files...>

$ hunch specs --mark docs/checkout-design.md
✓ docs/checkout-design.md

$ hunch specs
Specs:
  docs/checkout-design.md  (names 3 code files; last edited 2026-11-02, that code changed in 4 commits since)
```

From then on, when your assistant opens `src/checkout/pay.js` and the spec names that file, it gets the sentence that names it, with the file and line to read on. So write the file name where you describe what it must do.

- A file that already has `type: spec` in its front matter counts too.
- A file with a date in its name, a numbered [decision document](#decision-documents), or `status: draft`, `superseded` or `shipped`, counts as history and stays silent. `hunch: spec` on a dated file overrules the date.
- When more than two specs name a file, your assistant gets those about the fewest files, the newest first, and the names of the others.
- When a file is renamed, the spec keeps working under the old name. `hunch drift` tells you the line that needs the new one.
- `.md` and `.mdx` files count, in any folder. Left out are files that Git ignores, hidden folders and other people's code, such as `vendor/` or `node_modules/`.
- `hunch specs` also lists marked documents that stay silent because of their status, and `hunch specs --mark` says so at once.
- A spec informs, it doesn't block. For something that must never happen, make it a [rule](memory.md).

## When a decision changes

Documents repeat decisions, and go out of date when a decision is replaced. When your assistant replaces one, Hunch tells it at once which lines were written for the old one. It then suggests the new text, and you say yes:

```console
$ hunch supersede dec_e290237499 --by dec_a97788f0df
✓ dec_e290237499 superseded by dec_a97788f0df …
Written for the replaced decision:
- docs/cart.md:3 "A cart is kept for a day."
```

Hunch finds a line when it names the decision, or when it was written in the same commit and says the same. It doesn't guess from the subject alone.

If the line stays as it is, you hear about it again:

- `hunch drift` and `hunch sync` list it for a month, also for a decision that a teammate replaced. A line that still holds can stay; after that month nobody mentions it.
- Where a spec has such a line, your assistant reads next to it that a newer decision came since.

The same goes for a decision you withdraw with `hunch remove`. The command shows the lines written for it, and `hunch drift` keeps naming a document that names the decision, until the text says that it was dropped.

## Keep a document true

Put a marker above a paragraph that repeats a decision:

```markdown
<!-- hunch:topic cart-life dec_e290237499 -->
We keep a cart for 24 hours.
<!-- /hunch:topic -->
```

When the decision is replaced, you hear about it:

```console
$ hunch drift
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
