#!/usr/bin/env node
// Finds the CI run in which main already ran the whole test suite on the commit
// being released, so the release need not run it a second time. It only finds:
// `test-shard.mjs verify-tests` and the release gate judge the evidence. Every
// failure means "not found", and the release then runs the suite itself.
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const SHARDS = 4;
const POLL_MS = 15_000;
// A tag is often pushed minutes after the merge, while main's shards still run.
// Waiting for them is quicker than starting again.
const WAIT_MS = 12 * 60_000;

/** The id of the push run of `workflow` on `branch` whose shard manifests for
 *  `commit` are all there, or null. `api(path)` returns parsed GitHub JSON. */
export async function findTestRun({ repository, commit, workflow = "ci.yml", branch = "main", api, sleep, now = Date.now, log = () => {} }) {
  const wanted = Array.from({ length: SHARDS }, (_, offset) => `test-shard-node-24-${offset + 1}-${commit}`);
  const deadline = now() + WAIT_MS;
  for (;;) {
    const listed = await api(`/repos/${repository}/actions/workflows/${workflow}/runs?head_sha=${commit}&event=push&branch=${encodeURIComponent(branch)}&per_page=20`);
    // Checked again here: a pull request or a fork must never stand in for main.
    const runs = (listed.workflow_runs ?? []).filter((run) => run.head_sha === commit && run.event === "push"
      && run.head_branch === branch && run.path?.split("@")[0] === `.github/workflows/${workflow}`
      && run.head_repository?.full_name === repository);
    let running = false;
    for (const run of runs) {
      const { artifacts = [] } = await api(`/repos/${repository}/actions/runs/${run.id}/artifacts?per_page=100`);
      const names = new Set(artifacts.filter((artifact) => !artifact.expired).map((artifact) => artifact.name));
      if (wanted.every((name) => names.has(name))) return run.id;
      if (run.status !== "completed") running = true;
    }
    if (!running) {
      log(runs.length ? "main's run of this commit left no complete set of test shards" : "main has no test run of this commit");
      return null;
    }
    if (now() + POLL_MS > deadline) {
      log("main is still testing this commit; not waiting any longer");
      return null;
    }
    log("main is still testing this commit; waiting for it");
    await sleep(POLL_MS);
  }
}

async function main() {
  const { GITHUB_REPOSITORY: repository, GITHUB_SHA: commit, GITHUB_TOKEN: token, GITHUB_OUTPUT: output } = process.env;
  const base = process.env.GITHUB_API_URL || "https://api.github.com";
  const api = async (path) => {
    const response = await fetch(`${base}${path}`, {
      headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${path}`);
    return response.json();
  };
  const run = await findTestRun({
    repository, commit, api,
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    log: (line) => process.stdout.write(`${line}\n`),
  });
  if (run === null) return;
  process.stdout.write(`main tested this commit in run ${run}\n`);
  if (output) appendFileSync(output, `run_id=${run}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    process.stderr.write(`release-prior-tests: ${error.message}\n`);
    process.exitCode = 1;
  });
}
