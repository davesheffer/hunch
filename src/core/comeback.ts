/** Does a change bring back an approach the team rejected? One answer for the edit hook, the
 *  shell hook, `hunch veto`, `hunch check`, the PR comment and the merge verdict.
 *
 *  Compared are the file before and the file after, so what was there already, what only moved to
 *  another file, and what a change takes out never count. */
import type { Decision, RejectedTripwire } from "./types.js";
import { ChangeContent, type FileChange } from "./changeContent.js";
import { factsIn, imageFact, isSource, mayHoldFacts, readable as isReadable, saysNothing, type Fact } from "./codeFacts.js";
import { aboutIt, allowedIn, chosenNames, draftGate, factMatches, inScope, otherUse, parseSpec, passing, reach, tripwiresOf, type Spec } from "./tripwires.js";
import { isHumanConfirmed } from "./strictgate.js";
import { isTestFile } from "./testFiles.js";

type Judged = Pick<Decision, "title" | "decision" | "alternatives_rejected" | "related_files" | "rejected_tripwires">;
export interface Comeback {
  tripwire: RejectedTripwire;
  tier: "dep" | "symbol" | "pattern";
  /** What was found, and the files it was found in. */
  evidence: string[];
  files: string[];
}
export interface Gained { file: string; facts: Fact[] }

const keyOf = (f: Fact): string => `${f.kind} ${f.name} ${f.qual ?? ""}`;
const cache = new WeakMap<ChangeContent, Gained[]>();

/** What the files of a change bring in that they didn't before. For source code this is read from
 *  the changed lines alone and `sure` still has to look: parsing whole files is slow, and nearly
 *  no change brings in something a decision named. */
export function gainedFacts(content: ChangeContent, files: Iterable<string>): Gained[] {
  const known = cache.get(content);
  if (known) return known;
  const readable = [...files].map((f) => content.changes.get(f)).filter((c): c is FileChange => !!c && isReadable(c.file) && !c.hidden);
  const gaining = readable.filter((c) => c.copied || mayHoldFacts(c.file, c.added));
  const texts = readTexts(content, gaining.filter((c) => !isSource(c.file)));
  let out = gaining.map((c) => ({ file: c.file, facts: minus(side(c, texts, "after"), c.copied ? [] : side(c, texts, "before")) })).filter((g) => g.facts.length);
  // A name that left one file and turned up in another moved.
  const losing = out.length ? readable.filter((c) => !c.copied && mayHoldFacts(c.from ?? c.file, c.removed)) : [];
  if (losing.length) {
    const old = readTexts(content, losing.filter((c) => !isSource(c.file)));
    const lost = new Map<string, number>();
    for (const c of losing) for (const f of minus(side(c, old, "before"), side(c, old, "after"))) if (f.kind !== "file") lost.set(keyOf(f), (lost.get(keyOf(f)) ?? 0) + 1);
    out = out.map((g) => ({ file: g.file, facts: g.facts.filter((f) => { const n = lost.get(keyOf(f)) ?? 0; if (n) lost.set(keyOf(f), n - 1); return !n; }) })).filter((g) => g.facts.length);
  }
  cache.set(content, out);
  return out;
}

const whole = new WeakMap<ChangeContent, Map<string, Set<string> | null>>();
/** Is this really new in the file: no comment, no sample in a text, not there already? */
function sure(content: ChangeContent, file: string, f: Fact): boolean {
  const c = content.changes.get(file);
  if (f.kind === "file") return content.texts?.before([file]).get(file) === "";
  if (!c || !content.texts || !isSource(file)) return true;
  let seen = whole.get(content);
  if (!seen) whole.set(content, (seen = new Map()));
  let news = seen.get(file);
  if (news === undefined) {
    const texts = readTexts(content, [c])!;
    const both = typeof texts.before.get(c.from ?? c.file) === "string" && typeof texts.after.get(c.file) === "string";
    seen.set(file, (news = both ? new Set(minus(side(c, texts, "after"), c.copied ? [] : side(c, texts, "before")).map(keyOf)) : null));
  }
  return !news || news.has(keyOf(f));
}

interface Texts { before: Map<string, string | null>; after: Map<string, string | null> }
function readTexts(content: ChangeContent, changes: readonly FileChange[]): Texts | null {
  if (!content.texts) return null;
  return { before: content.texts.before(changes.map((c) => c.from ?? c.file)), after: content.texts.after(changes.map((c) => c.file)) };
}
/** The facts of one side: from the whole file when both sides can be read, else from its changed lines. */
function side(c: FileChange, texts: Texts | null, which: "before" | "after"): Fact[] {
  const was = texts?.before.get(c.from ?? c.file), now = texts?.after.get(c.file);
  if (typeof was === "string" && typeof now === "string") {
    if (which === "after") return now ? factsIn(c.file, now) : [];
    const old = c.from ?? c.file;
    return was ? [...factsIn(old, was), { kind: "file", name: c.file.toLowerCase() }] : [];
  }
  const facts = factsIn(c.file, (which === "after" ? c.added : c.removed).join("\n"), true);
  return which === "after" && !c.from && !c.removed.length ? [...facts, { kind: "file", name: c.file.toLowerCase() }] : facts;
}
/** One use more or less of the same thing in a file is no news. A new image tag is a new tag. */
function minus(a: readonly Fact[], b: readonly Fact[]): Fact[] {
  const had = new Set(b.map(keyOf)), seen = new Set<string>();
  return a.filter((f) => { const k = keyOf(f); if (had.has(k) || seen.has(k)) return false; seen.add(k); return true; });
}

const matches = new WeakMap<readonly Gained[], Map<Spec, Fact[]>>();
/** The facts of a change a name matches, worked out once however many decisions use the name. */
function matching(spec: Spec, gained: readonly Gained[]): Fact[] {
  let known = matches.get(gained);
  if (!known) matches.set(gained, (known = new Map()));
  let hit = known.get(spec);
  if (!hit) known.set(spec, (hit = gained.flatMap((g) => g.facts.filter((f) => factMatches(spec, f)))));
  return hit;
}

/** The rejected options of one decision this change brings back. */
export function comebacks(d: Judged, content: ChangeContent, files: readonly string[], gained: readonly Gained[] = gainedFacts(content, files), gate = draftGate(gained.flatMap((g) => g.facts), files)): Comeback[] {
  const out: Comeback[] = [];
  let chosen: ((f: Fact, exact?: boolean) => boolean) | null = null, tagged: ((s: Spec) => boolean) | null = null;
  for (const tripwire of tripwiresOf(d, gate)) {
    const signed = isHumanConfirmed(tripwire.provenance.source);
    // The use may be in another file of the same change: the client here, the session store there.
    const elsewhere = (f: string): boolean => !signed && otherUse(tripwire, `${f} ${content.texts?.after([f]).get(f) ?? ""} ${[...content.changes].map(([file, c]) => `${file} ${c.added.join("\n")}`).join("\n")}`);
    const said = tripwire.alternative.toLowerCase();
    const fine = signed ? [] : allowedIn(d, tripwire.alternative);
    const excusedIn = (f: string, evidence: string[]): boolean => fine.some((x) => f.startsWith(`${x}/`) || f === x) || passing(tripwire.alternative, evidence, f, content.texts?.after([f]).get(f) ?? content.changes.get(f)?.added.join("\n") ?? "");
    const specs = tripwire.forbids.deps.map(parseSpec).filter((s): s is Spec => !!s);
    if (specs.length && gained.length) {
      const hits = new Set(specs.flatMap((s) => matching(s, gained)));
      const found = !hits.size ? [] : gained.map((g) => ({ file: g.file, facts: g.facts.filter((f) => hits.has(f) && (signed || specs.some((s) => (/[/\\:.]/.test(s.name) || (s.name.includes("-") && said.includes(s.name))) && !s.name.includes("*") && factMatches(s, f) && !(chosen ??= chosenFact(d))(f, true)) || specs.some((s) => s.kind === "image" && s.qual && factMatches(s, f) && !(tagged ??= chosenTag(d))(s)) || !(chosen ??= chosenFact(d))(f)) && sure(content, g.file, f)) }))
        .map((g) => ({ file: g.file, facts: g.facts.length ? usedBefore(specs, content, g) : [] })).filter((g) => g.facts.length && !elsewhere(g.file) && (signed || !excusedIn(g.file, g.facts.map(factWords))));
      if (found.length) {
        out.push({ tripwire, tier: "dep", evidence: [...new Set(found.flatMap((g) => g.facts.map(factWords)))].slice(0, 4), files: found.map((g) => g.file) });
        continue;
      }
    }
    // Identifiers, line patterns and the older form of a package: in the decision's own area only.
    const older = tripwire.forbids.deps.filter((n) => !parseSpec(n));
    const forbids = { deps: older, symbols: tripwire.forbids.symbols, patterns: tripwire.forbids.patterns };
    if (!older.length && !forbids.symbols.length && !forbids.patterns.length) continue;
    // Tools demand their own way of writing in their config files and stories.
    const shaped = (f: string): boolean => !signed && (/\.(?:config|stories)\.\w+$|\.d\.ts$/.test(f) || (HOLDS_DATA.test(f) && !tripwire.scope.some((g) => /json/i.test(g))));
    const scope = reach(d, tripwire);
    const testsToo = tripwire.scope.some((g) => /test|spec/i.test(g)) || /\btests?\b/i.test(tripwire.alternative);
    const here = files.filter((f) => inScope({ ...tripwire, scope }, f) && !saysNothing(f) && !shaped(f) && (testsToo || older.length || !isTestFile(f)));
    if (!here.length) continue;
    let { broken } = content.judge(forbids, scope, here, true, signed ? undefined : takesAway);
    // A draft stays quiet about a file that was written this way already.
    if (!signed) broken = broken.filter((b) => {
      const from = content.changes.get(b.file)?.from ?? b.file, was = content.texts?.before([from]).get(from);
      return !was || !contentOf([{ file: b.file, before: null, after: was }]).judge(forbids, [], [b.file], true).broken.length;
    });
    if (!signed && broken.length) {
      broken = broken.filter((b) => !excusedIn(b.file, b.match.evidence) && !elsewhere(b.file) && aboutIt(d, tripwire, `${b.file} ${content.texts?.after([b.file]).get(b.file) ?? content.changes.get(b.file)?.added.join("\n") ?? ""}`));
    }
    if (broken.length) out.push({ tripwire, tier: broken[0]!.match.tier, evidence: [...new Set(broken.flatMap((b) => b.match.evidence))].slice(0, 4), files: broken.map((b) => b.file) });
  }
  return out;
}

/** Records and translations: "French toast" on a menu is no toast. Settings are JSON too. */
const HOLDS_DATA = /(?:^|\/)(?!(?:package|composer|tsconfig[\w.-]*|jsconfig|deno|app|settings|appsettings[\w.-]*|[\w.-]*(?:config|rc))\.jsonc?$)[^/]+\.json$/i;

/** A line that takes the rejected thing out, or only tells about it: `localStorage.removeItem(…)`,
 *  `drop column deleted_at`, `echo "don't run kubectl apply yourself"`. */
const takesAway = (line: string): boolean => !RUNS_IT.test(line) && !/\brm\b[^&;|]*(?:&&|;|\|\|)\s*(?!rm\b)\w/.test(line) && (/\.(?:remove|delete|clear|unset)(?:Item|Key|Cookie)?\(|\bdrop\s+(?:column|table|index|constraint|view|trigger|function|schema|extension)\b|^\s*delete\s+from\b|\b(?:uninstall|unregister|unsubscribe)\b|\b(?:rm|del|unset|remove|purge|prune)\s+-?\S|\bsystemctl\s+(?:--\S+\s+)*(?:disable|stop|mask)\b/i.test(line)
  || /^[\s@-]*(?:echo|printf|write-host|puts|print|console\.(?:log|warn|info|error)|logger?\.\w+)\b[\s(]*(["'`])(?:(?!\1).)*\1[\s);]*$/i.test(line));
/** `os.system("rm -rf …")` takes out files, not itself. */
const RUNS_IT = /\b(?:system|popen|exec\w*|spawn\w*|run|call|check_\w+|Command|sh|shell)\s*\(/i;

const had = new WeakMap<ChangeContent, Map<string, Fact[]>>();
/** Without what the file used before in the same way: one more import of the same package, a
 *  related package or a newer image tag beside it bring nothing back. A rejected tag is judged
 *  by itself. */
function usedBefore(specs: readonly Spec[], content: ChangeContent, { file, facts }: Gained): Fact[] {
  const c = content.changes.get(file);
  if (!c || c.copied) return facts;
  let seen = had.get(content);
  if (!seen) had.set(content, (seen = new Map()));
  let old = seen.get(file);
  if (!old) seen.set(file, (old = side(c, readTexts(content, [c]), "before").filter((f) => f.kind !== "file")));
  const ways = new Set(old.filter((f) => specs.some((s) => !s.qual && factMatches(s, f))).map((f) => f.kind));
  return ways.size ? facts.filter((f) => !ways.has(f.kind)) : facts;
}

/** Is this what the decision chose? Then naming it in the rejected option forbids nothing.
 *  `exact`: only that very name. A decision for Doctrine's DBAL that names `doctrine/orm` as
 *  rejected means it, though both are Doctrine's. */
function chosenFact(d: Judged): (f: Fact, exact?: boolean) => boolean {
  const { entries, words } = chosenNames(d);
  // "NATS as our message broker" chose NATS, not every broker there is.
  const specs = [...entries].filter((e) => e.names.length).flatMap((e) => [...e.names.filter((n) => !n.includes(" ")).map((n) => `pkg:${n}`), ...e.also]).filter((s) => !/^\w+:\*$/.test(s)).map((s) => parseSpec(s) ?? parseSpec(`pkg:${s}`)!);
  return (f, exact) => {
    const name = f.name.toLowerCase();
    if (words.has(name) || exact) return words.has(name);
    return words.has(name.split(/[/\\]/).slice(0, name.startsWith("@") ? 2 : 1).join("/")) || specs.some((s) => factMatches(s, f, f.kind !== "cmd" && f.kind !== "setting" && f.kind !== "file"));
  };
}

/** Does what was chosen have this tag itself? "Use python:3.12-slim" chose Python, and turned down `python:3.12-alpine` all the same. */
function chosenTag(d: Judged): (s: Spec) => boolean {
  const { words } = chosenNames(d), images = [...words].filter((w) => w.includes(":")).map(imageFact).filter((f): f is Fact => !!f?.qual);
  return (s) => words.has(s.qual!.replace(/\*/g, "")) || images.some((f) => factMatches(s, f));
}

/** Who turned it down and when, in words. */
export function decidedBy(d: Pick<Decision, "provenance"> & { date?: string; valid_from?: string }): string {
  const tiers = d.provenance.source.split("+");
  const day = /^\d{4}-\d\d-\d\d/.exec(d.valid_from ?? d.date ?? "")?.[0];
  const who = isHumanConfirmed(d.provenance.source) ? "confirmed by a person" : tiers.includes("agent_recorded") ? "written down by an assistant, not confirmed by a person"
    : d.provenance.source.startsWith("imported") ? "from a decision document in this repository" : "read from a commit, not confirmed by a person";
  return `${who}${day && !day.startsWith("1970") ? `, ${day}` : ""}`;
}

const one = (s: string, n: number): string => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
/** One line that makes sense to someone who never heard of Hunch: what came back, that it was
 *  turned down and why, what was chosen, and how to go on when the change is on purpose
 *  (a stopped edit doesn't tell the assistant how to change the decision itself). */
export function comebackLine(hit: { decision: string; alternative: string; chosen: string; evidence: string[]; files: string[]; by: string }, where = hit.files.slice(0, 2).join(", "), stopped = false): string {
  const found = hit.evidence.filter((e) => !hit.files.includes(e)).slice(0, 2).map((e) => one(e, 90)).join(", ");
  return `This project decided against ${JSON.stringify(one(hit.alternative, 180))}, and this change${where ? ` to ${where}` : ""} brings it back (${found}). Chosen instead: ${one(hit.chosen, 160)} [${hit.decision}, ${hit.by}]. Keep to that choice. If bringing it back is on purpose, ask the user first${stopped ? ": only they can change this decision" : `, then record a new decision that supersedes ${hit.decision}`}.`;
}

const SHOWN: Partial<Record<Fact["kind"], (f: Fact) => string>> = {
  image: (f) => `image ${f.name}${f.qual ? `:${f.qual}` : ""}`, action: (f) => `uses ${f.name}`, tf: (f) => `terraform ${f.name}`, kind: (f) => `kind ${f.name}`,
  host: (f) => `calls ${f.name}`,
  setting: (f) => `switches on ${f.name}`,
  cmd: (f) => `runs ${f.name}`, file: (f) => `adds ${f.name}`, chart: (f) => `chart ${f.name}`, sys: (f) => `installs ${f.name}`, packagemanager: (f) => `package manager ${f.name}`,
};
export const factWords = (f: Fact): string => SHOWN[f.kind]?.(f) ?? f.name;

/** One changed file for a script or a test: its text before and after, null when it isn't there. */
export interface FileEdit { file: string; before: string | null; after: string | null; from?: string }
/** The same from plain files, without a repository: `comebacksOf(decision, [{file, before, after}])`. */
export function comebacksOf(d: Judged, edits: readonly FileEdit[]): Comeback[] {
  return comebacks(d, contentOf(edits), edits.map((e) => e.file));
}
export function contentOf(edits: readonly FileEdit[]): ChangeContent {
  const only = (a: string | null, b: string | null): string[] => {
    const n = new Map<string, number>();
    for (const l of (b ?? "").split("\n")) n.set(l, (n.get(l) ?? 0) + 1);
    return a === null ? [] : a.split("\n").filter((l) => { const k = n.get(l) ?? 0; if (k) n.set(l, k - 1); return !k; });
  };
  const changes = new Map(edits.map((e) => [e.file, { file: e.file, ...(e.from ? { from: e.from } : {}), added: only(e.after, e.before), removed: only(e.before, e.after) }]));
  const before = new Map(edits.map((e) => [e.from ?? e.file, e.before ?? ""])), after = new Map(edits.map((e) => [e.file, e.after ?? ""]));
  const pick = (m: Map<string, string>) => (files: readonly string[]) => new Map(files.map((f) => [f, m.get(f) ?? ""]));
  return new ChangeContent(changes, { before: pick(before), after: pick(after) });
}
