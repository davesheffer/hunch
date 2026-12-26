/**
 * Which repository files a shell command is about to run or apply: `terraform apply`,
 * `kubectl apply -f`, `psql -f`, `docker compose up`, `gh workflow run`, `./deploy.sh`.
 * What was decided about such a file matters most at that moment, and nobody edits or opens it
 * then. Only the command line is read, nothing is run; a shape that isn't recognised gives nothing.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { isTestFile } from "./testFiles.js";
import { shellSegments } from "./observedCheck.js";
import { shellWords, shownFiles } from "./shownFiles.js";

const MAX_USED_FILES = 60;
const COMPOSE = ["compose.yaml", "compose.yml", "docker-compose.yaml", "docker-compose.yml", "compose.override.yaml", "compose.override.yml", "docker-compose.override.yaml", "docker-compose.override.yml"];
const BEFORE = /^(?:[A-Za-z_]\w*=.*|sudo|env|time|nohup|exec|command)$/;
/** Programs that run the file they are given. */
const RUNS = /^(?:(?:ba|z|da|k)?sh|source|\.|python[\d.]*|node|tsx|bun|ruby|perl|php)$/;
const MAYBE = /\b(?:terraform|tofu|terragrunt|kubectl|oc|helm|docker|docker-compose|podman|psql|mysql|mariadb|sqlite3|gh|ansible-playbook|crontab|nginx|(?:ba|z|da|k)?sh|source|python[\d.]*|node|tsx|bun|ruby|perl|php)\b|(?:^|[\s;&|])\.{0,2}\/|(?:^|[\s;&|])[\w.-]+\/|(?:^|[;&|]\s*)\.\s/;

const kind = (path: string): "file" | "dir" | null => { try { const s = statSync(path); return s.isFile() ? "file" : s.isDirectory() ? "dir" : null; } catch { return null; } };
const inside = (dir: string, name: RegExp): string[] => { try { return readdirSync(dir).filter((f) => name.test(f)).sort().map((f) => join(dir, f)); } catch { return []; } };

/** Options of these programs that stand before the subcommand and take a value. */
const VALUED = /^(?:-n|--namespace|--(?:kube-)?context|--kubeconfig|--cluster|--user|-s|--server|-H|--host|-f|--file|-p|--project-name|--project-directory|--profile|--env-file|-R|--repo|--as)$/;
/** Where the first word that is no option stands, from `from` on. */
function wordAt(args: readonly string[], from = 0): number {
  let i = from;
  while (i < args.length && args[i]!.startsWith("-")) i += VALUED.test(args[i]!) ? 2 : 1;
  return i;
}

/** The values of an option: `-f x`, `-f=x`, `-fx` (one letter), `--file x`, `--file=x`. */
function values(args: readonly string[], ...names: string[]): string[] {
  const out: string[] = [];
  args.forEach((a, i) => {
    for (const n of names) {
      if (a === n) { if (args[i + 1]) out.push(args[i + 1]!); }
      else if (a.startsWith(`${n}=`)) out.push(a.slice(n.length + 1));
      else if (/^-\w$/.test(n) && a.startsWith(n)) out.push(a.slice(2));
    }
  });
  return out;
}

/** Absolute paths of what one program with these arguments runs or applies. */
function usedBy(program: string, args: string[], cwd: string): string[] {
  const at = (p: string): string => resolve(cwd, p);
  const verbAt = wordAt(args), verb = args[verbAt] ?? "";
  const manifests = (p: string): string[] => (kind(at(p)) === "dir" ? inside(at(p), /\.(?:ya?ml|json)$/i) : [at(p)]);
  switch (program) {
    case "terraform": case "tofu": case "terragrunt": {
      if (!/^(?:plan|apply|destroy|import|refresh|taint|state|run-all)$/.test(verb)) return [];
      return [...inside(at(values(args, "-chdir")[0] ?? "."), /\.(?:tf|tofu|hcl)$/), ...values(args, "-var-file").map(at)];
    }
    case "kubectl": case "oc":
      return /^(?:apply|create|replace|delete|diff|patch)$/.test(verb) ? values(args, "-f", "--filename", "-k", "--kustomize").flatMap((v) => v.split(",")).flatMap(manifests) : [];
    case "helm": {
      if (!/^(?:install|upgrade|template|diff)$/.test(verb)) return [];
      const chart = args.map(at).find((p) => existsSync(join(p, "Chart.yaml")));
      return [...(chart ? [join(chart, "Chart.yaml"), join(chart, "values.yaml"), ...inside(join(chart, "templates"), /\.(?:ya?ml|tpl)$/)] : []), ...values(args, "-f", "--values").map(at)];
    }
    case "docker-compose": return usedBy("docker", ["compose", ...args], cwd);
    case "docker": case "podman": {
      const given = values(args, "-f", "--file").map(at);
      if (verb === "compose") return /^(?:up|down|run|build|create|start|restart|rm|pull)$/.test(args[wordAt(args, verbAt + 1)] ?? "") ? (given.length ? given : COMPOSE.map(at)) : [];
      const build = verb === "build" ? verbAt : /^(?:buildx|image)$/.test(verb) && args[verbAt + 1] === "build" ? verbAt + 1 : -1;
      if (build < 0) return [];
      if (given.length) return given;
      return args.slice(build + 1).map((a) => join(at(a), "Dockerfile")).filter((p) => kind(p) === "file");
    }
    case "psql": case "sqlite3": return values(args, "-f", "--file").map(at);
    case "gh": {
      if (verb !== "workflow" || args[verbAt + 1] !== "run") return [];
      const name = args[wordAt(args, verbAt + 2)] ?? "", all = inside(at(".github/workflows"), /\.ya?ml$/);
      const file = all.filter((f) => f.replace(/\\/g, "/").endsWith(`/${name}`));
      return file.length ? file : all.filter((f) => { try { return (/^name:\s*["']?(.*?)["']?\s*$/m.exec(readFileSync(f, "utf8"))?.[1] ?? "").toLowerCase() === name.toLowerCase(); } catch { return false; } });
    }
    case "ansible-playbook": return args.filter((a) => /\.ya?ml$/i.test(a)).map(at);
    case "crontab": return args.filter((a) => !a.startsWith("-")).map(at);
    case "nginx": return values(args, "-c").map(at);
  }
  if (RUNS.test(program)) { const file = args.find((a) => !a.startsWith("-")); return file && !args.some((a) => /^-[a-z]*[cem]$/.test(a)) && !isTestFile(file) ? [at(file)] : []; }
  return [];
}

/** Where a command works: its own `cd` first, else where the shell stands. */
export function worksIn(command: string, cwd: string): string {
  const to = /^\s*cd\s+(?:"([^"$`\n]+)"|'([^'\n]+)'|((?:[^\s"'$`;&|<>()\\]|\\.)+))\s*(?:&&|;|\n)/.exec(command);
  if (!to) return cwd;
  const dir = to[1] ?? to[2] ?? (/^[a-z]:\\/i.test(to[3]!) ? to[3]! : to[3]!.replace(/\\(.)/g, "$1"));
  // Git Bash writes D:\work as /d/work.
  return resolve(cwd, process.platform === "win32" ? dir.replace(/^\/([a-z])(?=\/|$)/i, "$1:") : dir);
}

/** Absolute paths, in the order the command names them. */
export function usedFiles(command: string, cwd: string): string[] {
  if (command.length > 4_000 || !MAYBE.test(command)) return [];
  const found = new Set<string>();
  let at = cwd, shown: string[] = [];
  // What a substitution prints is unknown, the command around it isn't.
  for (const segment of shellSegments(command.replace(/\$\([^()]*\)|`[^`]*`/g, "$_")) ?? []) {
    const fed = [...segment.text.matchAll(/(?<![<\d])<\s*([^\s<>|&;"'$]+)/g)].map((m) => resolve(at, m[1]!));
    const words = shellWords(segment.text.replace(/\d?>&\d|&?\d?>>?\s*[^\s&|;]+|(?<!<)<\s*[^\s<>]+/g, " "));
    while (words.length && BEFORE.test(words[0]!)) words.shift();
    const first = words[0] ?? "";
    if (first === "cd") { if (words.length !== 2 || words[1]!.includes("$")) break; at = resolve(at, words[1]!); continue; }
    const program = first.slice(first.lastIndexOf("/") + 1), args = words.slice(1);
    const files = usedBy(program, args, at);
    // A script started by its own path.
    if (first.includes("/") && !isTestFile(first)) files.push(resolve(at, first));
    if (/^(?:psql|mysql|mariadb|sqlite3|(?:ba|z)?sh)$/.test(program)) files.push(...fed, ...(segment.before === "|" ? shown : []));
    if (/^(?:kubectl|oc)$/.test(program) && segment.before === "|") files.push(...shown);
    shown = shownFiles(segment.text, at);
    for (const f of files) { if (found.size >= MAX_USED_FILES) return [...found]; if (kind(f) === "file") found.add(f); }
  }
  return [...found];
}
