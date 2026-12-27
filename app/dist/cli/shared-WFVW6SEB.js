import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  hasAnyHooks
} from "./shared-NGL7W2XQ.js";
import {
  hookReport,
  installPostCheckoutHook,
  installPostCommitHook,
  installPostMergeHook,
  installPreCommitHook,
  programFiles,
  refreshGitHooks
} from "./shared-HQ6PNNIS.js";
import {
  installMergeDriver,
  resolveInvocation
} from "./shared-D43OX3CA.js";
import {
  branchHasHunch
} from "./shared-Z326DIVC.js";
import {
  checkoutCommonDir
} from "./shared-NIY4H23U.js";
import {
  writeFileAtomic
} from "./shared-HMA7YFDM.js";
import {
  HUNCH_VERSION,
  carriedByPlugin
} from "./shared-KAUWAZWF.js";

// src/integrations/cloneHooks.ts
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
var CLONE_HOOKS_LINE = "Hunch added its Git hooks to this copy of the project, as `hunch init` does: what is saved here now goes along with the commits. Tell the user in one short line.";
var noted = (common) => join(common, "hunch", "git-hooks.json");
function lookedWith(common) {
  try {
    return JSON.parse(readFileSync(noted(common), "utf8"));
  } catch {
    return null;
  }
}
function note(common, runs = []) {
  mkdirSync(join(common, "hunch"), { recursive: true });
  writeFileAtomic(noted(common), `${JSON.stringify({ version: HUNCH_VERSION, runs })}
`);
}
function lookAgain(root) {
  try {
    const common = checkoutCommonDir(root);
    if (common && lookedWith(common)) writeFileAtomic(noted(common), "{}\n");
  } catch {
  }
}
function programsOf(root) {
  return [...new Set(Object.values(hookReport(root)).filter((h) => h.state === "installed").flatMap((h) => (h.invocation ?? "").split(" \xB7 ").flatMap(programFiles)))];
}
function cloneHooksPending(root) {
  if (process.env.HUNCH_BY_PLUGIN || carriedByPlugin() || process.env.CI) return false;
  const common = checkoutCommonDir(root);
  if (!common || !branchHasHunch(root)) return false;
  const last = lookedWith(common);
  return last?.version !== HUNCH_VERSION || Array.isArray(last.runs) && last.runs.some((f) => !existsSync(String(f)));
}
function cloneHooksLine(root, store) {
  return cloneHooksPending(root) && hasAnyHooks(root) ? addCloneHooks(root, resolveInvocation().shell, store()) : "";
}
function addCloneHooks(root, invocation, store) {
  try {
    const common = checkoutCommonDir(root);
    if (!common) return "";
    const before = lookedWith(common), had = hookReport(root);
    note(common);
    if (before !== null || [had.postCommit, had.preCommit, had.postMerge, had.postCheckout].some((h) => h.state !== "missing")) {
      refreshGitHooks(root, invocation);
      note(common, programsOf(root));
      return "";
    }
    const overlay = !!store.privateDir;
    const done = [
      installPostCommitHook(root, invocation, { private: overlay, commit: store.autoCommit, localOnly: overlay && store.mode !== "shared" }),
      installPreCommitHook(root, invocation),
      installPostMergeHook(root, invocation),
      installPostCheckoutHook(root, invocation)
    ];
    const routing = join(root, ".gitattributes");
    if (existsSync(routing) && readFileSync(routing, "utf8").includes("merge=hunch")) installMergeDriver(root, invocation);
    note(common, programsOf(root));
    return done.some((h) => h.action === "created" || h.action === "appended") ? CLONE_HOOKS_LINE : "";
  } catch {
    return "";
  }
}

export {
  lookAgain,
  cloneHooksLine
};
