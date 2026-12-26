# Ask Hunch

Ask about the code and its history, and get the recorded answer with its source.

## In chat

> Why is the session kept on the server?

> What depends on `formatPrice`? What could break if I change it?

> Have we seen this rounding error before?

> What did we decide this week?

> Which gaps do we know about in the checkout?

## In the terminal

| Question | Command |
| --- | --- |
| Why is this file, function or record the way it is? | `hunch why src/session.js` |
| What holds now for a topic? | `hunch why cart-life` |
| Where is something written about this? | `hunch query "how do people sign out"` |
| What should I know before I start? | `hunch context src/session.js` |
| What is in this project, folder or file? | `hunch structure src/session.js` |
| How does one part reach another? | `hunch path checkout formatPrice` |
| What does my branch touch? | `hunch impact main` |
| What is new, and what is planned? | `hunch now` |
| What changed in the memory? | `hunch log` |
| How did we get here? | `hunch timeline src/checkout.js` |
| Which gaps are known? | `hunch findings` |
| Which rules are there? | `hunch rules` |

## Example

```console
$ hunch structure src/session.js
# src/session.js — outline (3 symbol(s))
- readSession [function] loc 3, fan-in 1, fan-out 0
    called by: checkout @ src/checkout.js
- endSession [function] loc 3, fan-in 0, fan-out 0
- startSession [function] loc 5, fan-in 0, fan-out 0
```

"fan-in" is how many places use it, "fan-out" how much it uses itself.

```console
$ hunch timeline src/checkout.js
  • dec_a97788f0df [accepted] (2026-12-25 → now)
      Cart kept for a week
  • dec_e290237499 [superseded] (2026-12-25 → 2026-12-25) ↦ superseded by dec_a97788f0df
      Cart kept for a day
```

When a path has a typing error, `hunch why` says that there is no such file and names the closest one. When you ask it a question, it searches the memory:

```console
$ hunch why src/sesion.js
There is no src/sesion.js here. Did you mean src/session.js?
```

To ask what was believed earlier, add a commit, tag or branch: `hunch why src/session.js --as-of v1.4.0`.

## Plan ahead

A decision with `--status proposed` is a plan. `hunch now` lists plans under "Roadmap", apart from what is settled.

```bash
hunch new decision --title "Gift cards" --text "Sell gift cards from May." --status proposed
```

## Recurring work

Save the steps of a task you did, and find them the next time:

```bash
hunch runbook main~3..main --task "add a price rule"
hunch runbook --find "price rule"
```

Your assistant looks here before it works something out again.

## Search by meaning

Normal search goes by words. To also find records that say the same in other words, install the extra package once and prepare the search. It runs on your machine.

```bash
npm i -g @huggingface/transformers
hunch embed
hunch query "how do people sign out" --semantic
```

## Limits

- Hunch answers from what was recorded. "Nothing recorded" is an answer too.
- What depends on what is known for code Hunch can read: TypeScript, JavaScript, Python, Go, PHP, Elixir and YAML. For other files, decisions and rules work and dependents are unknown. `hunch index` names the files it can't read.
- Calls through an object's methods may be missing from the list of dependents.
