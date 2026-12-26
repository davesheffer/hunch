# Smart testing

Runs the tests that a change can affect, and turns failures into memory.

## Run fewer tests

First tell Hunch where your tests are, in `.hunch/config.json`:

```json
{ "verify": { "tests": "test/*.test.js", "command": "node --test {files}" } }
```

Let it learn once which test touches which file. This runs every test:

```console
$ hunch verify --refresh-map
▶ refreshing impact map: 2 test file(s) under V8 coverage
  ✓ test/checkout.test.js  (3 files)
  ✓ test/price.test.js  (1 files)
```

Then, after a change:

```console
$ hunch verify --list
▶ 1 of 2 tests selected:
  test/checkout.test.js  ← covers src/session.js (impact map); imports src/session.js

$ hunch verify
```

`--list` only shows the choice. When Hunch isn't sure, it runs everything and says why:

```console
▶ FULL suite (2 tests): selection too broad (2 of 2 > 60%)
```

| Command | What it does |
| --- | --- |
| `hunch verify --base main` | Choose for a whole branch |
| `hunch verify --full` | Run everything |

## Remember failures

Put `hunch test` in front of your test command:

```console
$ hunch test npm test
✗ bug_8d67c6c8e4 "Test failure: shows two decimals" [medium] …
✗ suite failed — 1 bug(s) captured
```

The next time someone touches that code, their assistant knows. When the test passes again, the bug is marked as fixed:

```console
$ hunch test npm test
✓ bug_8d67c6c8e4 → fixed (test passing)
```

To write one down yourself:

```bash
hunch record-bug --test "shows two decimals" --message "expected €5.00, got €5.0"
```

In chat: "Have we seen this failure before?"

## In a team

Bugs are shared like other memory. A failure message can hold a path on your machine. Read it before you commit, or add `--private`.

The map of tests stays on your machine. Let your CI run the full suite. The short run is for you, while you work.

## Limits

- The map is made for tests that run with Node. With other languages, `hunch verify` can't choose and runs everything.
- A failing test is remembered as a symptom. The cause is for you to add.

## Common problems

**"FULL suite (0 tests)".** Hunch didn't find your tests. Set `verify.tests`.

**It always runs the full suite.** Any changed file that isn't code counts as "unsure", and so do memory files that wait for your next commit. Commit first, then change code and run it again.
