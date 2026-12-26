# The life of a rule

A rule starts as a draft, a person puts it in force, anyone can object to it, and one day it is replaced or retired.

| State | Meaning | Effect |
| --- | --- | --- |
| Draft | Somebody proposed it, often your assistant | Reminds. Never blocks |
| Active | In force | Reminds, warns or blocks, as you chose |
| Challenged | Somebody thinks it is wrong | Stays in force until a person decides |
| Retired | Put away or replaced | None. You can still read it |

## What you can do

| To | Who | Command |
| --- | --- | --- |
| See all rules | Anyone | `hunch rules` |
| Read one | Anyone | `hunch rule show <id>` |
| Put a draft in force | A person | `hunch review --confirm <id>` |
| Object | Anyone | `hunch challenge <id> --reason "..."` |
| Settle an objection, the rule stays | A person | `hunch challenge clear <id> --reason "..."` |
| Replace it with another rule | A person | `hunch replace <old> --with <new> --reason "..."` |
| Retire it | A person | `hunch remove <id> --reason "..."` |
| Bring it back | A person | `hunch restore <id>` |

A person can also do all of this in chat: "that retry rule is too strict, make it a warning", or "bring back the rule about migrations". See [Sign-off](features/sign-off.md). The full list of what needs a person is in [Which actions need a person](person-actions.md).

The reason you give stays with the rule. A rule that is brought back returns to the state it had: a draft is a draft again.

## When a rule stops a change

A change is stopped only when all of this is true:

- The rule is blocking, and a person signed it.
- It says what to look for: `--forbid-dep` for a package, `--forbid-symbol` for a name in the code, `--match` for a piece of text.
- The new lines contain it. Lines that were there before don't count.

Your assistant's change is then refused at `hunch firmness strict`, and a commit or pull request fails with `hunch check --strict`. A rule without anything to look for is shown, and you check it yourself.

An example with output is in [Hunch Guard](features/hunch-guard.md).
