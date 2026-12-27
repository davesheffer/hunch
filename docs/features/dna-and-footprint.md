# Project DNA and footprint

One card for whoever is new here: why the project is the way it is, how the team writes, and what Hunch itself takes.

```console
$ hunch dna
🧬 shop

  Why          12 decisions, 3 rules, 5 ideas turned down
               · Prices are whole cents
               · Sessions live in Postgres
               · Dates are formatted with Intl

  How          the latest commits read like this
               · cart: round the total once, at the end
               · checkout: keep the address when payment fails
               · docs: how to run the tests on Windows
               tests live in files like test/cart.test.js

  Covered      14 of the 20 files your team changes most have a reason written down
               missing: src/pay.js, src/tax.js, deploy/k8s/web.yaml

  Footprint    about 3.8k tokens a conversation, and 43 with each further message
```

| Part | What it tells you |
| --- | --- |
| Why | What was decided, which rules hold and how many ideas were turned down, with the newest decisions |
| How | Real examples of how the team writes, from the last 90 days |
| Covered | Which of the files that change most have a reason written down, and which don't. Those are the best ones to talk about next |
| Footprint | How much text Hunch adds to your assistant's conversation |

The card is for people. Your assistant doesn't get it: it reads the Git history by itself, and in our test it wrote no better with these examples in hand.

## Habits in detail

For scripts, and to compare two versions, the habits seen in commit titles and instruction files can be read one by one:

| Command | What it does |
| --- | --- |
| `hunch dna inspect` | Show the habits |
| `hunch dna match --kind commit --title "Round the total"` | Score a title against them |
| `hunch dna diff v1.0 v2.0` | Show how they changed |

A habit is an observation. It never becomes a rule by itself. A young project shows none.

## Footprint

Everything Hunch tells your assistant takes room in the conversation. This measures how much:

```console
$ hunch footprint
mcp.tools_list             13955  ~3489
mcp.hunch_context           1041  ~261
grounding.block              757  ~190
hook.prompt.reminder         331  ~83
```

The first number is characters, the second an estimate in tokens. Here the list of tools is about 3,500 tokens, once per conversation, and a brief about one file 260. Your numbers depend on your memory and version.

To see what reached your assistant over time, and what never did:

```bash
hunch served
```

## Make it smaller

| Step | Effect |
| --- | --- |
| Leave `mcp_tools` at its default | The assistant sees only the everyday tools |
| Keep `quiet_empty` on | Nothing is said when there is nothing to say |
| Retire rules nobody needs, with `hunch retire-constraint <id>` | Less arrives with every file |
| Give a rule a narrow scope | It arrives only where it matters |

These settings are explained in [Settings](../settings.md).
