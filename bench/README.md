# What Hunch 2.3.0 does, measured

December 2026, Claude Code with a mid-priced model. Every line links to how it was measured, what it can't show, and how to run it yourself. Measured on the code of 2.3.0, a few hours before its release.

| Question | Without Hunch | 2.2.0 | 2.3.0 |
| --- | --- | --- | --- |
| [Repeats a mistake the team already knew](mistakes/README.md), 60 traps | 36 ¹ | 0 | **0** |
| ... dollars per task | 0.066 ¹ | 0.073 | 0.073 |
| [Ten sessions in one project](over-time/README.md), known mistake repeated | 2 of 24 | 0 of 24 | 0 of 24 |
| ... dollars per session | 0.107 | 0.111 | **0.107** |
| [Changes real projects made](real-repos/README.md), passes the project's tests | 74 of 120 | 76 of 120 | 75 of 120 |
| ... dollars per task | 0.217 | 0.208 | **0.206** |
| ... turns per task | 9.0 | 8.7 | **8.5** |
| [Brings back something rejected](free/README.md), noticed, first exam | – | 148 of 182 | **178 of 182** ² |
| ... false alarms | – | 5 of 189 | **0 of 189** ² |
| [The right memory is there with the message](free/README.md), of 60 | – | 35 | **44** |
| ... or at the edit at the latest | – | 60 | 60 |
| [Wait at a message](free/README.md), milliseconds | – | 580 | **337** |
| [Wait at an edit in Kubernetes](free/README.md), 32,000 files | – | 650 | **237** |

¹ In a folder where Claude Code doesn't load rule files; the two versions of Hunch ran in one where it does.
² After reading its misses. An exam 2.3.0 had never seen: 83 of 106 noticed, 1 false alarm in 120.

In short: Hunch stops repeated mistakes for about a cent per task, and on ordinary work it costs and passes about the same as no Hunch. It does not make an assistant better at tasks where nothing was learned before. Against 2.2.0 the price is the same; 2.3.0 answers faster, speaks up less for nothing, and does much more by itself.

[Two people, two days](team-day/README.md) was measured with 2.2.0: 0 of 10 repeated what the other knew, 2 of 10 without Hunch.
