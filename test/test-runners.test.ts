import { test } from "node:test";
import assert from "node:assert/strict";
import { runnerKind } from "../src/core/testRunners.js";
import { observedCheck, runsCheck, summaryResult } from "../src/core/observedCheck.js";
import { emptyState, onCommand, onEdit } from "../src/core/pipeline.js";

const TESTS = [
  "npm test", "npm run test:unit", "pnpm --filter web test", "yarn workspace api test", "bun test", "npx vitest run", "npx jest a.test.ts", "node --import tsx --test a.ts", "deno test -A", "npx playwright test", "npx nx run web:test",
  "pytest -q", "python -m pytest tests", "python3 -m unittest", "python manage.py test polls", "poetry run pytest", "uv run pytest -x", "uv run --group dev pytest", "tox -e py312", "nox -s tests", "pipenv run pytest", ".venv/bin/pytest", "hatch test",
  "go test ./...", "gotestsum ./...", "cargo test", "cargo nextest run", "cargo +nightly test --all", "ctest --test-dir build", "bazel test //...", "swift test", "zig build test",
  "mvn test", "mvn -q -B clean verify", "./mvnw test", "./gradlew test", "./gradlew :app:testDebugUnitTest", "gradle check", "sbt test", "sbt 'core/test'", "lein test",
  "vendor/bin/phpunit", "./vendor/bin/pest", "php vendor/bin/phpunit --filter X", "composer test", "php artisan test", "./vendor/bin/sail test", "php -d memory_limit=-1 vendor/bin/phpunit",
  "rspec", "bundle exec rspec spec/a_spec.rb", "bundle exec rake test", "bin/rails test", "rake", "ruby -Itest test/a_test.rb", "dotnet test", "dotnet test Src/App.sln -c Release",
  "mix test", "MIX_ENV=test mix test test/a_test.exs:12", "rebar3 eunit", "flutter test", "stack test", "cabal test all", "dune runtest", "busted", "bats test/", "forge test",
  "make test", "make -j4 test", "make -C core test-unit", "just test", "task test", "make check",
  "docker compose exec app vendor/bin/phpunit", "docker compose -f dev.yml run --rm -e A=1 web pytest -q", "docker-compose exec -T app npm test", "docker run --rm -v .:/app img go test ./...", "bash -c 'npm test'", "timeout 60 cargo test", "time make test",
];
const CHECKS = ["npx tsc --noEmit", "npm run lint", "cargo clippy", "go vet ./...", "mypy src", "dotnet build", "./gradlew build -x test", "mvn package -DskipTests", "cargo test --no-run", "vendor/bin/phpstan analyse", "shellcheck a.sh"];
const NEITHER = ["echo npm test", "cat vitest.config.ts", "cat test/a_test.go", "git commit -m 'run pytest'", "pip install pytest", "npm install jest", "cargo add test", "go get test", "composer require phpunit/phpunit", "grep -r rspec .", "ls test", "mkdir tests", "cd test", "test -f a.txt", "rm -rf test", "make install", "make testdata-clean-all-of-it && ls".split(" && ")[1]!,
  "dotnet add package xunit", "pytest --version", "rspec --help", "vim test.py", "python test_data_loader_setup.py.txt", "docker compose up", "bundle install", "npx playwright install", "latest", "contest run", "gem install rspec"];

test("one list of runners knows the common test commands of every language, and their wrappers", () => {
  for (const c of TESTS) assert.equal(runnerKind(c), "test", c);
  for (const c of CHECKS) assert.equal(runnerKind(c), "check", c);
  for (const c of NEITHER) assert.equal(runnerKind(c), null, c);
});

test("the pipeline and the observed check read the same list", () => {
  const edited = onEdit(emptyState(), "src/Order.php");
  for (const c of [...TESTS, ...CHECKS]) {
    assert.equal(onCommand(edited, c, { status: "success", output: "" }).verifyAfterEdit, true, c);
    assert.equal(onCommand(edited, c, { status: "failure", output: "" }).verifyAfterEdit, false, c);
    assert.equal(observedCheck(c, { status: "success", output: "" })?.passed, true, c);
  }
  for (const c of NEITHER) assert.equal(onCommand(edited, c, { status: "success", output: "" }).verifyAfterEdit, false, c);
  assert.equal(runsCheck("cd app && (vendor/bin/phpunit | tail -5)"), true);
  assert.equal(runsCheck("for f in a b; do npx vitest run $(basename $f); done"), true);
});

test("behind a pipe, each language's closing summary is read", () => {
  for (const [text, want] of [["OK (12 tests, 30 assertions)", true], ["FAILURES!\nTests: 12, Assertions: 30, Failures: 1.", false], ["12 examples, 0 failures", true], ["12 examples, 2 failures", false], ["5 runs, 9 assertions, 0 failures, 1 errors, 0 skips", false],
    ["1 doctest, 5 tests, 0 failures", true], ["[INFO] BUILD SUCCESS", true], ["[INFO] BUILD FAILURE", false], ["BUILD SUCCESSFUL in 3s", true], ["Passed!  - Failed:     0, Passed:     5, Skipped:     0", true], ["Failed!  - Failed:     1, Passed:     5", false],
    ["Ran 3 tests in 0.1s\n\nOK", true], ["FAILED (failures=1)", false], ["     Summary [   0.1s] 5 tests run: 5 passed, 0 skipped", true], ["     Summary [   0.1s] 5 tests run: 4 passed, 1 failed, 0 skipped", false], ["100% tests passed, 0 tests failed out of 4", true]] as const) assert.equal(summaryResult(text), want, text);
});

test("reading a long command stays fast", () => {
  const at = performance.now();
  for (const c of [`npm ${"--filter ".repeat(200)}x`, `node ${"--import ".repeat(200)}y`, `make ${"-j ".repeat(300)}z`, `docker run ${"-e ".repeat(300)}q`, `mvn ${"a: ".repeat(600)}q`, `gradle ${"a:b ".repeat(500)}q`]) runnerKind(c);
  assert.ok(performance.now() - at < 300, `${performance.now() - at} ms`);
});
