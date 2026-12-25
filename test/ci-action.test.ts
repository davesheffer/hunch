import { cleanupDir } from "./fixtures.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ciWorkflowYaml, writeCiWorkflow } from "../src/integrations/ciAction.js";
import { HUNCH_PACKAGE_SPEC } from "../src/core/version.js";

test("CI scaffold pins an engine-compatible Hunch release and keeps public output private-safe", () => {
  const yaml = ciWorkflowYaml();
  assert.match(yaml, /ref: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
  assert.match(yaml, /node-version: 22\.13\.0/);
  assert.ok(yaml.includes(`npm install -g ${HUNCH_PACKAGE_SPEC}`));
  assert.match(yaml, /HUNCH_PRIVATE_DIR: ""/);
  assert.match(yaml, /hunch check .*--strict .*--public-only/);
});

test("repository Hunch Guard uses the exact package release from the trusted PR base", () => {
  const yaml = readFileSync(new URL("../.github/workflows/hunch-guard.yml", import.meta.url), "utf8");
  const fetchBase = yaml.indexOf('git fetch --no-tags origin "+refs/heads/${{ github.base_ref }}:refs/remotes/origin/${{ github.base_ref }}"');
  const readBaseVersion = yaml.indexOf('git show "origin/${{ github.base_ref }}:package.json"');
  const installBaseVersion = yaml.indexOf('npm install -g "@davesheffer/hunch@$HUNCH_BASE_VERSION"');

  assert.ok(fetchBase >= 0, "the trusted PR base is fetched explicitly");
  assert.ok(readBaseVersion > fetchBase, "the version is read only after the trusted base is available");
  const publishedAtOrBelowBase = yaml.indexOf('npm view "@davesheffer/hunch@<=$HUNCH_BASE_VERSION" version --json');
  assert.ok(installBaseVersion > readBaseVersion, "the exact trusted-base version is installed");
  assert.ok(readBaseVersion < publishedAtOrBelowBase && publishedAtOrBelowBase < installBaseVersion,
    "a base whose release is merged but not yet published falls back to the newest published release at or below it");
  assert.match(yaml, /if \(!\/\^\\d\+\\\.\\d\+\\\.\\d\+/);
  assert.ok(!yaml.includes(`npm install -g ${HUNCH_PACKAGE_SPEC}`),
    "a release PR must not try to install its own unpublished candidate version");
});

test("CI scaffold is idempotent and never clobbers an existing workflow", () => {
  const root = mkdtempSync(join(tmpdir(), "hunch-ci-action-"));
  try {
    const first = writeCiWorkflow(root);
    assert.equal(first.action, "created");
    const generated = readFileSync(first.path, "utf8");

    writeFileSync(first.path, `${generated}\n# user edit\n`);
    const second = writeCiWorkflow(root);
    assert.equal(second.action, "exists");
    assert.match(readFileSync(second.path, "utf8"), /# user edit/);
  } finally {
    cleanupDir(root);
  }
});

// The workflow's own comment script, run against a fake GitHub.
async function commentFrom(yaml: string, run: { exit: string; text?: string; earlier?: string }): Promise<string> {
  const from = yaml.indexOf("script: |\n", yaml.indexOf("- name: Comment on PR")) + "script: |\n".length;
  const script = yaml.slice(from, yaml.indexOf("\n\n", from)).replace("${{ steps.guard.outputs.exit }}", run.exit);
  let did = "silent";
  const write = (kind: string) => async (a: { body: string }) => { did = `${kind}: ${a.body}`; };
  const files = { existsSync: () => run.text !== undefined, readFileSync: () => run.text };
  const github = {
    paginate: async () => run.earlier ? [{ id: 1, body: run.earlier }] : [],
    rest: { issues: { listComments: null, createComment: write("create"), updateComment: write("update") } },
  };
  const context = { repo: { owner: "o", repo: "r" }, payload: { pull_request: { number: 1 } }, serverUrl: "https://github.com", runId: 7 };
  const AsyncFunction = (async () => {}).constructor as new (...args: string[]) => (...args: unknown[]) => Promise<void>;
  await new AsyncFunction("require", "github", "context", "core", script)(() => files, github, context, { warning: (m: string) => { did = `warning: ${m}`; } });
  return did;
}

for (const [name, yaml] of [
  ["the scaffold", ciWorkflowYaml()],
  ["this repository's guard", readFileSync(new URL("../.github/workflows/hunch-guard.yml", import.meta.url), "utf8").replace(/\r\n/g, "\n")],
] as const) {
  test(`${name} comments only when something needs fixing`, async () => {
    const earlier = "<!-- hunch-guard -->\nan older, longer report";
    assert.equal(await commentFrom(yaml, { exit: "0", text: "" }), "silent");
    assert.match(await commentFrom(yaml, { exit: "1", text: "## broken" }), /^create: [\s\S]*## broken[\s\S]*actions\/runs\/7/);
    assert.match(await commentFrom(yaml, { exit: "0", text: "", earlier }), /^update: [\s\S]*nothing left to fix\.$/);
    // A check that crashed is never told as settled.
    for (const exit of ["1", ""]) assert.match(await commentFrom(yaml, { exit, earlier }), /^update: [\s\S]*did not pass[\s\S]*actions\/runs\/7/);
    assert.match(yaml, /rm -f hunch-comment\.md/);
    assert.match(yaml, /hunch-report\.md >> "\$GITHUB_STEP_SUMMARY"/);
  });
}

test("the scaffold leaves drafts alone until they are ready", () => {
  assert.match(ciWorkflowYaml(), /types: \[opened, synchronize, reopened, ready_for_review\]/);
  assert.match(ciWorkflowYaml(), /if: \$\{\{ !github\.event\.pull_request\.draft \}\}/);
});
