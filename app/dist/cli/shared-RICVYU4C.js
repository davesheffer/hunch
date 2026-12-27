import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);

// src/integrations/optout.ts
import { existsSync, lstatSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
var OPT_OUT_FILE = ".hunch-removed";
function isOptedOut(root) {
  try {
    return lstatSync(join(root, OPT_OUT_FILE)).isFile();
  } catch {
    return false;
  }
}
function optOutMarkerAt(start, opts = {}) {
  let found = null;
  for (let dir = resolve(start); ; ) {
    if (!found && isOptedOut(dir)) {
      found = join(dir, OPT_OUT_FILE);
      if (!opts.withinRepo) return found;
    }
    if (existsSync(join(dir, ".git"))) return found;
    const parent = dirname(dir);
    if (parent === dir) return opts.withinRepo ? null : found;
    dir = parent;
  }
}

export {
  OPT_OUT_FILE,
  isOptedOut,
  optOutMarkerAt
};
