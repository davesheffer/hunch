/** The CI Constraint Guard — Hunch's enforcement edge. A GitHub Actions workflow
 *  that runs `hunch check` over a pull request's diff, posts the result as a
 *  sticky PR comment (citing the con_/dec_ ids), and FAILS the check when the diff
 *  breaks a high-confidence, non-stale blocking invariant (the hardened strict gate). This
 *  turns the engineering memory from advisory into a merge gate — and it's
 *  structurally uncopyable: it reasons over the diff PLUS the constraints
 *  committed in the same git history. Idempotent: never clobbers a user's edits.
 */
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "../core/io.js";
import { NOT_CHECKED } from "./keepOut.js";
import { HUNCH_PACKAGE_NAME, HUNCH_PACKAGE_SPEC } from "../core/version.js";

// `\${{ … }}` keeps GitHub Actions expressions literal inside this template
// literal (a bare `${` would be JS interpolation).
export function ciWorkflowYaml(): string {
  return `# Hunch — CI Constraint Guard. Blocks a PR that breaks a recorded invariant,
# re-adds deliberately-retired code, or contradicts an in-force decision, and
# comments with the why (con_/dec_ ids) only when there is something to fix. Make this a required check to enforce.
name: Hunch Guard

on:
  pull_request:
    # edited: another target branch brings other rules with it.
    types: [opened, synchronize, reopened, ready_for_review, edited]
  # A merge queue waits for the same check on what it is about to merge.
  merge_group:

permissions:
  contents: read
  pull-requests: write

# A newer push makes the older run's answer useless: stop it. A changed title or text, and
# each entry of a merge queue, stops nothing.
concurrency:
  group: hunch-guard-\${{ (github.event.action != 'edited' || github.event.changes.base.ref.from) && github.event.pull_request.number || github.run_id }}
  cancel-in-progress: true

jobs:
  hunch-guard:
    # A draft can't be merged: it is checked once, when it is marked ready. GitHub bills
    # every run as at least a full minute in a private repository. A changed title or text is
    # not checked either, and has a name of its own: a skipped check counts as passed.
    name: \${{ github.event.action == 'edited' && !github.event.changes.base.ref.from && 'title change, nothing to check' || 'hunch-guard' }}
    if: \${{ !github.event.pull_request.draft && (github.event.action != 'edited' || github.event.changes.base.ref.from) }}
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          # Check the actual PR head, not GitHub's synthetic merge commit. This
          # lets repository readiness checks prove the branch contains its live
          # base instead of passing merely because GitHub pre-merged it.
          ref: \${{ github.event.pull_request.head.sha || github.event.merge_group.head_sha }}
          fetch-depth: 0 # full history: the guard diffs base...head and reads git log

      - uses: actions/setup-node@v4
        with:
          node-version: 22.13.0

      - name: Install Hunch
        # Pin the same release that generated this file so every assistant and CI
        # evaluate the graph with identical semantics. \`hunch update\` advances it.
        run: npm install -g ${HUNCH_PACKAGE_SPEC} --no-audit --no-fund

      - name: Fetch the PR base branch
        # checkout sets up no origin/<base> tracking ref; create it explicitly so
        # the guard's base...head diff resolves (otherwise it sees zero changes and
        # passes vacuously). A merge queue names a commit, which is here already.
        if: \${{ github.base_ref }}
        run: git fetch --no-tags origin "+refs/heads/\${{ github.base_ref }}:refs/remotes/origin/\${{ github.base_ref }}"

      - name: Run Constraint Guard
        id: guard
        # The report is posted as a public PR comment, so it MUST stay public-only:
        # --public-only excludes any private overlay, and HUNCH_PRIVATE_DIR is neutralized
        # here as defense-in-depth. Never wire a private memory store into CI.
        env:
          HUNCH_PRIVATE_DIR: ""
          BASE: \${{ github.event.merge_group.base_sha || format('origin/{0}', github.base_ref) }}
        run: |
          set +e
          rm -f hunch-comment.md # never a file the pull request brought along
          hunch check --base "$BASE" --strict --format markdown --public-only --comment hunch-comment.md > hunch-report.md
          echo "exit=$?" >> "$GITHUB_OUTPUT"
          set -e
          # Not every rule was here to check: say it on the pull request, but let it pass.
          if grep -qxF '> ${NOT_CHECKED}' hunch-report.md; then
            echo "::warning title=Hunch::This project keeps its memory in another repository. Rules kept there were not checked."
          fi
          # The full report in the run's own log and summary, so a red check says why.
          sed 's/^/| /' hunch-report.md
          cat hunch-report.md >> "$GITHUB_STEP_SUMMARY"

      - name: Comment on PR, only when something needs fixing
        # A stopped run has no answer; the run that stopped it brings one.
        if: \${{ !cancelled() && github.event_name == 'pull_request' }}
        uses: actions/github-script@v7
        with:
          script: |
            const fs = require('fs');
            const text = (fs.existsSync('hunch-comment.md') ? fs.readFileSync('hunch-comment.md', 'utf8') : '').trim();
            const passed = '\${{ steps.guard.outputs.exit }}' === '0';
            const marker = '<!-- hunch-guard -->';
            const { owner, repo } = context.repo;
            const issue_number = context.payload.pull_request.number;
            const report = context.serverUrl + '/' + owner + '/' + repo + '/actions/runs/' + context.runId;
            try {
              const all = await github.paginate(github.rest.issues.listComments, { owner, repo, issue_number, per_page: 100 });
              const existing = all.find(c => c.body && c.body.includes(marker));
              // Nothing wrong: stay silent, and let an earlier comment say that it is settled.
              if (passed && !text && !existing) return;
              const says = text || (passed ? '✅ Hunch: nothing left to fix.' : '## ⛔ Hunch: this check did not pass');
              const body = marker + '\\n' + says + (passed && !text ? '' : '\\n\\n[Full report](' + report + ')');
              if (!existing) await github.rest.issues.createComment({ owner, repo, issue_number, body });
              else if (existing.body !== body) await github.rest.issues.updateComment({ owner, repo, comment_id: existing.id, body });
            } catch (e) {
              core.warning('Hunch: could not post PR comment (fork PR has a read-only token?): ' + e.message);
            }

      - name: Enforce (fail on a blocking invariant)
        # Default to 1 if the guard step died before recording its exit — never a
        # vacuous pass.
        if: always()
        run: exit \${{ steps.guard.outputs.exit || '1' }}
`;
}

export interface CiResult {
  path: string;
  action: "created" | "exists";
}

/** Write .github/workflows/hunch-guard.yml. Never overwrites an existing file
 *  (respects user edits) — reports "exists" instead. */
export function writeCiWorkflow(root: string): CiResult {
  const dir = join(root, ".github", "workflows");
  const path = join(dir, "hunch-guard.yml");
  if (existsSync(path)) return { path, action: "exists" };
  mkdirSync(dir, { recursive: true });
  writeFileSync(path, ciWorkflowYaml());
  return { path, action: "created" };
}

/** SHA-256 of every guard workflow an earlier release wrote, LF line endings and the pinned
 *  version replaced by 0.0.0 (the oldest three had no pin). Only a file that still is exactly
 *  one of these is replaced by today's; append the old text's hash when the template changes. */
const SHIPPED_WORKFLOWS: ReadonlySet<string> = new Set([
  "8f20215262b42466e0615e727ae16ab01c2162c13724e5b379e2e637d36d4be2",
  "056725b17061d8d469bedeac287b2d29f8839453f5749fb7ed147509dac759a8",
  "06b140810031cc973b1681240527bfe965f64e4d70ad90c90505ba8735f442b9",
  "cffa54a9b58428f12f1586cf76efe75bdf80efb641b44af63ba86a5b9403c6c0",
  "807c78e19ca2a23379d11dcf40162de376da12008d030ba5d06764a0e5de75cb",
  "2e6e102d8846069e6219821011f92b04f55b35d0d2044c46bf7196951eaf3757",
]);
const WORKFLOWS = ".github/workflows";
const GUARD_WORKFLOW = `${WORKFLOWS}/hunch-guard.yml`;
const exactPins = (): RegExp => new RegExp(`${HUNCH_PACKAGE_NAME}@\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?(?:\\+[0-9A-Za-z.-]+)?(?![0-9A-Za-z.+$-])`, "g");

/** Bring the repository's workflows to `version`: an untouched guard workflow becomes today's,
 *  and every other workflow only gets its exact Hunch pins moved (comments and everything a
 *  person wrote stay). A version built at run time (`@$VERSION`) or a range is left alone, and
 *  so is a symlink. Creates nothing. Returns the files it changed. */
export function refreshCiWorkflows(root: string, version: string): string[] {
  for (const dir of [".github", WORKFLOWS]) {
    const path = join(root, dir);
    if (!existsSync(path) || !lstatSync(path).isDirectory()) return [];
  }
  const changed: string[] = [];
  for (const name of readdirSync(join(root, WORKFLOWS)).filter((n) => /\.ya?ml$/.test(n)).sort()) {
    const file = `${WORKFLOWS}/${name}`, path = join(root, file);
    if (!lstatSync(path).isFile()) continue;
    const before = readFileSync(path, "utf8");
    if (!before.includes(HUNCH_PACKAGE_NAME)) continue;
    const lf = before.replace(/\r\n/g, "\n");
    const untouched = file === GUARD_WORKFLOW
      && SHIPPED_WORKFLOWS.has(createHash("sha256").update(lf.replace(exactPins(), `${HUNCH_PACKAGE_NAME}@0.0.0`)).digest("hex"));
    const source = untouched ? before.includes("\r\n") ? ciWorkflowYaml().replace(/\n/g, "\r\n") : ciWorkflowYaml() : before;
    const after = source.split("\n").map((line) => /^\s*#/.test(line) ? line : line.replace(exactPins(), `${HUNCH_PACKAGE_NAME}@${version}`)).join("\n");
    if (after === before) continue;
    writeFileAtomic(path, after);
    changed.push(file);
  }
  return changed;
}
