/** Memory can live outside the code repository: private, or a team's separate store beside public
 *  code. The assistant that reads it also writes the commit messages, so it is told, once, that the
 *  text stays out of them. */
import { injectionMode } from "../core/hookcache.js";
import type { HunchStore } from "../store/hunchStore.js";
import type { EntityKind } from "../core/types.js";

export const KEEP_OUT = "This memory is kept outside this repository. Work by it, but don't put its text in commits, PRs, code comments or public files.";

/** Said by a `--public-only` check, so that its pass is not taken for a full one. The guard
 *  workflow (ciAction.ts) looks for this exact line. */
export const NOT_CHECKED = "⚠ This project keeps its memory in another repository. Rules kept there were not checked.";

const KIND_OF: Record<string, EntityKind> = { dec: "decisions", con: "constraints", bug: "bugs", fnd: "findings", tht: "thoughts" };

const idsIn = (text: string): string[] => [...new Set(text.match(/\b(?:dec|con|bug|fnd|tht)_[a-z0-9_]+/g) ?? [])];

/** Whether `text` hands over a record that lives only in the overlay. Reads file names, no record. */
export function showsOverlayMemory(store: HunchStore | null | undefined, text: string): boolean {
  return !!store?.privateDir && idsIn(text).some((id) => store.hasPrivateRecordFile(KIND_OF[id.slice(0, 3)]!, id));
}

/** Which records in `text` are the overlay's, where public ones stand beside them; else "". */
export function overlayNote(store: HunchStore, text: string): string {
  if (!store.privateDir || store.unified || store.memoryOverlayDir) return "";
  const own = idsIn(text).filter((id) => store.hasPrivateRecordFile(KIND_OF[id.slice(0, 3)]!, id) && !store.json.get(KIND_OF[id.slice(0, 3)]!, id));
  return own.length ? `Private, not in this repository's memory: ${own.join(", ")}.` : "";
}

/** `text` with the line, the first time a session is shown such memory. */
export function withKeepOut(store: HunchStore | null | undefined, session: string | undefined, text: string): string {
  if (!text || !showsOverlayMemory(store, text) || injectionMode(session, "keep-out", KEEP_OUT) === "delta") return text;
  return `${text}\n\n${KEEP_OUT}`;
}
