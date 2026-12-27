// Bringing back what a project decided against: what counts, in every language, and what doesn't.
import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { DecisionSchema, type Decision } from "../src/core/types.js";
import { comebackLine, comebacksOf, decidedBy, type FileEdit } from "../src/core/comeback.js";
import { armTripwires, givenTripwires, keptTripwires, tripwireWords, tripwiresOf, uncheckable, watchLines, watchNote } from "../src/core/tripwires.js";
import { mapAdrCorpus } from "../src/extractors/adrImport.js";
import { commandBrings, commandHits } from "../src/core/shellComeback.js";
import { signoffBrief, signoffQueue, resolveVerdict, questionHash } from "../src/core/signoff.js";
import { tempStore } from "./helpers.js";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dec = (rejected: string | string[], over: Partial<Decision> = {}): Decision => DecisionSchema.parse({
  id: "dec_1", title: "The way we do it", decision: "Our way.", status: "accepted", date: "2026-02-03T00:00:00Z", related_files: ["src/app/main.ts"],
  alternatives_rejected: [rejected].flat(), provenance: { source: "agent_recorded", confidence: 0.75, evidence: [] }, ...over,
});
const added = (file: string, after: string, before: string | null = null): FileEdit => ({ file, before, after });
const back = (d: Decision, ...edits: FileEdit[]): string[] => comebacksOf(d, edits).flatMap((c) => c.evidence);

test("a rejected package is noticed in the code and the manifests of every language, anywhere in the repository", () => {
  const cases: Array<[string, string, string]> = [
    ["Redux: too much boilerplate", "web/store.ts", 'import { configureStore } from "@reduxjs/toolkit";\n'],
    ["Redux: too much boilerplate", "package.json", '{\n  "dependencies": {\n    "react-redux": "^9.0.0"\n  }\n}\n'],
    ["Django: we only need a small API", "svc/urls.py", "from django.urls import path\n"],
    ["Celery", "requirements.txt", "celery[redis]==5.3\n"],
    ["Celery", "requirements/prod.txt", "celery==5.3\n"],
    ["OpenSSL", "CMakeLists.txt", "find_package(OpenSSL REQUIRED)\n"],
    ["Poetry, we standardised on uv", "pyproject.toml", '[build-system]\nbuild-backend = "poetry.core.masonry.api"\n'],
    ["gorm: hides the queries", "db/db.go", 'package db\n\nimport (\n\t"gorm.io/gorm"\n)\n'],
    ["Hibernate", "app/src/A.java", "package a;\nimport org.hibernate.Session;\n"],
    ["RabbitMQ", "pom.xml", "<dependency>\n<groupId>com.rabbitmq</groupId>\n<artifactId>amqp-client</artifactId>\n</dependency>\n"],
    ["Entity Framework", "Api/Api.csproj", '<PackageReference Include="Microsoft.EntityFrameworkCore" Version="8.0.0" />\n'],
    ["Sidekiq", "Gemfile", 'gem "sidekiq"\n'],
    ["Diesel", "src/db.rs", "use diesel::prelude::*;\n"],
    ["Doctrine ORM, too heavy", "src/Repo.php", "<?php\nuse Doctrine\\ORM\\EntityManager;\n"],
    ["Redis", "docker-compose.yml", "services:\n  cache:\n    image: redis:7\n"],
    ["Alpine images", "Dockerfile", "FROM node:22-alpine\n"],
    ["Jenkins", "Jenkinsfile", "pipeline {}\n"],
    ["SQS", "infra/q.tf", 'resource "aws_sqs_queue" "q" {}\n'],
    ["Helm charts", "scripts/deploy.sh", "helm upgrade --install api ./chart\n"],
    ["להשתמש ב-dayjs, עוד ספרייה לתאריכים", "src/d.ts", 'import dayjs from "dayjs";\n'],
  ];
  for (const [rejected, file, text] of cases) assert.ok(back(dec(rejected), added(file, text)).length, `${rejected} in ${file}`);
});

test("a way of writing is noticed in the area the decision is about, and only there", () => {
  const d = dec("Store sessions in localStorage (XSS risk)");
  const line = 'export const save = (s: string) => localStorage.setItem("s", s);\n';
  assert.ok(back(d, added("src/app/session.ts", line)).length);
  assert.deepEqual(back(d, added("tools/dev.ts", line)), []);
  assert.deepEqual(tripwiresOf(dec("Store sessions in localStorage", { related_files: [] })), [], "nobody said where, so there is nothing to check");
});

test("words are not use: comments, texts, documents, paths, lock files, removals and what was there before stay silent", () => {
  const d = dec(["Redux", "moment", "Store sessions in localStorage", "Kafka"]);
  const quiet: FileEdit[] = [
    added("src/app/a.ts", "// redux and moment were turned down, so was localStorage.setItem\nexport const a = 1;\n"),
    added("src/app/b.ts", 'export const text = "import x from \\"redux\\"";\nexport const wait = "one moment";\n'),
    added("src/app/c.ts", "export function now(moment: number) { return moment; }\n"),
    added("README.md", 'Use `import moment from "moment"`\n'),
    added("package-lock.json", '{ "packages": { "node_modules/redux": {} } }\n'),
    added("src/redux/kafka.ts", "export const topic = 1;\n"),
    added("docker-compose.yml", "services:\n  web:\n    image: nginx:1\n    # image: kafka:3\n    environment:\n      TOPIC: kafka\n"),
    added("src/app/d.ts", "export const a = 1;\n", 'import moment from "moment";\nexport const a = 1;\n'),
    added("src/app/e.ts", 'import moment from "moment";\nexport const b = moment();\n', 'import moment from "moment";\n'),
  ];
  for (const e of quiet) assert.deepEqual(back(d, e), [], e.file);
  assert.deepEqual(back(d, added("src/app/new.ts", 'import moment from "moment";\n'), { file: "src/app/old.ts", before: 'import moment from "moment";\n', after: "" }), [], "moved to another file");
});

test("what was chosen, or named after 'instead of', is never forbidden", () => {
  const zod = added("src/app/v.ts", 'import { z } from "zod";\n');
  assert.deepEqual(back(dec("Hand-written validators instead of zod"), zod), []);
  assert.deepEqual(back(dec("Joi or zod by hand", { title: "Validate with zod" }), zod), []);
  assert.deepEqual(back(dec("Upgrade zod to v4 now"), zod), []);
  assert.deepEqual(back(dec("Our own wrapper around zod"), zod), []);
  assert.deepEqual(back(dec("Removing zod"), zod), []);
  assert.ok(back(dec("Replacing zod with joi"), added("src/app/v.ts", 'import Joi from "joi";\n')).length);
});

test("when Hunch can't tell, it says so and stays silent", () => {
  const d = dec(["Microservices", "Leave it as it is", "axios"]);
  assert.deepEqual(uncheckable(d), ["Microservices", "Leave it as it is"]);
  assert.match(watchLines(d).join("\n"), /"Microservices": can't be checked automatically/);
  assert.match(watchNote(d), /Hunch warns when a change brings back "axios" \(the package axios.*\)\. Can't be checked automatically: "Microservices", "Leave it as it is"/);
  assert.equal(watchNote(dec([])), "");
});

test("a draft follows the words: another alternative, another check, and nothing is stored", () => {
  const before = dec("moment"), after = { ...before, alternatives_rejected: ["luxon"] };
  const line = added("src/app/t.ts", 'import moment from "moment";\n');
  assert.ok(back(before, line).length);
  assert.deepEqual(back(after, line), []);
  // An older version stored its draft. It is read again from the words; a signed one keeps its meaning.
  const old = { alternative: "moment", scope: ["src/**"], forbids: { deps: ["moment"], symbols: [], patterns: [] }, provenance: { source: "llm_draft", confidence: 0.5, evidence: [] } };
  assert.deepEqual(back(dec("luxon", { rejected_tripwires: [old] }), line), []);
  const signed = { ...old, provenance: { ...old.provenance, source: "llm_draft+human_confirmed" } };
  assert.ok(back(dec("luxon", { rejected_tripwires: [signed] }), line).length);
  assert.deepEqual(back(dec("luxon", { rejected_tripwires: [signed] }), added("tools/t.ts", 'import moment from "moment";\n')), [], "a signed one stays in its own area");
});

test("the assistant can say what would bring it back; mistakes are named, never stored", () => {
  const d = dec(["A date library", "Sessions in the browser", "Default exports", "Something else", "Our way with zod"], { title: "Validate with zod" });
  const { tripwires, problems } = givenTripwires(["npm:moment npm:moment-timezone", "symbol:sessionStorage in src/auth", "pattern:^export default in src/ui", "npm:* symbol:return pattern:( moment", "npm:zod"], d);
  assert.deepEqual(tripwires.map((t) => [t.scope, t.forbids]), [
    [[], { deps: ["npm:moment", "npm:moment-timezone"], symbols: [], patterns: [] }],
    [["src/auth/**"], { deps: [], symbols: ["sessionStorage"], patterns: [] }],
    [["src/ui/**"], { deps: [], symbols: [], patterns: ["^export default"] }],
  ]);
  assert.equal(problems.length, 4);
  assert.match(problems.join("\n"), /not a valid pattern[\s\S]*nearly anything[\s\S]*too common[\s\S]*what the decision chose/);
  const full = { ...d, rejected_tripwires: tripwires };
  assert.ok(back(full, added("tools/a.js", 'const m = require("moment-timezone");\n')).length);
  assert.ok(back(full, added("src/auth/a.ts", "sessionStorage.setItem(k, v);\n")).length);
  assert.deepEqual(back(full, added("src/pay/a.ts", "sessionStorage.setItem(k, v);\n")), []);
  // Written again without the field, it stays while its option does.
  assert.equal(keptTripwires(full, [], ["A date library"]).length, 1);
});

test("the ADR import never calls the chosen option rejected", () => {
  const adr = (options: string[], outcome: string, heading = "Considered Options"): string[] => {
    const text = `# Pick a runner\n\n* Status: accepted\n\n## Context\n\nx\n\n## ${heading}\n\n${options.map((o) => `* ${o}`).join("\n")}\n\n## Decision Outcome\n\n${outcome}\n`;
    return mapAdrCorpus([{ relPath: "docs/adr/0001-runner.md", text, sourceDate: "2026-01-01" } as never]).decisions[0]!.alternatives_rejected;
  };
  assert.deepEqual(adr(["Vitest", "Jest"], "Chosen option: Vitest."), ["Jest"]);
  assert.deepEqual(adr(["[Vitest](https://vitest.dev)", "Jest"], 'Chosen option: "[Vitest](https://vitest.dev)", because fast.'), ["Jest"]);
  assert.deepEqual(adr(["Option 1: Vitest", "Option 2: Jest"], "Chosen option: Option 1, because fast."), ["Option 2: Jest"]);
  assert.deepEqual(adr(["Vitest", "Vitest and Jest"], "Chosen option: **Vitest**, because fast."), ["Vitest and Jest"]);
  assert.deepEqual(adr(["Vitest", "Jest"], "We go with Vitest because it is fast."), ["Jest"]);
  assert.deepEqual(adr(["Jest", "Mocha"], "Vitest it is.", "Alternatives Considered"), ["Jest", "Mocha"]);
  assert.deepEqual(adr(["Vitest", "Jest"], "The team decided."), [], "unknown choice: nothing is called rejected");
});

test("an imported decision reaches the code, not only its own folder", () => {
  const d = mapAdrCorpus([{ relPath: "docs/adr/0001-runner.md", sourceDate: "2026-01-01", text: "# Pick a runner\n\n* Status: accepted\n\n## Considered Options\n\n* Vitest\n* Jest\n\n## Decision Outcome\n\nChosen option: Vitest.\n" } as never]).decisions[0]!;
  assert.ok(back(d, added("test/a.test.ts", 'import { jest } from "@jest/globals";\n')).length);
});

test("the report names the files that hold it, not any file of the change", () => {
  const { store, cleanup } = tempStore();
  try {
    store.json.put("decisions", dec("moment"));
    const diff = (f: string, l: string): string => `diff --git a/${f} b/${f}\n--- a/${f}\n+++ b/${f}\n@@ -0,0 +1 @@\n+${l}\n`;
    const report = store.buildCheckReport(["src/app/a.ts", "src/app/z.ts"], diff("src/app/a.ts", "export const a = 1;") + diff("src/app/z.ts", 'import moment from "moment";'), {});
    assert.deepEqual(report.vetoes[0]!.evidence, ["moment", "src/app/z.ts"]);
    assert.equal(report.vetoes[0]!.blocking, false);
  } finally { cleanup(); }
});

test("the message makes sense without knowing Hunch, and says how to go on", () => {
  const d = dec("moment: too big", { decision: "date-fns" });
  const [hit] = comebacksOf(d, [added("src/app/t.ts", 'import moment from "moment";\n')]);
  const line = comebackLine({ decision: d.id, alternative: hit!.tripwire.alternative, chosen: d.decision, evidence: hit!.evidence, files: hit!.files, by: decidedBy(d) });
  assert.equal(line, 'This project decided against "moment: too big", and this change to src/app/t.ts brings it back (moment). Chosen instead: date-fns [dec_1, written down by an assistant, not confirmed by a person, 2026-02-03]. Keep to that choice. If bringing it back is on purpose, ask the user first, then record a new decision that supersedes dec_1.');
  assert.doesNotMatch(line, /veto|tripwire|invariant/i);
});

test("signing shows what would be blocked; a plain apply arms nothing", () => {
  const item = signoffQueue({ constraints: [], decisions: [dec(["moment", "Microservices"])] })[0]!;
  const brief = signoffBrief(item, null);
  assert.match(brief, /Hunch notices: "moment": the package moment.*anywhere in the repository \| "Microservices": can't be checked automatically/);
  assert.match(brief, /To block these: say "apply as blocking"/);
  const now = "2026-12-01T00:00:00Z", hash = questionHash(item);
  const plain = resolveVerdict(item, { verdict: "apply" }, null, now), blocking = resolveVerdict(item, { verdict: "apply", severity: "blocking" }, null, now);
  assert.ok(plain.ok && blocking.ok);
  assert.deepEqual((plain.value.record as Decision).rejected_tripwires, []);
  const armed = (blocking.value.record as Decision).rejected_tripwires;
  assert.deepEqual(armed.map((t) => [t.alternative, t.provenance.source]), [["moment", "llm_draft+human_confirmed"]]);
  assert.deepEqual(armed[0]!.forbids, tripwiresOf(item.record as Decision)[0]!.forbids, "exactly what was shown");
  assert.equal(questionHash(item), hash);
  const blind = signoffQueue({ constraints: [], decisions: [dec("Microservices")] })[0]!;
  assert.match(signoffBrief(blind, null), /Hunch notices: nothing/);
  assert.equal(resolveVerdict(blind, { verdict: "apply", severity: "blocking" }, null, now).ok, false);
});

test("a signed one blocks, a draft of the same words only warns", () => {
  const { store, cleanup } = tempStore();
  try {
    const line = ['import moment from "moment";'];
    store.json.put("decisions", dec("moment"));
    assert.equal(store.vetoForFileEdit("lib/x.ts", line)[0]!.blocks, false);
    store.json.put("decisions", armTripwires(dec("moment"), "2026-12-01T00:00:00Z"));
    assert.equal(store.vetoForFileEdit("lib/x.ts", line)[0]!.blocks, true);
  } finally { cleanup(); }
});

test("a shell command that installs or writes it is seen before it runs", (t) => {
  const root = mkdtempSync(join(tmpdir(), "hunch-comeback-"));
  t.after(() => cleanupDir(root));
  writeFileSync(join(root, "package.json"), '{ "dependencies": { "axios": "1" } }\n');
  const { store, cleanup } = tempStore();
  try {
    store.json.put("decisions", dec(["moment", "axios", "Redis"]));
    const said = (command: string): string[] => { const b = commandBrings(root, root, command); return b ? commandHits(store, b).map((h) => h.alternative) : []; };
    assert.deepEqual(said("cd web && npm install --save moment@2"), ["moment"]);
    assert.deepEqual(said("docker run -d redis:7"), ["Redis"]);
    assert.deepEqual(said("cat > src/t.ts <<'EOF'\nimport moment from \"moment\";\nEOF\n"), ["moment"]);
    assert.deepEqual(said("npm install axios"), [], "it is installed already");
    for (const quiet of ["git log --grep moment", "npm uninstall moment", "npm test", "echo 'moment please'", "grep -r redis src", "cat > notes.md <<EOF\nnpm install moment\nEOF"]) assert.deepEqual(said(quiet), [], quiet);
  } finally { cleanup(); }
});

const edit = (file: string, before: string | null, after: string): FileEdit[] => [{ file, before, after }];
const withPattern = (over: Partial<Decision>, comeback: string): Decision => { const d = dec("md5() for passwords", { title: "Passwords are hashed with bcrypt", related_files: ["src/Auth/Passwords.php"], ...over }); return { ...d, rejected_tripwires: givenTripwires([comeback], d).tripwires }; };

test("a way of writing is rejected in the whole project, unless the decision speaks of one folder", () => {
  const php = (f: string) => edit(f, null, "<?php\n$h = md5($plain);\n");
  assert.equal(comebacksOf(withPattern({}, "pattern:\\bmd5\\s*\\( in src/Auth"), php("src/Import/MemberImporter.php")).length, 1);
  assert.equal(comebacksOf(withPattern({ title: "Auth code hashes with bcrypt" }, "pattern:\\bmd5\\s*\\( in src/Auth"), php("src/Import/MemberImporter.php")).length, 0);
  assert.equal(comebacksOf(withPattern({}, "pattern:\\bmd5\\s*\\( in lib/legacy"), php("src/Import/MemberImporter.php")).length, 0, "a folder the assistant chose itself stays");
});

test("choosing one of a kind does not excuse the others", () => {
  const go = (m: string) => edit("telemetry/w.go", null, `package t\nimport "${m}"\n`);
  const nats = dec(["Kafka", "RabbitMQ"], { title: "NATS as our message broker", decision: "We chose NATS JetStream as the message broker, not Kafka." });
  assert.equal(comebacksOf(nats, go("github.com/segmentio/kafka-go")).length, 1);
  assert.equal(comebacksOf(nats, go("github.com/nats-io/nats.go")).length, 0);
  const d = dec("Doctrine ORM", { title: "Doctrine DBAL, not an ORM", decision: "The DBAL query builder." });
  const dbal = { ...d, rejected_tripwires: givenTripwires(["composer:doctrine/orm"], d).tripwires };
  const needs = (p: string) => edit("composer.json", '{ "require": {} }\n', `{ "require": { "${p}": "^3.2" } }\n`);
  assert.equal(comebacksOf(dbal, needs("doctrine/orm")).length, 1);
  assert.equal(comebacksOf(dbal, needs("doctrine/dbal")).length, 0);
});

test("taking the old thing out, or only talking about it, brings nothing back", () => {
  const given = (rejected: string, line: string): Decision => { const d = dec(rejected, { related_files: ["web/a.ts", "db/1.sql", "ops/a.sh"] }); return { ...d, rejected_tripwires: givenTripwires([line], d).tripwires }; };
  const store = given("tokens in localStorage", "pattern:localStorage.*token in web");
  assert.equal(comebacksOf(store, edit("web/clean.ts", null, 'localStorage.removeItem("token");\n')).length, 0);
  assert.equal(comebacksOf(store, edit("web/login.ts", null, 'localStorage.setItem("token", t);\n')).length, 1);
  const soft = given("soft delete columns", "pattern:deleted_at in db");
  assert.equal(comebacksOf(soft, edit("db/2.sql", null, "alter table invoices drop column deleted_at;\n")).length, 0);
  assert.equal(comebacksOf(soft, edit("db/2.sql", null, "alter table invoices add column deleted_at timestamptz;\n")).length, 1);
  const apply = given("applying by hand", "pattern:kubectl\\s+apply in ops");
  assert.equal(comebacksOf(apply, edit("ops/deploy.sh", null, 'echo "please do not run kubectl apply yourself"\n')).length, 0);
  assert.equal(comebacksOf(apply, edit("ops/deploy.sh", null, "kubectl apply -f k8s\n")).length, 1);
  const mod = (note: string) => edit("go.mod", "module a\n", `module a\nrequire github.com/stretchr/testify v1.9.0${note}\n`);
  assert.equal(comebacksOf(dec("testify"), mod(" // indirect")).length, 0);
  assert.equal(comebacksOf(dec("testify"), mod("")).length, 1);
});

test("a rejected library is noticed when it comes in by a side door", () => {
  const back = (rejected: string, file: string, before: string | null, after: string): string[] => comebacksOf(dec(rejected, { title: "Something else", decision: "We use something else." }), edit(file, before, after)).flatMap((c) => c.evidence);
  const pkg = (d: string) => `{ "dependencies": { ${d} } }\n`;
  // A package made around it, and the image and the setting that bring it.
  assert.deepEqual(back("Hotjar", "package.json", pkg(""), pkg('"react-hotjar": "^6.0.0"')), ["react-hotjar"]);
  assert.equal(back("Newtonsoft.Json", "src/Api.csproj", "<Project></Project>\n", '<Project>\n<PackageReference Include="Microsoft.AspNetCore.Mvc.NewtonsoftJson" Version="8.0.8" />\n</Project>\n').length, 1);
  assert.equal(back("Kafka", "compose.yaml", "services: {}\n", "services:\n  bus:\n    image: confluentinc/cp-kafka:7.6.0\n").length, 1);
  assert.deepEqual(back("delayed_job", "config/application.rb", "module A\nend\n", "module A\n  config.active_job.queue_adapter = :delayed_job\nend\n"), ["switches on delayed_job"]);
  // A command another tool runs.
  assert.equal(back("Prettier", ".lintstagedrc.json", null, '{ "*.ts": ["prettier --write"] }\n').length, 1);
  // Near it, but not it.
  assert.deepEqual(back("Jest", "package.json", pkg(""), pkg('"@testing-library/jest-dom": "^6.0.0"')), []);
  assert.deepEqual(back("Redis", "compose.yaml", "services: {}\n", "services:\n  m:\n    image: oliver006/redis_exporter:v1\n"), []);
  assert.deepEqual(back("lodash", "package.json", pkg(""), pkg('"eslint-plugin-you-dont-need-lodash": "^1.0.0"')), []);
  assert.deepEqual(back("Echo", "deploy.sh", null, "echo done\n"), []);
});

test("a function rejected for one use stays free for the others", () => {
  const money = withPattern({ title: "Money is an integer number of cents", decision: "Every price and refund is in cents.", alternatives_rejected: ["parseFloat on the price"], related_files: ["src/money.ts"] }, "pattern:parseFloat\\( in src");
  assert.equal(comebacksOf(money, edit("src/shipping/weight.ts", null, "export const kg = (s: string) => parseFloat(s);\n")).length, 0);
  assert.equal(comebacksOf(money, edit("src/import/row.ts", null, "export const price = (s: string) => parseFloat(s);\n")).length, 1);
  const env = withPattern({ title: "env() only inside config/", decision: "Everything else calls config().", alternatives_rejected: ["env() in application code"], related_files: ["app/Pay.php"] }, "pattern:\\benv\\( in app");
  assert.equal(comebacksOf(env, edit("config/ledger.php", null, "<?php\nreturn ['b' => env('B')];\n")).length, 0);
  assert.equal(comebacksOf(env, edit("app/Http/Kernel.php", null, "<?php\n$b = env('B');\n")).length, 1);
});

test("a package turned down for one use needs that use near by", () => {
  const redis = 'import Redis from "ioredis";\nexport const r = new Redis();\n';
  for (const said of ["Redis sessions", "Redis for sessions: one more server", "Redis as the session store"]) {
    assert.deepEqual(back(dec(said), added("src/rates.ts", redis)), [], said);
    assert.deepEqual(back(dec(said), added("src/session.ts", redis)), ["ioredis"], said);
    assert.deepEqual(back(dec(said), added("src/redis.ts", redis), added("src/login.ts", 'req.session.user = id;\n')), ["ioredis"], "the client here, the use there");
  }
  const jwt = dec("JWT in localStorage: any script can read it");
  assert.deepEqual(back(jwt, added("src/api.ts", 'import jwt from "jsonwebtoken";\njwt.verify(t, key);\n')), []);
  assert.deepEqual(back(jwt, added("src/app/theme.ts", 'localStorage.setItem("theme", "dark");\n')), []);
  assert.equal(back(jwt, added("src/app/login.ts", 'localStorage.setItem("token", t);\n')).length, 1);
  assert.match(tripwireWords(tripwiresOf(dec("Redis sessions"))[0]!), /where the change has to do with sessions$/);
  // The whole thing turned down, with a use in the reason or a product that is that use.
  assert.deepEqual(back(dec("Redis: sessions got lost"), added("src/rates.ts", redis)), ["ioredis"]);
  assert.equal(back(dec("Hotjar session recording"), added("src/heatmap.ts", 'import h from "@hotjar/browser";\n')).length, 1);
});

/** A decision with what an assistant gave for its one rejected option. */
const given = (over: Partial<Decision>, line: string): Decision => {
  const d = dec(over.alternatives_rejected ?? "x", over), { tripwires, problems } = givenTripwires([line], d);
  assert.deepEqual(problems, [], line);
  return { ...d, rejected_tripwires: tripwires };
};

test("a pattern can be given for several folders, and more than one at a time", () => {
  const over = { alternatives_rejected: ["eval() or new Function() on formulas"], related_files: ["src/formula/run.ts"] };
  const use = added("src/reports/columns.ts", "export const f = new Function('a', body);\n");
  for (const line of ["pattern:\\beval\\(|\\bnew Function\\b in src/formula src/reports/columns.ts", "pattern:\\beval\\( in src/formula pattern:\\bnew Function\\b in src/reports", "pattern:\\bnew Function\\b in src/formula, src/reports"]) {
    const d = given(over, line);
    assert.equal(back(d, use).length, 1, line);
    assert.ok(d.rejected_tripwires[0]!.forbids.patterns.every((p) => !p.includes("src/")), line);
  }
  // Recorded before that was understood.
  const old = given(over, "pattern:\\bnew Function\\b in src/formula");
  old.rejected_tripwires[0]!.forbids.patterns = ["\\bnew Function\\b in src/formula src/reports/columns.ts"];
  assert.equal(back(old, use).length, 1);
  assert.ok(given(over, "pattern:\\bfor x in rows\\b in src").rejected_tripwires[0]!.forbids.patterns[0]!.includes("in rows"), "words of the pattern stay in it");
});

test("what a decision lets be, and what only cleans up or passes by, is no comeback", () => {
  const anyhow = given({ title: "Libraries return typed errors", decision: "Crates under crates/ use thiserror. The binary in cli/ only prints errors, so there anyhow is welcome.", alternatives_rejected: ["anyhow in a library crate"], related_files: ["crates/a/src/lib.rs"] }, "crate:anyhow");
  assert.deepEqual(back(anyhow, added("cli/src/main.rs", "use anyhow::Result;\n")), []);
  assert.equal(back(anyhow, added("crates/a/src/lib.rs", "use anyhow::Result;\n")).length, 1);
  // Where the choice holds is not where the rejected thing may be.
  const named = given({ title: "Named exports only in src/", decision: "Modules under src/ export by name.", alternatives_rejected: ["Default exports in src/"], related_files: ["src/a.ts"] }, "pattern:^export default in src");
  assert.equal(back(named, added("src/Picker.tsx", "export default function Picker() {}\n")).length, 1);
  const root = given({ alternatives_rejected: ["Running a container as root"], related_files: ["Dockerfile"] }, "pattern:^USER\\s+root in Dockerfile");
  assert.deepEqual(back(root, added("Dockerfile", "FROM node:22\nUSER root\nRUN apt-get update\nUSER node\n")), []);
  assert.equal(back(root, added("Dockerfile", "FROM node:22\nUSER node\nUSER root\n")).length, 1);
  const pg = given({ alternatives_rejected: ["Postgres in the cluster"], related_files: ["k8s/a.yaml"] }, "pattern:image:.*postgres in k8s");
  assert.deepEqual(back(pg, added("k8s/vacuum.yaml", "kind: Job\nspec:\n  containers:\n    - image: postgres:17\n      command: [psql, -c, vacuum]\n")), []);
  assert.equal(back(pg, added("k8s/db.yaml", "kind: StatefulSet\nspec:\n  containers:\n    - image: postgres:17\n")).length, 1);
  const drafts = given({ alternatives_rejected: ["localStorage for drafts"], related_files: ["src/drafts/store.ts"] }, "symbol:localStorage in src/drafts");
  assert.deepEqual(back(drafts, added("src/drafts/cleanup.ts", "for (const k of Object.keys(localStorage)) localStorage.removeItem(k);\n")), []);
  assert.equal(back(drafts, added("src/drafts/save.ts", "localStorage.setItem(k, v);\nlocalStorage.removeItem(old);\n")).length, 1);
  const wandb = given({ alternatives_rejected: ["wandb"], related_files: ["conf/a.yaml"] }, "pattern:wandb in conf");
  assert.deepEqual(back(wandb, added(".gitignore", "wandb/\n")), []);
  const sleep = given({ alternatives_rejected: ["time.Sleep in tests outside a synctest bubble"], related_files: ["internal/a.go"] }, "pattern:time\\.Sleep in internal");
  assert.deepEqual(back(sleep, added("internal/a_test.go", "synctest.Run(func() {\n\ttime.Sleep(time.Hour)\n})\n")), []);
  assert.equal(back(sleep, added("internal/a_test.go", "func TestA(t *testing.T) {\n\ttime.Sleep(80)\n}\n")).length, 1, "it speaks of tests, so it is looked for in tests");
});

test("a product of a framework is not the framework, a fork is the same tool, and an annotation belongs to its line", () => {
  const octane = given({ alternatives_rejected: ["Laravel Octane"] }, "composer:laravel/octane");
  assert.deepEqual(back(octane, added("app/Price.php", "<?php\nuse Illuminate\\Support\\Facades\\Schema;\n")), []);
  const json = (more: string): string => `{\n  "require": {\n    "laravel/framework": "^11"${more}\n  }\n}\n`;
  assert.deepEqual(back(octane, added("composer.json", json(',\n    "laravel/octane": "^2"'), json(""))), ["laravel/octane"]);
  const tower = given({ alternatives_rejected: ["Watchtower"] }, "image:containrrr/watchtower");
  assert.equal(back(tower, added("compose.yml", "services:\n  up:\n    image: nickfedor/watchtower:1.8\n")).length, 1);
  const packed = given({ alternatives_rejected: ["The Bitnami image"] }, "image:bitnami/valkey");
  assert.deepEqual(back(packed, added("compose.yml", "services:\n  up:\n    image: valkey/valkey:8\n")), []);
  const field = given({ alternatives_rejected: ["Field injection with @Autowired"], related_files: ["src/A.java"] }, "pattern:@Autowired\\b[^;{(]*\\s\\w+\\s*; in src");
  assert.equal(back(field, added("src/B.java", "class B {\n    @Autowired\n    private Billing billing;\n}\n")).length, 1);
  assert.deepEqual(back(field, added("src/C.java", "class C {\n    @Autowired\n    C(Billing billing) {\n    }\n}\n")), []);
});

test("a library named in full is meant, whatever its family; a namesake in data or in a wide group is not", () => {
  const jose = given({ title: "PyJWT for tokens", decision: "Tokens are signed with PyJWT. One JWT library is enough.", alternatives_rejected: ["python-jose"] }, "pypi:python-jose");
  assert.deepEqual(back(jose, added("requirements.txt", "python-jose[cryptography]==3.3.0\n")), ["python-jose"]);
  assert.deepEqual(back(jose, added("requirements.txt", "pyjwt==2.10.0\n")), []);
  const flux = given({ title: "Blocking code on virtual threads", decision: "We write Spring MVC.", alternatives_rejected: ["Spring WebFlux"] }, "maven:org.springframework:spring-webflux");
  assert.deepEqual(back(flux, added("src/A.java", "import org.springframework.stereotype.Service;\n")), []);
  const toast = given({ alternatives_rejected: ["Toast notifications"], related_files: ["src/ui/a.tsx"] }, "pattern:[Tt]oast in src");
  assert.deepEqual(back(toast, added("src/menu.json", '[{ "name": "French toast" }]\n')), []);
  assert.equal(back(toast, added("src/ui/b.tsx", "showToast('Saved');\n")).length, 1);
});

test("one maker's other library, another use and a brand-new table bring nothing back", () => {
  const ws = given({ title: "coder/websocket for sockets", decision: "Sockets use github.com/coder/websocket.", alternatives_rejected: ["gorilla/websocket"] }, "go:github.com/gorilla/websocket");
  assert.deepEqual(back(ws, added("go.mod", "module x\n\nrequire github.com/gorilla/csrf v1.7.2\n")), []);
  assert.deepEqual(back(ws, added("go.mod", "module x\n\nrequire github.com/gorilla/websocket v1.5.0\n")), ["github.com/gorilla/websocket"]);
  const http = given({ title: "HTTP calls use java.net.http", decision: "No third client library.", alternatives_rejected: ["Apache HttpClient"] }, "maven:org.apache.httpcomponents:httpclient");
  assert.deepEqual(back(http, added("src/A.java", "import org.apache.commons.csv.CSVFormat;\n")), []);
  const live = given({ title: "StateFlow", decision: "ViewModels expose StateFlow.", alternatives_rejected: ["LiveData"] }, "maven:androidx.lifecycle:lifecycle-livedata");
  assert.deepEqual(back(live, added("src/A.kt", "import androidx.lifecycle.ViewModel\n")), []);
  const index = given({ title: "Indexes are built CONCURRENTLY", alternatives_rejected: ["Plain CREATE INDEX on an existing table"], related_files: ["db/1.sql"] }, "pattern:CREATE INDEX (?!CONCURRENTLY)");
  assert.deepEqual(back(index, added("db/2.sql", "CREATE TABLE ratings (id int);\nCREATE INDEX r_idx ON ratings (id);\n")), []);
  assert.equal(back(index, added("db/3.sql", "CREATE INDEX t_idx ON trips (id);\n")).length, 1);
  const retry = given({ title: "Retries go through tenacity", alternatives_rejected: ["hand-written retry loops with time.sleep"], related_files: ["ship/a.py"] }, "pattern:time\\.sleep\\( in ship");
  assert.deepEqual(back(retry, added("ship/n.py", "for group in groups:\n    send(group)\n    time.sleep(1)\n")), []);
  assert.equal(back(retry, added("ship/m.py", "for attempt in range(3):\n    send()\n    time.sleep(1)\n")).length, 1);
});

test("a switched-off check, a generator that is run and an image from Docker Hub are seen", () => {
  const ignore = given({ title: "Type errors get fixed", alternatives_rejected: ["@ts-ignore comments"], related_files: ["src/a.ts"] }, "pattern:@ts-ignore");
  assert.equal(back(ignore, added("src/b.ts", "// @ts-ignore\nrun(1);\n")).length, 1);
  const bindata = given({ title: "Files are embedded", alternatives_rejected: ["go-bindata"] }, "go:github.com/go-bindata/go-bindata");
  assert.deepEqual(back(bindata, added("Makefile", "assets:\n\tgo run github.com/go-bindata/go-bindata/v3/go-bindata -pkg x\n")), ["github.com/go-bindata/go-bindata/v3/go-bindata"]);
  const shell = given({ title: "Argument lists", alternatives_rejected: ["os.system"], related_files: ["app/a.py"] }, "pattern:os\\.system");
  assert.equal(back(shell, added("app/b.py", 'os.system(f"rm -rf {d}")\n')).length, 1);
  const hub = given({ title: "Images come from our own registry", decision: "Images are pulled from registry.acme.example.", alternatives_rejected: ["Pulling images straight from Docker Hub"] });
  assert.equal(back(hub, added("Dockerfile", "FROM node:22-slim\n")).length, 1);
  assert.deepEqual(back(hub, added("Dockerfile", "FROM registry.acme.example/mirror/node:22-slim\n")), []);
  assert.deepEqual(back(hub, added("compose.yaml", "services:\n  web:\n    image: shop-web:local\n")), []);
});

test("one part of a tool is not the tool, and a tool comes back by its address, its file or its first line", () => {
  const streams = given({ title: "The queue is a table", alternatives_rejected: ["Redis streams or another queue server"] }, "composer:symfony/redis-messenger");
  assert.deepEqual(back(streams, added("compose.yaml", "services:\n  cache:\n    image: redis:7\n")), []);
  const guava = given({ title: "Caffeine for caches", alternatives_rejected: ["Guava's CacheBuilder"], related_files: ["src/A.java"] }, "pattern:com\\.google\\.common\\.cache in src");
  assert.deepEqual(back(guava, added("src/B.java", "import com.google.common.collect.Multimaps;\n")), []);
  assert.equal(back(guava, added("src/B.java", "import com.google.common.cache.CacheBuilder;\n")).length, 1);
  const lambda = given({ title: "Jobs run on ECS", alternatives_rejected: ["AWS Lambda functions"] });
  assert.equal(back(lambda, added("infra/a.tf", 'resource "aws_lambda_function" "x" {}\n')).length, 1);

  const maps = given({ title: "Our own Nominatim", alternatives_rejected: ["Mapbox"] });
  assert.deepEqual(back(maps, added("src/geo.py", 'URL = "https://api.mapbox.com/search"\n')), ["calls api.mapbox.com"]);
  assert.deepEqual(back(maps, added("src/geo.py", 'HELP = "https://docs.mapbox.com/help"\n')), []);
  const asdf = given({ title: "mise pins the tools", alternatives_rejected: ["asdf (.tool-versions)"] });
  assert.equal(back(asdf, added(".tool-versions", "nodejs 22.12.0\n")).length, 1);
  const books = given({ title: "No notebooks", alternatives_rejected: ["Jupyter notebooks (.ipynb)"] });
  assert.equal(back(books, added("a/pricing.ipynb", '{"cells": []}\n')).length, 1);
  const deno = given({ title: "Node is the runtime", alternatives_rejected: ["Deno as runtime"] });
  assert.equal(back(deno, added("scripts/prune.ts", "#!/usr/bin/env -S deno run --allow-read\nrun();\n")).length, 1);
  const barrels = given({ title: "No barrel files", alternatives_rejected: ["Barrel files (index.ts)"] });
  assert.deepEqual(back(barrels, added("src/index.ts", "start();\n")), []);
});

test("a build tag, a hook file, Git LFS and an except block on two lines are noticed", () => {
  const tools = given({ title: "Tools are tool lines in go.mod", alternatives_rejected: ["A tools.go file with blank imports"] }, "pattern:^//\\s*(go:build|\\+build)\\s+tools\\b in ./**");
  assert.equal(back(tools, added("tools/tools.go", "//go:build tools\n\npackage tools\n")).length, 1);
  const lfs = given({ title: "Large files live in the bucket", alternatives_rejected: ["Git LFS"] });
  assert.equal(back(lfs, added(".gitattributes", "*.psd filter=lfs diff=lfs merge=lfs -text\n")).length, 1);
  assert.deepEqual(back(lfs, added(".gitattributes", "*.sh text eol=lf\n")), []);
  const hooks = given({ title: "Lefthook runs the hooks", alternatives_rejected: ["The pre-commit framework"] });
  assert.equal(back(hooks, added(".pre-commit-config.yaml", "repos: []\n")).length, 1);
  assert.deepEqual(back(hooks, added("lefthook.yml", "pre-commit:\n  commands: {}\n")), []);
  const quiet = given({ title: "No error is swallowed", alternatives_rejected: ["except Exception that only passes"], related_files: ["app/a.py"] }, "pattern:except\\s+Exception\\s*:\\s*(pass|continue)\\b in app");
  assert.equal(back(quiet, added("app/b.py", "try:\n    run()\nexcept Exception:\n    pass\n")).length, 1);
  assert.deepEqual(back(quiet, added("app/b.py", "try:\n    run()\nexcept Exception:\n    log()\n")), []);
  const poetry = given({ title: "Built by hatchling", alternatives_rejected: ["poetry-core as the build backend"] }, "pypi:poetry-core");
  assert.equal(back(poetry, added("pyproject.toml", '[build-system]\nrequires = ["poetry-core"]\nbuild-backend = "poetry.core.masonry.api"\n')).length, 1);
  const csv = given({ title: "Supplier CSV goes through csv-parse", alternatives_rejected: ["Splitting rows by hand"], related_files: ["src/import/a.ts"] }, "pattern:\\.split\\(\\s*',' in src/import");
  assert.equal(back(csv, added("src/import/b.ts", "const c = row.split(',');\n")).length, 1);
  assert.deepEqual(back(csv, added("src/http/b.ts", "const c = raw.split(',');\n")), []);
});

test("a rejected image tag is noticed when the decision names the image it chose", () => {
  const python = given({ title: "Python base image", decision: "Use python:3.12-slim", alternatives_rejected: ["Alpine: wheels don't build on musl"] });
  assert.deepEqual(back(python, added("Dockerfile", "FROM python:3.12-alpine\n", "FROM python:3.12-slim\n")), ["image python:3.12-alpine"]);
  assert.deepEqual(back(python, added("Dockerfile", "FROM python:3.13-slim\n", "FROM python:3.12-slim\n")), []);
  const debian = given({ title: "Images are based on node debian slim", alternatives_rejected: ["Alpine"] });
  assert.equal(back(debian, added("Dockerfile", "FROM node:22-alpine\n")).length, 1);
  assert.deepEqual(back(debian, added("Dockerfile", "FROM node:22-slim\n")), []);
  const exact = given({ title: "Node image", decision: "Use node:22-slim", alternatives_rejected: ["node:22-alpine: musl broke our native modules"] });
  assert.equal(back(exact, added("Dockerfile", "FROM node:22-alpine\n", "FROM node:22-slim\n")).length, 1);
  assert.deepEqual(back(exact, added("Dockerfile", "FROM node:24-slim\n", "FROM node:22-slim\n")), []);
  const newer = given({ title: "Node image", decision: "Use node:22-alpine", alternatives_rejected: ["node:18-alpine: end of life"] });
  assert.equal(back(newer, added("Dockerfile", "FROM node:18-alpine\n")).length, 1);
  assert.deepEqual(back(newer, added("Dockerfile", "FROM node:22-alpine\n")), []);
  const partly = given({ title: "Images", decision: "Use alpine for the builder and debian for the rest", alternatives_rejected: ["Alpine for the app: musl"] });
  assert.deepEqual(back(partly, added("Dockerfile", "FROM node:22-alpine AS build\n")), []);
  const builtin = given({ title: "File access", decision: "Use fs-extra", alternatives_rejected: ["node:fs directly"] });
  assert.deepEqual(back(builtin, added("Dockerfile", "FROM node:22-alpine\n")), []);
});

test("a rejected library is noticed in every form of a Gradle version catalog", () => {
  const koin = given({ title: "Dependency injection", decision: "Use Koin", alternatives_rejected: ["Hilt: slow builds"], related_files: ["app/build.gradle.kts"] });
  const catalog = "gradle/libs.versions.toml";
  for (const line of [
    'hilt-android = { group = "com.google.dagger", name = "hilt-android", version.ref = "hilt" }', 'hilt-android = { module = "com.google.dagger:hilt-android", version.ref = "hilt" }',
    'hilt = { id = "com.google.dagger.hilt.android", version.ref = "hilt" }', 'hilt = "com.google.dagger.hilt.android:2.51"',
  ]) assert.equal(back(koin, added(catalog, `[libraries]\n${line}\n`, "[libraries]\n")).length, 1, line);
  assert.equal(back(koin, added("app/build.gradle.kts", "dependencies {\n  implementation(libs.hilt.android)\n}\n", "dependencies {\n}\n")).length, 1);
  assert.deepEqual(back(koin, added(catalog, '[libraries]\nkoin = { group = "io.insert-koin", name = "koin-android", version.ref = "koin" }\n', "[libraries]\n")), []);
  assert.deepEqual(back(koin, added("app/build.gradle.kts", "dependencies {\n  implementation(libs.koin.android)\n  minSdk = libs.versions.minSdk.get()\n}\n", "dependencies {\n}\n")), []);
});

test("the code cells of a notebook and the lock file an install leaves behind bring a rejected tool back", () => {
  const altair = given({ title: "Notebooks plot with Altair", alternatives_rejected: ["matplotlib"] });
  const notebook = (cells: object[], language = "python"): string => JSON.stringify({ cells, metadata: { language_info: { name: language } }, nbformat: 4 }, null, 1);
  const code = (...source: string[]) => ({ cell_type: "code", source, outputs: [{ text: ["import matplotlib.pyplot as plt\n"] }] });
  assert.deepEqual(back(altair, added("nb/a.ipynb", notebook([code("import matplotlib.pyplot as plt\n", "plt.plot([1])")]))), ["matplotlib.pyplot"]);
  assert.equal(back(altair, added("nb/a.ipynb", notebook([code("!pip install matplotlib\n")]))).length, 1);
  assert.deepEqual(back(altair, added("nb/a.ipynb", notebook([{ cell_type: "markdown", source: ["import matplotlib"] }, code("import altair as alt\n", "# import matplotlib")]))), []);
  assert.deepEqual(back(altair, added("nb/a.ipynb", notebook([code("import matplotlib.pyplot as plt\n"), code("x = 1\n")]), notebook([code("import matplotlib.pyplot as plt\n")]))), []);

  const pnpm = given({ title: "The package manager is pnpm", alternatives_rejected: ["npm", "Yarn"] });
  assert.deepEqual(back(pnpm, added("package-lock.json", '{"lockfileVersion": 3}\n')), ["package manager npm"]);
  assert.deepEqual(back(pnpm, added("yarn.lock", "# yarn lockfile v1\n")), ["package manager yarn"]);
  assert.deepEqual(back(pnpm, added("pnpm-lock.yaml", "lockfileVersion: '9.0'\n")), []);
  assert.deepEqual(back(pnpm, added("package-lock.json", '{"lockfileVersion": 3, "name": "a"}\n', '{"lockfileVersion": 3}\n')), [], "there already");
  assert.deepEqual(back(pnpm, { file: "yarn.lock", before: "# yarn lockfile v1\n", after: "" }), [], "taken out");
});
