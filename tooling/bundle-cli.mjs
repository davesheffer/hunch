#!/usr/bin/env node
/**
 * Post-tsc build step: bundle the CLI so a hook process loads ONE module
 * instead of ~540 (381 of Hunch's own). Every agent hook is a fresh process,
 * and ESM resolve/stat/read/compile per module was ~320 ms of each call on
 * Windows.
 *
 *   dist/cli/index.bundle.js  - esbuild bundle of tsc's dist/cli/index.js
 *   dist/cli/hook.bundle.js   - esbuild bundle of dist/cli/hookMain.js: only what
 *                               `hunch hook` needs (no Commander, no other
 *                               commands' imports; ~100 ms of schema construction
 *                               a hook never uses)
 *   dist/cli/hook-client.bundle.js - the opt-in hook daemon client: tries the warm
 *                               daemon, else hands the same stdin to hook.bundle.js
 *   dist/cli/index.js         - tiny entry: Node-version gate, compile cache,
 *                               then the hook bundle for a plain `hook` argv
 *                               (same rule as fastHookArgs in hookMain.ts) or
 *                               the full bundle otherwise. Keeps the published
 *                               path that installed hooks and `bin` already
 *                               point at.
 *
 * Every other tsc output file stays in dist/: tests, the package's type
 * exports, and detached workers (update check, replay) import those directly.
 * Native tree-sitter grammars and the optional embeddings peer stay external.
 */
import { build } from "esbuild";
import { bundling, MARKER, shim } from "./bundle-parts.mjs";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../dist/cli/", import.meta.url));
const entry = `${cli}index.js`;
const bundle = `${cli}index.bundle.js`;

if (readFileSync(entry, "utf8").includes(MARKER)) {
  throw new Error("dist/cli/index.js is already the bundle entry; run `npm run build` (it cleans dist first)");
}

const bundles = [
  { entry, bundle },
  { entry: `${cli}hookMain.js`, bundle: `${cli}hook.bundle.js` },
  // Hook daemon client (default on; HUNCH_HOOK_DAEMON=0 opts out): loads neither handler nor store.
  { entry: `${cli}hookClient.js`, bundle: `${cli}hook-client.bundle.js` },
];
for (const { entry: input, bundle: output } of bundles) {
  await build({
    entryPoints: [input],
    outfile: `${output}.tmp`,
    ...bundling,
    // Keep module paths as seen from the project. Resolving a symlinked
    // node_modules (the Matrix release verifier links the workspace's into its
    // clone) to its real path changes every `// <path>` comment, so the clone's
    // bundle would differ from the tagged workspace's and fail the release.
    preserveSymlinks: true,
    logLevel: "warning",
  });
  if (/^\/\/ \.\.\//m.test(readFileSync(`${output}.tmp`, "utf8"))) {
    throw new Error("bundle references a module outside the project; the build would not be byte-reproducible");
  }
  renameSync(`${output}.tmp`, output);
}

writeFileSync(`${entry}.tmp`, shim);
renameSync(`${entry}.tmp`, entry);
