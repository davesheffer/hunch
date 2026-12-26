import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { prov, tempStore } from "./helpers.js";
import { cleanupDir } from "./fixtures.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { computeDrift, docsLeftBehind, DRIFT_KINDS } from "../src/core/drift.js";
import { DRIFT_ADVICE, driftLines } from "../src/core/driftAdvice.js";
import { markdownDocs } from "../src/core/docscan.js";
import { docKind, frontMatter, markSpec, specPassages, stillSaying } from "../src/core/livingDocs.js";
import type { Decision } from "../src/core/types.js";
import { docEchoNote, offerSpecs, specsByFile } from "../src/integrations/docEcho.js";
import { historyInFiles, linesForFiles, planHistoryFiles } from "../src/integrations/ruleFiles.js";

const OLD = "dec_00000000aa", NEW = "dec_00000000bb";
const DEC = (over: Partial<Decision> & { id: string }): Decision => ({
  title: "t", topic: null, status: "accepted", context: "", decision: "", consequences: [], alternatives_rejected: [], rejected_tripwires: [],
  related_components: [], related_files: [], supersedes: null, superseded_by: null, caused_by_bug: null, commit: null,
  valid_from: "2026-01-01T00:00:00Z", valid_to: null, retired: { symbols: [], deps: [] }, provenance: prov(0.9), date: "2026-01-01T00:00:00Z", ...over,
} as Decision);
const month = DEC({ id: OLD, title: "Show the month on every date tab", decision: "Every date tab of the week strip shows its short month beside the day number.", status: "superseded", superseded_by: NEW });
const strip = DEC({ id: NEW, title: "One month label for the week strip", decision: "The week strip shows one month label. Date tabs show the day only.", supersedes: OLD });

function repo(t: { after(f: () => void): void }): { root: string; store: ReturnType<typeof tempStore>["store"]; put(rel: string, text: string): void; commit(message: string): string } {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  const git = (...a: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...a], { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q");
  return {
    root, store,
    put(rel, text) { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); },
    commit(message) { git("add", "-A"); git("commit", "-qm", message, "--no-verify"); return git("rev-parse", "HEAD"); },
  };
}

test("a document is a spec when marked and in force; a dated or closed one is history", () => {
  const kind = (rel: string, text: string) => docKind({ rel, text });
  assert.equal(kind("docs/pay.md", "---\nhunch: spec\n---\n# Pay\n"), "spec");
  assert.equal(kind("docs/pay.md", "---\r\ntitle: x\r\nhunch: spec # ours\r\n---\r\n# Pay\r\n"), "spec");
  assert.equal(kind("docs/pay.md", "---\ntype: spec\nstatus: active\n---\n"), "spec");
  assert.equal(kind("docs/pay.md", "---\nhunch: spec\nstatus: superseded\n---\n"), "history");
  assert.equal(kind("docs/pay.md", "---\ntype: spec\nstatus: draft\n---\n"), "history");
  assert.equal(kind("docs/specs/2026-01-02-pay.md", "# Pay design\n"), "history");
  assert.equal(kind("docs/specs/2026-01-02-pay.md", "---\nhunch: spec\n---\n"), "spec", "the mark wins over the date");
  assert.equal(kind("docs/pay-design.md", "# Pay\n"), "likely");
  assert.equal(kind("docs/guide.md", "# Guide\n"), "other");
  assert.equal(kind("docs/guide.md", "# Inspection guide\n"), "other", "\"inspection\" is no spec");
  assert.equal(kind("wiki/pay-spec.md", "<!-- hunch:wiki pay -->\n# Pay spec\n"), "other", "written by Hunch");
});

test("marking adds one line and leaves the rest of the file alone", () => {
  assert.equal(markSpec("# Pay\n"), "---\nhunch: spec\n---\n\n# Pay\n");
  assert.equal(markSpec("---\ntitle: Pay\ntags: [a, b]\n---\n# Pay\n"), "---\nhunch: spec\ntitle: Pay\ntags: [a, b]\n---\n# Pay\n");
  assert.equal(markSpec("---\r\ntitle: Pay\r\n---\r\n# Pay\r\n"), "---\r\nhunch: spec\r\ntitle: Pay\r\n---\r\n# Pay\r\n");
  assert.equal(markSpec("\uFEFF# Pay\n"), "\uFEFF---\nhunch: spec\n---\n\n# Pay\n");
  const marked = markSpec("# Pay\n")!;
  assert.equal(markSpec(marked), marked, "twice is once");
  assert.equal(markSpec("---\ntitle: never closed\n# Pay\n"), null);
  assert.equal(markSpec("---\nhunch: ignore\n---\n"), null);
  assert.equal(frontMatter("# no front matter\n"), null);
});

test("a replaced decision: only paragraphs with a certain link come up", () => {
  const line = "Every date tab shows its short month beside the day number.";
  const docs = [
    { rel: "docs/board.md", text: `# Board\n\n## Week strip\n\n${line}\nIt wraps onto this line.\n\n## Colours\n\nBlue.\n` },
    { rel: "docs/other.md", text: "# Week tabs\n\nThe month on a date tab of the week strip is explained elsewhere.\n" },
    { rel: "docs/history/x.md", text: "# x\n" },
  ];
  assert.deepEqual(stillSaying(docs, month, strip, new Map()), [], "the same subject is no link");
  const found = stillSaying(docs, month, strip, new Map([["docs/board.md", new Set([line, "Blue."])]]));
  assert.deepEqual(found.map((p) => [p.rel, p.line, p.text]), [["docs/board.md", 5, `${line} It wraps onto this line.`]]);
  const both = { ...strip, commit: "abc" };
  assert.deepEqual(stillSaying(docs, { ...month, commit: "abc" }, both, new Map([["docs/board.md", new Set([line])]])), [], "learned from one commit: the text was written after both");
  const named = (text: string) => stillSaying([{ rel: "docs/a.md", text }], month, strip, new Map()).length;
  assert.equal(named(`# A\n\nTabs show the month (${OLD}).\n`), 1);
  assert.equal(named(`# A\n\n${NEW} supersedes ${OLD}.\n`), 0);
  assert.equal(named(`# A\n\nThis was ${OLD}, no longer in force.\n`), 0);
});

test("replacing a decision names the document lines its own commit wrote, also when only its record says which commit", (t) => {
  for (const viaRecord of [false, true]) {
    const r = repo(t);
    r.put("docs/board.md", "# Board\n\nEvery date tab shows its short month beside the day number.\n");
    r.put("docs/guide.md", "# Guide\n\nRun the app.\n");
    if (viaRecord) r.put(`.hunch/decisions/${OLD}.json`, "{}");
    const sha = r.commit("month on tabs");
    const note = docEchoNote(r.root, { ...month, commit: viaRecord ? null : sha }, strip);
    assert.match(note, /docs\/board\.md:3 .*short month/);
    assert.doesNotMatch(note, /guide/);
    r.put("docs/board.md", "# Board\n\nThe week strip has one month label.\n");
    assert.equal(docEchoNote(r.root, { ...month, commit: viaRecord ? null : sha }, strip), "", "already brought along");
  }
});

test("hunch supersede prints the document that still says the old thing", (t) => {
  const r = repo(t);
  r.put("docs/board.md", `# Board\n\nTabs show the month (${OLD}).\n`);
  r.store.json.put("decisions", { ...month, status: "accepted", superseded_by: null });
  r.store.json.put("decisions", { ...strip, supersedes: null });
  r.commit("start");
  const out = spawnSync(process.execPath, hunchCliArgs("supersede", OLD, "--by", NEW), { cwd: r.root, encoding: "utf8" });
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /docs\/board\.md:3 /);
  assert.match(out.stdout, /same commit/);
});

test("drift names a living document that follows a replaced decision, and its way out", (t) => {
  const r = repo(t);
  r.store.json.put("decisions", month);
  r.store.json.put("decisions", strip);
  r.put("docs/board.md", `# Board\n\nTabs show the month (${OLD}).\n\n- ${OLD} was replaced by ${NEW}.\n`);
  r.put("docs/plans/2026-01-01-board.md", `# Plan\n\nPer ${OLD}.\n`);
  const findings = computeDrift(r.store, r.root).findings.filter((f) => f.kind === "doc-names-replaced");
  assert.deepEqual(findings.map((f) => f.id), ["docs/board.md"]);
  assert.match(findings[0]!.detail, new RegExp(`line 3: follows ${OLD}.*${NEW}`));
  assert.match(driftLines(findings).at(-1)!, /Heal: /);
  for (const kind of DRIFT_KINDS) assert.match(DRIFT_ADVICE[kind], /^Heal: /, kind);
});

test("a spec passage reaches the assistant with the file it names", (t) => {
  const r = repo(t);
  r.put("src/user/language.ts", "export {};\n"); r.put("src/a/index.ts", "export {};\n"); r.put("src/b/index.ts", "export {};\n");
  r.put("docs/users.md", "---\nhunch: spec\n---\n# Users\n\n## Language\n\n- `PUT /language` (`language.ts`) takes the user from the session,\n  never from the body.\n- Shared code is in index.ts.\n");
  r.put("docs/notes.md", "# Notes\n\n`src/a/index.ts` is old.\n");
  r.commit("start");
  const specs = specsByFile(r.root, { again: true });
  assert.deepEqual([...specs.keys()], ["src/user/language.ts"], "a name two files share, and an unmarked document, say nothing");
  assert.deepEqual([...specsByFile(r.root).keys()], ["src/user/language.ts"], "a hook reads what was kept");
  const history = { decisions: [], bugs: [], specs };
  const [line] = [...linesForFiles(["src/user/language.ts"], [], history).values()];
  assert.match(line!, /^- Spec "Language": .*takes the user from the session, never from the body\. \(docs\/users\.md:8\)$/);
  const [text] = [...planHistoryFiles(history).values()];
  assert.ok(text!.includes(line!));
  assert.equal(historyInFiles(r.root, "src/user/language.ts", history).size, 0, "nothing on disk yet");
});

test("the most specific section comes first", () => {
  const docs = [{ rel: "s.md", text: "---\nhunch: spec\n---\n# All\n\na.ts b.ts c.ts\n\n# One\n\nOnly a.ts matters.\n" }];
  assert.deepEqual(specPassages(docs, ["a.ts", "b.ts", "c.ts"]).get("a.ts")!.map((p) => p.heading), ["One", "All"]);
});

test("hunch specs lists and marks; spec-sync says where to go", (t) => {
  const r = repo(t);
  r.put("docs/pay-spec.md", "# Pay\n\nsrc/pay.ts\n"); r.put("src/pay.ts", "export {};\n"); r.put("docs/broken-spec.md", "---\ntitle: x\n");
  r.commit("start");
  const run = (...a: string[]) => spawnSync(process.execPath, hunchCliArgs(...a), { cwd: r.root, encoding: "utf8" });
  assert.match(run("specs").stdout, /These read like specs:\n {2}docs\/broken-spec\.md\n {2}docs\/pay-spec\.md/);
  assert.match(run("specs", "--mark", "docs/pay-spec.md").stdout, /✓ docs\/pay-spec\.md/);
  assert.equal(readFileSync(join(r.root, "docs/pay-spec.md"), "utf8"), "---\nhunch: spec\n---\n\n# Pay\n\nsrc/pay.ts\n");
  assert.deepEqual(JSON.parse(run("specs", "--json").stdout), { specs: [{ doc: "docs/pay-spec.md", files: 1, written: new Date().toISOString().slice(0, 10), codeChangedSince: 0 }], likely: ["docs/broken-spec.md"] });
  const bad = run("specs", "--mark", "docs/broken-spec.md", "docs/none.md");
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /broken-spec\.md: its front matter can't be read[^]*none\.md: no markdown document/);
  assert.ok(!existsSync(join(r.root, "docs/none.md")));
  const gone = run("spec-sync", "check");
  assert.equal(gone.status, 1);
  assert.match(gone.stderr, /removed in 2\.3\.0: .*hunch specs --mark/);
});

test("a pull request hears of a document its own replacement left behind, and of no older one", (t) => {
  const r = repo(t);
  r.put("docs/board.md", `# Board\n\nTabs show the month (${OLD}).\n`);
  r.store.json.put("decisions", month); r.store.json.put("decisions", strip);
  r.commit("start");
  const all = r.store.json.loadAll("decisions");
  assert.deepEqual(docsLeftBehind(all, r.root, ["docs/board.md"]), []);
  const [found, ...more] = docsLeftBehind(all, r.root, [`.hunch/decisions/${OLD}.json`]);
  assert.equal(more.length, 0);
  assert.equal(found!.id, "docs/board.md");
});

test("a spec follows a file that was renamed, twice even, and drift names the old path", (t) => {
  const r = repo(t);
  const body = Array.from({ length: 12 }, (_, i) => `export const a${i} = ${i};\n`).join("");
  const move = (from: string, to: string) => { rmSync(join(r.root, from)); r.put(to, body); r.commit(`${from} moved`); };
  r.put("src/pay.ts", body); r.put("src/other.ts", "export {};\n"); r.put("src/dead.ts", "let x;\n");
  r.put("docs/pay.md", "---\nhunch: spec\n---\n# Pay\n\n`src/pay.ts` rounds up.\n\n`pay.ts` never sleeps. `dead.ts` and `Never.ts` do.\n");
  r.commit("start");
  assert.deepEqual([...specsByFile(r.root, { again: true }).keys()].sort(), ["src/dead.ts", "src/pay.ts"]);
  rmSync(join(r.root, "src/dead.ts"));
  move("src/pay.ts", "src/payment.ts"); move("src/payment.ts", "src/pay/rounding.ts");
  for (let i = 0; i < 2; i++) assert.deepEqual([...specsByFile(r.root, { again: true })].map(([f, all]) => [f, all[0]!.was]), [["src/pay/rounding.ts", "src/pay.ts"]], "the second time without asking git");
  const [line] = [...linesForFiles(["src/pay/rounding.ts"], [], { decisions: [], bugs: [], specs: specsByFile(r.root) }).values()];
  assert.match(line!, /rounds up\. \(docs\/pay\.md:6, where it is still called src\/pay\.ts\)$/);
  const found = computeDrift(r.store, r.root).findings.filter((f) => f.kind === "spec-file-moved");
  assert.deepEqual(found.map((f) => `${f.id} ${f.detail}`), ["docs/pay.md line 6: src/pay.ts is now src/pay/rounding.ts"]);
  r.put("docs/pay.md", "---\nhunch: spec\n---\n# Pay\n\n`src/pay/rounding.ts` rounds up.\n");
  assert.equal(computeDrift(r.store, r.root).findings.filter((f) => f.kind === "spec-file-moved").length, 0);
});

test("documents that read like specs are offered once, and later only a new one of your own", (t) => {
  const r = repo(t);
  r.put("docs/pay-spec.md", "# Pay\n"); r.commit("start");
  const start = (): string => { specsByFile(r.root, { again: true }); return offerSpecs(r.root); };
  assert.equal(offerSpecs(r.root), "", "nothing read yet");
  assert.match(start(), /read like specs: docs\/pay-spec\.md\. .*Don't mark any without a yes/);
  assert.equal(start(), "", "once");
  r.put("docs/ship-spec.md", "# Ship\n");
  assert.match(start(), /read like specs: docs\/ship-spec\.md\./);
  assert.equal(start(), "");
  r.put("docs/tax-spec.md", "# Tax\n"); r.commit("a colleague's");
  execFileSync("git", ["config", "user.email", "me@example.test"], { cwd: r.root });
  assert.equal(start(), "", "its author was asked");
});

test("where a team already marks its specs, a new clone is not asked about the others", (t) => {
  const r = repo(t);
  r.put("docs/a-spec.md", "---\nhunch: spec\n---\n# A\n"); r.put("docs/b-spec.md", "# B\n"); r.commit("start");
  specsByFile(r.root, { again: true });
  assert.equal(offerSpecs(r.root), "");
});

test("the session start of every assistant reads the specs, and asks after them in a new session only", (t) => {
  const r = repo(t);
  r.put("docs/pay-spec.md", "# Pay\n"); r.commit("start");
  const start = (provider: string, source: string) => spawnSync(process.execPath, hunchCliArgs("hook", "--provider", provider), { cwd: r.root, encoding: "utf8", input: JSON.stringify({ hook_event_name: "SessionStart", source, session_id: `s-${provider}-${source}`, cwd: r.root }) }).stdout;
  assert.doesNotMatch(start("claude", "resume"), /read like specs/);
  assert.match(start("claude", "startup"), /read like specs: docs\/pay-spec\.md/);
  assert.doesNotMatch(start("codex", "startup"), /read like specs/, "one clone, one question");
  cleanupDir(join(r.root, ".hunch-cache"));
  assert.match(start("codex", "startup"), /read like specs: docs\/pay-spec\.md/);
});

test("short everyday sentences are found from their commit, and a line on something else is not", () => {
  const pairs: [string, string, string, string][] = [
    ["Cart kept for a day", "A cart is kept for a day", "A cart is kept for a week", "A cart is kept for a day."],
    ["Sessions expire after 15 minutes", "A session token expires after 15 minutes", "A session token expires after 60 minutes", "Session tokens from `src/a.js` expire after 15 minutes."],
    ["Backups are kept for 24 hours", "Backups are kept for 24 hours", "Backups are kept for 7 days", "- We keep every backup for 24 hours, then delete it. Backups are kept for 24 hours."],
    ["Amounts are stored in cents", "Amounts are integers in cents", "Amounts are decimals in euros", "All amounts are integers, in cents."],
  ];
  for (const others of [0, 6]) for (const [title, was, now, line] of pairs) {
    const same = `The ${title.split(" ")[0]!.toLowerCase()} page has a help text.`;
    const docs = [{ rel: "docs/spec.md", text: `# Spec\n\n${same}\n\n${line}\n` }, ...Array.from({ length: others }, (_, i) => ({ rel: `docs/o${i}.md`, text: `# ${i}\n\n${line}\n` }))];
    const old = DEC({ id: OLD, title, decision: was }), next = DEC({ id: NEW, title: now, decision: now });
    assert.deepEqual(stillSaying(docs, old, next, new Map([["docs/spec.md", new Set([same, line])]])).map((p) => [p.rel, p.line]), [["docs/spec.md", 5]], title);
    assert.deepEqual(stillSaying(docs, old, next, new Map([["docs/spec.md", new Set([same])]])), [], "only the subject");
  }
});

test("a line left behind stays in drift and stands marked in what the assistant reads, until it is changed", (t) => {
  const r = repo(t);
  r.put("src/cart.js", "export {};\n");
  r.put("docs/cart.md", "---\nhunch: spec\n---\n# Cart\n\nA cart from `src/cart.js` is kept for a day.\n");
  const commit = r.commit("cart"), now = new Date().toISOString();
  r.store.json.put("decisions", DEC({ id: OLD, title: "Cart kept for a day", decision: "A cart is kept for a day", commit, status: "superseded", superseded_by: NEW, valid_to: now }));
  r.store.json.put("decisions", DEC({ id: NEW, title: "Cart kept for a week", decision: "A cart is kept for a week", supersedes: OLD }));
  const left = () => computeDrift(r.store, r.root).findings.filter((f) => f.kind === "doc-left-behind").map((f) => `${f.id} ${f.detail}`);
  const said = [`docs/cart.md line 6: written for ${OLD}, which was replaced by ${NEW} — "Cart kept for a week"`];
  assert.deepEqual(left(), said);
  assert.deepEqual(left(), said, "also from what was kept");
  const specs = specsByFile(r.root, { again: true, decisions: r.store.json.loadAll("decisions") });
  assert.match([...linesForFiles(["src/cart.js"], [], { decisions: [], bugs: [], specs }).values()][0]!, new RegExp(`\\(docs/cart\\.md:6, written for ${OLD}, which was replaced by ${NEW}\\)$`));
  r.put("docs/cart.md", "---\nhunch: spec\n---\n# Cart\n\nA cart from `src/cart.js` is kept for a week.\n");
  assert.deepEqual(left(), []);
  r.store.json.put("decisions", { ...r.store.json.get("decisions", OLD)!, valid_to: "2026-01-02T00:00:00Z" });
  r.put("docs/cart.md", "A cart from `src/cart.js` is kept for a day.\n");
  assert.deepEqual(left(), [], "not for ever");
});

test("a document that follows a withdrawn decision is drift, and removing the decision names its lines", (t) => {
  const r = repo(t);
  r.put("docs/pinned.md", `# Cart\n\n<!-- hunch:topic cart-life ${OLD} -->\nWe keep a cart for 24 hours.\n\nSee also ${OLD}.\n\n${OLD} was dropped.\n`);
  r.store.json.put("decisions", DEC({ id: OLD, title: "Cart kept for a day", decision: "A cart is kept for a day", topic: "cart-life" }));
  r.commit("start");
  const found = () => computeDrift(r.store, r.root).findings.filter((f) => f.kind.startsWith("doc-")).map((f) => `${f.kind} ${f.detail}`);
  assert.deepEqual(found(), []);
  const out = spawnSync(process.execPath, hunchCliArgs("remove", OLD), { cwd: r.root, encoding: "utf8" });
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /Written for the withdrawn decision:\n- docs\/pinned\.md:\d/);
  assert.deepEqual(found(), [
    `doc-names-withdrawn line 6: follows ${OLD}, which was withdrawn, and nothing replaces it`,
    `doc-names-withdrawn line 3: pinned to ${OLD} (topic "cart-life"), which was withdrawn, and nothing replaces it`,
  ]);
  r.store.json.put("decisions", DEC({ id: NEW, title: "Cart kept for a week", topic: "cart-life" }));
  assert.ok(found().every((f) => !f.startsWith("doc-names-withdrawn line 3")), "a new decision on the topic is what to follow");
});

test("Git says which documents there are: any folder name and depth, .mdx, and nobody else's", (t) => {
  const r = repo(t);
  const spec = "---\nhunch: spec\n---\n# S\n\n`src/a.js` is quick.\n";
  r.put("src/a.js", "export {};\n"); r.put(".gitignore", "private/\n");
  for (const f of ["site/one.md", "vscode-extension/two.md", "docs/a/b/c/d/e/three.md", "docs/four.mdx", "docs/vendor/five.md", "vendor/lib/lib-spec.md", "node_modules/x/spec.md", "private/six.md", ".github/seven.md"]) r.put(f, spec);
  execFileSync("git", ["add", "-f", "--", ".gitignore", "src", "site", "vendor", ".github", "docs/four.mdx"], { cwd: r.root });
  const listed = [".claude/skills/x/SKILL.md", "docs/a/b/c/d/e/three.md", "docs/four.mdx", "docs/vendor/five.md", "site/one.md", "vscode-extension/two.md"];
  r.put(listed[0]!, spec); r.put(".git/info/exclude", ".claude/\n");
  assert.deepEqual(markdownDocs(r.root).map((d) => d.rel), listed);
  cleanupDir(join(r.root, ".git"));
  assert.deepEqual(markdownDocs(r.root).map((d) => d.rel), [listed[0], ...listed.slice(1, 4), "private/six.md", ...listed.slice(4)], "outside Git it looks for itself");
});

test("marking says when a document stays silent, and why one isn't read", (t) => {
  const r = repo(t);
  r.put("docs/draft-spec.md", "---\nstatus: draft\n---\n# Pay\n"); r.put("vendor/lib/spec.md", "# S\n"); r.put("docs/a.txt", "x"); r.put(".gitignore", "own.md\n"); r.put("own.md", "# O\n");
  r.commit("start");
  const run = (...a: string[]) => spawnSync(process.execPath, hunchCliArgs("specs", ...a), { cwd: r.root, encoding: "utf8" });
  const out = run("--mark", "docs/draft-spec.md", "vendor/lib/spec.md", "docs/a.txt", "own.md");
  assert.match(out.stdout, /✓ docs\/draft-spec\.md, but it says "status: draft", so it stays silent until that line changes/);
  assert.match(out.stderr, /vendor\/lib\/spec\.md: Hunch doesn't read it: it is somebody else's or generated\n.*a\.txt: only \.md and \.mdx files can be specs\n.*own\.md: Git ignores it/);
  assert.equal(out.status, 1);
  assert.match(run().stdout, /Marked, but silent because of their own status:\n {2}docs\/draft-spec\.md {2}\(status: draft\)/);
});

test("three specs name one file: the newest two are shown, and the third is named", (t) => {
  const r = repo(t), git = (at: string, rel: string): void => {
    execFileSync("git", ["add", "-A"], { cwd: r.root });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-qm", rel, "--no-verify"], { cwd: r.root, env: { ...process.env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } });
  };
  r.put("src/pay.ts", "export const a = 1;\n");
  const month = (n: number): string => new Date(Date.now() - n * 30 * 86_400_000).toISOString();
  for (const [name, ago] of [["a", 9], ["b", 3], ["c", 1]] as const) { r.put(`docs/${name}.md`, `---\nhunch: spec\n---\n# Pay ${name}\n\nRule ${name} for \`src/pay.ts\`.\n`); git(month(ago), name); }
  const shown = specsByFile(r.root, { again: true }).get("src/pay.ts")!;
  assert.deepEqual(shown.map((p) => p.rel), ["docs/c.md", "docs/b.md"]);
  assert.deepEqual(specsByFile(r.root).get("src/pay.ts"), shown, "a hook reads the same");
  const lines = linesForFiles(["src/pay.ts"], [], { decisions: [], bugs: [], specs: specsByFile(r.root) });
  assert.match([...lines.values()].join("\n"), /\(docs\/b\.md:6; also in docs\/a\.md\)/);
});
