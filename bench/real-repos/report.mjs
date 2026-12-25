// What the runs say: every run counts, a void one excepted. Tasks differ far more than arms do, so arms are compared
// task by task, and the range comes from drawing the tasks again.
import { readLines } from "../team-ab/team.mjs";

const sum = (list) => list.reduce((a, b) => a + (b ?? 0), 0), mean = (list) => (list.length ? sum(list) / list.length : 0);
const median = (list) => { const s = list.map((x) => x ?? 0).sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };
const MEASURES = { usd: [(r) => r.usd ?? r.spent, 3], seconds: [(r) => (r.ms ?? 0) / 1000, 0], turns: [(r) => r.turns, 1], "tokens in": [(r) => r.tokens?.in, 0], "tokens out": [(r) => r.tokens?.out, 0], "cache read": [(r) => r.tokens?.cacheRead, 0], "cache write": [(r) => r.tokens?.cacheWrite, 0], "files changed": [(r) => r.files?.length, 1], "hook seconds": [(r) => (r.hookMs ?? 0) / 1000, 1], "Hunch tool calls": [(r) => r.hunchCalls, 1] };

/** The mean over tasks of `f`, one value per task, and the middle 95% of what drawing the tasks again gives (fixed seed). */
export function range(values, draws = 10_000) {
  let seed = 1;
  const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647, n = values.length;
  const all = Array.from({ length: draws }, () => { let t = 0; for (let i = 0; i < n; i++) t += values[Math.floor(next() * n)]; return t / n; }).sort((a, b) => a - b);
  return { mean: mean(values), low: all[Math.floor(draws * 0.025)], high: all[Math.floor(draws * 0.975)] };
}

/** One arm against another over the tasks both have: points of passing, and percent of money, time and turns. */
export function compare(results, arm, against) {
  const of = (task, a) => results.filter((r) => r.task === task && r.arm === a), tasks = [...new Set(results.map((r) => r.task))].filter((t) => of(t, arm).length && of(t, against).length);
  if (!tasks.length) return null;
  const show = ({ mean: m, low, high }, f) => `${f(m)} (${f(low)} to ${f(high)})`, sign = (x, unit) => `${x > 0 ? "+" : ""}${x.toFixed(0)}${unit}`;
  const rate = (t, a) => mean(of(t, a).map((r) => (r.passed ? 1 : 0))), pass = tasks.map((t) => 100 * (rate(t, arm) - rate(t, against)));
  // On a log scale half as much and twice as much weigh the same; shown as a percentage again.
  const ratio = (f) => { const logs = tasks.map((t) => [mean(of(t, arm).map(f)), mean(of(t, against).map(f))]).filter(([a, b]) => a > 0 && b > 0).map(([a, b]) => Math.log(a / b)); return logs.length ? show(range(logs), (x) => sign(100 * (Math.exp(x) - 1), "%")) : "-"; };
  return { compared: `${arm} against ${against}`, tasks: tasks.length, "passes, points": show(range(pass), (x) => sign(x, "")), "better on": pass.filter((x) => x > 0).length, "worse on": pass.filter((x) => x < 0).length, usd: ratio(MEASURES.usd[0]), seconds: ratio(MEASURES.seconds[0]), turns: ratio(MEASURES.turns[0]) };
}

/** What an arm learned, one entry per task. */
const learningOf = (results, arm) => [...new Map(results.filter((r) => r.arm === arm && r.learned).map((r) => [r.task, r.learned])).values()];

export function summary(results, arms) {
  return arms.map((arm) => {
    const all = results.filter((r) => r.arm === arm), spent = sum(all.map((r) => r.usd ?? r.spent)), extra = sum(all.map((r) => r.hunchUsd)), taught = sum(learningOf(results, arm).map((s) => s.usd)), total = spent + extra + taught;
    return { arm, runs: all.length, passed: `${all.filter((r) => r.passed).length} (${Math.round(100 * mean(all.map((r) => (r.passed ? 1 : 0))))}%)`, ...Object.fromEntries(Object.entries(MEASURES).map(([k, [f, d]]) => [`${k} (median)`, `${mean(all.map(f)).toFixed(d)} (${median(all.map(f)).toFixed(d)})`])), "usd total, sessions": spent.toFixed(2), "usd total, Hunch's own calls beside them": extra.toFixed(2), "usd total, learning (once per task)": taught.toFixed(2), "usd total with learning": total.toFixed(2), "usd per run with learning": (total / (all.length || 1)).toFixed(3), errors: all.filter((r) => r.error).length, "looked outside": all.filter((r) => r.outside?.length).length };
  });
}

export function report(file) {
  const all = readLines(file), results = all.filter((r) => !r.void), arms = ["none", "old", "new"].filter((a) => results.some((r) => r.arm === a));
  if (results.some((r) => r.stub)) console.log("These are runs of the stand-in. They test the bench and say nothing about Hunch.");
  const cell = (task, arm) => { const runs = results.filter((r) => r.task === task && r.arm === arm); return runs.length ? `${runs.filter((r) => r.passed).length}/${runs.length} $${mean(runs.map((r) => r.usd ?? r.spent)).toFixed(2)} ${Math.round(mean(runs.map((r) => (r.ms ?? 0) / 1000)))}s` : "-"; };
  console.log("Each task: passed, dollars and seconds per run");
  console.table([...new Set(results.map((r) => r.task))].sort().map((task) => ({ task, ...Object.fromEntries(arms.map((a) => [a, cell(task, a)])) })));
  const rows = summary(results, arms);
  console.log("Each arm: mean (median) per run");
  console.table(Object.fromEntries(Object.keys(rows[0] ?? {}).filter((k) => k !== "arm").map((k) => [k, Object.fromEntries(rows.map((r) => [r.arm, r[k]]))])));
  console.log("Arms compared task by task: mean (95% range)");
  console.table([["new", "none"], ["new", "old"], ["old", "none"]].map(([a, b]) => compare(results, a, b)).filter(Boolean));
  const kinds = [...new Set(results.map((r) => r.kind))];
  console.table(kinds.map((kind) => ({ kind, ...Object.fromEntries(arms.map((a) => { const of = results.filter((r) => r.kind === kind && r.arm === a); return [a, `${of.filter((r) => r.passed).length}/${of.length}`]; })) })));
  for (const arm of arms.filter((a) => a !== "none")) { const of = learningOf(results, arm); console.log(`Learning, ${arm}: with ${[...new Set(of.map((s) => s.by))].join(", ") || "nothing"}, ${sum(of.map((s) => s.commits))} commits, ${sum(of.map((s) => s.byAssistant))} of ${sum(of.map((s) => s.records))} records made by the assistant, $${sum(of.map((s) => s.usd)).toFixed(2)}, $${mean(of.map((s) => s.usd)).toFixed(3)} per task. Not in the comparison of the arms above.`); }
  if (all.length > results.length) console.log(`${all.length - results.length} void runs (usage limit or connection), $${sum(all.filter((r) => r.void).map((r) => r.spent)).toFixed(2)}, thrown out and run again.`);
}
