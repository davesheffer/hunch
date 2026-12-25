import test from "node:test";
import assert from "node:assert/strict";
import { questionKey, threadFor, threadLine, threadsOf, thoughtAfter, personName, type ThoughtInput } from "../src/core/thoughts.js";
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
