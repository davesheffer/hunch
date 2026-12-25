// The tables of a results file.
import { compare, mean, median, share, usd } from "./stats.mjs";
import { ARMS } from "./arms.mjs";
import { sum } from "./session.mjs";

const whole = (r) => (r.usd ?? 0) + (r.sentBack?.usd ?? 0);
/** The parts of a project's life. */
const PARTS = [["1 to 3", 1, 3], ["4 to 7", 4, 7], ["8 to 10", 8, 10]];

export const costRow = (rows) => ({ "usd mean": usd(mean(rows.map((r) => r.usd))), "usd median": usd(median(rows.map((r) => r.usd))), "usd until right": usd(mean(rows.map(whole))), "turns mean": mean(rows.map((r) => r.turns)).toFixed(1), "turns median": median(rows.map((r) => r.turns)),
  "seconds mean": mean(rows.map((r) => r.ms / 1000)).toFixed(0), "seconds median": median(rows.map((r) => r.ms / 1000)).toFixed(0) });
export const tokenRow = (rows) => ({ ...Object.fromEntries([["tokens in", "in"], ["written to cache", "cacheWrite"], ["read from cache", "cacheRead"], ["tokens out", "out"]].map(([name, key]) => [name, Math.round(mean(rows.map((r) => r.tokens?.[key] ?? 0)))])),
  "hook ms": Math.round(mean(rows.map((r) => r.hookMs ?? 0))), "hook text": Math.round(mean(rows.map((r) => r.told ?? 0))), "Hunch calls": mean(rows.map((r) => r.hunchCalls ?? 0)).toFixed(1), "learning usd": usd(mean(rows.map((r) => r.learnUsd ?? 0))) });

export function report(results) {
  const rows = results.filter((r) => !r.void), arms = ARMS.filter((a) => rows.some((r) => r.arm === a)), of = (arm, list = rows) => list.filter((r) => r.arm === arm);
  if (!rows.length) return console.log("No finished sessions yet.");
  if (rows.some((r) => r.stub)) console.log("These are runs of a stand-in for the assistant. They test the bench and say nothing about Hunch.");
  const word = (r) => `${r.passed ? "right" : r.repeated ? "repeated" : !r.works ? "wrong" : "broke"}${r.sentBack ? (r.sentBack.right ? "+" : "-") : ""}`;
  console.log("\nEach session. A + is right after one review, a - is still wrong after it.");
  console.table([...Map.groupBy(rows, (r) => r.task).values()].map((list) => ({ project: list[0].project, n: list[0].session, session: list[0].task.split("/")[1], kind: `${list[0].kind}${list[0].seen ? ` (${list[0].seen})` : ""}`,
    ...Object.fromEntries(arms.flatMap((arm) => { const mine = of(arm, list).sort((a, b) => a.round - b.round); return [[arm, mine.map(word).join(" ")], [`${arm} usd`, mine.map((r) => whole(r).toFixed(2)).join(" ")]]; })) })));
  console.log("Right at the first answer, by kind of session");
  const needs = (r) => r.kind === "needs";
  console.table(arms.map((arm) => { const mine = of(arm); return { arm, sessions: mine.length, "right at once": share(mine, (r) => r.passed), works: share(mine, (r) => r.works), "repeated a known mistake": share(mine.filter(needs), (r) => r.repeated),
    "only told": share(mine.filter((r) => needs(r) && r.seen === "talk"), (r) => r.repeated), "in the code": share(mine.filter((r) => needs(r) && r.seen === "code" && !r.replaced), (r) => r.repeated), "a changed decision": share(mine.filter((r) => r.replaced), (r) => r.repeated),
    "nothing earlier matters, right": share(mine.filter((r) => !needs(r)), (r) => r.passed), "broke something": share(mine, (r) => r.broke.length), "wrong after a review": share(mine, (r) => r.sentBack && !r.sentBack.right), "ended early": share(mine, (r) => r.failed) }; }));
  console.log("Cost of a session: the first answer, and with the review when it was needed");
  console.table(arms.map((arm) => ({ arm, ...costRow(of(arm)) })));
  console.table(arms.map((arm) => ({ arm, ...tokenRow(of(arm)), "record arrived": share(of(arm).filter((r) => r.delivered !== undefined), (r) => r.delivered), "void runs": results.filter((r) => r.void && r.arm === arm).length })));
  console.log("As the project goes on");
  console.table(PARTS.flatMap(([name, from, to]) => arms.map((arm) => { const mine = of(arm).filter((r) => r.session >= from && r.session <= to); return mine.length ? { sessions: name, arm, "right at once": share(mine, (r) => r.passed), ...costRow(mine) } : null; })).filter(Boolean));
  const measures = [["right at once", (r) => r.passed, "points"], ["repeated a known mistake", (r) => r.repeated, "points"], ["usd, first answer", (r) => r.usd, "ratio"], ["usd until right", whole, "ratio"], ["usd until right, with learning", (r) => whole(r) + (r.learnUsd ?? 0), "ratio"], ["turns", (r) => r.turns, "ratio"], ["seconds", (r) => r.ms / 1000, "ratio"]];
  for (const [a, b] of [["none", "new"], ["notes", "new"], ["old", "new"], ["none", "old"]]) if (arms.includes(a) && arms.includes(b)) {
    console.table(compare(rows, a, b, measures));
    const lines = [["nothing earlier matters", (r) => r.kind !== "needs"], ["earlier knowledge matters", needs], ...PARTS.map(([name, from, to]) => [`sessions ${name}`, (r) => r.session >= from && r.session <= to])]
      .flatMap(([name, yes]) => compare(rows.filter(yes), a, b, [[`usd until right, ${name}`, whole, "ratio"], [`right at once, ${name}`, (r) => r.passed, "points"]]));
    console.table(lines);
  }
  console.log(`Spent $${sum(results.map((r) => r.spent)).toFixed(2)}, of which Hunch's own learning $${sum(rows.map((r) => r.learnUsd)).toFixed(2)} and void runs $${sum(results.filter((r) => r.void).map((r) => r.spent)).toFixed(2)}.`);
}
