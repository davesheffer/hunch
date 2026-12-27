import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  injectionMode
} from "./shared-D43OX3CA.js";

// src/integrations/keepOut.ts
var KEEP_OUT = "This memory is kept outside this repository. Work by it, but don't put its text in commits, PRs, code comments or public files.";
var NOT_CHECKED = "\u26A0 This project keeps its memory in another repository. Rules kept there were not checked.";
var KIND_OF = { dec: "decisions", con: "constraints", bug: "bugs", fnd: "findings", tht: "thoughts" };
var idsIn = (text) => [...new Set(text.match(/\b(?:dec|con|bug|fnd|tht)_[a-z0-9_]+/g) ?? [])];
function showsOverlayMemory(store, text) {
  return !!store?.privateDir && idsIn(text).some((id) => store.hasPrivateRecordFile(KIND_OF[id.slice(0, 3)], id));
}
function overlayNote(store, text) {
  if (!store.privateDir || store.unified || store.memoryOverlayDir) return "";
  const own = idsIn(text).filter((id) => store.hasPrivateRecordFile(KIND_OF[id.slice(0, 3)], id) && !store.json.get(KIND_OF[id.slice(0, 3)], id));
  return own.length ? `Private, not in this repository's memory: ${own.join(", ")}.` : "";
}
function withKeepOut(store, session, text) {
  if (!text || !showsOverlayMemory(store, text) || injectionMode(session, "keep-out", KEEP_OUT) === "delta") return text;
  return `${text}

${KEEP_OUT}`;
}

export {
  KEEP_OUT,
  NOT_CHECKED,
  showsOverlayMemory,
  overlayNote,
  withKeepOut
};
