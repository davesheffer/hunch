# Project DNA and footprint

Two small views: which habits your project has, and how much text Hunch adds to a conversation.

## Project DNA

Shows habits that can be seen in the project's commits and instruction files. Today that is mostly how commit titles are written.

```console
$ hunch dna inspect
Evidence: … commit subject(s), 2 convention file(s)
TRAITS (1)
  Change titles usually omit terminal punctuation.
```

| Command | What it does |
| --- | --- |
| `hunch dna inspect` | Show the habits |
| `hunch dna match --kind commit --title "Round the total"` | Score a title against them |
| `hunch dna diff v1.0 v2.0` | Show how they changed |
| `hunch context <file> --include project-dna` | Add them to a brief |

A habit is an observation. It never becomes a rule by itself.

**Limits:** A young project shows no habits. With fewer commits than Hunch needs to be sure, the answer is "TRAITS (0)". It says little about your code yet.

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
