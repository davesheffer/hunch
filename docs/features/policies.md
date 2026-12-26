# Policies

A policy keeps the structure of your code the way you decided: which part may call which. Hunch tests it against your own history before you switch it on.

## Which do I need?

| You want to say | Use |
| --- | --- |
| "Don't use this package" or "don't write this" | A [rule](memory.md) |
| "This function never reaches that one" | A structure check, below |
| The same, blocking for a large team, and tested first | A policy |

Most projects need no policies.

## A structure check

```console
$ hunch conform --add "formatPrice never reads a session" \
    --assert not-calls --subject formatPrice --object readSession --transitive
```

`--subject` is the name of a function, or `file:name`. `--assert` can be `calls`, `not-calls`, `imports`, `not-imports` or `exists`. `--transitive` counts indirect ways too.

`hunch conform` then checks all of them. A new one is a draft. It fails nothing until a person accepts it with `hunch review --accept <id>`. After that, `hunch conform --strict` fails when it is broken.

## From a check to a policy

| Step | Command | Who |
| --- | --- | --- |
| Make a draft from the decision | `hunch policy compile <decision-id>` | Anyone |
| Test it on your history, and on broken copies of your code | `hunch policy prove <policy-id>` | Anyone |
| Read what it says and how the test went | `hunch policy card <policy-id>` | Anyone |
| Switch it on | `hunch policy accept <policy-id> --advisory --actor human:dana` | A person |
| Check the code | `hunch policy evaluate --strict` | Anyone, or CI |

`--actor` writes down who decided. Hunch still asks you to show that you are a person.

Use `--blocking` in place of `--advisory` to let it stop a change. Hunch allows that only after a good enough test.

In chat: "Which policies are waiting for me?" or, in the terminal, `hunch escalations`.

## Change or end a policy

These need a person too. An assistant that tries one of them, or tries to switch a policy on, is refused.

| Command | What it does |
| --- | --- |
| `hunch policy demote <id> --actor human:dana --reason "..."` | A blocking policy only warns from now on |
| `hunch policy withdraw <id> --actor human:dana --reason "..."` | Take back your approval of a policy that warns |
| `hunch policy retire <id> --actor human:dana --reason "..."` | End it |
| `hunch policy exception <id> --parent <id> --actor human:dana --reason "..."` | Allow a narrow exception to a wider policy |

Dropping a policy, or a decision that a person signed, in the same change that breaks it doesn't help: `hunch check --strict` still fails.

## Limits

- The test works for JavaScript and TypeScript.
- Hunch follows calls it can read in the code. A call that is only decided while the program runs can be missed.
- A name that your code doesn't have is accepted, because you may write it next. `hunch conform --add` warns you. Look for a typo then.
