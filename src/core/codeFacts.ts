/** What a file brings in, read from its text: packages it imports or lists in a manifest, container
 *  images, CI actions, Terraform providers and modules, Kubernetes resources, commands it runs.
 *
 *  Only places where a name really pulls something in are read, so a word in a comment, a text, a
 *  path or a document is never a fact. Reading is by line shape, not by a parser per language: a
 *  shape that isn't recognised gives no fact, and no fact means Hunch stays quiet. */
import { codeView, isProse, lineCode } from "./codeView.js";

export type FactKind =
  | "npm" | "pypi" | "go" | "composer" | "php" | "java" | "maven" | "gem" | "crate" | "nuget" | "hex" | "pub" | "swift" | "c"
  | "image" | "action" | "tf" | "chart" | "kind" | "cmd" | "sys" | "file" | "packagemanager" | "setting" | "host";
export interface Fact { kind: FactKind; name: string; /** Image tag or Kubernetes API. */ qual?: string }

/** What Git, Docker or a linter is told to leave alone is not used. */
const IGNORES = /(?:^|\/)\.\w+ignore$/i;
const LOCK = /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|deno\.lock|poetry\.lock|pdm\.lock|uv\.lock|pipfile\.lock|go\.sum|composer\.lock|gemfile\.lock|cargo\.lock|mix\.lock|pubspec\.lock|podfile\.lock|package\.resolved|packages\.lock\.json|gradle\.lockfile|\.terraform\.lock\.hcl|chart\.lock|flake\.lock)$/i;
const FOREIGN = /(?:^|\/)(?:node_modules|vendor|third_party|dist|\.git|\.hunch|\.hunch-cache|__snapshots__)\/|\.(?:min\.js|map|snap|svg|csv|ipynb|patch|diff)$/i;
/** A file whose words say nothing about what the project uses. */
/** Text files that hold packages, not prose. */
const PACKAGES_TXT = /(?:^|\/)(?:(?:requirements|constraints)(?![\w.-]*lock)[\w.-]*\.(?:txt|in)|requirements\/[\w.-]+\.(?:txt|in)|cmakelists\.txt)$/i;
/** Texts that some projects do not want as such: only that there is one counts. */
const BY_KIND = /\.(?:ipynb|mdx)$/i;
export const saysNothing = (file: string): boolean => (isProse(file) && !PACKAGES_TXT.test(file) && !BY_KIND.test(file)) || LOCK.test(file) || (FOREIGN.test(file) && !BY_KIND.test(file)) || IGNORES.test(file);

/** What an install leaves behind says which package manager ran, whatever is in it. */
const LOCK_OF: Readonly<Record<string, string>> = { "package-lock.json": "npm", "npm-shrinkwrap.json": "npm", "yarn.lock": "yarn", "pnpm-lock.yaml": "pnpm", "bun.lock": "bun", "bun.lockb": "bun" };
const lockOf = (file: string): string | undefined => (FOREIGN.test(file) ? undefined : LOCK_OF[base(file)]);

const ext = (f: string): string => (/\.([A-Za-z0-9]+)$/.exec(f)?.[1] ?? "").toLowerCase();
const base = (f: string): string => f.slice(f.lastIndexOf("/") + 1).toLowerCase();

const JS = new Set(["js", "jsx", "ts", "tsx", "mjs", "cjs", "mts", "cts", "vue", "svelte", "astro"]);
const JVM = new Set(["java", "kt", "kts", "scala", "groovy", "gradle", "sc"]);
const isYaml = (f: string): boolean => /\.(?:ya?ml|tpl)$/i.test(f);
const isDockerfile = (f: string): boolean => /(?:^|\/|\.)(?:dockerfile|containerfile)(?:\.[\w.-]+)?$/i.test(f);
const isShell = (f: string): boolean => /\.(?:sh|bash|zsh|ps1)$|(?:^|\/)(?:makefile|justfile|procfile|taskfile\.ya?ml)$|\.mk$/i.test(f);

/** Could a changed line hold a fact at all? Cheap, and lets most edits skip the reading. */
const CODE_HINT = /\b(?:import|require|require_once|from|use|using|extern|include|library|alias|new|load|script)\b|\blibs\.\w|\\\w|["'`]|=\s*:\w|^#!/;
export const mayHoldFacts = (file: string, lines: readonly string[]): boolean =>
  readable(file) && lines.some((l) => l.trim() && (!CODE_FILE.has(ext(file)) || CODE_HINT.test(l)));
/** Can facts come from this file at all? */
export const readable = (file: string): boolean => !saysNothing(file) || !!lockOf(file);
const CODE_FILE = new Set([...JS, ...JVM, "py", "pyi", "go", "rb", "rs", "php", "cs", "fs", "vb", "swift", "dart", "ex", "exs", "c", "h", "cc", "cpp", "hpp", "m", "r", "jl", "lua", "pl", "css", "scss", "html", "sql"]);

/** Source code: read from a parse of the whole file, or from single lines. */
export const isSource = (file: string): boolean => CODE_FILE.has(ext(file)) && !/^(?:setup|conanfile)\.py$|^build\.gradle|^settings\.gradle|^mix\.exs$|^package\.swift$/.test(base(file));

/** Everything `file` brings in. `text` is the whole file, or some of its lines (`part`). */
export function factsIn(file: string, text: string, part = false): Fact[] {
  const lock = lockOf(file);
  if (lock) return text && !part ? [{ kind: "packagemanager", name: lock }] : [];
  if (!text || saysNothing(file)) return [];
  const out: Fact[] = [];
  const name = base(file), e = ext(file);
  if (!part) out.push({ kind: "file", name: file.toLowerCase() });
  if (e === "ipynb") { notebook(text, part, out); return out; }
  if (BY_KIND.test(file)) return out;
  if (name === "package.json" || name === "deno.json" || name === "deno.jsonc") { fromPackageJson(text, part, out); return out; }
  if (name === "composer.json") { for (const m of text.matchAll(/"([a-z0-9_.-]+\/[a-z0-9_.-]+)"\s*:\s*"[^"]*\d|"([a-z0-9_.-]+\/[a-z0-9_.-]+)"\s*:\s*"(?:\*|dev-[^"]*)"/gi)) out.push({ kind: "composer", name: m[1] ?? m[2]! }); return out; }
  if (name.startsWith(".lintstagedrc")) { for (const m of text.replace(/(["'])[^"'\n]*\1\s*:/g, "").matchAll(/["']([^"'\n]+)["']/g)) commandFacts(m[1]!, out); return out; }
  if (e === "json" || e === "jsonc") { if (name === "manifest.json" || name === "angular.json") for (const m of text.matchAll(/"([^"\s]+\.(?:js|css|mjs))"/g)) shipped(m[1]!, out); return out; }
  const lines = CODE_FILE.has(e) && !part ? codeView(file, text).code : text.split(/\r?\n/).map((l) => lineCode(l, file));
  if (!manifest(file, name, e, lines, text, out)) {
    if (isDockerfile(file)) dockerfile(lines, out);
    else if (isYaml(file)) yaml(file, lines, out);
    else if (e === "tf" || e === "hcl" || e === "tofu") terraform(lines, out);
    else if (isShell(file)) for (const l of joined(lines)) commandFacts(l.replace(/^\t?[@-]*|^\w+:\s+(?=\S)/, ""), out);
    else code(e, lines, out);
  }
  const by = /^#!\s*\/usr\/bin\/env\s+(?:-S\s+)?(.+)/.exec(text);
  if (by) commandFacts(by[1]!, out);
  if (CODE_FILE.has(e)) for (const l of lines) for (const m of l.matchAll(CALLED)) if (!/^(?:www|docs?|blog|help|support|status|community|developers?|learn|forum|cdn|raw)\./.test(m[1]!)) out.push({ kind: "host", name: m[1]!.toLowerCase() });
  return out;
}

/** The code cells of a notebook, not its texts and outputs. A part is what an edit writes into a cell. */
function notebook(text: string, part: boolean, out: Fact[]): void {
  let lines = text.split(/\r?\n/), language = "python";
  if (part) lines = lines.filter((l) => !/^\s*(?:"|[{}[\]])/.test(l));
  else {
    try {
      const nb = JSON.parse(text) as { cells?: Array<{ cell_type?: string; source?: string | string[] }>; metadata?: { kernelspec?: { language?: string }; language_info?: { name?: string } } };
      language = nb.metadata?.language_info?.name ?? nb.metadata?.kernelspec?.language ?? language;
      lines = (nb.cells ?? []).filter((c) => c.cell_type === "code").flatMap((c) => [c.source ?? []].flat().join("").split("\n"));
    } catch { return; }
  }
  for (const l of lines) { const run = /^\s*[!%]\s*(\w.*)/.exec(l); if (run) commandFacts(run[1]!, out); }
  const e = ({ python: "py", r: "r", julia: "jl" } as Record<string, string | undefined>)[language.toLowerCase()];
  if (e) code(e, lines.map((l) => lineCode(l, `cell.${e}`)), out);
}

/** The address of a service, not of its website. */
const CALLED = /https?:\/\/((?:[\w-]+\.)+[a-z]{2,}\.[a-z]{2,}|(?:[\w-]+\.){2,}[a-z]{2,})(?=[/"'`:?]|$)/gi;

/** Shell lines with their continuations put back together. */
const joined = (lines: readonly string[]): string[] => lines.join("\n").replace(/\\\n\s*/g, " ").split("\n");

// ---- manifests ---------------------------------------------------------------

function fromPackageJson(text: string, part: boolean, out: Fact[]): void {
  const dep = (n: string): void => { if (n) out.push({ kind: "npm", name: n }); };
  let pkg: Record<string, unknown> | null = null;
  if (!part) { try { pkg = JSON.parse(text) as Record<string, unknown>; } catch { /* read by line */ } }
  if (pkg && typeof pkg === "object") {
    for (const s of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies", "imports"]) for (const [n, v] of Object.entries((pkg[s] as object | undefined) ?? {})) {
      dep(n);
      const alias = typeof v === "string" ? /^(?:npm|jsr):(@?[^@]+)/.exec(v) : null;
      if (alias) dep(alias[1]!);
    }
    for (const v of Object.values((pkg.scripts as object | undefined) ?? {})) if (typeof v === "string") commandFacts(v, out);
    const staged = pkg["lint-staged"];
    if (staged && typeof staged === "object") for (const v of Object.values(staged).flat()) if (typeof v === "string") commandFacts(v, out);
    if (typeof pkg.packageManager === "string") out.push({ kind: "packagemanager", name: pkg.packageManager.split("@")[0]! });
    return;
  }
  for (const l of text.split(/\r?\n/)) {
    const m = /^\s*"([^"]+)"\s*:\s*"([^"]*)"/.exec(l);
    if (!m) continue;
    if (m[1] === "packageManager") out.push({ kind: "packagemanager", name: m[2]!.split("@")[0]! });
    else if (/^(?:[\^~<>=*]|\d+[.\d]*(?:[-+]\S*)?$|npm:|workspace:|catalog:|latest$|file:|github:|git\+)/.test(m[2]!) && m[1] !== "version" && m[1] !== "node") dep(m[1]!);
    else if (/^(?:pre|post)?(?:test|build|start|dev|lint|format|check|watch|serve|e2e|release|deploy|typecheck|bench)(?::[\w:-]+)?$/.test(m[1]!)) commandFacts(m[2]!, out);
  }
}

function manifest(file: string, name: string, e: string, lines: readonly string[], text: string, out: Fact[]): boolean {
  const each = (kind: FactKind, re: RegExp): true => { for (const l of lines) for (const m of l.matchAll(re)) out.push({ kind, name: m[1]! }); return true; };
  if (name === "cmakelists.txt" || e === "cmake") return each("c", /^\s*(?:find_package|FetchContent_Declare)\s*\(\s*([A-Za-z][\w-]*)/gi);
  if (PACKAGES_TXT.test(file)) return each("pypi", /^\s*([A-Za-z][\w.-]*)(?=\s*(?:\[|[=<>!~;@]|$))/g);
  if (name === "pyproject.toml" || name === "pipfile" || name === "setup.cfg") {
    let section = "";
    for (const l of lines) {
      const s = /^\s*\[+\s*([^\]]+?)\s*\]+\s*$/.exec(l);
      if (s) { section = s[1]!; const tool = /^tool\.([\w-]+)/.exec(section); if (tool) out.push({ kind: "cmd", name: tool[1]! }); continue; }
      const listed = /^\s*(?:[\w-]+\s*=\s*\[\s*)?["']([A-Za-z][\w.-]*)\s*(?:\[[^\]]*\])?\s*(?:[=<>!~;@][^"']*)?["']\s*[,\]]/.exec(l);
      if (listed && !/^(?:tool\.(?!uv|poetry|pdm|hatch)|build-system)/.test(section)) for (const m of l.matchAll(/["']([A-Za-z][\w.-]*)\s*(?:\[[^\]]*\])?\s*(?:[=<>!~;@][^"']*)?["']/g)) out.push({ kind: "pypi", name: m[1]! });
      const keyed = /^\s*["']?([A-Za-z][\w.-]*)["']?\s*=\s*(?:["'][\^~=<>*\d]|\{.*\b(?:version|git|path|extras)\b)/.exec(l);
      if (keyed && !/^(?:version|python|python_version|requires-python|python_full_version|line-length|target-version)$/.test(keyed[1]!) && (!section || /dependencies|packages$/i.test(section))) out.push({ kind: "pypi", name: keyed[1]! });
      const backend = /^\s*build-backend\s*=\s*["']([\w.]+)/.exec(l);
      if (backend) out.push({ kind: "pypi", name: backend[1]! }, ...(/^\w+\.core\b/.test(backend[1]!) ? [{ kind: "pypi" as const, name: `${backend[1]!.split(".")[0]!}-core` }] : []));
    }
    return true;
  }
  if (name === "environment.yml" || name === "environment.yaml") return each("pypi", /^\s*-\s*([A-Za-z][\w.-]*)(?=\s*(?:[=<>]|$))/g);
  if (name === "go.mod") { // "// indirect": some other package brings it
    for (const l of text.split(/\r?\n/)) { const m = /^\s*(?:require\s+)?([\w.-]+\.[\w-]+\/\S+)\s+v\d/.exec(l); if (m && !/\/\/ indirect\b/.test(l)) out.push({ kind: "go", name: m[1]! }); }
    return true;
  }
  if (name === "gemfile" || name === "gems.rb" || e === "gemspec") return each("gem", /^\s*(?:gem|\w+\.add_(?:\w+_)?dependency)\s*\(?\s*["']([\w-]+)["']/g);
  if (name === "cargo.toml") {
    let deps = true;
    for (const l of lines) {
      const s = /^\s*\[([^\]]+)\]/.exec(l);
      if (s) { deps = /dependencies/.test(s[1]!); const own = /dependencies\.([\w-]+)$/.exec(s[1]!); if (own) out.push({ kind: "crate", name: own[1]! }); continue; }
      const m = deps ? /^\s*([A-Za-z][\w-]*)(?:\.workspace)?\s*=\s*(?:["'][\^~=<>*\d]|\{|true)/.exec(l) : null;
      if (m && !/^(?:version|edition|rust-version|resolver)$/.test(m[1]!)) out.push({ kind: "crate", name: m[1]! });
      // `features = ["native-tls-vendored"]` turns that library on inside another one.
      if (deps) for (const f of /\bfeatures\s*=\s*\[([^\]]*)\]/.exec(l)?.[1]?.matchAll(/["']([a-z]\w*(?:-\w+)+)["']/g) ?? []) out.push({ kind: "crate", name: f[1]!.replace(/-(?:vendored|alpn)$/, "") });
      const renamed = deps ? /\bpackage\s*=\s*["']([\w-]+)["']/.exec(l) : null;
      if (renamed) out.push({ kind: "crate", name: renamed[1]! });
    }
    return true;
  }
  if (name === "pom.xml") {
    const brought = text.replace(/<!--[\s\S]*?-->/g, "").replace(/<exclusions>[\s\S]*?<\/exclusions>/g, ""); // what is kept out isn't brought in
    for (const m of brought.matchAll(/<groupId>\s*([^<\s]+)\s*<\/groupId>\s*<artifactId>\s*([^<\s]+)/g)) out.push({ kind: "maven", name: `${m[1]}:${m[2]}` });
    for (const m of brought.matchAll(/<artifactId>\s*([^<\s]+)\s*<\/artifactId>/g)) out.push({ kind: "maven", name: m[1]! });
    return true;
  }
  if (/\.gradle(?:\.kts)?$/.test(name)) {
    each("maven", /["']([\w.-]+:[\w.-]+)(?::[^"']*)?["']/g);
    each("maven", /\bid\s*\(?\s*["']([\w.-]+)["']/g);
    // `implementation(libs.hilt.android)`: the version catalog's own name for it.
    for (const l of lines) for (const m of l.matchAll(/\(\s*libs\.(?!versions\b|bundles\b)(?:plugins\.)?([\w.]+)|\s+libs\.(?!versions\b|bundles\b)([\w.]+)\s*$/g)) out.push({ kind: "maven", name: (m[1] ?? m[2]!).replace(/\.get$/, "").replace(/[._]/g, "-").toLowerCase() });
    return true;
  }
  if (/\.versions\.toml$/.test(name)) {
    each("maven", /module\s*=\s*["']([\w.-]+:[\w.-]+)["']/g);
    each("maven", /\{(?:[^}]*,)?\s*id\s*=\s*["']([\w.-]+)["']/g);
    each("maven", /=\s*["']([A-Za-z][\w-]*(?:\.[\w-]+)+):\d[^"':]*["']/g); // a plugin and its version
    for (const l of lines) { const [group, own] = ["group", "name"].map((k) => new RegExp(`(?:^|[{,\\s])${k}\\s*=\\s*["']([\\w.-]+)["']`).exec(l)?.[1]); if (group) out.push({ kind: "maven", name: own ? `${group}:${own}` : group }); }
    return each("maven", /=\s*["']([\w.-]+:[\w.-]+):[^"']+["']/g);
  }
  if (/^(?:csproj|fsproj|vbproj|props|targets)$/.test(e) || name === "packages.config") { each("nuget", /<(?:PackageReference|PackageVersion|GlobalPackageReference)\s+(?:Include|Update)="([^"]+)"/g); return each("nuget", /<package\s+id="([^"]+)"/g); }
  if (name === "mix.exs") return each("hex", /\{\s*:(\w+)\s*,\s*(?:"|git:|github:|path:|only:)/g);
  if (name === "pubspec.yaml") return each("pub", /^\s{2,}([a-z][a-z0-9_]*)\s*:\s*(?:["']?[\^>=<\d]|any\b|$)/g);
  if (name === "podfile") return each("swift", /^\s*pod\s+["']([\w./+-]+)["']/g);
  if (name === "package.swift") return each("swift", /url:\s*["'][^"']*\/([\w.-]+?)(?:\.git)?["']/g);
  if (name === ".pre-commit-config.yaml") return each("cmd", /^\s*-?\s*(?:repo:\s*\S*\/|id:\s*)([\w.-]+?)(?:\.git)?\s*$/g);
  if (name === "brewfile") return each("sys", /^\s*(?:brew|cask)\s+["']([\w./@-]+)["']/g);
  if (name === "chart.yaml" || name === "requirements.yaml") { let deps = name === "requirements.yaml"; for (const l of lines) { if (/^dependencies:/.test(l)) deps = true; else if (/^\S/.test(l) && !/^-/.test(l)) deps = false; const m = /^\s*-?\s*name:\s*["']?([\w-]+)/.exec(l); if (deps && m) out.push({ kind: "chart", name: m[1]! }); } return true; }
  if (name === "procfile") { for (const l of lines) commandFacts(l.replace(/^\w+:\s*/, ""), out); return true; }
  return false;
}

// ---- containers, pipelines, infrastructure -------------------------------------

export function imageFact(ref: string): Fact | null {
  const r = ref.trim().replace(/^["']|["']$/g, "").replace(/@sha256:.*$/, "");
  if (!r || /^\$|[{}\s]/.test(r)) return null;
  const m = /^(.*?)(?::([\w][\w.-]*))?$/.exec(r)!;
  return m[1] ? { kind: "image", name: m[1].replace(/^(?:docker\.io|index\.docker\.io)\//, "").replace(/^library\//, "").toLowerCase(), ...(m[2] ? { qual: m[2].toLowerCase() } : {}) } : null;
}
/** Images every project pulls from Docker Hub under a bare name. */
export const OFFICIAL = /^(?:alpine|amazoncorretto|busybox|caddy|debian|docker|eclipse-temurin|elasticsearch|elixir|golang|gradle|haproxy|httpd|influxdb|kong|mariadb|maven|memcached|mongo|mysql|nats|nextcloud|nginx|node|openjdk|php|postgres|python|rabbitmq|redis|registry|ruby|rust|sonarqube|swift|tomcat|traefik|ubuntu|vault|wordpress|zookeeper)$/;
const image = (ref: string, out: Fact[]): void => {
  const f = imageFact(ref);
  if (!f) return;
  out.push(f);
  const [first = "", rest] = f.name.split("/");
  if (rest ? !/[.:]|^localhost$/.test(first) : OFFICIAL.test(first)) out.push({ kind: "image", name: `docker.io/${f.name}`, ...(f.qual ? { qual: f.qual } : {}) });
};

function dockerfile(lines: readonly string[], out: Fact[]): void {
  const stages = new Set<string>(), given = new Map<string, string>();
  const filled = (ref: string): string => ref.replace(/\$\{(\w+)(?::-([^}]*))?\}|\$(\w+)/g, (all, a?: string, other?: string, b?: string) => given.get((a ?? b)!) ?? other ?? all);
  for (const l of joined(lines)) {
    const arg = /^\s*ARG\s+(\w+)=["']?([^\s"']+)/i.exec(l);
    if (arg) { given.set(arg[1]!, arg[2]!); continue; }
    const from = /^\s*FROM\s+(?:--platform=\S+\s+)?(\S+)(?:\s+AS\s+(\S+))?/i.exec(l);
    if (from) { if (!stages.has(from[1]!.toLowerCase())) image(filled(from[1]!), out); if (from[2]) stages.add(from[2].toLowerCase()); continue; }
    const copy = /^\s*COPY\s+.*--from=(\S+)/i.exec(l);
    if (copy && /[/:]/.test(copy[1]!)) image(copy[1]!, out);
    const run = /^\s*(?:RUN|CMD|ENTRYPOINT|HEALTHCHECK\s+CMD)\s+(.*)$/i.exec(l);
    if (run) commandFacts(/^\s*\[/.test(run[1]!) ? run[1]!.replace(/[[\]",]+/g, " ") : run[1]!.replace(/--mount=\S+\s*/g, ""), out);
  }
}

function yaml(file: string, lines: readonly string[], out: Fact[]): void {
  const pipeline = /(?:^|\/)\.github\/|(?:^|\/)\.?(?:gitlab-ci|circleci|travis|drone|azure-pipelines|bitbucket-pipelines|buildkite|taskfile|cloudbuild)|\/pipeline\.ya?ml$|(?:^|\/)action\.ya?ml$/i.test(file);
  let api = "", kind = "", block = -1;
  const resource = (): void => { if (kind) out.push({ kind: "kind", name: kind, ...(api ? { qual: api } : {}) }); kind = api = ""; };
  for (const l of lines) {
    const indent = l.search(/\S/);
    if (indent < 0) continue;
    if (/^---/.test(l)) { resource(); continue; }
    if (block >= 0 && indent > block) { commandFacts(l.trim(), out); continue; }
    block = -1;
    const m = /^\s*(?:-\s+)?["']?([\w./-]+)["']?\s*:\s*(.*?)\s*$/.exec(l);
    if (!m) { const item = /^\s*-\s+(.+)$/.exec(l); if (item && pipeline) commandFacts(item[1]!.replace(/^["']|["']$/g, ""), out); continue; }
    const key = m[1]!, value = m[2]!.replace(/^["']|["']$/g, "");
    if (/^(?:run|script|command|before_script|after_script|cmd|cmds)$/i.test(key)) { if (/^[|>]/.test(value)) block = l.indexOf(key); else if (value) commandFacts(value.replace(/^\[|\]$/g, "").replace(/["'],\s*["']/g, " ").replace(/["']/g, ""), out); }
    else if (key === "image" || (key === "container" && pipeline)) image(value, out);
    else if (key === "repository" && /^[\w.-]+(?:\/[\w.-]+)*$/.test(value)) image(value, out);
    else if (key === "uses" || key === "orb") { if (/^docker:\/\//.test(value)) image(value.slice(9), out); else if (!/^\.\.?\//.test(value) && value.includes("/")) out.push({ kind: "action", name: value.split("@")[0]!.toLowerCase() }); }
    else if (SETTING_KEY.test(key)) setting(value, out);
    else if (key === "chart" && /^[\w./-]+$/.test(value)) out.push({ kind: "chart", name: value.split("/").pop()!.toLowerCase() });
    else if (indent === 0 && key === "apiVersion") { if (api && kind) resource(); api = value.toLowerCase(); }
    else if (indent === 0 && key === "kind") kind = value.toLowerCase();
    else if (!pipeline && key === "kind" && /^[A-Z]\w+$/.test(value) && /apiVersion/.test(lines.join("\n")) && indent === 0) kind = value.toLowerCase();
  }
  resource();
}

function terraform(lines: readonly string[], out: Fact[]): void {
  for (const l of lines) {
    let m = /^\s*(resource|provider|ephemeral)\s+"([\w-]+)"/.exec(l);
    if (m) { out.push({ kind: "tf", name: m[2]!.toLowerCase() }); continue; }
    // `enable_nat_gateway = true` makes one inside somebody else's module.
    m = /^\s*enable_(\w+)\s*=\s*true\b/.exec(l);
    if (m) { out.push({ kind: "tf", name: m[1]!.toLowerCase() }); continue; }
    // A managed database names its product here: `engine = "mysql"`.
    m = /^\s*engine\s*=\s*"([\w-]+)"/.exec(l);
    if (m) { out.push({ kind: "tf", name: m[1]!.toLowerCase() }); continue; }
    m = /^\s*(source|chart|image|image_uri|name)\s*=\s*"([^"]+)"/.exec(l);
    if (!m) { const req = /^\s*([\w-]+)\s*=\s*\{\s*(?:source|version)?/.exec(l); if (req && /source\s*=/.test(l)) out.push({ kind: "tf", name: req[1]!.toLowerCase() }); continue; }
    if (m[1] === "source") { if (!/^\.\.?\//.test(m[2]!)) out.push({ kind: "tf", name: m[2]!.toLowerCase().replace(/^registry\.\w+\.\w+\//, "") }); }
    else if (m[1] === "chart") out.push({ kind: "chart", name: m[2]!.split("/").pop()!.toLowerCase() });
    else if (m[1]!.startsWith("image")) image(m[2]!, out);
  }
}

// ---- commands ------------------------------------------------------------------

const RUNNERS = /^(?:npx|bunx|uvx|pipx\s+run|pnpm\s+(?:dlx|exec)|yarn\s+dlx|npm\s+exec|poetry\s+run|uv\s+run|pdm\s+run|hatch\s+run|pipenv\s+run|bundle\s+exec|python3?\s+-m|dotnet\s+tool\s+run)\s+(?:(?:--?[\w-]+(?:=\S+)?)\s+)*/;
const INSTALLS: ReadonlyArray<[RegExp, FactKind]> = [
  [/^(?:npm\s+(?:i|install|add)|yarn\s+(?:global\s+)?add|pnpm\s+(?:add|i|install)|bun\s+(?:add|i|install)|npx\s+expo\s+install|deno\s+add)\s+(.+)$/, "npm"],
  [/^(?:python3?\s+-m\s+)?(?:uv\s+)?pip3?\s+install\s+(.+)$/, "pypi"],
  [/^(?:uv\s+(?:add|tool\s+install)|poetry\s+add|pipenv\s+install|pdm\s+add|pipx\s+install|(?:conda|mamba)\s+install)\s+(.+)$/, "pypi"],
  [/^go\s+(?:get|install|run)\s+(?:-\S+\s+)*(\S+\.\w+\/\S+|(?<=(?:get|install)\s+).+)(?:\s.*)?$/, "go"], [/^cargo\s+(?:add|install)\s+(.+)$/, "crate"],
  [/^(?:gem\s+install|bundle\s+add)\s+(.+)$/, "gem"], [/^composer\s+(?:global\s+)?require\s+(.+)$/, "composer"],
  [/^dotnet\s+add\s+(?:\S+\s+)?package\s+(.+)$/, "nuget"], [/^(?:flutter|dart)\s+pub\s+add\s+(.+)$/, "pub"],
  [/^(?:brew\s+install|apt(?:-get)?\s+(?:-\S+\s+)*install|apk\s+add|(?:yum|dnf|microdnf)\s+(?:-\S+\s+)*install|pacman\s+-S\w*|choco\s+install)\s+(.+)$/, "sys"],
];
const VALUED = /^(?:-r|--requirement|-c|--constraint|-t|--target|--registry|--index-url|-i|--extra-index-url|--prefix|-C|--filter|-F|-w|--version|-v|--group|-G|--virtual)$/;

/** What one shell line installs or runs. */
export function commandFacts(line: string, out: Fact[] = []): Fact[] {
  for (const raw of splitCommands(line)) {
    let c = raw.trim().replace(/^[({]\s*/, "").replace(/^(?:if|then|else|elif|do|while|until|!)\s+/, "");
    for (let was = ""; was !== c;) { was = c; c = c.replace(/^(?:[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|\S*)\s+|(?:sudo|exec|time|nohup|env|cross-env|command|dotenv|xvfb-run|corepack)\s+(?:-\S+\s+)*)/, ""); }
    if (!c) continue;
    const install = INSTALLS.map(([re, kind]) => ({ m: re.exec(c), kind })).find((x) => x.m);
    if (install) {
      const args = install.m![1]!.split(/\s+/);
      for (let i = 0; i < args.length; i++) {
        const a = args[i]!.replace(/^["']|["']$/g, "");
        if (VALUED.test(a)) { i++; continue; }
        if (!a || /^[-.$/~<>|&]/.test(a) || a.includes("://")) continue;
        const name = install.kind === "npm" ? a.replace(/^npm:/, "").replace(/(?<=.)@[^/]*$/, "") : install.kind === "go" || install.kind === "crate" ? a.replace(/@.*$/, "") : a.replace(/(?:\[.*)?[=<>!~:;@^].*$|\[.*$/, "");
        if (/^[@\w]/.test(name)) out.push({ kind: install.kind, name });
      }
    }
    let m = /^(?:docker|podman|nerdctl)\s+(?:container\s+)?(?:run|pull|create)\s+(.+)$/.exec(c);
    if (m) { const ref = dockerRunImage(m[1]!); if (ref) image(ref, out); }
    m = /^helm\s+(?:install|upgrade|template|pull)\s+(.+)$/.exec(c);
    if (m) { const a = m[1]!.split(/\s+/).filter((x) => !x.startsWith("-")); const ref = a.find((x) => x.includes("/")); if (ref && !/^\.{0,2}\//.test(ref)) out.push({ kind: "chart", name: ref.split("/").pop()!.toLowerCase() }); }
    m = /^(?:npm\s+(?:create|init)|yarn\s+create|pnpm\s+create|bun\s+create)\s+(@?[\w./-]+)/.exec(c);
    if (m) out.push({ kind: "cmd", name: `create-${m[1]!.replace(/@.*/, "")}` });
    if (/^npm\s+(?:ci|install|i)(?:\s+-\S+)*\s*$/.test(c)) out.push({ kind: "cmd", name: "npm_install" });
    if (/^(?:kubectl|oc)\s+(?:[^\s'"]+\s+)*?(?:-k|--kustomize)[\s=]/.test(c)) out.push({ kind: "cmd", name: "kustomize" });
    if (/^docker\s+(?:swarm|stack)\s/.test(c)) out.push({ kind: "cmd", name: "docker_swarm" });
    // The tool a runner starts, and the runner itself.
    const runner = RUNNERS.exec(c);
    for (const part of runner ? [c, c.slice(runner[0].length)] : [c]) {
      const word = /^(?:\.\/)?(?:node_modules\/\.bin\/)?([\w][\w.@/+-]*)/.exec(part)?.[1];
      if (word && !/^\d/.test(word)) out.push({ kind: "cmd", name: (word.startsWith("@") ? word : word.split("/").pop()!).replace(/(?<=.)@.*$/, "").toLowerCase() });
      if (word && runner && /^(?:npx|bunx|pnpm|yarn|npm)/.test(c) && part !== c) out.push({ kind: "npm", name: /^@?[\w.-]+(?:\/[\w.-]+)?/.exec(part)![0] });
    }
  }
  return out;
}

/** Split on `;`, `&&`, `||`, `|` and `$(`, but not inside quotes. */
function splitCommands(line: string): string[] {
  const out: string[] = [];
  let cur = "", quote = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quote) { cur += ch; if (ch === quote) quote = ""; continue; }
    if (ch === "'" || ch === '"') { quote = ch; cur += ch; continue; }
    if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]!))) break;
    if (ch === ";" || ch === "|" || ch === "&" || ch === "\n" || (ch === "$" && line[i + 1] === "(")) { out.push(cur); cur = ""; if (ch === "$") i++; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

function dockerRunImage(args: string): string | null {
  const a = args.split(/\s+/);
  const bare = /^(?:-(?:it?|t|d|dit|itd|td|P|q)|--(?:rm|detach|interactive|tty|init|privileged|read-only|publish-all|quiet|no-healthcheck))$/;
  for (let i = 0; i < a.length; i++) {
    if (!a[i]) continue;
    if (!a[i]!.startsWith("-")) return a[i]!;
    if (!a[i]!.includes("=") && !bare.test(a[i]!)) i++;
  }
  return null;
}

// ---- source code ---------------------------------------------------------------

const JS_IMPORT = /(?<![\w$.])(?:(?:import|require|require\.resolve|import\.meta\.resolve|jest\.mock|vi\.mock)\s*\(\s*|(?:import|from)\s*)(["'`])([^"'`\n]+)\1/g;
/** An import opened on another line, or a line judged alone: only the shapes that can't be prose. */
function js(lines: readonly string[], out: Fact[]): void {
  for (const m of lines.join("\n").matchAll(JS_IMPORT)) {
    let spec = m[2]!;
    const cdn = /^https?:\/\/(?:esm\.sh|cdn\.skypack\.dev|esm\.run|cdn\.jsdelivr\.net\/npm|unpkg\.com|deno\.land\/x)\/(?:v\d+\/)?((?:@[^/@]+\/)?[^/@?]+)/.exec(spec);
    if (cdn) spec = cdn[1]!;
    spec = spec.replace(/^(?:npm|jsr):/, "").replace(/(?<=.)@[\^~\d][^/]*/, "");
    if (/^(?:[./~#]|@\/|https?:)/.test(spec) || /\s/.test(spec)) continue;
    out.push({ kind: "npm", name: spec });
  }
  // A script put into the page: `s.src = "https://static.hotjar.com/…"`.
  for (const l of lines) for (const m of l.matchAll(/\.src\s*=\s*["'`]https?:\/\/([\w.-]+\.\w+)\//g)) out.push({ kind: "npm", name: m[1]! });
}

/** What a framework is told to use by name: `queue_adapter = :delayed_job`, `QUEUE_CONNECTION=sqs`,
 *  `ENGINE: "django.db.backends.mysql"`. No package is named on such a line. */
const SETTING_KEY = /^(?:[\w.]*_)?(?:adapter|driver|engine|dialect|backend|worker_class|runner|transport)$|^(?:QUEUE|DB|CACHE|BROADCAST|SESSION)_CONNECTION$/i;
const setting = (value: string, out: Fact[]): void => {
  const v = /^[:"'`]?([a-z][\w.-]{2,})["'`]?$/i.exec(value.trim())?.[1];
  if (v) out.push({ kind: "setting", name: v.split(".").pop()!.toLowerCase() });
};

/** A library shipped as a file of its own: `vendor/jquery-3.7.1.min.js`. */
function shipped(path: string, out: Fact[]): void {
  const file = /([\w.-]+?)(?:[-.@]v?\d[\w.]*)?(?:[-.](?:min|slim|umd|bundle|prod|production|global|module|esm))*\.(?:js|css|mjs)$/i.exec(path.replace(/[?#].*$/, ""));
  if (file && file[1]!.length > 2) out.push({ kind: "npm", name: file[1]!.toLowerCase() });
}

function code(e: string, lines: readonly string[], out: Fact[]): void {
  for (const l of lines) { const m = /(?:^|[\s.{(,])["']?([A-Za-z_]\w*)["']?\s*(?:=>|[=:])\s*([:"'`]?[A-Za-z][\w.-]+["'`]?)\s*[,;})]*\s*$/.exec(l); if (m && SETTING_KEY.test(m[1]!) && (/^[:"'`]/.test(m[2]!) || e === "env" || !CODE_FILE.has(e))) setting(m[2]!, out); }
  const each = (kind: FactKind, re: RegExp): void => { for (const l of lines) for (const m of l.matchAll(re)) out.push({ kind, name: m[1]! }); };
  if (JS.has(e)) js(lines, out);
  if (e === "py" || e === "pyi") {
    for (const l of lines) {
      let m = /^\s*from\s+([A-Za-z_][\w.]*)\s+import\s+(.+)/.exec(l);
      if (m) { out.push({ kind: "pypi", name: m[1]! }); for (const n of m[2]!.replace(/[()]/g, "").split(",")) { const w = /^\s*(\w+)/.exec(n)?.[1]; if (w) out.push({ kind: "pypi", name: `${m[1]}.${w}` }); } continue; }
      m = /^\s*import\s+([A-Za-z_][\w., ]*)\s*;?\s*$/.exec(l);
      if (m) { for (const n of m[1]!.split(",")) { const w = /^\s*([A-Za-z_][\w.]*)/.exec(n)?.[1]; if (w) out.push({ kind: "pypi", name: w }); } continue; }
      m = /\b(?:import_module|__import__)\(\s*["']([\w.]+)["']/.exec(l);
      if (m) out.push({ kind: "pypi", name: m[1]! });
    }
  } else if (e === "go") {
    const block = lines.some((l) => /^\s*import\s*\(/.test(l));
    let inside = !block;
    for (const l of lines) {
      if (/^\s*import\s*\(/.test(l)) { inside = true; continue; }
      if (block && /^\s*\)/.test(l)) { inside = false; continue; }
      const m = /^\s*import\s+(?:[\w.]+\s+)?"([^"]+)"/.exec(l) ?? (inside ? /^\s*(?:[\w.]+\s+)?"([\w.-]+(?:\/[\w.~-]+)*)"\s*$/.exec(l) : null);
      if (m) out.push({ kind: "go", name: m[1]! });
    }
  } else if (JVM.has(e)) each("java", /^\s*import\s+(?:static\s+)?([A-Za-z_][\w.]*)/g);
  else if (e === "cs" || e === "fs" || e === "vb") each("nuget", /^\s*(?:global\s+)?(?:using(?:\s+static)?(?:\s+\w+\s*=)?|open|Imports)\s+([A-Za-z_][\w.]*)\s*;?\s*$/g);
  else if (e === "rb" || e === "rake" || e === "ru") {
    each("gem", /^\s*require\s*\(?\s*["']([\w/.-]+)["']/g);
    each("gem", /^\s*(?:include|extend|prepend)\s+([A-Z]\w*)/g);
    each("gem", /^\s*class\s+[\w:]+\s*<\s*([A-Z]\w*)/g);
  } else if (e === "rs") { each("crate", /^\s*(?:pub(?:\([^)]*\))?\s+)?use\s+(?:::)?([a-z_]\w*)/g); each("crate", /^\s*extern\s+crate\s+(\w+)/g); each("crate", /(?<![\w:])([a-z_]\w*)::/g); }
  else if (e === "php") {
    each("php", /^\s*use\s+(?:function\s+|const\s+)?\\?([A-Z]\w*(?:\\\w+)*)/g);
    each("php", /(?<![\w\\])\\([A-Z]\w*(?:\\\w+)*)(?=\s*(?:\(|::|\$|&|;|\{|\||,|\)))/g);
    each("php", /\bnew\s+\\?(?!class\b|static\b|self\b|parent\b)([A-Za-z]\w*(?:\\\w+)*)/g);
  } else if (e === "ex" || e === "exs") each("hex", /^\s*(?:alias|import|use|require)\s+([A-Z][\w.]*)/g);
  else if (e === "swift") each("swift", /^\s*(?:@\w+\s+)?import\s+(?:struct\s+|class\s+|func\s+)?([A-Za-z_]\w*)/g);
  else if (e === "dart") each("pub", /^\s*(?:import|export)\s+["']package:([\w]+)\//g);
  else if (["c", "h", "cc", "cpp", "hpp", "m"].includes(e)) each("c", /^\s*#\s*(?:include|import)\s*<([\w./+-]+)>/g);
  else if (e === "r") each("sys", /\b(?:library|require)\(\s*["']?(\w[\w.]*)/g);
  else if (e === "css" || e === "scss") { each("npm", /@(?:import|use|plugin)\s+(?:url\()?["']~?(@?[A-Za-z][\w./-]*)["']/g); for (const l of lines) if (/^\s*@tailwind\b/.test(l)) out.push({ kind: "npm", name: "tailwindcss" }); }
  if (e === "html" || e === "vue" || e === "php" || e === "erb" || e === "twig" || e === "htm" || e === "jsx" || e === "tsx" || e === "astro" || e === "hbs" || e === "ejs") {
    for (const l of lines) for (const m of l.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)=["']([^"']+)["']/gi)) {
      const path = m[1]!.replace(/[?#].*$/, "");
      const pkg = /(?:\/npm\/|unpkg\.com\/|\/ajax\/libs\/|esm\.sh\/)((?:@[\w.-]+\/)?[\w.-]+?)(?:@[^/]*)?(?:\/|$)/.exec(path);
      if (pkg) out.push({ kind: "npm", name: pkg[1]! });
      else shipped(path, out);
    }
  }
}
