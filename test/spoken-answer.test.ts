/** Everyday answers (core/spokenAnswer.ts): understood in full, or not at all. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { maybeMeantAsAnswer, parseSpoken } from "../src/core/spokenAnswer.js";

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
    ["yes, but not the third", "1:go 2:go", 3], ["yes, except number 2", "1:go 3:go", 3], ["yes, apply all but the second", "1:go 3:go", 3], ["yes, all but the second", "1:go 3:go", 3], ["the first yes but the second no", "1:go 2:leave"], ["כן, חוץ מהשני", "1:go 3:go", 3],
  ];
  for (const [text, want, count, one] of cases) assert.equal(say(text, count, one), want, text);
});

test("spoken answers: a condition, a question, a doubt or an unclear target is not an answer", () => {
  for (const no of ["keep the first if CI passes", "keep both?", "yes I think so", "don't keep the first", "keep two", "keep just one", "keep that one", "drop it", "keep the first but change the second",
    "keep the first, drop the first", "drop the third", "yes, fix the login page", "no keep both", "keep the first, the second no", "ok", "sure", "drop the table", "remove the second button",
    "the first two", "keep the first two", "תשאיר אולי את הראשון", "למה?", "כן אבל תתקן קודם את הבדיקה", "", "the first", "all but the second", "yes, no", "yes, except", "yes, not all", "yes, but the second", "yes except the ninth"]) {
    assert.equal(say(no), "-", no);
  }
  assert.equal(say("keep both", 3), "-");
});

test("a reply that may be meant as an answer is told apart from other work", () => {
  for (const sure of ["ok", "sure, go on", "sounds good", "yes I think so", "all of them", "the first and the third", "later", "nah", "בסדר"]) assert.equal(maybeMeantAsAnswer(sure), "sure", sure);
  for (const maybe of ["ok, now run the tests", "perfecto", "👍"]) assert.equal(maybeMeantAsAnswer(maybe), "maybe", maybe);
  for (const other of ["fix the login page", "run the tests", "why is it slow?", "add a second button to the form", "thanks", "the build is red since this morning", "src/a.ts", "yes\nand here is the log", ""]) assert.equal(maybeMeantAsAnswer(other), null, other);
});
