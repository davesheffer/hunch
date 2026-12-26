/**
 * The learning loop's write step (DESIGN.md §4, §5 "write_back").
 *   - syncCommit:   commit diff -> Claude/heuristic -> Decision draft -> Hunch
 *   - recordFailure: failing test -> suspect ranking -> Bug draft -> Hunch
 *
 * Idempotent: a Decision id is derived from (commit, title) so re-running sync on
 * the same commit updates rather than duplicates. New records are LOW-confidence
 * and `proposed` until confirmed — advisory and cheap to discard.
 */
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import type { HunchStore } from "../store/hunchStore.js";
import { amendsTags, copyOfPicked, DETACHED, followRebase, revertsTags, unmergedTag } from "../extractors/landing.js";
import { branchCarrying, commitMeta, commitDiff, headSha, currentBranch, commitPatchIds, isCompleteRepo, commitOnlyRefreshesGrounding, filesNaming, headsAt, notebookChange, fixedOrigins, isGroundingPath, linesWritten } from "../extractors/git.js";
import { hunchOnlyFiles, isHunchFile, isSetupPlace } from "../integrations/ownFiles.js";
import { isFixSubject, mainOrigins, repairEvidence, rewriteEvidence } from "../core/repairs.js";
import { PATCH_ID_PREFIX } from "../core/commitrepair.js";
import { analyzeDiff, type DiffAnalysis } from "../extractors/diff.js";
import { UNSTATED, diffSaysWhy, messageSaysWhy, withoutGaps } from "../core/statedReason.js";
import { selectProvider, selectEnsemble, selectVerifier, verifyDecisionSafe, DeterministicProvider, UnusableOutputError, type SynthProvider, type DecisionDraft, type BugDraft, type CommitInput, type FailureInput } from "./provider.js";
import { chatFor, dropChat, forgetChat, type ChatContext } from "../core/chatNotes.js";
import { hookSwitch } from "../core/hookSwitches.js";
import { decisionId, bugId, constraintId } from "../core/ids.js";
import { commitCoveredBy } from "../core/dupdetect.js";
import { pathMatchesGlob, scopeCovers } from "../core/glob.js";
import { keptTripwires } from "../core/tripwires.js";
import { prContextFor, type PrContext } from "./prContext.js";
import type { Decision, Bug, Constraint, Component, Symbol } from "../core/types.js";
import type { TestReport } from "../extractors/testreport.js";
import { isSubstantive } from "../extractors/languages.js";
import { codeLanguage, isBotBump, isGeneratedPath, needsHead, onlyVersionsMoved } from "../core/codeFiles.js";
import { relativeImportCandidates } from "../core/relativeImports.js";
import { isTestFile } from "../core/testFiles.js";
import { importSpecifiers } from "../core/testSelection.js";
import { summaryResult } from "../core/observedCheck.js";
import { noteLeftOut, proseWithoutSecrets, withoutValues } from "../core/redaction.js";

// Subjects that signal mechanical churn. `chore(deps):` is matched as a literal
// prefix on its own: a word-boundary check after the closing parenthesis would
// never fire (both ")" and ":" are non-word characters), so it cannot share the
// `\b` alternative.
const SKIP_SUBJECT = /^(?:(?:merge|revert|bump|format|lint|wip)\b|chore\(deps\):)/i;

export interface SyncResult {
  status: "written" | "skipped";
  reason?: string;
  decision?: Decision;
  provider?: string;
  // Set when the selected provider failed and the deterministic draft was written
  // instead: why it failed, so callers can say so rather than tally it silently.
  fallbackReason?: string;
  // Where a written decision was homed, so callers commit that home and no other.
  home?: "public" | "private";
}

// Below this many changed code lines, a commit with no structural change and no
// explanatory body isn't worth a paid LLM call. Tunable via HUNCH_SIG_MIN_LINES.
const SIG_MIN_LINES = ((raw) => Number.isFinite(raw) && raw > 0 ? raw : 12)(Number(process.env.HUNCH_SIG_MIN_LINES));
const SIG_MIN_BODY = 40;

/** Is this commit mechanical noise (merge/revert/bump/format/lint/wip, dependency
 *  chores) with no narrative? Gates on body length alone, not the full significance
 *  heuristic, so a large auto-generated reformat or dependency bump with no
 *  narrative stays skipped, while a squash/PR description (a substantive body)
 *  keeps a trivial-looking subject eligible. */
export function isTrivialSubject(meta: { subject: string; body: string }): boolean {
  return SKIP_SUBJECT.test(meta.subject) && meta.body.trim().length < SIG_MIN_BODY;
}

/** Is a commit substantive enough to spend a paid LLM synthesis call on? Pure and
 *  deterministic. Any structural change (symbol/dependency delta), non-trivial
 *  churn, several files, OR an explanatory commit body signals a real decision
 *  worth the model. Everything below (typo/tweak/one-liner with no message) falls
 *  to the free deterministic draft. The line and file-count checks don't depend on
 *  the file format; `files` is the explicit list being synthesized (code and/or
 *  markdown). */
export function isSignificant(meta: { body: string }, a: DiffAnalysis, files: string[]): boolean {
  const structural =
    a.addedSymbols.length + a.removedSymbols.length + a.changedSymbols.length + a.addedDeps.length + a.removedDeps.length;
  if (structural > 0) return true;
  if (a.addedLines + a.removedLines >= SIG_MIN_LINES) return true;
  if (files.length >= 3) return true;
  if (meta.body.trim().length >= SIG_MIN_BODY) return true;
  return false;
}

/** Kinds of change that are kept however small: a fix also marks the decisions whose code it corrected. */
const NAMES_A_CHOICE = /^(?:feat|perf|refactor|security)\b[^:]*:|^\w+(?:\([^)]*\))?!:/i;
/** Changing one line of a setting or of what a service runs on is a choice in itself. */
const SETTING_FILE = /\.(?:jsonc?|ya?ml|toml|ini|conf|cfg|properties|env|tf|tfvars|hcl|bicep|gradle|kts|xml|sql|prisma|proto|graphql|rego)$|(?:^|\/)(?:Dockerfile|Containerfile|Makefile|Jenkinsfile|Procfile|Caddyfile|\.env)[^/]*$/i;

/** "Update x to 2.1" says what the diff says; only a cause is worth keeping beside a moved version. */
const CAUSE = /\b(?:because|since|so that|due to|until|to (?:avoid|prevent|fix|keep|support|allow)|breaks?|broken|conflict(?:s|ing)?|incompatible)\b/i;

/** What a file is said to have retired: a name some other code still uses was not. */
function goneFromCode(retired: DiffAnalysis["retired"], sha: string, root: string): Decision["retired"] {
  const { by_file: byFile, ...all } = retired;
  if (!all.symbols.length && !all.deps.length) return all;
  // Kept when empty too: it says the files were looked at, which an older record can't.
  if (!byFile) return { ...all, by_file: {} };
  const naming = filesNaming(sha, [...new Set(Object.values(byFile).flat())].slice(0, 200), root);
  const gone = (name: string): boolean => { const files = naming?.get(name); return !!files && ![...files].some((f) => !f.startsWith(".hunch/") && codeLanguage(f) !== null && !isTestFile(f) && !isGeneratedPath(f)); };
  const left = Object.entries(byFile).map(([file, names]) => [file, names.filter(gone)] as const).filter(([, names]) => names.length);
  return { ...all, by_file: Object.fromEntries(left) };
}

/** Capture a Decision from a commit. Defaults to HEAD. Pass `{ force: true }` to
 *  re-synthesize a commit that already has an (auto-drafted) decision. */
export async function syncCommit(
  store: HunchStore,
  root: string,
  sha?: string,
  opts: {
    force?: boolean; private?: boolean; home?: "public" | "private"; localOnly?: boolean; deep?: boolean; verify?: boolean; samples?: number;
    /** The commit comes from the post-commit hook, which noted the branch it was made on (""
     *  when detached): HEAD may be elsewhere by now, and a branch that already carries this
     *  commit's record must not meet a second, untracked copy of it. */
    from?: { branch: string };
    /** Injectable for tests; defaults to the `gh`-backed lookup. */
    prContext?: (root: string, commit: { sha: string; subject: string }, opts?: { thread?: boolean }) => Promise<PrContext | null>;
  } = {},
): Promise<SyncResult> {
  const target = sha || headSha(root);
  if (!target) return { status: "skipped", reason: "no HEAD commit" };
  const meta = commitMeta(target, root);
  if (!meta) return { status: "skipped", reason: "commit not found" };

  if (isTrivialSubject(meta)) return { status: "skipped", reason: `trivial subject: ${meta.subject}` };
  // Hunch's own store is circular input. This checks the PATH, not the commit-message
  // wording. Under auto_commit "next-commit" the person's commit also carries held records,
  // so only a commit of nothing but memory and the docs built from it is skipped; the diff
  // leaves .hunch/ out either way.
  const own = (f: string): boolean => pathMatchesGlob(f, "**/.hunch/**");
  const files = meta.files.filter((f) => !own(f));
  // Setting Hunch up, updating it and moving its memory change only its own part of these files,
  // and that part never makes a file one of a decision's files either.
  const ours = hunchOnlyFiles(meta.sha, files, root);
  if (files.length < meta.files.length && files.every((f) => isGroundingPath(f) && ours.has(f))) {
    return { status: "skipped", reason: "commit changes only Hunch's own store (.hunch/**) and its docs, which is circular and never synthesis input" };
  }
  if (files.length && files.every((f) => ours.has(f)) && !files.every(isGroundingPath)) return { status: "skipped", reason: "commit only sets Hunch up" };
  // A grounding refresh is Hunch's own output too (#658): capturing it records a
  // decision about the stats line, and that decision then bumps the count it describes.
  // Only the managed region may differ; a human edit to AGENTS.md's own text stays eligible.
  if (commitOnlyRefreshesGrounding(meta.sha, files, root)) {
    return { status: "skipped", reason: "commit only refreshes Hunch-generated grounding (HUNCH:START…END blocks and rules files)" };
  }
  // Folded into the commit it names by the next `git rebase --autosquash`: no decision of its own.
  if (/^(?:fixup|squash|amend)! /.test(meta.subject) && !opts.force) return { status: "skipped", reason: `a correction to be folded into another commit: ${meta.subject}` };

  const heads = headsAt(meta.sha, files.filter(needsHead).slice(0, 50), root);
  const substantiveFiles = files.filter((f) => !ours.has(f) && isSubstantive(f, heads.get(f)) && !(f.endsWith(".ipynb") && !notebookChange(meta.sha, f, root)));
  // The commit that brings Hunch in may carry the settings and docs written beside it.
  if (substantiveFiles.length && substantiveFiles.every(isSetupPlace) && [...ours].some(isHunchFile)) return { status: "skipped", reason: "commit only sets Hunch up" };
  if (!substantiveFiles.length) return { status: "skipped", reason: "no file someone wrote changed (only generated, vendored, lock, data or key files)" };

  // Seed the id from the COMMIT (stable across runs), not the LLM-generated title
  // (which varies) — so re-syncing a commit updates rather than dupes.
  const id = decisionId(meta.sha);
  // Check the store this capture WILL write to. Looking only in the public store
  // made private/shared re-syncs re-draft the same commit and let `--force`
  // overwrite a human-confirmed overlay decision.
  const home = opts.home ?? store.captureHome(!!opts.private, "decisions");
  const existing = home === "private" ? store.getPrivateRec("decisions", id) : store.json.get("decisions", id);
  if (!store.keepsPersonal("decisions") && store.isPersonal("decisions", id)) {
    return { status: "skipped", reason: `captured while working privately; it stays on this machine until shared (hunch work share ${id})` };
  }
  // Never clobber a human-confirmed decision with a low-confidence auto-draft —
  // even under --force. Skip BEFORE synthesizing so we never pay for a draft we'd
  // throw away (the old order drafted first, then discarded it here).
  if (existing && existing.provenance.source.includes("human_confirmed")) {
    return { status: "skipped", reason: "human-confirmed decision exists for this commit", decision: existing };
  }
  // Token-thrift idempotency: a decision is already captured for this commit, so
  // don't re-pay the LLM on a re-run (hook double-fire, overlapping backfill, or
  // a manual replay). Re-synthesize only when explicitly forced.
  if (existing && !opts.force) {
    return {
      status: "skipped",
      reason: "decision already captured for this commit (use --force to re-synthesize)",
      decision: existing,
    };
  }

  if (opts.from && home === "public") {
    const carrier = branchCarrying(meta.sha, `.hunch/decisions/${id}.json`, root);
    if (carrier) return { status: "skipped", reason: `already recorded on branch ${carrier}` };
  }

  // Record the commit's `git patch-id --stable` at capture time. A rebase or
  // merge queue rewrites the SHA but keeps the patch-id, and once the original
  // commit object is gone (branch deleted + gc, or a fresh CI clone that never
  // fetched it) the patch-id can no longer be recomputed — so repair-provenance
  // would lose its strong match signal and fall back to file overlap. Rides in
  // evidence like `commit:` (no schema change, con_947c578b2c).
  // A shallow clone diffs a boundary commit against the empty tree: wrong id, so record none.
  const patchId = isCompleteRepo(root) ? commitPatchIds([meta.sha], root).get(meta.sha) : undefined;
  if (!opts.force) {
    const moved = followRebase(store, root, meta.sha, patchId, opts.from ? opts.from.branch : currentBranch(root) ?? "");
    const reason = moved && `already recorded as ${moved.decision.id}, before a rebase gave the commit a new id`;
    // "written" when the record now names the new commit: the caller sends it on.
    if (moved && reason) return moved.changed ? { status: "written", reason, decision: moved.decision, provider: "deterministic" } : { status: "skipped", reason, decision: moved.decision };
  }

  const picked = opts.from && patchId && !opts.force ? copyOfPicked(store, root, meta.sha, patchId, opts.from.branch, home) : null;
  if (picked) {
    if (home === "private") store.putPrivate("decisions", picked);
    else store.json.put("decisions", picked);
    return { status: "written", decision: picked, provider: "deterministic", home };
  }

  // Duplicate-factory gate (deterministic, pre-LLM): the human recorded this
  // choice via MCP minutes-to-days ago (commit: null, different id), and now the
  // post-commit hook would re-draft the same content under a commit-keyed id —
  // review triage measured 7 of 14 queued drafts as exactly this. A recent
  // human-confirmed decision claiming this commit's files → skip the draft (and
  // the subscription call). Recency-windowed; --force overrides.
  const covered = commitCoveredBy(substantiveFiles, meta.subject, store.recs("decisions"), Date.now());
  if (covered && !opts.force) {
    return {
      status: "skipped",
      reason: `already covered by ${covered.id} — "${covered.title}" (recorded ${covered.hoursAgo}h ago, claims ${covered.fileOverlapPct}% of this commit's files; --force to draft anyway)`,
    };
  }

  // The same choice, recorded in chat and carried by the very commit that makes it.
  const carried = new Set(meta.files.filter(own).map((f) => /\.hunch\/decisions\/([^/]+)\.json$/.exec(f)?.[1]));
  // Someone who records a choice names the code it is in, not the README and tests that go along.
  const code = substantiveFiles.filter((f) => !isTestFile(f) && !/\.(?:mdx?|rst|adoc|txt)$/i.test(f));
  const core = code.length ? code : substantiveFiles;
  const stated = carried.size ? store.recs("decisions").find((d) => carried.has(d.id) && !d.commit && d.status === "accepted" && !d.valid_to
    && core.filter((f) => d.related_files.includes(f)).length * 2 >= core.length) : undefined;
  if (stated && !opts.force) return { status: "skipped", reason: `already covered by ${stated.id}, which this commit carries: "${stated.title}" (--force to draft anyway)` };

  const secrets = new Set<string>();
  const diff = commitDiff(target, root, undefined, secrets);
  if (!opts.force && onlyVersionsMoved(diff, new Set(substantiveFiles)) && (isBotBump(meta.body) || !(CAUSE.test(meta.subject) || messageSaysWhy({ subject: "", body: meta.body }, true)))) return { status: "skipped", reason: "only version numbers changed" };
  const analysis = analyzeDiff(diff, new Set(substantiveFiles));
  // Significance gate: reserve the paid LLM for substantive commits; trivial ones
  // get the FREE deterministic draft (honestly labeled "inferred"/low-confidence,
  // so the Hunch stays accurate-by-provenance). --force always uses the provider.
  // Deep Synthesis (--deep): ensemble every available guarded LLM provider and reconcile
  // their drafts (agreement-weighted, confidence capped below the strict gate). Falls
  // back to the normal single-provider path when no CLI is available. Opt-in only.
  // --verify forces the LLM provider (auditing a deterministic draft is pointless) and,
  // like --deep, runs the Critic pass below. Public remotes stay behind the explicit
  // metered opt-in throughout (con_2ce3f2a547).
  // An explicit private capture is storage-private AND local-only by default:
  // never send a sensitive diff to any LLM provider just to create a draft.
  // Shared mode remains an explicit team policy and keeps its existing provider
  // behavior unless the caller asked for a private capture.
  const localOnly = store.keepsPersonal("decisions") || (opts.localOnly ?? !!opts.private);
  // Only the newest commit: the chat on file is about what was just done, not about old history.
  let said: ChatContext | null = null;
  const chatOn = hookSwitch("chat_notes", root).value === true;
  if (chatOn && (opts.from || meta.sha === headSha(root))) said = chatFor(root, substantiveFiles, opts.from ? opts.from.branch : currentBranch(root) ?? "");
  const chat = localOnly ? null : said;
  const wantVerify = !localOnly && !!(opts.verify || opts.deep);
  let provider = localOnly
    ? new DeterministicProvider()
    : opts.deep
    ? (await selectEnsemble({ root, samples: opts.samples })) ?? await selectProvider({ root })
    : opts.force || wantVerify || chat || isSignificant(meta, analysis, substantiveFiles)
      ? await selectProvider({ root })
      : new DeterministicProvider();
  const input: CommitInput = { subject: withoutValues(meta.subject, secrets), body: withoutValues(meta.body, secrets), files: substantiveFiles, diff, analysis };
  // The merged PR's description often holds the why a squash commit drops (#562). Fetch
  // it only when a model will read it: never for a local-only capture (no PR text goes
  // to any provider) and not for the free deterministic draft.
  // The review thread feeds only the Critic-verified path (gated by a noise audit).
  if (!localOnly && provider.name !== "deterministic") {
    const pr = await (opts.prContext ?? prContextFor)(root, { sha: meta.sha, subject: meta.subject }, { thread: wantVerify });
    if (pr) input.pr = pr;
  }
  if (chat && provider.name !== "deterministic") input.chat = chat.text;
  // Nobody said why: a model could only retell the diff, and the draft isn't shown unasked.
  const saysWhy = !!input.pr || messageSaysWhy(meta) || diffSaysWhy(diff);
  if (!saysWhy && !chat && !opts.force && !opts.deep && !wantVerify && provider.name !== "deterministic") provider = new DeterministicProvider();
  // Without a model the draft would only say "changed code in a.ts": such records filled `hunch why`
  // and made each other look out of date.
  if (!saysWhy && !said && !opts.force && provider.name === "deterministic" && !NAMES_A_CHOICE.test(meta.subject) && !isFixSubject(meta.subject) && !substantiveFiles.some((f) => SETTING_FILE.test(f)) && !isSignificant(meta, analysis, substantiveFiles)) {
    return { status: "skipped", reason: "a small change, and nobody said why" };
  }
  let draft = await draftDecisionSafe(provider, input);
  // The Critic pass: audit the draft against the commit, PRUNE unsupported alternatives
  // (BEFORE they scaffold tripwires below) and consequences, and lower confidence on weak
  // grounding. No-ops when no assistant CLI is available; never raises trust (dec_9a2f2fe72a).
  if (wantVerify) draft = await verifyDecisionSafe(await selectVerifier({ root }), input, draft);

  // Whatever a model or a message repeated of a secret stays out of the record too.
  const plain = (text: string): string => withoutValues(text, secrets);
  draft = { ...draft, title: plain(draft.title), context: plain(provider.name === "deterministic" ? draft.context : withoutGaps(draft.context)), decision: plain(draft.decision), consequences: draft.consequences.map(plain), alternatives_rejected: draft.alternatives_rejected.map(plain) };

  // Every telemetry/return value below must report the provider that ACTUALLY drafted
  // the record (backfill's LLM-vs-heuristic tally reads it from the return value).
  const actualProvider = draft.fellBackTo ?? provider.name;

  // Advisory synthesis telemetry for `hunch review` — which provider ran, how many drafts
  // were reconciled, their agreement, and the verifier's grounding. Rides in `evidence`
  // (no schema change → respects forward-migration invariant con_947c578b2c).
  const synthBits: string[] = [`provider=${actualProvider}`];
  if (input.pr) synthBits.push(`pr=#${input.pr.number}${input.pr.thread ? "+thread" : ""}`);
  if (input.chat && !draft.fellBackTo) synthBits.push(`chat=${chat!.entries}`);
  if (draft.fallbackKind) synthBits.push(`fallback=${draft.fallbackKind}`);
  if (draft.samples) synthBits.push(`samples=${draft.samples}`);
  if (draft.agreement != null) synthBits.push(`agreement=${draft.agreement}`);
  if (draft.grounded != null) synthBits.push(`grounded=${draft.grounded}`);
  // The Critic was requested (--verify/--deep) but didn't apply — surface WHY
  // (unavailable / failed) so a skipped audit is never mistaken for a clean one.
  else if (draft.verifyOutcome && draft.verifyOutcome !== "applied") synthBits.push(`verify=${draft.verifyOutcome}`);
  if (draft.pruned) synthBits.push(`pruned=${draft.pruned}`); // the Critic's visible value
  const synthEvidence = `synth:${synthBits.join(" ")}`;
  // Tag the capturing branch so branch-scoped work stays FILTERABLE in the one shared store
  // (every worktree/branch writes to the same overlay — this keeps "what was decided on
  // feature-x?" answerable without fragmenting memory per branch). Empty in detached HEAD.
  const branch = opts.from ? opts.from.branch : currentBranch(root);
  const branchTag = !branch && opts.from ? [`unmerged:${DETACHED}`] : branch ? [`branch:${branch}`, ...(opts.from ? unmergedTag(root, branch) : [])] : [];
  const replaces = [...(opts.from ? amendsTags(root, meta.sha) : []), ...revertsTags(meta.body)];
  const patchTag = patchId ? [`${PATCH_ID_PREFIX}${patchId}`] : [];

  // A fix names the decisions whose code it corrected, so the next reader of those sees it.
  // One that replaces most of what an earlier commit wrote says so too.
  const origins = fixedOrigins(meta.sha, root);
  const earlier = origins.length ? (home === "private" ? store.recs("decisions") : store.json.loadAll("decisions")) : [];
  const repairs = [
    ...(isFixSubject(meta.subject) ? repairEvidence(origins, earlier, id) : []),
    ...rewriteEvidence(origins, earlier, id, (sha) => linesWritten(sha, root)),
  ];

  const components = store.json.loadAll("components");
  const relatedComponents = components
    .filter((c) => substantiveFiles.some((f) => c.paths.some((g) => pathMatchesGlob(f, g))))
    .map((c) => c.id);

  // Surface any do-not-break constraints this commit's files touch (DESIGN §4
  // "constraint touched" flag) right in the decision context, with evidence.
  const touchedConstraints = store.json
    .loadAll("constraints")
    .filter((c) => substantiveFiles.some((f) => scopeCovers(f, c.scope)));
  const constraintNote = touchedConstraints.length
    ? ` Touches invariant(s): ${touchedConstraints.map((c) => `${c.id} (${c.statement})`).join("; ")}.`
    : "";

  const decision: Decision = {
    id,
    title: draft.title,
    // Auto-synthesized decisions are un-anchored (topic null) — a topic is a human
    // act, never a machine guess. Preserve one an earlier human capture attached.
    topic: existing?.topic ?? null,
    // Auto-trust model: captured memory enters the graph LIVE (accepted = in-force
    // advisory), never a `proposed` draft rotting in a review queue. It grounds and
    // ranks immediately but NEVER blocks — the source stays llm_draft, so the veto /
    // strict gates (which key on human_confirmed, not status) treat it as advisory
    // and its tripwires stay unarmed until a human vouches INLINE (dec_a466655539
    // intact). An existing human status (a deliberate `proposed` roadmap entry, or a
    // `superseded` record) is preserved — re-sync never clobbers a human's intent.
    status: existing?.status ?? "accepted",
    context: draft.context + constraintNote,
    decision: draft.decision,
    consequences: draft.consequences,
    alternatives_rejected: draft.alternatives_rejected,
    // What a person signed or an assistant gave stays; the rest is read from the words when needed.
    rejected_tripwires: keptTripwires(existing ?? undefined, [], draft.alternatives_rejected),
    related_components: relatedComponents,
    related_files: substantiveFiles,
    supersedes: existing?.supersedes ?? null,
    superseded_by: existing?.superseded_by ?? null,
    caused_by_bug: existing?.caused_by_bug ?? null,
    commit: meta.shortSha,
    // Valid-time window is git-anchored: the decision takes effect at its commit
    // date and stays in force until a later decision supersedes it (preserve any
    // window an earlier sync/supersession already set on this same commit's record).
    valid_from: existing?.valid_from ?? meta.date,
    valid_to: existing?.valid_to ?? null,
    // What this commit DELETED — the Regression Guard later matches a re-adding
    // diff against this (recompute from the fresh analysis, even on --force).
    retired: goneFromCode(analysis.retired, meta.sha, root),
    provenance: {
      source: draft.source,
      confidence: draft.confidence,
      evidence: [`commit:${meta.shortSha}`, synthEvidence, ...branchTag, ...substantiveFiles.slice(0, 8), ...patchTag, ...(saysWhy || (input.chat && !draft.fellBackTo) ? [] : [UNSTATED]), ...repairs, ...replaces],
      last_verified: new Date().toISOString(), // when the Hunch last re-derived this
    },
    date: meta.date, // the commit date
  };
  // Route to the resolved home: the overlay when asked (--private / opts.home) or in
  // unified ("shared") mode; else the public store.
  //
  // DELIBERATELY home-scoped, NOT putCapture. Synthesis keeps the public and private
  // spines separate: a public failure must never reach through and rewrite a same-id
  // private record, which putCapture's cross-home collision guard would either throw on
  // or (via putWhereItLives) silently redirect. test/private-capture.test.ts pins that
  // behaviour — "public post-promotion rewrite cannot overwrite the private collision".
  // An earlier comment here claimed the "same contract as every other capture path",
  // which read as an accidental bypass and invited exactly that wrong fix.
  if (home === "private") store.putPrivate("decisions", decision);
  else store.json.put("decisions", decision);
  const inMessage = new Set<string>();
  proseWithoutSecrets(`${meta.subject}\n${meta.body}`, inMessage);
  noteLeftOut(inMessage);
  // Read or not (a free draft doesn't use it), the words before this commit have served it.
  if (chatOn) forgetChat(root, said); else dropChat(root);
  return { status: "written", decision, provider: actualProvider, home, ...(draft.fallbackReason ? { fallbackReason: draft.fallbackReason } : {}) };
}

export interface FailureResult {
  status: "written";
  bug: Bug;
  constraint?: Constraint;
  /** The promoted guard already existed and was left unchanged (no verified person to change it). */
  constraintKept?: boolean;
  provider: string;
  touchedHomes: Array<"public" | "private">;
}

type SynthesisHome = "public" | "private";

function putBugInHome(store: HunchStore, bug: Bug, home: SynthesisHome): Bug {
  return home === "private" ? store.putPrivate("bugs", bug) : store.json.put("bugs", bug);
}

function putConstraintInHome(store: HunchStore, constraint: Constraint, home: SynthesisHome): Constraint {
  return home === "private" ? store.putPrivate("constraints", constraint) : store.json.put("constraints", constraint);
}

/** Capture a Bug from a test failure. Suspects are ranked churn×recency×fan-in. */
export async function recordFailure(
  store: HunchStore,
  root: string,
  failure: { test: string; message: string; recentDiff?: string; file?: string; command?: string },
  opts: { private?: boolean; byPerson?: boolean; /** Bugs that fail in the same run: one cause can break several tests, and that is no comeback. */ together?: ReadonlySet<string> } = {},
): Promise<FailureResult> {
  const symbols = store.json.loadAll("symbols");
  const secrets = new Set<string>();
  failure = { ...failure, message: proseWithoutSecrets(withoutRoot(failure.message, root), secrets), ...(failure.command ? { command: proseWithoutSecrets(failure.command, secrets) } : {}) };
  noteLeftOut(secrets);
  const testFile = failure.file ? ownPath(failure.file, root, symbols) : undefined;
  const suspects = rankSuspects(symbols, failure.message, testFile).slice(0, 6);

  // A private bug may contain a stack trace, customer data, or secrets. Keep the
  // whole capture local unless the caller deliberately routes it through a shared
  // (non-private) workflow.
  const provider: SynthProvider = opts.private ? new DeterministicProvider() : await selectProvider({ root });
  const input: FailureInput = {
    test: failure.test,
    message: failure.message,
    // recent commit diff gives the synthesizer context for the root-cause guess
    recentDiff: failure.recentDiff ?? recentDiffFor(root),
    suspects: suspects.map((s) => `${s.name} @ ${s.file}`),
  };
  const draft = await draftBugSafe(provider, input);
  // Report the provider that actually drafted the bug (see syncCommit).
  const actualProvider = draft.fellBackTo ?? provider.name;

  // Seed the id from the test id (stable), not the LLM title — one bug per test.
  const id = bugId(failure.test);
  const home = store.captureHome(!!opts.private, "bugs");
  // The same test failing after its fix is the plainest recurrence: the record keeps who
  // brought the bug in, what fixed it then and its cause, and is marked regressed.
  const known = home === "private" ? store.getPrivateRec("bugs", id) : store.json.get("bugs", id);
  const cameBack = known?.status === "fixed" || known?.status === "regressed";
  // Otherwise recurrence = a DIFFERENT prior bug with a similar symptom.
  // Query text mirrors the corpus side (title+symptom+root_cause) for symmetry.
  const prior = findRecurrence(store, `${draft.title} ${draft.symptom} ${draft.root_cause}`, new Set([id, ...(opts.together ?? [])]), home);

  const suspected = suspects.length || !testFile ? suspects.map((s) => s.file) : testedFiles(testFile, root);
  const affectedFiles = [...new Set([...suspected, ...(testFile ? [testFile] : [])])];
  const bug: Bug = {
    id,
    title: known?.title ?? draft.title,
    symptom: draft.symptom,
    root_cause: known?.root_cause || draft.root_cause,
    severity: draft.severity,
    status: cameBack ? "regressed" : known?.status ?? "open",
    affected_files: affectedFiles,
    affected_symbols: suspects.map((s) => s.id),
    lineage: {
      introduced_commit: known?.lineage.introduced_commit ?? null,
      detected: failure.test,
      fixed_commit: known?.lineage.fixed_commit ?? null,
      recurrence_of: prior?.id ?? known?.lineage.recurrence_of ?? null,
      spawned_decision: known?.lineage.spawned_decision ?? null,
      spawned_constraint: known?.lineage.spawned_constraint ?? null,
    },
    provenance: known?.provenance.source.split("+").includes("human_confirmed") ? known.provenance : {
      source: draft.source,
      confidence: draft.confidence,
      evidence: [`test:${failure.test}`, ...(failure.command ? [`${RUN_WITH}${failure.command.replace(/\s+/g, " ").trim()}`.slice(0, 200)] : []), ...affectedFiles.slice(0, 6)],
    },
  };
  putBugInHome(store, bug, home);

  // Promotion (DESIGN §4): a recurrence or a SUBSTANTIATED high-severity bug raises
  // a regression Constraint to stop it coming back, and bumps fragility.
  // The promoted guard and the fragility bump follow their OWN kinds' homes: a memory
  // policy can home bugs in the overlay while constraints/components stay public.
  const touched = new Set<SynthesisHome>([home]);
  let constraint: Constraint | undefined;
  let constraintKept = false;
  if (shouldPromoteConstraint(draft.severity, bug.root_cause, !!prior || cameBack)) {
    const constraintHome = store.captureHome(!!opts.private, "constraints");
    ({ constraint, kept: constraintKept } = promoteConstraint(store, bug, constraintHome, !!prior || cameBack, !!opts.byPerson));
    touched.add(constraintHome);
    bug.lineage.spawned_constraint = constraint.id;
    putBugInHome(store, bug, home);
  }
  const componentHome = store.captureHome(!!opts.private, "components");
  if (!store.keepsPersonal("bugs")) { // the component record is everyone's
    raiseFragility(store, affectedFiles, componentHome);
    touched.add(componentHome);
  }

  return { status: "written", bug, constraint, constraintKept, provider: actualProvider, touchedHomes: [...touched] };
}

export interface CapturedFailure {
  bug: Bug;
  constraint?: Constraint;
  constraintKept?: boolean;
}
export interface TestRunCapture {
  results: CapturedFailure[];
  /** Bugs resolved because their test now passes. */
  fixed: Bug[];
  /** True when the run failed and no failing test could be read from its output: nothing was recorded. */
  unread: boolean;
  touchedHomes: Array<"public" | "private">;
}

/** The closing line of `hunch capture-tests`: promoted constraints split into active
 *  rules and drafts still awaiting `hunch review --confirm` (#704). */
export function testCaptureSummary(
  results: Array<{ bug: { status?: string; lineage: { recurrence_of?: string | null } }; constraint?: { status: string } | null; constraintKept?: boolean }>,
  fixed: number,
  suiteStatus: number | null,
): string {
  const recurrences = results.filter((r) => r.bug.lineage.recurrence_of || r.bug.status === "regressed").length;
  const promotedRules = results.filter((r) => r.constraint && !r.constraintKept);
  const drafts = promotedRules.filter((r) => r.constraint!.status === "draft").length;
  const promoted = promotedRules.length
    ? `${promotedRules.length} constraint(s) promoted${drafts ? ` (${drafts} awaiting \`hunch review --confirm\`)` : ""}`
    : "0 constraints promoted";
  return `${suiteStatus === 0 ? "✓ suite passed" : "✗ suite failed"} — ${results.length} bug(s) captured (${recurrences} recurrence, ${promoted}), ${fixed} resolved.`;
}

/** Orchestrate one `hunch test` run into graph writes: capture each failing test
 *  as a Bug (recordFailure → suspects / recurrence / Constraint promotion), and
 *  resolve any open Bug whose test now passes. Kept free of console I/O so the
 *  whole capture→resolve→promote loop is unit-testable. Does NOT reindex — the
 *  caller does, once. `status` is the runner's exit code (null if unknown). */
export async function captureTestRun(
  store: HunchStore,
  root: string,
  input: { report: TestReport; status: number | null; cmd: string; output: string; private?: boolean; byPerson?: boolean },
): Promise<TestRunCapture> {
  const { report, status } = input;
  // A failed run nobody could read says nothing about any test: no record, and the caller says so.
  const failures = report.failures;
  const unread = status !== 0 && !failures.length;

  const results: CapturedFailure[] = [];
  const touchedHomes = new Set<SynthesisHome>();
  const together = new Set(failures.map((f) => bugId(f.test)));
  for (const f of failures) {
    const r = await recordFailure(store, root, { ...f, command: input.cmd }, { private: input.private, byPerson: input.byPerson, together });
    r.touchedHomes.forEach((home) => touchedHomes.add(home));
    results.push({ bug: r.bug, constraint: r.constraint, constraintKept: r.constraintKept });
  }

  let sha: string | null = null;
  try { sha = headSha(root); } catch { /* not a git repo / no HEAD — leave null */ }
  const fixed: Bug[] = [];
  const home = store.captureHome(!!input.private, "bugs");
  for (const name of new Set([...report.passed, ...passedUnnamed(store, home, report, status === 0 && (report.recognized || summaryResult(input.output) === true), input.cmd)])) {
    const b = home === "private" ? store.getPrivateRec("bugs", bugId(name)) : store.json.get("bugs", bugId(name));
    if (b && (b.status === "open" || b.status === "regressed")) {
      // What the fix replaced says which commit brought the bug in.
      const origin = !b.lineage.introduced_commit && sha && isFixSubject(commitMeta(sha, root)?.subject ?? "") ? mainOrigins(fixedOrigins(sha, root))[0]?.sha : undefined;
      const resolved: Bug = { ...b, status: "fixed", lineage: { ...b.lineage, fixed_commit: sha, ...(origin ? { introduced_commit: origin } : {}) } };
      putBugInHome(store, resolved, home);
      touchedHomes.add(home);
      fixed.push(resolved);
    }
  }

  return { results, fixed, unread, touchedHomes: [...touchedHomes] };
}

const RUN_WITH = "run:";
/** Open bugs whose test passed though the runner never printed its name: its whole file, package or class was green, or the
 *  command that showed the failure (or the same one over more tests) now passes with nothing skipped or left out. */
function passedUnnamed(store: HunchStore, home: SynthesisHome, report: TestReport, green: boolean, cmd: string): string[] {
  const command = cmd.replace(/\s+/g, " ").trim(), groups = report.passedGroups ?? [];
  const chosen = /::|\s(?:-k|-m|-run|-t|-e|--(?:filter|only|testNamePattern|grep|example|exact|tests?|deselect))(?:[=\s]|$)|-Dtest=/.test(command.replace(/^\S+ -m \S+/, ""));
  return store.recsInHome("bugs", home).filter((b) => b.status === "open" || b.status === "regressed").flatMap((b) => {
    const test = b.lineage.detected ?? "";
    if (!test) return [];
    if (!chosen && groups.some((g) => test.startsWith(`${g}::`) || test.startsWith(`${g}.`))) return [test];
    const before = b.provenance.evidence.find((e) => e.startsWith(RUN_WITH))?.slice(RUN_WITH.length);
    return green && !report.partial && before && (before === command || (!chosen && before.startsWith(`${command} `))) ? [test] : [];
  });
}

/** Whether a bug should auto-promote a regression Constraint (a do-not-break
 *  invariant). A recurrence always does. Otherwise it must be high/critical AND
 *  substantiated by a real root cause — a bare severity label with no analysis
 *  (e.g. an LLM "test_failure+llm_partial" draft) keeps its severity on the bug
 *  record for human review but must not silently mint an invariant from thin air. */
export function shouldPromoteConstraint(severity: Bug["severity"], rootCause: string, isRecurrence: boolean): boolean {
  if (isRecurrence) return true;
  const severe = severity === "high" || severity === "critical";
  return severe && rootCause.trim().length > 0;
}

/** Turn a bug into a regression constraint scoped to its files.
 *
 *  Severity policy mirrors buildCorrectionConstraint's scope-footgun guard, for the
 *  same reason: a BLOCKING constraint DENIES edits under strict firmness, and neither
 *  input here is human-confirmed. `bug.severity` is whatever the synthesis provider's
 *  enum emitted (provenance "derived", an LLM label no human saw), and `affected_files`
 *  is EMPTY whenever suspect ranking resolves nothing — the common case for a failure
 *  that names no known symbol. Left unguarded those compose into the worst outcome:
 *  one model-labeled "critical" failure with no resolvable suspects mints
 *  scope ["**"] + severity "blocking", a repo-wide deny on every subsequent edit.
 *
 *  So blocking requires BOTH a real file scope AND deterministic corroboration — a
 *  recurrence, meaning the graph itself already saw and closed this symptom. Everything
 *  else lands as a warning: still surfaced at edit time and in CI, and still promotable
 *  by a human via `hunch record-constraint`, but never an automatic deny.
 *
 *  Exported for the same reason as shouldPromoteConstraint — it is policy, and policy
 *  should be provable without spinning up a provider. */
export function shouldBlockOnPromotion(severity: Bug["severity"], affectedFiles: string[], isRecurrence: boolean): boolean {
  return severity === "critical" && affectedFiles.length > 0 && isRecurrence;
}

function promoteConstraint(store: HunchStore, bug: Bug, home: SynthesisHome, isRecurrence: boolean, byPerson: boolean): { constraint: Constraint; kept: boolean } {
  const scope = bug.affected_files.length ? bug.affected_files : ["**"];
  const blocking = shouldBlockOnPromotion(bug.severity, bug.affected_files, isRecurrence);
  const statement = `Regression guard: "${bug.title}" must not recur.`;
  const con: Constraint = {
    id: constraintId(statement),
    type: bug.severity === "critical" ? "security" : "correctness",
    statement,
    scope,
    severity: blocking ? "blocking" : "warning",
    enforcement: "advisory_v1",
    match: null,
    forbids: null,
    rationale: `Derived from ${bug.id}: ${bug.root_cause || bug.symptom}`,
    source_decision: null,
    violations: [],
    // Without a verified person the promoted guard is a draft: it warns but never blocks until approved.
    status: byPerson ? "active" : "draft",
    valid_from: new Date().toISOString(),
    valid_to: null,
    provenance: { source: "derived", confidence: Math.min(0.9, bug.provenance.confidence + 0.2), evidence: [`bug:${bug.id}`] },
  };
  // The id is deterministic, so a re-run lands on the same record. Without a verified person it must not
  // overwrite an existing rule (status, severity, provenance, challenge, valid_to stay as they are).
  if (!byPerson) {
    // Check BOTH homes (merged reads prefer the overlay, so a twin in the other home would shadow the rule),
    // and also bare files a validating loader skipped (invalid/future/corrupt): those count as existing too.
    const existing = store.recsInHome("constraints", home).find((r) => r.id === con.id) ?? store.getRec("constraints", con.id);
    if (existing) return { constraint: existing, kept: true };
    if (store.json.hasRecordFile("constraints", con.id) || store.hasPrivateRecordFile("constraints", con.id)) {
      return { constraint: { ...con, status: "unknown" as Constraint["status"] }, kept: true };
    }
  }
  return { constraint: putConstraintInHome(store, con, home), kept: false };
}

/** Bump fragility on components owning the affected files. */
function raiseFragility(store: HunchStore, files: string[], home: SynthesisHome): void {
  if (store.keepsPersonal("bugs")) return; // a component is everyone's: it would tell them of a private bug
  const target = new Map(store.recsInHome("components", home).map((component) => [component.id, component] as const));
  // Components are normally a public derived graph. A private/team failure must
  // not mutate that public record, but it must still teach the private spine.
  // Seed an overlay shadow from the latest public component on first failure;
  // subsequent failures preserve its private curation while refreshing derived
  // identity/path fields from public code.
  const components = home === "private"
    ? [...store.recsInHome("components", "public"), ...[...target.values()].filter((component) => !store.json.get("components", component.id))]
    : [...target.values()];
  for (const base of components) {
    const prior = target.get(base.id);
    const paths = base.paths;
    if (files.some((f) => paths.some((g) => pathMatchesGlob(f, g)))) {
      const current = Math.max(base.fragility, prior?.fragility ?? 0);
      const next = Math.min(1, Math.round((current + 0.1) * 100) / 100);
      if (!prior || next !== prior.fragility) {
        const updated = {
          ...base,
          ...(prior ?? {}),
          kind: base.kind,
          name: base.name,
          paths,
          fragility: next,
          updated_at: new Date().toISOString(),
        };
        if (home === "private") store.putPrivate("components", updated);
        else store.json.put("components", updated);
      }
    }
  }
}

/** `text` with this checkout's own folder taken off the paths in it: a shared record must
 *  not carry where one person keeps the code. Reads `file://` and Windows paths too. */
export function withoutRoot(text: string, root: string): string {
  let real = root;
  try { real = realpathSync.native(root); } catch { /* the given spelling will do */ }
  for (const dir of new Set([root, real])) {
    const path = dir.split(/[\\/]+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\\\/]+");
    text = text.replace(new RegExp(`(?<![\\w.-])(?:file:/{2,3})?${path}[\\\\/]+`, "g"), "");
  }
  return text;
}

/** The path a runner printed, as this repository knows it: absolute paths and bare names (`FooTest.java`) included. */
function ownPath(printed: string, root: string, symbols: readonly Symbol[]): string | undefined {
  const path = printed.replace(/\\/g, "/").replace(/^\.\//, "");
  const rel = path.startsWith(`${root.replace(/\\/g, "/")}/`) ? path.slice(root.length + 1) : path;
  if (!rel.startsWith("/") && existsSync(join(root, rel)) && !rel.split("/").includes("..")) return rel;
  const hits = new Set(symbols.map((s) => s.file).filter((f) => rel === f || f.endsWith(`/${rel}`) || rel.endsWith(`/${f}`)));
  return hits.size === 1 ? [...hits][0] : undefined;
}

/** An assertion names only the test in its stack: what that file imports from the project is what it tests. */
function testedFiles(testFile: string, root: string): string[] {
  let source = "";
  try { source = readFileSync(join(root, testFile), "utf8"); } catch { return []; }
  const files = importSpecifiers(source).flatMap((spec) => relativeImportCandidates(testFile, spec).find((f) => statSync(join(root, f), { throwIfNoEntry: false })?.isFile()) ?? []);
  return [...new Set(files)].filter((f) => !isTestFile(f)).slice(0, 6);
}

/** A word that is code, not English: `parseConfig`, `parse_config`, `Money::round`, `round(`. */
const CODE_NAME = /[a-z][A-Z]|_[A-Za-z]|^[A-Z][a-z]+[A-Z]|\d/;
/** The symbols a failure points at, by churn and fan-in: those of a product file in its stack, and those it names as code.
 *  A word of the output that happens to be a symbol's name ("run", "fail") points at nothing. */
function rankSuspects(symbols: readonly Symbol[], message: string, testFile?: string): Symbol[] {
  const words = new Set(message.match(/[A-Za-z_$][\w$]*/g) ?? []), called = new Set([...message.matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)].map((m) => m[1]!));
  const paths = (message.match(/[\w@.\-/\\]+\.\w+(?=[:"'),\s]|$)/g) ?? []).map((p) => p.replace(/\\/g, "/").replace(/^\.\//, ""));
  const inStack = new Map<string, boolean>();
  const shown = (file: string): boolean => { let hit = inStack.get(file); if (hit === undefined) inStack.set(file, hit = paths.some((p) => p === file || p.endsWith(`/${file}`))); return hit; };
  const named = (name: string): boolean => words.has(name) && (CODE_NAME.test(name) || (name.length >= 4 && called.has(name) && !STOPWORDS.has(name.toLowerCase())));
  const found = symbols.filter((s) => s.file !== testFile && !isTestFile(s.file)).map((s) => ({ s, score: (named(s.name) ? 5 : 0) + (shown(s.file) ? 3 : 0) })).filter((x) => x.score);
  // Named and in the stack says it best; a name alone counts when no file is shown with it.
  const best = Math.max(0, ...found.map((x) => x.score));
  return found.filter((x) => best < 8 || x.score === best || x.score === 5).sort((a, b) => b.score - a.score || (b.s.metrics.churn_90d + 1) * (b.s.metrics.fan_in + 1) - (a.s.metrics.churn_90d + 1) * (a.s.metrics.fan_in + 1)).map((x) => x.s);
}

// Boilerplate/stopwords that must not drive recurrence matching — includes the
// deterministic provider's structural tokens (spec/suspected/src/...) and common
// test/JS filler, so two unrelated failures can't "match" on boilerplate alone.
const STOPWORDS = new Set([
  "test", "failure", "error", "the", "a", "an", "and", "or", "of", "to", "in", "on", "for",
  "with", "is", "was", "after", "before", "returned", "return", "valid", "expected", "actual",
  // deterministic-provider / path boilerplate
  "spec", "suspected", "src", "lib", "index", "unknown", "available", "llm",
  // generic JS/test filler
  "threw", "throws", "thrown", "null", "undefined", "property", "object", "cannot",
  "read", "value", "failed", "assert", "assertion", "function", "type", "string", "number",
]);

/** Neutralize boilerplate that would otherwise drive recurrence matching:
 *   - the deterministic provider's synthetic "Suspected in: a @ p, b @ q" list
 *     (the SAME churn-ranked suspects get injected into every no-mention failure,
 *     so two unrelated bugs would falsely share those identifier names), and
 *   - file-path tails ("... @ src/x.ts"). */
function stripPaths(text: string): string {
  return text
    // Anchored to the deterministic provider's structural shape
    // ("Suspected in: <ident> @ <path>, ...") so we strip the synthetic suspect
    // list but NOT legitimate prose that merely contains the phrase.
    .replace(/suspected in:\s*[\w$]+\s*@[^\n]*/gi, " ")
    .replace(/@\s*\S+/g, " ")
    .replace(/[\w./-]+\.(ts|tsx|js|jsx|mts|cts)\b/g, " ");
}

export function salientTerms(text: string): Set<string> {
  const out = new Set<string>();
  for (const t of stripPaths(text).toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []) {
    if (t.length > 2 && !STOPWORDS.has(t)) out.add(t);
  }
  return out;
}

/** Recurrence = a DIFFERENT prior bug whose salient terms overlap strongly with
 *  this one (in-memory, no FTS/reindex dependency, threshold-gated to avoid the
 *  over-broad OR false positives). Returns the best match above threshold. */
function findRecurrence(store: HunchStore, text: string, exclude: ReadonlySet<string>, home: "public" | "private"): Bug | undefined {
  const want = salientTerms(text);
  if (want.size === 0) return undefined;
  let best: Bug | undefined;
  let bestScore = 0;
  for (const b of [...store.recsInHome("bugs", home), ...(store.keepsPersonal("bugs") ? store.personalRecs("bugs") : [])]) {
    if (exclude.has(b.id)) continue;
    // symmetric with the query side (which now also includes root_cause)
    const have = salientTerms(`${b.title} ${b.symptom} ${b.root_cause}`);
    if (have.size === 0) continue;
    let shared = 0;
    for (const t of want) if (have.has(t)) shared++;
    const jaccard = shared / (want.size + have.size - shared);
    // Scale-aware gate: small term sets need MORE shared terms so coincidental
    // overlap (a couple of common words) can't masquerade as a recurrence —
    // EXCEPT when the overlap is near-total (jaccard >= 0.8), which means the two
    // texts are nearly identical and a terse 2-term match is a real recurrence.
    const minSize = Math.min(want.size, have.size);
    const minShared = jaccard >= 0.8 ? 2 : Math.max(3, Math.ceil(0.5 * minSize));
    if (shared >= minShared && jaccard >= 0.4 && jaccard > bestScore) {
      best = b;
      bestScore = jaccard;
    }
  }
  return best;
}

/** Best-effort recent commit diff for failure context (empty if not a git repo). */
function recentDiffFor(root: string): string {
  const head = headSha(root);
  return head ? commitDiff(head, root, 12_000) : "";
}

/** Extra samples when a provider answered but its output held no usable record
 *  (issue #561): a model that echoed the schema usually answers properly on the
 *  next sample. Transport failures (timeout, crash, auth) are not retried, since a
 *  second hang would only double the wait before the same fallback. */
export const UNUSABLE_OUTPUT_RETRIES = 1;

async function sampleUntilUsable<T>(draft: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await draft();
    } catch (err) {
      if (!(err instanceof UnusableOutputError) || attempt >= UNUSABLE_OUTPUT_RETRIES) throw err;
    }
  }
}

/** Short, print-safe label for the `synth:` evidence line, so a fallback from the
 *  quiet post-commit hook still leaves a trace `hunch review` can show. */
function fallbackKindOf(err: unknown): string {
  return err instanceof UnusableOutputError ? err.kind : "provider-error";
}

function fallbackReasonOf(err: unknown): string {
  if (err instanceof UnusableOutputError) return `${err.message}, ${UNUSABLE_OUTPUT_RETRIES + 1} attempts`;
  return err instanceof Error ? err.message : String(err);
}

export async function draftDecisionSafe(provider: SynthProvider, input: CommitInput): Promise<DecisionDraft> {
  try {
    return await sampleUntilUsable(() => provider.draftDecision(input));
  } catch (err) {
    // A provider failure (network, bad creds, CLI crash, unparseable output) must
    // never abort the learning loop — fall back to the deterministic heuristic
    // draft, which is honestly labeled ("inferred") rather than a hollow llm_draft.
    // Tell the caller a fallback happened (and why) so it reports the provider that
    // actually drafted the record rather than the one that was selected.
    const fallback = await new DeterministicProvider().draftDecision(input);
    return { ...fallback, fellBackTo: "deterministic", fallbackReason: fallbackReasonOf(err), fallbackKind: fallbackKindOf(err) };
  }
}

export async function draftBugSafe(provider: SynthProvider, input: FailureInput): Promise<BugDraft> {
  try {
    return await sampleUntilUsable(() => provider.draftBug(input));
  } catch (err) {
    // Same contract as draftDecisionSafe: surface the fallback and its cause.
    const fallback = await new DeterministicProvider().draftBug(input);
    return { ...fallback, fellBackTo: "deterministic", fallbackReason: fallbackReasonOf(err) };
  }
}
