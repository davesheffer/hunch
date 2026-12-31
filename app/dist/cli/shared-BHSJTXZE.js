import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  replacedHistory,
  unpushedMemory
} from "./shared-IY3PERCQ.js";

// src/integrations/replacedHistory.ts
import { dirname } from "node:path";
function replacedHistoryNote(hunchDir, mode) {
  const now = replacedHistory(hunchDir);
  if (!now) return "";
  const repo = JSON.stringify(dirname(hunchDir)), n = unpushedMemory(hunchDir), sync = `hunch ${mode === "shared" ? "shared" : "private"} --sync`;
  const how = now.base ? `run these one at a time: git -C ${repo} branch hunch-before-rewrite ; git -C ${repo} rebase --onto ${now.remote} ${now.base} ; ${sync}` : `Hunch doesn't know the last commit both had, so compare the two first: git -C ${repo} log ${now.remote}`;
  return `The memory repository's history was replaced (force-push), so Hunch stopped syncing with it: no news arrives here${n ? `, and ${n} memory commit(s) wait on this machine` : ""}. Nothing here is lost. Ask the team whether it was meant. If not, whoever did it puts the old history back${now.related ? `, or keep both with: git -C ${repo} merge ${now.remote}` : ""}. If so, ${how}`;
}

export {
  replacedHistoryNote
};
