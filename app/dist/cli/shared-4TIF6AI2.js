import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  refreshExportsAfterMove
} from "./shared-4XCIRMXV.js";
import {
  GROUNDING_DOC_PATHS,
  refreshExistingGrounding,
  renderedRules,
  stripManagedSection
} from "./shared-D43OX3CA.js";
import {
  foreignRepoEnv,
  gitTrackedPaths,
  memoryPolicy,
  memoryPolicyProblem,
  readConfig
} from "./shared-NIY4H23U.js";
import {
  ENTITY_KINDS,
  sameCanonical
} from "./shared-HMA7YFDM.js";
import {
  hunchPaths
} from "./shared-RMPEXU5T.js";

// src/integrations/movedRecords.ts
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
function privateOnlyIds(store, kind) {
  const open = new Set(store.recsInHome(kind, "public").map((r) => r.id));
  return store.recsInHome(kind, "private").map((r) => r.id).filter((id) => !open.has(id));
}
function auditDocs(root, ids) {
  const out = { failed: [], published: [] };
  const shown = (text) => renderedRules(text).map((rule) => rule.id).filter((id) => ids.has(id));
  for (const path of GROUNDING_DOC_PATHS) {
    const doc = join(path);
    const file = join(root, doc);
    if (!existsSync(file)) continue;
    try {
      const text = readFileSync(file, "utf8");
      const all = shown(text);
      const outside = shown(stripManagedSection(text));
      if (all.length) out.published.push({ doc, ids: [...new Set(all)], inBlock: all.length > outside.length, outside: outside.length > 0 });
    } catch (error) {
      out.failed.push({ doc, error: error.message });
    }
  }
  return out;
}
function generatedNaming(root, ids) {
  if (!ids.length) return [];
  const names = (text, id) => text.split(id).some((after, i, parts) => i > 0 && !/\w$/.test(parts[i - 1]) && !/^\w/.test(after));
  try {
    return execFileSync("git", ["-C", root, "-c", "grep.fullName=false", "grep", "--no-color", "--untracked", "-lzF", "-e", "<!-- hunch:generated", "-e", "<!-- hunch:wiki ", "--", "*.md", "*.html", ":(exclude).hunch"], {
      encoding: "utf8",
      env: foreignRepoEnv(process.env),
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 64 * 1024 * 1024
    }).split("\0").filter(Boolean).filter((file) => {
      const text = readFileSync(join(root, file), "utf8");
      return /<!-- hunch:(?:generated|wiki )/.test(text.slice(0, 1e3)) && ids.some((id) => names(text, id));
    });
  } catch (error) {
    return error.status === 1 ? [] : null;
  }
}
function refreshGroundingAfterMove(root, store, moved) {
  const rules = new Set(privateOnlyIds(store, "constraints"));
  const only = moved ? void 0 : new Set(auditDocs(root, rules).published.filter((p) => p.inBlock).map((p) => p.doc));
  const failed = [];
  const changed = refreshExistingGrounding(root, store, { force: true, failed, only });
  const after = auditDocs(root, rules);
  const ids = ["decisions", "bugs", "findings", "runbooks"].flatMap((kind) => privateOnlyIds(store, kind));
  return {
    changed,
    failed: [...failed, ...after.failed.filter((f) => !failed.some((g) => g.doc === f.doc))],
    published: after.published,
    generated: generatedNaming(root, [...rules, ...ids])
  };
}

// src/integrations/homePolicy.ts
import { basename } from "node:path";
function moveToOverlay(store, { dryRun = false, log = () => {
} } = {}) {
  const moved = [];
  let conflicts = 0, leftovers = 0, skipped = 0;
  for (const kind of ENTITY_KINDS) {
    if (store.memoryPolicy.publicKinds.has(kind)) continue;
    const deleted = [];
    const seen = /* @__PURE__ */ new Set();
    for (const record of store.json.loadAll(kind)) {
      const id = record.id;
      if (seen.has(id)) continue;
      seen.add(id);
      if (!store.json.isSafeRecordId(kind, id)) {
        log(`conflict: ${kind} ${id} has an unsafe id no file name can hold \u2014 kept it; give it a safe id by hand, then re-run`);
        conflicts++;
        continue;
      }
      if (store.json.isSingleFileKind(kind)) {
        let entries;
        try {
          entries = store.json.rawIdCount(kind, id);
        } catch {
        }
        if (entries !== 1) {
          log(`conflict: ${kind} ${id} ${entries === void 0 ? "is in a public index that could not be read" : `is held by ${entries} public index entries`} \u2014 kept them all; leave one by hand, then re-run`);
          conflicts++;
          continue;
        }
      }
      const existing = store.getPrivateRec(kind, id);
      let unreadable;
      try {
        unreadable = !existing && store.hasPrivateRecordFile(kind, id);
      } catch {
        unreadable = true;
      }
      const tombstone = unreadable && !existing && store.hasPrivateTombstone(kind, id);
      if (unreadable || existing && !sameCanonical(existing, record)) {
        log(`conflict: ${kind} ${id} ${tombstone ? "was deleted by a merge (0-byte tombstone in the overlay); remove the tombstone to restore it" : unreadable ? "has an overlay file the loader could not read" : "differs between the public store and the overlay"} \u2014 kept both; reconcile by hand, then re-run`);
        conflicts++;
        continue;
      }
      if (dryRun) {
        if (!store.json.hasRecordFile(kind, id)) {
          log(`leftover: ${kind} ${id} is held only by a misnamed public file \u2014 moving it would leave it public; rename or delete that file by hand, then re-run`);
          leftovers++;
          continue;
        }
        log(`would move ${kind} ${id}`);
        moved.push(id);
        continue;
      }
      try {
        if (!existing) store.putPrivate(kind, record, { asIs: true });
        store.json.delete(kind, id);
      } catch (error) {
        log(`conflict: ${kind} ${id} could not be moved: ${error.message} \u2014 kept the public copy; re-run`);
        conflicts++;
        continue;
      }
      deleted.push(id);
    }
    const loaded = store.json.loadAll(kind);
    const stillPublic = new Set(loaded.map((r) => r.id));
    for (const id of deleted) {
      if (stillPublic.has(id)) {
        log(store.json.isSingleFileKind(kind) ? `leftover: ${kind} ${id} is in the overlay, but the public index still holds it \u2014 check it matches, remove it from the index by hand, then re-run` : `leftover: ${kind} ${id} is in the overlay, but a misnamed public file still holds it \u2014 check it matches, delete it by hand, then re-run`);
        leftovers++;
        continue;
      }
      log(`moved ${kind} ${id} \u2192 overlay`);
      moved.push(id);
    }
    let unloaded;
    try {
      unloaded = store.json.rawRecordCount(kind) - loaded.length;
    } catch (error) {
      log(`\u26D4 ${kind}: could not count the public files: ${error.message}`);
      unloaded = 1;
    }
    if (unloaded > 0) {
      log(`\u26D4 ${kind}: ${unloaded} public file(s) the loader skipped stay public (see the warnings above) \u2014 fix or remove them by hand, then re-run`);
      skipped += unloaded;
    }
  }
  return { moved, conflicts, leftovers, skipped };
}
function moveCameBack(store, root) {
  const paths = hunchPaths(root);
  if (!store.privateDir || store.workingPrivately || memoryPolicyProblem(paths) || memoryPolicy(readConfig(paths)).home !== "overlay") return null;
  const committed = new Set(gitTrackedPaths(root, [".hunch"]).map((file) => basename(file, ".json")));
  const { moved, conflicts, leftovers, skipped } = moveToOverlay(store), left = conflicts + leftovers + skipped;
  if (!moved.length && !left) return null;
  const docs = moved.length ? [...refreshGroundingAfterMove(root, store, true).changed, ...refreshExportsAfterMove(store, root).changed] : [];
  const few = (ids) => ids.slice(0, 5).join(", ") + (ids.length > 5 ? ` and ${ids.length - 5} more` : "");
  const waited = moved.filter((id) => !committed.has(id)), back = moved.filter((id) => committed.has(id)), n = back.length;
  const took = waited.length ? `Took ${waited.length} record${waited.length === 1 ? "" : "s"} that waited here for a commit into the memory outside this repository: ${few(waited)}` : null;
  if (!n) return { did: took, needs: left ? leftBehind(left) : null };
  return {
    did: n ? `${took ? `${took}. ` : ""}Moved ${n} record${n === 1 ? "" : "s"} that an older branch brought back out of this repository again: ${few(back)}. Commit the deleted files${docs.length ? ` and ${docs.join(", ")}` : ""}; what was pushed stays readable in Git's history` : null,
    needs: left ? leftBehind(left) : null
  };
}
var leftBehind = (left) => `${left} record${left === 1 ? "" : "s"} an older branch brought back ${left === 1 ? "is" : "are"} still in this repository, because the memory holds another version or the file can't be read. See which: hunch memory-policy migrate`;

export {
  refreshGroundingAfterMove,
  moveToOverlay,
  moveCameBack
};
