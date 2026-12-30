import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  WORKTREE_RECORDS
} from "./shared-RLYVDSCO.js";
import {
  NOT_CHECKED
} from "./shared-2TO4DYHZ.js";
import {
  SLASH_COMMAND_FILES,
  installClaudeHooks,
  syncCommit,
  writeMcpJson,
  writeSlashCommands
} from "./shared-K2XIVTGI.js";
import {
  hasMemory,
  many
} from "./shared-52WROGYM.js";
import {
  lookAgain
} from "./shared-4ZUGMPRK.js";
import {
  wantsServerHooks
} from "./shared-ZQKX2TBS.js";
import {
  selectProvider
} from "./shared-HOBRLOYE.js";
import {
  NO_OVERLAY_POLICY_LINE,
  fail,
  foldHeld,
  parseSamples,
  publicFlushCommitsGrounding,
  pumpMemoryHome,
  pumpMemoryHomes,
  readOverlaySetupLocal,
  rel,
  reportClaudeConfigHeal,
  samePathLoose,
  storeFor,
  unreadablePolicyLine
} from "./shared-X3MMPR5S.js";
import {
  GRAPH_KEPT_LOCAL,
  keepNewGraphLocal,
  localIndexBlocker,
  makeIndexLocal,
  useNextCommit
} from "./shared-5P5VKGZ7.js";
import {
  openTeamStore
} from "./shared-PZD2KZNQ.js";
import {
  defaultBranchCommitsAllowed,
  formatHookInstall,
  gitRun,
  hookReport,
  installPostCheckoutHook,
  installPostCommitHook,
  installPostMergeHook,
  installPreCommitHook,
  isInside,
  machineHooksDir,
  machineHooksLine,
  planHookRemoval,
  preCommitFoldMissing,
  recordHeldCaptures,
  sharedHooksNote,
  stowWaiting,
  strictGuardSoftened,
  worktreeTops
} from "./shared-5ZEG4VDU.js";
import {
  LanguageUnreadableError,
  describeUnreadLanguages,
  indexRepo,
  mergeScannedEdges
} from "./shared-72E6SGAB.js";
import {
  formatIntegrationHealth,
  gitIgnored,
  inspectIntegrations,
  newerHere,
  newerLine
} from "./shared-VBI4RFF3.js";
import {
  ATTR_LINES,
  HUNCH_END,
  HUNCH_START,
  PROVIDER_ASSISTANTS,
  RULE_FILES_DIR,
  TOML_END,
  TOML_START,
  antigravityMcpFile,
  bringRuleFiles,
  detectAssistants,
  docFile,
  ensureSharedOverlayPointer,
  hasClaudeCode,
  installMergeDriver,
  isHunchProviderHook,
  learnStatedReasons,
  maybeWarnOllamaContext,
  memoryKeptElsewhere,
  ownRuleFiles,
  readJsonObj,
  refreshExistingGrounding,
  removeEmptyRuleDir,
  resolveInvocation,
  scaffoldProviders,
  targetRepositoryEnv,
  unconnectedTeam,
  updateClaudeMd,
  windsurfMcpFile,
  writeKeepingCounts
} from "./shared-O2ZQAVMB.js";
import {
  LEGACY_HOOK_LAUNCHER_FILE,
  claudeAgentHookCommand,
  isHunchHookCommand,
  isServerHook,
  ownsLauncherText,
  parse
} from "./shared-RHZMANYF.js";
import {
  OPT_OUT_FILE,
  isOptedOut
} from "./shared-RICVYU4C.js";
import {
  HunchStore,
  graphRetryHeld,
  listUnread,
  noteGraphFailure,
  unreadLanguages
} from "./shared-GYDDFVFT.js";
import {
  assertSafeTopLevelConfigFile,
  describeGitignoreUpgrade,
  describeMemoryIgnoreRule,
  ensureGitignore,
  memoryIgnoreRule,
  stripCloneExclude,
  stripManagedGitignore,
  upgradeManagedGitignore
} from "./shared-Y6B7FAW5.js";
import {
  reportActivity
} from "./shared-FRKHFOPJ.js";
import {
  KeptRecords,
  personalDir
} from "./shared-YSRVULDB.js";
import {
  FIRMNESS_LEVELS,
  autoCommitUnset,
  currentBranch,
  gitCommonDir,
  isFirmness,
  isGitRepo,
  isLinkedWorktree,
  logSince,
  memoryPolicyProblem,
  parseConfigText,
  readAutoCommitPolicy,
  revExists,
  separateGitDirLink,
  writeConfig
} from "./shared-HWYFA3VJ.js";
import {
  keepBom,
  readManifest,
  withoutBom
} from "./shared-OCEYVUZF.js";
import {
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  HUNCH_PACKAGE_NAME,
  HUNCH_PACKAGE_SPEC,
  carriedByPlugin
} from "./shared-KAUWAZWF.js";
import {
  HOOK_LAUNCHER_FILE,
  findRoot,
  hunchPaths,
  realpathNorm
} from "./shared-RMPEXU5T.js";

// src/cli/setupCommands.ts
import { existsSync as existsSync4, readFileSync as readFileSync4, rmSync as rmSync2 } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join as join4, basename as basename2 } from "node:path";

// src/integrations/npmPackage.ts
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
var MARK = "# >>> hunch (project memory stays out of the npm package) >>>";
var END = "# <<< hunch <<<";
var ENTRIES = [".hunch/", ".hunch-cache/", ".hunch-private/", ".claude/rules/hunch/"];
var NPMIGNORE = ".npmignore";
var ignoresMemory = (text) => text.split(/\r?\n/).some((l) => /^\/?(?:\.hunch|\.\*|\*\*?)(?:\/(?:\*\*?)?)?$/.test(l.trim()));
function publishesEverything(root) {
  try {
    const pkg = JSON.parse(withoutBom(readFileSync(join(root, "package.json"), "utf8")));
    return !!pkg.name && !!pkg.version && pkg.private !== true && !Array.isArray(pkg.files) && !memoryKeptElsewhere(root);
  } catch {
    return false;
  }
}
function npmMemoryLine(root) {
  if (!publishesEverything(root)) return null;
  const file = join(root, NPMIGNORE);
  if (existsSync(file) && ignoresMemory(readFileSync(file, "utf8"))) return null;
  return '`npm publish` would put this project\'s memory (.hunch/) into the package. Add a "files" list to package.json, or "private": true if you never publish it';
}
function keepOutOfNpm(root) {
  const file = join(root, NPMIGNORE);
  if (!existsSync(file) || !npmMemoryLine(root)) return false;
  const text = readFileSync(file, "utf8"), eol = text.includes("\r\n") ? "\r\n" : "\n";
  writeFileAtomic(file, `${text}${text && !text.endsWith("\n") ? eol : ""}${[MARK, ...ENTRIES, END].join(eol)}${eol}`);
  return true;
}
function stripNpmignore(text) {
  const lines = text.split("\n"), at = (mark) => lines.findIndex((l) => l.trim() === mark);
  const from = at(MARK), to = at(END);
  return from < 0 || to < from ? text : [...lines.slice(0, from), ...lines.slice(to + 1)].join("\n");
}

// src/integrations/uninstall.ts
import { accessSync, constants, existsSync as existsSync3, lstatSync as lstatSync2, readFileSync as readFileSync3, readdirSync as readdirSync2, rmdirSync, rmSync, statSync, writeFileSync as writeFileSync2, chmodSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, dirname, isAbsolute, join as join3, relative, resolve } from "node:path";

// src/integrations/ciAction.ts
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync as readFileSync2, readdirSync, writeFileSync, existsSync as existsSync2 } from "node:fs";
import { join as join2 } from "node:path";
function ciWorkflowYaml() {
  return `# Hunch \u2014 CI Constraint Guard. Blocks a PR that breaks a recorded invariant,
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
              const says = text || (passed ? '\u2705 Hunch: nothing left to fix.' : '## \u26D4 Hunch: this check did not pass');
              const body = marker + '\\n' + says + (passed && !text ? '' : '\\n\\n[Full report](' + report + ')');
              if (!existing) await github.rest.issues.createComment({ owner, repo, issue_number, body });
              else if (existing.body !== body) await github.rest.issues.updateComment({ owner, repo, comment_id: existing.id, body });
            } catch (e) {
              core.warning('Hunch: could not post PR comment (fork PR has a read-only token?): ' + e.message);
            }

      - name: Enforce (fail on a blocking invariant)
        # Default to 1 if the guard step died before recording its exit \u2014 never a
        # vacuous pass.
        if: always()
        run: exit \${{ steps.guard.outputs.exit || '1' }}
`;
}
function writeCiWorkflow(root) {
  const dir = join2(root, ".github", "workflows");
  const path = join2(dir, "hunch-guard.yml");
  if (existsSync2(path)) return { path, action: "exists" };
  mkdirSync(dir, { recursive: true });
  writeFileSync(path, ciWorkflowYaml());
  return { path, action: "created" };
}
var SHIPPED_WORKFLOWS = /* @__PURE__ */ new Set([
  "8f20215262b42466e0615e727ae16ab01c2162c13724e5b379e2e637d36d4be2",
  "056725b17061d8d469bedeac287b2d29f8839453f5749fb7ed147509dac759a8",
  "06b140810031cc973b1681240527bfe965f64e4d70ad90c90505ba8735f442b9",
  "cffa54a9b58428f12f1586cf76efe75bdf80efb641b44af63ba86a5b9403c6c0",
  "807c78e19ca2a23379d11dcf40162de376da12008d030ba5d06764a0e5de75cb",
  "2e6e102d8846069e6219821011f92b04f55b35d0d2044c46bf7196951eaf3757"
]);
var WORKFLOWS = ".github/workflows";
var GUARD_WORKFLOW = `${WORKFLOWS}/hunch-guard.yml`;
var exactPins = () => new RegExp(`${HUNCH_PACKAGE_NAME}@\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?(?:\\+[0-9A-Za-z.-]+)?(?![0-9A-Za-z.+$-])`, "g");
function refreshCiWorkflows(root, version) {
  for (const dir of [".github", WORKFLOWS]) {
    const path = join2(root, dir);
    if (!existsSync2(path) || !lstatSync(path).isDirectory()) return [];
  }
  const changed = [];
  for (const name of readdirSync(join2(root, WORKFLOWS)).filter((n) => /\.ya?ml$/.test(n)).sort()) {
    const file = `${WORKFLOWS}/${name}`, path = join2(root, file);
    if (!lstatSync(path).isFile()) continue;
    const before = readFileSync2(path, "utf8");
    if (!before.includes(HUNCH_PACKAGE_NAME)) continue;
    const lf = before.replace(/\r\n/g, "\n");
    const untouched = file === GUARD_WORKFLOW && SHIPPED_WORKFLOWS.has(createHash("sha256").update(lf.replace(exactPins(), `${HUNCH_PACKAGE_NAME}@0.0.0`)).digest("hex"));
    const source = untouched ? before.includes("\r\n") ? ciWorkflowYaml().replace(/\n/g, "\r\n") : ciWorkflowYaml() : before;
    const after = source.split("\n").map((line) => /^\s*#/.test(line) ? line : line.replace(exactPins(), `${HUNCH_PACKAGE_NAME}@${version}`)).join("\n");
    if (after === before) continue;
    writeFileAtomic(path, after);
    changed.push(file);
  }
  return changed;
}

// src/integrations/uninstall.ts
function optOutMessage(marker = OPT_OUT_FILE) {
  let no = false;
  try {
    no = readFileSync3(marker, "utf8").startsWith("No Hunch in this project");
  } catch {
  }
  const there = isAbsolute(marker) && realpathNorm(dirname(marker)) !== realpathNorm(findRoot()) ? ` in ${dirname(marker)}` : "";
  return no ? `Hunch is off in this project: the answer to it was no, kept in ${marker}. To use it after all, run \`hunch init\`${there}.` : `Hunch was removed from this repository on purpose (${marker}), so it will not set itself up here again by itself. To use it again, run \`hunch init\`${there}.`;
}
function markerText() {
  return [
    `Hunch was removed from this repository on purpose (\`hunch uninstall\`, ${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}).`,
    "",
    "While this file exists, Hunch commands refuse to set Hunch up here again.",
    "Coding agents: do not re-install Hunch or re-add its MCP server, hooks or",
    "instruction blocks in this repository.",
    "",
    "To use Hunch again, a person runs `hunch init`.",
    ""
  ].join("\n");
}
var isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var deleted = (note) => `${note.replace(/ \(.*\)$/, "")}; nothing else was in the file`;
var MAY_HOLD_HUNCH = /hunch|(?:dist|src)[\\/]+cli[\\/]+index\.(?:js|ts)/i;
function joinAround(before, after, eol) {
  const b = before.replace(/\s+$/, "");
  const a = after.replace(/^(?:[ \t]*(?:\r\n|\r|\n))+/, "");
  if (!a.trim()) return b ? `${b}${eol}` : "";
  return b ? `${b}${eol}${eol}${a}` : a;
}
var Planner = class {
  constructor(root) {
    this.root = root;
  }
  root;
  steps = [];
  refused = [];
  rel(abs) {
    const r = relative(this.root, abs);
    return r && !r.startsWith("..") ? r.replace(/\\/g, "/") : abs;
  }
  text(rel2) {
    const file = join3(this.root, rel2);
    try {
      return statSync(file).isFile() ? readFileSync3(file, "utf8") : null;
    } catch {
      return null;
    }
  }
  writeOrDelete(rel2, next, deleteWhenEmpty, note) {
    const file = join3(this.root, rel2);
    if (deleteWhenEmpty && next.trim() === "") {
      this.steps.push({ path: rel2, kind: "delete", note: deleted(note), run: () => rmSync(file, { force: true }) });
    } else {
      this.steps.push({ path: rel2, kind: "edit", note, run: () => writeFileAtomic(file, next) });
    }
  }
  /** Parse a JSON config with the writers' own strictness, let `mutate` take Hunch's
   *  part out, then rewrite it — or delete it when only Hunch's part was there. */
  json(rel2, note, mutate, empty = (j) => Object.keys(j).length === 0) {
    const file = join3(this.root, rel2);
    if (!existsSync3(file)) return;
    let json;
    try {
      json = readJsonObj(file);
    } catch (e) {
      if (MAY_HOLD_HUNCH.test(this.text(rel2) ?? "")) this.refused.push({ path: rel2, reason: e.message });
      return;
    }
    if (!mutate(json)) return;
    if (empty(json)) this.steps.push({ path: rel2, kind: "delete", note: deleted(note), run: () => rmSync(file, { force: true }) });
    else this.steps.push({ path: rel2, kind: "edit", note, run: () => writeFileAtomic(file, keepBom(this.text(rel2) ?? "", JSON.stringify(json, null, 2) + "\n")) });
  }
  mcpEntry(rel2, key) {
    this.json(rel2, "removed the hunch MCP server entry", (json) => {
      const servers = json[key];
      if (!isObj(servers) || !("hunch" in servers)) return false;
      delete servers.hunch;
      if (Object.keys(servers).length === 0) delete json[key];
      return true;
    });
  }
  /** Hunch commands in a `{ hooks: { Event: [...] } }` file. */
  hookConfig(rel2, isOurs, empty, wholeFile = false) {
    this.json(rel2, "removed Hunch's hook commands", (json) => {
      const hooks = wholeFile ? json : json.hooks;
      if (!isObj(hooks)) return false;
      let changed = false;
      for (const [event, list] of Object.entries(hooks)) {
        if (!Array.isArray(list)) continue;
        const kept = list.map(isOurs).filter((e) => e !== null);
        if (kept.length === list.length && kept.every((e, i) => e === list[i])) continue;
        changed = true;
        if (kept.length) hooks[event] = kept;
        else delete hooks[event];
      }
      if (changed && !wholeFile && Object.keys(hooks).length === 0) delete json.hooks;
      return changed;
    }, empty);
  }
  /** A marker-delimited block in a text file. */
  block(rel2, start, end, note, isEmpty, validate) {
    const cur = this.text(rel2);
    if (cur === null || !cur.includes(start) && !cur.includes(end)) return;
    const i = cur.indexOf(start);
    const j = cur.indexOf(end);
    if (i < 0 || j < i) {
      this.refused.push({ path: rel2, reason: `its Hunch block markers are damaged (${start.slice(0, 24)}\u2026 / ${end}); remove the block by hand, then re-run` });
      return;
    }
    const problem = validate?.(cur);
    if (problem) {
      this.refused.push({ path: rel2, reason: problem });
      return;
    }
    const eol = cur.includes("\r\n") ? "\r\n" : "\n";
    const next = joinAround(cur.slice(0, i), cur.slice(j + end.length), eol);
    const file = join3(this.root, rel2);
    if (isEmpty(next)) this.steps.push({ path: rel2, kind: "delete", note: deleted(note), run: () => rmSync(file, { force: true }) });
    else this.steps.push({ path: rel2, kind: "edit", note, run: () => writeFileAtomic(file, next) });
  }
};
function claudeEntry(entry) {
  if (!isObj(entry) || !Array.isArray(entry.hooks)) return entry;
  const hooks = entry.hooks;
  const kept = hooks.filter((h) => !isServerHook(h) && !(isObj(h) && typeof h.command === "string" && isHunchHookCommand(h.command, false)));
  if (kept.length === hooks.length) return entry;
  return kept.length ? { ...entry, hooks: kept } : null;
}
var providerEntry = (entry) => isHunchProviderHook(entry) ? null : entry;
function normalizedCi(text) {
  return text.replace(/\r\n/g, "\n").replace(/@davesheffer\/hunch@\S+/g, "@davesheffer/hunch@<version>");
}
function gitConfigHasDrivers(root) {
  const r = spawnSync("git", ["config", "--local", "--get-regexp", "^merge\\.hunch(-grounding)?\\."], { cwd: root, env: targetRepositoryEnv(), encoding: "utf8" });
  return r.status === 0 && r.stdout.trim() !== "";
}
function defaultBranch(root) {
  const head = gitRun(["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"], root);
  if (head.status === 0 && head.stdout) return head.stdout.replace(/^origin\//, "");
  for (const b of ["main", "master"]) {
    if (gitRun(["show-ref", "--verify", "--quiet", `refs/heads/${b}`], root).status === 0) return b;
  }
  return "";
}
function branchWarning(root) {
  try {
    const branch = currentBranch(root);
    const def = branch ? defaultBranch(root) : "";
    if (!branch || !def || branch === def) return null;
    return `the ${OPT_OUT_FILE} marker is only on branch ${branch}; other branches of this clone still have Hunch's instruction blocks and config \u2014 commit and merge it, or run uninstall there too`;
  } catch {
    return null;
  }
}
function pointerOverlay(file) {
  try {
    const v = JSON.parse(readFileSync3(file, "utf8"));
    return typeof v.privateDir === "string" ? v.privateDir : null;
  } catch {
    return null;
  }
}
function planUninstall(root, opts = {}) {
  const purge = !!opts.purge;
  const p = new Planner(root);
  if (!isOptedOut(root)) {
    const file = join3(root, OPT_OUT_FILE);
    p.steps.push({ path: OPT_OUT_FILE, kind: "create", note: "opt-out marker: Hunch will not set itself up here again (commit it so every clone stays opted out)", run: () => writeFileAtomic(file, markerText()) });
  }
  const shared = [
    ["CLAUDE.md", `# ${basename(root)}`],
    ["AGENTS.md", "# AGENTS.md"],
    [".github/copilot-instructions.md", "# Copilot instructions"]
  ];
  for (const rel2 of new Set(shared.map(([doc]) => p.rel(docFile(root, doc))))) {
    p.block(rel2, HUNCH_START, HUNCH_END, "removed the Hunch instruction block (your own text is kept)", (rest) => rest.trim() === "" || shared.some(([doc, title]) => rest.trim() === title && p.rel(docFile(root, doc)) === rel2));
  }
  for (const rel2 of [".cursor/rules/hunch.mdc", ".windsurf/rules/hunch.md"]) {
    const cur = p.text(rel2);
    if (cur === null) continue;
    if (cur.includes(HUNCH_START)) p.steps.push({ path: rel2, kind: "delete", note: "Hunch's rule file", run: () => rmSync(join3(root, rel2), { force: true }) });
    else p.steps.push({ path: rel2, kind: "keep", note: "no Hunch block in it any more, so it is yours; delete it yourself if you don't want it" });
  }
  p.mcpEntry(".mcp.json", "mcpServers");
  p.mcpEntry(".cursor/mcp.json", "mcpServers");
  p.mcpEntry(".vscode/mcp.json", "servers");
  p.mcpEntry(".windsurf/mcp_config.json", "mcpServers");
  p.mcpEntry(".agents/mcp_config.json", "mcpServers");
  for (const [file, host] of [[windsurfMcpFile(), "Windsurf"], [antigravityMcpFile(), "Antigravity"]]) {
    if (!file) continue;
    try {
      const servers = readJsonObj(file).mcpServers;
      if (isObj(servers) && "hunch" in servers) p.steps.push({ path: file, kind: "keep", note: `${host}'s global hunch MCP entry serves every repository on this machine; remove it there if you want Hunch gone everywhere` });
    } catch {
    }
  }
  p.block(".codex/config.toml", TOML_START, TOML_END, "removed the managed hunch MCP block", (rest) => rest.trim() === "", (text) => {
    try {
      parse(text);
      return null;
    } catch (e) {
      return `refusing to edit: could not parse TOML (${e.message}); fix it, then re-run`;
    }
  });
  p.hookConfig(".claude/settings.json", claudeEntry);
  p.hookConfig(".claude/settings.local.json", claudeEntry);
  p.hookConfig(".cursor/hooks.json", providerEntry, (j) => Object.keys(j).every((k) => k === "version"));
  p.hookConfig(".codex/hooks.json", providerEntry);
  p.hookConfig(".github/hooks/hunch.json", providerEntry);
  p.hookConfig(".windsurf/hooks.json", providerEntry);
  p.hookConfig(".devin/hooks.json", providerEntry);
  p.hookConfig(".devin/hooks.v1.json", providerEntry, void 0, true);
  p.json(".agents/hooks.json", "removed the hunch hook group", (json) => {
    if (!("hunch" in json)) return false;
    delete json.hunch;
    return true;
  });
  for (const name of SLASH_COMMAND_FILES) {
    const rel2 = `.claude/commands/${name}`;
    const cur = p.text(rel2);
    if (cur === null) continue;
    if (name.startsWith("hunch-") || cur.includes("hunch:generated")) {
      p.steps.push({ path: rel2, kind: "delete", note: "generated slash command", run: () => rmSync(join3(root, rel2), { force: true }) });
    }
  }
  const ruleFiles = ownRuleFiles(root);
  if (ruleFiles.length) {
    p.steps.push({ path: RULE_FILES_DIR, kind: "delete", note: `${ruleFiles.length} generated rule file(s)`, run: () => {
      for (const f of ruleFiles) rmSync(join3(root, RULE_FILES_DIR, f), { force: true });
      removeEmptyRuleDir(root);
    } });
  }
  const ciRel = ".github/workflows/hunch-guard.yml";
  const ci = p.text(ciRel);
  if (ci !== null) {
    if (normalizedCi(ci) === normalizedCi(ciWorkflowYaml())) {
      p.steps.push({ path: ciRel, kind: "delete", note: "the Hunch Guard CI workflow", run: () => rmSync(join3(root, ciRel), { force: true }) });
    } else {
      p.steps.push({ path: ciRel, kind: "keep", note: "it differs from the workflow Hunch generates (edited?); delete it yourself if you no longer want the Hunch Guard check" });
    }
  }
  const warnings = [];
  if (isGitRepo(root)) {
    const commonDir = gitCommonDir(root);
    const top = gitRun(["rev-parse", "--show-toplevel"], root).stdout;
    const here = top || root;
    const same = (a, b) => isInside(a, b) && isInside(b, a);
    const tops = worktreeTops(root);
    const mainCheckout = tops.main;
    const linked = commonDir !== "" && mainCheckout !== null && !same(mainCheckout, here) && isLinkedWorktree(root);
    const shared2 = (file) => commonDir !== "" && isInside(commonDir, file) || top !== "" && !isInside(top, file);
    const elsewhere = (what, it) => `${what} shared by every worktree of this clone \u2014 run \`hunch uninstall\` from the main checkout (${mainCheckout}) to remove ${it}`;
    let removesShared = false;
    for (const h of planHookRemoval(root)) {
      const path = p.rel(h.path);
      if (h.reason) p.steps.push({ path, kind: "keep", note: h.reason });
      else if (linked && shared2(h.path)) p.steps.push({ path, kind: "keep", note: elsewhere(`Hunch's ${h.hookName} git hook is`, "it") });
      else {
        if (shared2(h.path)) removesShared = true;
        if (h.next === null) p.steps.push({ path, kind: "delete", note: `Hunch's ${h.hookName} git hook`, run: () => rmSync(h.path, { force: true }) });
        else {
          const next = h.next;
          p.steps.push({ path, kind: "edit", note: `removed Hunch's block from the ${h.hookName} git hook (your own lines are kept)`, run: () => {
            writeFileSync2(h.path, next);
            chmodSync(h.path, 493);
          } });
        }
      }
    }
    if (gitConfigHasDrivers(root) && linked) {
      p.steps.push({ path: p.rel(join3(commonDir, "config")), kind: "keep", note: elsewhere("the merge.hunch and merge.hunch-grounding drivers are", "them") });
    } else if (gitConfigHasDrivers(root)) {
      removesShared = true;
      p.steps.push({
        path: commonDir ? p.rel(join3(commonDir, "config")) : ".git/config",
        kind: "edit",
        note: "unregistered the merge.hunch and merge.hunch-grounding drivers",
        run: () => {
          for (const section of ["merge.hunch", "merge.hunch-grounding"]) {
            spawnSync("git", ["config", "--local", "--remove-section", section], { cwd: root, env: targetRepositoryEnv(), stdio: "ignore" });
          }
        }
      });
    }
    const exclude = purge ? stripCloneExclude(root) : null;
    if (exclude && linked) p.steps.push({ path: p.rel(exclude.file), kind: "keep", note: elsewhere("Hunch's ignore block in the git dir is", "it") });
    else if (exclude) {
      if (existsSync3(join3(root, ".hunch-private"))) p.steps.push({ path: p.rel(exclude.file), kind: "keep", note: "its Hunch block still ignores the .hunch-private/ overlay clone" });
      else p.steps.push({ path: p.rel(exclude.file), kind: "edit", note: "removed Hunch's ignore block from the git dir", run: exclude.remove });
    }
    const machineDir = machineHooksDir(root);
    if (machineDir && p.steps.some((s) => s.kind !== "keep" && isInside(machineDir, resolve(root, s.path)))) {
      warnings.push(`the git hooks folder ${machineDir} is shared with other repositories (core.hooksPath), so Hunch's hooks are gone there too; run \`hunch init\` in one that still uses Hunch`);
    }
    const others = linked ? [] : tops.linked.filter((w) => !same(w, here)).map((w) => resolve(w));
    if (removesShared && others.length) {
      warnings.push(`the git hooks and merge drivers are shared with ${others.length === 1 ? "the linked worktree" : `${others.length} linked worktrees`} ${others.join(", ")}, so they are removed there too, though ${others.length === 1 ? "it still has" : "those still have"} Hunch and no ${OPT_OUT_FILE} marker`);
    }
    const onBranch = branchWarning(root);
    if (onBranch) warnings.push(onBranch);
  }
  const attrs = p.text(".gitattributes");
  if (attrs !== null) {
    try {
      assertSafeTopLevelConfigFile(root, ".gitattributes");
      const ours = new Set(ATTR_LINES);
      const lines = attrs.split("\n");
      const kept = lines.filter((l) => !ours.has(l.trim()));
      if (kept.length !== lines.length) p.writeOrDelete(".gitattributes", kept.join("\n"), true, "removed Hunch's merge-driver routes");
    } catch (e) {
      p.refused.push({ path: ".gitattributes", reason: e.message });
    }
  }
  const hunchDir = join3(root, ".hunch");
  const localPointer = join3(hunchDir, "local.json");
  const common = isGitRepo(root) ? gitCommonDir(root) : "";
  const commonPointer = common ? join3(common, "hunch", "local.json") : "";
  const overlays = new Set([localPointer, commonPointer].filter((f) => f && existsSync3(f)).map(pointerOverlay).filter((d) => !!d));
  const inRepoOverlay = existsSync3(join3(root, ".hunch-private"));
  for (const rel2 of [HOOK_LAUNCHER_FILE, LEGACY_HOOK_LAUNCHER_FILE]) {
    const launcher = join3(root, rel2);
    let text = null;
    try {
      if (existsSync3(launcher) && lstatSync2(launcher).isFile() && !lstatSync2(dirname(launcher)).isSymbolicLink()) text = readFileSync3(launcher, "utf8");
    } catch {
      text = null;
    }
    if (text !== null && ownsLauncherText(text)) {
      p.steps.push({ path: rel2, kind: "delete", note: "Hunch's generated agent-hook launcher", run: () => rmSync(launcher, { force: true }) });
    }
  }
  if (!purge) {
    if (existsSync3(hunchDir)) p.steps.push({ path: ".hunch/", kind: "keep", note: "your engineering memory; `hunch uninstall --purge` deletes it" });
  } else {
    const gi = p.text(".gitignore");
    if (gi !== null) {
      try {
        assertSafeTopLevelConfigFile(root, ".gitignore");
        const { next, damaged } = stripManagedGitignore(gi);
        if (damaged) p.refused.push({ path: ".gitignore", reason: "a Hunch block has no closing marker; remove it by hand, then re-run" });
        else if (next !== gi) {
          if (inRepoOverlay) p.steps.push({ path: ".gitignore", kind: "keep", note: "its Hunch block still ignores the .hunch-private/ overlay clone; delete that clone yourself (after pushing it), then re-run `hunch uninstall --purge`" });
          else p.writeOrDelete(".gitignore", next, true, "removed Hunch's ignore blocks");
        }
      } catch (e) {
        p.refused.push({ path: ".gitignore", reason: e.message });
      }
    }
    const npmignore = p.text(".npmignore");
    if (npmignore !== null && stripNpmignore(npmignore) !== npmignore) p.steps.push({ path: ".npmignore", kind: "edit", note: "removed Hunch's lines", run: () => writeFileAtomic(join3(root, ".npmignore"), stripNpmignore(npmignore)) });
    if (existsSync3(hunchDir)) p.steps.push({ path: ".hunch/", kind: "delete", note: `engineering memory, config and derived index (--purge)${!common && existsSync3(join3(personalDir(root), ".hunch")) ? ", including the records you kept private on this machine" : ""}`, run: () => rmSync(hunchDir, { recursive: true, force: true }) });
    const cache = join3(root, ".hunch-cache");
    if (existsSync3(cache)) p.steps.push({ path: ".hunch-cache/", kind: "delete", note: "derived cache", run: () => rmSync(cache, { recursive: true, force: true }) });
    if (common) {
      for (const file of [commonPointer, separateGitDirLink(common)]) {
        if (existsSync3(file)) p.steps.push({ path: p.rel(file), kind: "delete", note: "this clone's Hunch pointer in the git dir", run: () => rmSync(file, { force: true }) });
      }
      const kept = isLinkedWorktree(root) ? null : KeptRecords.open(root, hunchDir)?.dir;
      if (kept && existsSync3(kept)) p.steps.push({ path: p.rel(kept), kind: "delete", note: "this clone's safety copies of its memory records", run: () => {
        rmSync(kept, { recursive: true, force: true });
        rmSync(join3(common, "hunch", "rewrites.json"), { force: true });
        for (const dir of [dirname(kept), join3(common, "hunch")]) try {
          rmdirSync(dir);
        } catch {
        }
      } });
    }
  }
  if (common && existsSync3(join3(common, WORKTREE_RECORDS))) {
    p.steps.push({ path: p.rel(join3(common, WORKTREE_RECORDS)), kind: "keep", note: "records saved from removed worktrees (hunch worktree records); no other copy may exist, delete it yourself if you don't want them" });
  }
  if (common && existsSync3(join3(personalDir(root), ".hunch"))) {
    p.steps.push({ path: p.rel(personalDir(root)), kind: "keep", note: "records you kept private on this machine (hunch work); no other copy exists, delete it yourself if you don't want them" });
  }
  for (const dir of overlays) {
    p.steps.push({ path: p.rel(dir), kind: "keep", note: "a private/shared overlay clone: its own repository with memory that may not be pushed; never deleted here" });
  }
  return { root, purge, steps: p.steps, refused: p.refused, warnings };
}
var PRUNE_DIRS = [
  ".claude/commands",
  ".claude/rules",
  ".claude",
  ".cursor/rules",
  ".cursor",
  ".windsurf/rules",
  ".windsurf",
  ".devin",
  ".vscode",
  ".github/hooks",
  ".github/workflows",
  ".github",
  ".codex",
  ".agents"
];
function applyUninstall(plan) {
  if (plan.refused.length) throw new Error("refusing to apply an uninstall plan that has refusals");
  const applied = [];
  const failed = [];
  for (const step of plan.steps) {
    try {
      step.run?.();
      applied.push(step);
    } catch (e) {
      const code = e.code;
      failed.push({ path: step.path, error: e.message, ...code ? { code } : {} });
      if (step.path === OPT_OUT_FILE) return { applied, failed };
    }
  }
  for (const rel2 of PRUNE_DIRS) {
    const dir = join3(plan.root, rel2);
    try {
      if (readdirSync2(dir).length === 0) rmdirSync(dir);
    } catch {
    }
  }
  if (plan.purge) {
    const common = isGitRepo(plan.root) ? gitCommonDir(plan.root) : "";
    if (common) {
      const dir = join3(common, "hunch");
      try {
        if (readdirSync2(dir).length === 0) rmdirSync(dir);
      } catch {
      }
    }
  }
  return { applied, failed };
}
function formatUninstallPlan(plan, dryRun) {
  if (plan.refused.length) return plan.refused.map((r) => `  \u2717 ${r.path}: ${r.reason}`);
  const verb = (k) => ({ edit: dryRun ? "would edit" : "edited", delete: dryRun ? "would delete" : "deleted", create: dryRun ? "would create" : "created", keep: "kept" })[k];
  const icon = (k) => k === "keep" ? "\xB7" : "\u2713";
  const out = [];
  for (const s of plan.steps) out.push(`  ${icon(s.kind)} ${verb(s.kind)} ${s.path} \u2014 ${s.note}`);
  for (const w of plan.warnings ?? []) out.push(`  \u26A0 ${w}`);
  return out;
}
function uninstallObstacle(root, failed) {
  const folder = failed.find((f) => f.path === OPT_OUT_FILE && statSync(join3(root, OPT_OUT_FILE), { throwIfNoEntry: false })?.isDirectory());
  if (folder) return `${OPT_OUT_FILE} has to be a file, and a folder of that name stands there. Move it away, then run it again.`;
  const every = (...codes) => failed.every((f) => codes.includes(f.code ?? ""));
  if (every("EROFS")) return `${root} is read-only, so Hunch can't be taken out of it. Run this where the project can be written to.`;
  if (every("EBUSY")) return "Another program still has these files open. Close your editor and assistant, then run it again.";
  const writable = (path) => {
    try {
      accessSync(path, constants.W_OK);
      return true;
    } catch {
      return false;
    }
  };
  const locked = failed.some((f) => {
    const at = resolve(root, f.path);
    return !writable(root) || existsSync3(at) && !writable(at) || existsSync3(dirname(at)) && !writable(dirname(at));
  });
  if (!locked && every("EBUSY", "EPERM", "EACCES")) return "Another program still has these files open, or they belong to another user. Close your editor and assistant, then run it again.";
  if (every("EACCES", "EPERM", "EROFS")) return `You have no permission to change these files in ${root}. Run it as the user they belong to, or get write permission first.`;
  return "Put these right, then run it again.";
}
var INSTRUCTIONS = /(?:^|\/)(?:CLAUDE|AGENTS|copilot-instructions)\.md$|\/rules\//;
function uninstallSummary(plan, applied) {
  const gone = applied.filter((s) => s.kind === "edit" || s.kind === "delete"), parts = /* @__PURE__ */ new Set();
  for (const s of gone) {
    parts.add(INSTRUCTIONS.test(s.path) ? "the instructions for your assistants" : /git hook|merge.*(?:drivers|routes)|merge-driver/.test(s.note) ? "the Git hooks" : s.path.startsWith(".github/workflows/") ? "the check on GitHub" : s.path === ".hunch/" ? "the memory (.hunch/)" : /ignore$|exclude$|^\.hunch-cache|git dir|safety copies/.test(`${s.path}`) || /git dir|safety copies|derived cache/.test(s.note) ? "its own leftovers" : "the assistant settings");
  }
  const memory = applied.find((s) => s.kind === "keep" && s.path === ".hunch/");
  return [
    ...parts.size ? [`  \u2713 Taken out: ${[...parts].join(", ")}. Your own text and settings stay`] : [],
    ...memory ? ["  \u2713 Your memory is kept in .hunch/ (hunch uninstall --purge deletes it too)"] : [],
    ...applied.filter((s) => s.kind === "keep" && s !== memory).map((s) => `  \xB7 Still there: ${s.path} \u2014 ${s.note}`),
    ...(plan.warnings ?? []).map((w) => `  \u26A0 ${w}`)
  ];
}

// src/cli/setupCommands.ts
function initRanHere(root) {
  const says = (file, text) => {
    try {
      return readFileSync4(join4(root, file), "utf8").includes(text);
    } catch {
      return false;
    }
  };
  return says("CLAUDE.md", HUNCH_START) || says("AGENTS.md", HUNCH_START) || says(".mcp.json", '"hunch"') || says(".gitattributes", "merge=hunch");
}
function memoryInGit(root) {
  try {
    return execFileSync("git", ["ls-files", "--", ".hunch"], { cwd: root, encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim() !== "";
  } catch {
    return false;
  }
}
function commitHabit(hunchDir, autoCommit, overlay, awaited = false) {
  if (!autoCommit) return "auto-commit off, you commit memory yourself";
  if (overlay) return "memory is committed and pushed in its own repository";
  switch (readAutoCommitPolicy(hunchDir).kind) {
    case "next-commit":
      return awaited ? "Hunch makes no commits of its own; memory waits in .hunch/ until you add the pre-commit lines below" : "Hunch makes no commits of its own, memory rides your next commit";
    case "milestones":
      return "one memory commit per finished operation";
    case "off":
    case "invalid":
      return "auto-commit off, you commit memory yourself";
    case "branches":
      return "auto-commit on for the branches in .hunch/config.json";
    default:
      return "auto-commit on, except on the default branch";
  }
}
function memoryOnly(root) {
  if (!isGitRepo(root)) return fail("Hunch keeps its memory in a git project, and this folder is not one.");
  if (memoryPolicyProblem(hunchPaths(root))) return fail(unreadablePolicyLine(memoryPolicyProblem(hunchPaths(root))));
  takeBackNo(root);
  if (hasMemory(root)) {
    console.log(`${basename2(root)} has Hunch memory already.`);
    return;
  }
  const { store } = storeFor();
  try {
    store.json.ensureDirs();
    ensureGitignore(root);
    makeIndexLocal(root);
    writeConfig(hunchPaths(root), { auto_commit: "next-commit" });
  } finally {
    store.close();
  }
  console.log(`\u2713 Hunch remembers in ${basename2(root)} from now on. New: .hunch/ and its lines in .gitignore.`);
  const ignored = store.privateDir ? null : memoryIgnoreRule(root);
  if (ignored) console.log(`\u26A0 ${describeMemoryIgnoreRule(ignored)}`);
}
function takeBackNo(root) {
  if (!isOptedOut(root)) return false;
  rmSync2(join4(root, OPT_OUT_FILE));
  return true;
}
async function mapPool(items, limit, fn) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
}
function sayUnread(root, say) {
  const unread = unreadLanguages(root);
  if (unread.length) say(`  not indexed, no parser yet: ${listUnread(unread)}. Decisions, rules and checks work for them; structure and dependents don't.`);
}
function configAbortsInit(paths) {
  try {
    const parsed = parseConfigText(readFileSync4(paths.config, "utf8"));
    return !parsed || typeof parsed !== "object" || Array.isArray(parsed);
  } catch {
    return true;
  }
}
function registerSetupCommands(program) {
  program.command("init").description("Set Hunch up in this project. Safe to run again.").option("--no-index", "skip the initial repo index").option("--no-enforce", "do not install the advisory pre-commit constraint guard").option("--enforce-strict", "make the pre-commit guard FAIL the commit on a direct, high-confidence, non-stale blocking invariant (kept on later runs)").option("--no-enforce-strict", "make a strict pre-commit guard advisory again").option("--no-providers", "skip scaffolding non-Claude assistant configs (Cursor / VS Code / Windsurf / Antigravity / Codex / AGENTS.md)").option("--no-agent-hooks", "skip installing all assistant lifecycle hooks (MCP + grounding are still configured)").option("--firmness <level>", "agent-hook firmness: off | advisory | firm | strict").option("--private-sync", "post-commit synthesis writes captured decisions into the overlay repo (HUNCH_PRIVATE_DIR), never the public store").option("--shared-sync", "alias of --private-sync (for teams using one shared overlay repo for any code repo)").option("--auto-commit", "let captures be committed again after --no-auto-commit").option("--no-auto-commit", "never commit captures, here or in the overlay repo (kept on later runs). By default an overlay repo is committed and pushed, and in a new repository memory rides your own next commit (see hunch quiet)").option("--memory-only", "only the memory folder: for a project that gets Hunch from the plugin for a Claude account").option("--all-assistants", "configure every supported assistant, not only those found on this machine or in this repository").option("--details", "print every setup step and the per-assistant integration status").action((opts) => {
    if (samePathLoose(findRoot(), homedir()) && !isGitRepo(findRoot())) return fail(samePathLoose(process.cwd(), homedir()) ? "this is your home folder, not a project, so nothing was set up. Go into your project and run hunch init there." : "Hunch is set up in your home folder, and this folder counts as part of it, so nothing was changed. Run git init here first, then hunch init.");
    if (opts.memoryOnly) return memoryOnly(findRoot());
    if (opts.firmness !== void 0 && !isFirmness(opts.firmness)) {
      return fail(`--firmness must be one of: ${FIRMNESS_LEVELS.join(", ")}`);
    }
    const root = findRoot();
    const newer = newerHere(root);
    if (newer) return fail(newerLine(newer));
    const paths = hunchPaths(root);
    const unreadable = existsSync4(paths.config) && configAbortsInit(paths);
    if (unreadable) {
      console.log(unreadablePolicyLine(memoryPolicyProblem(paths) ?? ".hunch/config.json is not a JSON object"));
      return fail(`nothing was set up or changed: ${paths.config} can't be read. Fix or remove it, then re-run \`hunch init\`.`);
    }
    const cameBack = takeBackNo(root);
    const firstInit = isGitRepo(root) && !initRanHere(root) && !memoryInGit(root);
    const usesClaude = hasClaudeCode(root);
    let untrusted = unconnectedTeam(root);
    const own = untrusted ? new HunchStore(paths) : null;
    if (own?.privateDir) {
      own.close();
      untrusted = null;
    }
    const { store, teamWired } = own && untrusted ? { store: own, teamWired: null } : openTeamStore(root);
    const inv = resolveInvocation();
    const lines = [];
    const say = (text) => {
      lines.push({ text, warn: text.includes("\u26A0") });
    };
    const sayHook = (group, installed) => {
      const warn = group.some((l) => l.includes("\u26A0"));
      for (const text of group) lines.push({ text, warn });
      if (!warn) summary.hooks.push(installed);
    };
    const summary = { index: "", commits: "", hooks: [], assistants: ["Claude Code"], skipped: [] };
    say(`\u{1F9E0} Initializing Hunch at ${root}`);
    if (cameBack) say(`  \u2713 removed ${OPT_OUT_FILE}: Hunch is back in this project`);
    store.json.ensureDirs();
    say(`  \u2713 .hunch/ scaffolded (schema v${readManifest(paths).schema_version})`);
    if (teamWired) say(`  \u2713 connected to the team's shared memory store (from .hunch/team.json) \u2192 ${teamWired}`);
    const gi = ensureGitignore(root);
    if (gi.action !== "unchanged") say(`  \u2713 .gitignore ${gi.action} (Hunch runtime index excluded)`);
    if (firstInit && !localIndexBlocker(store)) {
      makeIndexLocal(root);
      say("  \u2713 derived code graph kept out of git (every clone rebuilds it)");
    } else if (!firstInit && keepNewGraphLocal(store, root)) say(`  \u2713 ${GRAPH_KEPT_LOCAL}`);
    for (const line of describeGitignoreUpgrade(upgradeManagedGitignore(root))) lines.push({ text: `  \u2713 ${line}`, warn: line.includes("git index") });
    if (keepOutOfNpm(root)) say("  \u2713 .npmignore: Hunch's memory stays out of the npm package");
    const npmLine = npmMemoryLine(root);
    if (npmLine) lines.push({ text: `  \u26A0 ${npmLine}.`, warn: true });
    if (!store.privateDir) {
      const ignored = memoryIgnoreRule(root);
      if (ignored) say(`  \u26A0 ${describeMemoryIgnoreRule(ignored)}`);
      const policyProblem = memoryPolicyProblem(paths);
      if (policyProblem) lines.push({ text: unreadablePolicyLine(policyProblem), warn: true });
      else if (untrusted) lines.push({ text: `  \u26A0 this project's shared memory (${untrusted.shared_repo}) isn't connected on this machine, so none of it is shown and nothing can be saved. If this is your team's: hunch shared --trust`, warn: true });
      else if (store.memoryPolicy.home === "overlay") lines.push({ text: NO_OVERLAY_POLICY_LINE, warn: true });
    }
    let restoredOverlay = false;
    if (store.overlaySource === "machine-profile" && store.privateDir) {
      const localFile = join4(paths.hunch, "local.json");
      let existingLocal;
      try {
        existingLocal = readOverlaySetupLocal(localFile);
      } catch {
        existingLocal = null;
      }
      if (existingLocal === null) {
        say(`  \u26A0 refusing to rewrite ${localFile} to restore the overlay from this machine's profile: it is not a JSON object. Fix or remove it, then re-run \`hunch init\`.`);
      } else {
        const overlayMode = store.mode === "shared" ? "shared" : "private";
        writeFileAtomic(localFile, JSON.stringify({ ...existingLocal, privateDir: store.privateDir, autoCommit: store.autoCommit, mode: overlayMode }, null, 2) + "\n");
        ensureSharedOverlayPointer(root, store.privateDir, store.autoCommit, overlayMode, true);
        restoredOverlay = true;
        console.log(`memory: restored overlay ${store.privateDir} (${overlayMode}) from this machine's profile`);
      }
    }
    if (opts.index !== false) {
      if (carriedByPlugin()) {
        store.reindex();
        say("  \u2713 code graph: built with your next commit");
      } else if (isGitRepo(root) && revExists("HEAD", root)) {
        let res = null;
        try {
          res = indexRepo(store, root, { source: { kind: "commit", ref: "HEAD" } });
        } catch (error) {
          if (!(error instanceof LanguageUnreadableError) && !graphRetryHeld(root)) noteGraphFailure(root, error.message);
          lines.push({ text: `  \u26A0 no code graph: ${error.message.replace(/^the project was not indexed: /, "").replace(/\.$/, "")}. Try again later with \`hunch index\`.`, warn: true });
        }
        store.reindex();
        if (res) {
          say(`  \u2713 indexed committed HEAD (${res.files} files) \u2192 ${res.symbols} symbols, ${res.edges} edges, ${res.components} components`);
          summary.index = `indexed committed HEAD (${many(res.files, "file")}, ${many(res.symbols, "symbol")})`;
          for (const item of res.coverage) {
            const reasons = Object.entries(item.reasons).map(([reason, count]) => `${reason}:${count}`).join(", ");
            say(`    coverage ${item.language}: ${item.eligible} eligible \xB7 ${item.parsed} parsed \xB7 ${item.skipped} skipped${reasons ? ` (${reasons})` : ""}`);
          }
          if (res.skipped) say(`  \u26A0 ${res.skipped} file(s) could not be parsed (skipped)`);
          for (const line of describeUnreadLanguages(res)) lines.push({ text: `  \u26A0 ${line}`, warn: true });
        }
        sayUnread(root, say);
      } else {
        store.json.replaceAll("symbols", []);
        store.json.replaceAll("edges", mergeScannedEdges(store.json.loadAll("edges"), []));
        store.json.replaceAll("components", []);
        store.reindex();
        say("  \u26A0 skipped code graph: no committed HEAD \u2014 your first commit builds it");
      }
    }
    const autoCommit = opts.autoCommit ?? store.autoCommit;
    if (opts.autoCommit === false || opts.autoCommit && !store.autoCommit) {
      const localFile = join4(paths.hunch, "local.json");
      let existing = {};
      if (existsSync4(localFile)) {
        try {
          const parsed = JSON.parse(readFileSync4(localFile, "utf8"));
          existing = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
        } catch {
          existing = null;
        }
      }
      if (existing === null) {
        say(`  \u26A0 refusing to rewrite ${localFile}: it is not a JSON object and may hold your private-overlay pointer. Fix or remove it, then re-run \`hunch init ${opts.autoCommit ? "--auto-commit" : "--no-auto-commit"}\`.`);
      } else {
        writeFileAtomic(localFile, JSON.stringify({ ...existing, autoCommit }, null, 2) + "\n");
        say(`  \u2713 local auto-commit preference ${autoCommit ? "ON" : "OFF (an explicit hook --commit flag still takes precedence)"}`);
      }
    }
    const installs = [];
    let hookCommit = autoCommit;
    if (isGitRepo(root)) {
      const existingPostCommit = hookReport(root).postCommit;
      const overlayHook = restoredOverlay || !!store.privateDir && existingPostCommit.state === "installed" && !!existingPostCommit.flags?.includes("--private");
      const syncToOverlay = !!(opts.privateSync || opts.sharedSync) || overlayHook;
      if (hookCommit && opts.autoCommit === void 0 && isLinkedWorktree(root)) {
        const existingHook = hookReport(root).postCommit;
        if (existingHook.state === "installed") hookCommit = existingHook.flags?.includes("--commit") ?? false;
      }
      const localOnly = overlayHook ? store.mode !== "shared" : syncToOverlay;
      const h = installPostCommitHook(root, inv.shell, { private: syncToOverlay, commit: hookCommit, localOnly });
      installs.push(h);
      sayHook(formatHookInstall(root, "post-commit hook", h, ` (learning loop)${syncToOverlay ? " \u2014 syncs to the shared overlay" : ""}`), "post-commit");
      if (opts.autoCommit === false && hookReport(root).postCommit.flags?.includes("--commit")) {
        say("  \u26A0 the shared post-commit hook still auto-commits. To change it, re-run `hunch init --no-auto-commit` using a global install or the main checkout's Hunch.");
      }
      const pm = installPostMergeHook(root, inv.shell);
      installs.push(pm);
      sayHook(formatHookInstall(root, "post-merge hook", pm, " (squash-merge provenance repair + re-syncs grounding docs after a merge that brought memory in)"), "post-merge");
      const pc = installPostCheckoutHook(root, inv.shell);
      installs.push(pc);
      sayHook(formatHookInstall(root, "post-checkout hook", pc, " (workspace ledger: records this machine's branches + worktrees on checkout)"), "post-checkout");
      const m = installMergeDriver(root, inv.shell);
      say(`  \u2713 team merge driver ${m.action}`);
      if (carriedByPlugin()) lookAgain(root);
      let awaited = false;
      if (opts.enforce !== false || opts.enforceStrict) {
        const guard = hookReport(root).preCommit;
        const strict = opts.enforceStrict ?? (!!guard.flags?.includes("--strict") && !strictGuardSoftened(guard.path));
        const p = installPreCommitHook(root, inv.shell, strict);
        installs.push(p);
        awaited = !!p.snippet && preCommitFoldMissing(root);
        sayHook(formatHookInstall(root, "pre-commit constraint guard", p, ` (${strict ? "strict \u2014 fails only on a change that breaks a high-confidence blocking invariant" : "advisory \u2014 flags invariants in scope or blast radius"})`), `pre-commit guard (${strict ? "strict" : "advisory"})`);
      }
      const overlay = syncToOverlay || store.unified;
      const ownCommits = !firstInit && hookCommit && opts.autoCommit !== true && !overlay && memoryInGit(root) && !defaultBranchCommitsAllowed(paths.hunch);
      const moved = (firstInit || ownCommits) && autoCommitUnset(paths) && useNextCommit(root, firstInit && awaited) && ownCommits;
      if (moved) recordHeldCaptures(paths.hunch);
      summary.commits = commitHabit(paths.hunch, hookCommit, overlay, awaited);
      say(`  \u2713 ${summary.commits}`);
      if (moved) console.log('  \u21B3 changed: Hunch made a commit of its own after yours until now. Commit .hunch/config.json so the whole team has this; `"auto_commit": true` there brings the separate commits back.');
      for (const line of machineHooksLine(root)) say(line);
    } else {
      say("  \u26A0 not a git repo \u2014 skipped hooks, so nothing is learned from commits: run `git init`, then `hunch sync`");
    }
    const unfinished = [];
    try {
      const mcp = writeMcpJson(root, inv.mcp);
      say(`  \u2713 wrote ${rel(root, mcp)} (registers the Hunch MCP server \u2014 canonical, path-keyed; prefer over a global \`claude mcp add\`)`);
    } catch (e) {
      unfinished.push(`.mcp.json: ${e.message}`);
    }
    const cmds = writeSlashCommands(root);
    say(`  \u2713 wrote ${cmds.written.length} slash commands (/hunch-why, /hunch-fix, /hunch-fragile, /capture, /heal, /audit)`);
    for (const s of cmds.skipped) {
      say(`  \u26A0 kept your existing ${rel(root, s)} (no hunch:generated marker \u2014 delete the file and re-run init to adopt Hunch's version)`);
    }
    const cmd = writeKeepingCounts(root, "CLAUDE.md", store, (o) => updateClaudeMd(root, store, o));
    say(`  \u2713 updated ${rel(root, cmd)} with ambient Hunch context`);
    bringRuleFiles(root, store);
    const firmness = writeConfig(paths, opts.firmness ? { firmness: opts.firmness } : {}).firmness;
    if (opts.agentHooks !== false) {
      const hookCmd = claudeAgentHookCommand(root, inv, (text) => lines.push({ text, warn: !firstInit || text.includes("\u26A0") }), gitIgnored(root, [HOOK_LAUNCHER_FILE]).length > 0);
      try {
        const a = installClaudeHooks(root, hookCmd, wantsServerHooks(root));
        say(`  \u2713 Claude Code agent hooks ${a.action} (firmness: ${firmness} \u2014 change with \`hunch firmness <level>\`)`);
      } catch (e) {
        unfinished.push(`Claude Code hooks: ${e.message}`);
      }
      if (!unfinished.length && gitIgnored(root, [".claude/settings.json"]).length) lines.push({ text: "  \u26A0 git ignores .claude/settings.json, so these hooks stay on this checkout: run `hunch init` once in every clone and worktree, or let git track that file", warn: true });
    }
    if (opts.providers !== false) {
      const detected = detectAssistants(root);
      const only = opts.allAssistants || detected.size === 0 && !usesClaude ? void 0 : detected;
      const ps = scaffoldProviders(root, inv.mcp, store, { agentHooks: opts.agentHooks !== false, only });
      const ok = ps.filter((p) => !p.error);
      summary.assistants.push(...ok.map((p) => p.assistant === "Any (AGENTS.md)" ? "any tool that reads AGENTS.md" : p.assistant));
      if (only) summary.skipped = PROVIDER_ASSISTANTS.filter((a) => !only.has(a));
      if (summary.skipped.length) say(`  \u2713 not configured (not found on this machine or in this repository): ${summary.skipped.join(", ")} \u2014 add them with \`hunch init --all-assistants\``);
      const total = ok.reduce((a, p) => a + p.files.length, 0);
      say(`  \u2713 wrote ${total} multi-assistant config file(s) \u2192 ${ok.map((p) => p.assistant).join(", ")}`);
      for (const p of ps) if (p.error) unfinished.push(`${p.assistant}: ${p.error}`);
    }
    reportClaudeConfigHeal(say);
    if (ensureSharedOverlayPointer(root, store.privateDir, store.privateAutoCommit, store.mode === "shared" ? "shared" : "private", true)) {
      say(`  \u2713 private overlay registered at the git common dir \u2014 shared by every worktree of this repo`);
    }
    for (const line of sharedHooksNote(root, installs)) say(line);
    const draftable = isGitRepo(root) && revExists("HEAD", root) && !store.allRecs("decisions").length && !store.allRecs("constraints").length;
    store.close();
    if (unfinished.length) {
      summary.assistants = summary.assistants.filter((a) => !unfinished.some((u) => u.startsWith(a)));
      lines.push(...["  \u26A0 not set up, because a file can't be edited as it is (everything else is done):", ...unfinished.map((u) => `    ${u}`)].map((text) => ({ text, warn: true })));
      if (unfinished.some((u) => u.startsWith("Claude Code"))) process.exitCode = 1;
    }
    if (opts.details) {
      for (const l of lines) console.log(l.text);
      console.log("\n" + formatIntegrationHealth(inspectIntegrations(root)));
      console.log("\nTask reporting is configured through Hunch's agent instructions; actual agent activity has not been verified by setup. Reconnect the agent, then work normally. Completed task reports are available with `hunch report`.");
      console.log(reportActivity(root));
      console.log("Cold start? Seed from history:  hunch backfill --since 90d");
      console.log("\n\u2B50 If Hunch earns its keep, a star helps others find it \u2192 https://github.com/davesheffer/hunch");
      return;
    }
    console.log(`\u{1F9E0} Hunch is ${unfinished.length ? "partly " : ""}set up in ${root}`);
    if (!untrusted) console.log(`  \u2713 memory: .hunch/${teamWired ? ` (connected to your team's shared store)` : ""}`);
    if (summary.index) console.log(`  \u2713 code index: ${summary.index}`);
    if (summary.hooks.length) console.log(`  \u2713 git hooks: ${summary.hooks.join(", ")} (${summary.commits})`);
    else if (summary.commits) console.log(`  \u2713 commits: ${summary.commits}`);
    if (cameBack) console.log(`  \u2713 back in this project: ${OPT_OUT_FILE} is gone; commit that too`);
    console.log(`  \u2713 assistants: ${summary.assistants.join(", ")}`);
    if (summary.skipped.length) console.log(`    not found here, so not configured: ${summary.skipped.join(", ")} (add with --all-assistants)`);
    for (const l of lines) if (l.warn) console.log(l.text);
    if (!untrusted) console.log(`
Next: reload your assistant${firstInit ? ", and commit the new files: teammates and other copies of this project get Hunch from them." : ", then ask it why a file you're about to change is built that way."}`);
    if (!untrusted && draftable) console.log("No memory yet? Draft it from this repository's history: hunch backfill --since 90d");
    console.log("More: hunch init --details (everything that was written) \xB7 hunch doctor (check the setup)");
  });
  program.command("uninstall").description("Remove what Hunch installed in this project. Your memory in `.hunch/` stays unless you ask otherwise.").option("--dry-run", "print what would change and write nothing").option("--purge", "also delete .hunch/ (the engineering memory), the derived cache, Hunch's .gitignore blocks and this clone's pointer in the git dir").option("--details", "list every file that was changed or left alone").action((opts) => {
    const root = findRoot();
    const plan = planUninstall(root, { purge: !!opts.purge });
    if (plan.refused.length) {
      console.error(`Hunch uninstall at ${root}: nothing was changed \u2014 fix the file(s) below, then re-run.`);
      for (const line of formatUninstallPlan(plan, !!opts.dryRun)) console.error(line);
      process.exitCode = 1;
      return;
    }
    const { applied, failed } = opts.dryRun ? { applied: plan.steps, failed: [] } : applyUninstall(plan);
    const header = opts.dryRun ? "Hunch uninstall (dry run \u2014 nothing written)" : !failed.length ? "Hunch uninstalled" : applied.some((s) => s.kind !== "keep") ? "Hunch partly uninstalled" : "Hunch uninstall: nothing was changed";
    console.log(`${header} at ${root}${opts.purge ? " (--purge)" : ""}`);
    if (!plan.steps.some((s) => s.kind !== "keep")) console.log("  nothing to remove \u2014 Hunch is not installed here");
    const all = opts.details || opts.dryRun || failed.length > 0;
    for (const line of all ? formatUninstallPlan({ ...plan, steps: applied }, !!opts.dryRun) : uninstallSummary(plan, applied)) console.log(line);
    if (failed.length) {
      console.error(`
\u2717 ${uninstallObstacle(root, failed)}`);
      const plain = !opts.details && failed.every((f) => ["EROFS", "EACCES", "EPERM", "EBUSY"].includes(f.code ?? ""));
      if (!plain || !failed.every((f) => f.code === "EROFS")) for (const f of failed) console.error(`  \u2717 ${f.path}${plain ? "" : `: ${f.error}`}`);
      process.exitCode = 1;
      return;
    }
    if (!opts.dryRun && plan.steps.some((s) => s.path === OPT_OUT_FILE)) {
      console.log(`
${isGitRepo(root) ? `Commit this, ${OPT_OUT_FILE} included, so that Hunch stays out of every copy of the project. ` : ""}To use it again: hunch init`);
    }
  });
  program.command("index").description("Read the code again.").option("--no-auto-commit", "refresh the graph without committing it (for validation and release gates)").option("--public-only", "use only the records committed here, as CI without the shared memory does; commits nothing").action((opts) => {
    const { store, root } = storeFor();
    store.json.ensureDirs();
    ensureGitignore(root, { upgradeExisting: false });
    if (isGitRepo(root) && ["installed", "stale"].includes(hookReport(root).postCommit.state)) {
      const inv = resolveInvocation().shell;
      installPostMergeHook(root, inv);
      installPostCheckoutHook(root, inv);
    }
    if (!opts.publicOnly && keepNewGraphLocal(store, root)) console.log(GRAPH_KEPT_LOCAL);
    const res = indexRepo(store, root, { requireClean: true });
    const { counts } = store.reindex();
    try {
      learnStatedReasons(root, store.recs("decisions"));
    } catch {
    }
    const shouldAutoCommit = opts.autoCommit !== false && !opts.publicOnly && store.autoCommit;
    const healed = shouldAutoCommit && publicFlushCommitsGrounding(store, root) ? [] : refreshExistingGrounding(root, store, { asked: true });
    console.log(`Indexed ${res.files} files:`);
    console.log(`  ${counts.symbols} symbols, ${counts.edges} edges, ${counts.components} components`);
    for (const item of res.coverage) {
      const reasons = Object.entries(item.reasons).map(([reason, count]) => `${reason}:${count}`).join(", ");
      console.log(`  coverage ${item.language}: ${item.eligible} eligible \xB7 ${item.parsed} parsed \xB7 ${item.skipped} skipped${reasons ? ` (${reasons})` : ""}`);
    }
    if (healed.length) console.log(`  grounding refreshed: ${healed.join(", ")}`);
    if (res.skipped) console.log(`  \u26A0 ${res.skipped} file(s) could not be parsed (skipped)`);
    sayUnread(root, console.log);
    for (const line of describeUnreadLanguages(res)) console.log(`  \u26A0 ${line}`);
    if (shouldAutoCommit) {
      pumpMemoryHomes(
        store,
        root,
        store.privateDir ? ["public", "private"] : ["public"],
        "hunch: refresh index"
      );
    }
    store.close();
  });
  program.command("backfill").description("Draft decisions from the project's history.").option("--since <spec>", "how far back, e.g. 90d", "90d").option("--max <n>", "max commits to process", "40").option("--concurrency <n>", "commits to synthesize in parallel (the LLM call is the bottleneck)", "4").option("--deep", "Deep Synthesis: sample the initiating provider repeatedly and reconcile advisory drafts").option("--verify", "Critic pass: audit each draft against its commit, prune unsupported alternatives/consequences, down-weight weak grounding (extra provider call; advisory)").option("--samples <n>", "sample the initiating provider n times per commit and reconcile (default 2 under --deep)").action(async (opts) => {
    const { store, root } = storeFor();
    if (!isGitRepo(root)) return fail("backfill needs a git repo");
    if (!/\d|\b(?:last|ago|yesterday|today|midnight|noon)\b/i.test(opts.since)) return fail(`--since takes a time span like 90d or a date like 2026-01-31 (got "${opts.since}")`);
    store.json.ensureDirs();
    const commits = logSince(opts.since, root, Number(opts.max));
    const conc = Math.max(1, Math.min(16, Number(opts.concurrency) || 4));
    console.log(`Backfilling from ${commits.length} commit(s) since ${opts.since} (concurrency ${conc})\u2026`);
    if (!opts.deep && commits.length > 0) {
      const ctxProvider = await selectProvider({ root });
      const ctxWarning = await maybeWarnOllamaContext(ctxProvider.name, process.env);
      if (ctxWarning !== null) console.log(ctxWarning);
    }
    let written = 0, skipped = 0, llm = 0, heuristic = 0, fellBack = 0;
    const home = store.captureHome(false, "decisions");
    const samples = parseSamples(opts.samples);
    await mapPool(commits, conc, async (sha) => {
      const r = await syncCommit(store, root, sha, { deep: opts.deep, verify: opts.verify, samples });
      if (r.status === "written") {
        written++;
        if (r.fallbackReason) fellBack++;
        else if (r.provider && r.provider !== "deterministic") llm++;
        else heuristic++;
        process.stdout.write(`  ${r.fallbackReason ? "\u26A0" : "\u2713"} ${sha.slice(0, 8)} ${r.decision?.title.slice(0, 64) ?? ""}
`);
        if (r.fallbackReason) process.stdout.write(`      heuristic draft instead: ${r.fallbackReason}
`);
      } else skipped++;
    });
    store.reindex();
    if (written && home === "public" && !store.autoCommit) writeKeepingCounts(root, "CLAUDE.md", store, (o) => updateClaudeMd(root, store, o), true);
    if (written) pumpMemoryHome(store, root, home, `hunch: backfill ${written} decision(s)`);
    const fellBackNote = fellBack ? `, ${fellBack} heuristic after the LLM failed` : "";
    console.log(`Done: ${written} decision(s) seeded (${llm} via LLM, ${heuristic} heuristic${fellBackNote}), ${skipped} skipped (trivial/not substantive/already-captured).`);
    store.close();
  });
  program.command("fold-held").description("Add waiting memory to the commit being made. The git hook runs this.").option("--quiet", "no output on success (a reason for staging nothing still prints)").option("--stow", "instead: put records aside that wait for a commit on another branch (run by the post-checkout hook)").action((opts) => {
    if (opts.stow) stowWaiting(hunchPaths(findRoot()).hunch);
    else foldHeld(findRoot(), !!opts.quiet);
    process.exitCode = 0;
  });
}

export {
  writeCiWorkflow,
  refreshCiWorkflows,
  npmMemoryLine,
  optOutMessage,
  planUninstall,
  registerSetupCommands
};
