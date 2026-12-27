/** Drafts nobody gave a reason for stay out of the assistant's way (src/core/statedReason.ts). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { cleanupDir, tempDir } from "./fixtures.js";
import { tsxLoaderUrl } from "./helpers.js";
import { UNSTATED, diffSaysWhy, heldBackDecisions, messageSaysWhy, withoutGaps } from "../src/core/statedReason.js";
import { laterRewrites } from "../src/core/repairs.js";
import { fileHistory, heldBack, learnStatedReasons } from "../src/integrations/statedReasons.js";
import { linesForFiles, planHistoryFiles } from "../src/integrations/ruleFiles.js";
import { refreshExistingGrounding } from "../src/integrations/providers.js";
import { updateClaudeMd } from "../src/integrations/claudemd.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import type { Decision } from "../src/core/types.js";
import { syncCommit } from "../src/synthesis/synthesize.js";

const mkDecision = (extra: Partial<Decision> & { id: string }): Decision => ({
  title: extra.id, topic: null, status: "accepted", context: "", decision: "do it", consequences: [], alternatives_rejected: [], rejected_tripwires: [],
  related_components: [], related_files: ["src/a.ts"], supersedes: null, superseded_by: null, caused_by_bug: null, commit: null,
  valid_from: "2026-01-01T00:00:00.000Z", valid_to: null, retired: { symbols: [], deps: [] },
  provenance: { source: "human_confirmed", confidence: 0.95, evidence: [] }, date: "2026-01-01T00:00:00.000Z", ...extra,
});
const git = (cwd: string, ...args: string[]): string => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.test", ...args], { cwd, encoding: "utf8" }).trim();
const commit = (root: string, file: string, text: string, ...message: string[]): string => {
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, file), text);
  git(root, "add", "-A");
  git(root, "commit", "-q", ...message.flatMap((m) => ["-m", m]));
  return git(root, "rev-parse", "HEAD");
};
async function inRepo(run: (root: string, store: HunchStore) => Promise<void>): Promise<void> {
  const root = tempDir("hunch-stated-");
  try {
    git(root, "init", "-q");
    commit(root, "src/other.ts", "export const o = 1;\n", "feat: other");
    const store = new HunchStore(hunchPaths(root));
    try { await run(root, store); } finally { store.close(); }
  } finally { cleanupDir(root); }
}

test("a message says why when it holds more than a name, in any language", () => {
  const silent = ["Remove orderLabel", "Drop REFUND_DAYS", "chore: remove old shipping constant", "הסרת קבוע ישן", "删除旧代码"];
  for (const subject of silent) assert.equal(messageSaysWhy({ subject, body: "" }), false, subject);
  assert.equal(messageSaysWhy({ subject: "Remove orderLabel", body: "Co-authored-by: A <a@example.test>\nSigned-off-by: B <b@example.test>" }), false, "trailers are no reason");
  const said = [
    { subject: "Round half up so the invoice matches", body: "" },
    { subject: "Remove orderLabel", body: "Customers read the full id out loud on the phone." },
    { subject: "Remove orderLabel", body: "לקוחות קראו את המספר המלא בטלפון" },
    { subject: "支払いの再試行を一度だけにして二重請求を防ぐ", body: "" },
    { subject: "Remove orderLabel (#12)", body: "" },
  ];
  for (const m of said) assert.equal(messageSaysWhy(m), true, m.subject);
  assert.equal(messageSaysWhy({ subject: "Remove orderLabel (#12)", body: "" }, true), false, "the pull request was read and said nothing");
});

test("a sentence the commit adds as a comment or in a document counts; moved or bare code doesn't", () => {
  assert.equal(diffSaysWhy("+++ b/src/a.ts\n+const a = 1;\n+// eslint-disable-next-line\n"), false);
  assert.equal(diffSaysWhy("+++ b/src/a.ts\n+// The bank rejects a second charge within a minute.\n"), true);
  assert.equal(diffSaysWhy("+++ b/src/a.py\n+# הבנק דוחה חיוב שני בתוך דקה אחת\n"), true);
  assert.equal(diffSaysWhy("+++ b/src/a.ts\n-// The bank rejects a second charge within a minute.\n+  // The bank rejects a second charge within a minute.\n"), false, "only moved");
  assert.equal(diffSaysWhy("+++ b/docs/pay.md\n+The bank rejects a second charge within a minute.\n"), true);
});

test("only a machine's own draft is held back", () => {
  const draft = (id: string, extra: object = {}) => mkDecision({ id, commit: "abc1234", alternatives_rejected: ["x"], provenance: { source: "llm_draft", confidence: 0.6, evidence: [UNSTATED] }, ...extra });
  const all = [
    draft("dec_bare"),
    draft("dec_topic", { topic: "pay" }),
    draft("dec_signed", { provenance: { source: "llm_draft+human_confirmed", confidence: 0.9, evidence: [UNSTATED] } }),
    draft("dec_agent", { provenance: { source: "agent_recorded", confidence: 0.75, evidence: [UNSTATED] } }),
    draft("dec_fixed"),
    draft("dec_fix", { provenance: { source: "llm_draft", confidence: 0.6, evidence: ["repairs:dec_fixed"] } }),
    draft("dec_unknown", { commit: "def5678", provenance: { source: "llm_draft", confidence: 0.6, evidence: [] } }),
    draft("dec_looked_up", { commit: "fed8765", provenance: { source: "inferred", confidence: 0.4, evidence: [] } }),
  ];
  assert.deepEqual([...heldBackDecisions(all, () => ({ fed8765: false, def5678: null }))].sort(), ["dec_bare", "dec_looked_up"]);
});

test("capture marks a commit without a reason, keeps the record, and leaves it out of the file's history", async () => inRepo(async (root, store) => {
  commit(root, "src/a.ts", "export function a() { return 1; }\n", "Add a");
  const silent = (await syncCommit(store, root, undefined, { localOnly: true })).decision!;
  commit(root, "src/a.ts", "export function a() { return 1; }\nexport const b = 2;\n", "Add b", "The old total rounded per line and the invoice was off.");
  const said = (await syncCommit(store, root, undefined, { localOnly: true })).decision!;
  assert.ok(silent.provenance.evidence.includes(UNSTATED));
  assert.ok(!said.provenance.evidence.includes(UNSTATED));
  assert.deepEqual([...heldBack(root, store.recs("decisions"))], [silent.id]);
  for (const d of [silent, said]) store.json.put("decisions", { ...d, alternatives_rejected: ["keep it"] });
  const lines = linesForFiles(["src/a.ts"], [], fileHistory(root, store));
  assert.deepEqual([...lines.keys()], [said.id]);
  store.reindex();
  assert.ok(store.why(silent.id).byId, "asked for, it is still there");
}));

test("older drafts are looked up once from their commits; one this clone lacks stays visible", async () => inRepo(async (root, store) => {
  const silent = commit(root, "src/a.ts", "export const a = 1;\n", "Add a").slice(0, 9);
  const said = commit(root, "src/b.ts", "// Kept apart because the worker can't load the server bundle.\nexport const b = 1;\n", "Add b").slice(0, 9);
  const old = (id: string, sha: string) => mkDecision({ id, commit: sha, provenance: { source: "llm_draft", confidence: 0.6, evidence: [`commit:${sha}`] } });
  const all = [old("dec_silent", silent), old("dec_said", said), old("dec_gone", "0123456789")];
  assert.equal(heldBack(root, all).size, 0, "unknown is shown");
  learnStatedReasons(root, all);
  assert.deepEqual([...heldBack(root, all)], ["dec_silent"]);
  const file = join(root, ".hunch-cache", "stated-reasons.json");
  const before = readFileSync(file, "utf8");
  learnStatedReasons(root, all);
  assert.equal(readFileSync(file, "utf8"), before);
}));

test("a commit that replaces most of what an earlier one wrote says so; a small change doesn't", async () => inRepo(async (root, store) => {
  const body = (n: number) => Array.from({ length: 6 }, (_, i) => `export const v${i} = ${i * n};`).join("\n") + "\n";
  const why = "Prices come from the supplier in cents, never in euros.";
  commit(root, "src/a.ts", body(3), "Add prices", why);
  const first = (await syncCommit(store, root, undefined, { localOnly: true })).decision!;
  commit(root, "src/a.ts", body(3).replace("v1 = 3", "v1 = 4"), "Change one price", why);
  const small = (await syncCommit(store, root, undefined, { localOnly: true })).decision!;
  assert.equal(laterRewrites([first, small]).size, 0);
  commit(root, "src/a.ts", body(7).replace("v0 = 0", "v0 = 9"), "Load prices anew", why);
  const next = (await syncCommit(store, root, undefined, { localOnly: true })).decision!;
  const all = store.json.loadAll("decisions");
  assert.deepEqual(laterRewrites(all).get(first.id)?.map((d) => d.id), [next.id]);
  assert.ok(heldBack(root, all).has(first.id), "its code is gone and it turned nothing down");
  const kept = all.map((d) => (d.id === first.id ? { ...d, alternatives_rejected: ["euros"] } : d));
  assert.ok(!heldBack(root, kept).has(first.id));
  assert.match([...planHistoryFiles({ decisions: kept, bugs: [], heldBack: heldBack(root, kept) }).values()].join(""), /Its code was rewritten since: Load prices anew\./);
}));

test("refreshing the docs keeps a file's history file", async () => inRepo(async (root, store) => {
  mkdirSync(join(root, ".claude"));
  store.json.put("decisions", mkDecision({ id: "dec_history", related_files: ["src/other.ts"], alternatives_rejected: ["the other way"] }));
  updateClaudeMd(root, store);
  refreshExistingGrounding(root, store);
  const name = [...planHistoryFiles(fileHistory(root, store)).keys()][0]!;
  assert.ok(existsSync(join(root, ".claude/rules/hunch", name)));
}));

test("the hooks name a draft with a reason and stay silent about one without", async () => inRepo(async (root, store) => {
  const draft = (id: string, file: string, title: string, evidence: string[]) => store.json.put("decisions", mkDecision({
    id, title, related_files: [file], decision: title, commit: git(root, "rev-parse", "--short=8", "HEAD"), alternatives_rejected: ["the other parser"],
    provenance: { source: "llm_draft", confidence: 0.8, evidence },
  }));
  writeFileSync(join(root, "src/bare.ts"), "export const x = 1;\n");
  draft("dec_with_reason", "src/other.ts", "Zebra invoices use the streaming parser", []);
  draft("dec_no_reason", "src/bare.ts", "Zebra receipts use the streaming parser", [UNSTATED]);
  store.reindex();
  const session = randomUUID();
  const hook = (event: object): string => execFileSync(process.execPath, ["--import", tsxLoaderUrl(), resolve("src/cli/index.ts"), "hook", "--provider", "claude"], {
    cwd: root, encoding: "utf8", input: JSON.stringify({ session_id: session, prompt_id: "p1", cwd: root, ...event }), env: { ...process.env, HUNCH_DAEMON: "0", HUNCH_HOOK_DAEMON: "0" },
  });
  const prompt = hook({ hook_event_name: "UserPromptSubmit", prompt: "Change how zebra receipts and zebra invoices use the streaming parser" });
  assert.match(prompt, /dec_with_reason/);
  assert.doesNotMatch(prompt, /dec_no_reason/);
  const edit = (file: string) => hook({ hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: join(root, file), old_string: "1", new_string: "2" } });
  assert.doesNotMatch(edit("src/other.ts"), /dec_with_reason/, "said at the prompt");
  store.json.put("decisions", { ...store.json.get("decisions", "dec_with_reason")!, decision: "Zebra invoices use the streaming parser, by the page" });
  store.reindex();
  writeFileSync(join(root, "src/other.ts"), "export const y = 1;\n");
  assert.match(edit("src/other.ts"), /dec_with_reason/, "worded anew: said again");
  assert.doesNotMatch(edit("src/bare.ts"), /dec_no_reason/);
}));

test("what the drafting model says about its input is left out, what it says about the code stays", () => {
  assert.equal(withoutGaps("Totals were off by a cent. The input does not state a reason beyond the commit subject."), "Totals were off by a cent.");
  assert.equal(withoutGaps("The commit subject calls it a fix, but the input does not state the bug. The input gives no stated motivation. The input does not show the crash path."), "");
  for (const own of ["The form does not state its currency, so amounts were misread.", "The parser gives no message when a quote is missing.", "Records without a reason are dropped."]) assert.equal(withoutGaps(own), own);
});
