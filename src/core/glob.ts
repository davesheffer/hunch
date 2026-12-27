/** Minimal, segment-aware glob matching for constraint `scope` / component
 *  `paths` (e.g. "src/auth/**"). Supports **, *, and ? with correct path-segment
 *  semantics (`**` spans separators; `*`/`?` stay within one segment) and {a,b}
 *  alternatives. No dep. */

/** Normalize a path/glob: backslashes -> '/', strip a leading './'. */
function norm(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\.\//, "");
}

/** Translate one path segment (no '/') to a regex fragment. */
function segToRe(seg: string): string {
  return seg
    .replace(/[.+^${}()|[\]]/g, "\\$&")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]");
}

export const MAX_PATH_CHARS = 4096;

/** Compiled globs: one hook tests a path against some hundred scopes, several times over. */
const compiled = new Map<string, RegExp>();
function globToRegExp(glob: string): RegExp {
  const known = compiled.get(glob);
  if (known) return known;
  if (compiled.size >= 5_000) compiled.clear();
  const re = compileGlob(glob);
  compiled.set(glob, re);
  return re;
}

/** The folders before the first wildcard, null when there is none. Most rules are about another part of the project, and a look at the start of the path settles those. */
const fixed = new Map<string, string | null>();
function fixedFolders(glob: string): string | null {
  let known = fixed.get(glob);
  if (known === undefined) {
    const at = glob.search(/[*?]/);
    known = at < 0 ? null : glob.slice(0, Math.max(0, glob.lastIndexOf("/", at)));
    if (fixed.size >= 5_000) fixed.clear();
    fixed.set(glob, known);
  }
  return known;
}

function compileGlob(glob: string): RegExp {
  // Collapse runs of consecutive "**" segments so "**/**", "a/**/**/b" etc.
  // behave like a single globstar (avoids a spurious leading slash / no-match).
  const segs = glob.split("/").filter((s, i, a) => !(s === "**" && a[i - 1] === "**"));
  if (segs.length === 1 && segs[0] === "**") return /^.*$/;

  let re = "";
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i]!;
    const isFirst = i === 0;
    const isLast = i === segs.length - 1;
    if (seg === "**") {
      if (isLast) {
        // trailing "/**": the directory itself OR anything beneath it
        re += "(?:/.*)?";
      }
      // a leading/middle "**" contributes nothing here; the next concrete
      // segment emits the "zero or more directories" group (see below).
    } else {
      const prevGlobstar = i > 0 && segs[i - 1] === "**";
      if (prevGlobstar) {
        // "**/" before this segment → optional run of directories
        re += isFirst /* unreachable */ ? "" : i - 1 === 0 ? "(?:.*/)?" : "/(?:.*/)?";
      } else if (!isFirst) {
        re += "/";
      }
      re += segToRe(seg);
    }
  }
  return new RegExp("^" + re + "$");
}

const expanded = new Map<string, string[]>();
/** The globs `{a,b}` stands for. Braces without a comma are plain characters, as in a shell. */
export function expandBraces(glob: string): string[] {
  if (!glob.includes("{")) return [glob];
  const known = expanded.get(glob);
  if (known) return known;
  let out = [glob];
  for (;;) {
    const next = out.flatMap((g) => {
      const m = /\{([^{}]*,[^{}]*)\}/.exec(g);
      return m ? m[1]!.split(",").map((alt) => g.slice(0, m.index) + alt + g.slice(m.index + m[0].length)) : [g];
    });
    if (next.length > 1_000) { out = [glob]; break; } // a scope nobody wrote by hand
    if (next.length === out.length && next.every((g, i) => g === out[i])) break;
    out = next;
  }
  if (expanded.size >= 5_000) expanded.clear();
  expanded.set(glob, out);
  return out;
}
/** Whether a glob's braces don't pair up. */
export function braceProblem(glob: string): boolean {
  let depth = 0;
  for (const ch of glob) { if (ch === "{") depth++; else if (ch === "}" && --depth < 0) return true; }
  return depth !== 0;
}

/** A pattern without a folder ("*.sql", "Dockerfile*") as people mean it: in every folder, like in a
 *  .gitignore. For a scope that is being saved; one on record keeps matching what it always did. */
export function inEveryFolder(glob: string): string {
  const out = isExclusion(glob) ? "!" : "", name = glob.slice(out.length);
  return /^[^/]*[*?][^/]*$/.test(name) && !/^\*+$/.test(name) ? `${out}**/${name}` : glob;
}

/** Does a concrete path match a glob? Also returns true when the glob is a bare
 *  directory prefix of the path (so "src/auth" matches "src/auth/x.ts"). */
export function pathMatchesGlob(path: string, glob: string): boolean {
  // No path is this long: a pasted log given as a target would not even compile as a pattern.
  if (glob.length > MAX_PATH_CHARS) return false;
  const p = norm(path);
  if (norm(glob) === p) return true;
  return expandBraces(norm(glob)).some((g) => matches(p, g));
}

/** A scope entry with "!" in front takes files out of the scope. */
export const isExclusion = (glob: string): boolean => glob.startsWith("!");
/** The entries that say what a scope covers, without the ones that take files out. */
export const included = (scope: readonly string[]): readonly string[] => (scope.some(isExclusion) ? scope.filter((g) => !isExclusion(g)) : scope);
/** Does a scope take this path out? An exclusion wins over every other entry, in any order. */
export const leavesOut = (path: string, scope: readonly string[]): boolean => scope.some((g) => isExclusion(g) && pathMatchesGlob(path, g.slice(1)));
/** Does a scope cover this path? The one matcher for every reader of a rule. An empty scope covers
 *  nothing here: a caller that reads it as "every file" asks for that first. */
export const scopeCovers = (path: string, scope: readonly string[]): boolean => scope.some((g) => !isExclusion(g) && pathMatchesGlob(path, g)) && !leavesOut(path, scope);
/** A scope that names no part of the project. Such a rule holds for a file as for any other, and says nothing about a word or a question. */
export const holdsEverywhere = (scope: readonly string[]): boolean => included(scope).some((g) => /^(?:\*\*?\/?)+$/.test(norm(g)));
/** A scope as a person reads it: "src/**, except src/old.ts". */
export function scopeWords(scope: readonly string[]): string {
  const out = scope.filter(isExclusion).map((g) => g.slice(1));
  return included(scope).join(", ") + (out.length ? `, except ${out.join(", ")}` : "");
}

function matches(p: string, g: string): boolean {
  if (g === p) return true;
  const folders = fixedFolders(g);
  // bare-prefix convenience: "src/auth" ~ "src/auth/**"
  if (folders === null) return p.startsWith(g) && (g.endsWith("/") || p[g.length] === "/");
  return p.startsWith(folders) && globToRegExp(g).test(p);
}

/** Do two concrete repo paths identify the same path at different prefix depth?
 * Segment-anchored: `x/scenario.ts` relates to `scenario.ts`, never `io.ts`. */
export function pathsRelated(left: string, right: string): boolean {
  const a = norm(left);
  const b = norm(right);
  return a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`);
}

/** True when `target` is a path the index already knows: an indexed symbol's
 *  exact file, or a path covered by an indexed component's `paths` globs (which
 *  catches symbol-less but indexed files such as README, package manifests,
 *  Dockerfiles). Derived only from already-loaded graph data, never the
 *  filesystem, so the answer cannot depend on untracked working-tree state
 *  (a deleted-but-still-indexed path stays "real"; issue #299). It is therefore
 *  only HALF the "is this a real path" question: a real file with no symbols and
 *  no covering component is invisible here, so callers OR in `isRepoFile` as a
 *  last resort (issue #334) — `HunchStore.isKnownPath` is that composition. */
export function isIndexedPath(target: string, symbolFiles: Iterable<string>, componentPaths: Iterable<readonly string[]>): boolean {
  for (const f of symbolFiles) if (f === target) return true;
  for (const globs of componentPaths) {
    for (const g of globs) if (pathMatchesGlob(target, g)) return true;
  }
  return false;
}

const QUALIFIER_KINDS = new Set(["class", "interface"]);
const MEMBER_KINDS = new Set(["function", "method"]);

/** Resolve the symbols a `target` names, strictly tiered, first non-empty tier
 *  wins: exact id, then exact name, then exact file, then — conditionally —
 *  (only when `target` is NOT a path already known to be real) segment-anchored
 *  suffix. A real file with zero symbols must return [] rather than fall through
 *  to the suffix tier, which would leak an unrelated same-basename file's records
 *  (issues #299/#334). Callers decide what counts as "real": one that ATTRIBUTES
 *  records silently (why(), the pre-edit hook) passes `HunchStore.isKnownPath`, the
 *  wider graph-or-working-tree answer that also covers a file about to be created;
 *  one that NAMES the file it resolved to (resolveNodeIds, structure()) passes the
 *  narrower `isRepoFile`, since glob coverage alone is not existence. */
export function matchSymbolsTiered<S extends { id: string; file: string; name: string; kind?: string }>(target: string, symbols: readonly S[], indexed: boolean): S[] {
  const byId = symbols.find((s) => s.id === target);
  if (byId) return [byId];
  const byName = symbols.filter((s) => s.name === target);
  if (byName.length) return byName;
  const byFile = symbols.filter((s) => s.file === target);
  if (byFile.length) return byFile;
  if (indexed) return [];
  // A qualified name `Mod.fun` / `Class.method` (Elixir `App.Orders.apply`): the
  // function or method named after the LAST dot, in a file that defines the
  // qualifier as a class/module (or interface/protocol). Only those kinds, so a
  // file name (`tsconfig.json`) or a variable's field (`config.schema`) never
  // lands here. Never for a path-shaped target, which the suffix tier below owns.
  // Lookup only, no edge: the member may sit in a module nested in the file.
  const dot = target.lastIndexOf(".");
  if (dot > 0 && dot < target.length - 1 && !/[\\/]/.test(target)) {
    const qualifier = target.slice(0, dot);
    const member = target.slice(dot + 1);
    const files = new Set(symbols
      .filter((s) => s.name === qualifier && QUALIFIER_KINDS.has(s.kind ?? ""))
      .map((s) => s.file));
    const qualified = files.size
      ? symbols.filter((s) => s.name === member && MEMBER_KINDS.has(s.kind ?? "") && files.has(s.file))
      : [];
    if (qualified.length) return qualified;
  }
  return symbols.filter((s) => pathsRelated(s.file, target));
}
