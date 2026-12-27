# What Hunch 2.4.0 does, measured

December 2026, Claude Code with a mid-priced model. Every line links to how it was measured, what it can't show, and how to run it yourself. Measured on the code of 2.4.0 before its release.

| Question | Without Hunch | 2.3.0 | 2.4.0 |
| --- | --- | --- | --- |
| [Repeats a mistake the team already knew](mistakes/README.md), 60 traps | 46 | 1 | **2, then 0** ¹ |
| ... dollars per task | **0.061** | 0.072 | 0.070, then 0.073 |
| [Ten sessions in one project](over-time/README.md), known mistake repeated | 5 of 24 | 1 of 24 | **0 of 24** |
| ... right at the first answer | 54 of 60 | 58 of 60 | **59 of 60** |
| ... dollars until it was right | 0.106 | 0.105 | **0.104** |
| ... turns per session | 5.0 | 4.6 | **4.5** |
| [Changes real projects made](real-repos/README.md), passes the project's tests | 74 of 120 | 75 of 120 | **77 of 120** |
| ... dollars per task | 0.217 | 0.206 | **0.204** |
| ... turns per task | 9.0 | 8.5 | **8.4** |
| [Hunch's own time in a short session](free/README.md), milliseconds, large project | – | 1,373 | **919** |
| ... small project | – | 984 | **570** |
| [Brings back something rejected](free/README.md), noticed, first exam | – | 178 of 182 | 178 of 182 ² |
| ... false alarms | – | 0 of 189 | 0 of 189 ² |
| [The right memory is there with the message](free/README.md), of 60 | – | 44 | 44 |
| ... or at the edit at the latest | – | 60 | 60 |

¹ The first run repeated two. One showed a gap, files opened many at a time, that was closed for every project before the second run. The 2 is the unseen result.
² After reading its misses. An exam 2.3.0 had never seen: 83 of 106 noticed, 1 false alarm in 120.

In short: Hunch stops repeated mistakes for about a cent per task, and on ordinary work it costs and passes about the same as no Hunch. It does not make an assistant better at tasks where nothing was learned before. Against 2.3.0, accuracy and price are the same within chance, and Hunch's own time is a third to two fifths shorter.

[Two people, two days](team-day/README.md) was measured with 2.2.0: 0 of 10 repeated what the other knew, 2 of 10 without Hunch.
