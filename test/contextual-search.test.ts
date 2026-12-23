import { test } from "node:test";
import assert from "node:assert/strict";
import { tempStore, prov } from "./helpers.js";
import { StubEmbedder } from "../src/store/embedder.js";
import { decisionSearchBody } from "../src/store/hunchStore.js";
import { DecisionSchema } from "../src/core/types.js";

/** Contextual retrieval (deterministic): a decision's search text carries its topic,
 *  related component names, related file paths and rejected alternatives, so it is
 *  findable by terms that appear nowhere in its prose. */
function seed() {
  const ctx = tempStore();
  const { store } = ctx;
  store.json.put("components", {
    id: "cmp_auth", kind: "module", name: "Gatekeeper", responsibility: "auth", paths: ["src/auth/**"],
    status: "active", owners: [], fragility: 0, provenance: prov(0.9),
    created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:00:00Z",
  } as never);
  store.json.put("decisions", DecisionSchema.parse({
    id: "dec_ctx", title: "Signed cookies hold the session", status: "accepted",
    topic: "session-persistence",
    context: "sessions must survive a restart", decision: "keep session state in a signed cookie",
    consequences: ["no server table"], alternatives_rejected: ["Memcached cluster"],
    related_components: ["cmp_auth"], related_files: ["src/auth/cookieJar.ts"],
    provenance: prov(0.9), date: "2026-05-01T00:00:00Z",
  }));
  store.json.put("decisions", DecisionSchema.parse({
    id: "dec_other", title: "Idempotency key on charge", status: "accepted",
    context: "a duplicate webhook double charged", decision: "an idempotency key prevents double billing",
    related_files: ["src/billing/charge.ts"], provenance: prov(0.9), date: "2026-05-02T00:00:00Z",
  }));
  store.reindex();
  return ctx;
}

const refs = (hits: Array<{ ref: string }>) => hits.map((h) => h.ref);

test("decision is findable by its topic anchor", async (t) => {
  const { store, cleanup } = seed();
  t.after(cleanup);
  assert.equal(store.search("persistence", 5)[0]?.ref, "dec_ctx");
  assert.equal((await store.hybridSearch("session-persistence", 5, { embedder: null }))[0]?.ref, "dec_ctx");
});

test("decision is findable by a related file path term", async (t) => {
  const { store, cleanup } = seed();
  t.after(cleanup);
  assert.equal(store.search("cookieJar", 5)[0]?.ref, "dec_ctx");
  assert.ok(!refs(store.search("cookieJar", 5)).includes("dec_other"));
});

test("decision is findable by a rejected alternative that appears nowhere else", async (t) => {
  const { store, cleanup } = seed();
  t.after(cleanup);
  assert.deepEqual(refs(store.search("memcached", 5)), ["dec_ctx"]);
});

test("decision is findable by a related component's NAME (id resolved)", async (t) => {
  const { store, cleanup } = seed();
  t.after(cleanup);
  // "Gatekeeper" lives only on the component record and, via context, the decision.
  assert.ok(refs(store.search("gatekeeper", 5)).includes("dec_ctx"));
});

test("decisionSearchBody: prose first, bounded context after; no context = prose unchanged", () => {
  const base = DecisionSchema.parse({ id: "dec_x", title: "t", context: "c", decision: "d", consequences: ["k"], provenance: prov(0.9), date: "2026-05-01T00:00:00Z" });
  assert.equal(decisionSearchBody(base), "c d k", "a decision with no context keeps its exact legacy text (no re-embed churn)");
  const files = Array.from({ length: 40 }, (_, i) => `src/f${i}.ts`);
  const body = decisionSearchBody({ ...base, topic: "tp", related_components: ["cmp_a", "cmp_b"], related_files: files, alternatives_rejected: ["alt one", "alt two"] }, new Map([["cmp_a", "Alpha"]]));
  assert.ok(body.startsWith("c d k\n"), "prose leads, so the cosine snippet stays readable");
  assert.match(body, /Topic: tp\./);
  assert.match(body, /Components: Alpha, cmp_b\./, "known ids resolve to names; unknown kept");
  assert.match(body, /Rejected: alt one; alt two\./);
  assert.ok(body.includes("src/f11.ts") && !body.includes("src/f12.ts"), "file list is capped");
});

test("context changes the embedding doc_hash, so reindex prunes the stale vector", async (t) => {
  const { store, cleanup } = seed();
  t.after(cleanup);
  const emb = new StubEmbedder();
  await store.embedAll(emb);
  const full = store.embeddingStats(emb.id);
  assert.equal(full.embedded, full.total);
  const d = store.json.get("decisions", "dec_ctx")!;
  store.json.put("decisions", { ...d, alternatives_rejected: [...d.alternatives_rejected, "Sticky load balancer"] } as never);
  store.reindex();
  assert.equal(store.embeddingStats(emb.id).embedded, full.total - 1, "only the decision whose context changed lost its vector");
  await store.embedAll(emb);
  assert.equal(store.embeddingStats(emb.id).embedded, full.total);
});
