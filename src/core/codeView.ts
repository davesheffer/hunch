/** What of a file's text is code, for rules that judge content.
 *
 *  A rule about an import or an identifier cannot be broken by a comment, by sample code inside
 *  a string, or by a README. A rule about text (a URL, a table name) can be broken inside a
 *  string, so patterns see strings and templates and only comments are taken out. */
import { textSpans } from "../extractors/parse.js";

export interface CodeView {
  /** Per line: no comments, and what strings hold can't be read as an import. For imports and symbols. */
  code: string[];
  /** Per line: no comments, strings kept. For patterns. */
  text: string[];
}

const PROSE = /\.(?:md|mdx|markdown|txt|rst|adoc)$/i;
/** A document, not source: code named in it is talked about, not run. */
export const isProse = (file: string): boolean => PROSE.test(file);
/** A scope that names documents outright: a file type, or a documentation folder. */
export const namesProse = (glob: string): boolean =>
  /\.(?:md|mdx|markdown|txt|rst|adoc)\b/i.test(glob) || /(?:^|\/)(?:docs?|documentation|wiki|adrs?)\//i.test(glob);

const HASH = /(?:\.(?:py|pyi|rb|sh|bash|zsh|ya?ml|toml|tf|tofu|hcl|pl|r|exs?|conf|ini|cfg|properties|dockerfile|service|timer|socket|cron|mk)|(?:^|\/)(?:Dockerfile|Containerfile|Makefile|Justfile|crontab|\.env)[^/]*)$/i;
/** Terraform also takes the C-like forms. */
const HCL = /\.(?:tf|tofu|hcl)$/i;
/** `site.conf.j2` is written like `site.conf`. */
const TEMPLATE = /\.(?:j2|tpl|tmpl|template)$/i;
const DASH = /\.(?:sql|lua|hs)$/i;
/** C-like languages without a grammar here. None has regex literals or backtick strings, so a
 *  plain scan can tell their comments from their strings. */
const SCANNED = /\.(?:java|c|h|cc|cpp|hpp|cs|kt|kts|swift|scala|dart)$/i;

/** The code of one line, judged alone: what is left when no whole file can be read. A line in
 *  the middle of a block comment has no mark of its own and still counts as code here. */
export function lineCode(line: string, file = ""): string {
  if (HASH.test(file.replace(TEMPLATE, ""))) {
    if (HCL.test(file)) line = line.replace(/\/\*.*?\*\//g, "");
    if (/^\s*#/.test(line) || (HCL.test(file) && /^\s*\/\//.test(line))) return "";
    const at = line.search(/\s#\s/);
    return at >= 0 && balanced(line.slice(0, at)) ? line.slice(0, at) : line;
  }
  const l = line.replace(/\/\*.*?\*\//g, "").replace(/<!--.*?-->/g, "").replace(/^\s*\*\//, "");
  if (/^\s*(?:\/\/|\/\*|\*(?:\s|$))/.test(l)) return "";
  if (DASH.test(file)) {
    const at = l.search(/(?:^|\s)--/);
    if (at >= 0 && balanced(l.slice(0, at))) return l.slice(0, at);
  }
  return l.replace(/\s+\/\/.*$/, ""); // keeps "://" inside strings and URLs
}
const balanced = (s: string): boolean => (s.match(/"/g)?.length ?? 0) % 2 === 0 && (s.match(/'/g)?.length ?? 0) % 2 === 0;

const blank = (s: string): string => s.replace(/[^\n]/g, " ");
const lines = (s: string): string[] => s.split(/\r?\n/).map((l) => l.trimEnd());

/** The same for a whole file, where a block comment and a multi-line string can be told apart
 *  from code. Falls back to judging each line alone when the file does not parse. */
export function codeView(file: string, source: string): CodeView {
  if (isProse(file)) { const all = lines(source); return { code: all, text: all }; }
  const spans = SCANNED.test(file) ? scanComments(source) : textSpans(file, source);
  if (!spans) { const each = lines(source).map((l) => lineCode(l, file)); return { code: each, text: each }; }
  let code = source, text = source;
  const put = (s: string, at: number, by: string): string => s.slice(0, at) + by + s.slice(at + by.length);
  for (const { start, end, kind } of spans) {
    const was = source.slice(start, end);
    if (kind === "comment") { code = put(code, start, blank(was)); text = put(text, start, blank(was)); }
    else if (kind === "code") code = put(code, start, was);
    else if (was.length > 1) {
      // Text over several lines is sample code or prose. On one line it may be a specifier
      // (`import("x")`), so it stays, without the quotes that would make it read as an import.
      const inner = was.slice(1, -1);
      const edge = (c: string): string => (c === "`" ? '"' : c);
      code = put(code, start, was.includes("\n") ? blank(was) : edge(was[0]!) + inner.replace(/["'`]/g, " ") + edge(was.at(-1)!));
    }
  }
  return { code: lines(code), text: lines(text) };
}

function scanComments(source: string): Array<{ start: number; end: number; kind: "comment" }> | null {
  if (/"""|@"|R"/.test(source)) return null; // multi-line strings: a comment mark in one means nothing
  const out: Array<{ start: number; end: number; kind: "comment" }> = [];
  const token = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
  for (let m = token.exec(source); m; m = token.exec(source)) {
    if (m[0].startsWith("/")) out.push({ start: m.index, end: m.index + m[0].length, kind: "comment" });
  }
  return out;
}
