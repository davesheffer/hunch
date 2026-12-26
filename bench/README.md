# What Hunch 2.2.0 does, measured

December 2026, Claude Code with a mid-priced model. "Before" is Hunch 2.1.0. Every line links to how it was measured, what it can't show, and how to run it yourself.

| Question | Without Hunch | 2.1.0 | 2.2.0 |
| --- | --- | --- | --- |
| [Repeats a mistake the team already knew](mistakes/README.md), 60 traps | 36 | 4 | **1** |
| ... dollars per task | 0.066 | 0.107 | 0.077 |
| [Ten sessions in one project](over-time/README.md), known mistake repeated | 2 of 24 | – | 0 of 24 |
| [Two people, two days](team-day/README.md), repeated what the other knew | 2 of 10 | – | 0 of 10 |
| [Changes real projects made](real-repos/README.md), passes the project's tests | 74 of 120 | 76 of 120 | 76 of 120 |
| ... dollars per task | 0.217 | 0.245 | **0.208** |
| ... turns per task | 9.0 | 11.4 | **8.7** |
| [Brings back something rejected](free/README.md), noticed | – | 0 of 182 | **148 of 182** |
| [The right memory reaches the assistant](free/README.md), among 651 | – | 60 of 60 | 60 of 60 |
| [Text of the tool list](free/README.md), characters | – | 31,322 | **13,920** |
| [Sets up Kubernetes](free/README.md), 32,000 files | – | out of memory | **124 seconds** |

In short: Hunch stops repeated mistakes for about a cent per task, and on ordinary work it costs and passes about the same as no Hunch. It does not make an assistant better at tasks where nothing was learned before.
