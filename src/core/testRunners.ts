/** The commands that check a change, in every common language: one list for all of Hunch. */

/** What the command does. `test`: runs tests. `check`: compiles, type-checks or lints. */
export type RunnerKind = "test" | "check";

const TASK = String.raw`(?:t|tests?|spec|check|verify|ci|unit|e2e|integration)(?:[:_\-.][\w:.\-]+)?`;
const RUNNERS: Array<[RunnerKind, RegExp]> = [
  // JavaScript, TypeScript
  ["test", new RegExp(String.raw`^(?:npm|pnpm|yarn|bun)\s+(?:(?:-\S+|--filter\s+[^\s-]\S*|--prefix\s+[^\s-]\S*|-C\s+[^\s-]\S*|-w\s+[^\s-]\S*|workspace\s+\S+|-r)\s+)*(?:run(?:-script)?\s+)?(?:t|tests?|spec|e2e|test[:_\-.][\w:.\-]+)(?:\s|$)`)],
  ["check", /^(?:npm|pnpm|yarn|bun)\s+(?:(?:-\S+|--filter\s+[^\s-]\S*|--prefix\s+[^\s-]\S*|-C\s+[^\s-]\S*|-w\s+[^\s-]\S*|workspace\s+\S+|-r)\s+)*(?:run(?:-script)?\s+)?(?:typecheck|type-check|types|check|verify|lint|build)(?:[:\-][\w:-]+)?(?:\s|$)/],
  ["test", /^(?:vitest|jest|mocha|ava|jasmine|karma\s+start|tap|qunit|playwright\s+test|cypress\s+run|tsx\s+--test|ng\s+test|react-scripts\s+test|web-test-runner|wtr|nx\s+(?:run\s+\S+:test|test|affected.*\btest\b)|turbo\s+(?:run\s+)?test)(?:\s|$)/],
  ["check", /^(?:tsc|vue-tsc|svelte-check|eslint|biome|oxlint|nx\s+(?:lint|build)|turbo\s+(?:run\s+)?(?:lint|build|typecheck))(?:\s|$)/],
  ["test", /^node(?:\s+-[\w-]+(?:=\S+)?|\s+(?:--import|--require|-r|--loader)\s+[^\s-]\S*)*\s+--test(?:\s|$)/],
  ["check", /^node(?:\s+-[\w-]+(?:=\S+)?|\s+(?:--import|--require|-r|--loader)\s+[^\s-]\S*)*\s+--check(?:\s|$)/],
  ["test", /^(?:deno|bun)\s+test(?:\s|$)/], ["check", /^deno\s+(?:check|lint)(?:\s|$)/],
  // Python
  ["test", /^(?:pytest|py\.test|tox|nox|nosetests|nose2|behave|green|hatch\s+(?:run\s+)?test|coverage\s+run\s+-m\s+(?:pytest|unittest))(?:\s|$)/],
  ["test", /^python[\d.]*\s+(?:-\S+\s+)*(?:-m\s+(?:pytest|unittest|nose2|tox|nox|coverage\s+run\s+-m\s+(?:pytest|unittest))|(?:\S*\/)?(?:manage\.py\s+test|runtests\.py))(?:\s|$)/],
  ["check", /^(?:python[\d.]*\s+-m\s+)?(?:ruff(?:\s+check)?|mypy|pyright|basedpyright|flake8|pylint)(?:\s|$)/], ["check", /^python[\d.]*\s+-m\s+(?:py_compile|compileall)(?:\s|$)/],
  // Go, Rust, C, C++, Zig, Swift
  ["test", /^(?:go\s+test|gotestsum|ginkgo)(?:\s|$)/], ["check", /^(?:go\s+(?:vet|build)|golangci-lint\s+run|staticcheck)(?:\s|$)/],
  ["test", /^cargo\s+(?:\+\S+\s+)?(?:test|t|nextest\s+run|llvm-cov)(?:\s|$)/], ["check", /^cargo\s+(?:\+\S+\s+)?(?:check|c|clippy|build|b)(?:\s|$)/],
  ["test", /^(?:ctest|meson\s+test|bazel(?:isk)?\s+(?:-\S+\s+)*(?:test|coverage)|buck2?\s+test|zig\s+(?:build\s+)?test|swift\s+test|xcodebuild\s+(?:.*\s)?test|xcodebuild\s+(?:.*\s)?test-without-building)(?:\s|$)/],
  ["check", /^(?:cmake\s+--build|bazel(?:isk)?\s+build|zig\s+build|swift\s+build|xcodebuild\s+(?:.*\s)?build)(?:\s|$)/],
  // JVM
  ["test", /^(?:mvn|mvnw|mvnd)\s+(?:.*\s)?(?:test|verify|install|package|surefire:test|failsafe:\S+)(?:\s|$)/], ["check", /^(?:mvn|mvnw|mvnd)\s+(?:.*\s)?(?:compile|test-compile|checkstyle:check|spotless:check)(?:\s|$)/],
  ["test", /^(?:gradle|gradlew)\s+(?:.*\s)?(?:\S*:)?(?:test\w*|check|build|\w+Test)(?:\s|$)/], ["check", /^(?:gradle|gradlew)\s+(?:.*\s)?(?:\S*:)?(?:compile\w+|classes|lint\w*|spotlessCheck|detekt|ktlintCheck)(?:\s|$)/],
  ["test", /^(?:sbt\s+(?:.*[\s"'])?(?:\S*\/)?test(?:Only|Quick)?\b|mill\s+\S*test\S*|lein\s+(?:test|midje)|clj(?:ure)?\s+-[MX]:\S*test\S*|ant\s+test)(?:.*)$/], ["check", /^sbt\s+(?:.*[\s"'])?compile\b/],
  // PHP, Ruby, .NET
  ["test", /^(?:php[\d.]*\s+(?:-[dc]\s+[^\s-]\S*\s+|-\S+\s+)*)?(?:\S*\/)?(?:phpunit(?:\.phar)?|paratest|pest|codecept\s+run|behat|phpspec\s+run|sail\s+(?:test|pest|phpunit|artisan\s+test))(?:\s|$)/], ["test", /^php[\d.]*\s+(?:-[dc]\s+[^\s-]\S*\s+|-\S+\s+)*(?:artisan\s+test|(?:\S*\/)?run-tests\.php)(?:\s|$)/],
  ["test", /^composer\s+(?:run(?:-script)?\s+)?(?:tests?|check|ci|phpunit|pest)(?:[:\-][\w:-]+)?(?:\s|$)/], ["check", /^(?:composer\s+(?:run(?:-script)?\s+)?(?:lint|analy[sz]e|phpstan|psalm)|phpstan\s+analy[sz]e|psalm|php[\d.]*\s+-l)(?:\s|$)/],
  ["test", /^(?:rspec|cucumber|minitest|m|rails\s+(?:test|spec)|(?:rake|rails)\s+(?:test|spec)(?::[\w:]+)?|rake$)(?:\s|$)/], ["test", /^ruby\s+(?:-\S+\s+)*(?:\S*\/)?(?:test\/\S+|\S+_(?:test|spec)\.rb|test_\S+\.rb)(?:\s|$)/],
  ["check", /^(?:rubocop|standardrb|srb\s+tc|ruby\s+-c)(?:\s|$)/],
  ["test", /^(?:dotnet\s+(?:test|vstest)|(?:\S*\/)?(?:nunit3?-console|xunit\.console|vstest\.console)(?:\.exe)?)(?:\s|$)/i], ["check", /^(?:dotnet\s+(?:build|msbuild)|msbuild)(?:\s|$)/i],
  // Elixir, Erlang, Dart, Haskell, OCaml, others
  ["test", /^(?:mix\s+(?:do\s+.*)?(?:test(?:\.\w+)?|espec)|rebar3\s+(?:eunit|ct|proper)|gleam\s+test)(?:\s|$)/], ["check", /^(?:mix\s+(?:compile|credo|dialyzer)|rebar3\s+(?:compile|dialyzer)|gleam\s+(?:check|build))(?:\s|$)/],
  ["test", /^(?:dart\s+(?:run\s+)?test|flutter\s+test|melos\s+(?:run\s+)?test)(?:\s|$)/], ["check", /^(?:dart|flutter)\s+analyze(?:\s|$)/],
  ["test", /^(?:stack\s+test|cabal\s+(?:v2-|new-)?test|dune\s+(?:test|runtest)|nimble\s+test|crystal\s+spec|busted|prove|bats|shellspec|forge\s+test|hardhat\s+test|anchor\s+test|terraform\s+test|helm\s+unittest|elm-test|spago\s+test|testthat|julia\s+.*Pkg\.test.*|Rscript\s+.*(?:testthat|devtools::test).*|(?:pwsh|powershell)\s+.*Invoke-Pester.*|Invoke-Pester)(?:\s|$)/],
  ["check", /^(?:stack\s+build|cabal\s+(?:v2-|new-)?build|dune\s+build|shellcheck|forge\s+build|terraform\s+(?:validate|plan)|helm\s+(?:lint|template)|actionlint|(?:bash|sh)\s+-n)(?:\s|$)/],
  // Task runners
  ["test", new RegExp(String.raw`^(?:make|gmake|just|task|rake|mage|invoke|inv|earthly|ninja|mise\s+run|moon\s+run|pants|pixi\s+run|pdm\s+run|hatch\s+run|rye\s+run)\s+(?:(?:-[A-Za-z]\s+[^\s-]\S*|-[\w-]+(?:=\S+)?|\w+=\S*)\s+)*(?:\S*:|\+)?${TASK}(?:\s|$)`)],
  ["check", /^(?:make|gmake|just|task)\s+(?:(?:-\S+|\w+=\S*)\s+)*(?:lint|build|typecheck|vet)(?:[:_-][\w-]+)?(?:\s|$)/],
];

/** Commands that ask a runner about itself, only list, or keep it running. */
const NOT_A_RUN = /\s(?:--help|-h|--version|--watch|--watchAll|--ui|--list|--list-tests|--listTests|--collect-only|--dry-run|--init)(?:[=\s]|$)/;
/** A test command told to only build. */
const ONLY_BUILDS = /\s(?:--no-run|-DskipTests(?:=true)?|-Dmaven\.test\.skip(?:=true)?|-x\s+test)(?:\s|$)/;

/** The program a command runs, without variables, `time`, `timeout 60`, `npx`, `poetry run` or a container in front. */
export function program(text: string): string {
  let rest = text.trim(), prior = "";
  while (rest !== prior) {
    prior = rest;
    rest = rest
      .replace(/^(?:[({!]\s*|(?:do|then|if|else|while)\s+)/, "")
      .replace(/^[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|[^\s'"]*)\s+/, "")
      .replace(/^(?:env|time|command|nice|xvfb-run|sudo)\s+(?:-n\s*\d+\s+|-a\s+)?/, "")
      .replace(/^timeout\s+(?:-\S+\s+)*\d+[smh]?\s+/, "")
      .replace(/^(?:npx|bunx|pnpm\s+(?:exec|dlx)|yarn\s+(?:exec|dlx)|npm\s+exec|uvx|uv\s+run|poetry\s+run|pipenv\s+run|pdm\s+run|rye\s+run|hatch\s+run|conda\s+run|pixi\s+run|bundle\s+exec|composer\s+exec|dotenv|doppler\s+run|dart\s+run|mise\s+exec|direnv\s+exec\s+\S+)\s+(?:(?:--no-install|--yes|-y|--|--frozen|--no-sync|-n\s+\S+|--(?:group|extra|with|python|env-file)\s+\S+)\s+)*(?=[^\s-])(?!(?:t|tests?|spec|check|verify)(?:[:_-]\S+)?(?:\s|$))/, "")
      .replace(/^(?:docker|podman|nerdctl)(?:\s+compose|-compose)?\s+(?:(?:-f|--file|-p|--profile)\s+\S+\s+)*(?:exec|run)\s+(?:(?:-[eEuwvpl]|--(?:env|user|workdir|volume|name|entrypoint|network|index|publish))\s+[^\s-]\S*\s+|-[\w-]+(?:=\S+)?\s+)*[\w./:@-]+\s+/, "")
      .replace(/^(?:ba|z|da)?sh\s+-l?c\s+(['"])([^'"]*)\1$/, "$2")
      .replace(/^(?:\.\/|\/)?(?:vendor\/bin|node_modules\/\.bin|\.venv\/bin|venv\/bin|bin)\//, "")
      .replace(/^['"]?(?:[^\s'"]*\/)?(node|python[\d.]*|php[\d.]*|gradlew|mvnw)(?:\.bat|\.cmd|\.exe)?['"]?(?=\s)/, "$1");
  }
  return rest;
}

/** What a single command checks, or null: neither `cat test.log` nor `npm test --help` is a check. */
export function runnerKind(command: string): RunnerKind | null {
  if (NOT_A_RUN.test(command)) return null;
  const run = program(command).slice(0, 2_000);
  const kind = RUNNERS.find(([, re]) => re.test(run))?.[0] ?? null;
  return kind === "test" && ONLY_BUILDS.test(run) ? "check" : kind;
}
