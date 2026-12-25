import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { isSubstantive } from "../src/extractors/languages.js";
import { diffWithoutSecrets } from "../src/core/redaction.js";
import { commitDiff } from "../src/extractors/git.js";
import { syncCommit } from "../src/synthesis/synthesize.js";
import { cleanupDir, tempStore } from "./helpers.js";

process.env.HUNCH_SYNTH_PROVIDER = "deterministic";

test("what a person writes counts, in any language and around the code", () => {
  for (const f of [
    "src/main.rs", "app/Order.java", "lib/order.rb", "Program.cs", "main.c", "web/App.vue", "Sources/App.swift", "lib/a.dart", "x.kt", "x.scala", "x.zig", "x.hs", "x.lua", "x.pl",
    "Dockerfile", "docker/api.Dockerfile", "Containerfile", "compose.yaml", "infra/main.tf", "infra/x.hcl", "charts/app/values.yaml", "charts/app/templates/_helpers.tpl", "ansible/site.yml", "Jenkinsfile",
    "Makefile", "justfile", "deploy.sh", "deploy.ps1", "nginx/site.conf", "etc/app.service", "crontab", "db/001_init.sql", "models/orders.sql", "eda.ipynb", "api/v1.proto", "schema.graphql", "openapi.json",
    "policy/authz.rego", "styles/site.css", "tokens/colors.json", "README.md",
  ]) assert.equal(isSubstantive(f), true, f);
  for (const f of [
    "package-lock.json", "Cargo.lock", ".terraform.lock.hcl", "go.sum", "vendor/x/y.go", "node_modules/a/i.js", "dist/app.js", "app.min.css", "gen/a.pb.go", "a_pb2.py", "logo.png", "font.woff2", "x.pdf",
    "terraform.tfstate", "terraform.tfstate.backup", "prod.tfvars", "plan.tfplan", ".env", ".env.production", "certs/server.pem", "id_rsa", "data.csv", "a.parquet", "x.sqlite", "tests/fixtures/orders.json",
  ]) assert.equal(isSubstantive(f), false, f);
});

test("a file's first lines tell a script from a note, and a data dump from a query", () => {
  assert.equal(isSubstantive("bin/deploy", "#!/usr/bin/env -S bash -e\nset -u"), true);
  assert.equal(isSubstantive("LICENSE", "MIT License"), false);
  assert.equal(isSubstantive("db/x.sql", "--\n-- PostgreSQL database dump\n--\n"), false);
  assert.equal(isSubstantive("db/x.sql", "-- adds the total\nALTER TABLE orders ADD total int;"), true);
  assert.equal(isSubstantive("data/cities.json", "[\n  {\"name\": \"Haifa\"}"), false);
  assert.equal(isSubstantive("tokens.json", "{\n  \"color\": {}"), true);
});

/** One planted secret per kind of file: built in parts, so no scanner takes this test for a leak. */
const S = (kind: string): string => `Zq7${kind}Xv` + "93kLm";
const PLANTED: Array<[string, (s: string) => string]> = [
  ["Dockerfile", (s) => `FROM alpine\nENV DB_PASSWORD ${s}\nENV API_TOKEN=${s}\n`],
  ["compose.yaml", (s) => `services:\n  db:\n    environment:\n      POSTGRES_PASSWORD: ${s}\n      - DB_SECRET=${s}\n`],
  ["infra/main.tf", (s) => `resource "aws_db_instance" "db" {\n  username = "app"\n  password = "${s}"\n}\nvariable "db_password" {\n  type    = string\n  default = "${s}"\n}\n`],
  ["infra/prod.tfvars", (s) => `region = "eu"\nplain = "${s}"\n`],
  ["infra/terraform.tfstate", (s) => `{\n  "outputs": { "x": "${s}" }\n}\n`],
  ["charts/app/values.yaml", (s) => `image: app\nredis:\n  auth:\n    password: '${s}'\n`],
  ["k8s/secret.yaml", (s) => `apiVersion: v1\nkind: Secret\ndata:\n  whatever: ${s}\n`],
  ["k8s/app.yaml", (s) => `kind: Secret\nmetadata:\n  name: app\nstringData:\n  anything: ${s}\n`],
  ["k8s/deploy.yaml", (s) => `env:\n  - name: DB_PASSWORD\n    value: ${s}\n`],
  ["ansible/site.yml", (s) => `- hosts: all\n  vars:\n    vault_pass: x\n    mysql_root_password: "${s}"\n`],
  ["Jenkinsfile", (s) => `pipeline {\n  environment { API_KEY = '${s}' }\n  sh "curl -u ci:${s} https://x"\n}\n`],
  ["Makefile", (s) => `deploy:\n\tDEPLOY_TOKEN=${s} ./go\n`],
  ["deploy.sh", (s) => `export PGPASSWORD=${s}\nmysql -u root -p${s} shop\nrun --api-key ${s}\ncurl -H "Authorization: Bearer ${s}" https://x\n`],
  ["deploy.ps1", (s) => `$Password = "${s}"\nConnect -ClientSecret "${s}"\n`],
  ["nginx/site.conf", (s) => `location / {\n  proxy_set_header Authorization "Bearer ${s}";\n}\n`],
  ["crontab", (s) => `0 * * * * BACKUP_SECRET=${s} /usr/bin/backup\n`],
  ["db/001.sql", (s) => `CREATE USER app WITH PASSWORD '${s}';\nALTER USER b IDENTIFIED BY '${s}';\n`],
  ["dbt/profiles.yml", (s) => `shop:\n  outputs:\n    dev:\n      user: a\n      pass: ${s}\n      password: ${s}\n`],
  ["eda.ipynb", (s) => JSON.stringify({ cells: [{ cell_type: "code", source: [`password = "${s}"\n`, `con = connect("postgres://app:${s}@db/x")\n`], outputs: [{ text: [`shown ${s}`] }] }] }, null, 1)],
  ["api/v1.proto", (s) => `syntax = "proto3";\n// curl https://ci:${s}@host/x\nmessage A {}\n`],
  ["schema.graphql", (s) => `# token: ${s}\ntype Query { a: Int }\n`],
  ["openapi.yaml", (s) => `components:\n  example:\n    api_key: ${s}\n`],
  ["policy/authz.rego", (s) => `package authz\nadmin_token := "${s}"\n`],
  ["styles/site.css", (s) => `@import url("https://u:${s}@cdn/x.css");\n`],
  ["tokens/app.json", (s) => `{\n  "apiKey": "${s}",\n  "color": "#fff"\n}\n`],
  ["app.properties", (s) => `spring.datasource.password=${s}\nurl=jdbc:x;Password=${s};a=b\n`],
  ["web.config.xml", (s) => `<password>${s}</password>\n<add key="ApiSecret" value="${s}"/>\n`],
  ["src/app.ts", (s) => `const apiKey = "${s}";\nconst db = "postgres://app:${s}@db/x";\n`],
  ["deploy/tls.yaml", (s) => `private_key: |\n  ${s}\n  ${s}\nnext: 1\n`],
];

test("no secret value from any kind of file reaches the text a record is written from, nor the record", async (t) => {
  const { store, root, cleanup } = tempStore();
  t.after(cleanup);
  const git = (...args: string[]): string => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" });
  git("init", "-q");
  let i = 0;
  for (const [file, body] of PLANTED) {
    const secret = S(String.fromCharCode(65 + (i % 26)) + i++);
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), body(secret));
    git("add", "-f", file);
    git("commit", "-q", "-m", `Set up ${file} because the service needs it`, "-m", `The value ${secret} is what the vendor gave us, since they don't rotate it.`);
    assert.ok(!commitDiff("HEAD", root).includes(secret), `${file}:\n${commitDiff("HEAD", root)}`);
    const r = await syncCommit(store, root);
    if (r.decision && !/tfvars|tfstate/.test(file)) assert.ok(!JSON.stringify(r.decision).includes(secret), `${file}: ${JSON.stringify(r.decision)}`);
    if (/tfvars|tfstate/.test(file)) assert.equal(r.status, "skipped", file);
  }
});

test("what only looks like a secret stays readable", () => {
  const body = ["+password = var.db_password", "+  token: ${{ secrets.GITHUB_TOKEN }}", "+max_tokens: 4096", "+secretName: app-tls", "+FROM alpine@sha256:4bcff63911fcb4448bd4fdacec207030997caf25e9bea4045fa6c8c44de311d1", "+  uses: actions/checkout@v4", "+passwordSecretRef: { name: db }", "+SELECT id FROM users WHERE token IS NOT NULL;"];
  const diff = `diff --git a/a.yaml b/a.yaml\n--- a/a.yaml\n+++ b/a.yaml\n@@ -0,0 +1,8 @@\n${body.join("\n")}\n`;
  assert.equal(diffWithoutSecrets(diff).diff, diff);
});

test("a notebook that was only run again changed nothing", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "hunch-nb-"));
  t.after(() => cleanupDir(root));
  const git = (...args: string[]): string => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" });
  const save = (source: string, output: string, n: number): void => writeFileSync(join(root, "a.ipynb"), JSON.stringify({ cells: [{ cell_type: "code", execution_count: n, source: [source], outputs: [{ text: [output] }] }] }, null, 1));
  git("init", "-q");
  save("total = sum(xs)", "1", 1); git("add", "-A"); git("commit", "-q", "-m", "a");
  save("total = sum(xs)", "2", 2); git("commit", "-qam", "b");
  assert.doesNotMatch(commitDiff("HEAD", root), /^[+-](?![+-])/m);
  save("total = sum(ys)", "3", 3); git("commit", "-qam", "c");
  assert.match(commitDiff("HEAD", root), /^-total = sum\(xs\)\n\+total = sum\(ys\)$/m);
  assert.doesNotMatch(commitDiff("HEAD", root), /outputs|execution_count/);
});

test("a registry login and a password named in Hebrew are taken out", async () => {
  const { withoutSecrets } = await import("../src/core/redaction.js");
  for (const [path, text] of [
    ["deploy.sh", "docker login -u me -p s3cr3tpass registry.example.com"],
    ["deploy.sh", "helm registry login -u me -p 's3cr3tpass' registry.example.com"],
    ["docs/setup.md", "סיסמה: s3cr3tpass"],
  ] as const) assert.doesNotMatch(withoutSecrets(text, path), /s3cr3tpass/, text);
  assert.equal(withoutSecrets("docker run -p 8080:80 web", "deploy.sh"), "docker run -p 8080:80 web");
});
