// Averages, and differences between two arms with a 95% interval.
import { sum } from "./session.mjs";
export const mean = (list) => (list.length ? sum(list) / list.length : NaN);
export function median(list) {
  const s = [...list].sort((a, b) => a - b), m = s.length >> 1;
  return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : NaN;
}
export const share = (list, yes) => (list.length ? `${list.filter(yes).length}/${list.length}` : "-");
export const usd = (x) => (Number.isFinite(x) ? x.toFixed(3) : "-");
export const percent = (x) => (Number.isFinite(x) ? `${Math.round(x * 100)}%` : "-");

/** The middle 95% of a value over 10,000 samples drawn again from the same items (fixed seed). */
export function interval(items, value) {
  let seed = 1;
  const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const draws = Array.from({ length: 10_000 }, () => value(items.map(() => items[Math.floor(next() * items.length)]))).filter(Number.isFinite).sort((a, b) => a - b);
  return draws.length ? [draws[Math.floor(draws.length * 0.025)], draws[Math.ceil(draws.length * 0.975) - 1]] : [NaN, NaN];
}

/** One item per task that both arms finished: the mean of `of` over its runs in each arm. */
export function pairs(rows, a, b, of, key = (r) => r.task) {
  const tasks = Map.groupBy(rows.filter((r) => (r.arm === a || r.arm === b) && of(r) !== undefined && of(r) !== null), key);
  return [...tasks.values()].flatMap((list) => {
    const [x, y] = [a, b].map((arm) => list.filter((r) => r.arm === arm).map((r) => Number(of(r))));
    return x.length && y.length ? [{ a: mean(x), b: mean(y), group: list[0].project }] : [];
  });
}

const difference = (list) => mean(list.map((p) => p.b - p.a));
const ratio = (list) => sum(list.map((p) => p.b)) / sum(list.map((p) => p.a)) - 1;
/** Samples whole groups (projects), as tasks of one project are alike. */
const grouped = (list, value) => (groups) => value(groups.flat());

/** Lines for a table: arm b against arm a. `measures` is [name, of, "points" | "ratio"]. */
export function compare(rows, a, b, measures) {
  return measures.flatMap(([name, of, how]) => {
    const list = pairs(rows, a, b, of);
    if (!list.length) return [];
    const value = how === "ratio" ? ratio : difference, by = [...Map.groupBy(list, (p) => p.group).values()];
    const range = ([lo, hi]) => (how === "ratio" || how === "points" ? `${percent(lo)} to ${percent(hi)}` : `${lo.toFixed(2)} to ${hi.toFixed(2)}`);
    return [{ [`${b} against ${a}`]: name, tasks: list.length, [a]: how === "points" ? percent(mean(list.map((p) => p.a))) : mean(list.map((p) => p.a)).toFixed(3), [b]: how === "points" ? percent(mean(list.map((p) => p.b))) : mean(list.map((p) => p.b)).toFixed(3),
      difference: how === "points" || how === "ratio" ? percent(value(list)) : value(list).toFixed(2), "95% by task": range(interval(list, value)), ...(by.length > 1 && list[0].group ? { "95% by project": range(interval(by, grouped(list, value))) } : {}) }];
  });
}
