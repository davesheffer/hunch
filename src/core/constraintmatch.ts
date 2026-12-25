/** What a constraint's content check forbids. changeContent.ts judges a change against it.
 *
 *  A constraint can forbid, in precision order:
 *   - deps:     an external import (matched against the PARSED import set, so a comment
 *               or a string literal that merely names the module can't trip it; a
 *               submodule import like "lodash/groupBy" is caught by "lodash").
 *   - symbols:  an identifier added in scoped code (whole-word, comments stripped).
 *   - patterns: a line regex (lint-grade last resort; comments stripped, strings kept).
 *
 *  Deciding a violation by CONTENT is verifiable per commit, so a content-matched
 *  invariant is immune to file-change "staleness" and keeps its teeth across the file's
 *  whole life. The same matcher backs the Veto Guard's tripwires (one matcher, audited
 *  once). */

export interface Forbids {
  deps: string[];
  symbols: string[];
  patterns: string[];
}

export interface ForbidMatch {
  tier: "dep" | "symbol" | "pattern";
  evidence: string[];
}

const EMPTY: Forbids = { deps: [], symbols: [], patterns: [] };

/** A constraint's effective forbids: its structured `forbids` plus a legacy `--match`
 *  regex folded into the pattern tier (back-compat with v0.35). null when it has none. */
export function effectiveForbids(c: { forbids?: Forbids | null; match?: string | null }): Forbids | null {
  const base = c.forbids ?? EMPTY;
  const patterns = c.match ? [...base.patterns, c.match] : base.patterns;
  const f: Forbids = { deps: base.deps, symbols: base.symbols, patterns };
  return f.deps.length || f.symbols.length || f.patterns.length ? f : null;
}

/** Best-effort: derive a forbidden DEP from a natural-language rule like "never import
 *  lodash" / "don't use the axios package" — so the seamless capture path (a human
 *  correction → enforced constraint) mints a PRECISE matcher, not a scope-only rule that
 *  goes stale. Conservative: only fires on an explicit import/require verb + a
 *  module-shaped token; returns null otherwise (caller falls back to scope-only). */
export function deriveForbids(rule: string, knownDeps?: readonly string[]): Forbids | null {
  // Derive ONLY from a NEGATIVE rule with an UNAMBIGUOUS import verb. "use"/"add" are
  // deliberately excluded: "don't use react hooks" names hooks, not react, and "never use
  // synchronous fs" names no dependency at all — over-deriving there mints a wrong or
  // never-firing rule on the seamless path. Under-deriving is safe (caller falls back to a
  // scope-only rule + the "add --forbid-dep" warning); over-deriving is not.
  if (!/\b(never|don'?t|do\s+not|avoid|stop|without|ban|banned|forbid|forbidden|prohibit|not\s+allowed|no\s+longer)\b/i.test(rule)) return null;
  const m = rule.match(/\b(?:import(?:ing)?|requir(?:e|ing)|depend(?:s|ing)?\s+on)\s+(?:from\s+|the\s+)?["'`]?(@?[a-z0-9][\w.@/-]*)["'`]?/i);
  if (!m || !m[1]) return null;
  const dep = m[1].replace(/[).,;:'"`]+$/, "").toLowerCase();
  if (!dep || dep.length < 2 || /\s/.test(dep) || STOP_TOKENS.has(dep)) return null;
  // When the caller can supply the repo's real dependencies, only auto-mint a matcher for a
  // dep that ACTUALLY exists — so a typo or a non-dependency concept ("never import the old
  // helper") doesn't silently create a never-firing rule. Submodule-aware both ways. No list
  // supplied (no/unreadable package.json) → skip validation rather than reject everything.
  if (knownDeps && knownDeps.length) {
    const ok = knownDeps.some((d) => {
      const k = d.toLowerCase();
      return k === dep || dep.startsWith(`${k}/`) || k.startsWith(`${dep}/`);
    });
    if (!ok) return null;
  }
  return { deps: [dep], symbols: [], patterns: [] };
}

// English words a forbid-verb might grab that are never a dependency.
const STOP_TOKENS = new Set([
  "strict", "this", "that", "it", "them", "the", "a", "an", "any", "async", "await",
  "const", "let", "var", "new", "type", "types", "care", "caution", "again", "anything",
]);
