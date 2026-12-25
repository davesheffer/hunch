/** Which files a person writes to make the software what it is: code in any common language, and the infrastructure, data,
 *  interface, policy and design files around it, whether or not Hunch can parse them. */
import { isKeyFile } from "./redaction.js";

const EXTENSIONS: Record<string, string> = {
  TypeScript: "ts tsx mts cts", JavaScript: "js jsx mjs cjs", Python: "py pyi pyx pxd pyw", Go: "go", PHP: "php phtml", Elixir: "ex exs heex",
  Rust: "rs", Java: "java", Kotlin: "kt kts", Scala: "scala sc sbt", Groovy: "groovy gradle", Clojure: "clj cljs cljc", Ruby: "rb rake gemspec erb ru",
  "C#": "cs cshtml razor", "F#": "fs fsi fsx", "Visual Basic": "vb", C: "c h", "C++": "cc cpp cxx c++ hh hpp hxx ipp inl", "Objective-C": "m mm", Swift: "swift",
  Dart: "dart", Zig: "zig", Nim: "nim", D: "d", Crystal: "cr", "V/Verilog": "v", Odin: "odin", Ada: "adb ads", Fortran: "f f77 f90 f95 f03 f08", COBOL: "cob cbl cpy",
  Pascal: "pas dpr", Assembly: "s asm", CUDA: "cu cuh", Haskell: "hs lhs", OCaml: "ml mli", Elm: "elm", PureScript: "purs", ReasonML: "re rei", ReScript: "res resi",
  Erlang: "erl hrl", Gleam: "gleam", Lisp: "lisp lsp cl el", Scheme: "scm ss", Racket: "rkt", Perl: "pl pm t", Raku: "raku rakumod", Lua: "lua luau", Tcl: "tcl",
  R: "r", Julia: "jl", MATLAB: "mlx", Shell: "sh bash zsh fish ksh bats", PowerShell: "ps1 psm1 psd1", Batch: "bat cmd", AWK: "awk", Vimscript: "vim",
  SQL: "sql psql plsql", Solidity: "sol", Vyper: "vy", Move: "move", Cairo: "cairo", Apex: "apex trigger", VHDL: "vhd vhdl", SystemVerilog: "sv svh", GLSL: "glsl vert frag comp hlsl wgsl metal",
  Vue: "vue", Svelte: "svelte", Astro: "astro", CSS: "css scss sass less styl", Terraform: "tf hcl", Nix: "nix", Bicep: "bicep", "Protocol Buffers": "proto", Thrift: "thrift", GraphQL: "graphql gql", Prisma: "prisma",
  GDScript: "gd", Haxe: "hx", CoffeeScript: "coffee", CMake: "cmake", Starlark: "bzl star", Makefile: "mk", Just: "just",
  Config: "conf cfg cnf ini toml properties service socket timer cron crontab nginx vhost htaccess tpl tmpl j2 jinja jinja2 envrc xml plist", YAML: "yml yaml", JSON: "json jsonc json5", Rego: "rego", Cedar: "cedar",
  Notebook: "ipynb", Docker: "dockerfile containerfile", "Avro/FlatBuffers": "avsc fbs capnp", Jenkins: "jenkinsfile", MSBuild: "csproj fsproj vbproj props targets sln", CUE: "cue", Jsonnet: "jsonnet libsonnet", Dhall: "dhall", Puppet: "pp epp", OpenAPI: "raml wsdl xsd",
};
const NAMES: Record<string, string> = {
  dockerfile: "Docker", containerfile: "Docker", makefile: "Makefile", gnumakefile: "Makefile", "cmakelists.txt": "CMake", justfile: "Just",
  rakefile: "Ruby", gemfile: "Ruby", guardfile: "Ruby", podfile: "Ruby", fastfile: "Ruby", vagrantfile: "Ruby", brewfile: "Ruby",
  jenkinsfile: "Groovy", "build.bazel": "Starlark", tiltfile: "Starlark", caddyfile: "Config", crontab: "Config", procfile: "Config",
};
const INTERPRETERS: Array<[RegExp, string]> = [
  [/^(?:ba|z|da|k|a|fi)?sh$/, "Shell"], [/^(?:python|pypy)[\d.]*$/, "Python"], [/^(?:node|nodejs|bun|deno|tsx|ts-node)$/, "JavaScript"], [/^j?ruby[\d.]*$/, "Ruby"],
  [/^perl[\d.]*$/, "Perl"], [/^php[\d.]*$/, "PHP"], [/^(?:lua|luajit)[\d.]*$/, "Lua"], [/^Rscript$/, "R"], [/^(?:g|m)?awk$/, "AWK"], [/^(?:tclsh|wish|expect)[\d.]*$/, "Tcl"],
  [/^(?:elixir|escript)$/, "Elixir"], [/^(?:runhaskell|runghc|stack)$/, "Haskell"], [/^(?:groovy|scala|kotlin|swift|julia|pwsh|racket|guile|osascript|make)$/, "script"],
];
const BY_EXTENSION = new Map(Object.entries(EXTENSIONS).flatMap(([name, list]) => list.split(" ").map((ext) => [ext, name] as const)));

const base = (file: string): string => file.slice(file.lastIndexOf("/") + 1);
const extension = (name: string): string => { const dot = name.lastIndexOf("."); return dot > 0 ? name.slice(dot + 1) : ""; };

/** The language a `#!` line asks for, or null. */
export function shebangLanguage(firstLine: string): string | null {
  const m = /^\uFEFF?#!\s*(\S+)(.*)$/.exec(firstLine.split(/\r?\n/, 1)[0] ?? "");
  if (!m) return null;
  let program = base(m[1]!);
  if (program === "env") program = base(m[2]!.trim().split(/\s+/).find((word) => !word.startsWith("-") && !word.includes("=")) ?? "");
  return INTERPRETERS.find(([re]) => re.test(program))?.[1] ?? null;
}

/** The language of a file by its name, or by its first line when the name has no extension. Null when it is not source code. */
export function codeLanguage(file: string, firstLine = ""): string | null {
  const name = base(file);
  const known = Object.hasOwn(NAMES, name.toLowerCase()) ? NAMES[name.toLowerCase()]!
    : name === "BUILD" || name === "WORKSPACE" ? "Starlark" : /^dockerfile\./i.test(name) ? "Docker" : /^makefile\./i.test(name) ? "Makefile" : null;
  const ext = extension(name).toLowerCase();
  return known ?? BY_EXTENSION.get(ext) ?? (ext ? null : shebangLanguage(firstLine));
}

/** Only its first lines can tell what this file is: a script without an extension, or JSON, XML or SQL that may be data. */
export const needsHead = (file: string): boolean => MAY_BE_DATA.test(file) || (!extension(base(file)) && codeLanguage(file) === null);
const MAY_BE_DATA = /\.(?:json|xml|sql|ipynb)$/i;
/** A list of records, a database's own dump, or everything on one line: data someone exported, not a file someone wrote. */
export function looksLikeData(file: string, head: string): boolean {
  if (!MAY_BE_DATA.test(file)) return false;
  if (/(?:^|\/)(?:__)?(?:fixtures?|testdata|mocks)(?:__)?\//i.test(file) || /^\uFEFF?\s*\[/.test(head) || /^[^\n]{300}/.test(head)) return true;
  return /\.sql$/i.test(file) && /^\s*(?:--[^\n]*\b(?:dump|HeidiSQL|phpMyAdmin)\b|PRAGMA foreign_keys\s*=\s*OFF|\/\*!\d+ )/im.test(head);
}

const NOT_WRITTEN_HERE = new RegExp([
  String.raw`(?:^|/)(?:node_modules|bower_components|vendor|third[_-]party|Pods|Carthage|\.yarn|\.venv|site-packages|dist|coverage|\.next|__snapshots__|\.terraform|\.idea)/`,
  String.raw`(?:^|/)(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|go\.sum|packages\.lock\.json|Package\.resolved|gradlew(?:\.bat)?|mvnw(?:\.cmd)?)$`,
  String.raw`(?:[.-]min|\.bundle)\.[^/.]+$|\.(?:lock|map|snap)$|\.lock\.(?:json|hcl|ya?ml)$|\.terraform\.lock\.hcl$`,
  String.raw`\.(?:generated|designer|freezed|pb|pb\.gw)\.[^/.]+$|\.gen\.(?:[cm]?[jt]sx?|go|rs|cs|dart)$|_(?:generated|pb2|pb2_grpc|pb)\.[^/.]+$|(?:^|/)zz_generated[^/]*$|\.pb\.(?:h|cc)$|\.g\.(?:cs|dart)$`,
].join("|"), "i");

/** Lock files, vendored code and tool output: nobody wrote the change in them. */
export const isGeneratedPath = (file: string): boolean => NOT_WRITTEN_HERE.test(file);

/** The list of settings a project commits for others to fill in. Its change counts; its contents are not read, like any `.env`. */
const ENV_EXAMPLE = /(?:^|\/)(?:\.env(?:\.[\w-]+)*\.(?:example|sample|template|dist|defaults?)|[\w-]+\.env\.(?:example|sample|template|dist)|(?:example|sample)\.env)$/i;
/** A file whose change is worth remembering: someone wrote it, and it holds no keys. `head`: its first lines, for a file only they can tell. */
export const isAuthored = (file: string, head = ""): boolean => ENV_EXAMPLE.test(file) || !isGeneratedPath(file) && !isKeyFile(file) && codeLanguage(file, head) !== null && !looksLikeData(file, head);

const SETTINGS = /\.(?:json[c5]?|toml|xml|ya?ml|cfg|ini|properties|gradle|kts|sbt|gemspec|\w+proj|props|targets|lock|mod|sum|txt)$|(?:^|\/)(?:Gemfile|\w*Dockerfile\w*|Podfile|Brewfile)$/i;
/** Files that list packages: a bare number there is a version. */
const MANIFEST = /(?:^|\/)(?:(?:package|composer|deno|bower|app)\.jsonc?|pubspec\.ya?ml|(?:cargo|pyproject|pipfile)(?:\.toml)?|[^/]*versions\.toml|gemfile|podfile|brewfile)$|\.(?:gradle|kts|sbt|gemspec|\w+proj|props|targets|lock|mod|sum|txt|xml)$/i;
const VERSION_LINE = /version|image|\btag\b|\brev(?:ision)?s?\b|release|\buses:|runs-on|build|sdk|\bFROM\b|digest|\bsha|chart/i;
const VERSION = /[\^~<>=]*v?\d+(?:\.[\dx*]+)*(?:[-.+]?(?:dev|a|b|rc|alpha|beta|pre|post|snapshot|final|release)[-.]?\d*)*(?:\.[\dx*]+)*/gi;
/** A line with its version numbers blanked out. A limit, a port, a schedule or an address (`replicas: 4`, `512Mi`,
 *  `--port 443`, `0.5`) is a choice and stays. */
function withoutVersions(line: string, file: string): string {
  const all = MANIFEST.test(file) || VERSION_LINE.test(line);
  return line.replace(/\b[0-9a-f]{40,}\b/g, "#").replace(VERSION, (m, at: number) => {
    if (all) return "#";
    const unit = /^(?:[KMGTP]i?B?|ms|s|m|h|d|w|%)(?![\w.])/i.test(line.slice(at + m.length));
    const parts = m.replace(/^[\^~<>=]*v?/i, "").split(".").length;
    return /^[\^~]|^[<>=]*v\d/i.test(m) || line[at - 1] === "@" || (!unit && (parts === 3 || (parts === 2 && !/^0\./.test(m)))) ? "#" : m;
  }).replace(/\s+/g, "");
}
/** Among the files that count, settings and manifests moved version numbers and nothing else: a bump or a release, not a choice. */
export function onlyVersionsMoved(diff: string, written: ReadonlySet<string>): boolean {
  const count: Record<string, string[]> = { "+": [], "-": [] };
  let seen = false;
  for (const part of diff.split(/^(?=diff --git )/m)) {
    const file = (/^\+\+\+ b\/(.*?)\t?$/m.exec(part) ?? /^--- a\/(.*?)\t?$/m.exec(part))?.[1];
    if (!file || !written.has(file)) continue;
    if (!SETTINGS.test(file)) return false;
    seen = true;
    for (const line of part.slice(part.search(/^@@ /m)).split("\n")) count[line[0]!]?.push(withoutVersions(line.slice(1), file));
  }
  const plain = (sign: string): string => count[sign]!.filter(Boolean).sort().join("\n");
  return seen && plain("-") !== "" && plain("-") === plain("+");
}

/** A message a dependency bot wrote: release notes, not anyone's reason. */
export const isBotBump = (body: string): boolean => /^(?:Bumps |Updates? the requirements|This PR contains the following updates)|^updated-dependencies:/im.test(body);

/** The code and prose cells of a notebook, without outputs, run counts or metadata; null when it isn't one. */
export function notebookSource(json: string): string | null {
  try {
    const cells = (JSON.parse(json) as { cells?: Array<{ source?: string | string[] }> }).cells;
    return Array.isArray(cells) ? cells.map((c) => (Array.isArray(c.source) ? c.source.join("") : String(c.source ?? ""))).join("\n\n") + "\n" : null;
  } catch { return null; }
}
