import type { Bug } from "./types.js";

/** False for a bug earlier versions wrote when they could not read a runner's output: the command as its name, words of the
 *  output as its cause. It is kept on file and told to nobody, unless a person confirmed it. */
export const isReadBug = (bug: Pick<Bug, "symptom" | "provenance">): boolean =>
  !/^Test run failed \(exit \S+\); output not TAP\/spec\./.test(bug.symptom) || bug.provenance.source.includes("human_confirmed");
