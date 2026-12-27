// Puts the plugin for a Claude account together: plugin-global/ plus the built Hunch it runs, so a session has nothing to
// download. `node tooling/build-plugin.mjs <new folder>`, after `npm run build`. Zip the folder to upload it.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), out = process.argv[2] && resolve(process.argv[2]);
const fail = (why) => { console.error(`build-plugin: ${why}`); process.exit(1); };
if (!out) fail("name the folder to write");
if (existsSync(out)) fail(`${out} exists already; name a new folder`);
// Only the bundles: the parser is a native addon that doesn't travel, and Hunch says so where one is needed.
const app = ["dist/cli/index.js", "dist/cli/preflight.js", "dist/cli/index.bundle.js", "dist/cli/hook.bundle.js", "dist/cli/hook-client.bundle.js", "dist/core/updatecheck.js", "dist/core/version.js", "package.json", "server.json", "contracts", "LICENSE", "NOTICE"];
const missing = app.filter((f) => !existsSync(join(root, f)));
if (missing.length) fail(`run \`npm run build\` first (missing ${missing.join(", ")})`);
cpSync(join(root, "plugin-global"), out, { recursive: true });
for (const f of app) { mkdirSync(dirname(join(out, "app", f)), { recursive: true }); cpSync(join(root, f), join(out, "app", f), { recursive: true }); }
const manifest = join(out, ".claude-plugin", "plugin.json");
writeFileSync(manifest, `${JSON.stringify({ ...JSON.parse(readFileSync(manifest, "utf8")), version: JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version }, null, 2)}\n`);
console.log(out);
