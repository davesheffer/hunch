import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { tempDir } from "./helpers.js";
import { buildServerWithRootControl } from "../src/mcp/server.js";
import { IN_ENGLISH_TOO, notEnglish, otherScript, saidRules } from "../src/core/saidRules.js";
import { editRecord } from "../src/core/memoryEdit.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { hunchPaths } from "../src/core/paths.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { closeFirst, isolatedCliEnv, tidyUp } from "./fixtures.js";

const repo = (t: { after: (f: () => void) => void }) => {
  const root = tempDir("hunch-lang-"); tidyUp(t, root);
  spawnSync("git", ["init", "-q"], { cwd: root }); mkdirSync(join(root, ".hunch")); writeFileSync(join(root, ".hunch", "config.json"), '{"auto_commit":false}');
  return root;
};

test("a decision and a rule saved in Hebrew are found by a question in English", async (t) => {
  const root = repo(t);
  const { server } = buildServerWithRootControl(root, { pinned: true, deferStartupSync: true });
  const [ct, st] = InMemoryTransport.createLinkedPair(), client = new Client({ name: "t", version: "1" });
  await Promise.all([server.connect(st), client.connect(ct)]); closeFirst(t, async () => { await client.close(); await server.close(); });
  const call = async (name: string, args: object) => { const r = await client.callTool({ name, arguments: args as Record<string, unknown> }); return String((r.content as { text: string }[])[0]!.text); };
  await call("hunch_record_decision", { decision: { title: "מחירים נשמרים באגורות", decision: "כל מחיר הוא מספר שלם", english: "Prices are stored in whole cents" } });
  await call("hunch_record_decision", { decision: { title: "Dates are ISO strings", decision: "Every date is kept as an ISO string" } });
  await call("hunch_record_correction", { rule: "אסור למחוק לקוחות", english: "Never delete customers", applies_to_all: true });
  assert.match((await call("hunch_query", { query: "how do we store prices" })).split("\n• ")[1]!, /מחירים נשמרים באגורות/);
  assert.match(await call("hunch_query", { query: "deleting customers" }), /אסור למחוק לקוחות/);
  // New words under the same title: the old English line would find the wrong thing.
  await call("hunch_record_decision", { decision: { title: "מחירים נשמרים באגורות", decision: "כל מחיר הוא מחרוזת" } });
  const store = new HunchStore(hunchPaths(root)); closeFirst(t, () => store.close());
  const d = store.json.loadAll("decisions").find((x) => x.title.startsWith("מחירים"))!;
  assert.equal(d.english, undefined);
  const edited = editRecord("decision", { ...d, english: "old" }, { text: "אחר" }, "2026-12-26T00:00:00Z");
  assert.ok(edited.ok && !("english" in JSON.parse(JSON.stringify(edited.record))));
});

test("a rule said in the closing message carries its English line", () => {
  assert.deepEqual(saidRules("בסדר.\nHunch rule: מחירים תמיד באגורות. English: Prices are always in cents. Why: חשבונית נשברה (everywhere)"),
    [{ rule: "מחירים תמיד באגורות.", english: "Prices are always in cents.", rationale: "חשבונית נשברה", applies_to_all: true }]);
});

test("the prompt hook says it once, and only to somebody who writes in another script", (t) => {
  for (const text of ["Cart in Redis. Cart lives in Redis", "Fix the total", "Corrige el cálculo, señor", "```js\nconst π = 3\n```"]) assert.equal(otherScript(text), false, text);
  for (const text of ["תתקן את הסכום", "أصلح المجموع", "исправь сумму"]) assert.equal(otherScript(text), true, text);
  const root = repo(t), env = isolatedCliEnv({ HUNCH_HOOK_DAEMON: "0" });
  const say = (prompt: string, session_id: string, prompt_id: string) => String(spawnSync(process.execPath, hunchCliArgs("hook"), { cwd: root, encoding: "utf8", env, input: JSON.stringify({ hook_event_name: "UserPromptSubmit", cwd: root, session_id, prompt_id, prompt }) }).stdout);
  const [a, b] = [randomUUID(), randomUUID()]; // what a session heard is remembered on the machine
  const line = JSON.stringify(IN_ENGLISH_TOO).slice(1, -1);
  assert.ok(say("תתקן את החישוב של הסכום בעגלה", a, "1").includes(line));
  assert.ok(!say("עכשיו תוסיף גם את המע״מ לסכום", a, "2").includes(line));
  assert.ok(!say("Fix how the cart adds up its total", b, "1").includes(line));
});

test("a language in Latin letters is told from English; a doubtful text counts as English", () => {
  for (const text of ["Nummeriere die Rechnungen pro Jahr", "Corrige el cálculo, señor", "Ajoute la TVA dans le panier", "Bitte update die Preise", "Voeg een knop toe voor de korting", "Adiciona um botão para o desconto", "תתקן את הסכום"]) assert.equal(notEnglish(text), true, text);
  for (const text of ["Fix the total", "Number the invoices per year", "Refactor die roll component", "Expire coupons at checkout", "Change the label to 'Bitte warten Sie auf die Antwort'", "Rename `el` and `les` in src/de/un.ts", "Café menu page", "go on", "Upgrade dependencies", "La Marzocco import", "Keep amounts in cents in reports", "We keep every refund in cents. We keep every fee in cents.", "Do we log in?"]) assert.equal(notEnglish(text), false, text);
  for (const text of ["Fix the total", "Number the invoices per year", "Refactor die roll component", "Expire coupons at checkout", "Change the label to 'Bitte warten Sie auf die Antwort'", "Rename `el` and `les` in src/de/un.ts", "Café menu page", "go on", "Upgrade dependencies", "La Marzocco import", "Tax table lives per country. Tax table lives per country"]) assert.equal(notEnglish(text), false, text);
});
