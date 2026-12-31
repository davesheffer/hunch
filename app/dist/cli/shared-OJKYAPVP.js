import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  PROFILE_BASE_SCORE,
  SEVERITY,
  constraintScore,
  lexicalTokens
} from "./shared-LO3XR676.js";
import {
  bareTitle
} from "./shared-PK2O4M3T.js";
import {
  constraintId
} from "./shared-XYNG3PFX.js";
import {
  inEveryFolder,
  isExclusion,
  pathMatchesGlob,
  repoRelativeTarget,
  toPosixTarget
} from "./shared-RMPEXU5T.js";

// src/core/correction.ts
import { isAbsolute } from "node:path";

// src/core/constraintmatch.ts
var EMPTY = { deps: [], symbols: [], patterns: [] };
function effectiveForbids(c) {
  const base = c.forbids ?? EMPTY;
  const patterns = c.match ? [...base.patterns, c.match] : base.patterns;
  const f = { deps: base.deps, symbols: base.symbols, patterns };
  return f.deps.length || f.symbols.length || f.patterns.length ? f : null;
}
function deriveForbids(rule, knownDeps) {
  if (!/\b(never|don'?t|do\s+not|avoid|stop|without|ban|banned|forbid|forbidden|prohibit|not\s+allowed|no\s+longer)\b/i.test(rule)) return null;
  const m = rule.match(/\b(?:import(?:ing)?|requir(?:e|ing)|depend(?:s|ing)?\s+on)\s+(?:from\s+|the\s+)?["'`]?(@?[a-z0-9][\w.@/-]*)["'`]?/i);
  if (!m || !m[1]) return null;
  const dep = m[1].replace(/[).,;:'"`]+$/, "").toLowerCase();
  if (!dep || dep.length < 2 || /\s/.test(dep) || STOP_TOKENS.has(dep)) return null;
  if (knownDeps && knownDeps.length) {
    const ok = knownDeps.some((d) => {
      const k = d.toLowerCase();
      return k === dep || dep.startsWith(`${k}/`) || k.startsWith(`${dep}/`);
    });
    if (!ok) return null;
  }
  return { deps: [dep], symbols: [], patterns: [] };
}
var STOP_TOKENS = /* @__PURE__ */ new Set([
  "strict",
  "this",
  "that",
  "it",
  "them",
  "the",
  "a",
  "an",
  "any",
  "async",
  "await",
  "const",
  "let",
  "var",
  "new",
  "type",
  "types",
  "care",
  "caution",
  "again",
  "anything"
]);

// src/core/correction.ts
var CORRECTION_PATTERNS = [
  // OPENS with a rebuke — but exclude benign "no problem / no idea / no test exists…".
  // The exclusion list guards against stateful conversational negation ("no tests pass",
  // "no way to fix this") firing the nudge and training users to ignore it.
  /^\s*no\b(?!\s+(problem|worries|idea|rush|need|biggie|thanks|thank|prob|clue|luck|difference|harm|reason|point|test|tests|way|ways|chance|context|functions?|method|file|files|change|changes|diff|other|more))/i,
  /^\s*(nope|stop)\b/i,
  // ['’]? accepts the curly apostrophe smart punctuation types ("don’t", "that’s").
  /\b(that['’]?s|that is|this is) (wrong|incorrect|not right|not what)\b/i,
  /\b(never|do not ever|don['’]?t ever) (do|use|call|add|write|put|import|commit|touch)\b/i,
  /\b(don['’]?t|do not) (do|use|call|add|write|put|commit) (that|this|it)\b/i,
  /\b(you must|must always|you should always|make sure (to|you|that you))\b/i,
  /\b(i (already )?told you|i said|as i said|like i said)\b/i,
  /\b(undo|revert) (that|this|it|your)\b/i,
  /\b(not like that|don['’]?t do (that|this)( again)?|stop doing (that|this))\b/i
];
var WANTS_BLOCKING = "requested-severity:blocking";
var HOST_TAGS = "task-notification|system-reminder|local-command-stdout|local-command-stderr|command-message|command-name|command-args|browser_instruction|agent-message|voice-call-talk";
var HOST_BLOCK = new RegExp(`<(${HOST_TAGS})(?:\\s[^>]*)?>[\\s\\S]*?<\\/\\1>`, "gi");
var HOST_OPEN_LINE = new RegExp(`<(?:${HOST_TAGS})(?:\\s[^>]*)?>[^\\n]*`, "gi");
function stripHostBlocks(prompt) {
  return prompt.replace(HOST_BLOCK, " ").replace(HOST_OPEN_LINE, " ");
}
var QUOTED_SPANS = [
  /<pasted_content\b[^>]*>[\s\S]*?<\/pasted_content>/gi,
  /```[^`\r\n\u2028\u2029]+```/g,
  /^[ \t]*```[\w+#.-]*[ \t]*\r?\n[\s\S]*?^[ \t]*```[ \t]*\r?$/gm,
  /^[ \t]*~~~[\w+#.-]*[ \t]*\r?\n[\s\S]*?^[ \t]*~~~[ \t]*\r?$/gm,
  /^[ \t]*(?:```|~~~)[\w+#.-]*[ \t]*\r?$/gm,
  /`(?!\s)[^`\r\n\u2028\u2029]*(?<!\s)`/g,
  /(?<!\w)"(?!\s)[^"\r\n\u2028\u2029]*(?<!\s)"(?!\w)/g,
  /“[^”\r\n\u2028\u2029]*”/g,
  /^[ \t]*>(?:[ \t][^\r\n\u2028\u2029]*)?\r?$/gm
];
var QUOTE_PLACEHOLDER = " \u2026 ";
var MAX_QUOTE_SCAN = 64 * 1024;
function stripQuotedText(text) {
  if (text.length > MAX_QUOTE_SCAN) return text;
  return QUOTED_SPANS.reduce((acc, re) => acc.replace(re, QUOTE_PLACEHOLDER), text);
}
function looksLikeCorrection(prompt) {
  if (!prompt || typeof prompt !== "string") return false;
  const human = stripQuotedText(stripHostBlocks(prompt));
  return CORRECTION_PATTERNS.some((re) => re.test(human));
}
var CORRECTION_NUDGE = `This looks like a correction. If it's a rule the agent should never break again, call hunch_record_correction({ rule, scope_hint_file, severity, applies_to_all }) so it becomes an enforced, scoped constraint (held at edit-time and in CI) \u2014 not a one-off the next session forgets. Use severity:"blocking" only when the human said never/must; set applies_to_all:true only if the rule is genuinely repo-wide.`;
var CORRECTION_WATCH = "From here on, whatever language the user writes in: when a message corrects how the work is done and it should hold next time too, save it with hunch_record_correction({ rule, scope_hint_file }) besides doing it. Not for a one-off change, and don't ask first; say in a few words that you saved it.";
var VOUCHED_CORRECTION_RATIONALE = "Captured from a human correction of the agent (Never Twice).";
var TESTIMONY_CORRECTION_RATIONALE = "Recorded by the agent as a correction, without a human confirmation \u2014 advisory testimony until a human countersigns it (`hunch review --confirm`) (Never Twice).";
function repoRelativeHint(rawHint, root) {
  if (!rawHint) return "";
  const looksAbsolute = isAbsolute(rawHint) || /^[a-zA-Z]:/.test(rawHint);
  if (!looksAbsolute) return rawHint;
  if (!root) return "";
  const rel = repoRelativeTarget(rawHint, root);
  if (isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) return "";
  return rel;
}
function buildCorrectionConstraint(input, now) {
  const rule = input.rule.trim();
  if (!rule) throw new Error("rule must not be empty");
  const hinted = repoRelativeHint(input.scope_hint_file ? toPosixTarget(input.scope_hint_file) : "", input.root);
  const scope = input.applies_to_all || !hinted || hinted === "." ? ["**"] : [inEveryFolder(hinted)];
  const repoWide = scope.length === 1 && scope[0] === "**";
  let severity = input.severity ?? "warning";
  if (severity === "blocking" && repoWide && !input.applies_to_all) severity = "warning";
  const vouched = input.vouched === true;
  const wanted = !vouched && severity === "blocking";
  if (wanted) severity = "warning";
  return {
    id: constraintId(rule),
    type: input.type ?? "correctness",
    statement: rule,
    scope,
    severity,
    enforcement: "advisory_v1",
    match: null,
    // Best-effort precise matcher from the rule text ("never import lodash" → forbids lodash),
    // so the seamless capture path mints enforcement that survives file churn, not a scope-only
    // rule that goes stale. Validated against the repo's real deps when supplied → never mints a
    // never-firing rule for a non-dependency. null when nothing derivable → falls back to scope.
    forbids: deriveForbids(rule, input.knownDeps),
    rationale: input.rationale ?? (vouched ? VOUCHED_CORRECTION_RATIONALE : ""),
    source_decision: input.source_decision ?? null,
    violations: [],
    status: "active",
    valid_from: now,
    valid_to: null,
    // The signature is EARNED, not assumed. isStrictBlocker treats human_confirmed as
    // authority to deny, so stamping it on an un-interviewed write forges the one thing
    // the strict gate trusts. agent_recorded is the same tier hunch_record_decision uses
    // for an un-token'd write — advisory, real, and honest about who wrote it.
    provenance: vouched ? { source: "human_confirmed", confidence: 1, evidence: [], last_verified: now } : { source: "agent_recorded", confidence: 0.75, evidence: wanted ? [WANTS_BLOCKING] : [], last_verified: now }
  };
}
var ruleKey = (rule) => rule.normalize("NFKC").toLowerCase().replace(/[`"'“”„‘’«»]/g, "").replace(/\s+/g, " ").trim().replace(/[\s.!。;]+$/, "");
function sameRule(rules, rule) {
  const key = ruleKey(rule);
  return key ? rules.find((c) => c.status !== "retired" && ruleKey(c.statement) === key) : void 0;
}
function saidAgain(draft, now, input) {
  const kept = draft.scope.filter((g) => !(isExclusion(g) && now.scope.some((n) => n !== "**" && pathMatchesGlob(n, g.slice(1)))));
  const scope = [.../* @__PURE__ */ new Set([...kept, ...now.scope])];
  const hadReason = !!draft.rationale.trim() && ![VOUCHED_CORRECTION_RATIONALE, TESTIMONY_CORRECTION_RATIONALE].includes(draft.rationale);
  return {
    ...now,
    scope: scope.includes("**") ? ["**", ...scope.filter(isExclusion)] : scope,
    rationale: hadReason ? draft.rationale : now.rationale,
    severity: input.severity ? now.severity : draft.severity,
    source_decision: now.source_decision ?? draft.source_decision,
    violations: draft.violations
  };
}

// src/core/taskSelection.ts
var FILTERABLE_ID_PREFIXES = ["dec_", "bug_", "fnd_"];
function isFilterableSelectionId(id) {
  return FILTERABLE_ID_PREFIXES.some((prefix) => id.startsWith(prefix));
}
var CONTINUATION_WORDS = /* @__PURE__ */ new Set([
  "continue",
  "continuing",
  "go",
  "on",
  "ahead",
  "proceed",
  "resume",
  "carry",
  "keep",
  "going",
  "yes",
  "yep",
  "yeah",
  "y",
  "ok",
  "okay",
  "sure",
  "please",
  "pls",
  "do",
  "it",
  "that",
  "this",
  "thanks",
  "thank",
  "thx",
  "you",
  "great",
  "perfect",
  "nice",
  "cool",
  "next",
  "step",
  "again",
  "lgtm",
  "sounds",
  "good",
  "fine",
  "and",
  "the",
  "with",
  "now"
]);
function isBareFollowUp(prompt) {
  const words = (prompt ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return words.length > 0 && words.every((word) => CONTINUATION_WORDS.has(word));
}
function nonTaskPromptReason(text) {
  if (typeof text !== "string" || !text) return null;
  const own = stripQuotedText(text);
  const head = stripHostBlocks(own).trimStart();
  if (head.startsWith("relay-inplace plugin sent a message") || /^relay:[ 	]*[0-9a-f]{6,}/i.test(head)) return "relay-continuation";
  if (head.startsWith("This session is being continued from a previous conversation")) return "compaction-summary";
  if (head.startsWith("[Request interrupted by user")) return "interrupt";
  if (/^<agent-message[\s>]/.test(own.trimStart()) || head.startsWith("Another Claude session sent a message") || head.startsWith("[Subagent hand-back]")) return "subagent-hand-back";
  return null;
}
var MIN_CONTENT_TOKENS = 2;
var BRACKET_PAIRS = { "(": ")", "[": "]", "{": "}" };
var CLOSING_BRACKETS = { ")": "(", "]": "[", "}": "{" };
function balanced(text, from, to, open, close) {
  let depth = 0;
  for (let i = from; i < to; i++) {
    if (text[i] === open) depth++;
    else if (text[i] === close && --depth < 0) return false;
  }
  return depth === 0;
}
var MAX_PATH_TOKEN_CHARS = 1024;
var MAX_UNWRAPS = 8;
function trimPathToken(raw) {
  const counts = { "(": 0, ")": 0, "[": 0, "]": 0, "{": 0, "}": 0 };
  for (let i = 0; i < raw.length; i++) if (raw[i] in counts) counts[raw[i]]++;
  const n = (ch) => counts[ch];
  const dropAt = (i) => {
    if (raw[i] in counts) counts[raw[i]]--;
  };
  let a = 0;
  let b = raw.length;
  let unwraps = 0;
  for (let before = -1; a < b && before !== b - a; ) {
    before = b - a;
    const lastOpen = raw[b - 1];
    if (BRACKET_PAIRS[lastOpen] && n(lastOpen) > n(BRACKET_PAIRS[lastOpen])) dropAt(--b);
    if (a >= b) break;
    const head = raw[a];
    const close = BRACKET_PAIRS[head];
    const headOpen = CLOSING_BRACKETS[head];
    if ("`'\"<\u2018\u201C".includes(head)) dropAt(a++);
    else if (close && unwraps < MAX_UNWRAPS && b - a >= 2 && raw[b - 1] === close && n(head) === n(close) && balanced(raw, a + 1, b - 1, head, close)) {
      unwraps++;
      dropAt(a++);
      dropAt(--b);
    } else if (close && n(head) > n(close)) dropAt(a++);
    else if (headOpen && n(head) > n(headOpen)) dropAt(a++);
    if (a >= b) break;
    const tail = raw[b - 1];
    const open = CLOSING_BRACKETS[tail];
    if ("`'\">,.;:!?\u2019\u201D".includes(tail)) dropAt(--b);
    else if (open && n(open) < n(tail)) dropAt(--b);
    if (b - a >= 2 && "sS".includes(raw[b - 1]) && "'\u2019".includes(raw[b - 2])) b -= 2;
  }
  return raw.slice(a, b);
}
var MIN_DISTINCT_TERMS = 2;
var MIN_TERMS_ELSEWHERE = 4;
var MIN_DF_CAP = 3;
var DF_CAP_RATIO = 0.05;
var DEFAULT_K = 3;
var LIVE_FINDING_TRIAGE = /* @__PURE__ */ new Set(["open", "accepted-risk", "scheduled"]);
function liveSelectionRecords(all) {
  return {
    decisions: all.decisions.filter((d) => d.status !== "rejected" && d.status !== "superseded" && !d.superseded_by && d.valid_to == null),
    bugs: [...all.bugs],
    constraints: all.constraints.filter((c) => c.status !== "retired" && c.valid_to == null),
    findings: all.findings.filter((f) => LIVE_FINDING_TRIAGE.has(f.triage))
  };
}
function promptPaths(prompt, root) {
  const out = /* @__PURE__ */ new Set();
  const rootPrefix = root ? `${root.replace(/\\/g, "/").replace(/\/+$/, "")}/` : null;
  const links = prompt.replace(/\[(?:[^[\]\n]|\[[^[\]\n]{0,256}\]){0,256}\]\(((?:[^()\s]|\([^()\s]{0,256}\)){1,1024})\)/g, " $1 ");
  for (const raw of links.split(/\s+/)) {
    if (raw.length > MAX_PATH_TOKEN_CHARS) continue;
    let token = trimPathToken(raw).replace(/\\/g, "/").replace(/:\d+(?:[:-]\d+)?$/, "");
    if (!token || /^[a-z][a-z0-9+.-]*:\/\//i.test(token)) continue;
    if (!token.includes("/") && !/\.[a-z0-9]{1,8}$/i.test(token)) continue;
    if (rootPrefix) {
      const foldCase = process.platform === "win32" || /^[a-z]:\//i.test(token);
      if (foldCase ? token.toLowerCase().startsWith(rootPrefix.toLowerCase()) : token.startsWith(rootPrefix)) token = token.slice(rootPrefix.length);
    }
    token = token.replace(/^(?:\.\/)+/, "");
    if (!token || token.startsWith("/") || /^[a-z]:/i.test(token) || token.split("/").includes("..")) continue;
    out.add(token);
  }
  return [...out];
}
var ID_PREFIX = "id:";
var MIN_IDENTIFIER_CHARS = 5;
var IDENTIFIER_WEIGHT = 2;
var CAMEL_IDENTIFIER = /(?<![A-Za-z0-9])[A-Za-z0-9]*(?:[a-z][A-Z]|[A-Z]{2,}[a-z])[A-Za-z0-9]*/g;
var SEPARATED_IDENTIFIER = /(?<![A-Za-z0-9])[A-Za-z][A-Za-z0-9]*(?:[_.\-][A-Za-z0-9]+)+/g;
var isCompound = (word) => /[a-z][A-Z]|[A-Z]{2,}[a-z]|_/.test(word);
var camelParts = (word) => word.split(/(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/).length;
function scanIdentifiers(text) {
  const out = /* @__PURE__ */ new Map();
  const add = (raw, strong) => {
    const id = raw.replace(/[_.\-]/g, "").toLowerCase();
    if (id.length >= MIN_IDENTIFIER_CHARS) out.set(ID_PREFIX + id, (out.get(ID_PREFIX + id) ?? false) || strong);
  };
  for (const m of text.match(CAMEL_IDENTIFIER) ?? []) add(m, camelParts(m) >= 3);
  for (const m of text.match(SEPARATED_IDENTIFIER) ?? []) {
    if (/^v?\d+(?:\.\d+)+/i.test(m)) continue;
    if (m.includes(".")) {
      const last = m.slice(m.lastIndexOf(".") + 1);
      if (/^[a-z0-9]{1,8}$/.test(last)) continue;
      add(m, true);
      if (isCompound(last)) add(last, true);
    } else if (m.includes("_")) {
      const parts = m.split(/[_\-]/);
      if (m.replace(/[_\-]/g, "").length >= 6 && parts.some((part) => part.length >= 3)) add(m, true);
    } else if (/(?<!^|-)[A-Z0-9]/.test(m)) {
      add(m, false);
    }
  }
  return out;
}
function identifierTokens(text) {
  return new Set(scanIdentifiers(text).keys());
}
function camelCompoundGroups(text) {
  const groups = /* @__PURE__ */ new Map();
  const compounds = text.match(CAMEL_IDENTIFIER) ?? [];
  if (!compounds.length) return groups;
  const standalone = lexicalTokens(text.replace(CAMEL_IDENTIFIER, " "));
  for (const m of compounds) {
    const key = ID_PREFIX + m.toLowerCase();
    for (const word of lexicalTokens(m)) {
      if (standalone.has(word)) continue;
      const keys = groups.get(word) ?? [];
      if (!keys.includes(key)) keys.push(key);
      groups.set(word, keys.sort());
    }
  }
  return groups;
}
var FRAME_LINE = /^\s*at\s+\S+.*(?::\d+:\d+\)?|\(<anonymous>\)|\(node:[^)]*\))\s*$/;
function promptWordText(prompt) {
  const lines = prompt.split(/\r?\n/);
  const trace = lines.filter((line) => FRAME_LINE.test(line)).length >= 2;
  return (trace ? lines.filter((line) => !FRAME_LINE.test(line)) : lines).join("\n").replace(/\(node:\d+\)/g, " ");
}
var FAILURE_LINE = /^\s*(?:(?:Uncaught |Caused by: |Exception in thread .*? )?[\w.$:]*(?:Error|Exception)(?: \[\w+\])?:\s|Traceback \(most recent call last\)|panic: |thread '.*' panicked at)/m;
var TWO_LETTER_WORDS = /* @__PURE__ */ new Set([
  "am",
  "an",
  "as",
  "at",
  "be",
  "by",
  "do",
  "go",
  "he",
  "if",
  "in",
  "is",
  "it",
  "me",
  "my",
  "no",
  "of",
  "ok",
  "on",
  "or",
  "so",
  "to",
  "up",
  "us",
  "we"
]);
var TWO_CAPITALS = /(?<![\p{L}\p{N}_])[A-Z]{2}(?![\p{L}\p{N}_])/gu;
function acronymTokens(text) {
  return (text.match(TWO_CAPITALS) ?? []).map((m) => m.toLowerCase()).filter((m) => !TWO_LETTER_WORDS.has(m));
}
var SELECTION_TOOL_TERMS = lexicalTokens("hunch hunches");
var SELECTION_VOCAB_TERMS = (() => {
  const terms = lexicalTokens("decision decisions constraint constraints findings invariant invariants");
  for (const verb of lexicalTokens("find finds finding")) terms.delete(verb);
  return terms;
})();
var META_DOMAIN_MIN_RECORDS = 3;
var META_DOMAIN_RATIO = 0.05;
var termTokens = (text) => /* @__PURE__ */ new Set([...lexicalTokens(text), ...identifierTokens(text), ...acronymTokens(text)]);
var recordWords = /* @__PURE__ */ new Map();
var MAX_KEPT_RECORDS = 5e3;
var optionName = (alternative) => alternative.split(/:\s|\s[-\u2013\u2014]\s|\s\(|\bbecause\b/)[0].trim();
var withoutShortName = (alternative) => {
  const name = optionName(alternative);
  return name.split(/\s+/).length > 2 ? alternative : alternative.slice(name.length);
};
var BRINGS_IN = /(?:^|[^\p{L}\p{N}])(?:to|with|in|into|on|onto|via|through|use|using|try|adopt|add|introduce|choose|pick|install)\s+(?:(?:a|an|the|this|our)\s*)?:?\s*$/iu;
var TAKES_OUT = /(?:^|[^\p{L}\p{N}])(?:remove|removing|drop|dropping|delete|deleting|replace|replacing|from|instead of|rid of|than|without)\s+(?:(?:a|an|the|this|our)\s+)?$/iu;
var HEBREW_PREFIX = "[\u05D5\u05D1\u05D4\u05DC\u05DE\u05DB\u05E9]?";
var PROPOSAL_CHARS = 4e3;
function proposedOption(prompt, alternatives, subject) {
  const lower = prompt.toLowerCase();
  for (const alternative of prompt ? alternatives : []) {
    const name = optionName(alternative);
    const words = name.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    if (!words.length || words.join("").length < 3 || words.length > 8 || !lower.includes(words[0])) continue;
    const at = new RegExp(`(?<![\\p{L}\\p{N}])${/^[א-ת]/.test(words[0]) ? HEBREW_PREFIX : ""}${words.join("[^\\p{L}\\p{N}]{0,3}")}(?:s|es)?(?![\\p{L}\\p{N}])`, "iu");
    const found = at.exec(prompt);
    if (!found) continue;
    const before = prompt.slice(0, found.index).replace(/["'`\u201c\u2018]+$/, "");
    if (TAKES_OUT.test(before.slice(-40))) continue;
    const own = lexicalTokens(name);
    if (own.size > 1 || words.length === 1 && BRINGS_IN.test(before.slice(-40))) return true;
    if ([...lexicalTokens(prompt)].some((term) => !own.has(term) && subject.has(term))) return true;
  }
  return false;
}
var EVERYDAY_WORDS = lexicalTokens("get set has make create update add delete remove list item name type value file data user id test index util utils helper main app config common base core shared service server client api page view model store state handler manager error result text string number read write load save run start stop open close check show send find build parse format init new old all one default options input output key code function module class component route request response query task job event log message content line path url code src lib first last next time");
var MAX_FILES_OF_A_HELPER_RULE = 3;
function helperSubject(c) {
  if (!c.scope.length || c.scope.length > MAX_FILES_OF_A_HELPER_RULE || c.scope.some((s) => /[*?{]/.test(s) || !/\.\w+$/.test(s))) return /* @__PURE__ */ new Set();
  const stated = lexicalTokens(`${c.statement} ${c.english ?? ""}`);
  const named = [...c.scope.map((s) => s.replace(/^.*\//, "").replace(/\..*$/, "")), ...c.statement.match(CAMEL_IDENTIFIER) ?? [], ...c.statement.match(/\b[a-z]+(?:_[a-z0-9]+)+\b/g) ?? []];
  return new Set([...lexicalTokens(named.join(" "))].filter((word) => stated.has(word) && !EVERYDAY_WORDS.has(word)));
}
var ORDER = String.raw`(?:^|[.!?;:,\n]\s*|\b(?:and|then)\s+)(?:(?:please|now|ok|okay|so|just|can you|could you|let'?s|go ahead and|we can|you can|i want to|i want you to|i need you to|time to|ready to)[ ,]+)*`;
var NOT_A_THING = String.raw`(?!\s+(?:the\s+|a\s+|our\s+)?(?:\w+\s+)?(?:script|button|workflow|job|step|page|config|configuration|action|hook|key|log|logs|command|pipeline|lock|memory|mutex|resource|resources|handle|event|events|notes)\b)`;
var OPERATIONS = [
  [new RegExp(`${ORDER}(?:re-?)?(?:deploy|ship|promote|roll\\s?out)\\b${NOT_A_THING}`, "i"), /\b(?:re-?)?(?:deploy\w*|roll-?\s?outs?|go(?:es|ing)? live)\b|\bto prod(?:uction)?\b/i],
  [new RegExp(`${ORDER}(?:release|publish|tag)\\b${NOT_A_THING}`, "i"), /\b(?:releas(?:e|es|ed|ing)|publish\w*)\b/i],
  [new RegExp(`${ORDER}roll\\s?back\\b`, "i"), /\broll(?:s|ed|ing)?[- ]?back\w*\b|\bdeploy\w*\b/i],
  [new RegExp(`${ORDER}(?:migrate|run (?:the |all )?(?:\\w+ )?migrations?)\\b`, "i"), /\bmigrat\w+\b/i]
];
var ENVIRONMENTS = [/\b(?:prod|production|live)\b/i, /\bstag(?:e|ing)\b/i];
var IN_EVERY_FOLDER = /^(?:index|main|mod|lib|init|__init__|app|page|layout|route|types?|utils?|helpers?|config|constants|styles?|test|readme|package|values|variables|outputs|dockerfile|makefile)\./i;
function recordedPaths(named, records, exists) {
  let files = null;
  const out = /* @__PURE__ */ new Set();
  for (const p of named) {
    if (exists ? exists(p) : p.includes("/")) {
      out.add(p);
      continue;
    }
    if (!exists || IN_EVERY_FOLDER.test(p)) continue;
    files ??= new Set([...records.constraints.map((c) => c.scope), ...records.decisions.map((d) => d.related_files), ...records.bugs.map((b) => b.affected_files), ...records.findings.map((f) => f.affected_files)].flat());
    const same = [...files].filter((f) => f.endsWith(`/${p}`) && exists(f));
    if (same.length === 1) out.add(same[0]);
  }
  return [...out];
}
function selectForTask(records, promptText, opts = {}) {
  const k = Math.max(0, opts.k ?? DEFAULT_K);
  const promptIdentifiers = promptWordText(promptText ?? "");
  let taskTerms = termTokens(promptIdentifiers);
  const paths = recordedPaths(promptPaths(promptText ?? "", opts.root), records, opts.pathExists);
  if (!taskTerms.size && !paths.length) return { qualifying: [], top: [] };
  const base = PROFILE_BASE_SCORE.builder;
  const said = stripHostBlocks(promptText ?? "").replace(/```[\s\S]*?(?:```|$)/g, " ").trim();
  const own = said.length <= PROPOSAL_CHARS ? said : "";
  const candidates = [];
  const orders = OPERATIONS.filter(([order]) => order.test(own)).map(([, about]) => about);
  const answersOrder = (text) => {
    if (!orders.some((about) => about.test(text))) return 0;
    const named = ENVIRONMENTS.filter((e) => e.test(own)), here = ENVIRONMENTS.filter((e) => e.test(text));
    return !named.length || !here.length ? 2 : here.some((e) => named.includes(e)) ? 3 : 0;
  };
  const used = /* @__PURE__ */ new Map();
  const consider = (id, kind, title, text, anchors, priority, listable) => {
    const words = text.join(" "), tokens = recordWords.get(words) ?? termTokens(words);
    used.set(words, tokens);
    candidates.push({ id, kind, title, tokens, anchors, priority, listable });
  };
  for (const c of records.constraints) {
    consider(
      c.id,
      "constraint",
      c.statement,
      [c.statement, c.rationale, c.english ?? ""],
      c.scope,
      paths.reduce((best2, path) => Math.max(best2, constraintScore(c, "builder", path)), constraintScore(c, "builder", "")),
      c.severity !== "blocking"
    );
    if (orders.length) candidates[candidates.length - 1].order = answersOrder(c.statement);
    if (!paths.length) candidates[candidates.length - 1].subject = helperSubject(c);
  }
  for (const d of records.decisions) {
    consider(
      d.id,
      "decision",
      d.title,
      [bareTitle(d.title), d.context, d.decision, ...d.alternatives_rejected.map(withoutShortName), d.english ?? ""],
      d.related_files,
      base.decisions + (d.status === "accepted" ? 20 : 0) + (d.provenance.confidence ?? 0),
      true
    );
    const last = candidates[candidates.length - 1];
    last.proposed = proposedOption(own, d.alternatives_rejected, last.tokens);
    if (orders.length) last.order = answersOrder(`${bareTitle(d.title)} ${d.decision}`);
  }
  for (const b of records.bugs) {
    consider(
      b.id,
      "bug",
      b.title,
      [b.title, b.symptom, b.root_cause],
      b.affected_files,
      base.bugs + SEVERITY[b.severity] * 10 + (b.status === "open" || b.status === "regressed" ? 10 : 0),
      true
    );
  }
  for (const f of records.findings) {
    consider(f.id, "finding", f.title, [f.title, f.observation], f.affected_files, base.findings + SEVERITY[f.severity] * 10, true);
  }
  const namesTool = [...taskTerms].some((term) => SELECTION_TOOL_TERMS.has(term));
  const isMeta = (term) => SELECTION_TOOL_TERMS.has(term) || namesTool && SELECTION_VOCAB_TERMS.has(term);
  if (namesTool) {
    const vocabDf = /* @__PURE__ */ new Map();
    for (const c of candidates) {
      for (const term of termTokens([c.title, ...c.anchors].join(" "))) vocabDf.set(term, (vocabDf.get(term) ?? 0) + 1);
    }
    const domainMin = Math.max(META_DOMAIN_MIN_RECORDS, Math.ceil(META_DOMAIN_RATIO * candidates.length));
    taskTerms = new Set([...taskTerms].filter((term) => !isMeta(term) || (vocabDf.get(term) ?? 0) >= domainMin));
    if (!taskTerms.size && !paths.length) return { qualifying: [], top: [] };
  }
  const dfCap = Math.max(MIN_DF_CAP, Math.ceil(DF_CAP_RATIO * candidates.length));
  const df = /* @__PURE__ */ new Map();
  if (used.size <= MAX_KEPT_RECORDS) recordWords = used;
  for (const c of candidates) for (const term of c.tokens) df.set(term, (df.get(term) ?? 0) + 1);
  const wordGroups = /* @__PURE__ */ new Map();
  for (const [word, keys] of camelCompoundGroups(promptIdentifiers)) {
    const common = keys.filter((key) => (df.get(key) ?? 0) > MIN_DF_CAP);
    if (common.length) wordGroups.set(word, common);
  }
  const spoken = termTokens((promptText ?? "").replace(/\bup[- ]to[- ]date\b/gi, " "));
  const shortPrompt = lexicalTokens(stripQuotedText(stripHostBlocks(promptText ?? ""))).size < MIN_CONTENT_TOKENS;
  const strongIds = new Set([...scanIdentifiers(promptIdentifiers)].filter(([, strong]) => strong).map(([term]) => term));
  const rareTerms = /* @__PURE__ */ new Map();
  for (const term of taskTerms) {
    const n = df.get(term) ?? 0;
    if (n > dfCap) continue;
    const idf = Math.round(Math.log(1 + candidates.length / Math.max(1, n)) * 1e3);
    const strong = strongIds.has(term) && n <= MIN_DF_CAP;
    if (term.startsWith(ID_PREFIX) && !strong) continue;
    rareTerms.set(term, { weight: strong ? idf * IDENTIFIER_WEIGHT : idf, strong });
  }
  const namesItsFiles = paths.length > 0 && !FAILURE_LINE.test(promptText ?? "");
  const scored = [];
  for (const { tokens, anchors, proposed, order, subject, ...rest } of candidates) {
    const words = /* @__PURE__ */ new Set();
    let identifiers = 0;
    let termScore = 0;
    for (const [term, { weight, strong }] of rareTerms) {
      if (!tokens.has(term)) continue;
      if (strong) identifiers++;
      else words.add(wordGroups.get(term)?.find((key) => tokens.has(key)) ?? term);
      termScore += weight;
    }
    const pathHits = paths.filter((p) => anchors.some((anchor) => pathMatchesGlob(p, anchor))).length;
    const needed = namesItsFiles && !pathHits && anchors.length && rest.kind !== "constraint" ? MIN_TERMS_ELSEWHERE : MIN_DISTINCT_TERMS;
    const termsQualify = shortPrompt ? identifiers > 0 : words.size + IDENTIFIER_WEIGHT * identifiers >= needed;
    if (proposed) termScore += Math.round(Math.log(1 + candidates.length) * 1e3) * IDENTIFIER_WEIGHT;
    if (order) termScore += Math.round(Math.log(1 + candidates.length) * 1e3) * order;
    const onSubject = shortPrompt || !subject ? [] : [...words].filter((word) => spoken.has(word) && subject.has(word) && (df.get(word) ?? 0) < MIN_DF_CAP);
    for (const word of onSubject) termScore += rareTerms.get(word)?.weight ?? 0;
    if (pathHits > 0 || termsQualify || proposed || order || onSubject.length) scored.push({ ...rest, pathHits, termScore, listable: rest.listable || !!order });
  }
  scored.sort((a, b) => b.pathHits - a.pathHits || b.termScore - a.termScore || b.priority - a.priority || a.id.localeCompare(b.id));
  const best = Math.max(0, ...scored.filter((s) => s.listable).map((s) => s.termScore));
  return {
    qualifying: scored.map((s) => s.id),
    top: scored.filter((s) => s.listable && (s.pathHits > 0 || s.termScore * 2 >= best)).slice(0, k).map(({ id, kind, title }) => ({ id, kind, title }))
  };
}

export {
  effectiveForbids,
  deriveForbids,
  WANTS_BLOCKING,
  stripHostBlocks,
  stripQuotedText,
  looksLikeCorrection,
  CORRECTION_NUDGE,
  CORRECTION_WATCH,
  VOUCHED_CORRECTION_RATIONALE,
  TESTIMONY_CORRECTION_RATIONALE,
  buildCorrectionConstraint,
  sameRule,
  saidAgain,
  isFilterableSelectionId,
  isBareFollowUp,
  nonTaskPromptReason,
  MIN_DF_CAP,
  DF_CAP_RATIO,
  liveSelectionRecords,
  promptPaths,
  identifierTokens,
  selectForTask
};
