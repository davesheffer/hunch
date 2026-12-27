/** `hunch dna`: the card for whoever is new in the project. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { dnaCard } from "../src/cli/dnaCard.js";
import type { FootprintReport } from "../src/core/footprint.js";
import { hunchPaths } from "../src/core/paths.js";
import type { Decision } from "../src/core/types.js";
import { HunchStore } from "../src/store/hunchStore.js";
import { cleanupDir, tempDir } from "./fixtures.js";
import { mkConstraint, prov } from "./helpers.js";

const size = (id: string, est_tokens: number) => ({ id, est_tokens, chars: est_tokens * 4 });
const FOOTPRINT: FootprintReport = { schema: "hunch.footprint/1", estimate: "chars/4", unmeasured: [],
  surfaces: [size("mcp.tools_list", 3000), size("grounding.block", 200), size("hook.prompt.reminder", 80), size("hook.prompt.task_instruction", 60), size("hook.prompt.task_instruction.compact", 43)] };
const decision = (over: Partial<Decision>): Decision => ({ status: "accepted", context: "", decision: "", consequences: [], alternatives_rejected: [], supersedes: null, superseded_by: null,
  related_files: [], related_components: [], related_bugs: [], commit: null, provenance: prov(), date: "2026-01-02T00:00:00.000Z", ...over } as unknown as Decision);

test("the card tells why, how the team writes, what is missing and what Hunch takes", (t) => {
  const dir = tempDir("hunch-dna-");
  t.after(() => cleanupDir(dir));
  const commit = (title: string, files: readonly string[], who = "Dana <dana@example.com>") => {
    for (const f of files) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), `// ${title}\n`); }
    execFileSync("git", ["add", "-A"], { cwd: dir });
    execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-qm", title, `--author=${who}`], { cwd: dir });
  };
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
  const card = (): string => { const s = new HunchStore(hunchPaths(dir)); try { return dnaCard(s, dir, FOOTPRINT); } finally { s.close(); } };
  const fresh = card();
  assert.match(fresh, /Why +nothing written down yet[\s\S]*How +no recent commits to learn from/);
  assert.doesNotMatch(fresh, /Covered/);

  for (const n of [1, 2, 3]) commit(`cart: step ${n}`, ["src/cart.ts", "src/pay.ts", "src/tax/rate.ts", "src/lonely.ts", "package-lock.json", "test/cart.test.ts"]);
  commit("chore(deps): bump left-pad from 1 to 2", ["src/cart.ts"]);
  commit("Update the lock file", ["src/cart.ts"], "dependabot[bot] <bot@example.com>");
  const store = new HunchStore(hunchPaths(dir));
  store.json.put("decisions", decision({ id: "dec_aaaaaaaaaa", title: "Prices in cents", related_files: ["src/cart.ts"], alternatives_rejected: ["Prices as floats: rounding"] }));
  store.json.put("decisions", decision({ id: "dec_bbbbbbbbbb", title: "Prices as floats", status: "superseded", superseded_by: "dec_aaaaaaaaaa" }));
  store.json.put("constraints", mkConstraint({ id: "con_aaaaaaaaaa", scope: ["src/pay.ts"] }));
  store.json.put("constraints", mkConstraint({ id: "con_bbbbbbbbbb", scope: ["src/tax/"] }));
  store.reindex();
  store.close();
  commit("Remember the prices", [".hunch/note.json"]);

  const text = card();
  assert.match(text, /Why +1 decision, 2 rules, 1 idea turned down\n +· Prices in cents/);
  assert.doesNotMatch(text, /floats/, "a replaced decision is no longer why");
  assert.match(text, /How +the latest commits read like this\n +· cart: step 3\n +· cart: step 2\n +· cart: step 1\n +tests live in files like test\/cart\.test\.ts/);
  assert.match(text, /Covered +3 of the 4 files your team changes most have a reason written down\n +missing: src\/lonely\.ts\n/);
  assert.match(text, /Footprint +about 3\.3k tokens a conversation, and 43 with each further message$/);
});
