/** Chinese and Japanese put no space between words, so a whole sentence looks like one word and no
 *  other sentence holds it. The words come from the dictionary that JavaScript itself carries. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/u;
export const isUnspaced = (word: string): boolean => UNSPACED.test(word);
let segmenter: Intl.Segmenter | undefined;

/** The words of a run without spaces that name something: grammar (written in hiragana) is left
 *  out, also at the end of a word: 税込み and 税込 are one. A word in Latin letters comes as it is. */
export function unspacedWords(run: string): string[] {
  segmenter ??= new Intl.Segmenter("ja", { granularity: "word" });
  return [...segmenter.segment(run)].filter((s) => s.isWordLike)
    .map(({ segment }) => segment.replace(/(?<=[\p{Script=Han}\p{Script=Katakana}ー])\p{Script=Hiragana}+$/u, ""))
    .filter((word) => !/^\p{Script=Hiragana}*$/u.test(word));
}

/** Korean does use spaces, but writes "the", "of" and "to" onto the word: 환불은, 환불을, 환불의. */
const KOREAN = /^(\p{Script=Hangul}{2,}?)(?:으로|에서|에게|까지|부터|은|는|이|가|을|를|의|에|로|도|와|과|만)$/u;
export const isKorean = (word: string): boolean => /^\p{Script=Hangul}{2,}$/u.test(word);
export const koreanStem = (word: string): string => KOREAN.exec(word)?.[1] ?? word;
