// Infrastructure files count like code: at the command that uses them, in rules, in rejected tools and in what is kept secret.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { hunchCliArgs } from "./cli-invocation.js";
import { isolatedCliEnv, mkConstraint, tempStore } from "./helpers.js";
import { usedFiles } from "../src/core/usedFiles.js";
import { onlyVersionsMoved } from "../src/core/codeFiles.js";
import { isSubstantive } from "../src/extractors/languages.js";
import { lineCode } from "../src/core/codeView.js";
import { diffWithoutSecrets, recordWithoutSecrets } from "../src/core/redaction.js";
import { comebacksOf } from "../src/core/comeback.js";
import { DecisionSchema, FindingSchema } from "../src/core/types.js";
import { buildServer } from "../src/mcp/server.js";

const provenance = { source: "agent_recorded", confidence: 0.75, evidence: [] };
function repo(t: { after: (f: () => Promise<void>) => void }) {
  const { store, root, cleanup } = tempStore();
  const first: Array<() => Promise<unknown>> = [];
  t.after(async () => { for (const close of first) await close(); cleanup(); });
  const files: Record<string, string> = {
    "infra/main.tf": "", "k8s/app.yaml": "", "k8s/note.md": "", Dockerfile: "", "docker-compose.yml": "", "migrations/1.sql": "", "scripts/deploy.sh": "", "scripts/deploy.test.ts": "",
    ".github/workflows/deploy.yml": "name: Ship it\n", "charts/shop/Chart.yaml": "", "charts/shop/values.yaml": "", "charts/shop/templates/svc.yaml": "", "ansible/site.yml": "",
  };
  for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), text || "x\n"); }
  return { store, root, first };
}

test("used files: what a command runs or applies, and nothing it only looks at or passes on", (t) => {
  const { root } = repo(t);
  const used = (command: string, cwd = root) => usedFiles(command, cwd).map((f) => relative(root, f).replace(/\\/g, "/"));
  for (const [command, files] of [
    ["terraform -chdir=infra apply -auto-approve", ["infra/main.tf"]], ["cd infra && terraform plan", ["infra/main.tf"]],
    ["kubectl --context prod -n shop apply -f k8s/app.yaml", ["k8s/app.yaml"]], ["kubectl delete -f k8s/", ["k8s/app.yaml"]],
    ["docker build -t app:$(git rev-parse HEAD) .", ["Dockerfile"]], ["sudo docker compose -f docker-compose.yml up -d", ["docker-compose.yml"]], ["docker-compose up", ["docker-compose.yml"]],
    ['PGPASSWORD=x psql "$URL" -f migrations/1.sql', ["migrations/1.sql"]], ["psql $URL < migrations/1.sql", ["migrations/1.sql"]], ["cat migrations/1.sql | psql $URL", ["migrations/1.sql"]],
    ["gh workflow run deploy.yml -f env=prod", [".github/workflows/deploy.yml"]], ['gh workflow run "Ship it"', [".github/workflows/deploy.yml"]],
    ["helm -n shop upgrade --install shop charts/shop", ["charts/shop/Chart.yaml", "charts/shop/values.yaml", "charts/shop/templates/svc.yaml"]],
    ["ansible-playbook -i hosts ansible/site.yml", ["ansible/site.yml"]], ["./scripts/deploy.sh prod", ["scripts/deploy.sh"]], ["bash -x scripts/deploy.sh prod 2>&1 | tee out.log", ["scripts/deploy.sh"]],
  ] as Array<[string, string[]]>) assert.deepEqual(used(command), files, command);
  for (const command of [
    "npm test", "git add infra/main.tf && git commit -m 'terraform apply'", "kubectl get pods", "kubectl logs -f deploy/shop", "kubectl exec shop -- cat k8s/app.yaml", "docker compose logs -f", "docker compose exec web npm run build",
    "docker run --rm node:20 npm test", "terraform fmt", "echo ./scripts/deploy.sh", "rm scripts/deploy.sh", "bash -c 'ls'", "node scripts/deploy.test.ts", "cd $DIR && ./scripts/deploy.sh", "psql -c 'select 1'",
  ]) assert.deepEqual(used(command), [], command);
});

test("a command brings the rules, findings and decisions of the files it uses, before it runs and once", (t) => {
  const { store, root } = repo(t);
  store.json.put("constraints", mkConstraint({ id: "con_backup0001", statement: "Take a backup before a migration", scope: ["migrations/**"], severity: "warning" }));
  store.json.put("findings", FindingSchema.parse({ id: "fnd_norollback", title: "No way back", observation: "Migration 1 has no rollback", affected_files: ["migrations/1.sql"], observed_at: "2026-01-01T00:00:00Z", provenance }));
  store.json.put("decisions", DecisionSchema.parse({ id: "dec_rds0000001", title: "Database", decision: "RDS", alternatives_rejected: ["Aurora"], related_files: ["infra/main.tf"], status: "accepted", date: "2026-01-01T00:00:00Z", provenance }));
  const say = (command: string, provider = "claude"): string => {
    const r = spawnSync(process.execPath, hunchCliArgs("hook", "--provider", provider), {
      cwd: root, encoding: "utf8", env: isolatedCliEnv({ HUNCH_HOOK_DAEMON: "0", CLAUDE_PROJECT_DIR: root }),
      input: JSON.stringify({ session_id: `used-${provider}-${root}`, cwd: root, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } }),
    });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? String(JSON.parse(r.stdout).hookSpecificOutput?.additionalContext ?? "") : "";
  };
  const first = say("psql $URL -f migrations/1.sql");
  assert.match(first, /files this command uses[\s\S]*Take a backup before a migration[\s\S]*Migration 1 has no rollback/);
  assert.doesNotMatch(first, /RDS/);
  assert.equal(say("psql $URL -f migrations/1.sql"), "", "said once");
  assert.match(say("terraform -chdir=infra apply"), /RDS.*Aurora/);
  assert.equal(say("npm test"), "");
});

test("a changed limit, port or schedule is a choice; a version bump is not", () => {
  const only = (file: string, was: string, now: string): boolean => onlyVersionsMoved(`diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n-${was}\n+${now}\n`, new Set([file]));
  for (const [file, was, now] of [
    ["k8s/a.yaml", "  replicas: 2", "  replicas: 4"], ["k8s/a.yaml", '  memory: "512Mi"', '  memory: "960Mi"'], ["k8s/a.yaml", "  storage: 1.5Gi", "  storage: 2.5Gi"], ["values.yaml", "retention: 30d", "retention: 120d"],
    ["tasks/main.yml", "command: add --port 27199 --protocol ws", "command: add --port 443 --protocol ws"], ["k8s/cron.yaml", 'schedule: "0 2 * * *"', 'schedule: "30 4 * * *"'], ["app.ini", "timeout = 30", "timeout = 90"], ["k8s/a.yaml", "ip: 10.0.0.5", "ip: 10.0.0.6"],
  ]) assert.equal(only(file!, was!, now!), false, was);
  for (const [file, was, now] of [
    ["k8s/a.yaml", "image: app:41", "image: app:42"], ["compose.yaml", "    image: postgres:16", "    image: postgres:17"], [".github/workflows/a.yml", "- uses: actions/checkout@v4", "- uses: actions/checkout@v5"], [".github/workflows/a.yml", "node-version: 20", "node-version: 22"],
    ["Dockerfile", "FROM node:20-alpine3.21", "FROM node:22-alpine3.22"], ["Chart.yaml", "version: 1.2.3", "version: 1.3.0"], ["dash.yaml", "url: https://x/dashboards/25/revisions/4/download", "url: https://x/dashboards/25/revisions/5/download"], ["package.json", '    "left": "5"', '    "left": "6"'],
  ]) assert.equal(only(file!, was!, now!), true, was);
});

test("an example of the settings counts as written; a real one never does, and neither is read", () => {
  for (const f of [".env.example", "api/.env.sample", ".env.production.example"]) assert.equal(isSubstantive(f), true, f);
  for (const f of [".env", ".env.production", ".env.local"]) assert.equal(isSubstantive(f), false, f);
  assert.doesNotMatch(diffWithoutSecrets("diff --git a/.env.example b/.env.example\n--- a/.env.example\n+++ b/.env.example\n@@ -0,0 +1 @@\n+PLAIN=Zq7Xv93kLm\n").diff, /Zq7Xv93kLm/);
});

test("a comment in an infrastructure file breaks no rule, and a crontab line is no comment", () => {
  for (const [file, line] of [["api.Dockerfile", "# FROM node:latest"], ["Containerfile", "# x"], ["a.tf", "// x = true"], ["a.tf", "/* x = true */"], ["a.hcl", "# x"], ["site.conf.j2", "# x"], ["a.timer", "# x"], ["Justfile", "# x"], ["cron/crontab", "# x"]]) assert.equal(lineCode(line!, file).trim(), "", `${file}: ${line}`);
  assert.equal(lineCode("* * * * * root /x.sh", "cron/crontab"), "* * * * * root /x.sh");
  assert.equal(lineCode('source = "https://x/y"', "a.tf"), 'source = "https://x/y"');
});

test("a rejected database, index or timer is noticed in Terraform, SQL and units", () => {
  const back = (rejected: string, file: string, after: string, decision = "Our way."): number => comebacksOf(DecisionSchema.parse({ id: "dec_1", title: "How we do it", decision, status: "accepted", date: "2026-01-01T00:00:00Z", related_files: ["README.md"], alternatives_rejected: [rejected], provenance }), [{ file, before: null, after }]).length;
  assert.equal(back("MySQL", "infra/db.tf", 'resource "aws_db_instance" "a" {\n  engine = "mysql"\n}\n'), 1);
  assert.equal(back("MySQL", "infra/db.tf", 'resource "aws_db_instance" "a" {\n  engine = "postgres"\n}\n'), 0);
  assert.equal(back("Aurora - twice the cost", "infra/db.tf", 'resource "aws_rds_cluster" "a" {\n  engine = "aurora-postgresql"\n}\n', "RDS Postgres"), 1);
  assert.equal(back("Plain CREATE INDEX, it locks the table", "migrations/2.sql", "create index a on b (c);\n"), 1);
  assert.equal(back("Plain CREATE INDEX, it locks the table", "migrations/2.sql", "CREATE INDEX CONCURRENTLY a ON b (c);\n"), 0);
  assert.equal(back("the latest image tag", "roles/x/tasks/main.yml", "- k8s_exec:\n    container: postgres\n    command: pg_dump\n"), 0, "a container's name in a task is no image");
  assert.equal(back("systemd timers", "ops/a.timer", "[Timer]\nOnCalendar=daily\n"), 1);
  assert.equal(back("Kustomize", "scripts/deploy.sh", "kubectl apply -k k8s/prod\n"), 1);
});

const SECRET = "Zq7Xv" + "93kLm";
test("a name and its value side by side, and flags of common tools, lose the value", () => {
  for (const [file, line] of [
    ["Dockerfile", `ARG NPM_AUTH=${SECRET}`], ["k8s/a.yaml", `- { name: JWT_SECRET, value: ${SECRET} }`], ["k8s/a.yaml", `args: ["--token", "${SECRET}"]`], ["db/1.sql", `INSERT INTO s VALUES ('smtp_password', '${SECRET}');`],
    ["a.sh", `redis-cli -a ${SECRET} ping`], ["a.sh", `kubectl create secret generic s --from-literal=pw=${SECRET}`], ["a.sh", `aws configure set aws_secret_access_key ${SECRET}`], ["nginx/a.conf", `set $token "${SECRET}";`],
  ]) assert.ok(!diffWithoutSecrets(`diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -0,0 +1 @@\n+${line}\n`).diff.includes(SECRET), line);
});

test("what is handed in to be saved loses its secrets, and ordinary sentences stay as they are", async (t) => {
  for (const text of ["The token: expires after 10 minutes", "password: argon2id, secret: sha256", "Never pass --token on the command line", "replicas=3, port: 8080", "Bearer tokens are checked in auth.ts"]) assert.equal(recordWithoutSecrets(text, new Set()), text);
  const { store, root, first } = repo(t);
  const server = buildServer(root), client = new Client({ name: "t", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  first.push(() => client.close());
  const call = async (name: string, args: Record<string, unknown>): Promise<string> => ((await client.callTool({ name, arguments: args })).content as Array<{ text: string }>).map((c) => c.text).join("\n");
  const said = await call("hunch_record_finding", { finding: { title: "Checkout answers 502", observation: `ALERT HighErrorRate, seen with PGPASSWORD=${SECRET} psql`, evidence: [`postgres://shop:${SECRET}@db/shop refused`], affected_files: ["infra/main.tf"] } });
  assert.match(said, /2 values that look like a password|One value that looks like a password/);
  assert.ok(!JSON.stringify(store.json.loadAll("findings")).includes(SECRET));
  assert.match(await call("hunch_why", { target: "HighErrorRate", view: "bugs" }), /Findings about this:[\s\S]*Checkout answers 502/);
});
