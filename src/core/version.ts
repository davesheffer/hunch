/** The real package version, read once from package.json at the package root —
 *  two dirs up from dist/<area>/ in the published tarball, and from src/<area>/ in
 *  dev. Shared by the CLI (`--version`) and the MCP server (serverInfo) so neither
 *  drifts from what npm shipped; a hardcoded literal silently lies (the MCP server
 *  reported 0.1.0 for every release until this). Falls back to "0.0.0" if unreadable. */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

export const HUNCH_VERSION: string = (() => {
  try {
    const pkgPath = join(dirname(fileURLToPath(import.meta.url)), "../../package.json");
    const v = (JSON.parse(readFileSync(pkgPath, "utf8")) as { version?: unknown }).version;
    return typeof v === "string" ? v : "0.0.0";
  } catch {
    return "0.0.0";
  }
})();

let carried: boolean | undefined;
/** Whether this copy came inside the plugin for a Claude account (tooling/build-plugin.mjs). That copy has no
 *  parsers, and its folder changes with every update, so nothing it leaves in a project may point at it. */
export function carriedByPlugin(): boolean {
  return carried ??= existsSync(join(dirname(fileURLToPath(import.meta.url)), "../../../.claude-plugin/plugin.json"));
}

/** Shared identity for Hunch's published package. */
export const HUNCH_PACKAGE_NAME = "@davesheffer/hunch";

/** Exact public npm package consumed by generated CI and shared MCP/provider
 * configs. A floating package name would let one committed configuration run
 * different Hunch semantics as npm's latest release changes. */
export const HUNCH_PACKAGE_SPEC = `${HUNCH_PACKAGE_NAME}@${HUNCH_VERSION}`;

/** npm alias used by npx launchers. Giving the fetched package a distinct local
 * alias prevents npm exec from treating this repository (which has the same
 * package name) as satisfying the request and then falling through to an older
 * global `hunch` executable. */
export const HUNCH_NPX_PACKAGE_SPEC = `hunch-exact@npm:${HUNCH_PACKAGE_SPEC}`;
