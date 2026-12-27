import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  gitIgnored
} from "./shared-NGL7W2XQ.js";
import {
  sessionNote,
  sessionSince
} from "./shared-D43OX3CA.js";
import {
  HOOK_TOOL,
  isHunchHookCommand,
  isServerHook
} from "./shared-PIKYHWE6.js";
import {
  ensureCloneExclude
} from "./shared-Z326DIVC.js";
import {
  isNewerVersion
} from "./shared-NIY4H23U.js";
import {
  keepBom,
  withoutBom
} from "./shared-FW3IB3MV.js";
import {
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  HUNCH_VERSION
} from "./shared-KAUWAZWF.js";

// src/core/updatecheck.ts
var shouldCheckForUpdate = () => false;
var scheduleUpdateCheck = () => null;
var formatUpdateNotice = () => "";

// src/integrations/serverHooks.ts
import { spawnSync } from "node:child_process";
import { existsSync as existsSync2, lstatSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

// src/core/spawnCommand.ts
import { existsSync } from "node:fs";
import { posix, win32 } from "node:path";
function quoteForCmd(arg) {
  if (/[\r\n]/.test(arg)) throw new Error("a .cmd/.bat launcher cannot receive an argument containing a line break");
  if (arg !== "" && /^[A-Za-z0-9_\-.:/\\@+]+$/.test(arg)) return arg;
  let out = '"';
  let backslashes = 0;
  for (const ch of arg) {
    if (ch === "\\") {
      backslashes++;
      continue;
    }
    if (ch === '"') out += "\\".repeat(backslashes * 2) + '""';
    else if (ch === "%") out += "\\".repeat(backslashes * 2) + '"^%"';
    else out += "\\".repeat(backslashes) + ch;
    backslashes = 0;
  }
  return out + "\\".repeat(backslashes * 2) + '"';
}
function resolveSpawnCommand(command, options = {}) {
  const platform = options.platform ?? process.platform;
  const [cmd = "", ...args] = command;
  if (platform !== "win32") return { file: cmd, args, how: "direct" };
  const env = options.env ?? process.env;
  const exists = options.exists ?? existsSync;
  const execPath = options.execPath ?? process.execPath;
  const { join: join2, dirname: dirname2 } = platform === "win32" ? win32 : posix;
  if (/^(npm|npx)$/i.test(cmd)) {
    const script = join2(dirname2(execPath), "node_modules", "npm", "bin", `${cmd.toLowerCase()}-cli.js`);
    if (exists(script)) return { file: execPath, args: [script, ...args], how: "npm-cli" };
  }
  if (/[\\/]/.test(cmd) || /\.(exe|com)$/i.test(cmd)) return { file: cmd, args, how: "direct" };
  const pathExt = (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").map((e) => e.trim()).filter(Boolean);
  const dirs = (env.PATH ?? env.Path ?? "").split(";").map((d) => d.trim()).filter(Boolean);
  for (const dir of dirs) {
    for (const ext of ["", ...pathExt]) {
      const candidate = join2(dir, cmd + ext);
      if (!exists(candidate)) continue;
      if (/\.(cmd|bat)$/i.test(candidate)) {
        const line = [candidate, ...args].map(quoteForCmd).join(" ");
        return { file: env.ComSpec ?? "cmd.exe", args: ["/d", "/v:off", "/s", "/c", `"${line}"`], windowsVerbatimArguments: true, how: "cmd-shim" };
      }
      if (ext === "" && !/\.(exe|com)$/i.test(candidate)) continue;
      return { file: candidate, args, how: "pathext" };
    }
  }
  return { file: cmd, args, how: "direct" };
}

// src/integrations/serverHooks.ts
var READS_SERVER_HOOKS = "2.1.118";
var SAFE_SERVER_HOOKS = "2.1.354";
var HAS_HOOK_TOOL = "2.4.0";
var SERVER_HOOKS = {
  PreToolUse: "Bash|PowerShell",
  PostToolUse: "Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell|Skill|mcp__hunch__hunch_why|mcp__hunch__hunch_check_constraints",
  PostToolUseFailure: "Bash|PowerShell"
};
var COMMAND_BESIDE = { PreToolUse: "Edit|Write|MultiEdit|NotebookEdit|AskUserQuestion", PostToolUse: "AskUserQuestion" };
var FIELDS = ["hook_event_name", "session_id", "cwd", "transcript_path", "permission_mode", "tool_name", "tool_input", "tool_response", "tool_use_id", "prompt_id", "agent_id", "agent_type", "error", "is_interrupt"];
var serverHook = () => ({
  type: "mcp_tool",
  server: "hunch",
  tool: HOOK_TOOL,
  onFailure: "continue",
  input: Object.fromEntries(FIELDS.map((f) => [f, `\${${f}}`]))
});
var SETTINGS = [".claude", "settings.json"];
var LOCAL = [".claude", "settings.local.json"];
function settingsAt(root, parts) {
  try {
    const v = JSON.parse(withoutBom(readFileSync(join(root, ...parts), "utf8")));
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}
var entriesOf = (s, event) => {
  const e = s?.hooks?.[event];
  return Array.isArray(e) ? e : [];
};
var hooksOf = (entry) => Array.isArray(entry?.hooks) ? entry.hooks : [];
var ownCommand = (h) => typeof h?.command === "string" && isHunchHookCommand(h.command, false);
function usesServerHooks(root) {
  const s = settingsAt(root, SETTINGS);
  return Object.keys(SERVER_HOOKS).some((event) => entriesOf(s, event).some((e) => hooksOf(e).some(isServerHook)));
}
function claudeCodeVersion() {
  let said = process.env.HUNCH_CLAUDE_CODE_VERSION;
  if (said === void 0) {
    try {
      const run = resolveSpawnCommand(["claude", "--version"]);
      const r = spawnSync(run.file, run.args, { cwd: homedir(), encoding: "utf8", timeout: 1e4, windowsHide: true, stdio: ["ignore", "pipe", "ignore"], windowsVerbatimArguments: run.windowsVerbatimArguments });
      said = r.status === 0 ? r.stdout : "";
    } catch {
      said = "";
    }
  }
  return /^\s*(\d+\.\d+\.\d+)/.exec(said)?.[1] ?? null;
}
function bringsServer(root) {
  const servers = settingsAt(root, [".mcp.json"])?.mcpServers;
  const own = servers?.hunch;
  if (!own || own.disabled === true || !Array.isArray(own.args) || own.args.at(-1) !== "mcp") return false;
  const pin = /@davesheffer\/hunch@([0-9A-Za-z.+-]+)/.exec(own.args.join(" "))?.[1];
  if (pin && pin !== HUNCH_VERSION && isNewerVersion(HAS_HOOK_TOOL, pin)) return false;
  const off = settingsAt(root, SETTINGS)?.disabledMcpjsonServers;
  if (Array.isArray(off) && off.includes("hunch")) return false;
  const ignored = gitIgnored(root, [".mcp.json", ".claude/settings.json"]);
  return !ignored.includes(".mcp.json") || ignored.includes(".claude/settings.json");
}
function wantsServerHooks(root) {
  if (!bringsServer(root)) return false;
  const version = claudeCodeVersion();
  const used = usesServerHooks(root);
  return version ? !isNewerVersion(used ? READS_SERVER_HOOKS : SAFE_SERVER_HOOKS, version) : used;
}
function tooOldForSettings(root, client) {
  if (client?.name !== "claude-code" || !client.version || !isNewerVersion(READS_SERVER_HOOKS, client.version) || !usesServerHooks(root)) return "";
  return `
This Claude Code (${client.version}) is too old for this project's .claude/settings.json and reads nothing in it, neither hooks nor permissions: tell the user now to update it with \`claude update\`.`;
}
var HEARD = "via-server";
var noteServerHeard = (session) => {
  if (!heard.has(session) && sessionNote(session, HEARD, "1")) heard.add(session);
};
var heard = /* @__PURE__ */ new Set();
function projectCommand(root) {
  const s = settingsAt(root, SETTINGS);
  return ["SessionStart", "Stop"].flatMap((event) => entriesOf(s, event).flatMap(hooksOf)).find(ownCommand)?.command ?? null;
}
var isStandIn = (event, e) => {
  const own = hooksOf(e);
  return e?.matcher === SERVER_HOOKS[event] && own.length === 1 && ownCommand(own[0]);
};
function hasStandIn(root) {
  const s = settingsAt(root, LOCAL);
  return Object.keys(SERVER_HOOKS).some((event) => entriesOf(s, event).some((e) => isStandIn(event, e)));
}
function writeLocal(root, change) {
  const file = join(root, ...LOCAL);
  try {
    for (const path of [dirname(file), file]) if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) return false;
    const before = existsSync2(file) ? readFileSync(file, "utf8") : "";
    const s = before.trim() ? settingsAt(root, LOCAL) : {};
    if (!s || s.hooks !== void 0 && (!s.hooks || typeof s.hooks !== "object" || Array.isArray(s.hooks)) || Object.values(s.hooks ?? {}).some((v) => !Array.isArray(v))) return false;
    change(s);
    mkdirSync(dirname(file), { recursive: true });
    writeFileAtomic(file, keepBom(before, `${JSON.stringify(s, null, 2)}
`));
    return true;
  } catch {
    return false;
  }
}
function addStandIn(root) {
  const command = projectCommand(root), rel = LOCAL.join("/");
  if (!command) return false;
  if (existsSync2(join(root, ".git")) && !gitIgnored(root, [rel]).length) {
    ensureCloneExclude(root, [rel]);
    if (!gitIgnored(root, [rel]).length) return false;
  }
  return writeLocal(root, (s) => {
    s.hooks ??= {};
    for (const [event, matcher] of Object.entries(SERVER_HOOKS)) s.hooks[event] = [...entriesOf(s, event).filter((e) => !isStandIn(event, e)), { matcher, hooks: [{ type: "command", command }] }];
  });
}
function dropStandIn(root) {
  if (!hasStandIn(root)) return;
  writeLocal(root, (s) => {
    for (const event of Object.keys(SERVER_HOOKS)) {
      const kept = entriesOf(s, event).filter((e) => !isStandIn(event, e));
      if (kept.length) s.hooks[event] = kept;
      else delete s.hooks[event];
    }
    if (!Object.keys(s.hooks).length) delete s.hooks;
  });
}
function dropNeedlessStandIn(root) {
  if (hasStandIn(root) && !usesServerHooks(root) && projectCommand(root)) dropStandIn(root);
}
var STARTING_MS = 1e4;
function unheardTools(root, session, transcript) {
  if (!session || !transcript || process.env.HUNCH_BY_PLUGIN || process.env.HUNCH_HOOK_DEDUP === "0") return null;
  if (sessionNote(session, HEARD) || !usesServerHooks(root) || hasStandIn(root)) return null;
  const since = sessionSince(session), found = { shell: false, gone: false };
  let ran = false;
  try {
    for (const line of readFileSync(transcript, "utf8").split("\n")) {
      if (!line.includes('"tool_use"') || !/"name":"(?:Bash|PowerShell|Edit|Write|MultiEdit|NotebookEdit)"/.test(line)) continue;
      const row = JSON.parse(line);
      const at = Date.parse(row.timestamp ?? "");
      if (row.type !== "assistant" || !since || !(at >= since) || !Array.isArray(row.message?.content)) continue;
      const names = row.message.content.filter((c) => c?.type === "tool_use").map((c) => c.name ?? "");
      if (!names.some((n) => /^(?:Bash|PowerShell|Edit|Write|MultiEdit|NotebookEdit)$/.test(n))) continue;
      ran = true;
      found.shell ||= names.some((n) => n === "Bash" || n === "PowerShell");
      found.gone ||= at - since > STARTING_MS;
    }
  } catch {
    return null;
  }
  return ran ? found : null;
}

// src/core/testRunners.ts
var TASK = String.raw`(?:t|tests?|spec|check|verify|ci|unit|e2e|integration)(?:[:_\-.][\w:.\-]+)?`;
var RUNNERS = [
  // JavaScript, TypeScript
  ["test", new RegExp(String.raw`^(?:npm|pnpm|yarn|bun)\s+(?:(?:-\S+|--filter\s+[^\s-]\S*|--prefix\s+[^\s-]\S*|-C\s+[^\s-]\S*|-w\s+[^\s-]\S*|workspace\s+\S+|-r)\s+)*(?:run(?:-script)?\s+)?(?:t|tests?|spec|e2e|test[:_\-.][\w:.\-]+)(?:\s|$)`)],
  ["check", /^(?:npm|pnpm|yarn|bun)\s+(?:(?:-\S+|--filter\s+[^\s-]\S*|--prefix\s+[^\s-]\S*|-C\s+[^\s-]\S*|-w\s+[^\s-]\S*|workspace\s+\S+|-r)\s+)*(?:run(?:-script)?\s+)?(?:typecheck|type-check|types|check|verify|lint|build)(?:[:\-][\w:-]+)?(?:\s|$)/],
  ["test", /^(?:vitest|jest|mocha|ava|jasmine|karma\s+start|tap|qunit|playwright\s+test|cypress\s+run|tsx\s+--test|ng\s+test|react-scripts\s+test|web-test-runner|wtr|nx\s+(?:run\s+\S+:test|test|affected.*\btest\b)|turbo\s+(?:run\s+)?test)(?:\s|$)/],
  ["check", /^(?:tsc|vue-tsc|svelte-check|eslint|biome|oxlint|nx\s+(?:lint|build)|turbo\s+(?:run\s+)?(?:lint|build|typecheck))(?:\s|$)/],
  ["test", /^node(?:\s+-[\w-]+(?:=\S+)?|\s+(?:--import|--require|-r|--loader)\s+[^\s-]\S*)*\s+--test(?:\s|$)/],
  ["check", /^node(?:\s+-[\w-]+(?:=\S+)?|\s+(?:--import|--require|-r|--loader)\s+[^\s-]\S*)*\s+--check(?:\s|$)/],
  ["test", /^(?:deno|bun)\s+test(?:\s|$)/],
  ["check", /^deno\s+(?:check|lint)(?:\s|$)/],
  // Python
  ["test", /^(?:pytest|py\.test|tox|nox|nosetests|nose2|behave|green|hatch\s+(?:run\s+)?test|coverage\s+run\s+-m\s+(?:pytest|unittest))(?:\s|$)/],
  ["test", /^python[\d.]*\s+(?:-\S+\s+)*(?:-m\s+(?:pytest|unittest|nose2|tox|nox|coverage\s+run\s+-m\s+(?:pytest|unittest))|(?:\S*\/)?(?:manage\.py\s+test|runtests\.py))(?:\s|$)/],
  ["check", /^(?:python[\d.]*\s+-m\s+)?(?:ruff(?:\s+check)?|mypy|pyright|basedpyright|flake8|pylint)(?:\s|$)/],
  ["check", /^python[\d.]*\s+-m\s+(?:py_compile|compileall)(?:\s|$)/],
  // Go, Rust, C, C++, Zig, Swift
  ["test", /^(?:go\s+test|gotestsum|ginkgo)(?:\s|$)/],
  ["check", /^(?:go\s+(?:vet|build)|golangci-lint\s+run|staticcheck)(?:\s|$)/],
  ["test", /^cargo\s+(?:\+\S+\s+)?(?:test|t|nextest\s+run|llvm-cov)(?:\s|$)/],
  ["check", /^cargo\s+(?:\+\S+\s+)?(?:check|c|clippy|build|b)(?:\s|$)/],
  ["test", /^(?:ctest|meson\s+test|bazel(?:isk)?\s+(?:-\S+\s+)*(?:test|coverage)|buck2?\s+test|zig\s+(?:build\s+)?test|swift\s+test|xcodebuild\s+(?:.*\s)?test|xcodebuild\s+(?:.*\s)?test-without-building)(?:\s|$)/],
  ["check", /^(?:cmake\s+--build|bazel(?:isk)?\s+build|zig\s+build|swift\s+build|xcodebuild\s+(?:.*\s)?build)(?:\s|$)/],
  // JVM
  ["test", /^(?:mvn|mvnw|mvnd)\s+(?:.*\s)?(?:test|verify|install|package|surefire:test|failsafe:\S+)(?:\s|$)/],
  ["check", /^(?:mvn|mvnw|mvnd)\s+(?:.*\s)?(?:compile|test-compile|checkstyle:check|spotless:check)(?:\s|$)/],
  ["test", /^(?:gradle|gradlew)\s+(?:.*\s)?(?:\S*:)?(?:test\w*|check|build|\w+Test)(?:\s|$)/],
  ["check", /^(?:gradle|gradlew)\s+(?:.*\s)?(?:\S*:)?(?:compile\w+|classes|lint\w*|spotlessCheck|detekt|ktlintCheck)(?:\s|$)/],
  ["test", /^(?:sbt\s+(?:.*[\s"'])?(?:\S*\/)?test(?:Only|Quick)?\b|mill\s+\S*test\S*|lein\s+(?:test|midje)|clj(?:ure)?\s+-[MX]:\S*test\S*|ant\s+test)(?:.*)$/],
  ["check", /^sbt\s+(?:.*[\s"'])?compile\b/],
  // PHP, Ruby, .NET
  ["test", /^(?:php[\d.]*\s+(?:-[dc]\s+[^\s-]\S*\s+|-\S+\s+)*)?(?:\S*\/)?(?:phpunit(?:\.phar)?|paratest|pest|codecept\s+run|behat|phpspec\s+run|sail\s+(?:test|pest|phpunit|artisan\s+test))(?:\s|$)/],
  ["test", /^php[\d.]*\s+(?:-[dc]\s+[^\s-]\S*\s+|-\S+\s+)*(?:artisan\s+test|(?:\S*\/)?run-tests\.php)(?:\s|$)/],
  ["test", /^composer\s+(?:run(?:-script)?\s+)?(?:tests?|check|ci|phpunit|pest)(?:[:\-][\w:-]+)?(?:\s|$)/],
  ["check", /^(?:composer\s+(?:run(?:-script)?\s+)?(?:lint|analy[sz]e|phpstan|psalm)|phpstan\s+analy[sz]e|psalm|php[\d.]*\s+-l)(?:\s|$)/],
  ["test", /^(?:rspec|cucumber|minitest|m|rails\s+(?:test|spec)|(?:rake|rails)\s+(?:test|spec)(?::[\w:]+)?|rake$)(?:\s|$)/],
  ["test", /^ruby\s+(?:-\S+\s+)*(?:\S*\/)?(?:test\/\S+|\S+_(?:test|spec)\.rb|test_\S+\.rb)(?:\s|$)/],
  ["check", /^(?:rubocop|standardrb|srb\s+tc|ruby\s+-c)(?:\s|$)/],
  ["test", /^(?:dotnet\s+(?:test|vstest)|(?:\S*\/)?(?:nunit3?-console|xunit\.console|vstest\.console)(?:\.exe)?)(?:\s|$)/i],
  ["check", /^(?:dotnet\s+(?:build|msbuild)|msbuild)(?:\s|$)/i],
  // Elixir, Erlang, Dart, Haskell, OCaml, others
  ["test", /^(?:mix\s+(?:do\s+.*)?(?:test(?:\.\w+)?|espec)|rebar3\s+(?:eunit|ct|proper)|gleam\s+test)(?:\s|$)/],
  ["check", /^(?:mix\s+(?:compile|credo|dialyzer)|rebar3\s+(?:compile|dialyzer)|gleam\s+(?:check|build))(?:\s|$)/],
  ["test", /^(?:dart\s+(?:run\s+)?test|flutter\s+test|melos\s+(?:run\s+)?test)(?:\s|$)/],
  ["check", /^(?:dart|flutter)\s+analyze(?:\s|$)/],
  ["test", /^(?:stack\s+test|cabal\s+(?:v2-|new-)?test|dune\s+(?:test|runtest)|nimble\s+test|crystal\s+spec|busted|prove|bats|shellspec|forge\s+test|hardhat\s+test|anchor\s+test|terraform\s+test|helm\s+unittest|elm-test|spago\s+test|testthat|julia\s+.*Pkg\.test.*|Rscript\s+.*(?:testthat|devtools::test).*|(?:pwsh|powershell)\s+.*Invoke-Pester.*|Invoke-Pester)(?:\s|$)/],
  ["check", /^(?:stack\s+build|cabal\s+(?:v2-|new-)?build|dune\s+build|shellcheck|forge\s+build|terraform\s+(?:validate|plan)|helm\s+(?:lint|template)|actionlint|(?:bash|sh)\s+-n)(?:\s|$)/],
  // Task runners
  ["test", new RegExp(String.raw`^(?:make|gmake|just|task|rake|mage|invoke|inv|earthly|ninja|mise\s+run|moon\s+run|pants|pixi\s+run|pdm\s+run|hatch\s+run|rye\s+run)\s+(?:(?:-[A-Za-z]\s+[^\s-]\S*|-[\w-]+(?:=\S+)?|\w+=\S*)\s+)*(?:\S*:|\+)?${TASK}(?:\s|$)`)],
  ["check", /^(?:make|gmake|just|task)\s+(?:(?:-\S+|\w+=\S*)\s+)*(?:lint|build|typecheck|vet)(?:[:_-][\w-]+)?(?:\s|$)/]
];
var NOT_A_RUN = /\s(?:--help|-h|--version|--watch|--watchAll|--ui|--list|--list-tests|--listTests|--collect-only|--dry-run|--init)(?:[=\s]|$)/;
var ONLY_BUILDS = /\s(?:--no-run|-DskipTests(?:=true)?|-Dmaven\.test\.skip(?:=true)?|-x\s+test)(?:\s|$)/;
function program(text) {
  let rest = text.trim(), prior = "";
  while (rest !== prior) {
    prior = rest;
    rest = rest.replace(/^(?:[({!]\s*|(?:do|then|if|else|while)\s+)/, "").replace(/^[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|[^\s'"]*)\s+/, "").replace(/^(?:env|time|command|nice|xvfb-run|sudo)\s+(?:-n\s*\d+\s+|-a\s+)?/, "").replace(/^timeout\s+(?:-\S+\s+)*\d+[smh]?\s+/, "").replace(/^(?:npx|bunx|pnpm\s+(?:exec|dlx)|yarn\s+(?:exec|dlx)|npm\s+exec|uvx|uv\s+run|poetry\s+run|pipenv\s+run|pdm\s+run|rye\s+run|hatch\s+run|conda\s+run|pixi\s+run|bundle\s+exec|composer\s+exec|dotenv|doppler\s+run|dart\s+run|mise\s+exec|direnv\s+exec\s+\S+)\s+(?:(?:--no-install|--yes|-y|--|--frozen|--no-sync|-n\s+\S+|--(?:group|extra|with|python|env-file)\s+\S+)\s+)*(?=[^\s-])(?!(?:t|tests?|spec|check|verify)(?:[:_-]\S+)?(?:\s|$))/, "").replace(/^(?:docker|podman|nerdctl)(?:\s+compose|-compose)?\s+(?:(?:-f|--file|-p|--profile)\s+\S+\s+)*(?:exec|run)\s+(?:(?:-[eEuwvpl]|--(?:env|user|workdir|volume|name|entrypoint|network|index|publish))\s+[^\s-]\S*\s+|-[\w-]+(?:=\S+)?\s+)*[\w./:@-]+\s+/, "").replace(/^(?:ba|z|da)?sh\s+-l?c\s+(['"])([^'"]*)\1$/, "$2").replace(/^(?:\.\/|\/)?(?:vendor\/bin|node_modules\/\.bin|\.venv\/bin|venv\/bin|bin)\//, "").replace(/^['"]?(?:[^\s'"]*\/)?(node|python[\d.]*|php[\d.]*|gradlew|mvnw)(?:\.bat|\.cmd|\.exe)?['"]?(?=\s)/, "$1");
  }
  return rest;
}
function runnerKind(command) {
  if (NOT_A_RUN.test(command)) return null;
  const run = program(command).slice(0, 2e3);
  const kind = RUNNERS.find(([, re]) => re.test(run))?.[0] ?? null;
  return kind === "test" && ONLY_BUILDS.test(run) ? "check" : kind;
}

// src/core/observedCheck.ts
var IN_A_BLOCK = /^(?:do|then|if|else|elif|while|until|[({!])(?:\s|$)/;
var SETUP = /^(?:cd|export|set|source|\.|unset|pushd)(?:\s|$)/;
function shellSegments(command) {
  const out = [];
  let text = "", before = "", quote = "";
  const cut = (op) => {
    out.push({ text: text.trim(), before, after: op });
    text = "";
    before = op;
  };
  for (let i = 0; i < command.length; i++) {
    const ch = command[i], next = command[i + 1];
    if (quote) {
      if (ch === "\\" && quote === '"') {
        text += ch + (next ?? "");
        i++;
        continue;
      }
      if (ch === quote) quote = "";
      text += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      text += ch;
    } else if (ch === "\\") {
      text += next === "\n" ? " " : ch + (next ?? "");
      i++;
    } else if (ch === "`" || ch === "$" && next === "(" || ch === "<" && next === "<") return null;
    else if (ch === "&" && (command[i - 1] === ">" || next === ">")) text += ch;
    else if (ch === "&" && next === "&") {
      cut("&&");
      i++;
    } else if (ch === "|" && next === "|") {
      cut("||");
      i++;
    } else if (ch === "|" || ch === ";" || ch === "&") cut(ch);
    else if (ch === "\n") cut(";");
    else text += ch;
  }
  if (quote) return null;
  cut("");
  return out.filter((s) => s.text);
}
function runsCheck(command) {
  if (command.length > 2e4) return false;
  const parts = shellSegments(command)?.map((s) => s.text) ?? command.split(/&&|\|\||[;|\n]/);
  return parts.some((part) => runnerKind(part) !== null);
}
function summaryResult(output) {
  const text = output.replace(/\u001b\[[0-9;]*m/g, "");
  let passed = false;
  for (const line of text.split(/\r?\n/)) {
    let m;
    if (m = /^\s*(?:#|ℹ) fail (\d+)\s*$/.exec(line)) {
      if (m[1] !== "0") return false;
      passed = true;
    } else if (/^\s*Test(?:s| Files| Suites):?\s+.*\d+ (?:passed|failed)/.test(line)) {
      if (/[1-9]\d* failed/.test(line)) return false;
      passed = true;
    } else if (/^=*\s*(?:\d+ \w+, )*\d+ (?:passed|failed|errors?)\b.* in [\d.]+s/.test(line)) {
      if (/[1-9]\d* (?:failed|error)/.test(line)) return false;
      passed = true;
    } else if (m = /^test result: (ok|FAILED)\b/.exec(line)) {
      if (m[1] === "FAILED") return false;
      passed = true;
    } else if (/^(?:FAIL|--- FAIL:)\s/.test(line) || /^\s+[1-9]\d* failing\b/.test(line)) return false;
    else if (/^ok\s+\S+\s+(?:[\d.]+s|\(cached\))/.test(line) || /^\s+[1-9]\d* passing\b/.test(line)) passed = true;
    else if (/^(?:FAILURES!|ERRORS!|FAILED \((?:failures|errors)=.*|BUILD FAILED\b.*|\[(?:INFO|ERROR)\] BUILD FAILURE|\s*Failed!\s+-\s.*)$/.test(line)) return false;
    else if (/^(?:OK \(\d+ tests?.*\)|OK(?: \(.*\))?|BUILD SUCCESSFUL\b.*|\[INFO\] BUILD SUCCESS|\s*Passed!\s+-\s.*|OK, but .*)\s*$/.test(line)) passed = true;
    else if (m = /^(?:\d+ (?:doctests?|propert(?:y|ies)), )*\d+ (?:examples?|tests?|runs?)(?:, \d+ assertions)?, (\d+) failures?(?:, (\d+) errors?)?/.exec(line)) {
      if (Number(m[1]) || Number(m[2] ?? 0)) return false;
      passed = true;
    } else if (m = /^\s*Summary \[.*\] +\d+(?:\/\d+)? tests? run: \d+ passed.*?(?:, (\d+) failed)?/.exec(line)) {
      if (/[1-9]\d* (?:failed|timed out)/.test(line)) return false;
      passed = true;
    } else if (m = /^\d+% tests passed, (\d+) tests failed/.exec(line)) {
      if (m[1] !== "0") return false;
      passed = true;
    }
  }
  return passed ? true : null;
}
function observedCheck(command, outcome) {
  if (command.length > 2e4) return null;
  const parts = shellSegments(command);
  if (!parts || parts.some((s) => s.after === "&")) return null;
  const at = parts.map((s, i) => !IN_A_BLOCK.test(s.text) && runnerKind(s.text) ? i : -1).filter((i) => i >= 0);
  if (!at.length) return null;
  const last = at.at(-1);
  const name = at.map((i) => parts[i].text.replace(/\s+\d?>>?&?\s*\S+/g, "").replace(/\s+/g, " ").trim()).join(" && ").slice(0, 200);
  const between = parts.slice(at[0], last).every((s) => s.after === "&&");
  if (between && parts[at[0]].before !== "||") {
    if (outcome.status === "success" && parts.slice(last).every((s) => s.after === "&&" || s.after === "")) return { command: name, passed: true, basis: "exit-status" };
    if (outcome.status === "failure" && last === parts.length - 1 && parts.every((s, i) => at.includes(i) || SETUP.test(s.text))) return { command: name, passed: false, basis: "exit-status" };
  }
  if (at.length > 1) return null;
  const summary = summaryResult(outcome.output);
  return summary === null ? null : { command: name, passed: summary, basis: "summary" };
}

export {
  resolveSpawnCommand,
  shouldCheckForUpdate,
  scheduleUpdateCheck,
  formatUpdateNotice,
  SERVER_HOOKS,
  COMMAND_BESIDE,
  serverHook,
  usesServerHooks,
  wantsServerHooks,
  tooOldForSettings,
  noteServerHeard,
  hasStandIn,
  addStandIn,
  dropStandIn,
  dropNeedlessStandIn,
  unheardTools,
  program,
  runnerKind,
  SETUP,
  shellSegments,
  runsCheck,
  summaryResult,
  observedCheck
};
