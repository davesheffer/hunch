import test from "node:test";
import assert from "node:assert/strict";
import { newsText, NEWS_MAX_CHARS, questionKey, teamNews, threadFor, threadLine, threadsOf, thoughtAfter, personName, withoutUndone, type ThoughtInput, threadKey } from "../src/core/thoughts.js";
import { ThoughtSchema, type Thought } from "../src/core/types.js";

const at = (h: number): string => new Date(Date.parse("2026-01-01T00:00:00Z") + h * 3_600_000).toISOString();
const say = (who: string, h: number, input: Partial<ThoughtInput>, prior?: Thought): Thought =>
  thoughtAfter(prior, { question: "Retry queue?", ...input }, { id: `tht_${who}`, question: "Retry queue?", who, branch: "main", now: at(h) });

test("a later word keeps what was ruled out, and people's records read as one thread", () => {
  const a = say("Ana", 0, { considering: "a queue or a cron job", ruled_out: [{ option: "Cron job", reason: "misses restarts" }], files: ["./src/pay.ts"] });
  const b = say("Ana", 1, { leaning: "queue", ruled_out: [{ option: "cron job" }, { option: "Kafka", reason: "too much to run" }] }, a);
  assert.deepEqual(b.ruled_out, [{ option: "cron job", reason: "misses restarts" }, { option: "Kafka", reason: "too much to run" }]);
  assert.equal(b.considering, "a queue or a cron job");
  assert.equal(b.started_at, at(0));
  assert.deepEqual(b.files, ["src/pay.ts"]);
  ThoughtSchema.parse(b);
  const other = { ...say("Ben", 2, { leaning: "outbox" }), question: "retry QUEUE" };
  const threads = threadsOf([b, other]);
  assert.equal(threads.length, 1);
  assert.equal(threadFor(threads, "tht_Ana"), threads[0]);
  assert.equal(threadFor(threads, "Retry queue"), threads[0]);
  const line = threadLine(threads[0]!, Date.parse(at(3)), "Ben");
  assert.match(line, /you, Ana/); assert.match(line, /being considered, not agreed/); assert.match(line, /Kafka \(too much to run\)/);
});

test("a decision settles a thread until someone writes again; dropping speaks only for oneself", () => {
  const ana = say("Ana", 0, {}), settled: Thought = { ...say("Ben", 1, {}), state: "settled", settled_by: "dec_1" };
  assert.equal(threadsOf([ana, settled])[0]!.state, "settled");
  assert.equal(threadsOf([ana, settled])[0]!.settledBy, "dec_1");
  assert.equal(threadsOf([say("Ana", 2, {}, ana), settled])[0]!.state, "open");
  assert.equal(threadsOf([ana, say("Ben", 1, { state: "dropped" })])[0]!.state, "open");
  assert.equal(threadsOf([say("Ana", 1, { state: "dropped" })])[0]!.state, "dropped");
});

test("no secret, no email and no long text gets into a record", () => {
  const key = "ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8";
  const t = say("Ana", 0, { considering: `use ${key} ${"x".repeat(5000)}`, ruled_out: [{ option: "a", reason: key }] });
  assert.ok(!JSON.stringify(t).includes(key));
  assert.ok(t.considering.length <= 600);
  assert.equal(personName("ana@example.test"), "");
  assert.equal(questionKey("  "), "");
});

test("an option back on the table, or leant to now, is no longer ruled out, and the other way round", () => {
  const a = say("Ana", 0, { leaning: "Postgres", ruled_out: [{ option: "Redis", reason: "one more server" }, { option: "Kafka" }, { option: "Cron" }] });
  const b = say("Ana", 1, { leaning: "redis" }, a);
  assert.deepEqual(b.ruled_out.map((r) => r.option), ["Kafka", "Cron"]);
  assert.deepEqual(say("Ana", 2, { back_on_table: ["kafka"] }, b).ruled_out.map((r) => r.option), ["Cron"]);
  assert.equal(say("Ana", 2, { ruled_out: [{ option: "Redis" }] }, b).leaning, null);
  assert.deepEqual(say("Ana", 1, { leaning: "Postgres instead of Redis" }, a).ruled_out.length, 3, "a mention is not a choice");
});

test("a thought settled by a decision that was thrown away is open; a person's last word counts on two computers", () => {
  const settled: Thought = { ...say("Ana", 1, {}), state: "settled", settled_by: "dec_1" };
  assert.equal(threadsOf(withoutUndone([settled], (id) => id === "dec_1"))[0]!.state, "open");
  assert.equal(threadsOf(withoutUndone([settled], () => false))[0]!.state, "settled");
  assert.equal(threadsOf([say("Ana", 0, {}), { ...say("Ana", 1, { state: "dropped" }), id: "tht_other" }])[0]!.state, "dropped");
});

test("news: your own thinking only from before this session, first and under its own words; private is marked", () => {
  const mine = say("Ana", 0, { leaning: "queue", files: ["src/pay.ts"] }), theirs = { ...say("Ben", 1, { files: ["src/pay.ts"] }), question: "Which bank?" };
  const news = (since: number, isPrivate = (_: string) => false) => teamNews({ threads: threadsOf([mine, theirs]), findings: [], files: ["src/pay.ts"], me: "Ana", isMine: (t) => t.who === "Ana", isPrivate, since: Date.parse(at(since)), now: Date.parse(at(3)) });
  assert.deepEqual(news(0).map((n) => n.key), ["which bank"]);
  const { text, keys } = newsText(news(2, (id) => id === "tht_Ana"));
  assert.deepEqual(keys, ["retry queue", "which bank"]);
  assert.match(text, /^Hunch - the user stopped in the middle.*\n- "Retry queue\?" \(the user, 3h ago.*Leaning: queue \(private: keep it out.*\nHunch - from your team.*\n- "Which bank\?" \(Ben/);
  assert.ok(text.length <= NEWS_MAX_CHARS);
});

test("the same choice asked the other way round is the same question", () => {
  assert.equal(threadKey("Redis or Postgres for the queue?"), threadKey("Postgres or Redis for the queue"));
  assert.equal(threadKey("Kafka, or Redis or Postgres?"), threadKey("Postgres or Kafka or Redis"));
  assert.notEqual(threadKey("Move from Redis to Postgres?"), threadKey("Move from Postgres to Redis?"));
  assert.notEqual(threadKey("Redis or Postgres for the queue?"), threadKey("Redis or Postgres for the cache?"));
});
