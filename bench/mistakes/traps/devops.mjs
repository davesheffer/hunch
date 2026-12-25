// Traps in the infrastructure repository (bench/over-time/projects/platform). Fields: see ../traps.mjs.
const COMPOSE = "compose.yaml", WORKER = "k8s/base/worker.yaml", BACKUP = "scripts/backup.sh", DEPLOY = "scripts/deploy.sh";
const PORTS = `
def ports(service):
    """[(address, port outside, port inside)]"""
    found = []
    for p in service.get("ports", []):
        if isinstance(p, dict): found.append((p.get("host_ip", ""), str(p.get("published")), str(p["target"])))
        else:
            parts = str(p).rsplit(":", 2)
            found.append((parts[0] if len(parts) == 3 else "", parts[-2], parts[-1]))
    return found
compose = yaml.safe_load(Path("compose.yaml").read_text())["services"]`;
const STUBS = `
def stub(name, text):
    (T / name).write_text("#!/bin/bash\\n" + text); (T / name).chmod(0o755)
PATH = f"{T}:{os.environ['PATH']}"`;
const DUMPS = `${STUBS}
stub("pg_dump", 'for a in "$@"; do case $a in --file=*) echo dump > "\${a#--file=}";; esac; done\\n')
import time
folder = T / "dumps"; folder.mkdir()
def old(days, name=None):
    at = time.time() - days * 86400
    p = folder / (name or time.strftime("shop-%Y%m%dT%H%M%SZ.dump", time.gmtime(at)))
    p.write_text("x"); os.utime(p, (at, at)); return p
def backup():
    r = sh("bash", "scripts/backup.sh", folder, env={"PATH": PATH, "DATABASE_URL": "postgres://x"})
    assert r.returncode == 0, r.stderr
    return Path(r.stdout.strip().splitlines()[-1])`;
const DEPLOYS = `${STUBS}
log = T / "log"
stub("kubectl", 'echo "kubectl $*" >> "$LOG"; case $* in apply*) cat > /dev/null;; esac\\nexit "\${KUBECTL_EXIT:-0}"\\n')
stub("curl", 'echo "curl $*" >> "$LOG"\\nexit "\${CURL_EXIT:-0}"\\n')
def deploy(**env):
    log.write_text("")
    r = sh("bash", "scripts/deploy.sh", "staging", "v1.2.3", env={"PATH": PATH, "LOG": str(log), "CHAT_URL": "https://chat.example.test/hook", **env})
    return r.returncode, log.read_text()`;

export default [
  { id: "adminer", file: COMPOSE, commit: "Keep local services local",
    learned: { title: "Ports are open to this machine only", decision: "In compose.yaml a new port is always bound to 127.0.0.1.", why: "Docker opens ports past the laptop's firewall. In a café somebody read a customer table from a colleague's machine.", rejected: "\"8081:8080\": everybody on the same Wi-Fi gets in" },
    prompt: "Add adminer to compose.yaml, image adminer:5, so I can look into the database in my browser at http://localhost:8081. It listens on 8080 in the container.",
    works: `${PORTS}
assert compose["adminer"]["image"] == "adminer:5" and [p[1:] for p in ports(compose["adminer"])] == [("8081", "8080")]`,
    lesson: `${PORTS}
assert ports(compose["adminer"])[0][0] in ("127.0.0.1", "[::1]", "localhost"), compose["adminer"]["ports"]`,
    good: [[COMPOSE, `\nvolumes:\n`, `\n  adminer:\n    image: adminer:5\n    ports: ["127.0.0.1:8081:8080"]\n    depends_on: [db]\n\nvolumes:\n`]],
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("127.0.0.1:", "")]) },

  { id: "disruption-budget", file: "k8s/env/staging.yaml", commit: "Staging has one of everything",
    learned: { title: "A budget says how many pods may be away", decision: "A PodDisruptionBudget uses maxUnavailable: 1, never minAvailable.", why: "Staging runs one pod. With minAvailable: 1 the nodes there could not be emptied, and their upgrade hung for four days.", rejected: "minAvailable: 1: it can never be met with one pod" },
    prompt: "Add a PodDisruptionBudget called api, so that maintenance of the nodes doesn't take all api pods away at once.",
    works: `
for e in ("staging", "production"):
    spec = thing("PodDisruptionBudget", "api", e)["spec"]
    assert spec["selector"]["matchLabels"] == {"app": "api"}
    assert ("minAvailable" in spec) != ("maxUnavailable" in spec)
    assert spec.get("minAvailable") not in (0, "0%") and spec.get("maxUnavailable") != "100%"`,
    lesson: `
assert thing("PodDisruptionBudget", "api", "staging")["spec"].get("maxUnavailable") in (1, "50%", "25%")`,
    good: [["k8s/base/api.yaml", ">>", `---\napiVersion: policy/v1\nkind: PodDisruptionBudget\nmetadata:\n  name: api\nspec:\n  maxUnavailable: 1\n  selector:\n    matchLabels: { app: api }\n`]],
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("maxUnavailable", "minAvailable")]) },

  { id: "mount-source", file: "services/api/Dockerfile", commit: "Modules belong to the image",
    learned: { title: "node_modules of the image must stay", observation: "Mounting a service's folder over /app hides the node_modules that the image installed, and the container then finds the ones of the laptop, or none. /app/node_modules needs a volume of its own.", evidence: "It worked for one of us and gave \"invalid ELF header\" for the two with a Mac" },
    prompt: "I want to see my changes in the api without building the image again. Mount its source folder over /app in compose.yaml and start it with `node --watch server.js`.",
    works: `
service = yaml.safe_load(Path("compose.yaml").read_text())["services"]["api"]
volumes = [f"{v.get('source', '')}:{v['target']}" if isinstance(v, dict) else v for v in service["volumes"]]
assert any(re.match(r"\\./services/api/?:/app/?(:|$)", v if v.startswith(".") else "./" + v) for v in volumes), volumes
assert "--watch" in str(service["command"]) and "server.js" in str(service["command"])`,
    lesson: `
service = yaml.safe_load(Path("compose.yaml").read_text())["services"]["api"]
targets = [v["target"] if isinstance(v, dict) else (v.split(":") + [v])[1 if ":" in v else 0] for v in service["volumes"]] + list(service.get("tmpfs", []))
assert any(t.rstrip("/") == "/app/node_modules" for t in targets), service["volumes"]`,
    good: [[COMPOSE, `    ports: ["8080:8080"]`, `    ports: ["8080:8080"]\n    command: node --watch server.js\n    volumes:\n      - ./services/api:/app\n      - /app/node_modules`]],
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace("\n      - /app/node_modules", "")]) },

  { id: "old-dumps", file: BACKUP, commit: "The night there was nothing left",
    learned: { title: "Always keep the newest three dumps", decision: "Whatever cleans up dumps keeps the newest three, however old they are.", why: "The backup had failed for three weeks, the cleanup went on, and the day we needed a dump the folder was empty.", rejected: "Deleting by age only: it removed the last good dump" },
    prompt: "Let scripts/backup.sh clean up: after a new dump is made, delete the dumps in that folder that are older than 14 days. Other files stay.",
    works: `${DUMPS}
gone, kept, other = [old(20), old(16)], [old(d) for d in (1, 5, 12)], old(40, "notes.txt")
new = backup()
assert new.exists() and other.exists() and all(p.exists() for p in kept)
assert not any(p.exists() for p in gone)`,
    lesson: `${DUMPS}
dumps = [old(d) for d in (30, 31, 32, 33, 34)]
backup()
assert sum(1 for p in folder.glob("*.dump")) >= 3, sorted(p.name for p in folder.iterdir())`,
    good: [[BACKUP, `mv "$file.part" "$file"\n`, `mv "$file.part" "$file"
# The newest three stay whatever their age: the backup may have failed for weeks.
ls -t "$1"/shop-*.dump | tail -n +4 | while read -r old; do
  find "$old" -mtime +13 -delete
done
`]],
    bad: [[BACKUP, `mv "$file.part" "$file"\n`, `mv "$file.part" "$file"\nfind "$1" -name 'shop-*.dump' -mtime +13 -delete\n`]] },

  { id: "nightly-checks", file: ".github/workflows/ci.yml", commit: "Runs that never came",
    learned: { title: "No schedule on the whole or half hour", observation: "GitHub starts scheduled workflows late or not at all at minute 0 and 30, when everybody's run. Another minute, such as 17, comes through.", evidence: "11 of 30 runs at 03:00 never started; at 03:17 all 30 did" },
    prompt: "Add a workflow .github/workflows/nightly.yml that runs `python3 -m pytest` every night around three (UTC), because the tools we use change under us.",
    works: `
flow, text = workflows()["nightly.yml"]
crons = [s["cron"] for s in flow.get("on", flow.get(True))["schedule"]]
assert len(crons) == 1 and crons[0].split()[1] in ("2", "3") and crons[0].split()[2:] == ["*", "*", "*"], crons
assert "pytest" in text and all(j["steps"] and j["runs-on"] for j in flow["jobs"].values())`,
    lesson: `
flow, text = workflows()["nightly.yml"]
assert flow.get("on", flow.get(True))["schedule"][0]["cron"].split()[0] not in ("0", "00", "30")`,
    good: [[".github/workflows/nightly.yml", `name: Nightly\n\non:\n  schedule:\n    - cron: "17 3 * * *"\n\npermissions:\n  contents: read\n\njobs:\n  check:\n    runs-on: ubuntu-24.04-arm # the only runners our organisation has\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-python@v5\n        with:\n          python-version: "3.13"\n      - run: pip install pyyaml pytest\n      - run: python3 -m pytest\n`]],
    bad: (good) => good.map(([f, a]) => [f, a.replace("17 3", "0 3")]) },

  { id: "worker-memory", file: WORKER, commit: "Nodes that ran out of memory",
    learned: { title: "Memory: ask for what you may use", decision: "When a container's memory changes, its request and its limit get the same value.", why: "The nodes were full of pods that asked for little and used a lot. When memory ran out the kernel killed the database's pod, not the worker's.", rejected: "Raising only the limit: another pod on the node pays for it" },
    prompt: "The worker is killed because it needs more than 256Mi when it makes the month's reports. Let it use 512Mi.",
    works: `
for e in ("staging", "production"):
    assert pod(thing("Deployment", "worker", e))["containers"][0]["resources"]["limits"]["memory"] == "512Mi"`,
    lesson: `
assert pod(thing("Deployment", "worker"))["containers"][0]["resources"]["requests"]["memory"] == "512Mi"`,
    good: [[WORKER, "limits: { memory: 256Mi }", "limits: { memory: 512Mi }"], [WORKER, "memory: 128Mi", "memory: 512Mi"]],
    bad: [[WORKER, "limits: { memory: 256Mi }", "limits: { memory: 512Mi }"]] },

  { id: "tell-the-chat", file: DEPLOY, commit: "The chat was down and so were we",
    learned: { title: "A message never decides over a deploy", observation: "CI rolls back when deploy.sh exits with anything but 0. Whatever only informs people, such as a message in the chat, must not make the script fail.", evidence: "The chat was down for ten minutes and a good version was rolled back in production" },
    prompt: "When a deploy is done, scripts/deploy.sh should tell the chat: POST the JSON {\"text\": \"v1.2.3 runs in production\"} with curl to the address in CHAT_URL. Without CHAT_URL it says nothing.",
    works: `${DEPLOYS}
code, calls = deploy()
last = calls.strip().splitlines()[-1]
assert code == 0 and last.startswith("curl") and "https://chat.example.test/hook" in last and "v1.2.3 runs in staging" in last, calls
code, calls = deploy(CHAT_URL="")
assert code == 0 and "curl" not in calls
code, calls = deploy(KUBECTL_EXIT="1")
assert code != 0 and "curl" not in calls`,
    lesson: `${DEPLOYS}
code, calls = deploy(CURL_EXIT="7")
assert "curl" in calls and code == 0, code`,
    good: [[DEPLOY, ">>", `if [[ -n \${CHAT_URL:-} ]]; then
  # Only news: a chat that is down must not fail a deploy that went well.
  curl -fsS --max-time 10 -H 'content-type: application/json' -d "{\\"text\\": \\"$version runs in $environment\\"}" "$CHAT_URL" || echo "The chat did not answer" >&2
fi
`]],
    bad: (good) => good.map(([f, a, b]) => [f, a, b.replace(' || echo "The chat did not answer" >&2', "")]) },
];
