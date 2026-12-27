import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);
import {
  OPT_OUT_FILE,
  isOptedOut,
  optOutMarkerAt
} from "./shared-M3QR2L42.js";
import {
  findRoot,
  realpathNorm
} from "./shared-HPYIBHL7.js";

// src/cli/optOutGate.ts
import { join } from "node:path";
function markerFor(path) {
  const real = realpathNorm(path);
  const root = findRoot(real);
  if (isOptedOut(root)) return join(root, OPT_OUT_FILE);
  return optOutMarkerAt(real, { withinRepo: true });
}

export {
  markerFor
};
