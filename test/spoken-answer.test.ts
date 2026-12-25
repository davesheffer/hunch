/** Everyday answers (core/spokenAnswer.ts): understood in full, or not at all. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSpoken } from "../src/core/spokenAnswer.js";

const say = (text: string, count = 2, one = false): string => {
  const r = parseSpoken(text, count, one);
  return r ? [...r].sort(([a], [b]) => a - b).map(([n, v]) => `${n}:${v}`).join(" ") : "-";
};

test("spoken answers: English and Hebrew, with or without the punctuation dictation drops", () => {
  const cases: Array<[string, string, number?, boolean?]> = [
    ["yes", "1:go 2:go"], ["Yes, keep both.", "1:keep 2:keep"], ["keep the first, drop the second", "1:keep 2:drop"],
    ["keep the first drop the second", "1:keep 2:drop"], ["the first yes, the second no", "1:go 2:leave"],
    ["keep the first one and the third one", "1:keep 3:keep", 3], ["keep all except the second", "1:keep"],
    ["drop rule 2 and keep the rest", "1:keep 2:drop 3:keep", 3], ["approve number two", "2:go"], ["approve number one", "1:go"], ["drop the last one", "3:drop", 3],
    ["keep it", "1:keep", 1, true], ["no", "1:leave 2:leave"],
    ["כן", "1:go 2:go"], ["תשאיר את הראשון ותמחק את השני", "1:keep 2:drop"], ["תשאירי את שניהם", "1:keep 2:keep"], ["כן, תאשר את הכל", "1:go 2:go 3:go", 3],
    ["הראשון כן, השני לא", "1:go 2:leave"], ["תשאיר הכל חוץ מהשני", "1:keep 3:keep", 3], ["תמחק את השלישית ותשאיר את השאר", "1:keep 2:keep 3:drop", 3], ["תמחק אותו", "1:drop", 1, true],
  ];
  for (const [text, want, count, one] of cases) assert.equal(say(text, count, one), want, text);
});

test("spoken answers: a condition, a question, a doubt or an unclear target is not an answer", () => {
  for (const no of ["keep the first if CI passes", "keep both?", "yes I think so", "don't keep the first", "keep two", "keep just one", "keep that one", "drop it", "keep the first but change the second",
    "keep the first, drop the first", "drop the third", "yes, fix the login page", "no keep both", "keep the first, the second no", "ok", "sure", "drop the table", "remove the second button",
    "the first two", "keep the first two", "תשאיר אולי את הראשון", "למה?", "כן אבל תתקן קודם את הבדיקה", "", "the first", "all but the second"]) {
    assert.equal(say(no), "-", no);
  }
  assert.equal(say("keep both", 3), "-");
});
