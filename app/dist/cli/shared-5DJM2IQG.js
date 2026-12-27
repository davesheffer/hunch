import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  stripHostBlocks
} from "./shared-5NCXN4AJ.js";

// src/core/saidRules.ts
var SAY_THE_RULE = 'When a message, in any language, holds a rule or a correction for next time too, follow it and end your reply with this line; Hunch saves it, no tool call: `Hunch rule: <the rule, in the user\'s words>. Why: <reason> (<files or folders, or everywhere>)`. "Hunch strict rule:" for never or must; "; replaces con_..." in the brackets if it reverses a rule. Not for a one-off change; don\'t ask first.';
var IN_ENGLISH_TOO = "The user doesn't write in English, and their words don't find what was recorded in English. Before you work on a request, ask Hunch's memory in English too (hunch_query). Give what you save an `english` line.";
var ENGLISH_IN_RULE_LINE = " In a `Hunch rule:` line that is ` English: <the rule in English>.` before ` Why:`.";
var otherScript = (text) => (text.match(/[^\P{L}\p{Script=Latin}]/gu)?.length ?? 0) > 3;
var words = (list) => new Set(list.split(" "));
var ENGLISH = words("the of and for with from when that this not should add fix make show remove update change create write why how what are be to use run let by you please");
var FOREIGN = words("der das und nicht ist ein eine einen mit f\xFCr auf dem bei wenn soll bitte wir nur beim zum zur ins im sich le les une est dans pour avec sur pas du aux cette et el los las una para por que del se al y como um uma n\xE3o com em ao il lo gli di che non della sono nel het een voor niet naar ook zijn si\u0119 nie jest dla och att det inte p\xE5 som f\xF6r ett ikke og p\xE5 bir i\xE7in bu ve yang untuk dengan tidak");
var FOREIGN_MAYBE = words("die den des la de con do da dos en per pro van met na in un os");
function notEnglish(text) {
  if (otherScript(text)) return true;
  const said = text.replace(/```[\s\S]*?(?:```|$)|`[^`\n]*`/g, " ").toLowerCase().match(new RegExp("(?<![\\p{L}\\p{N}_./-])\\p{L}+(?![\\p{L}\\p{N}_/-])", "gu")) ?? [];
  let english = 0, other = 0;
  const doubtful = /* @__PURE__ */ new Set();
  for (const word of said) {
    const w = word === "do" ? "in" : word;
    if (ENGLISH.has(w)) english += 2;
    else if (FOREIGN.has(w)) other += 2;
    else if (FOREIGN_MAYBE.has(w) || /[^a-z]/.test(w)) doubtful.add(w);
  }
  other += doubtful.size;
  return said.length > 2 && other > 1 && other > english;
}
var FENCED = /^[ \t]*(```|~~~)[\s\S]*?^[ \t]*\1[ \t]*$/gm;
var DIRECTION = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
var HAS_RULE_LINE = /Hunch (?:strict )?rule[`*_]*\s?[:：]/i;
var LINE = /^[ \t]*(?:(?:[-*•]|\d{1,2}[.)])[ \t]+)?([`*_]*)Hunch (strict )?rule([`*_]*)[ \t]?[:：]([`*_]*)[ \t]*(\S.*)$/i;
var GOES_ON = /^[ \t]*(?:[-*•][ \t]+)?(?:[`*_]*(?:Why|English)[`*_]*[ \t]?[:：]|[(（].*[)）][.。]?[ \t]*$)/;
var labelled = (name) => new RegExp(String.raw`(?:\s+|(?<=[。！？!?.;；]))[*_]*${name}[*_]*\s?[:：][*_]*\s*`);
var WHY = labelled("Why");
var ENGLISH_LINE = labelled("English");
var MAX_RULES = 20;
var tooShort = (rule) => [...rule].length < (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(rule) ? 3 : 8);
var bare = (text) => text.trim().replace(/^[`"']+|[`"']+$/g, "");
function place(text, exists) {
  const out = {}, places = [];
  const shaped = (word) => /^\*\.[a-z]\w*$/i.test(word) || /^[^\s<>]*\/[^\s<>]*(?:\.[a-z]\w*|\*|\/)$/i.test(word) || word.includes(".") && exists(word);
  const surely = (word) => !!word && (shaped(word) || exists(word));
  for (const raw of text.split(/[;,；，、](?![^{}]*\})/)) {
    const part = bare(raw);
    if (!part) continue;
    const old = /^replaces\s+(con_\w+)$/i.exec(part);
    if (old) (out.supersedes ??= []).push(old[1]);
    else if (/^everywhere$/i.test(part)) out.applies_to_all = true;
    else if (/^[^\s<>]+$/.test(part) && (/[/*]|\.[a-z]\w*$/i.test(part) || exists(part)) || exists(part)) places.push(part);
    else {
      const words2 = part.split(/\s+/).map(bare), named = words2.map(surely);
      const joined = named.at(-1) && named.every((is, i) => is || (i === 0 ? /^(?:and|&)$/i.test(words2[0]) : named[i - 1]));
      if (!joined) return text.split(/[\s;,；，、]+/).map(bare).some(shaped) || /replaces\s+con_/i.test(text) ? { unread: text.trim() } : void 0;
      places.push(...words2.filter((_, i) => named[i]));
    }
  }
  const [first, ...rest] = new Set(places);
  return { ...out, ...first ? { scope_hint_file: first } : {}, ...rest.length ? { also_in: rest } : {} };
}
function lastBrackets(text) {
  const end = /[)）][.。]?$/.exec(text)?.index ?? -1;
  for (let i = end, open = 0; i >= 0; i--) {
    if (")\uFF09".includes(text[i])) open++;
    else if ("(\uFF08".includes(text[i]) && --open === 0) return { at: i, inside: text.slice(i + 1, end) };
  }
  return void 0;
}
function ruleLines(message) {
  const out = [];
  const lines = message.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const [, around, strict, closed, closedLater, rest] = LINE.exec(lines[i]) ?? [];
    if (rest === void 0) continue;
    let text = rest.trim();
    while (i + 1 < lines.length && GOES_ON.test(lines[i + 1])) text += ` ${lines[++i].trim().replace(/^[-*•][ \t]+/, "")}`;
    const close = around && !closed && !closedLater ? text.lastIndexOf([...around].reverse().join("")) : -1;
    if (close >= 0) text = (text.slice(0, close) + text.slice(close + around.length)).trim();
    out.push({ strict: !!strict, text });
  }
  return out;
}
function saidRules(message, exists = () => false) {
  if (!message || !HAS_RULE_LINE.test(message)) return [];
  const found = [];
  for (const line of ruleLines(stripHostBlocks(message).replace(FENCED, "").replace(DIRECTION, ""))) {
    let { text } = line;
    const last = lastBrackets(text), where = last ? place(last.inside, exists) : void 0;
    if (last && where) text = text.slice(0, last.at).trim();
    const [said, ...why] = text.split(WHY), [rule, english] = said.split(ENGLISH_LINE);
    if (!rule || tooShort(rule) || !/[\p{L}\p{N}]/u.test(rule.replace(/<[^<>]*>/g, ""))) continue;
    found.push({ rule: rule.trim(), ...english ? { english: english.trim() } : {}, ...why.length ? { rationale: why.join(" ").trim() } : {}, ...where ?? {}, ...line.strict ? { severity: "blocking" } : {} });
    if (found.length === MAX_RULES) break;
  }
  return found;
}

export {
  SAY_THE_RULE,
  IN_ENGLISH_TOO,
  ENGLISH_IN_RULE_LINE,
  notEnglish,
  HAS_RULE_LINE,
  saidRules
};
