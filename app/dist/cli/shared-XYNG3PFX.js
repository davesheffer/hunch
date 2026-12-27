import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);

// src/core/ids.ts
import { createHash } from "node:crypto";
function shortHash(input, len = 10) {
  return createHash("sha1").update(input).digest("hex").slice(0, len);
}
function sha1(input) {
  return "sha1:" + createHash("sha1").update(input).digest("hex");
}
function symbolId(file, name, kind) {
  return "sym_" + shortHash(`${file}::${name}::${kind}`);
}
function componentId(name) {
  return "cmp_" + shortHash(name.toLowerCase());
}
function edgeId(from, to, type) {
  return "edge_" + shortHash(`${from}->${to}:${type}`);
}
function resourceId(kind, naturalKey) {
  const normalizedKind = kind.trim().toLowerCase();
  const normalizedKey = naturalKey.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  return `${normalizedKind}:${normalizedKey}`;
}
function resourceRelationshipId(from, to, type) {
  return edgeId(from, to, type);
}
function decisionId(seed) {
  return "dec_" + shortHash(seed);
}
function bugId(seed) {
  return "bug_" + shortHash(seed);
}
function runbookId(seed) {
  return "rb_" + shortHash(seed.trim().toLowerCase());
}
function constraintId(statement) {
  return "con_" + shortHash(statement.trim().toLowerCase());
}
function findingId(title) {
  return "fnd_" + shortHash(title.trim().toLowerCase());
}
function thoughtId(question, who, clone) {
  return "tht_" + shortHash(`${question}\0${who.trim().toLowerCase()}\0${clone}`);
}

// src/core/canonicalOrder.ts
function compareCodeUnits(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

export {
  shortHash,
  sha1,
  symbolId,
  componentId,
  edgeId,
  resourceId,
  resourceRelationshipId,
  decisionId,
  bugId,
  runbookId,
  constraintId,
  findingId,
  thoughtId,
  compareCodeUnits
};
