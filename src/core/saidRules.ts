/** A rule the assistant puts in its closing message instead of a tool call: the message is written
 *  anyway, so saving costs no turn. Read by the stop hook, and only where the host hands that
 *  message to it. What comes out is an agent's testimony like any other record of an agent. */
import { stripHostBlocks } from "./correction.js";

export interface SaidRule {
  rule: string;
  rationale?: string;
  english?: string;
  scope_hint_file?: string;
  applies_to_all?: boolean;
  severity?: "blocking";
  supersedes?: string[];
}

export const SAY_THE_RULE =
  "From here on, whatever language the user writes in: when a message holds a rule or a correction that should hold next time too, follow it and end your reply with it on a line of its own, and Hunch saves it, no tool call: " +
  "`Hunch rule: <the rule, in the user's words>. Why: <reason> (<file or folder it covers, or everywhere>)`. " +
  "\"Hunch strict rule:\" if they said never or must; \"; replaces con_...\" in the brackets if it reverses a rule. Not for a one-off change, and don't ask first.";

/** Told once, to somebody who writes in another script: memory is found by words, and most of it is in English. */
export const IN_ENGLISH_TOO =
  "The user doesn't write in English. Ask Hunch's memory in English too, and give what you save an `english` line; in a `Hunch rule:` line put ` English: <the rule in English>.` before ` Why:`.";
export const otherScript = (text: string): boolean => (text.match(/[^\P{L}\p{Script=Latin}]/gu)?.length ?? 0) > 3;

const FENCED = /^[ \t]*(```|~~~)[\s\S]*?^[ \t]*\1[ \t]*$/gm;
const LINE = /^[ \t]*(?:[-*][ \t]+)?[`*_]*Hunch (strict )?rule:[`*_]*[ \t]*(\S.*)$/gim;
const MAX_RULES = 5;

/** What stands in the last brackets: where the rule holds and what it replaces. Undefined when they are part of the sentence. */
function place(text: string, exists: (path: string) => boolean): Pick<SaidRule, "scope_hint_file" | "applies_to_all" | "supersedes"> | undefined {
  const out: ReturnType<typeof place> = {};
  for (const raw of text.split(/[;,]/)) {
    const part = raw.trim().replace(/^[`"']+|[`"']+$/g, "");
    const old = /^replaces\s+(con_\w+)$/i.exec(part);
    if (old) (out.supersedes ??= []).push(old[1]!);
    else if (/^everywhere$/i.test(part)) out.applies_to_all = true;
    else if (/^[^\s()<>]+$/.test(part) && (/[/*]|\.[a-z]\w*$/i.test(part) || exists(part))) out.scope_hint_file ??= part;
    else return undefined;
  }
  return out;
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
