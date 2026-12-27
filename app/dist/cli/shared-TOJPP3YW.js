import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  isKeyFile
} from "./shared-5TTIZPL7.js";

// src/core/codeFiles.ts
var EXTENSIONS = {
  TypeScript: "ts tsx mts cts",
  JavaScript: "js jsx mjs cjs",
  Python: "py pyi pyx pxd pyw",
  Go: "go",
  PHP: "php phtml",
  Elixir: "ex exs heex",
  Rust: "rs",
  Java: "java",
  Kotlin: "kt kts",
  Scala: "scala sc sbt",
  Groovy: "groovy gradle",
  Clojure: "clj cljs cljc",
  Ruby: "rb rake gemspec erb ru",
  "C#": "cs cshtml razor",
  "F#": "fs fsi fsx",
  "Visual Basic": "vb",
  C: "c h",
  "C++": "cc cpp cxx c++ hh hpp hxx ipp inl",
  "Objective-C": "m mm",
  Swift: "swift",
  Dart: "dart",
  Zig: "zig",
  Nim: "nim",
  D: "d",
  Crystal: "cr",
  "V/Verilog": "v",
  Odin: "odin",
  Ada: "adb ads",
  Fortran: "f f77 f90 f95 f03 f08",
  COBOL: "cob cbl cpy",
  Pascal: "pas dpr",
  Assembly: "s asm",
  CUDA: "cu cuh",
  Haskell: "hs lhs",
  OCaml: "ml mli",
  Elm: "elm",
  PureScript: "purs",
  ReasonML: "re rei",
  ReScript: "res resi",
  Erlang: "erl hrl",
  Gleam: "gleam",
  Lisp: "lisp lsp cl el",
  Scheme: "scm ss",
  Racket: "rkt",
  Perl: "pl pm t",
  Raku: "raku rakumod",
  Lua: "lua luau",
  Tcl: "tcl",
  R: "r",
  Julia: "jl",
  MATLAB: "mlx",
  Shell: "sh bash zsh fish ksh bats",
  PowerShell: "ps1 psm1 psd1",
  Batch: "bat cmd",
  AWK: "awk",
  Vimscript: "vim",
  SQL: "sql psql plsql",
  Solidity: "sol",
  Vyper: "vy",
  Move: "move",
  Cairo: "cairo",
  Apex: "apex trigger",
  VHDL: "vhd vhdl",
  SystemVerilog: "sv svh",
  GLSL: "glsl vert frag comp hlsl wgsl metal",
  Vue: "vue",
  Svelte: "svelte",
  Astro: "astro",
  CSS: "css scss sass less styl",
  Terraform: "tf hcl",
  Nix: "nix",
  Bicep: "bicep",
  "Protocol Buffers": "proto",
  Thrift: "thrift",
  GraphQL: "graphql gql",
  Prisma: "prisma",
  GDScript: "gd",
  Haxe: "hx",
  CoffeeScript: "coffee",
  CMake: "cmake",
  Starlark: "bzl star",
  Makefile: "mk",
  Just: "just",
  Config: "conf cfg cnf ini toml properties service socket timer cron crontab nginx vhost htaccess tpl tmpl j2 jinja jinja2 envrc xml plist",
  YAML: "yml yaml",
  JSON: "json jsonc json5",
  Rego: "rego",
  Cedar: "cedar",
  Notebook: "ipynb",
  Docker: "dockerfile containerfile",
  "Avro/FlatBuffers": "avsc fbs capnp",
  Jenkins: "jenkinsfile",
  MSBuild: "csproj fsproj vbproj props targets sln",
  CUE: "cue",
  Jsonnet: "jsonnet libsonnet",
  Dhall: "dhall",
  Puppet: "pp epp",
  OpenAPI: "raml wsdl xsd"
};
var NAMES = {
  dockerfile: "Docker",
  containerfile: "Docker",
  makefile: "Makefile",
  gnumakefile: "Makefile",
  "cmakelists.txt": "CMake",
  justfile: "Just",
  rakefile: "Ruby",
  gemfile: "Ruby",
  guardfile: "Ruby",
  podfile: "Ruby",
  fastfile: "Ruby",
  vagrantfile: "Ruby",
  brewfile: "Ruby",
  jenkinsfile: "Groovy",
  "build.bazel": "Starlark",
  tiltfile: "Starlark",
  caddyfile: "Config",
  crontab: "Config",
  procfile: "Config"
};
var INTERPRETERS = [
  [/^(?:ba|z|da|k|a|fi)?sh$/, "Shell"],
  [/^(?:python|pypy)[\d.]*$/, "Python"],
  [/^(?:node|nodejs|bun|deno|tsx|ts-node)$/, "JavaScript"],
  [/^j?ruby[\d.]*$/, "Ruby"],
  [/^perl[\d.]*$/, "Perl"],
  [/^php[\d.]*$/, "PHP"],
  [/^(?:lua|luajit)[\d.]*$/, "Lua"],
  [/^Rscript$/, "R"],
  [/^(?:g|m)?awk$/, "AWK"],
  [/^(?:tclsh|wish|expect)[\d.]*$/, "Tcl"],
  [/^(?:elixir|escript)$/, "Elixir"],
  [/^(?:runhaskell|runghc|stack)$/, "Haskell"],
  [/^(?:groovy|scala|kotlin|swift|julia|pwsh|racket|guile|osascript|make)$/, "script"]
];
var BY_EXTENSION = new Map(Object.entries(EXTENSIONS).flatMap(([name, list]) => list.split(" ").map((ext) => [ext, name])));
var base = (file) => file.slice(file.lastIndexOf("/") + 1);
var extension = (name) => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1) : "";
};
function shebangLanguage(firstLine) {
  const m = /^\uFEFF?#!\s*(\S+)(.*)$/.exec(firstLine.split(/\r?\n/, 1)[0] ?? "");
  if (!m) return null;
  let program = base(m[1]);
  if (program === "env") program = base(m[2].trim().split(/\s+/).find((word) => !word.startsWith("-") && !word.includes("=")) ?? "");
  return INTERPRETERS.find(([re]) => re.test(program))?.[1] ?? null;
}
function codeLanguage(file, firstLine = "") {
  const name = base(file);
  const known = Object.hasOwn(NAMES, name.toLowerCase()) ? NAMES[name.toLowerCase()] : name === "BUILD" || name === "WORKSPACE" ? "Starlark" : /^dockerfile\./i.test(name) ? "Docker" : /^makefile\./i.test(name) ? "Makefile" : null;
  const ext = extension(name).toLowerCase();
  return known ?? BY_EXTENSION.get(ext) ?? (ext ? null : shebangLanguage(firstLine));
}
var needsHead = (file) => MAY_BE_DATA.test(file) || !extension(base(file)) && codeLanguage(file) === null;
var MAY_BE_DATA = /\.(?:json|xml|sql|ipynb)$/i;
function looksLikeData(file, head) {
  if (!MAY_BE_DATA.test(file)) return false;
  if (/(?:^|\/)(?:__)?(?:fixtures?|testdata|mocks)(?:__)?\//i.test(file) || /^\uFEFF?\s*\[/.test(head) || /^[^\n]{300}/.test(head)) return true;
  return /\.sql$/i.test(file) && /^\s*(?:--[^\n]*\b(?:dump|HeidiSQL|phpMyAdmin)\b|PRAGMA foreign_keys\s*=\s*OFF|\/\*!\d+ )/im.test(head);
}
var NOT_WRITTEN_HERE = new RegExp([
  String.raw`(?:^|/)(?:node_modules|bower_components|vendor|third[_-]party|Pods|Carthage|\.yarn|\.venv|site-packages|dist|coverage|\.next|__snapshots__|\.terraform|\.idea)/`,
  String.raw`(?:^|/)(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|go\.sum|packages\.lock\.json|Package\.resolved|gradlew(?:\.bat)?|mvnw(?:\.cmd)?)$`,
  String.raw`(?:[.-]min|\.bundle)\.[^/.]+$|\.(?:lock|map|snap)$|\.lock\.(?:json|hcl|ya?ml)$|\.terraform\.lock\.hcl$`,
  String.raw`\.(?:generated|designer|freezed|pb|pb\.gw)\.[^/.]+$|\.gen\.(?:[cm]?[jt]sx?|go|rs|cs|dart)$|_(?:generated|pb2|pb2_grpc|pb)\.[^/.]+$|(?:^|/)zz_generated[^/]*$|\.pb\.(?:h|cc)$|\.g\.(?:cs|dart)$`
].join("|"), "i");
var isGeneratedPath = (file) => NOT_WRITTEN_HERE.test(file);
var ENV_EXAMPLE = /(?:^|\/)(?:\.env(?:\.[\w-]+)*\.(?:example|sample|template|dist|defaults?)|[\w-]+\.env\.(?:example|sample|template|dist)|(?:example|sample)\.env)$/i;
var isAuthored = (file, head = "") => ENV_EXAMPLE.test(file) || !isGeneratedPath(file) && !isKeyFile(file) && codeLanguage(file, head) !== null && !looksLikeData(file, head);
var SETTINGS = /\.(?:json[c5]?|toml|xml|ya?ml|cfg|ini|properties|gradle|kts|sbt|gemspec|\w+proj|props|targets|lock|mod|sum|txt)$|(?:^|\/)(?:Gemfile|\w*Dockerfile\w*|Podfile|Brewfile)$/i;
var MANIFEST = /(?:^|\/)(?:(?:package|composer|deno|bower|app)\.jsonc?|pubspec\.ya?ml|(?:cargo|pyproject|pipfile)(?:\.toml)?|[^/]*versions\.toml|gemfile|podfile|brewfile)$|\.(?:gradle|kts|sbt|gemspec|\w+proj|props|targets|lock|mod|sum|txt|xml)$/i;
var VERSION_LINE = /version|image|\btag\b|\brev(?:ision)?s?\b|release|\buses:|runs-on|build|sdk|\bFROM\b|digest|\bsha|chart/i;
var VERSION = /[\^~<>=]*v?\d+(?:\.[\dx*]+)*(?:[-.+]?(?:dev|a|b|rc|alpha|beta|pre|post|snapshot|final|release)[-.]?\d*)*(?:\.[\dx*]+)*/gi;
function withoutVersions(line, file) {
  const all = MANIFEST.test(file) || VERSION_LINE.test(line);
  return line.replace(/\b[0-9a-f]{40,}\b/g, "#").replace(VERSION, (m, at) => {
    if (all) return "#";
    const unit = /^(?:[KMGTP]i?B?|ms|s|m|h|d|w|%)(?![\w.])/i.test(line.slice(at + m.length));
    const parts = m.replace(/^[\^~<>=]*v?/i, "").split(".").length;
    return /^[\^~]|^[<>=]*v\d/i.test(m) || line[at - 1] === "@" || !unit && (parts === 3 || parts === 2 && !/^0\./.test(m)) ? "#" : m;
  }).replace(/\s+/g, "");
}
function onlyVersionsMoved(diff, written) {
  const count = { "+": [], "-": [] };
  let seen = false;
  for (const part of diff.split(/^(?=diff --git )/m)) {
    const file = (/^\+\+\+ b\/(.*?)\t?$/m.exec(part) ?? /^--- a\/(.*?)\t?$/m.exec(part))?.[1];
    if (!file || !written.has(file)) continue;
    if (!SETTINGS.test(file)) return false;
    seen = true;
    for (const line of part.slice(part.search(/^@@ /m)).split("\n")) count[line[0]]?.push(withoutVersions(line.slice(1), file));
  }
  const plain = (sign) => count[sign].filter(Boolean).sort().join("\n");
  return seen && plain("-") !== "" && plain("-") === plain("+");
}
var isBotBump = (body) => /^(?:Bumps |Updates? the requirements|This PR contains the following updates)|^updated-dependencies:/im.test(body);
function notebookSource(json) {
  try {
    const cells = JSON.parse(json).cells;
    return Array.isArray(cells) ? cells.map((c) => Array.isArray(c.source) ? c.source.join("") : String(c.source ?? "")).join("\n\n") + "\n" : null;
  } catch {
    return null;
  }
}

// src/core/testFiles.ts
var TEST_DIR = /(?:^|\/)(?:tests|__tests__|__mocks__|spec|specs|e2e|fixtures?|testdata|androidTest|[^/]*[._-](?:unit|integration)?tests?|[^/]+\.(?:[A-Za-z]+)?Tests?)\//i;
var TEST_FOLDER = /(?:^|\/)test\//i;
var MAIN_SOURCES = /(?:^|\/)src\/(?:main|\w+Main)\/.*\.(?:java|kt|scala|groovy)$|^(?:src|app)\/(?!.*\btests?\/).*\.php$/i;
var NAMING = [
  { ext: /^pyi?$/, name: /^(?:test_.*|.*_tests?|tests)$/, only: true },
  { ext: /^go$/, name: /_test$/, only: true },
  { ext: /^exs$/, name: /_test$/, only: true },
  { ext: /^ex$/, name: /(?!)/, only: true },
  { ext: /^rb$/, name: /(?:_test|_spec)$|^test_/, only: true },
  { ext: /^php$/, name: /.(?:Test|Tests|Cest|Spec)$/, only: true },
  { ext: /^phpt$/, name: /./, only: true },
  { ext: /^java$/, name: /.(?:Tests?|TestCase|IT|ITCase)$|^Test[A-Z]/, only: true },
  { ext: /^(?:kt|scala|groovy)$/, name: /.(?:Tests?|TestCase|IT|Spec|Suite)$|^Test[A-Z]/, only: true },
  { ext: /^(?:cs|fs|vb)$/, name: /.(?:Tests?|Specs?|Fixtures?|Facts)$/, only: true },
  { ext: /^swift$/, name: /.Tests?$/, only: true },
  { ext: /^(?:dart|clj|cljs|cljc|erl|gleam|hx)$/, name: /(?:_test|_tests|_SUITE)$/, only: true },
  { ext: /^(?:c|cc|cpp|cxx|m|mm|h|hpp)$/, name: /(?:[_-](?:tests?|unittests?)|.Tests?)$|^test[_-]/, only: false },
  { ext: /^(?:rs|zig|nim|cr|jl|r|lua|hs|ml)$/i, name: /(?:^|[_-])(?:tests?|spec)$|^test[_-]|.(?:Spec|Test)$/, only: false },
  { ext: /^ps1$/i, name: /\.Tests?$/i, only: true },
  { ext: /^(?:t|bats)$/, name: /./, only: false }
];
var PYTHON_LIKE = /\.(?:py|pyi|rb|ex|php)$/;
var split = (file) => {
  const base2 = file.slice(file.lastIndexOf("/") + 1), dot = base2.lastIndexOf(".");
  return dot > 0 ? { name: base2.slice(0, dot), ext: base2.slice(dot + 1) } : { name: base2, ext: "" };
};
var namedAsTest = (file) => {
  const { name, ext } = split(file), rule = NAMING.find((r) => r.ext.test(ext));
  if (/[._-](?:test|spec|cy|e2e|test-d)s?$/i.test(name) && (!rule || !rule.only)) return true;
  return rule ? rule.name.test(name) || (rule.only ? false : null) : null;
};
function isTestFile(file) {
  if (MAIN_SOURCES.test(file)) return false;
  const nested = PYTHON_LIKE.test(file) && !/^(?:tests?|spec)\//i.test(file);
  if (/^lib\//.test(file) && /\.ex$/.test(file)) return false;
  if (TEST_DIR.test(file) || TEST_FOLDER.test(file) && !nested) return true;
  if (/\.java$/.test(file)) return /.(?:Tests?|TestCase|IT)\.java$/.test(file);
  return namedAsTest(file) === true || /(?:^|\/)conftest\.py$/.test(file);
}
var NOT_RUNNABLE = /(?:^|\/)(?:fixtures?|testdata|__snapshots__|__mocks__|helpers?|utils?|support|types|stubs)\/|\.d\.ts$|\.(?:snap|json|md|mdx|txt|ya?ml|html|css|svg|png|lock)$/i;
function isRunnableTest(file) {
  if (!isTestFile(file)) return false;
  const named = namedAsTest(file);
  return named === true ? !/\.(?:snap|json|md|mdx|txt|ya?ml|html|css|svg|png|lock)$|(?:^|\/)(?:fixtures?|testdata|__snapshots__)\//i.test(file) : named === null && !NOT_RUNNABLE.test(file);
}
var MAX_FILES = 12;
var MAX_TESTS = 3;
var stem = (file) => split(file).name.replace(/^test[_-]/i, "").replace(/[._-](?:tests?|specs?|unittests?|test-d|cy|e2e)$/i, "").replace(/(?<=[a-z0-9])(?:Tests?|TestCase|Specs?|ITCase|IT|Suite|Cest)$/, "").toLowerCase();
var TEST_NAMES = [
  [/^py$/, (n) => [`test_${n}.py`, `${n}_test.py`]],
  [/^go$/, (n) => [`${n}_test.go`]],
  [/^ex$/, (n) => [`${n}_test.exs`]],
  [/^rb$/, (n) => [`${n}_test.rb`, `${n}_spec.rb`, `test_${n}.rb`]],
  [/^(?:php|java|kt|cs|swift)$/, (n) => [`${n}Test`, `${n}Tests`]],
  [/^[cm]?[jt]sx?$/, (n) => [`${n}.test`, `${n}.spec`]],
  [/^(?:dart|cc|cpp|c)$/, (n) => [`${n}_test`]]
];
function testOfSameName(file, exists) {
  const { name, ext } = split(file), names = TEST_NAMES.find(([re]) => re.test(ext))?.[1](name).map((n) => n.includes(".") && !/\.(?:test|spec)$/.test(n) ? n : `${n}.${ext}`);
  if (!names || /^(?:index|main|mod|init|__init__|app|utils?|types)$/i.test(name)) return void 0;
  const dir = file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : "", at = dir.split("/").filter(Boolean);
  const places = /* @__PURE__ */ new Set([dir, `${dir}/__tests__`, `${dir}/tests`, `${dir}/test`]);
  if (dir.includes("src/main/")) places.add(dir.replace("src/main/", "src/test/"));
  for (const root of ["tests", "test", "spec"]) for (let i = 0; i <= Math.min(at.length, 3); i++) places.add([root, ...at.slice(i)].join("/"));
  for (const place of places) for (const n of names) {
    const path = place.replace(/^\/+/, "") ? `${place.replace(/^\/+/, "")}/${n}` : n;
    if (exists(path)) return path;
  }
  return void 0;
}
function testsOf(targets, decisions, exists) {
  const wanted = new Set(targets.filter((t) => !isTestFile(t) && !/\.(?:mdx?|rst|adoc|txt)$/i.test(t)));
  const counts = /* @__PURE__ */ new Map();
  for (const d of wanted.size ? decisions : []) {
    if (d.status === "rejected" || d.related_files.length > MAX_FILES) continue;
    const files = [...new Set(d.related_files)], tests = files.filter(isRunnableTest);
    for (const file of tests.length ? files.filter((f) => wanted.has(f)) : []) {
      const seen = counts.get(file) ?? /* @__PURE__ */ new Map();
      for (const test of tests) seen.set(test, (seen.get(test) ?? 0) + 1);
      counts.set(file, seen);
    }
  }
  const found = /* @__PURE__ */ new Map();
  for (const [file, seen] of counts) {
    const same = (test) => stem(test) === stem(file) ? 1 : 0;
    const tests = [...seen].filter(([test]) => exists(test)).sort(([a, n], [b, m]) => same(b) - same(a) || m - n || (a < b ? -1 : 1)).slice(0, MAX_TESTS).map(([test]) => test);
    if (!tests.length) continue;
    const own = tests.some((t) => same(t)) ? void 0 : testOfSameName(file, exists);
    found.set(file, own ? [`${own} (same name)`, ...tests].slice(0, MAX_TESTS) : tests);
  }
  return found;
}
var testsLine = (file, tests) => `- Tests that changed together with ${file} before: ${tests.join(", ")}`;
function joinTestsLines(lines, tests) {
  const files = [...tests].filter(([file, own]) => lines.includes(testsLine(file, own)));
  if (files.length < 2) return [...lines];
  const apart = new Set(files.map(([file, own]) => testsLine(file, own)));
  return [...lines.filter((l) => !apart.has(l)), testsLine(files.map(([file]) => file).join(", "), [...new Set(files.flatMap(([, own]) => own))])];
}

// src/extractors/nativeTreeSitter.ts
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { basename, dirname, join, relative, sep } from "node:path";
var runtimeRequire = createRequire(import.meta.url);
var COPY_PREFIX = "hunch-tree-sitter-";
var CACHE_PREFIX = "hunch-tree-sitter-cache-";
var CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1e3;
var NATIVE_PACKAGES = [
  "tree-sitter",
  "tree-sitter-typescript",
  "tree-sitter-python",
  "tree-sitter-go",
  "tree-sitter-php",
  "tree-sitter-yaml",
  "tree-sitter-elixir"
];
var runtime = null;
var NativeTreeSitterLoadError = class extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "NativeTreeSitterLoadError";
  }
};
function isParserLoadError(e) {
  return e instanceof NativeTreeSitterLoadError || e?.name === "NativeTreeSitterLoadError";
}
function loadFailure(error) {
  if (error instanceof NativeTreeSitterLoadError) return error;
  const detail = error instanceof Error ? error.message : String(error);
  return new NativeTreeSitterLoadError(`native tree-sitter parser unavailable: ${detail}`, { cause: error });
}
function processIsAlive(pid) {
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}
function removeStaleCopies() {
  let entries;
  try {
    entries = readdirSync(tmpdir(), { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const match = new RegExp(`^${COPY_PREFIX}(\\d+)-`).exec(entry.name);
    if (!match || processIsAlive(Number(match[1]))) continue;
    try {
      rmSync(join(tmpdir(), entry.name), { recursive: true, force: true, maxRetries: 2 });
    } catch {
    }
  }
}
function environmentKey(packageName) {
  const { name } = runtimeRequire(`${packageName}/package.json`);
  return `${name.toUpperCase().replaceAll("-", "_")}_PREBUILD`;
}
function cacheRoot() {
  const uid = typeof process.getuid === "function" ? process.getuid() : null;
  let user = String(uid ?? "");
  if (!user) {
    try {
      user = userInfo().username;
    } catch {
      user = "user";
    }
  }
  const root = join(tmpdir(), `${CACHE_PREFIX}${user.replace(/[^A-Za-z0-9_.-]/g, "_")}`);
  mkdirSync(root, { recursive: true, mode: 448 });
  const st = lstatSync(root);
  if (!st.isDirectory() || st.isSymbolicLink()) throw new Error(`tree-sitter copy cache is not a directory: ${root}`);
  if (uid !== null && (st.uid !== uid || (st.mode & 18) !== 0)) {
    throw new Error(`tree-sitter copy cache is not private to this user: ${root}`);
  }
  return root;
}
function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}
function copyNativeBinding(packageName, root, nodeGypBuild) {
  const packageRoot = dirname(runtimeRequire.resolve(`${packageName}/package.json`));
  const source = nodeGypBuild.path(packageRoot);
  const bytes = readFileSync(source);
  const digest = sha256(bytes);
  const hashDir = join(root, digest.slice(0, 32));
  const packageCopy = join(hashDir, packageName);
  const normalized = source.replaceAll("\\", "/");
  const prebuild = /\/prebuilds\/([^/]+)\/[^/]+$/.exec(normalized);
  const destination = prebuild ? join(packageCopy, "prebuilds", prebuild[1], basename(source)) : join(packageCopy, "build", "Release", basename(source));
  const intact = () => {
    try {
      return sha256(readFileSync(destination)) === digest;
    } catch {
      return false;
    }
  };
  try {
    const now = /* @__PURE__ */ new Date();
    utimesSync(hashDir, now, now);
  } catch {
  }
  if (!intact()) {
    mkdirSync(dirname(destination), { recursive: true, mode: 448 });
    const partial = `${destination}.${process.pid}.${Date.now()}.tmp`;
    try {
      copyFileSync(source, partial);
      renameSync(partial, destination);
    } catch (error) {
      try {
        rmSync(partial, { force: true });
      } catch {
      }
      if (!intact()) throw error;
    }
    if (!intact()) throw new Error(`tree-sitter copy does not match its source: ${destination}`);
  }
  return packageCopy;
}
function pruneCache(root, keep) {
  let entries;
  try {
    entries = readdirSync(root, { withFileTypes: true });
  } catch {
    return;
  }
  const cutoff = Date.now() - CACHE_TTL_MS;
  for (const entry of entries) {
    if (!entry.isDirectory() || keep.has(entry.name)) continue;
    const dir = join(root, entry.name);
    try {
      if (statSync(dir).mtimeMs < cutoff) rmSync(dir, { recursive: true, force: true, maxRetries: 2 });
    } catch {
    }
  }
}
function loadNativeTreeSitter() {
  if (runtime) return runtime;
  try {
    return loadRuntime();
  } catch (error) {
    throw loadFailure(error);
  }
}
function loadRuntime() {
  const preloaded = Object.keys(runtimeRequire.cache).filter((path) => /(?:tree-sitter(?:-typescript|-python|-go|-php|-yaml|-elixir)?|tree_sitter(?:_[a-z]+)*_binding)\.node$/.test(path) && !new RegExp(`(?:^|[\\\\/])(?:${COPY_PREFIX}\\d+-|${CACHE_PREFIX})`).test(path));
  if (preloaded.length) {
    throw new Error(`tree-sitter native addon was loaded before Hunch could isolate it: ${preloaded.join(", ")}`);
  }
  removeStaleCopies();
  let root;
  let shared = true;
  try {
    root = cacheRoot();
  } catch {
    root = mkdtempSync(join(tmpdir(), `${COPY_PREFIX}${process.pid}-`));
    shared = false;
  }
  const previous = /* @__PURE__ */ new Map();
  const used = /* @__PURE__ */ new Set();
  try {
    const nodeGypBuild = runtimeRequire("node-gyp-build");
    for (const packageName of NATIVE_PACKAGES) {
      const key = environmentKey(packageName);
      previous.set(key, process.env[key]);
      const packageCopy = copyNativeBinding(packageName, root, nodeGypBuild);
      used.add(relative(root, packageCopy).split(sep)[0]);
      process.env[key] = packageCopy;
    }
    const Parser = runtimeRequire("tree-sitter");
    const languages = runtimeRequire("tree-sitter-typescript");
    const python = runtimeRequire("tree-sitter-python");
    const go = runtimeRequire("tree-sitter-go");
    const php = runtimeRequire("tree-sitter-php");
    const yaml = runtimeRequire("tree-sitter-yaml");
    const elixir = runtimeRequire("tree-sitter-elixir");
    runtime = { Parser, typescript: languages.typescript, tsx: languages.tsx, python, go, php: php.php, yaml, elixir };
  } finally {
    for (const [key, value] of previous) {
      if (value === void 0) delete process.env[key];
      else process.env[key] = value;
    }
  }
  if (shared) pruneCache(root, used);
  return runtime;
}

// src/extractors/languages.ts
import { basename as basename2 } from "node:path";
var TS_QUERY = `
  (function_declaration name: (identifier) @fn.name) @fn.def
  (generator_function_declaration name: (identifier) @fn.name) @fn.def
  (method_definition name: (property_identifier) @method.name) @method.def
  (class_declaration name: (type_identifier) @class.name) @class.def
  (interface_declaration name: (type_identifier) @iface.name) @iface.def
  (type_alias_declaration name: (type_identifier) @type.name) @type.def
  (variable_declarator
     name: (identifier) @arrow.name
     value: [(arrow_function) (function_expression)]) @arrow.def
  ;; Class-field arrows (\`handler = () => {}\`) are methods in every way that matters.
  (public_field_definition
     name: (property_identifier) @method.name
     value: [(arrow_function) (function_expression)]) @method.def
  (import_statement source: (string) @import.src)
  ;; require("./x") and dynamic import("./x") are imports too, when the specifier is literal.
  (call_expression function: (identifier) @_require arguments: (arguments . (string) @import.src .) (#eq? @_require "require"))
  (call_expression function: (import) arguments: (arguments . (string) @import.src .))
  (call_expression function: (identifier) @call.id)
  (call_expression function: (member_expression property: (property_identifier) @call.member))
  ;; Construction IS a call. Without these, \`new Foo()\` produced no edge at all, so
  ;; every class in a TS/JS repo had fan_in 0: blast radius before a constructor
  ;; change came back empty, and a \`not-calls\` conformance predicate over a class
  ;; could never see its own counterexample.
  (new_expression constructor: (identifier) @call.id)
  (new_expression constructor: (member_expression property: (property_identifier) @call.member))
`;
var TSX_QUERY = `${TS_QUERY}
  (jsx_opening_element name: (identifier) @call.id (#match? @call.id "^[A-Z]"))
  (jsx_self_closing_element name: (identifier) @call.id (#match? @call.id "^[A-Z]"))
  (jsx_opening_element name: (member_expression property: (property_identifier) @call.member))
  (jsx_self_closing_element name: (member_expression property: (property_identifier) @call.member))
`;
var TS_BINDING_QUERY = `
  (import_statement (import_clause (namespace_import (identifier) @bind.local)) source: (string) @bind.src)
  (import_statement (import_clause (named_imports (import_specifier !alias name: (identifier) @bind.name))) source: (string) @bind.src)
  (import_statement (import_clause (named_imports (import_specifier name: (identifier) @bind.name alias: (identifier) @bind.local))) source: (string) @bind.src)
  (variable_declarator
     name: (identifier) @bind.local
     value: (call_expression function: (identifier) @_require arguments: (arguments . (string) @bind.src .))
     (#eq? @_require "require"))
  (variable_declarator
     name: (identifier) @bind.local
     value: (await_expression (call_expression function: (import) arguments: (arguments . (string) @bind.src .))))
`;
var TS_BUILTIN_METHODS = /* @__PURE__ */ new Set([
  // arrays
  "map",
  "filter",
  "forEach",
  "reduce",
  "find",
  "findIndex",
  "some",
  "every",
  "includes",
  "push",
  "pop",
  "shift",
  "unshift",
  "slice",
  "splice",
  "concat",
  "join",
  "split",
  "flat",
  "flatMap",
  "indexOf",
  "lastIndexOf",
  "keys",
  "values",
  "entries",
  "sort",
  "reverse",
  "fill",
  "at",
  // Map / Set
  "get",
  "set",
  "has",
  "add",
  "delete",
  "clear",
  // Promise
  "then",
  "catch",
  "finally",
  "all",
  "race",
  "resolve",
  "reject",
  // object basics
  "toString",
  "valueOf",
  "toJSON",
  "hasOwnProperty",
  // strings
  "replace",
  "replaceAll",
  "trim",
  "trimStart",
  "trimEnd",
  "padStart",
  "padEnd",
  "startsWith",
  "endsWith",
  "toLowerCase",
  "toUpperCase",
  "charAt",
  "charCodeAt",
  "substring",
  "substr",
  "repeat",
  "match",
  "matchAll",
  // Function / RegExp / JSON / Date / Array / Object statics
  "call",
  "apply",
  "bind",
  "test",
  "exec",
  "now",
  "parse",
  "stringify",
  "from",
  "of",
  "isArray",
  "assign",
  // console
  "log",
  "error",
  "warn",
  "info",
  "debug"
]);
var TS_SHARED = {
  id: "typescript",
  query: TS_QUERY,
  defNodeTypes: /* @__PURE__ */ new Set([
    "function_declaration",
    "generator_function_declaration",
    "method_definition",
    "class_declaration",
    "interface_declaration",
    "type_alias_declaration",
    "variable_declarator",
    "public_field_definition"
  ]),
  defKindOf: {
    "fn.def": "function",
    "method.def": "method",
    "class.def": "class",
    "iface.def": "interface",
    "type.def": "type",
    "arrow.def": "function"
  },
  nameToDef: {
    "fn.name": "fn.def",
    "method.name": "method.def",
    "class.name": "class.def",
    "iface.name": "iface.def",
    "type.name": "type.def",
    "arrow.name": "arrow.def"
  },
  builtinMethods: TS_BUILTIN_METHODS,
  bindingQuery: TS_BINDING_QUERY,
  // ES2018 relaxed template literals: an INVALID escape (`\x` with no hex, `\u`
  // short, `\u{` unterminated) is legal inside a TAGGED template — the cooked
  // value is undefined and the raw text survives, which is the entire point of
  // String.raw`C:\Users\x`. tree-sitter-javascript never implemented that
  // relaxation and is identical through 0.25.0, so it emits an ERROR node inside
  // the template_string. In an UNTAGGED template the same escape IS a syntax
  // error, and the grammar models the two differently — a tagged template's
  // template_string hangs off a call_expression, an untagged one off whatever
  // consumes the value — so requiring that pair keeps genuine errors failing.
  toleratedErrorScopes: [{ node: "template_string", parentIs: "call_expression" }]
};
var TYPESCRIPT = {
  ...TS_SHARED,
  extensions: [".ts", ".mts", ".cts", ".js", ".mjs", ".cjs"],
  grammarKey: "ts",
  loadGrammar: () => loadNativeTreeSitter().typescript
};
var TSX = {
  ...TS_SHARED,
  extensions: [".tsx", ".jsx"],
  grammarKey: "tsx",
  loadGrammar: () => loadNativeTreeSitter().tsx,
  query: TSX_QUERY,
  // tree-sitter-javascript rejects a bare ampersand in JSX text even though JSX
  // accepts it (tree-sitter-javascript#366). The ERROR is a direct jsx_element
  // child and its text begins at the ampersand. Require both facts plus text that
  // cannot cross into a tag or expression; real JSX errors beside it remain fail-closed.
  toleratedErrorScopes: [
    ...TS_SHARED.toleratedErrorScopes,
    { node: "ERROR", parentIs: "jsx_element", textPattern: /^&[^<>{}]*$/u }
  ],
  // More than one bare ampersand can make the grammar collapse the entire TSX
  // tree instead of emitting the narrow ERROR above. `|` is accepted as JSX
  // text and has the same length; in JS/TS syntax it preserves ampersand
  // operators' arity, so malformed expressions remain malformed on the retry.
  parseErrorRecovery: (source) => source.replaceAll("&", "|")
};
var PY_QUERY = `
  ;; A class whose body directly holds a def (plain or decorated): the nested def is
  ;; a method. parse.ts keeps the first classification per node, so the generic
  ;; function pattern below does not reclassify it.
  (class_definition
     name: (identifier) @class.name
     body: (block [
       (function_definition name: (identifier) @method.name) @method.def
       (decorated_definition definition: (function_definition name: (identifier) @method.name) @method.def)
     ])) @class.def
  ;; Every class, including one with no directly-nested def: dataclasses, Exception
  ;; subclasses, Enums, TypedDicts and pydantic models are method-less by design and
  ;; were invisible to the entire graph (no symbol, no component, no edges), so
  ;; \`hunch why\` and blast radius came back empty for exactly the classes a refactor
  ;; breaks. parse.ts keys pendingDefs by node id and keeps the first classification,
  ;; so a class that ALSO matches the method-bearing pattern above is not duplicated.
  (class_definition name: (identifier) @class.name) @class.def
  (function_definition name: (identifier) @fn.name) @fn.def
  (import_statement name: (dotted_name) @import.src)
  (import_statement name: (aliased_import name: (dotted_name) @import.src))
  (import_from_statement module_name: [(dotted_name) (relative_import)] @import.src)
  (call function: (identifier) @call.id)
  (call function: (attribute attribute: (identifier) @call.member))
`;
var PY_BUILTIN_METHODS = /* @__PURE__ */ new Set([
  "get",
  "set",
  "keys",
  "values",
  "items",
  "pop",
  "popitem",
  "update",
  "setdefault",
  "copy",
  "clear",
  "append",
  "extend",
  "insert",
  "remove",
  "reverse",
  "sort",
  "count",
  "index",
  "add",
  "discard",
  "union",
  "intersection",
  "difference",
  "format",
  "join",
  "split",
  "rsplit",
  "splitlines",
  "strip",
  "lstrip",
  "rstrip",
  "startswith",
  "endswith",
  "replace",
  "find",
  "rfind",
  "lower",
  "upper",
  "title",
  "capitalize",
  "encode",
  "decode",
  "isdigit",
  "isalpha",
  "isalnum",
  "isspace",
  "read",
  "write",
  "close",
  "open",
  "readline",
  "readlines",
  "run",
  "wait",
  "poll",
  "communicate"
]);
var PY_BINDING_QUERY = `
  (import_statement name: (dotted_name) @bind.src)
  (import_statement name: (aliased_import name: (dotted_name) @bind.src alias: (identifier) @bind.local))
  (import_from_statement module_name: [(dotted_name) (relative_import)] @bind.src name: (dotted_name) @bind.name)
  (import_from_statement
     module_name: [(dotted_name) (relative_import)] @bind.src
     name: (aliased_import name: (dotted_name) @bind.name alias: (identifier) @bind.local))
`;
var PYTHON = {
  id: "python",
  extensions: [".py", ".pyi"],
  grammarKey: "python",
  loadGrammar: () => loadNativeTreeSitter().python,
  query: PY_QUERY,
  defNodeTypes: /* @__PURE__ */ new Set(["function_definition", "class_definition"]),
  defKindOf: { "fn.def": "function", "method.def": "method", "class.def": "class" },
  nameToDef: { "fn.name": "fn.def", "method.name": "method.def", "class.name": "class.def" },
  builtinMethods: PY_BUILTIN_METHODS,
  bindingQuery: PY_BINDING_QUERY,
  defaultBindingLocal: (src) => /^[A-Za-z_]\w*$/.test(src) ? src : null,
  joinSubmodule: (src, name) => src.endsWith(".") ? `${src}${name}` : `${src}.${name}`
};
var GO_QUERY = `
  (function_declaration name: (identifier) @fn.name) @fn.def
  (method_declaration name: (field_identifier) @method.name) @method.def
  ;; Specific type_spec shapes FIRST: parse.ts keeps the first classification a
  ;; node id receives (same mechanism the Python class patterns rely on), so a
  ;; struct/interface matches its specific pattern before the generic @type.def.
  (type_spec name: (type_identifier) @struct.name type: (struct_type)) @struct.def
  (type_spec name: (type_identifier) @iface.name type: (interface_type)) @iface.def
  (type_spec name: (type_identifier) @type.name) @type.def
  ;; \`type X = Y\` is a distinct type_alias node, not a type_spec.
  (type_alias name: (type_identifier) @type.name) @type.def
  (import_spec path: [(interpreted_string_literal) (raw_string_literal)] @import.src)
  (call_expression function: (identifier) @call.id)
  (call_expression function: (selector_expression field: (field_identifier) @call.member))
`;
var GO_BUILTIN_METHODS = /* @__PURE__ */ new Set([
  "Error",
  "String",
  "Read",
  "Write",
  "Close",
  "Len",
  "Cap",
  "Reset",
  "Bytes",
  "Text",
  "Scan",
  "Next",
  "Err",
  "Lock",
  "Unlock",
  "RLock",
  "RUnlock",
  "Done",
  "Add",
  "Wait",
  "Print",
  "Printf",
  "Println",
  "Sprintf",
  "Fprintf",
  "Errorf",
  "Fatal",
  "Fatalf",
  "Fatalln",
  "Log",
  "Logf",
  "Helper",
  "Run",
  "Parallel",
  "Skip",
  "Skipf",
  "Cleanup",
  "Get",
  "Set",
  "Delete",
  "Load",
  "Store",
  "Range",
  "Value",
  "Context",
  "Deadline",
  "Marshal",
  "Unmarshal",
  "Encode",
  "Decode",
  "Parse",
  "Format",
  "Sub",
  "Before",
  "After",
  "Join",
  "Split",
  "Contains",
  "Replace",
  "ReplaceAll",
  "TrimSpace",
  "ToLower",
  "ToUpper",
  "HasPrefix",
  "HasSuffix",
  "WriteString",
  "ReadString",
  "ReadAll",
  "Copy",
  "New",
  "Now",
  "Since",
  "Sleep",
  "Unix",
  "Exec",
  "Query",
  "QueryRow",
  "Begin",
  "Commit",
  "Rollback"
]);
var GO_BINDING_QUERY = `
  (import_spec name: (package_identifier) @bind.local path: [(interpreted_string_literal) (raw_string_literal)] @bind.src)
  (import_spec !name path: [(interpreted_string_literal) (raw_string_literal)] @bind.src)
`;
var GO = {
  id: "go",
  extensions: [".go"],
  grammarKey: "go",
  loadGrammar: () => loadNativeTreeSitter().go,
  query: GO_QUERY,
  defNodeTypes: /* @__PURE__ */ new Set(["function_declaration", "method_declaration", "type_spec", "type_alias"]),
  defKindOf: {
    "fn.def": "function",
    "method.def": "method",
    "struct.def": "class",
    "iface.def": "interface",
    "type.def": "type"
  },
  nameToDef: {
    "fn.name": "fn.def",
    "method.name": "method.def",
    "struct.name": "struct.def",
    "iface.name": "iface.def",
    "type.name": "type.def"
  },
  builtinMethods: GO_BUILTIN_METHODS,
  bindingQuery: GO_BINDING_QUERY,
  // Package name defaults to the last path segment (a `/vN` major-version suffix
  // names the segment before it); a non-identifier segment binds nothing.
  defaultBindingLocal: (src) => {
    const parts = src.split("/");
    const last = parts.length > 1 && /^v\d+$/.test(parts[parts.length - 1]) ? parts[parts.length - 2] : parts[parts.length - 1];
    return /^[A-Za-z_]\w*$/.test(last) ? last : null;
  }
};
var PHP_QUERY = `
  (namespace_definition name: (namespace_name) @namespace.name) @namespace.def
  (class_declaration name: (name) @class.name) @class.def
  (interface_declaration name: (name) @iface.name) @iface.def
  (trait_declaration name: (name) @trait.name) @trait.def
  (enum_declaration name: (name) @enum.name) @enum.def
  (function_definition name: (name) @fn.name) @fn.def
  (method_declaration name: (name) @method.name) @method.def

  ;; Keep whole namespace-use declarations so Composer resolution can retain
  ;; aliases, grouped imports, and function/const import modifiers.
  (namespace_use_declaration) @import.src
  ;; Static include/require expressions are resolved conservatively by the PHP
  ;; resolver. Dynamic expressions remain visible as unresolved, never guessed.
  [(include_expression) (include_once_expression)
   (require_expression) (require_once_expression)] @import.src

  (object_creation_expression [(name) (qualified_name)] @import.src)
  (scoped_call_expression scope: [(name) (qualified_name)] @import.src)

  (function_call_expression function: (name) @call.id)
  (function_call_expression function: (qualified_name) @call.id)
  (object_creation_expression [(name) (qualified_name)] @call.id)
  (scoped_call_expression name: (name) @call.member)
  (member_call_expression name: (name) @call.member)
  (nullsafe_member_call_expression name: (name) @call.member)

  (base_clause [(name) (qualified_name) (relative_name)] @relation.extends)
  (class_interface_clause [(name) (qualified_name) (relative_name)] @relation.implements)
  (use_declaration [(name) (qualified_name) (relative_name)] @relation.trait)
`;
var PHP_BUILTIN_METHODS = /* @__PURE__ */ new Set([
  "count",
  "strlen",
  "array_map",
  "array_filter",
  "array_reduce",
  "array_values",
  "array_keys",
  "in_array",
  "sprintf",
  "printf",
  "implode",
  "explode",
  "trim",
  "ltrim",
  "rtrim",
  "str_replace",
  "preg_match",
  "preg_replace",
  "json_encode",
  "json_decode",
  "getenv",
  "putenv",
  "class_exists",
  "interface_exists",
  "trait_exists",
  "method_exists",
  "property_exists",
  "is_array",
  "is_string",
  "is_int",
  "is_bool",
  "is_null",
  "assert",
  "call_user_func",
  "call_user_func_array"
]);
var PHP = {
  id: "php",
  extensions: [".php"],
  grammarKey: "php",
  loadGrammar: () => loadNativeTreeSitter().php,
  query: PHP_QUERY,
  defNodeTypes: /* @__PURE__ */ new Set([
    "namespace_definition",
    "class_declaration",
    "interface_declaration",
    "trait_declaration",
    "enum_declaration",
    "function_definition",
    "method_declaration"
  ]),
  defKindOf: {
    "namespace.def": "type",
    "class.def": "class",
    "iface.def": "interface",
    "trait.def": "trait",
    "enum.def": "enum",
    "fn.def": "function",
    "method.def": "method"
  },
  nameToDef: {
    "namespace.name": "namespace.def",
    "class.name": "class.def",
    "iface.name": "iface.def",
    "trait.name": "trait.def",
    "enum.name": "enum.def",
    "fn.name": "fn.def",
    "method.name": "method.def"
  },
  relationKindOf: {
    "relation.extends": { edgeType: "implements", label: "extends" },
    "relation.implements": { edgeType: "implements", label: "implements" },
    "relation.trait": { edgeType: "implements", label: "uses trait" }
  },
  builtinMethods: PHP_BUILTIN_METHODS,
  builtinFunctions: PHP_BUILTIN_METHODS
};
var YAML_QUERY = `
  (block_node (anchor (anchor_name) @anchor.name)) @anchor.def
  (flow_node (anchor (anchor_name) @anchor.name)) @anchor.def
  ;; An alias is a reference to its anchor.
  (alias (alias_name) @call.id)
  ;; The whole document gets a root symbol (named via fallbackDefName).
  (stream) @doc.def
`;
var YAML = {
  id: "yaml",
  extensions: [".yml", ".yaml", ".tpl"],
  grammarKey: "yaml",
  loadGrammar: () => loadNativeTreeSitter().yaml,
  query: YAML_QUERY,
  defNodeTypes: /* @__PURE__ */ new Set(["block_node", "flow_node"]),
  defKindOf: { "anchor.def": "variable", "doc.def": "file" },
  nameToDef: { "anchor.name": "anchor.def" },
  builtinMethods: /* @__PURE__ */ new Set(),
  referenceEdgeType: "references",
  // Most aliases sit outside their anchor's byte range, so without a root symbol
  // call attribution would drop them. The file's own name is the root.
  fallbackDefName: (file) => basename2(file),
  // Go/Jinja/Helm delimiters make a file invalid YAML until rendered. A `{{` not
  // preceded by `$` (GitHub Actions `${{ }}` is plain valid YAML) and a Jinja `{%`.
  templatingMarkers: [/(?<!\$)\{\{/u, /\{%/u],
  // `.tpl` files (Helm `_helpers.tpl`) are templates by convention, whatever they hold.
  alwaysTemplatedExtensions: [".tpl"]
};
var ELIXIR_DEF_KEYWORDS = /* @__PURE__ */ new Set([
  "defmodule",
  "defprotocol",
  "defimpl",
  "def",
  "defp",
  "defmacro",
  "defmacrop",
  "defguard",
  "defguardp",
  "defdelegate"
]);
var ELIXIR_QUERY = `
  (call target: (identifier) @_mod (arguments . (alias) @module.name) (#eq? @_mod "defmodule")) @module.def
  ;; \`defmodule __MODULE__.Sub\`: elixir.ts expands it against the enclosing module.
  (call
     target: (identifier) @_modx
     (arguments . (dot left: (identifier) @_self right: (alias)) @module.name)
     (#eq? @_modx "defmodule") (#eq? @_self "__MODULE__")) @module.def
  (call target: (identifier) @_proto (arguments . (alias) @proto.name) (#eq? @_proto "defprotocol")) @proto.def
  (call target: (identifier) @_impl (arguments . (alias) @impl.name) (#eq? @_impl "defimpl")) @impl.def
  (call
     target: (identifier) @_def
     (arguments . [
       (identifier) @fn.name
       (call target: (identifier) @fn.name)
       (binary_operator left: (identifier) @fn.name operator: "when")
       (binary_operator left: (call target: (identifier) @fn.name) operator: "when")
     ])
     (#match? @_def "^(def|defp|defmacro|defmacrop|defguard|defguardp|defdelegate)$")) @fn.def

  ;; Whole directive text: elixir.ts parses \`alias A.{B, C}\`, \`as:\` and __MODULE__.
  (call target: (identifier) @_dir (#match? @_dir "^(alias|import|require|use)$")) @import.src
  (call target: (identifier) @_ra (#eq? @_ra "alias")) @relation.alias
  (call target: (identifier) @_ri (#eq? @_ri "import")) @relation.import
  (call target: (identifier) @_rr (#eq? @_rr "require")) @relation.require
  (call target: (identifier) @_ru (#eq? @_ru "use")) @relation.use
  (struct (alias) @relation.struct)
  (unary_operator
     operand: (call target: (identifier) @_attr (arguments . (alias) @relation.behaviour))
     (#eq? @_attr "behaviour"))

  (call target: (identifier) @call.id)
  (call target: (dot left: (alias) right: (identifier) @call.member))
  ;; Only a \`__MODULE__\` qualifier expands (elixir.ts); variable field access stays inert.
  (call target: (dot left: (identifier) right: (identifier) @call.member))
`;
var ELIXIR_BUILTIN_FUNCTIONS = /* @__PURE__ */ new Set([
  ...ELIXIR_DEF_KEYWORDS,
  "alias",
  "import",
  "require",
  "use",
  "defstruct",
  "defexception",
  "defoverridable",
  "case",
  "cond",
  "with",
  "for",
  "try",
  "receive",
  "quote",
  "unquote",
  "unquote_splicing",
  "super",
  "fn",
  "doc",
  "moduledoc",
  "typedoc",
  "spec",
  "type",
  "typep",
  "opaque",
  "callback",
  "macrocallback",
  "impl",
  "behaviour",
  "derive",
  "enforce_keys",
  "dialyzer",
  "compile"
]);
function insideElixirModuleAttribute(node) {
  for (let cur = node.parent; cur; cur = cur.parent) {
    if (cur.type === "unary_operator" && cur.childForFieldName("operator")?.type === "@") return true;
  }
  return false;
}
var ELIXIR = {
  id: "elixir",
  extensions: [".ex", ".exs"],
  grammarKey: "elixir",
  loadGrammar: () => loadNativeTreeSitter().elixir,
  query: ELIXIR_QUERY,
  defNodeTypes: /* @__PURE__ */ new Set(["call"]),
  isDefNode: (node) => ELIXIR_DEF_KEYWORDS.has(node.childForFieldName("target")?.text ?? ""),
  defKindOf: { "module.def": "class", "proto.def": "interface", "impl.def": "class", "fn.def": "function" },
  nameToDef: { "module.name": "module.def", "proto.name": "proto.def", "impl.name": "impl.def", "fn.name": "fn.def" },
  relationKindOf: {
    "relation.alias": { edgeType: "references", label: "alias" },
    "relation.import": { edgeType: "references", label: "import" },
    "relation.require": { edgeType: "references", label: "require" },
    "relation.use": { edgeType: "references", label: "use" },
    "relation.struct": { edgeType: "references", label: "struct" },
    "relation.behaviour": { edgeType: "implements", label: "behaviour" }
  },
  builtinMethods: /* @__PURE__ */ new Set(),
  builtinFunctions: ELIXIR_BUILTIN_FUNCTIONS,
  memberCallsViaBindingsOnly: true,
  mergeAdjacentClauses: true,
  isInertCall: insideElixirModuleAttribute
};
var LANGUAGES = [TYPESCRIPT, TSX, PYTHON, GO, PHP, YAML, ELIXIR];
var CODE_EXTENSIONS = [...new Set(LANGUAGES.flatMap((l) => l.extensions))];
function languageFor(file) {
  return LANGUAGES.find((l) => l.extensions.some((ext) => file.endsWith(ext))) ?? null;
}
var PROSE_EXTENSIONS = [".md"];
function isSubstantive(file, head = "") {
  return isAuthored(file, head) || PROSE_EXTENSIONS.some((ext) => file.endsWith(ext) && !isGeneratedPath(file)) || languageFor(file) !== null && !isGeneratedPath(file) && !looksLikeData(file, head);
}

export {
  codeLanguage,
  needsHead,
  isGeneratedPath,
  isAuthored,
  onlyVersionsMoved,
  isBotBump,
  notebookSource,
  isTestFile,
  testsOf,
  testsLine,
  joinTestsLines,
  isParserLoadError,
  loadNativeTreeSitter,
  CODE_EXTENSIONS,
  languageFor,
  isSubstantive
};
