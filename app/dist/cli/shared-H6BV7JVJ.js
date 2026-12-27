import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  verdict
} from "./shared-Y2T23TCN.js";
import {
  readGate,
  revExists
} from "./shared-NIY4H23U.js";
import {
  compareCodeUnits
} from "./shared-XYNG3PFX.js";

// src/core/projectDna.ts
import { execFileSync } from "node:child_process";
import { createHash as createHash2 } from "node:crypto";

// src/core/projectDnaHostEvidence.ts
import { createHash } from "node:crypto";
var PROJECT_DNA_HOST_EVIDENCE_SCHEMA_VERSION = "hunch.project-dna-host-evidence/1";
var GIT_OBJECT = /^[a-f0-9]{40,64}$/;
var SHA256 = /^sha256:[a-f0-9]{64}$/;
var ITEM_ID = /^pdnahi_[a-f0-9]{20}$/;
var SET_ID = /^pdnah_[a-f0-9]{24}$/;
var SOURCE_REF = /^[A-Za-z0-9][A-Za-z0-9._:/#-]{0,255}$/;
var MAX_ITEMS = 64;
var MAX_TITLE = 500;
var MAX_BODY = 8e3;
var PROJECT_DNA_HOST_EVIDENCE_KINDS = ["pull_request", "review_comment"];
var PROJECT_DNA_HOST_EVIDENCE_DISPOSITIONS = [
  "merged",
  "approved",
  "changes_requested",
  "commented"
];
var PROJECT_DNA_HOST_EVIDENCE_AUTHOR_ROLES = ["maintainer", "contributor", "unknown"];
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).filter(([, child]) => child !== void 0).sort(([left], [right]) => compareCodeUnits(left, right)).map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
function sha256(value) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}
function exactFields(value, fields) {
  return Object.keys(value).sort(compareCodeUnits).join("\0") === [...fields].sort(compareCodeUnits).join("\0");
}
function boundedText(value, maximum, label) {
  if (value === null) return null;
  if (typeof value !== "string") throw new Error(`Project DNA host evidence ${label} is invalid`);
  const normalized = value.replace(/\r\n?/g, "\n").trim();
  if (!normalized || normalized.length > maximum || normalized.includes("\0")) {
    throw new Error(`Project DNA host evidence ${label} is invalid`);
  }
  return normalized;
}
function dispositionMatchesKind(kind, disposition) {
  return kind === "pull_request" ? disposition === "merged" : disposition === "approved" || disposition === "changes_requested" || disposition === "commented";
}
function assertProjectDnaHostEvidence(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Project DNA host evidence set is invalid");
  }
  const evidence = value;
  if (!exactFields(value, [
    "schema",
    "repository_revision",
    "items",
    "evidence_set_id",
    "content_hash"
  ]) || evidence.schema !== PROJECT_DNA_HOST_EVIDENCE_SCHEMA_VERSION || !GIT_OBJECT.test(evidence.repository_revision) || !Array.isArray(evidence.items) || evidence.items.length < 1 || evidence.items.length > MAX_ITEMS || !SET_ID.test(evidence.evidence_set_id) || !SHA256.test(evidence.content_hash)) {
    throw new Error("Project DNA host evidence set fields are invalid");
  }
  const refs = /* @__PURE__ */ new Set();
  const ids = /* @__PURE__ */ new Set();
  let previous = "";
  for (const item of evidence.items) {
    if (!item || typeof item !== "object" || Array.isArray(item) || !exactFields(item, [
      "kind",
      "ref",
      "disposition",
      "author_role",
      "title",
      "body",
      "item_id",
      "content_hash"
    ]) || !PROJECT_DNA_HOST_EVIDENCE_KINDS.includes(item.kind) || !SOURCE_REF.test(item.ref) || !PROJECT_DNA_HOST_EVIDENCE_DISPOSITIONS.includes(item.disposition) || !PROJECT_DNA_HOST_EVIDENCE_AUTHOR_ROLES.includes(item.author_role) || !dispositionMatchesKind(item.kind, item.disposition) || !ITEM_ID.test(item.item_id) || !SHA256.test(item.content_hash) || refs.has(item.ref) || ids.has(item.item_id) || previous && compareCodeUnits(previous, item.item_id) >= 0) {
      throw new Error("Project DNA host evidence item fields are invalid");
    }
    const unsigned = {
      kind: item.kind,
      ref: item.ref,
      disposition: item.disposition,
      author_role: item.author_role,
      title: boundedText(item.title, MAX_TITLE, "title"),
      body: boundedText(item.body, MAX_BODY, "body")
    };
    if (item.title !== unsigned.title || item.body !== unsigned.body || unsigned.title === null && unsigned.body === null || unsigned.kind === "pull_request" && unsigned.title === null || unsigned.kind === "review_comment" && (unsigned.title !== null || unsigned.body === null)) {
      throw new Error("Project DNA host evidence item content is invalid");
    }
    const expectedId = `pdnahi_${sha256(canonical(unsigned)).slice("sha256:".length, "sha256:".length + 20)}`;
    const sealed2 = { ...unsigned, item_id: item.item_id };
    if (item.item_id !== expectedId || item.content_hash !== sha256(canonical(sealed2))) {
      throw new Error("Project DNA host evidence item seal is invalid");
    }
    refs.add(item.ref);
    ids.add(item.item_id);
    previous = item.item_id;
  }
  const { evidence_set_id: _setId, content_hash: _hash, ...base } = evidence;
  const expectedSetId = `pdnah_${sha256(canonical(base)).slice("sha256:".length, "sha256:".length + 24)}`;
  const sealed = { ...base, evidence_set_id: evidence.evidence_set_id };
  if (evidence.evidence_set_id !== expectedSetId || evidence.content_hash !== sha256(canonical(sealed))) {
    throw new Error("Project DNA host evidence set seal is invalid");
  }
}

// src/core/projectDna.ts
var PROJECT_DNA_SCHEMA_VERSION = "hunch.project-dna/1";
var PROJECT_DNA_MATCH_SCHEMA_VERSION = "hunch.project-dna-match/1";
var GIT_OBJECT2 = /^[a-f0-9]{40,64}$/;
var SHA2562 = /^sha256:[a-f0-9]{64}$/;
var PROFILE_ID = /^pdna_[a-f0-9]{24}$/;
var REPOSITORY_ID = /^pdnar_[a-f0-9]{24}$/;
var MAX_GIT_OUTPUT = 8 * 1024 * 1024;
var MAX_HISTORY = 200;
var MIN_HISTORY = 5;
var MAX_EVIDENCE = 8;
var MAX_TRAITS = 64;
var MAX_FILE_BYTES = 256 * 1024;
var PROJECT_DNA_CATEGORIES = ["communication", "engineering", "review", "culture", "vocabulary"];
var STOP_WORDS = /* @__PURE__ */ new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "in",
  "into",
  "is",
  "it",
  "of",
  "on",
  "or",
  "that",
  "the",
  "this",
  "to",
  "with",
  "without",
  "add",
  "adds",
  "added",
  "fix",
  "fixes",
  "fixed",
  "update",
  "updates",
  "updated",
  "change",
  "changes",
  "changed",
  "remove",
  "removes",
  "removed",
  "merge"
]);
var SOURCE_FILES = [
  "CONTRIBUTING.md",
  ".github/CONTRIBUTING.md",
  ".github/PULL_REQUEST_TEMPLATE.md",
  ".github/pull_request_template.md",
  "PULL_REQUEST_TEMPLATE.md",
  "AGENTS.md",
  "CLAUDE.md"
];
function canonical2(value) {
  if (Array.isArray(value)) return `[${value.map(canonical2).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).filter(([, child]) => child !== void 0).sort(([left], [right]) => compareCodeUnits(left, right)).map(([key, child]) => `${JSON.stringify(key)}:${canonical2(child)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
function sha2562(value) {
  return `sha256:${createHash2("sha256").update(value).digest("hex")}`;
}
function gitEnvironment() {
  const environment = { ...process.env, GIT_NO_REPLACE_OBJECTS: "1", LC_ALL: "C", LANG: "C" };
  for (const name of [
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_CONFIG",
    "GIT_CONFIG_PARAMETERS",
    "GIT_CONFIG_COUNT",
    "GIT_OBJECT_DIRECTORY",
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_IMPLICIT_WORK_TREE",
    "GIT_GRAFT_FILE",
    "GIT_INDEX_FILE",
    "GIT_REPLACE_REF_BASE",
    "GIT_PREFIX",
    "GIT_INTERNAL_SUPER_PREFIX",
    "GIT_SHALLOW_FILE",
    "GIT_COMMON_DIR"
  ]) delete environment[name];
  for (const name of Object.keys(environment)) {
    if (/^GIT_CONFIG_(?:KEY|VALUE)_\d+$/.test(name)) delete environment[name];
  }
  return environment;
}
function gitBytes(root, args, maxBuffer = MAX_GIT_OUTPUT) {
  try {
    return execFileSync("git", ["-C", root, ...args], {
      encoding: "buffer",
      env: gitEnvironment(),
      maxBuffer,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 15e3
    });
  } catch (error) {
    const stderr = error.stderr?.toString("utf8").trim().replace(/[\r\n]+/g, " ");
    throw new Error(`could not inspect repository DNA${stderr ? `: ${stderr.slice(0, 500)}` : ""}`);
  }
}
function gitText(root, args) {
  return gitBytes(root, args).toString("utf8").trim();
}
function exactCommit(root, ref) {
  if (!ref.trim() || /[\0\r\n]/.test(ref) || ref.length > 1024) throw new Error("Git revision is invalid");
  let revision;
  try {
    revision = gitText(root, ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`]);
  } catch (error) {
    if (!/Needed a single revision|unknown revision|bad revision/i.test(error.message)) throw error;
    throw new Error(`Git revision ${JSON.stringify(ref)} does not name a commit in this repository`);
  }
  if (!GIT_OBJECT2.test(revision)) throw new Error("Git did not return an exact commit object");
  return revision;
}
function committedFile(root, revision, path) {
  const type = execFileSync("git", ["-C", root, "cat-file", "-t", `${revision}:${path}`], {
    encoding: "utf8",
    env: gitEnvironment(),
    maxBuffer: 1024,
    stdio: ["ignore", "pipe", "ignore"],
    timeout: 5e3
  }).trim();
  if (type !== "blob") return null;
  const sizeText = gitText(root, ["cat-file", "-s", `${revision}:${path}`]);
  const size = Number(sizeText);
  if (!Number.isSafeInteger(size) || size < 0 || size > MAX_FILE_BYTES) return null;
  const bytes = gitBytes(root, ["show", `${revision}:${path}`], MAX_FILE_BYTES + 1);
  if (bytes.byteLength !== size || bytes.includes(0)) return null;
  return bytes;
}
function tryCommittedFile(root, revision, path) {
  try {
    return committedFile(root, revision, path);
  } catch {
    return null;
  }
}
function confidence(ratio, sampleCount, floor = 0.6) {
  const boundedRatio = Math.max(0, Math.min(1, ratio));
  const sampleFactor = Math.min(1, sampleCount / 30);
  return Number(Math.max(floor, boundedRatio * (0.75 + 0.25 * sampleFactor)).toFixed(3));
}
function traitId(category, key, claim) {
  return `pdnat_${sha2562(canonical2({ category, key, claim })).slice("sha256:".length, "sha256:".length + 20)}`;
}
function makeTrait(category, key, claim, confidenceValue, evidence) {
  return {
    id: traitId(category, key, claim),
    category,
    key,
    claim,
    confidence: Number(Math.max(0, Math.min(1, confidenceValue)).toFixed(3)),
    observation_state: "observed",
    freshness: "current",
    contradiction: "none",
    evidence: [...evidence].sort((left, right) => compareCodeUnits(left.ref, right.ref)).slice(0, MAX_EVIDENCE)
  };
}
function historyEvidence(revision, subjects) {
  return {
    kind: "git-history",
    ref: `git:subjects:${subjects.length}`,
    revision,
    content_hash: sha2562(subjects.join("\0")),
    sample_count: subjects.length,
    provenance: "committed-repository",
    visibility: "repository"
  };
}
function fileEvidence(revision, path, bytes) {
  return {
    kind: "committed-file",
    ref: path,
    revision,
    content_hash: sha2562(bytes),
    sample_count: 1,
    provenance: "committed-repository",
    visibility: "repository"
  };
}
function hostEvidenceEvidence(revision, hostEvidence, sampleCount) {
  return {
    kind: "host-evidence",
    ref: `host:${hostEvidence.evidence_set_id}`,
    revision,
    content_hash: hostEvidence.content_hash,
    sample_count: sampleCount,
    provenance: "host-provided",
    visibility: "repository"
  };
}
function repositoryId(root, revision) {
  const roots = gitText(root, ["rev-list", "--max-parents=0", revision, "--"]).split("\n").map((value) => value.trim()).filter(Boolean).sort(compareCodeUnits);
  if (!roots.length || roots.some((value) => !GIT_OBJECT2.test(value))) {
    throw new Error("Git did not return a stable repository lineage identity");
  }
  return `pdnar_${sha2562(canonical2({ roots })).slice("sha256:".length, "sha256:".length + 24)}`;
}
function firstAlphabetic(value) {
  const match = value.match(/[A-Za-z]/);
  return match?.[0] ?? null;
}
function conventionalSubject(subject) {
  return /^(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(?:\([^)\r\n]{1,80}\))?!?:\s\S/.test(subject);
}
function collectHistoryTraits(revision, subjects) {
  if (subjects.length < MIN_HISTORY) return [];
  const evidence = [historyEvidence(revision, subjects)];
  const traits = [];
  const count = subjects.length;
  const conventional = subjects.filter(conventionalSubject).length;
  const noTerminalPeriod = subjects.filter((subject) => !/[.!?]$/.test(subject.trim())).length;
  const lowercase = subjects.filter((subject) => {
    const first = firstAlphabetic(subject.replace(/^(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(?:\([^)]+\))?!?:\s*/, ""));
    return first !== null && first === first.toLowerCase();
  }).length;
  const issueRefs = subjects.filter((subject) => /(?:^|\s)#\d+\b/.test(subject)).length;
  if (conventional / count >= 0.7) {
    traits.push(makeTrait("communication", "commit.conventional", "Commit subjects usually use Conventional Commit prefixes.", confidence(conventional / count, count), evidence));
  }
  if (noTerminalPeriod / count >= 0.8) {
    traits.push(makeTrait("communication", "subject.no_terminal_punctuation", "Change titles usually omit terminal punctuation.", confidence(noTerminalPeriod / count, count), evidence));
  }
  if (lowercase / count >= 0.7) {
    traits.push(makeTrait("communication", "subject.lowercase_lead", "Change titles usually begin their descriptive phrase with lowercase wording.", confidence(lowercase / count, count), evidence));
  }
  if (issueRefs / count >= 0.45) {
    traits.push(makeTrait("communication", "subject.issue_reference", "Change titles frequently reference a GitHub issue number.", confidence(issueRefs / count, count), evidence));
  }
  const words = /* @__PURE__ */ new Map();
  for (const subject of subjects) {
    const normalized = subject.replace(/^(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(?:\([^)]+\))?!?:\s*/, "").toLowerCase();
    for (const token of normalized.match(/[a-z][a-z0-9_-]{2,30}/g) ?? []) {
      if (STOP_WORDS.has(token) || /^\d+$/.test(token)) continue;
      words.set(token, (words.get(token) ?? 0) + 1);
    }
  }
  const vocabulary = [...words.entries()].filter(([, occurrences]) => occurrences >= Math.max(3, Math.ceil(count * 0.08))).sort((left, right) => right[1] - left[1] || compareCodeUnits(left[0], right[0])).slice(0, 8);
  for (const [word, occurrences] of vocabulary) {
    traits.push(makeTrait(
      "vocabulary",
      `term.${word}`,
      `The repository repeatedly uses the term \u201C${word}\u201D in change titles.`,
      confidence(occurrences / count, count, 0.55),
      evidence
    ));
  }
  return traits;
}
var FILE_RULES = [
  {
    category: "review",
    key: "review.tests_expected",
    claim: "Contributions are expected to include or update tests when behavior changes.",
    pattern: /(?:must|required|please|should|ensure|include|add|write)[^\n.]{0,80}\btests?\b|\btests?\b[^\n.]{0,80}(?:must|required|should|expected)/i
  },
  {
    category: "review",
    key: "review.focused_changes",
    claim: "Contributions are expected to stay focused and avoid unrelated changes.",
    pattern: /\b(?:small|focused|narrow|scoped)\b[^\n.]{0,60}\b(?:pull request|pr|change|commit)s?\b|\b(?:unrelated|drive-by)\b[^\n.]{0,60}\b(?:change|cleanup|refactor)s?\b/i
  },
  {
    category: "culture",
    key: "culture.backward_compatibility",
    claim: "Backward compatibility is an explicit project concern.",
    pattern: /\bbackward(?:s)?[- ]compatib|\bbreaking change\b|\bpublic api\b[^\n.]{0,60}\bcompatib/i
  },
  {
    category: "engineering",
    key: "engineering.documentation_expected",
    claim: "User-visible or public-facing changes are expected to update documentation.",
    pattern: /(?:must|required|please|should|ensure|include|update)[^\n.]{0,80}\b(?:docs?|documentation|readme|changelog)\b/i
  },
  {
    category: "communication",
    key: "pr.explain_why",
    claim: "Pull requests are expected to explain motivation or rationale, not only the code change.",
    pattern: /\b(?:why|motivation|rationale|reason)\b[^\n]{0,100}\b(?:change|pull request|pr|solution|approach)\b|\bwhat and why\b/i
  }
];
function collectFileTraits(revision, files) {
  const byKey = /* @__PURE__ */ new Map();
  for (const file of files) {
    const text = file.bytes.toString("utf8");
    for (const rule of FILE_RULES) {
      if (!rule.pattern.test(text)) continue;
      const entry = byKey.get(rule.key) ?? { rule, evidence: [] };
      entry.evidence.push(fileEvidence(revision, file.path, file.bytes));
      byKey.set(rule.key, entry);
    }
  }
  return [...byKey.values()].map(({ rule, evidence }) => makeTrait(
    rule.category,
    rule.key,
    rule.claim,
    Math.min(0.98, 0.8 + Math.min(3, evidence.length) * 0.05),
    evidence
  ));
}
function collectHostEvidenceTraits(revision, hostEvidence) {
  if (!hostEvidence) return [];
  assertProjectDnaHostEvidence(hostEvidence);
  if (hostEvidence.repository_revision !== revision) {
    throw new Error("Project DNA host evidence revision does not match the repository revision");
  }
  const traits = [];
  const pullRequests = hostEvidence.items.filter((item) => item.kind === "pull_request" && item.disposition === "merged");
  if (pullRequests.length >= MIN_HISTORY) {
    const titles = pullRequests.map((item) => item.title);
    const evidence = [hostEvidenceEvidence(revision, hostEvidence, pullRequests.length)];
    const count = titles.length;
    const conventional = titles.filter(conventionalSubject).length;
    const noTerminalPeriod = titles.filter((title) => !/[.!?]$/.test(title.trim())).length;
    const lowercase = titles.filter((title) => {
      const first = firstAlphabetic(title.replace(/^(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(?:\([^)]+\))?!?:\s*/, ""));
      return first !== null && first === first.toLowerCase();
    }).length;
    const issueRefs = titles.filter((title) => /(?:^|\s)#\d+\b/.test(title)).length;
    if (conventional / count >= 0.7) {
      traits.push(makeTrait("communication", "pull_request.conventional_title", "Pull-request titles usually use Conventional Commit prefixes.", confidence(conventional / count, count), evidence));
    }
    if (noTerminalPeriod / count >= 0.8) {
      traits.push(makeTrait("communication", "pull_request.no_terminal_punctuation", "Pull-request titles usually omit terminal punctuation.", confidence(noTerminalPeriod / count, count), evidence));
    }
    if (lowercase / count >= 0.7) {
      traits.push(makeTrait("communication", "pull_request.lowercase_lead", "Pull-request titles usually begin their descriptive phrase with lowercase wording.", confidence(lowercase / count, count), evidence));
    }
    if (issueRefs / count >= 0.45) {
      traits.push(makeTrait("communication", "pull_request.issue_reference", "Pull-request titles frequently reference an issue number.", confidence(issueRefs / count, count), evidence));
    }
    const words = /* @__PURE__ */ new Map();
    for (const title of titles) {
      const seen = new Set((title.replace(/^(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(?:\([^)]+\))?!?:\s*/, "").toLowerCase().match(/[a-z][a-z0-9_-]{2,30}/g) ?? []).filter((token) => !STOP_WORDS.has(token) && !/^\d+$/.test(token)));
      for (const token of seen) words.set(token, (words.get(token) ?? 0) + 1);
    }
    const vocabulary = [...words.entries()].filter(([, occurrences]) => occurrences >= Math.max(3, Math.ceil(count * 0.2))).sort((left, right) => right[1] - left[1] || compareCodeUnits(left[0], right[0])).slice(0, 8);
    for (const [word, occurrences] of vocabulary) {
      traits.push(makeTrait(
        "vocabulary",
        `term.${word}`,
        `The repository repeatedly uses the term \u201C${word}\u201D in merged pull-request titles.`,
        confidence(occurrences / count, count, 0.55),
        evidence
      ));
    }
    const bodies = pullRequests.map((item) => item.body).filter((body) => body !== null);
    const rationaleCount = bodies.filter((body) => FILE_RULES.find((rule) => rule.key === "pr.explain_why").pattern.test(body)).length;
    if (rationaleCount >= 2 && rationaleCount / Math.max(1, bodies.length) >= 0.6) {
      traits.push(makeTrait(
        "communication",
        "pr.explain_why",
        "Pull requests are expected to explain motivation or rationale, not only the code change.",
        confidence(rationaleCount / bodies.length, bodies.length),
        [hostEvidenceEvidence(revision, hostEvidence, rationaleCount)]
      ));
    }
  }
  const maintainerReviews = hostEvidence.items.filter((item) => item.kind === "review_comment" && item.author_role === "maintainer");
  for (const rule of FILE_RULES) {
    const matching = maintainerReviews.filter((item) => rule.pattern.test(item.body));
    if (matching.length < 2) continue;
    traits.push(makeTrait(
      rule.category,
      rule.key,
      rule.claim,
      confidence(matching.length / maintainerReviews.length, matching.length, 0.65),
      [hostEvidenceEvidence(revision, hostEvidence, matching.length)]
    ));
  }
  return traits;
}
function dedupeTraits(traits) {
  const byKey = /* @__PURE__ */ new Map();
  for (const trait of traits) {
    const existing = byKey.get(trait.key);
    if (!existing || trait.confidence > existing.confidence) byKey.set(trait.key, trait);
  }
  return [...byKey.values()].sort((left, right) => compareCodeUnits(`${left.category}\0${left.key}`, `${right.category}\0${right.key}`)).slice(0, MAX_TRAITS);
}
function discoverProjectDna(root, ref = "HEAD", options = {}) {
  const repositoryRevision = exactCommit(root, ref);
  const repositoryIdentity = repositoryId(root, repositoryRevision);
  const historyRaw = gitText(root, [
    "log",
    repositoryRevision,
    "--no-merges",
    `--max-count=${MAX_HISTORY}`,
    "--format=%s",
    "--"
  ]);
  const subjects = historyRaw ? historyRaw.split("\n").map((value) => value.trim()).filter(Boolean) : [];
  const files = [];
  for (const path of SOURCE_FILES) {
    const bytes = tryCommittedFile(root, repositoryRevision, path);
    if (bytes) files.push({ path, bytes });
  }
  const traits = dedupeTraits([
    ...collectHistoryTraits(repositoryRevision, subjects),
    ...collectFileTraits(repositoryRevision, files),
    ...collectHostEvidenceTraits(repositoryRevision, options.hostEvidence)
  ]);
  const unsigned = {
    schema: PROJECT_DNA_SCHEMA_VERSION,
    repository_id: repositoryIdentity,
    repository_revision: repositoryRevision,
    history_sample_count: subjects.length,
    source_files: files.map((file) => file.path).sort(compareCodeUnits),
    traits
  };
  const profileId = `pdna_${sha2562(canonical2(unsigned)).slice("sha256:".length, "sha256:".length + 24)}`;
  const sealed = { ...unsigned, profile_id: profileId };
  const profile = { ...sealed, content_hash: sha2562(canonical2(sealed)) };
  assertProjectDnaProfile(profile);
  return profile;
}
function expectedTraitFields() {
  return ["id", "category", "key", "claim", "confidence", "observation_state", "freshness", "contradiction", "evidence"].sort(compareCodeUnits);
}
function assertExactFields(value, fields, label) {
  if (Object.keys(value).sort(compareCodeUnits).join("\0") !== [...fields].sort(compareCodeUnits).join("\0")) {
    throw new Error(`${label} fields are invalid`);
  }
}
function assertProjectDnaProfile(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("project DNA profile is invalid");
  const profile = value;
  assertExactFields(value, [
    "schema",
    "profile_id",
    "repository_id",
    "repository_revision",
    "history_sample_count",
    "source_files",
    "traits",
    "content_hash"
  ], "project DNA profile");
  if (profile.schema !== PROJECT_DNA_SCHEMA_VERSION || !PROFILE_ID.test(profile.profile_id) || !REPOSITORY_ID.test(profile.repository_id) || !GIT_OBJECT2.test(profile.repository_revision) || !Number.isSafeInteger(profile.history_sample_count) || profile.history_sample_count < 0 || profile.history_sample_count > MAX_HISTORY || !Array.isArray(profile.source_files) || profile.source_files.length > SOURCE_FILES.length || profile.source_files.some((path) => typeof path !== "string" || !SOURCE_FILES.includes(path)) || [...profile.source_files].sort(compareCodeUnits).join("\0") !== profile.source_files.join("\0") || !Array.isArray(profile.traits) || profile.traits.length > MAX_TRAITS || !SHA2562.test(profile.content_hash)) {
    throw new Error("project DNA profile fields are invalid");
  }
  const seen = /* @__PURE__ */ new Set();
  for (const trait of profile.traits) {
    if (!trait || typeof trait !== "object" || Array.isArray(trait)) throw new Error("project DNA trait is invalid");
    assertExactFields(trait, expectedTraitFields(), "project DNA trait");
    if (!/^pdnat_[a-f0-9]{20}$/.test(trait.id) || !PROJECT_DNA_CATEGORIES.includes(trait.category) || !/^[a-z][a-z0-9_.-]{2,100}$/.test(trait.key) || !trait.claim.trim() || trait.claim.length > 500 || !Number.isFinite(trait.confidence) || trait.confidence < 0 || trait.confidence > 1 || trait.observation_state !== "observed" || trait.freshness !== "current" || trait.contradiction !== "none" || !Array.isArray(trait.evidence) || trait.evidence.length < 1 || trait.evidence.length > MAX_EVIDENCE || seen.has(trait.key)) {
      throw new Error("project DNA trait fields are invalid");
    }
    seen.add(trait.key);
    if (trait.id !== traitId(trait.category, trait.key, trait.claim)) throw new Error("project DNA trait identity is invalid");
    for (const evidence of trait.evidence) {
      if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) throw new Error("project DNA evidence is invalid");
      assertExactFields(evidence, [
        "kind",
        "ref",
        "revision",
        "content_hash",
        "sample_count",
        "provenance",
        "visibility"
      ], "project DNA evidence");
      const committedEvidence = evidence.kind === "git-history" || evidence.kind === "committed-file";
      const hostEvidence = evidence.kind === "host-evidence";
      if (!committedEvidence && !hostEvidence || !evidence.ref.trim() || evidence.ref.length > 512 || evidence.revision !== profile.repository_revision || !SHA2562.test(evidence.content_hash) || !Number.isSafeInteger(evidence.sample_count) || evidence.sample_count < 1 || evidence.sample_count > MAX_HISTORY || committedEvidence && evidence.provenance !== "committed-repository" || hostEvidence && (evidence.provenance !== "host-provided" || !/^host:pdnah_[a-f0-9]{24}$/.test(evidence.ref)) || evidence.visibility !== "repository") {
        throw new Error("project DNA evidence fields are invalid");
      }
    }
  }
  const { content_hash: _contentHash, profile_id: _profileId, ...base } = profile;
  const expectedProfileId = `pdna_${sha2562(canonical2(base)).slice("sha256:".length, "sha256:".length + 24)}`;
  const sealed = { ...base, profile_id: profile.profile_id };
  if (profile.profile_id !== expectedProfileId || profile.content_hash !== sha2562(canonical2(sealed))) {
    throw new Error("project DNA profile seal is invalid");
  }
}
function artifactCheck(trait, artifact) {
  const title = artifact.title.trim();
  const first = firstAlphabetic(title.replace(/^(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(?:\([^)]+\))?!?:\s*/, ""));
  const weight = Math.max(1, Math.round(trait.confidence * 100));
  switch (trait.key) {
    case "commit.conventional":
      return artifact.kind === "commit" ? { trait_id: trait.id, key: trait.key, applicable: true, passed: conventionalSubject(title), weight, detail: "Commit subject follows the repository's observed Conventional Commit pattern." } : { trait_id: trait.id, key: trait.key, applicable: false, passed: null, weight, detail: "This trait applies only to commit subjects." };
    case "subject.no_terminal_punctuation":
      return { trait_id: trait.id, key: trait.key, applicable: true, passed: !/[.!?]$/.test(title), weight, detail: "Title omits terminal punctuation." };
    case "subject.lowercase_lead":
      return { trait_id: trait.id, key: trait.key, applicable: first !== null, passed: first === null ? null : first === first.toLowerCase(), weight, detail: "Descriptive title wording begins lowercase." };
    case "subject.issue_reference":
      return { trait_id: trait.id, key: trait.key, applicable: true, passed: /(?:^|\s)#\d+\b/.test(title), weight, detail: "Title carries an issue reference." };
    case "pull_request.conventional_title":
      return artifact.kind === "pull_request" ? { trait_id: trait.id, key: trait.key, applicable: true, passed: conventionalSubject(title), weight, detail: "PR title follows the repository's observed Conventional Commit pattern." } : { trait_id: trait.id, key: trait.key, applicable: false, passed: null, weight, detail: "This trait applies only to pull-request titles." };
    case "pull_request.no_terminal_punctuation":
      return artifact.kind === "pull_request" ? { trait_id: trait.id, key: trait.key, applicable: true, passed: !/[.!?]$/.test(title), weight, detail: "PR title omits terminal punctuation." } : { trait_id: trait.id, key: trait.key, applicable: false, passed: null, weight, detail: "This trait applies only to pull-request titles." };
    case "pull_request.lowercase_lead":
      return artifact.kind === "pull_request" ? { trait_id: trait.id, key: trait.key, applicable: first !== null, passed: first === null ? null : first === first.toLowerCase(), weight, detail: "Descriptive PR-title wording begins lowercase." } : { trait_id: trait.id, key: trait.key, applicable: false, passed: null, weight, detail: "This trait applies only to pull-request titles." };
    case "pull_request.issue_reference":
      return artifact.kind === "pull_request" ? { trait_id: trait.id, key: trait.key, applicable: true, passed: /(?:^|\s)#\d+\b/.test(title), weight, detail: "PR title carries an issue reference." } : { trait_id: trait.id, key: trait.key, applicable: false, passed: null, weight, detail: "This trait applies only to pull-request titles." };
    case "pr.explain_why": {
      const body = artifact.body?.trim() ?? "";
      const applicable = artifact.kind === "pull_request";
      const passed = applicable ? /\b(?:why|because|motivation|rationale|reason)\b/i.test(body) : null;
      return { trait_id: trait.id, key: trait.key, applicable, passed, weight, detail: "PR body contains an explicit rationale signal." };
    }
    default:
      return { trait_id: trait.id, key: trait.key, applicable: false, passed: null, weight, detail: "Trait is orientation-only and has no deterministic artifact check yet." };
  }
}
function evaluateProjectDnaMatch(profileValue, artifact) {
  assertProjectDnaProfile(profileValue);
  const profile = profileValue;
  if (!artifact || !["commit", "pull_request", "issue", "message"].includes(artifact.kind) || typeof artifact.title !== "string" || artifact.title.length < 1 || artifact.title.length > 1e3 || artifact.body !== void 0 && (typeof artifact.body !== "string" || artifact.body.length > 2e4)) {
    throw new Error("project DNA artifact is invalid");
  }
  const checks = profile.traits.map((trait) => artifactCheck(trait, artifact));
  const applicable = checks.filter((check) => check.applicable && check.passed !== null);
  const totalWeight = applicable.reduce((sum, check) => sum + check.weight, 0);
  const passedWeight = applicable.reduce((sum, check) => sum + (check.passed ? check.weight : 0), 0);
  const score = totalWeight > 0 ? Number((passedWeight / totalWeight * 100).toFixed(1)) : null;
  const unsigned = {
    schema: PROJECT_DNA_MATCH_SCHEMA_VERSION,
    profile_id: profile.profile_id,
    repository_id: profile.repository_id,
    repository_revision: profile.repository_revision,
    artifact_kind: artifact.kind,
    score,
    applicable_checks: applicable.length,
    checks
  };
  const matchId = `pdnam_${sha2562(canonical2(unsigned)).slice("sha256:".length, "sha256:".length + 24)}`;
  const sealed = { ...unsigned, match_id: matchId };
  return { ...sealed, content_hash: sha2562(canonical2(sealed)) };
}

// src/core/projectDnaDelta.ts
import { createHash as createHash3 } from "node:crypto";
var PROJECT_DNA_DELTA_SCHEMA_VERSION = "hunch.project-dna-delta/1";
var SHA2563 = /^sha256:[a-f0-9]{64}$/;
var DELTA_ID = /^pdnad_[a-f0-9]{24}$/;
function canonical3(value) {
  if (Array.isArray(value)) return `[${value.map(canonical3).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).filter(([, child]) => child !== void 0).sort(([left], [right]) => compareCodeUnits(left, right)).map(([key, child]) => `${JSON.stringify(key)}:${canonical3(child)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
function sha2563(value) {
  return `sha256:${createHash3("sha256").update(value).digest("hex")}`;
}
function evidenceSeal(trait) {
  return sha2563(canonical3(trait.evidence));
}
function mapTraits(profile) {
  return new Map(profile.traits.map((trait) => [trait.key, trait]));
}
function diffProjectDna(fromValue, toValue) {
  assertProjectDnaProfile(fromValue);
  assertProjectDnaProfile(toValue);
  const from = fromValue;
  const to = toValue;
  if (from.repository_id !== to.repository_id) {
    throw new Error("project DNA profiles belong to different repositories");
  }
  const before = mapTraits(from);
  const after = mapTraits(to);
  const keys = [.../* @__PURE__ */ new Set([...before.keys(), ...after.keys()])].sort(compareCodeUnits);
  const changes = [];
  for (const key of keys) {
    const left = before.get(key);
    const right = after.get(key);
    if (!left && right) {
      changes.push({
        key,
        kind: "added",
        before_trait_id: null,
        after_trait_id: right.id,
        before_confidence: null,
        after_confidence: right.confidence
      });
      continue;
    }
    if (left && !right) {
      changes.push({
        key,
        kind: "removed",
        before_trait_id: left.id,
        after_trait_id: null,
        before_confidence: left.confidence,
        after_confidence: null
      });
      continue;
    }
    if (!left || !right) continue;
    if (left.id !== right.id || evidenceSeal(left) !== evidenceSeal(right)) {
      changes.push({
        key,
        kind: "evidence_changed",
        before_trait_id: left.id,
        after_trait_id: right.id,
        before_confidence: left.confidence,
        after_confidence: right.confidence
      });
      continue;
    }
    if (left.confidence !== right.confidence) {
      changes.push({
        key,
        kind: "confidence_changed",
        before_trait_id: left.id,
        after_trait_id: right.id,
        before_confidence: left.confidence,
        after_confidence: right.confidence
      });
    }
  }
  const unsigned = {
    schema: PROJECT_DNA_DELTA_SCHEMA_VERSION,
    repository_id: from.repository_id,
    from_profile_id: from.profile_id,
    to_profile_id: to.profile_id,
    from_revision: from.repository_revision,
    to_revision: to.repository_revision,
    changes,
    changed: changes.length > 0
  };
  const deltaId = `pdnad_${sha2563(canonical3(unsigned)).slice("sha256:".length, "sha256:".length + 24)}`;
  const sealed = { ...unsigned, delta_id: deltaId };
  const delta = { ...sealed, content_hash: sha2563(canonical3(sealed)) };
  assertProjectDnaDelta(delta);
  return delta;
}
function assertProjectDnaDelta(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("project DNA delta is invalid");
  const delta = value;
  const expectedFields = [
    "schema",
    "delta_id",
    "repository_id",
    "from_profile_id",
    "to_profile_id",
    "from_revision",
    "to_revision",
    "changes",
    "changed",
    "content_hash"
  ].sort(compareCodeUnits);
  if (Object.keys(value).sort(compareCodeUnits).join("\0") !== expectedFields.join("\0") || delta.schema !== PROJECT_DNA_DELTA_SCHEMA_VERSION || !DELTA_ID.test(delta.delta_id) || !/^pdnar_[a-f0-9]{24}$/.test(delta.repository_id) || !/^pdna_[a-f0-9]{24}$/.test(delta.from_profile_id) || !/^pdna_[a-f0-9]{24}$/.test(delta.to_profile_id) || !/^[a-f0-9]{40,64}$/.test(delta.from_revision) || !/^[a-f0-9]{40,64}$/.test(delta.to_revision) || !Array.isArray(delta.changes) || delta.changes.length > 128 || delta.changed !== delta.changes.length > 0 || !SHA2563.test(delta.content_hash)) {
    throw new Error("project DNA delta fields are invalid");
  }
  const seen = /* @__PURE__ */ new Set();
  for (const change of delta.changes) {
    if (!change || typeof change !== "object" || Array.isArray(change)) throw new Error("project DNA trait change is invalid");
    const fields = ["key", "kind", "before_trait_id", "after_trait_id", "before_confidence", "after_confidence"].sort(compareCodeUnits);
    if (Object.keys(change).sort(compareCodeUnits).join("\0") !== fields.join("\0") || !/^[a-z][a-z0-9_.-]{2,100}$/.test(change.key) || seen.has(change.key) || !["added", "removed", "evidence_changed", "confidence_changed"].includes(change.kind) || change.before_trait_id !== null && !/^pdnat_[a-f0-9]{20}$/.test(change.before_trait_id) || change.after_trait_id !== null && !/^pdnat_[a-f0-9]{20}$/.test(change.after_trait_id) || change.before_confidence !== null && (!Number.isFinite(change.before_confidence) || change.before_confidence < 0 || change.before_confidence > 1) || change.after_confidence !== null && (!Number.isFinite(change.after_confidence) || change.after_confidence < 0 || change.after_confidence > 1)) {
      throw new Error("project DNA trait change fields are invalid");
    }
    if (change.kind === "added" && (change.before_trait_id !== null || change.before_confidence !== null || change.after_trait_id === null || change.after_confidence === null) || change.kind === "removed" && (change.before_trait_id === null || change.before_confidence === null || change.after_trait_id !== null || change.after_confidence !== null) || (change.kind === "evidence_changed" || change.kind === "confidence_changed") && (change.before_trait_id === null || change.before_confidence === null || change.after_trait_id === null || change.after_confidence === null)) {
      throw new Error("project DNA trait change transition is invalid");
    }
    seen.add(change.key);
  }
  const { content_hash: _contentHash, delta_id: _deltaId, ...base } = delta;
  const expectedId = `pdnad_${sha2563(canonical3(base)).slice("sha256:".length, "sha256:".length + 24)}`;
  const sealed = { ...base, delta_id: delta.delta_id };
  if (delta.delta_id !== expectedId || delta.content_hash !== sha2563(canonical3(sealed))) {
    throw new Error("project DNA delta seal is invalid");
  }
}

// src/core/projectDnaDelivery.ts
var PROJECT_DNA_SUPPLEMENT_KIND = "project-dna";
var DEFAULT_TRAIT_CAP = 8;
var MAX_TRAIT_CAP = 16;
var CATEGORY_ORDER = {
  communication: 0,
  review: 1,
  engineering: 2,
  culture: 3,
  vocabulary: 4
};
function orderedTraits(profile) {
  return [...profile.traits].sort((left, right) => CATEGORY_ORDER[left.category] - CATEGORY_ORDER[right.category] || right.confidence - left.confidence || compareCodeUnits(left.key, right.key));
}
function projectDnaDeliverySupplement(profileValue, traitCap = DEFAULT_TRAIT_CAP) {
  assertProjectDnaProfile(profileValue);
  const profile = profileValue;
  if (!Number.isSafeInteger(traitCap) || traitCap < 1 || traitCap > MAX_TRAIT_CAP) {
    throw new Error(`project DNA trait cap must be an integer between 1 and ${MAX_TRAIT_CAP}`);
  }
  const selected = orderedTraits(profile).slice(0, traitCap);
  if (!selected.length) return null;
  const lines = selected.map((trait) => {
    const evidence = trait.evidence.map((item) => item.ref).slice(0, 2).join(", ");
    return `\u2022 [${trait.category}] ${trait.claim} (${trait.confidence.toFixed(2)}; ${trait.id}; evidence: ${evidence})`;
  });
  const omitted = Math.max(0, profile.traits.length - selected.length);
  const text = [
    `PROJECT DNA \u2014 observed repository conventions (advisory, ${profile.profile_id}, revision ${profile.repository_revision})`,
    ...lines,
    omitted ? `\u2022 \u2026 ${omitted} lower-priority DNA trait(s) omitted from this orientation slice.` : "",
    "Use these traits to communicate and contribute naturally. They never override Hunch decisions, constraints, policy, or current task evidence."
  ].filter(Boolean).join("\n");
  return {
    id: profile.profile_id,
    kind: PROJECT_DNA_SUPPLEMENT_KIND,
    text,
    // Ranked memory and blocking invariants remain above this supplement. Hosts
    // may lower this further, but should not raise observational DNA over authority.
    priority: 425
  };
}

// src/core/compare.ts
function fitKey(c) {
  const tier = c.error ? 9 : c.verdict === "pass" ? 0 : c.verdict === "warn" ? 1 : 2;
  return [tier, c.blocking, c.direct + c.near + c.vetoes + c.redundant];
}
function compareCandidates(store, root, base, candidates) {
  const results = candidates.map((ref) => {
    const zero = { ref, verdict: "block", blocking: 0, direct: 0, near: 0, vetoes: 0, redundant: 0, files: 0 };
    if (!revExists(ref, root)) return { ...zero, error: `ref "${ref}" not found` };
    let read;
    try {
      read = readGate({ base, head: ref }, root);
    } catch (e) {
      return { ...zero, error: e.message };
    }
    const { files, gate } = read;
    if (!files.length && !gate.rules?.length) return { ...zero, verdict: "pass", error: `no changes vs ${base}` };
    const r = store.buildCheckReport(files, gate.diff, { strict: true, diffStatus: gate });
    return {
      ref,
      verdict: verdict(r),
      blocking: r.strictBlockers + r.regBlocking + r.vetoBlocking,
      direct: r.direct.length,
      near: r.near.length,
      vetoes: r.vetoes.length,
      redundant: r.redundant.length,
      files: files.length
    };
  });
  return results.sort((a, b) => {
    const [at, ab, ah] = fitKey(a);
    const [bt, bb, bh] = fitKey(b);
    return at - bt || ab - bb || ah - bh;
  });
}

export {
  PROJECT_DNA_SCHEMA_VERSION,
  PROJECT_DNA_MATCH_SCHEMA_VERSION,
  PROJECT_DNA_CATEGORIES,
  discoverProjectDna,
  evaluateProjectDnaMatch,
  PROJECT_DNA_DELTA_SCHEMA_VERSION,
  diffProjectDna,
  projectDnaDeliverySupplement,
  compareCandidates
};
