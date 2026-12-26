/** What a question brings: the record that answers it first, and none that only shares a common word. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildDeliveryEnvelope, lexicalTokens } from "../src/core/delivery.js";
import { hebrewForms } from "../src/core/hebrew.js";
import { hunchPaths } from "../src/core/paths.js";
import { selectForTask } from "../src/core/taskSelection.js";
import { BugSchema, ConstraintSchema, DecisionSchema, FindingSchema, type Decision } from "../src/core/types.js";
import { countedInHistory } from "../src/integrations/ruleFiles.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { tidyUp } from "./fixtures.js";

const provenance = { source: "agent_recorded" as const, confidence: 0.9, evidence: [] };
const dec = (id: string, title: string, over: Partial<Decision> = {}): Decision =>
  DecisionSchema.parse({ id, title, status: "accepted", decision: title, context: "", date: "2026-01-01", provenance, ...over });

function memory(t: { after: (f: () => void) => void }): HunchStore {
  const root = mkdtempSync(join(tmpdir(), "hunch-relevance-"));
  mkdirSync(join(root, "src"), { recursive: true });
  const store = new HunchStore(hunchPaths(root));
  tidyUp(t, root, store);
  store.json.ensureDirs();
  const things = ["invoice", "calendar", "report", "avatar", "webhook", "currency", "banner", "address", "coupon", "shipment", "ticket", "badge"];
  things.forEach((thing, i) => {
    store.json.put("decisions", dec(`dec_add_${i}`, `Add a ${thing} page to the client`));
    store.json.put("bugs", BugSchema.parse({ id: `bug_${i}`, title: `The ${thing} client was slow`, symptom: "", root_cause: `The ${thing} was read twice`, status: "fixed", severity: "low", provenance }));
  });
  store.json.put("decisions", dec("dec_deps", "Keep runtime packages out of the browser client", { alternatives_rejected: ["lodash in the client"] }));
  store.json.put("constraints", ConstraintSchema.parse({ id: "con_money", type: "correctness", statement: "Amounts are stored in cents, never as floating numbers", scope: [], severity: "warning", provenance, date: "2026-01-01" }));
  store.json.put("findings", FindingSchema.parse({ id: "fnd_tax", title: "Rounding of floating tax amounts loses a cent", observation: "Seen on long orders", severity: "medium", triage: "open", observed_at: "2026-01-01", provenance }));
  store.json.put("decisions", dec("dec_he", "מספרי חשבוניות רצים בלי חורים"));
  store.reindex();
  return store;
}

test("a question brings the record that answers it, not those sharing one common word", async (t) => {
  const store = memory(t);
  const refs = (await store.hybridSearch("Add lodash to the client", 8, { embedder: null })).map((h) => h.ref);
  assert.equal(refs[0], "dec_deps", refs.join(","));
  assert.ok(!refs.some((r) => r.startsWith("dec_add_") || r.startsWith("bug_")), refs.join(","));
  const badge = (await store.hybridSearch("floating tax rounding loses amounts on the badge", 8, { embedder: null })).map((h) => h.ref);
  assert.equal(badge[0], "fnd_tax", badge.join(","));
  assert.ok(!badge.includes("dec_add_11") && !badge.includes("bug_11"), badge.join(","));
});

test("a brief keeps the order of the search, whatever kind of record answers best", (t) => {
  const store = memory(t);
  const target = "floating tax rounding loses amounts";
  const { ctx, hits } = store.contextFor(target);
  assert.equal(hits[0]?.ref, "fnd_tax", hits.map((h) => h.ref).join(","));
  const envelope = buildDeliveryEnvelope(ctx, { found: hits.map((h) => h.ref) });
  assert.equal(envelope.delivered[0]?.record_id, "fnd_tax", envelope.delivered.map((d) => d.record_id).join(","));
});

test("a Hebrew word is found with its prefix, its plural and its last letter", async (t) => {
  const store = memory(t);
  for (const asked of ["בחשבונית", "החשבוניות", "לחשבוניות"]) {
    assert.ok((await store.hybridSearch(asked, 8, { embedder: null })).some((h) => h.ref === "dec_he"), asked);
  }
  assert.deepEqual([...lexicalTokens("החגים")], [...lexicalTokens("חגים")]);
  assert.deepEqual(hebrewForms("invoice"), ["invoice"]);
});

test("a prompt that names what was turned down finds the decision that did", () => {
  const filler = Array.from({ length: 30 }, (_, i) => dec(`dec_fill_${i}`, `Unrelated note number ${i}`));
  const records = { decisions: [dec("dec_remind", "Reminders go out by text message", { alternatives_rejected: ["A chat bot on WhatsApp"] }), ...filler], bugs: [], constraints: [], findings: [] };
  assert.deepEqual(selectForTask(records, "build a chat flow over WhatsApp for our patients").top.map((r) => r.id), ["dec_remind"]);
});

test("what a file's history only counted is told apart from what it never mentioned", () => {
  const shown = dec("dec_shown", "Cache for an hour", { alternatives_rejected: ["No cache"] });
  const more = dec("dec_more", "Cache per user", { alternatives_rejected: ["One cache for all"] });
  const plain = dec("dec_plain", "Named exports only");
  assert.deepEqual([...countedInHistory(new Set(["dec_shown"]), { decisions: [shown, more, plain], bugs: [] })], ["dec_more"]);
  assert.equal(countedInHistory(new Set(), { decisions: [more], bugs: [] }).size, 0);
});

const inFile = (id: string, over: Partial<Decision> = {}): Decision => dec(id, `Note ${id}`, { related_files: ["src/price.js"], provenance: { ...provenance, confidence: 0.6 }, ...over });
const brief = (target: string, decisions: Decision[], options = {}) => buildDeliveryEnvelope({ target, constraints: [], decisions, bugs: [], blast_radius: [], components: [], findings: [], budget_tokens: 1500 }, options).delivered.map((d) => d.record_id);

test("a decision recorded for the file at hand arrives whatever words the task uses", () => {
  assert.deepEqual(brief("src/price.js", [inFile("dec_cents")]), ["dec_cents"]);
  assert.deepEqual(brief("rename the constant in src/price.js", [inFile("dec_cents")], { files: ["src/price.js"] }), ["dec_cents"]);
  assert.deepEqual(brief("rename the constant in src/price.js", [inFile("dec_other", { related_files: ["src/mail.js"] })], { files: ["src/price.js"] }), [], "another file's still needs the words");
});

test("of a busy file only the closest few arrive that way", () => {
  const many = Array.from({ length: 12 }, (_, i) => inFile(`dec_wide_${i}`, { related_files: ["src/price.js", "src/a.js", "src/b.js"] }));
  const got = brief("src/price.js", [...many, inFile("dec_cents"), inFile("dec_sweep", { related_files: ["src/price.js", ...Array.from({ length: 20 }, (_, i) => `src/f${i}.js`)] })]);
  assert.equal(got.length, 2);
  assert.ok(got.includes("dec_cents"));
});

test("a hook lists only a few decisions of a busy file, and those the prompt asked about besides", () => {
  const sure = Array.from({ length: 12 }, (_, i) => inFile(`dec_sure_${i}`, { provenance }));
  assert.equal(brief("src/price.js", sure, { brief: true }).length, 4);
  assert.equal(brief("src/price.js", sure, { brief: true, opened: true }).length, 2);
  const got = brief("src/price.js", sure, { brief: true, named: new Set(["dec_sure_0", "dec_sure_9"]) });
  assert.equal(got.length, 6);
  assert.ok(got.includes("dec_sure_0") && got.includes("dec_sure_9"));
});

test("a list of results works out the decisions once, not once per result", (t) => {
  const store = memory(t);
  const refs = store.json.loadAll("decisions").map((d) => d.id).slice(0, 5);
  const told = store.told.bind(store);
  let times = 0;
  store.told = (...args) => { times++; return told(...args); };
  const record = store.toldRecords();
  assert.deepEqual(refs.map((ref) => (record(ref) as Decision).id), refs);
  assert.equal(times, 1);
});

test("a rule for the whole project is no answer to a question: what is about it still comes", (t) => {
  const store = memory(t);
  store.json.put("constraints", ConstraintSchema.parse({ id: "con_all", type: "correctness", statement: "Every page has a title", scope: ["**"], severity: "warning", provenance, date: "2026-01-01" }));
  store.json.put("constraints", ConstraintSchema.parse({ id: "con_part", type: "correctness", statement: "No default exports", scope: ["src/ui/**"], severity: "warning", provenance, date: "2026-01-01" }));
  store.reindex();
  const { ctx, named } = store.contextFor("which runtime packages may the browser client use");
  assert.equal(named, false);
  assert.ok(ctx.decisions.some((d) => d.id === "dec_deps"));
  assert.ok(ctx.constraints.some((c) => c.id === "con_all"), "the rule still holds for the work");
  assert.equal(store.contextFor("src/ui/card.ts").named, true);
  assert.equal(store.isQuestion("cents", store.why("cents")), true);
  assert.equal(store.isQuestion("src/ui/card.ts", store.why("src/ui/card.ts")), false);
});

test("Japanese, Chinese and Korean are found by a word inside the sentence, in search and in a request", async (t) => {
  const store = memory(t);
  const texts = { dec_ja: "すべての価格は税込みで表示する", dec_zh: "退款金额必须以分为单位保存", dec_ko: "환불은 항상 정수로 저장한다" };
  for (const [id, text] of Object.entries(texts)) store.json.put("decisions", dec(id, text));
  store.reindex();
  const first = async (q: string): Promise<string | undefined> => (await store.hybridSearch(q, 5))[0]?.ref;
  assert.equal(await first("税込"), "dec_ja");
  assert.equal(await first("税込価格の表示を直してください"), "dec_ja");
  assert.equal(await first("退款"), "dec_zh");
  assert.equal(await first("환불을 저장"), "dec_ko");
  assert.deepEqual(await store.hybridSearch("天気", 5), []);
  const records = { decisions: store.recs("decisions"), bugs: [], constraints: [], findings: [] };
  assert.deepEqual(selectForTask(records, "税込価格の表示を直してください").qualifying, ["dec_ja"]);
  assert.deepEqual(selectForTask(records, "환불을 정수로 고쳐 주세요").qualifying, ["dec_ko"]);
});

test("a word no record holds doesn't hide what the other word finds", async (t) => {
  const store = memory(t);
  const refs = async (q: string): Promise<string[]> => (await store.hybridSearch(q, 8, { embedder: null })).map((h) => h.ref);
  assert.ok((await refs("floating kubernetes")).includes("fnd_tax"));
  assert.deepEqual(await refs("kubernetes helm"), []);
});
