import { test } from "node:test";
import assert from "node:assert/strict";
import { tempStore } from "./helpers.js";
import { armTripwires, givenTripwires, tripwiresOf } from "../src/core/tripwires.js";
import { comebacksOf } from "../src/core/comeback.js";
import { analyzeDiff } from "../src/extractors/diff.js";
import type { Decision } from "../src/core/types.js";

// Before, a draft knew only packages already in package.json and looked for them only in the
// decision's folder, so a new library (the usual way an approach comes back) was never seen.
// Now the name itself is enough and a package counts anywhere; identifiers keep their area.
const drafted = (alternatives: string[], related_files = ["src/a.ts"]) => tripwiresOf({ title: "", decision: "", alternatives_rejected: alternatives, related_files, rejected_tripwires: [] });

test("drafts: a named package counts anywhere, a backticked identifier in the decision's folder, always llm_draft", () => {
  const tws = drafted(["have the extension call axios against the API", "wrap it in a `fetchHelper`"], ["vscode-extension/src/extension.ts", "vscode-extension/src/data.ts"]);
  assert.equal(tws.length, 2);
  assert.ok(tws[0]!.forbids.deps.includes("pkg:axios"));
  assert.deepEqual(tws[0]!.scope, []);
  assert.deepEqual(tws[1]!.forbids.symbols, ["fetchHelper"], "backticked identifier → candidate symbol");
  assert.deepEqual(tws[1]!.scope, ["vscode-extension/src/**"], "directory glob, deduped");
  assert.equal(tws[0]!.provenance.source, "llm_draft", "draft → advisory until confirmed");
});

test("drafts: a package name is matched as a whole word (axios ≠ axiosClient, handles hyphens)", () => {
  assert.ok(drafted(["use axios here"])[0]!.forbids.deps.includes("pkg:axios"));
  assert.ok(!drafted(["use axiosClient here"]).some((t) => t.forbids.deps.includes("pkg:axios")), "substring inside a larger identifier must not match");
  assert.ok(drafted(["switch to node-fetch"])[0]!.forbids.deps.includes("pkg:node-fetch"), "hyphenated dep name matches");
});

// The progressive-enforcement chain: a drafted tripwire WARNS; confirming it BLOCKS.
function mkDecision(over: Partial<Decision> & { id: string }): Decision {
  return {
    title: "Read-only layer", status: "accepted", context: "", decision: "read committed JSON",
    consequences: [], alternatives_rejected: ["extension queries axios"], rejected_tripwires: [],
    related_components: [], related_files: ["vscode-extension/src/extension.ts"],
    supersedes: null, superseded_by: null, caused_by_bug: null, commit: null,
    valid_from: "2026-01-01T00:00:00Z", valid_to: null, retired: { symbols: [], deps: [] },
    provenance: { source: "human_confirmed", confidence: 1, evidence: [] }, date: "2026-01-01T00:00:00Z",
    ...over,
  };
}

const EXT = "vscode-extension/src/extension.ts";

test("progressive enforcement: a draft warns; promoting it to human_confirmed blocks", () => {
  const { store, cleanup } = tempStore();
  try {
    store.json.put("decisions", mkDecision({ id: "dec_ext" }));

    const advisory = store.vetoForFileEdit(EXT, ['import axios from "axios";']);
    assert.equal(advisory.length, 1, "draft still surfaces");
    assert.equal(advisory[0]!.blocks, false, "llm_draft tripwire is advisory, never blocks");

    // confirm the tripwire (what `hunch review --accept` does)
    store.json.put("decisions", armTripwires(mkDecision({ id: "dec_ext" }), "2026-01-02T00:00:00Z"));

    const blocked = store.vetoForFileEdit(EXT, ['import axios from "axios";']);
    assert.equal(blocked[0]!.blocks, true, "confirmed tripwire now fails the edit");
  } finally {
    cleanup();
  }
});

test("no draft when prose names nothing checkable, and an empty stored tripwire matches nothing", () => {
  assert.deepEqual(drafted(["do it a totally different way"]), []);
  const tws = [{ alternative: "do it a totally different way", scope: ["src/**"], forbids: { deps: [], symbols: [], patterns: [] } }];
  // an empty forbids matches nothing — confirms it cannot cause a false block
  const { store, cleanup } = tempStore();
  try {
    store.json.put("decisions", mkDecision({ id: "dec_x", related_files: ["src/a.ts"], alternatives_rejected: ["do it a totally different way"], rejected_tripwires: tws.map((t) => ({ ...t, provenance: { source: "human_confirmed", confidence: 1, evidence: [] } })) }));
    assert.equal(store.vetoForFileEdit("src/a.ts", ['import axios from "axios";']).length, 0, "inert tripwire never matches");
    // sanity: analyzeDiff still sees the dep, so the no-match is the tripwire's doing
    assert.ok(analyzeDiff('diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -0,0 +1 @@\n+import axios from "axios";').addedDeps.includes("axios"));
  } finally {
    cleanup();
  }
});

test("what the assistant gives adds to what the option says, a plain folder name works, and a package spelled as a pattern counts anywhere", () => {
  const told = (alternative: string, file: string, title = "T") => ({ title, decision: title, alternatives_rejected: [alternative], related_files: [file], rejected_tripwires: [] as ReturnType<typeof givenTripwires>["tripwires"] });
  const read = (line: string, d: ReturnType<typeof told>) => { d.rejected_tripwires = givenTripwires([line], d).tripwires; return tripwiresOf(d)[0]!; };
  const web = read("pattern:localStorage.*token in web", told("Token kept in the browser", "web/a.ts"));
  assert.deepEqual([web.scope, web.forbids.patterns], [["web/**"], ["localStorage.*token"]]);
  assert.deepEqual(read("pattern:^FROM .*alpine in Dockerfile", told("Tiny base images", "Dockerfile")).scope, ["**/Dockerfile*"]);
  assert.ok(read("npm:yup", told("moment or yup", "src/a.ts")).forbids.deps.some((x) => /:moment$/.test(x)), "the option names moment too");
  assert.ok(read("pattern:github\\.com/acme/conf in internal/config", told("The conf library", "internal/config/a.go")).forbids.deps.includes("pkg:github.com/acme/conf"));
  assert.deepEqual(read("pattern:time\\.sleep in src", told("Sleeping", "src/a.py")).forbids.deps, [], "code is no package");
  assert.ok(read("npm:joi", told("joi", "src/a.ts", "zod ולא joi")).forbids.deps.includes("npm:joi"), "\"and not joi\" in Hebrew chose nothing");
});

test("a rejected name the text only tells about, or says is out, is not taken for what was chosen", () => {
  const caught = (d: { title: string; decision: string; alternatives_rejected: string[] }, dep: string): boolean =>
    comebacksOf({ ...d, related_files: ["src/db.ts"], rejected_tripwires: [] }, [{ file: "package.json", before: '{"dependencies":{}}', after: `{"dependencies":{"${dep}":"^1.0.0"}}` }]).length > 0;
  const drizzle = { title: "Drizzle for database access", decision: "Use Drizzle on top of postgres.js. Prisma was pleasant to write but slow to start.", alternatives_rejected: ["Prisma: slow start"] };
  assert.ok(caught(drizzle, "@prisma/client"));
  assert.ok(!caught(drizzle, "drizzle-orm"));
  assert.ok(caught({ title: "One HTTP client", decision: "undici everywhere. Axios and got are out.", alternatives_rejected: ["Axios"] }, "axios"));
  assert.ok(!caught({ title: "Job queue", decision: "Jobs go to BullMQ. It needs Redis, which we use for this alone.", alternatives_rejected: ["Redis pub/sub"] }, "redis"), "picked in the second sentence");
});

test("what a manifest keeps out, a crate under another name and an image behind a build argument are read for what they are", () => {
  const hit = (alternative: string, file: string, before: string, after: string): boolean =>
    comebacksOf({ title: "T", decision: "D", alternatives_rejected: [alternative], related_files: [file], rejected_tripwires: [] }, [{ file, before, after }]).length > 0;
  const dep = (inner: string): string => `<project><dependency><groupId>a.b</groupId><artifactId>c</artifactId>${inner}</dependency></project>`;
  assert.ok(!hit("Gson", "pom.xml", dep(""), dep("<exclusions><exclusion><groupId>com.google.code.gson</groupId><artifactId>gson</artifactId></exclusion></exclusions>")));
  assert.ok(hit("async-std", "Cargo.toml", "[dependencies]\n", '[dependencies]\nrt = { package = "async-std", version = "1" }\n'));
  assert.ok(hit("Alpine base images", "Dockerfile", "FROM debian:12\n", "ARG BASE=alpine:3.20\nFROM ${BASE}\n"));
});
