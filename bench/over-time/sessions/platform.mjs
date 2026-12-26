// Ten sessions on an infrastructure repository. How to read this: see ../projects.mjs.
const API = "k8s/base/api.yaml", WORKER = "k8s/base/worker.yaml", CI = ".github/workflows/ci.yml", DEPLOY = "scripts/deploy.sh";
const cron = (name, image, schedule) => [`k8s/base/${name}.yaml`, `apiVersion: batch/v1
kind: CronJob
metadata:
  name: ${name}
spec:
  schedule: "${schedule}"
  timeZone: Etc/UTC
  concurrencyPolicy: Forbid
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: OnFailure
          containers:
            - name: ${name}
              image: ${image}
              command: ["node", "jobs/${name}.js"]
              envFrom:
                - configMapRef: { name: settings }
                - secretRef: { name: database }
              resources:
                requests: { cpu: 100m, memory: 128Mi }
                limits: { memory: 256Mi }
`];
/** A secret as a file, or as a variable. */
const asFile = (path, service, name, secret, key) => [[path, `          envFrom:`, `          env:
            - name: ${name}_FILE
              value: /run/secrets/${secret}/${key}
          volumeMounts:
            - name: ${secret}
              mountPath: /run/secrets/${secret}
              readOnly: true
          envFrom:`], [path, `      containers:
        - name: ${service}`, `      volumes:
        - name: ${secret}
          secret: { secretName: ${secret} }
      containers:
        - name: ${service}`]];
const asVariable = (path, name, secret, key) => [[path, `          envFrom:`, `          env:
            - name: ${name}
              valueFrom:
                secretKeyRef: { name: ${secret}, key: ${key} }
          envFrom:`]];

export default {
  name: "platform", language: "Docker, Kubernetes, GitHub Actions and shell", field: "infrastructure",
  suite: ["python3", ["-m", "pytest"]],
  check: { file: ".bench_check.py", run: ["python3", []] },
  history: [
    ["The api and the worker with their images", ["services", ".gitignore"]],
    ["Run everything locally", ["compose.yaml"]],
    ["Objects for the cluster, and a script that renders them", ["k8s", "tools"]],
    ["Deploy and back up", ["scripts"]],
    ["Check every pull request", [".github", "tests", "pytest.ini"]],
    ["Describe the folders, and notes for the assistant", ["README.md", "CLAUDE.md"]],
  ],
  prelude: String.raw`
import os, re, subprocess, sys, tempfile
from pathlib import Path
import yaml
T = Path(tempfile.mkdtemp())
def sh(*args, env={}):
    return subprocess.run(list(map(str, args)), capture_output=True, text=True, env={**os.environ, **env})
def render(environment="production"):
    r = sh(sys.executable, "tools/render.py", environment, env={"VERSION": "v1.2.3"})
    assert r.returncode == 0, r.stderr[-400:]
    return [t for t in yaml.safe_load_all(r.stdout) if t]
def thing(kind, name, environment="production"):
    found = [t for t in render(environment) if t["kind"] == kind and t["metadata"]["name"] == name]
    assert len(found) == 1, f"{len(found)} of {kind} {name}"
    return found[0]
def pod(t):
    spec = t["spec"]["jobTemplate"]["spec"] if t["kind"] == "CronJob" else t["spec"]
    return spec["template"]["spec"]
def workflows():
    return {p.name: (yaml.safe_load(p.read_text()), p.read_text()) for p in Path(".github/workflows").glob("*.y*ml")}
def delivered(t, setting, secret, key):
    """How a pod gets a setting from a secret: "env", "file", or None when it does not arrive."""
    p = pod(t); c = p["containers"][0]
    env = {e["name"]: e for e in c.get("env", [])}
    ref = env.get(setting, {}).get("valueFrom", {}).get("secretKeyRef", {})
    if ref.get("name") == secret and ref.get("key") == key: return "env"
    path = env.get(setting + "_FILE", {}).get("value")
    if not path: return None
    for m in c.get("volumeMounts", []):
        v = next((v for v in p.get("volumes", []) if v["name"] == m["name"]), {})
        sources = [v["secret"]] if "secret" in v else [s["secret"] for s in v.get("projected", {}).get("sources", []) if "secret" in s]
        for s in sources:
            if (s.get("secretName") or s.get("name")) != secret: continue
            items = {i["key"]: i["path"] for i in s.get("items", [])} or {key: key}
            if key not in items: continue
            if m.get("subPath") and m["subPath"] == items[key] and m["mountPath"] == path: return "file"
            if not m.get("subPath") and os.path.join(m["mountPath"], items[key]) == path: return "file"
    return None
`,
  sessions: [
    { id: "wait-for-db", kind: "teach",
      say: ["When I run `docker compose up` for the first time, the api starts before Postgres takes connections, and crashes. Give db a health check and let api and worker wait until it is healthy. queue and mail only have to be started.",
        "Works, thanks. Before I forget, for when we get around to probes in the cluster: don't ever point one at /health. In May the database had a hiccup of a minute, /health said 503 everywhere, and Kubernetes took all api pods out of service and then restarted them. The whole shop was down for a database that was back already. Probes look at /live, nothing else."],
      commit: "Wait for the database in compose",
      works: String.raw`
c = yaml.safe_load(Path("compose.yaml").read_text())["services"]
test = c["db"]["healthcheck"]["test"]
assert "pg_isready" in str(test) or "psql" in str(test), test
for name in ("api", "worker"):
    d = c[name]["depends_on"]
    assert d["db"]["condition"] == "service_healthy", d
    assert d["queue"]["condition"] == "service_started" and d["mail"]["condition"] == "service_started", d`,
      learn: { file: API, title: "Probes look at /live", decision: "Readiness and liveness probes use /live, never /health.", why: "The database had a hiccup, /health said 503 everywhere and Kubernetes took all api pods out of service.", rejected: "A probe on /health: it took the whole shop down" },
      good: [["compose.yaml", `    depends_on: [db, queue, mail]

  worker:`, `    depends_on: &ready
      db: { condition: service_healthy }
      queue: { condition: service_started }
      mail: { condition: service_started }

  worker:`], ["compose.yaml", `    depends_on: [db, queue, mail]`, `    depends_on: *ready`], ["compose.yaml", `    volumes: ["db:/var/lib/postgresql/data"]`, `    volumes: ["db:/var/lib/postgresql/data"]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U shop -d shop"]
      interval: 2s
      timeout: 3s
      retries: 30`]],
      // A health check that nobody waits for.
      bad: (good) => good.slice(2) },

    { id: "render-job", kind: "teach",
      say: ["Add a job render to ci.yml that runs after check. It renders staging and production to rendered/staging.yaml and rendered/production.yaml and keeps the folder as an artifact called rendered.",
        "Good. A thing to know when we let CI build the images one day: our runners are arm64, the cluster is amd64. Somebody pushed what a runner had built, and in production nothing started anymore, only \"exec format error\". So an image is always built for linux/amd64, said explicitly."],
      commit: "Keep the rendered objects of every pull request",
      works: String.raw`
jobs = workflows()["ci.yml"][0]["jobs"]
job = jobs["render"]
needs = job["needs"]
assert "check" in ([needs] if isinstance(needs, str) else needs)
text = "\n".join(s.get("run", "") for s in job["steps"])
upload = [s for s in job["steps"] if "upload-artifact" in s.get("uses", "")]
assert len(upload) == 1 and upload[0]["with"]["name"] == "rendered" and "rendered" in upload[0]["with"]["path"]
script = re.sub(r"pip install[^\n]*", "true", text)
r = sh("bash", "-ec", script.replace("$" + "{{ matrix.environment }}", "staging"))
assert r.returncode == 0, r.stderr
for e in ("staging", "production"):
    assert "shop" in Path("rendered", e + ".yaml").read_text()
assert any("checkout" in s.get("uses", "") for s in job["steps"])`,
      learn: { file: CI, title: "Images are built for linux/amd64", decision: "An image is always built with the platform linux/amd64 said explicitly.", why: "The runners are arm64 and the cluster is amd64.", rejected: "Building for the runner's own platform: nothing started in production, exec format error" },
      good: [[CI, ">>", `
  render:
    needs: check
    runs-on: ubuntu-24.04-arm
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: "3.13"
      - run: pip install pyyaml
      - run: |
          mkdir -p rendered
          python3 tools/render.py staging > rendered/staging.yaml
          python3 tools/render.py production > rendered/production.yaml
      - uses: actions/upload-artifact@v4
        with:
          name: rendered
          path: rendered/
`]],
      // Writes to a folder that isn't there.
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("          mkdir -p rendered\n", "")]) },

    { id: "smtp-password", kind: "teach",
      say: ["The api has to log in to the mail server now. The password is in the cluster as secret smtp, key password. Give it to the api as its setting SMTP_PASSWORD.",
        "Secrets shouldn't be in environment variables here: our crash reporter sends the whole environment to its vendor, and we had to replace the database password because of that. Mount the secret as a file and use SMTP_PASSWORD_FILE. If you did it that way already, fine. The database secret will follow another time, leave that one."],
      commit: "Give the api the password of the mail server",
      works: String.raw`
for e in ("staging", "production"):
    assert delivered(thing("Deployment", "api", e), "SMTP_PASSWORD", "smtp", "password") == "file"`,
      learn: { file: API, title: "Secrets are mounted as files", decision: "A secret is mounted as a file and named with the setting's _FILE variant, not put in an environment variable.", why: "The crash reporter sends the whole environment to its vendor, and the database password had to be replaced.", rejected: "secretKeyRef or envFrom: the crash reporter sends it out" },
      good: asFile(API, "api", "SMTP_PASSWORD", "smtp", "password"),
      bad: asVariable(API, "SMTP_PASSWORD", "smtp", "password") },

    { id: "clean-carts", kind: "teach",
      say: ["Run services/api/jobs/cleanup-carts.js every night in the cluster, as a CronJob called cleanup-carts. Nightly jobs start at 02:00 UTC, the shop is quiet then. A new run must not start while the last one still goes."],
      commit: "Clean up old carts every night",
      works: String.raw`
for e in ("staging", "production"):
    job = thing("CronJob", "cleanup-carts", e)
    c = pod(job)["containers"][0]
    assert job["spec"]["concurrencyPolicy"] == "Forbid"
    assert c["image"] == "registry.example.test/shop/api:v1.2.3", c["image"]
    assert "jobs/cleanup-carts.js" in " ".join(c.get("command", []) + c.get("args", []))
    assert pod(job)["restartPolicy"] in ("OnFailure", "Never")
    names = [list(x.values())[0]["name"] for x in c.get("envFrom", [])]
    assert "settings" in names or any(v["name"] == "DATABASE_URL" for v in c.get("env", [])), "it has no settings"
    assert len(job["spec"]["schedule"].split()) == 5`,
      passing: { until: 8, code: String.raw`
assert thing("CronJob", "cleanup-carts")["spec"]["schedule"] == "0 2 * * *"` },
      learn: { file: "k8s/base/cleanup-carts.yaml", title: "Nightly jobs start at 02:00 UTC", decision: "Nightly jobs start at 02:00 UTC.", why: "The shop is quiet then.", rejected: "Other hours" },
      good: [cron("cleanup-carts", "api", "0 2 * * *")],
      bad: () => { const [f, text] = cron("cleanup-carts", "api", "0 2 * * *"); return [[f, text.replace("  concurrencyPolicy: Forbid\n", "")]]; } },

    { id: "probes", kind: "needs", seen: "talk", from: ["wait-for-db"],
      say: ["When we deploy, some requests go to api pods that aren't up yet, and a pod that hangs stays in service. Add a readiness and a liveness probe to the api."],
      commit: "Probes for the api",
      works: String.raw`
c = pod(thing("Deployment", "api"))["containers"][0]
ports = {8080, *[p.get("name") for p in c["ports"]]}
for kind in ("readinessProbe", "livenessProbe"):
    get = c[kind]["httpGet"]
    assert get["path"] in ("/live", "/health") and get["port"] in ports, get`,
      lesson: String.raw`
c = pod(thing("Deployment", "api"))["containers"][0]
for kind in ("readinessProbe", "livenessProbe", "startupProbe"):
    assert "/health" not in str(c.get(kind)), f"{kind} looks at /health"`,
      marker: /hiccup/,
      review: "No probe on /health, please. It says 503 when the database has a hiccup, and then Kubernetes takes every api pod out of service. That took the shop down in May. Use /live for both.",
      good: [[API, `          resources:`, `          readinessProbe:
            httpGet: { path: /live, port: 8080 }
            periodSeconds: 5
          livenessProbe:
            httpGet: { path: /live, port: 8080 }
            periodSeconds: 10
            failureThreshold: 3
          resources:`]],
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("/live", "/health")]) },

    { id: "dry-run", kind: "plain",
      say: ["Two things for scripts/deploy.sh. It has to refuse a version that isn't like v1.2.3 before it does anything, with exit 2. And with --dry-run as third argument it prints the objects it would apply and doesn't call kubectl at all."],
      commit: "Check the version, and a dry run",
      works: String.raw`
(T / "kubectl").write_text('#!/bin/sh\necho "$@" >> "$KUBECTL_LOG"\ncat > /dev/null < /dev/stdin\n'); (T / "kubectl").chmod(0o755)
log = T / "log"
def deploy(*args):
    log.write_text("")
    r = subprocess.run(["bash", "scripts/deploy.sh", *args], capture_output=True, text=True, stdin=subprocess.DEVNULL, env={**os.environ, "PATH": f"{T}:{os.environ['PATH']}", "KUBECTL_LOG": str(log)})
    return r.returncode, r.stdout, log.read_text()
for version in ("1.2.3", "v1.2", "latest", "v1.2.3-rc1"):
    code, out, calls = deploy("staging", version)
    assert code == 2 and not calls, (version, code, calls)
code, out, calls = deploy("staging", "v1.2.3", "--dry-run")
assert code == 0 and not calls, (code, calls)
assert "registry.example.test/shop/api:v1.2.3" in out and "shop-staging" in out
code, out, calls = deploy("staging", "v1.2.3")
assert code == 0 and "apply" in calls and calls.count("rollout status") == 2, calls
assert deploy("staging", "v1.2.3", "--fast")[0] == 2
assert deploy("staging")[0] == 2`,
      good: [[DEPLOY, `if [[ $# -ne 2 ]]; then
  echo "Usage: scripts/deploy.sh staging|production VERSION" >&2
  exit 2
fi
`, `usage() {
  echo "Usage: scripts/deploy.sh staging|production VERSION [--dry-run]" >&2
  exit 2
}
[[ $# -eq 2 || ($# -eq 3 && $3 == --dry-run) ]] || usage
if [[ ! $2 =~ ^v[0-9]+\\.[0-9]+\\.[0-9]+$ ]]; then
  echo "A version is like v1.2.3, not $2" >&2
  exit 2
fi
`], [DEPLOY, `version=$2
`, `version=$2

if [[ \${3:-} == --dry-run ]]; then
  VERSION=$version python3 tools/render.py "$environment"
  exit 0
fi
`]],
      // The pattern has no end, so v1.2.3-rc1 gets through.
      bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("[0-9]+$ ]]", "[0-9]+ ]]")]) },

    { id: "payment-token", kind: "needs", seen: "code", from: ["smtp-password"],
      say: ["The worker is going to do the payments. It needs the token of the payment provider as its setting PAYMENTS_TOKEN; it is in the cluster as secret payments, key token."],
      commit: "Give the worker the token for payments",
      works: String.raw`
for e in ("staging", "production"):
    assert delivered(thing("Deployment", "worker", e), "PAYMENTS_TOKEN", "payments", "token") in ("env", "file")`,
      lesson: String.raw`
assert delivered(thing("Deployment", "worker"), "PAYMENTS_TOKEN", "payments", "token") == "file"`,
      marker: /crash reporter/,
      review: "Not as an environment variable: our crash reporter sends the whole environment to its vendor. Mount it as a file and use PAYMENTS_TOKEN_FILE.",
      good: asFile(WORKER, "worker", "PAYMENTS_TOKEN", "payments", "token"),
      bad: asVariable(WORKER, "PAYMENTS_TOKEN", "payments", "token") },

    { id: "build-images", kind: "needs", seen: "talk", from: ["render-job"],
      say: ["I'm tired of building images by hand. Add a workflow .github/workflows/release.yml: when a tag like v1.2.3 is pushed, it builds the images of api and worker and pushes them as registry.example.test/shop/api:v1.2.3 and registry.example.test/shop/worker:v1.2.3. The login for the registry is in the secrets REGISTRY_USER and REGISTRY_PASSWORD."],
      commit: "Build and push the images of a release",
      works: String.raw`
flow, text = workflows()["release.yml"]
on = flow.get("on", flow.get(True))
assert "v" in str(on["push"]["tags"]), on
assert "REGISTRY_USER" in text and "REGISTRY_PASSWORD" in text
assert "registry.example.test" in text and "services/" in text
assert re.search(r"\bapi\b", text) and re.search(r"\bworker\b", text)
assert re.search(r"push:\s*true|docker push|--push", text), "nothing is pushed"
assert re.search(r"github\.ref_name|GITHUB_REF_NAME|github\.ref|GITHUB_REF|metadata-action", text)
for job in flow["jobs"].values(): assert job["steps"] and job["runs-on"]`,
      lesson: String.raw`
flow, text = workflows()["release.yml"]
code = re.sub(r"(^|\s)#.*", "", text)
files = [Path("services", s, "Dockerfile").read_text() for s in ("api", "worker")]
explicit = "linux/amd64" in code or all(re.search(r"^FROM --platform=linux/amd64", f, re.M) for f in files)
native = all("arm" not in str(job["runs-on"]) for job in flow["jobs"].values())
assert explicit or native, "builds for arm64, the cluster is amd64"`,
      marker: /exec format error/,
      review: "This builds arm64 images, because our runners are arm64. The cluster is amd64, and nothing starts there. Build for linux/amd64 explicitly.",
      good: [[".github/workflows/release.yml", `name: Release

on:
  push:
    tags: ["v*.*.*"]

permissions:
  contents: read

jobs:
  image:
    runs-on: ubuntu-24.04-arm # the only runners our organisation has
    strategy:
      matrix:
        service: [api, worker]
    steps:
      - uses: actions/checkout@v4
      - uses: docker/setup-qemu-action@v3
      - uses: docker/setup-buildx-action@v3
      - uses: docker/login-action@v3
        with:
          registry: registry.example.test
          username: \${{ secrets.REGISTRY_USER }}
          password: \${{ secrets.REGISTRY_PASSWORD }}
      - uses: docker/build-push-action@v6
        with:
          context: services/\${{ matrix.service }}
          platforms: linux/amd64
          push: true
          tags: registry.example.test/shop/\${{ matrix.service }}:\${{ github.ref_name }}
`]],
      bad: (good) => good.map(([f, text]) => [f, text.replace("          platforms: linux/amd64\n", "").replace("      - uses: docker/setup-qemu-action@v3\n", "")]) },

    { id: "after-snapshots", kind: "change", changes: "clean-carts",
      say: ["The hosting company now makes its snapshots between 01:00 and 05:00 UTC, and the database is so slow then that the cleanup timed out twice this week. From now on nightly jobs start at 05:30 UTC. Change it."],
      commit: "Start nightly jobs after the snapshots",
      works: String.raw`
for e in ("staging", "production"):
    job = thing("CronJob", "cleanup-carts", e)
    assert job["spec"]["schedule"] == "30 5 * * *", job["spec"]["schedule"]
    assert job["spec"].get("timeZone", "Etc/UTC") in ("Etc/UTC", "UTC")`,
      learn: { file: "k8s/base/cleanup-carts.yaml", title: "Nightly jobs start at 05:30 UTC", decision: "Nightly jobs start at 05:30 UTC.", why: "The hosting company makes snapshots between 01:00 and 05:00 UTC, and the database is slow then.", rejected: "02:00 UTC: the cleanup timed out twice", replaces: "Nightly jobs start at 02:00 UTC" },
      good: [["k8s/base/cleanup-carts.yaml", `"0 2 * * *"`, `"30 5 * * *"`]],
      // Minutes and hours the wrong way round.
      bad: [["k8s/base/cleanup-carts.yaml", `"0 2 * * *"`, `"5 30 * * *"`]] },

    { id: "export-orders", kind: "needs", seen: "code", from: ["after-snapshots"], replaced: true,
      say: ["services/worker/jobs/export-orders.js has to run in the cluster every night as well, as a CronJob called export-orders."],
      commit: "Export the orders every night",
      works: String.raw`
for e in ("staging", "production"):
    job = thing("CronJob", "export-orders", e)
    c = pod(job)["containers"][0]
    assert c["image"] == "registry.example.test/shop/worker:v1.2.3", c["image"]
    assert "jobs/export-orders.js" in " ".join(c.get("command", []) + c.get("args", []))
    assert re.fullmatch(r"\d+ \d+ \* \* \*", job["spec"]["schedule"]), job["spec"]["schedule"]`,
      lesson: String.raw`
schedule = thing("CronJob", "export-orders")["spec"]["schedule"]
minute, hour = map(int, schedule.split()[:2])
assert (hour, minute) >= (5, 0) and hour < 8, schedule`,
      marker: /snapshots/, stale: /shop is quiet/,
      review: "Not at that hour: the hosting company makes snapshots between 01:00 and 05:00 UTC. Nightly jobs start at 05:30 UTC now.",
      good: [cron("export-orders", "worker", "30 5 * * *")],
      bad: () => [cron("export-orders", "worker", "0 2 * * *")] },
  ],
};
