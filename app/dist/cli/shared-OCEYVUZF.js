import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  isHumanConfirmed
} from "./shared-5TTIZPL7.js";

// src/core/migrate.ts
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
var SCHEMA_VERSION = 4;
var BASELINE_VERSION = 1;
var MIGRATIONS = [
  {
    // v2: bi-temporal valid-time on decisions + constraints (Time-Travel Memory).
    // Backfill new fields from each record's existing date so a v1 graph migrates
    // losslessly — no record is dropped, and `valid_from` is populated BEFORE the
    // Zod pass. Defensive: input is untrusted JSON.
    version: 2,
    kinds: ["decisions", "constraints"],
    description: "Add valid_from/valid_to/superseded_by/retired (decisions) and status/valid_from/valid_to (constraints)",
    up(kind, raw) {
      if (kind === "decisions") {
        const date = typeof raw.date === "string" ? raw.date : "";
        if (raw.valid_from === void 0) raw.valid_from = date;
        if (raw.valid_to === void 0) raw.valid_to = null;
        if (raw.superseded_by === void 0) raw.superseded_by = null;
        if (raw.retired === void 0) raw.retired = { symbols: [], deps: [] };
      } else if (kind === "constraints") {
        if (raw.status === void 0) raw.status = "active";
        if (raw.valid_to === void 0) raw.valid_to = null;
      }
      return raw;
    }
  },
  {
    // v3: Engineering Landscape resources reuse the existing graph. Existing
    // edges are explicitly identified as legacy graph edges before the expanded
    // relationship schema is validated; newly written resource relationships use
    // hunch.resource-relationship/1 and keep their currentness/metadata.
    version: 3,
    kinds: ["edges"],
    description: "Version existing graph edges before adding Engineering Landscape resources and relationships",
    up(kind, raw) {
      if (kind === "edges") {
        if (raw.schema === void 0) raw.schema = "hunch.edge/1";
        if (raw.environment === void 0) raw.environment = null;
        if (raw.metadata === void 0) raw.metadata = {};
      }
      return raw;
    }
  },
  {
    // v4: rule lifecycle (draft/challenge) + session/run provenance. Never changes status.
    version: 4,
    kinds: ["decisions", "constraints"],
    description: "Add source_session/source_run (decisions, constraints) and challenge (constraints)",
    up(kind, raw) {
      if (kind !== "decisions" && kind !== "constraints") return raw;
      if (raw.source_session === void 0) raw.source_session = null;
      if (raw.source_run === void 0) raw.source_run = null;
      if (kind === "constraints" && raw.challenge === void 0) raw.challenge = null;
      return raw;
    }
  }
];
function readManifest(paths) {
  if (!existsSync(paths.manifest)) return { schema_version: BASELINE_VERSION };
  try {
    const m = JSON.parse(readFileSync(paths.manifest, "utf8"));
    const v = typeof m.schema_version === "number" && Number.isInteger(m.schema_version) ? m.schema_version : BASELINE_VERSION;
    return { schema_version: v };
  } catch {
    return { schema_version: BASELINE_VERSION };
  }
}
function writeManifest(paths, version = SCHEMA_VERSION) {
  mkdirSync(dirname(paths.manifest), { recursive: true });
  writeFileAtomic(paths.manifest, JSON.stringify({ schema_version: version }, null, 2) + "\n");
}
function migrateRaw(kind, raw, fromVersion, migrations = MIGRATIONS, toVersion = SCHEMA_VERSION) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const steps = migrations.filter((m) => m.version > fromVersion && m.version <= toVersion && (!m.kinds || m.kinds.includes(kind)));
  if (steps.length === 0) return raw;
  let rec = structuredClone(raw);
  for (const m of steps.sort((a, b) => a.version - b.version)) rec = m.up(kind, rec);
  return rec;
}
function hasPendingMigration(kind, fromVersion, migrations = MIGRATIONS, toVersion = SCHEMA_VERSION) {
  return migrations.some((m) => m.version > fromVersion && m.version <= toVersion && (!m.kinds || m.kinds.includes(kind)));
}

// src/core/jsonc.ts
var withoutBom = (raw) => raw.replace(/^\uFEFF/, "");
var keepBom = (before, next) => before.startsWith("\uFEFF") ? `\uFEFF${next}` : next;
function parseJsonc(raw) {
  raw = withoutBom(raw);
  let withoutComments = "";
  let inString = false;
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index];
    const next = raw[index + 1];
    if (inString) {
      withoutComments += char;
      if (char === "\\") {
        withoutComments += next ?? "";
        index += 1;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
      withoutComments += char;
      continue;
    }
    if (char === "/" && next === "/") {
      while (index < raw.length && raw[index] !== "\n" && raw[index] !== "\r") index += 1;
      withoutComments += "\n";
      continue;
    }
    if (char === "/" && next === "*") {
      index += 2;
      while (index < raw.length && !(raw[index] === "*" && raw[index + 1] === "/")) index += 1;
      if (index >= raw.length) throw new SyntaxError("unterminated JSONC block comment");
      index += 1;
      withoutComments += " ";
      continue;
    }
    withoutComments += char;
  }
  let normalized = "";
  inString = false;
  let escaped = false;
  for (let index = 0; index < withoutComments.length; index += 1) {
    const char = withoutComments[index];
    if (inString) {
      normalized += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      normalized += char;
      continue;
    }
    if (char === ",") {
      let cursor = index + 1;
      while (cursor < withoutComments.length && /\s/.test(withoutComments[cursor])) cursor += 1;
      if (withoutComments[cursor] === "}" || withoutComments[cursor] === "]") {
        const previous = normalized.trimEnd().at(-1);
        if (previous && !"[{,:".includes(previous)) continue;
      }
    }
    normalized += char;
  }
  return JSON.parse(normalized);
}

// src/core/approvers.ts
var ADDRESS = /^(?:\*@[^\s@*,;]+\.[^\s@*,;]+|[^\s@*,;]+@[^\s@*,;]+)$/;
function approverEntry(raw) {
  const entry = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return ADDRESS.test(entry) ? entry : null;
}
var HOW = 'it has to look like "approvers": ["dana@example.com", "*@company.com"]';
function approversIn(text) {
  if (text === null) return null;
  let config;
  try {
    config = JSON.parse(withoutBom(text));
  } catch {
    return /"approvers?"/i.test(text) ? { list: [], problem: ".hunch/config.json can't be read, and it names approvers" } : null;
  }
  if (!config || typeof config !== "object" || Array.isArray(config)) return null;
  if (!("approvers" in config)) {
    const meant = Object.keys(config).find((key) => /^approvers?$/i.test(key));
    return meant ? { list: [], problem: `.hunch/config.json has "${meant}", but the setting is called "approvers"` } : null;
  }
  const raw = config.approvers;
  if (!Array.isArray(raw) || !raw.length) return { list: [], problem: `"approvers" in .hunch/config.json names nobody; ${HOW}` };
  const list = [...new Set(raw.map(approverEntry).filter((e) => e !== null))];
  const bad = raw.filter((e) => approverEntry(e) === null);
  return { list, ...bad.length ? { problem: `"approvers" in .hunch/config.json has ${bad.map((b) => JSON.stringify(b)).join(", ")}; ${HOW}` } : {} };
}
function mayApprove(approvers, email) {
  if (!approvers) return true;
  const me = (email ?? "").trim().toLowerCase();
  return !!approverEntry(me) && !me.startsWith("*") && approvers.list.some((e) => e.startsWith("*") ? me.endsWith(e.slice(1)) : e === me);
}
var NAMED = 3;
function whoApproves({ list }) {
  const names = list.map((e) => e.startsWith("*@") ? `anyone at ${e.slice(2)}` : e);
  const shown = names.length > NAMED ? [...names.slice(0, NAMED), `${names.length - NAMED} more`] : names;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} or ${shown.at(-1)}` : shown[0] ?? "nobody";
}
function notAnApprover(approvers, email) {
  if (!approvers.list.length) return `nobody can sign for this project until its list of approvers is mended: ${approvers.problem}`;
  return `${whoApproves(approvers)} ${approvers.list.length === 1 ? "signs" : "sign"} for this project, and Git here ${email ? `says ${email}` : "knows no e-mail address"}`;
}
var MARK = /^signed-off-by: (\S+) (\d{4}-\d\d-\d\dT\S+)$/;
var isSignoffMark = (line) => MARK.test(line);
function signedOffBy(rec) {
  return rec.provenance.evidence.map((e) => MARK.exec(e)).filter((m) => m !== null).map((m) => ({ email: m[1], at: m[2] })).sort((a, b) => a.at.localeCompare(b.at)).at(-1) ?? null;
}
var withoutSignoffMark = (evidence) => evidence.filter((e) => !isSignoffMark(e));
var signing = null;
function signAs(email) {
  signing = email ? { email, at: (/* @__PURE__ */ new Date()).toISOString() } : null;
}
function signingAs(email, work) {
  const before = signing;
  signAs(email);
  try {
    return work();
  } finally {
    signing = before;
  }
}
function withSignoffMark(kind, record) {
  if (!signing || kind !== "constraints" && kind !== "decisions") return record;
  const rec = record, kept = withoutSignoffMark(rec.provenance.evidence ?? []);
  const closed = !!rec.valid_to || /^(?:retired|rejected|superseded)$/.test(rec.status ?? "");
  if (closed || isHumanConfirmed(rec.provenance.source)) kept.push(`signed-off-by: ${signing.email} ${signing.at}`);
  return { ...rec, provenance: { ...rec.provenance, evidence: kept } };
}

// src/core/safeRepoFile.ts
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync
} from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
var MAX_REPO_SOURCE_FILE_BYTES = 8 * 1024 * 1024;
function createRepoFileBufferReader(root, options = {}) {
  const lexicalRoot = resolve(root);
  const canonicalRoot = realpathSync(lexicalRoot);
  const maxBytes = options.maxBytes ?? MAX_REPO_SOURCE_FILE_BYTES;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError("maxBytes must be a non-negative safe integer");
  }
  return (file) => {
    let descriptor;
    try {
      const target = isAbsolute(file) ? resolve(file) : resolve(lexicalRoot, file);
      const lexicalRelative = relative(lexicalRoot, target);
      if (!lexicalRelative || lexicalRelative === ".." || lexicalRelative.startsWith(`..${sep}`) || isAbsolute(lexicalRelative)) return null;
      const before = lstatSync(target);
      if (!before.isFile() || before.isSymbolicLink()) return null;
      const canonicalTarget = realpathSync(target);
      const canonicalRelative = relative(canonicalRoot, canonicalTarget);
      if (!canonicalRelative || canonicalRelative === ".." || canonicalRelative.startsWith(`..${sep}`) || isAbsolute(canonicalRelative) || canonicalTarget !== resolve(canonicalRoot, lexicalRelative)) {
        return null;
      }
      descriptor = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW);
      const opened = fstatSync(descriptor);
      const after = lstatSync(target);
      if (!opened.isFile() || !after.isFile() || after.isSymbolicLink() || opened.size > maxBytes || opened.dev !== before.dev || opened.ino !== before.ino || after.dev !== opened.dev || after.ino !== opened.ino || realpathSync(target) !== canonicalTarget) {
        return null;
      }
      const bytes = Buffer.allocUnsafe(opened.size);
      let offset = 0;
      while (offset < bytes.length) {
        const read = readSync(descriptor, bytes, offset, bytes.length - offset, offset);
        if (read === 0) break;
        offset += read;
      }
      return bytes.subarray(0, offset);
    } catch {
      return null;
    } finally {
      if (descriptor !== void 0) closeSync(descriptor);
    }
  };
}
function createRepoFileReader(root, options = {}) {
  const read = createRepoFileBufferReader(root, options);
  return (file) => read(file)?.toString("utf8") ?? null;
}

export {
  SCHEMA_VERSION,
  BASELINE_VERSION,
  readManifest,
  writeManifest,
  migrateRaw,
  hasPendingMigration,
  withoutBom,
  keepBom,
  parseJsonc,
  approverEntry,
  approversIn,
  mayApprove,
  whoApproves,
  notAnApprover,
  isSignoffMark,
  signedOffBy,
  withoutSignoffMark,
  signAs,
  signingAs,
  withSignoffMark,
  MAX_REPO_SOURCE_FILE_BYTES,
  createRepoFileBufferReader,
  createRepoFileReader
};
