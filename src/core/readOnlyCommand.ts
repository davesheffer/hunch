/**
 * Whether a Bash command certainly writes no file, so the hook need not ask git what it
 * wrote. Two of an agent's hooks run on every shell command, and most commands only look:
 * `ls`, `cat`, `git diff`. Anything not recognised here answers false and is measured as before.
 */
import { runsCheck, SETUP, shellSegments } from "./observedCheck.js";
import { program, runnerKind } from "./testRunners.js";

const PLAIN = new Set(["ls", "cat", "head", "tail", "wc", "pwd", "echo", "printf", "grep", "egrep", "fgrep", "stat", "du", "df", "diff", "cmp", "cut", "tr", "nl", "basename", "dirname", "realpath", "readlink", "whoami", "uname", "true", "test", "[", "cd", "jq", "which"]);
const GIT = new Set(["status", "log", "show", "diff", "rev-parse", "ls-files", "ls-tree", "blame", "cat-file", "merge-base", "describe", "shortlog"]);

function readsOnly(text: string): boolean {
  // Quoted text is data, except as the program itself or a program's own script (sed below).
  const bare = text.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "Q").replace(/\d?>&\d|&?\d?>>?\s*\/dev\/null(?=\s|$)/g, "");
  if (/[<>(){}\\]/.test(bare)) return false;
  const words = bare.trim().split(/\s+/);
  const name = words[0]!;
  if (PLAIN.has(name)) return true;
  // The remaining programs have options that write or run something, so an option hidden in
  // quotes or in a variable is not trusted.
  if (name === "sed") return /^sed\s+-n\s+(['"]?)[\d,$;p\s]+\1(?:\s+[\w./@-]+)*$/.test(text.replace(/\s*\d?>&\d|\s*\d?>\s*\/dev\/null/g, "")) && !/\s-(?!n\s)/.test(bare);
  if (/\$|(?:^|\s)-[^\s=]*Q/.test(bare) || /['"]-/.test(text)) return false;
  if (name === "rg") return !words.some((w) => w.startsWith("--pre") || w.startsWith("--hostname-bin"));
  if (name === "sort") return !words.some((w) => /^-[^-]*[oT]|^--(?:o|c|t)/.test(w));
  if (name === "find") return !words.some((w) => /^-(?:exec|ok|delete|fprint|fls)/.test(w));
  if (name === "git") {
    let i = 1;
    while (words[i] === "--no-pager" || words[i] === "-C") i += words[i] === "-C" ? 2 : 1;
    return GIT.has(words[i] ?? "") && !words.some((w) => /^--(?:ou|ext|textc)/.test(w));
  }
  return false;
}

export function isReadOnlyCommand(command: string): boolean {
  // A substitution runs a command wherever it stands, double quotes included.
  if (command.length > 4_000 || /`|\$\(|\$\{|\$'/.test(command)) return false;
  const parts = shellSegments(command);
  return !!parts?.length && parts.every((s) => readsOnly(s.text));
}

/** A check that writes files by design: it builds, formats, fixes, or takes new snapshots. */
const WRITES_TOO = /\b(?:build|compile\w*|package|install|format|fmt|codegen|generate)\b|\s--?(?:update|fix|write|apply|accept|bless|snapshot-update|auto-?correct)[\w-]*(?:[=\s]|$)|\s-[uwaA](?:\s|$)|(?:^|\s)\w*UPDATE\w*=|^tsc\b(?!.*\s--noEmit\b)/;
/** Does this command do nothing but check, and look at things? A source file that changes
 *  meanwhile was then written by somebody else. */
export function onlyChecks(command: string): boolean {
  if (!runsCheck(command)) return false;
  const text = command.replace(/\s*(?:\d?>&\d|&?\d?>>?\s*(?:\/dev\/null|\/tmp\/[\w./-]+)(?=\s|$))/g, "");
  if (/[<>]/.test(text.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, ""))) return false;
  return !!shellSegments(text)?.every((s) => s.after !== "&" && (runnerKind(s.text) ? !WRITES_TOO.test(s.text) && !WRITES_TOO.test(program(s.text))
    : SETUP.test(s.text) || isReadOnlyCommand(s.text) || /^tee\s+(?:-a\s+)?\/tmp\/[\w./-]+$/.test(s.text)));
}
