# How Hunch fits together

This page follows a small team through one working day. Dana and Noam build a web shop. They share one memory, and each works with a coding assistant.

## 9:00 A thought

Dana wonders whether a shopping cart should survive signing out. She tells her assistant:

> I'm not sure whether the cart should survive signing out. I lean towards keeping it by e-mail address. Keeping the session alive is out: signing out has to end it.

Nothing is decided, so this becomes a **thought**. Anyone on the team can see it:

```console
$ hunch thoughts
Should the cart survive signing out? [being considered, not agreed]
  dana, just now, on main
  considering: keep it by e-mail address, or in the browser
  leaning: by e-mail address
  ruled out: keep the session alive. Why: signing out has to end it
  files: src/checkout.js
```

## 10:00 A finding

While reading the checkout, Noam's assistant sees that it accepts a negative number of items. That is not today's work. It writes down a **finding**: something observed, with the evidence, that nobody has fixed yet.

```console
$ hunch findings
• [open/medium] Checkout accepts a negative count
    concerns: src/checkout.js
```

## 11:00 A decision

Dana and Noam talk about signing in. They choose sessions on the server and turn signed tokens down. Noam tells the assistant to save it. This is a **decision**: what was chosen, why, and what was rejected.

Hunch now also knows what would bring the rejected idea back, here a package:

```console
Hunch warns when a change brings back "jsonwebtoken: signed tokens stay valid until they expire"
(the package jsonwebtoken, jose, anywhere in the repository).
```

## 13:00 A correction becomes a rule

Dana's assistant wants to add a date library. Dana says: "Never use a date library here, format dates with Intl." The assistant does as told, and saves the sentence as a **rule**. It is a draft: it reminds, and it can't block.

## 13:30 A person's approval

Dana asks for a sign-off session. Hunch shows the rule: what it says, why, which files it covers, and what it would do. Dana answers in the chat. She can apply it, discard it, change the wording or archive it. If she wants it to stop changes, she says so: "apply as blocking".

**Only a person's approval makes a rule block.** An assistant can write a rule, and it can propose a better wording. It can't sign one.

## 15:00 A reminder at the right moment

The next week Noam has forgotten the talk about tokens, and Noam's assistant never knew. It starts to add `jsonwebtoken`. Before the change is made, it gets this:

```console
⚠ This project decided against "jsonwebtoken: signed tokens stay valid until they expire",
and this change to src/session.js brings it back (jsonwebtoken).
Chosen instead: A session lives on the server and is ended there.
```

Nobody had to look anything up.

## 17:00 A guard at the merge

Someone without an assistant opens a pull request that does the same. **Hunch Guard** checks it and leaves a comment:

```console
## Hunch: 1 thing worth a look
- Goes back to an approach that was turned down: ...
```

Nobody signed the decision, so this is a remark. If the change broke a blocking rule that Dana signed, the check would fail, and the team could refuse the merge until it is fixed.

## The words

| Word | What it means | Can it stop a change? |
| --- | --- | --- |
| **Thought** | Something a person is weighing. Not agreed | No |
| **Finding** | Something observed and not fixed yet, with evidence | No |
| **Bug** | A failure: what was seen, the cause and the fix | No |
| **Decision** | What was chosen, why, and what was rejected | Only for what it rejected, and only after a person accepted that |
| **Rule** | Something that must stay true. Also called a constraint | Only after a person signed it as blocking |
| **Policy** | A rule about the structure of the code, tested against your history before it is switched on | Only after a person switched it on as blocking |
| **Component** | A part of your code, for example "checkout". Hunch finds these by itself | No |
| **Sign-off** | A person goes through what was written down and answers | It gives a rule its force |
| **Veto** | The warning that a change brings back something rejected | See "decision" |
| **Hunch Guard** | The check at the commit and on a pull request | It carries out what a person signed |
| **Shared memory** | One memory for the whole team, in its own repository | |
| **Private work** | Memory that stays on your machine until you share it | |
| **Project DNA** | Habits seen in the project, for example how commit titles look | No |
| **Footprint** | How much text Hunch adds to your assistant's conversation | |

## Where it lives

The memory is a folder of small files, `.hunch/`, in your repository or in a repository of its own. Git keeps its history. If you stop using Hunch, the files stay yours.

More about each part: [the overview](README.md#the-parts).
