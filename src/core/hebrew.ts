/** Hebrew writes "the", "in", "to", "and" and the like as letters on the word itself, and gives
 *  some letters another shape at the end of a word, so one word comes in many spellings. */
const PREFIXES = "והבלמכש";
const LAST_LETTER: Readonly<Record<string, string>> = { "ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ" };
const isHebrew = (word: string): boolean => /^[א-ת]{4,}$/.test(word);
const openEnd = (word: string): string => word.replace(/[ךםןףץ]$/, (c) => LAST_LETTER[c]!);
const withoutEnding = (word: string): string => /^(.{3,}?)(?:יות|ים|ית|ות|ה|ת|י)$/.exec(word)?.[1] ?? word;

/** One spelling for all forms of a word, to compare two texts. Any other word stays as it is. */
export function hebrewStem(word: string): string {
  if (!isHebrew(word)) return word;
  let bare = word;
  while (bare.length > 4 && PREFIXES.includes(bare[0]!)) bare = bare.slice(1);
  return openEnd(withoutEnding(bare));
}

/** The beginnings under which a word may stand in a text, to search for it. */
export function hebrewForms(word: string): string[] {
  if (!isHebrew(word)) return [word];
  const bare = word.length > 4 && PREFIXES.includes(word[0]!) ? word.slice(1) : word;
  const starts = [word, bare, ...(bare.length > 5 ? [withoutEnding(bare)] : [])];
  const spelled = new Set(starts.flatMap((w) => [w, openEnd(w)]));
  return [...new Set([...spelled].flatMap((w) => [w, ...[...PREFIXES].map((p) => p + w)]))];
}
