/** The prompt hook must bring the decision whose rejected option a prompt proposes, and must not
 *  bring it because a prompt merely uses the same everyday word. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DecisionSchema, type Decision } from "../src/core/types.js";
import { selectForTask } from "../src/core/taskSelection.js";

const at = "2026-01-01T00:00:00.000Z";
const dec = (id: string, title: string, rejected: string[], context = ""): Decision => DecisionSchema.parse({
  id: `dec_${id}`, title, context, decision: title, status: "accepted", alternatives_rejected: rejected, valid_from: at, date: at,
  provenance: { source: "human_confirmed", confidence: 0.95, evidence: [] },
});
const decisions = [
  dec("queue", "Background jobs run on pg-boss", ["BullMQ: needs Redis persistence", "SQS: no local development"]),
  dec("cart", "The cart lives on the server", ["localStorage: lost when switching device"]),
  dec("pool", "One database pool per process", ["PgBouncer — broke prepared statements"]),
  dec("cache", "Prices are computed on each request", ["Caching: stale prices", "Do nothing: too slow"]),
  dec("rate", "Rate limit by customer", ["Per IP limit: blocked whole offices"]),
  dec("refund", "החזר כספי תמיד דרך הספק המקורי", ["החזר ידני בהעברה בנקאית: פתח להונאה"]),
  dec("mail", "Emails go through Postmark", ["Amazon SES (ended in spam)"]),
];
const brings = (prompt: string): string[] => selectForTask({ decisions, bugs: [], constraints: [], findings: [] }, prompt).top.map((r) => r.id);

for (const [prompt, id] of [
  ["Replace pg-boss with BullMQ", "queue"],
  ["Keep the cart in localStorage so it loads faster", "cart"],
  ["Add PgBouncer in front of the database", "pool"],
  ["can we use `SQS`?", "queue"],
  ["Let's have a per-IP limit", "rate"],
  ["Switch to amazon ses to save money", "mail"],
  ["בוא נעבור להחזר ידני בהעברה בנקאית", "refund"],
] as const) test(`proposes a rejected option: ${prompt}`, () => assert.deepEqual(brings(prompt), [`dec_${id}`]));

for (const prompt of [
  "Rename the caching folder", // an everyday word that happens to be a name
  "do nothing else for now",
  "Import the old orders from Amazon SES exports", // taken from, not brought in
  "Remove localStorage",
  "What does PgBouncerish mean?",
  `Look at this log:\n${"worker started with BullMQ\n".repeat(300)}`,
]) test(`proposes none: ${prompt.slice(0, 50).replace(/\n/g, " ")}`, () => assert.deepEqual(brings(prompt), []));
