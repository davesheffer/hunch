import { createRequire as __hunchCreateRequire } from "node:module"; const require = __hunchCreateRequire(import.meta.url);

// src/core/version.ts
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
var HUNCH_VERSION = (() => {
  try {
    const pkgPath = join(dirname(fileURLToPath(import.meta.url)), "../../package.json");
    const v = JSON.parse(readFileSync(pkgPath, "utf8")).version;
    return typeof v === "string" ? v : "0.0.0";
  } catch {
    return "0.0.0";
  }
})();
var carried;
function carriedByPlugin() {
  return carried ??= existsSync(join(dirname(fileURLToPath(import.meta.url)), "../../../.claude-plugin/plugin.json"));
}
var HUNCH_PACKAGE_NAME = "@davesheffer/hunch";
var HUNCH_PACKAGE_SPEC = `${HUNCH_PACKAGE_NAME}@${HUNCH_VERSION}`;
var HUNCH_NPX_PACKAGE_SPEC = `hunch-exact@npm:${HUNCH_PACKAGE_SPEC}`;

export {
  HUNCH_VERSION,
  carriedByPlugin,
  HUNCH_PACKAGE_NAME,
  HUNCH_PACKAGE_SPEC,
  HUNCH_NPX_PACKAGE_SPEC
};
