/** A rule the assistant puts in its closing message instead of a tool call: the message is written
 *  anyway, so saving costs no turn. Read by the stop hook, and only where the host hands that
 *  message to it. What comes out is an agent's testimony like any other record of an agent. */
import { stripHostBlocks } from "./correction.js";

export interface SaidRule {
  rule: string;
  rationale?: string;
  english?: string;
  scope_hint_file?: string;
  /** The other places it names. */
  also_in?: string[];
  /** What stands in the brackets, when it names a file but can't be read as a place. */
  unread?: string;
  applies_to_all?: boolean;
  severity?: "blocking";
  supersedes?: string[];
}

export const SAY_THE_RULE =
  "When a message, in any language, holds a rule or a correction for next time too, follow it and end your reply with this line; Hunch saves it, no tool call: " +
  "`Hunch rule: <the rule, in the user's words>. Why: <reason> (<files or folders, or everywhere>)`. " +
  "\"Hunch strict rule:\" for never or must; \"; replaces con_...\" in the brackets if it reverses a rule. Not for a one-off change; don't ask first.";

/** Told once, to somebody who doesn't write in English: memory is found by words, and most of it is in English. */
export const IN_ENGLISH_TOO =
  "The user doesn't write in English, and their words don't find what was recorded in English. Before you work on a request, ask Hunch's memory in English too (hunch_query). Give what you save an `english` line.";
/** Only where the closing message is read. */
export const ENGLISH_IN_RULE_LINE = " In a `Hunch rule:` line that is ` English: <the rule in English>.` before ` Why:`.";
export const otherScript = (text: string): boolean => (text.match(/[^\P{L}\p{Script=Latin}]/gu)?.length ?? 0) > 3;

const words = (list: string): ReadonlySet<string> => new Set(list.split(" "));
const ENGLISH = words("the of and for with from when that this not should add fix make show remove update change create write why how what are be to use run let by you please");
/** Small words of languages in Latin letters. The second list also means something in English or is a common name there. */
const FOREIGN = words("der das und nicht ist ein eine einen mit für auf dem bei wenn soll bitte wir nur beim zum zur ins im sich le les une est dans pour avec sur pas du aux cette et el los las una para por que del se al y como um uma não com em ao il lo gli di che non della sono nel het een voor niet naar ook zijn się nie jest dla och att det inte på som för ett ikke og på bir için bu ve yang untuk dengan tidak");
const FOREIGN_MAYBE = words("die den des la de con do da dos en per pro van met na in un os");
/** Whether somebody writes in a language other than English, in any script. A doubtful text counts as English. */
export function notEnglish(text: string): boolean {
  if (otherScript(text)) return true;
  const said = text.replace(/```[\s\S]*?(?:```|$)|`[^`\n]*`/g, " ").toLowerCase().match(/(?<![\p{L}\p{N}_./-])\p{L}+(?![\p{L}\p{N}_/-])/gu) ?? [];
  let english = 0, other = 0;
  const doubtful = new Set<string>();
  for (const w of said) {
    if (ENGLISH.has(w)) english += 2;
    else if (FOREIGN.has(w)) other += 2;
    else if (FOREIGN_MAYBE.has(w) || /[^a-z]/.test(w)) doubtful.add(w);
  }
  // Said twice it is no surer: a title and its text often hold the same "per" or "in".
  other += doubtful.size;
  return said.length > 2 && other > 1 && other > english;
}

const FENCED = /^[ \t]*(```|~~~)[\s\S]*?^[ \t]*\1[ \t]*$/gm;
const LINE = /^[ \t]*(?:[-*][ \t]+)?[`*_]*Hunch (strict )?rule:[`*_]*[ \t]*(\S.*)$/gim;
const MAX_RULES = 5;

const bare = (text: string): string => text.trim().replace(/^[`"']+|[`"']+$/g, "");
/** What stands in the last brackets: where the rule holds and what it replaces. Undefined when they
 *  are part of the sentence. Places may be joined by a word, in any language: "a.ts and b.ts". */
function place(text: string, exists: (path: string) => boolean): Pick<SaidRule, "scope_hint_file" | "also_in" | "applies_to_all" | "supersedes" | "unread"> | undefined {
  const out: NonNullable<ReturnType<typeof place>> = {}, places: string[] = [];
  const shaped = (word: string): boolean => /^[^\s()<>]*\/[^\s()<>]*(?:\.[a-z]\w*|\*|\/)$/i.test(word) || (word.includes(".") && exists(word));
  const surely = (word: string): boolean => !!word && (shaped(word) || exists(word));
  for (const raw of text.split(/[;,]/)) {
    const part = bare(raw);
    if (!part) continue;
    const old = /^replaces\s+(con_\w+)$/i.exec(part);
    if (old) (out.supersedes ??= []).push(old[1]!);
    else if (/^everywhere$/i.test(part)) out.applies_to_all = true;
    else if (/^[^\s()<>]+$/.test(part) && (/[/*]|\.[a-z]\w*$/i.test(part) || exists(part)) || exists(part)) places.push(part);
    else {
      const words = part.split(/\s+/).map(bare), named = words.map(surely);
      const joined = named.at(-1) && named.every((is, i) => is || (i === 0 ? /^(?:and|&)$/i.test(words[0]!) : named[i - 1]));
      if (!joined) return text.split(/[\s;,]+/).map(bare).some(shaped) || /replaces\s+con_/i.test(text) ? { unread: text.trim() } : undefined;
      places.push(...words.filter((_, i) => named[i]));
    }
  }
  const [first, ...rest] = new Set(places);
  return { ...out, ...(first ? { scope_hint_file: first } : {}), ...(rest.length ? { also_in: rest } : {}) };
}

/** `exists` tells a folder named by one word from a word in brackets. */
export function saidRules(message: string | undefined, exists: (path: string) => boolean = () => false): SaidRule[] {
  if (!message || !/Hunch (?:strict )?rule:/i.test(message)) return [];
  const found: SaidRule[] = [];
  for (const [, strict, rest] of stripHostBlocks(message).replace(FENCED, "").matchAll(LINE)) {
    let text = rest!.trim().replace(/[`*_]+$/, "").trim();
    const last = /\s*\(([^()]+)\)\.?$/.exec(text), where = last ? place(last[1]!, exists) : undefined;
    if (last && where) text = text.slice(0, last.index);
    const [said, ...why] = text.split(/\s+Why:\s+/), [rule, english] = said!.split(/\s+English:\s+/);
    // The form itself, quoted back, is no rule.
    if (!rule || rule.length < 8 || rule.includes("<")) continue;
    found.push({ rule: rule.trim(), ...(english ? { english: english.trim() } : {}), ...(why.length ? { rationale: why.join(" ").trim() } : {}), ...(where ?? {}), ...(strict ? { severity: "blocking" as const } : {}) });
    if (found.length === MAX_RULES) break;
  }
  return found;
}
