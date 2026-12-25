/** What a shell command is about to bring in: packages it installs, images it runs, and the
 *  files it writes with a here-document or a redirect. Read before the command runs, so the hint
 *  about a rejected approach comes while the assistant can still choose otherwise.
 *
 *  Only what the command says is read, nothing is run and no process is started. A shape that
 *  isn't recognised gives nothing: the check after the command still sees the written files. */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { HunchStore, VetoHit } from "../store/hunchStore.js";
import { ChangeContent } from "./changeContent.js";
import { commandFacts, factsIn, type Fact } from "./codeFacts.js";
import { contentOf, type FileEdit } from "./comeback.js";
import { repoRelativeTarget } from "./paths.js";

export interface Brings { facts: Fact[]; writes: FileEdit[] }

const HEREDOC = /<<-?\s*(["']?)([A-Za-z_]\w*)\1([^\n]*)\n([\s\S]*?)\n[ \t]*\2(?=\s|$)/g;
const TO = /(>>?)\s*(["']?)([^\s"'<>|;&]+)\2|\btee\s+(-a\s+)?(["']?)([^\s"'<>|;&-][^\s"'<>|;&]*)\5/;
const ECHO = /\b(?:echo|printf)\s+(?:-\w+\s+)*(?:"((?:[^"\\]|\\.)*)"|'([^']*)')\s*(>>?|\|\s*(?:sudo\s+)?tee\s+(?:-a\s+)?)\s*(["']?)([^\s"'<>|;&]+)\4/g;
const MANIFESTS = ["package.json", "requirements.txt", "pyproject.toml", "go.mod", "Gemfile", "composer.json", "Cargo.toml"];
const MAX = 400_000;

const read = (path: string): string | null => {
  try { return statSync(path).size > MAX ? null : readFileSync(path, "utf8"); } catch { return null; }
};

/** Null when the command brings in nothing Hunch can read. */
export function commandBrings(root: string, cwd: string, command: string): Brings | null {
  if (command.length > MAX) return null;
  const writes: FileEdit[] = [];
  const write = (path: string, text: string, append: boolean): void => {
    if (/[$`*]/.test(path)) return;
    const abs = resolve(cwd, path), file = repoRelativeTarget(abs, root);
    if (!file || file.startsWith("..") || /^(?:\/|[A-Za-z]:)/.test(file)) return;
    const before = existsSync(abs) ? read(abs) : "";
    if (before === null) return;
    writes.push({ file, before: before || null, after: append && before ? `${before.replace(/\n?$/, "\n")}${text}\n` : `${text}\n` });
  };
  const rest = command.replace(HEREDOC, (all, _q: string, _tag: string, tail: string, body: string, at: number) => {
    const line = command.slice(command.lastIndexOf("\n", at) + 1, at).split(/&&|;/).pop()! + tail;
    const to = TO.exec(line);
    if (to) write(to[3] ?? to[6]!, body, to[1] === ">>" || !!to[4]);
    return all.includes("\n") ? `${tail}\n` : "";
  });
  for (const m of rest.matchAll(ECHO)) write(m[5]!, (m[1] ?? m[2] ?? "").replace(/\\n/g, "\n").replace(/\\(["\\$`])/g, "$1"), /^>>|-a/.test(m[3]!));
  // Starting a tool that is there already brings nothing in; installing it does.
  const facts = rest.split("\n").flatMap((l) => commandFacts(l)).filter((f) => f.kind !== "cmd");
  const here = facts.length ? new Set(MANIFESTS.flatMap((m) => { const t = read(join(root, m)); return t ? factsIn(m, t).map((f) => `${f.kind} ${f.name}`) : []; })) : null;
  const news = facts.filter((f) => !here!.has(`${f.kind} ${f.name}`));
  return news.length || writes.length ? { facts: news, writes } : null;
}

/** The rejected approaches it would bring back. */
export function commandHits(store: HunchStore, { facts, writes }: Brings): VetoHit[] {
  return [
    ...(facts.length ? store.vetoHits(new ChangeContent(new Map()), [], undefined, [{ file: "", facts }]) : []).map((h) => ({ ...h, evidence: h.evidence.filter(Boolean), files: [] })),
    ...(writes.length ? store.vetoHits(contentOf(writes), writes.map((w) => w.file)) : []),
  ];
}
