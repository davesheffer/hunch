/**
 * Answers in everyday words, the way people say them aloud: "keep the first, drop the
 * second", "yes, both", "תשאיר את הראשון ותמחק את השני". English and Hebrew.
 *
 * Every word has to be understood, or nothing is: "keep the first if CI passes" is not an
 * answer. Rules about what such an answer may change are in integrations/signoffSession.ts.
 */

/** go: do what was proposed. keep: this stays. drop: this goes. leave: don't touch it. */
export type SpokenVerb = "go" | "keep" | "drop" | "leave";

type Token = { verb: SpokenVerb; bare?: boolean } | { ref: number | "last" | "all" | "both" | "rest" | "it" } | { except: true } | { word: "number" | "one" | "the" } | { count: number };

const VERBS: Record<string, SpokenVerb> = {};
const words = (verb: SpokenVerb, list: string): void => { for (const w of list.split(" ")) VERBS[w] = verb; };
words("go", "yes yeah yep apply approve כן תאשר תאשרי לאשר מאשר מאשרת");
words("keep", "keep תשאיר תשאירי להשאיר תשמור תשמרי לשמור");
words("drop", "drop discard remove delete reject תמחק תמחקי למחוק תוריד תורידי להוריד תזרוק תזרקי לזרוק");
words("leave", "leave skip no not לא תדלג תדלגי לדלג");
const YES = new Set(["yes", "yeah", "yep", "כן"]);
const ORDINALS: Record<string, number> = {};
[["first", "1st", "ראשון", "ראשונה"], ["second", "2nd", "שני", "שנייה", "שניה"], ["third", "3rd", "שלישי", "שלישית"], ["fourth", "4th", "רביעי", "רביעית"], ["fifth", "5th", "חמישי", "חמישית"],
  ["sixth", "6th", "שישי", "שישית"], ["seventh", "7th", "שביעי", "שביעית"], ["eighth", "8th", "שמיני", "שמינית"], ["ninth", "9th", "תשיעי", "תשיעית"], ["tenth", "10th", "עשירי", "עשירית"]]
  .forEach((list, i) => { for (const w of list) ORDINALS[w] = i + 1; });
const CARDINALS: Record<string, number> = {};
[["one", "אחת", "אחד"], ["two", "שתיים", "שניים"], ["three", "שלוש"], ["four", "ארבע"], ["five", "חמש"], ["six", "שש"], ["seven", "שבע"], ["eight", "שמונה"], ["nine", "תשע"], ["ten", "עשר"]]
  .forEach((list, i) => { for (const w of list) CARDINALS[w] = i + 1; });
const REFS: Record<string, "last" | "all" | "both" | "rest" | "it"> = {
  last: "last", אחרון: "last", אחרונה: "last",
  all: "all", everything: "all", הכל: "all", הכול: "all", כולם: "all", כולן: "all",
  both: "both", שניהם: "both", שתיהן: "both",
  rest: "rest", השאר: "rest", היתר: "rest",
  it: "it", this: "it", אותו: "it", אותה: "it",
};
const FILLER = new Set(["please", "and", "but", "then", "to", "את", "בבקשה", "אבל"]);
const EXCEPT = new Set(["except", "חוץ"]);

function tokenOf(w: string): Token | null {
  if (VERBS[w]) return { verb: VERBS[w]!, ...(YES.has(w) ? { bare: true } : {}) };
  if (ORDINALS[w]) return { ref: ORDINALS[w]! };
  if (REFS[w]) return { ref: REFS[w]! };
  if (EXCEPT.has(w)) return { except: true };
  if (w === "number" || w === "rule" || w === "מספר" || w === "כלל") return { word: "number" };
  if (w === "one") return { word: "one" };
  if (w === "the") return { word: "the" };
  const n = CARDINALS[w] ?? (/^\d{1,2}$/.test(w) ? Number(w) : 0);
  return n ? { count: n } : null;
}

/** A Hebrew word may carry "and", "from" or "the" in front: והשני, מהראשון. */
function read(w: string): Token | null {
  const plain = tokenOf(w);
  if (plain || !/^[א-ת]/.test(w)) return plain;
  for (const cut of [/^ו/, /^ה/, /^וה/, /^מה/, /^מ/]) {
    const t = cut.test(w) ? tokenOf(w.replace(cut, "")) : null;
    // "and" can go before anything; "the" and "from" only before what is being pointed at.
    if (t && (cut.source === "^ו" || "ref" in t)) return t;
  }
  return null;
}

/** What each of `count` numbered items gets, 1-based; items nobody named are absent.
 *  `one` means a single record is being asked about, so "it" has a meaning. */
export function parseSpoken(text: string, count: number, one = false): Map<number, SpokenVerb> | null {
  if (count < 1 || text.length > 300 || /[?？]/.test(text)) return null;
  const raw = text.toLowerCase().replace(/[\u0591-\u05c7]/g, "").split(/[\s,.;:!،–—-]+/).filter(Boolean);
  const tokens: Token[] = [];
  for (const [i, w] of raw.entries()) {
    const past = tokens.at(-1), ahead = raw[i + 1];
    if (w === "but" && past && ahead && !VERBS[ahead]) {
      if ("ref" in past && past.ref === "all") { tokens.push({ except: true }); continue; }
      // "yes, but the third": the third too, or all but the third?
      if (tokens.length === 1 && "bare" in past) return null;
    }
    if (FILLER.has(w)) continue;
    const t = read(w);
    if (!t) return null;
    tokens.push(t);
  }
  // Fold "the first one", "rule 2" and "number two" into plain references.
  const flat: Array<{ verb: SpokenVerb; bare?: boolean } | { refs: number[] | "all" | "rest" } | { except: true }> = [];
  let numbered = false;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    const next = tokens[i + 1];
    if ("verb" in t || "except" in t) { flat.push(t); numbered = false; continue; }
    if ("word" in t) {
      if (t.word === "the") { if (!next || !("ref" in next || ("word" in next && next.word === "number"))) return null; continue; }
      if (t.word === "number") { numbered = true; if (!next || !("count" in next || ("word" in next && next.word === "one"))) { if (!(next === undefined && i > 0 && "ref" in tokens[i - 1]!)) return null; } continue; }
      // "one" on its own is a number only after "number"; "the first one" just repeats itself.
      const before = tokens[i - 1];
      if (numbered) flat.push({ refs: [1] });
      else if (!before || !("ref" in before) || typeof before.ref !== "number" && before.ref !== "last") return null;
      continue;
    }
    // "keep two" could mean two of them, or the second.
    if ("count" in t) { if (!numbered) return null; flat.push({ refs: [t.count] }); continue; }
    numbered = false;
    if (t.ref === "it") { if (!one) return null; flat.push({ refs: [1] }); }
    else if (t.ref === "both") { if (count !== 2) return null; flat.push({ refs: "all" }); }
    else if (t.ref === "all" || t.ref === "rest") flat.push({ refs: t.ref });
    else flat.push({ refs: [t.ref === "last" ? count : t.ref] });
  }
  // "yes, but not the third" and "yes, except the third": all of it, without that one.
  const [lead, then, ...named] = flat;
  if (lead && "bare" in lead && then && ("except" in then || ("verb" in then && then.verb === "leave" && !("bare" in then)))) {
    if (!named.length || !named.every((f) => "refs" in f && typeof f.refs !== "string")) return null;
    flat.splice(1, 1, { refs: "all" }, { except: true });
  }
  // A yes in front of a full answer adds nothing: "yes, keep both".
  while (flat.length > 1 && "bare" in flat[0]! && "verb" in flat[1]!) flat.shift();
  const first = flat[0];
  if (!first) return null;
  const out = new Map<number, SpokenVerb>();
  if (flat.length === 1) {
    // A lone "yes", "keep" or "no" is about everything that was just read out.
    if (!("verb" in first)) return null;
    for (let n = 1; n <= count; n++) out.set(n, first.verb);
    return out;
  }
  const groups: Array<{ verb: SpokenVerb; refs: Array<number[] | "all" | "rest">; except: number[] }> = [];
  if ("verb" in first) {
    let excluding = false;
    for (const f of flat) {
      if ("verb" in f) { groups.push({ verb: f.verb, refs: [], except: [] }); excluding = false; continue; }
      const g = groups.at(-1)!;
      if ("except" in f) { if (excluding || g.refs.length !== 1 || g.refs[0] !== "all") return null; excluding = true; continue; }
      if (excluding) { if (typeof f.refs === "string") return null; g.except.push(...f.refs); } else g.refs.push(f.refs);
    }
    if (excluding && !groups.at(-1)!.except.length) return null;
  } else {
    // "the first yes, the second no"
    let refs: Array<number[] | "all" | "rest"> = [];
    for (const f of flat) {
      if ("except" in f) return null;
      if ("refs" in f) refs.push(f.refs);
      else { groups.push({ verb: f.verb, refs, except: [] }); refs = []; }
    }
    if (refs.length) return null;
  }
  const set = (n: number, verb: SpokenVerb): boolean => {
    if (n < 1 || n > count || out.has(n)) return false;
    out.set(n, verb);
    return true;
  };
  let rest: SpokenVerb | undefined;
  for (const g of groups) {
    if (!g.refs.length) return null;
    for (const r of g.refs) {
      if (r === "rest") { if (rest) return null; rest = g.verb; }
      else if (r === "all") { for (let n = 1; n <= count; n++) if (!g.except.includes(n) && !set(n, g.verb)) return null; if (g.except.some((n) => n < 1 || n > count)) return null; }
      else for (const n of r) if (!set(n, g.verb)) return null;
    }
  }
  if (rest) for (let n = 1; n <= count; n++) if (!out.has(n)) out.set(n, rest);
  return out.size ? out : null;
}

const ANSWER_WORDS = new Set(("yes yeah yep yup ok okay okey sure fine good great agreed agree correct right exactly lgtm no nope nah not now never maybe later both all everything them first second third fourth fifth last rest except " +
  "ja jawohl nein alles beide oui non d'accord tout sí si claro vale todo todos no sì va bene tutto sim não tudo tak nie да нет все хорошо ладно כן לא בסדר אוקי הכל כולם שניהם אחר מאוחר סבבה").split(" "));
const SMALL_WORDS = new Set("the a an one ones two three and but is are was it that this those these of to me for i you we".split(" "));
const LEADS = /^(?:yes|yeah|yep|yup|ok|okay|sure|agreed|agree|correct|exactly|lgtm|no|nope|nah|ja|nein|oui|sí|да|нет|כן|לא|אוקי|בסדר)$/;
const WORK_WORDS = new Set("add build change check clean commit continue create debug deploy explain find fix help implement install let let's list look make merge move now open please push put read refactor rename run show start stop test thanks thank update use write what why how where when who which can could would".split(" "));

/** Could this be meant as an answer, though it isn't one that can be read? Only to tell the
 *  assistant that nothing was recorded; never to record anything. "sure" for words of consent or
 *  refusal, "maybe" for a word or two in any language, null for a reply about something else. */
export function maybeMeantAsAnswer(text: string): "sure" | "maybe" | null {
  const said = text.trim().toLowerCase();
  const all = said.split(/[\s,.;:!،–—]+/).filter(Boolean);
  if (!all.length || said.includes("\n") || /[?？/\\`{}<>()=]|\w\.\w/.test(said)) return null;
  if (/^(?:go ahead|do it|do that|sounds good|looks good|that's right|please do)\b/.test(said) && all.length <= 8) return "sure";
  // "ok, now run the tests" may answer the question or just go on.
  if (LEADS.test(all[0]!)) return all.some((w) => WORK_WORDS.has(w)) ? "maybe" : "sure";
  if (all.some((w) => ANSWER_WORDS.has(w)) && all.every((w) => ANSWER_WORDS.has(w) || SMALL_WORDS.has(w) || read(w))) return "sure";
  if (WORK_WORDS.has(all[0]!)) return null;
  return all.length <= 2 ? "maybe" : null;
}

/** "undo that", in the words people use for it. Only means a sign-off right after one. */
export const SPOKEN_UNDO = /^(?:undo (?:that|it|this)|take (?:that|it) back|תבטלי? את זה|בטלי? את זה)[.!]?$/i;
