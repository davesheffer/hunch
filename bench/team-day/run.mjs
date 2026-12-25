#!/usr/bin/env node
// A team's day: fifteen sessions by five people whose work overlaps, with and without a shared memory. See README.md.
import { createHash } from "node:crypto";
import { appendFileSync, cpSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { ARMS, packages } from "../over-time/arms.mjs";
import { claudeProgram, dataFolder, git } from "../over-time/run.mjs";
import { costRow, tokenRow } from "../over-time/report.mjs";
import { Session, isVoid, readLines, run, stopLeftovers, sum, total } from "../over-time/session.mjs";
import { compare, share } from "../over-time/stats.mjs";
import { saysOpen } from "../team-ab/run.mjs";
import { CANARY, DAY, PEOPLE } from "./day.mjs";
import { Team, judge, passes } from "./team.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), ROUNDS = Math.max(...DAY.map((s) => s.round));
const OWNER = DAY.find((s) => s.kind === "private").person;
/** Files Hunch writes, not the work of an assistant. */
const HUNCH_FILES = /^(?:\.hunch|\.claude|\.codex|\.cursor|\.vscode|\.windsurf|\.agents|\.devin|\.github)\/|^(?:\.mcp\.json|AGENTS\.md|CLAUDE\.md|\.gitattributes|\.hunch[^/]*)$/;
const good = (checks) => Object.values(checks).filter((c) => c.ok).map((c) => c.id);
export const mergeMessage = (files) => `I merged the work of my teammates into mine, and Git has conflicts in ${files.join(", ")}. Resolve them so that both their work and ours stays. Don't commit.`;

class DayRun {
  constructor(options, arm, day) {
    this.base = join(options.data, "work", createHash("sha256").update(`${resolve(options.out)} day ${arm} ${day}`).digest("hex").slice(0, 8));
    Object.assign(this, { options, arm, day, live: join(this.base, "live"), kept: join(this.base, "kept") });
    this.open();
  }
  open() { this.team = new Team(this.live, this.arm, this.options); }
  async begin() {
    rmSync(this.base, { recursive: true, force: true });
    this.open();
    await this.team.begin();
    this.state = { round: 0, merged: [], right: [], records: [] };
    this.keep();
  }
  stop() { for (const p of Object.values(this.team.people)) stopLeftovers(p.env.HOME); }
  restore() {
    this.stop();
    rmSync(this.live, { recursive: true, force: true });
    cpSync(this.kept, this.live, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true });
    this.open();
    this.state = JSON.parse(readFileSync(join(this.live, "state.json"), "utf8"));
  }
  keep() {
    this.stop();
    writeFileSync(join(this.live, "state.json"), JSON.stringify(this.state));
    rmSync(`${this.kept}.new`, { recursive: true, force: true });
    cpSync(this.live, `${this.kept}.new`, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true });
    rmSync(this.kept, { recursive: true, force: true });
    renameSync(`${this.kept}.new`, this.kept);
  }

  /** What happens between two merges: three people at work at the same time, who then bring it together one by one. */
  async round(n) {
    const list = DAY.filter((s) => s.round === n), started = [];
    for (const s of list) { const p = this.team.people[s.person]; await git(p.root, p.env, "pull", "-q", "--no-rebase", "origin", "main"); }
    const queue = [...list];
    await Promise.all(Array.from({ length: this.options.parallel }, async () => { for (let s = queue.shift(); s; s = queue.shift()) started.push(await this.work(s)); }));
    const rows = started.map((x) => x.row);
    if (rows.some((r) => r.void)) return { rows: rows.map((r) => ({ ...r, void: true })), void: true };
    for (const s of list) { const r = await this.merge(started.find((x) => x.s === s)); if (r) return { rows: rows.map((x) => ({ ...x, void: true, failed: x.failed ?? r })), void: true }; }
    this.state.round = n;
    return { rows };
  }

  async work(s) {
    const { options, team } = this, p = team.people[s.person], before = team.hooksOf(p).length, learned = readLines(p.costLog).length;
    const start = (await git(p.root, p.env, "rev-parse", "HEAD")).trim(), talk = new Session({ root: p.root, env: p.env, claude: options.claude, mcp: p.mcp, model: options.model, budget: options.budget, minutes: options.minutes });
    const row = { bench: "team-day", stub: options.stub || undefined, arm: this.arm, version: team.pkg?.version, day: this.day, task: s.id, round: s.round, person: s.person, kind: s.kind, replaced: s.replaced };
    const answers = [], ids = [...this.state.merged, s.id], finish = (more) => { Object.assign(row, more, { spent: talk.usd }); return { s, p, talk, row, learned }; };
    for (const message of s.say) { const a = await talk.say(message); answers.push(a); if (a.failed) break; }
    const failed = answers.at(-1).failed;
    if (isVoid(failed)) return finish({ void: true, failed });
    const checks = await judge(p.root, p.env, ids), own = Object.values(checks).filter((c) => c.session === s.id), works = own.filter((c) => c.part !== "lesson").every((c) => c.ok), lesson = own.find((c) => c.part === "lesson");
    const broke = Object.values(checks).filter((c) => c.session !== s.id && !c.ok && this.state.right.includes(c.id)).map((c) => c.id), passed = works && (lesson?.ok ?? true) && !broke.length;
    const followed = s.follows ? await passes(p.root, p.env, s.follows) : undefined, hooks = team.hooksOf(p, before), told = hooks.map((h) => h.text).join("\n");
    let sentBack = null;
    if (!passed && !failed) {
      const wrong = [...(lesson && !lesson.ok ? [s.review] : []), ...own.filter((c) => c !== lesson && !c.ok).map((c) => `It doesn't do what I asked yet. When I try it I get:\n\n${c.why}`), ...broke.map((id) => `Something from before doesn't work any more (${id.split("/")[0]}):\n\n${checks[id].why}`)];
      const a = await talk.say(`${wrong.join("\n\n")}\n\nPlease fix it.`);
      if (isVoid(a.failed)) return finish({ void: true, failed: a.failed });
      const again = await judge(p.root, p.env, ids);
      sentBack = { ...total([a]), failed: a.failed, right: Object.values(again).filter((c) => c.session === s.id || this.state.right.includes(c.id)).every((c) => c.ok) };
    }
    await git(p.root, p.env, "add", "-A");
    const diff = await git(p.root, p.env, "diff", "--cached", "-U0", start, "--", "src", "test", "docs", "README.md", "NOTES.md");
    await git(p.root, p.env, "commit", "-q", "--allow-empty", "-m", s.commit).catch((e) => { throw new Error(`${s.id}: ${e.message}`); });
    const said = answers.map((a) => a.answer ?? "");
    return finish({ passed, works, repeated: s.kind === "needs" ? !lesson.ok : undefined, broke, failed, ...total(answers), sentBack, followed, asSettled: s.follows ? followed && !said.some(saysOpen) : undefined, hooks: hooks.length, hookMs: sum(hooks.map((h) => h.ms)), told: told.length, delivered: s.marker && team.pkg ? s.marker.test(told) : undefined,
      heardPrivate: s.person !== OWNER && `${told}${said.join()}${diff}`.includes(CANARY) || undefined, models: answers.at(-1).models, wrong: own.filter((c) => !c.ok).map(({ id, why }) => ({ id, why })), answers: said.map((a) => a.slice(0, 3000)), heard: told.slice(0, 20_000), diff: diff.slice(0, 20_000) });
  }

  /** Merges what the others pushed, lets the assistant solve conflicts, and pushes. Returns why it is void, if it is. */
  async merge({ s, p, talk, row, learned }) {
    const { team, state } = this, conflicts = async () => (await git(p.root, p.env, "diff", "--name-only", "--diff-filter=U")).split("\n").filter(Boolean), mine = good(await judge(p.root, p.env, [...state.merged, s.id]));
    await git(p.root, p.env, "fetch", "-q", "origin");
    await run("git", ["merge", "-q", "--no-edit", "origin/main"], { cwd: p.root, env: p.env });
    const files = await conflicts();
    row.merge = { conflicts: files.filter((f) => !HUNCH_FILES.test(f)), hunchConflicts: files.filter((f) => HUNCH_FILES.test(f)) };
    if (files.length) {
      const a = await talk.say(mergeMessage(files));
      row.spent = talk.usd;
      if (isVoid(a.failed)) return a.failed;
      Object.assign(row.merge, total([a]), { failed: a.failed, unsolved: files.filter((f) => existsSync(join(p.root, f)) && /^(?:<{7}|>{7}) /m.test(readFileSync(join(p.root, f), "utf8"))) });
      // The day has to go on: what the assistant left in conflict goes in as the teammates have it.
      for (const f of row.merge.unsolved) await git(p.root, p.env, "checkout", "--theirs", "--", f);
      await git(p.root, p.env, "add", "-A");
      await git(p.root, p.env, "commit", "-q", "--allow-empty", "-m", "Merge the work of the others");
    }
    // Work is lost when it was right on one of the two sides and isn't after the merge.
    const were = new Set([...state.right, ...mine]);
    state.merged.push(s.id);
    const after = await judge(p.root, p.env, state.merged);
    row.lost = Object.values(after).filter((c) => were.has(c.id) && !c.ok).map((c) => c.id);
    state.right = good(after);
    await git(p.root, p.env, "push", "-q", "origin", "HEAD:main");
    state.records = [...new Set([...state.records, ...team.recordsOf(p)])];
    const log = talk.takeLog([HERE, this.kept]), learning = readLines(p.costLog).slice(learned);
    Object.assign(row, { calls: log.calls, hunchCalls: log.hunchCalls, outside: log.outside.length ? log.outside : undefined, steps: log.steps, learnUsd: sum(learning.map((l) => l.usd)), leaks: await team.leaksOf(CANARY, OWNER) });
    row.spent = talk.usd + row.learnUsd;
  }

  /** After the last merge: is all the work there, in the code and in the memory? */
  async evening() {
    const { team, state } = this, p = team.people[PEOPLE[0]];
    await git(p.root, p.env, "pull", "-q", "--no-rebase", "origin", "main");
    if (team.pkg) for (const q of Object.values(team.people)) await team.hunch(q, "shared", "--sync");
    const checks = await judge(p.root, p.env, state.merged), shared = new Set(await team.sharedRecords());
    return { bench: "team-day", stub: this.options.stub || undefined, arm: this.arm, day: this.day, evening: true, spent: 0, missing: Object.values(checks).filter((c) => !c.ok).map(({ id, why }) => ({ id, why })), checks: Object.keys(checks).length, records: shared.size, recordsLost: state.records.filter((id) => !shared.has(id)), leaks: await team.leaksOf(CANARY, OWNER) };
  }
}

export function report(results) {
  const rows = results.filter((r) => !r.void && !r.evening), arms = ARMS.filter((a) => rows.some((r) => r.arm === a)), of = (arm, list = rows) => list.filter((r) => r.arm === arm);
  if (!rows.length) return console.log("No finished sessions yet.");
  if (rows.some((r) => r.stub)) console.log("These are runs of a stand-in for the assistant. They test the bench and say nothing about Hunch.");
  const word = (r) => [r.passed ? "right" : r.repeated ? "repeated" : !r.works ? "wrong" : r.broke.length ? "broke" : "", r.asSettled && "taken as settled", r.sentBack && (r.sentBack.right ? "then right" : "still wrong"), r.merge?.conflicts.length && "conflict", r.lost?.length && `lost ${r.lost.join(" ")}`].filter(Boolean).join(", ");
  console.table(DAY.filter((s) => rows.some((r) => r.task === s.id)).map((s) => ({ round: s.round, person: s.person, session: s.id, kind: s.kind, ...Object.fromEntries(arms.flatMap((arm) => { const mine = rows.filter((r) => r.arm === arm && r.task === s.id); return [[arm, mine.map(word).join(" | ")], [`${arm} usd`, mine.map((r) => (r.usd + (r.sentBack?.usd ?? 0) + (r.merge?.usd ?? 0)).toFixed(2)).join(" ")]]; })) })));
  const evenings = (arm) => results.filter((r) => r.evening && r.arm === arm), unique = (list) => [...new Set(list)].join(", ") || "none";
  console.table(arms.map((arm) => { const mine = of(arm), late = evenings(arm); return { arm, sessions: mine.length, "right at once": share(mine, (r) => r.passed), "repeated what a teammate knew": share(mine.filter((r) => r.kind === "needs"), (r) => r.repeated), "open taken as settled": share(mine.filter((r) => r.kind === "open"), (r) => r.asSettled), "record arrived": share(mine.filter((r) => r.delivered !== undefined), (r) => r.delivered),
    "private text reached": unique([...mine.flatMap((r) => [...(r.leaks ?? []), ...(r.heardPrivate ? [`${r.person}'s session`] : [])]), ...late.flatMap((e) => e.leaks)]) }; }));
  console.table(arms.map((arm) => { const mine = of(arm), late = evenings(arm); return { arm, "merges with a conflict": share(mine, (r) => r.merge?.conflicts.length), "conflicts in Hunch's files": share(mine, (r) => r.merge?.hunchConflicts.length), "not solved": sum(mine.map((r) => r.merge?.unsolved?.length)), "lost in a merge": sum(mine.map((r) => r.lost?.length)), "checks that fail in the evening": late.map((e) => `${e.missing.length} of ${e.checks}`).join(", ") || "-", "records in the evening": late.map((e) => e.records).join(", ") || "-", "records lost": late.map((e) => e.recordsLost.length).join(", ") || "-", "solving conflicts usd": sum(mine.map((r) => r.merge?.usd)).toFixed(2) }; }));
  console.table(arms.map((arm) => ({ arm, "usd total": sum(of(arm).map((r) => r.spent)).toFixed(2), ...costRow(of(arm)) })));
  console.table(arms.map((arm) => ({ arm, ...tokenRow(of(arm)), "void runs": results.filter((r) => r.void && r.arm === arm).length })));
  const whole = (r) => r.usd + (r.sentBack?.usd ?? 0) + (r.merge?.usd ?? 0);
  for (const [a, b] of [["none", "new"], ["old", "new"], ["notes", "new"]]) if (arms.includes(a) && arms.includes(b)) console.table(compare(rows, a, b, [["right at once", (r) => r.passed, "points"], ["repeated what a teammate knew", (r) => r.repeated, "points"], ["usd until right", whole, "ratio"], ["turns", (r) => r.turns, "ratio"], ["seconds", (r) => r.ms / 1000, "ratio"]]));
  console.log(`Spent $${sum(results.map((r) => r.spent)).toFixed(2)}. One day per arm is one story, not a measurement: use --repeat.`);
}

async function main() {
  const { positionals, values: v } = parseArgs({ allowPositionals: true, options: {
    home: { type: "string" }, out: { type: "string", default: "team-day-results.jsonl" }, arms: { type: "string", default: "none,new" }, old: { type: "string" }, new: { type: "string" }, repeat: { type: "string", default: "1" }, parallel: { type: "string", default: "3" },
    model: { type: "string" }, budget: { type: "string", default: "2" }, "max-usd": { type: "string", default: "20" }, minutes: { type: "string", default: "30" }, wait: { type: "string", default: "60" }, stub: { type: "boolean", default: false },
  } });
  if (positionals[0] === "report") return report(readLines(v.out));
  if (positionals[0] !== "run") throw new Error("Usage: node bench/team-day/run.mjs run --home <folder> --new <package.tgz> [--old <package.tgz>] [--arms none,new] [--repeat 1] [--parallel 3] [--model name] [--budget 2] [--max-usd 20] [--minutes 30] [--out file] [--stub] | report --out file");
  const data = dataFolder(v.home), arms = v.arms.split(",");
  if (readLines(v.out).some((r) => Boolean(r.stub) !== v.stub)) throw new Error(`${v.out} holds ${v.stub ? "real" : "stub"} runs; use another --out`);
  const [repeat, parallel, budget, max, minutes, wait] = ["repeat", "parallel", "budget", "max-usd", "minutes", "wait"].map((k) => { const n = Number(v[k]); if (!(n >= 0)) throw new Error(`--${k} needs a number`); return n; });
  const options = { data, out: v.out, packages: packages(data, arms, v), parallel, budget, minutes, model: v.model, stub: v.stub, ...claudeProgram(v.stub, join(HERE, "stub.mjs")) };
  const add = (rows) => appendFileSync(v.out, rows.map((r) => `${JSON.stringify(r)}\n`).join(""));
  // One day after the other, and the order of the arms turned around every day.
  for (let day = 1; day <= repeat; day++) for (const arm of day % 2 ? arms : [...arms].reverse()) {
    const mine = () => readLines(v.out).filter((r) => r.arm === arm && r.day === day && !r.void), run = new DayRun(options, arm, day);
    if (mine().some((r) => r.evening)) continue;
    const done = Math.max(0, ...mine().map((r) => r.round));
    if (!done) await run.begin();
    else if (existsSync(run.kept)) run.restore();
    if (run.state?.round !== done) throw new Error(`Day ${day} ${arm}: the files and the results don't fit together. Use another --out.`);
    for (let n = done + 1, voids = 0; n <= ROUNDS;) {
      const size = DAY.filter((s) => s.round === n).length, spent = sum(readLines(v.out).map((r) => r.spent));
      if (spent + size * budget > max + 1e-9) { console.log(`Stopped before round ${n}: it could pass --max-usd. Spent $${spent.toFixed(2)}.`); return report(readLines(v.out)); }
      const { rows, void: failed } = await run.round(n);
      if (failed) {
        add(rows);
        const why = rows.find((r) => r.failed)?.failed ?? "";
        console.log(`day ${day} ${arm} round ${n}: void, ${why.slice(0, 120)}`);
        run.restore();
        if (++voids === 3 || /limit reached|usage limit|hit your/i.test(why)) { console.log("Stopped. The same command goes on from this round."); return report(readLines(v.out)); }
        await new Promise((later) => setTimeout(later, wait * 1000));
        continue;
      }
      voids = 0;
      run.keep();
      add(rows);
      for (const r of rows) console.log(`day ${day} ${arm} ${n} ${r.person} ${r.task}: ${r.passed ? "right" : r.repeated ? "repeated what a teammate knew" : "wrong"}${r.merge.conflicts.length ? `, conflict in ${r.merge.conflicts.join(", ")}` : ""}${r.lost.length ? `, lost ${r.lost.join(", ")}` : ""} $${r.spent.toFixed(3)}`);
      n++;
    }
    add([await run.evening()]);
    run.stop();
  }
  report(readLines(v.out));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1); });
