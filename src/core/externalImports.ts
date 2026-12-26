import { edgeId, shortHash } from "./ids.js";
import type { Edge } from "./types.js";

/** Canonical package identity for a static module specifier. Relative, absolute,
 * package-import-map (#), and URL-like specifiers are repository/runtime-local
 * and deliberately outside the external-dependency evaluator. */
export function externalPackage(specifier: string): string | null {
  const value = specifier.trim();
  if (!value || value.startsWith(".") || value.startsWith("/") || value.startsWith("#") || /^[a-z]+:\/\//i.test(value)) return null;
  if (value.startsWith("node:")) return /^node:[A-Za-z0-9_./-]+$/.test(value) ? value : null;
  if (value.startsWith("@")) {
    const [scope, name] = value.split("/");
    return scope && name ? `${scope}/${name}` : null;
  }
  return value.split("/")[0] || null;
}

/** Virtual graph target for an external package. It is intentionally not a
 * Component record: package facts stay a bounded evaluator layer and do not
 * inflate the human-curated component graph. */
export function externalImportNodeId(specifier: string): string | null {
  const dependency = externalPackage(specifier);
  return dependency ? `ext_${shortHash(dependency)}` : null;
}

/** Where a file's external imports start. An import belongs to the file, so the graph keeps it once, not once for every
 *  symbol in the file. */
export const importingFileId = (file: string): string => `file_${shortHash(file)}`;

/** The same edges with each file's external imports on every symbol of that file: the form policies and conformance
 *  checks reason over, since both name a symbol as their subject. */
export function withFileImports(symbols: readonly { id: string; file: string }[], edges: Edge[]): Edge[] {
  if (!edges.some((e) => e.from.startsWith("file_"))) return edges;
  const byFile = new Map<string, string[]>();
  for (const { id, file } of symbols) {
    const key = importingFileId(file), ids = byFile.get(key);
    if (ids) ids.push(id); else byFile.set(key, [id]);
  }
  for (const ids of byFile.values()) ids.sort();
  return edges.flatMap((e) => (e.from.startsWith("file_") ? (byFile.get(e.from) ?? []).map((from) => ({ ...e, id: edgeId(from, e.to, e.type), from })) : [e]));
}
