/**
 * Reads the result of a check from a shell command the host already ran, so an agent can
 * run `npm test` the normal way and the task still knows whether it passed.
 *
 * A false "passed" is worse than no record: the shell's status only counts when nothing
 * after the check can hide it (`npm test | tail`, `npm test; git status`). Otherwise the
 * runner's own summary line decides, and without one nothing is recorded.
 */
import { runnerKind } from "./testRunners.js";

export interface ObservedCheck {
  /** The check itself, without the commands around it. */
  command: string;
  passed: boolean;
  /** Which observation decided. */
  basis: "exit-status" | "summary";
}

/** Inside a loop or a condition: how often it ran, or whether, is not told. */
const IN_A_BLOCK = /^(?:do|then|if|else|elif|while|until|[({!])(?:\s|$)/;
/** Commands that may stand before a check without being the reason it failed. */
export const SETUP = /^(?:cd|export|set|source|\.|unset|pushd)(?:\s|$)/;

interface Segment { text: string; before: string; after: string }

/** Split at the shell's own operators, outside quotes. Null for anything this cannot follow. */
export function shellSegments(command: string): Segment[] | null {
  const out: Segment[] = [];
  let text = "", before = "", quote = "";
  const cut = (op: string): void => { out.push({ text: text.trim(), before, after: op }); text = ""; before = op; };
  for (let i = 0; i < command.length; i++) {
    const ch = command[i]!, next = command[i + 1];
    if (quote) {
      if (ch === "\\" && quote === '"') { text += ch + (next ?? ""); i++; continue; }
      if (ch === quote) quote = "";
      text += ch;
    } else if (ch === "'" || ch === '"') { quote = ch; text += ch; }
    else if (ch === "\\") { text += next === "\n" ? " " : ch + (next ?? ""); i++; }
    else if (ch === "`" || (ch === "$" && next === "(") || (ch === "<" && next === "<")) return null;
    else if (ch === "&" && (command[i - 1] === ">" || next === ">")) text += ch;
    else if (ch === "&" && next === "&") { cut("&&"); i++; }
    else if (ch === "|" && next === "|") { cut("||"); i++; }
    else if (ch === "|" || ch === ";" || ch === "&") cut(ch);
    else if (ch === "\n") cut(";");
    else text += ch;
  }
  if (quote) return null;
  cut("");
  return out.filter((s) => s.text);
}

/** Does this command line run a check anywhere in it? A shape this cannot follow is cut at its operators. */
export function runsCheck(command: string): boolean {
  if (command.length > 20_000) return false;
  const parts = shellSegments(command)?.map((s) => s.text) ?? command.split(/&&|\|\||[;|\n]/);
  return parts.some((part) => runnerKind(part) !== null);
}

/** What a runner's closing summary says, or null when there is none to trust. */
export function summaryResult(output: string): boolean | null {
  const text = output.replace(/\u001b\[[0-9;]*m/g, "");
  let passed = false;
  for (const line of text.split(/\r?\n/)) {
    let m: RegExpExecArray | null;
    if ((m = /^\s*(?:#|ℹ) fail (\d+)\s*$/.exec(line))) { if (m[1] !== "0") return false; passed = true; }
    else if (/^\s*Test(?:s| Files| Suites):?\s+.*\d+ (?:passed|failed)/.test(line)) { if (/[1-9]\d* failed/.test(line)) return false; passed = true; }
    else if (/^=*\s*(?:\d+ \w+, )*\d+ (?:passed|failed|errors?)\b.* in [\d.]+s/.test(line)) { if (/[1-9]\d* (?:failed|error)/.test(line)) return false; passed = true; }
    else if ((m = /^test result: (ok|FAILED)\b/.exec(line))) { if (m[1] === "FAILED") return false; passed = true; }
    else if (/^(?:FAIL|--- FAIL:)\s/.test(line) || /^\s+[1-9]\d* failing\b/.test(line)) return false;
    else if (/^ok\s+\S+\s+(?:[\d.]+s|\(cached\))/.test(line) || /^\s+[1-9]\d* passing\b/.test(line)) passed = true;
    // PHPUnit, Pest, RSpec, minitest, ExUnit, unittest, dotnet, Maven, Gradle, nextest, ctest
    else if (/^(?:FAILURES!|ERRORS!|FAILED \((?:failures|errors)=.*|BUILD FAILED\b.*|\[(?:INFO|ERROR)\] BUILD FAILURE|\s*Failed!\s+-\s.*)$/.test(line)) return false;
    else if (/^(?:OK \(\d+ tests?.*\)|OK(?: \(.*\))?|BUILD SUCCESSFUL\b.*|\[INFO\] BUILD SUCCESS|\s*Passed!\s+-\s.*|OK, but .*)\s*$/.test(line)) passed = true;
    else if ((m = /^(?:\d+ (?:doctests?|propert(?:y|ies)), )*\d+ (?:examples?|tests?|runs?)(?:, \d+ assertions)?, (\d+) failures?(?:, (\d+) errors?)?/.exec(line))) { if (Number(m[1]) || Number(m[2] ?? 0)) return false; passed = true; }
    else if ((m = /^\s*Summary \[.*\] +\d+(?:\/\d+)? tests? run: \d+ passed.*?(?:, (\d+) failed)?/.exec(line))) { if (/[1-9]\d* (?:failed|timed out)/.test(line)) return false; passed = true; }
    else if ((m = /^\d+% tests passed, (\d+) tests failed/.exec(line))) { if (m[1] !== "0") return false; passed = true; }
  }
  return passed ? true : null;
}

export function observedCheck(command: string, outcome: { status: "success" | "failure" | "unknown"; output: string }): ObservedCheck | null {
  if (command.length > 20_000) return null;
  const parts = shellSegments(command);
  if (!parts || parts.some((s) => s.after === "&")) return null;
  const at = parts.map((s, i) => (!IN_A_BLOCK.test(s.text) && runnerKind(s.text) ? i : -1)).filter((i) => i >= 0);
  if (!at.length) return null;
  const last = at.at(-1)!;
  const name = at.map((i) => parts[i]!.text.replace(/\s+\d?>>?&?\s*\S+/g, "").replace(/\s+/g, " ").trim()).join(" && ").slice(0, 200);
  const between = parts.slice(at[0], last).every((s) => s.after === "&&");
  if (between && parts[at[0]!]!.before !== "||") {
    // Success of `a && b` means both succeeded.
    if (outcome.status === "success" && parts.slice(last).every((s) => s.after === "&&" || s.after === "")) return { command: name, passed: true, basis: "exit-status" };
    // A failure is the check's own only when nothing else could have failed.
    if (outcome.status === "failure" && last === parts.length - 1 && parts.every((s, i) => at.includes(i) || SETUP.test(s.text))) return { command: name, passed: false, basis: "exit-status" };
  }
  if (at.length > 1) return null;
  const summary = summaryResult(outcome.output);
  return summary === null ? null : { command: name, passed: summary, basis: "summary" };
}
