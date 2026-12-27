// Puts the plugin for a Claude account together: plugin-global/ plus the Hunch it runs, so nothing has to be downloaded.
// `node tooling/build-plugin.mjs <new folder>`. Zip the folder to upload it. The folder follows the rules of Claude's
// plugin directory (https://claude.com/docs/plugins/pre-submission-checklist); what breaks one stops the build.
import { build } from "esbuild";
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { bundling, releasedVersion, shim } from "./bundle-parts.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), out = process.argv[2] && resolve(process.argv[2]);
const fail = (why) => { console.error(`build-plugin: ${why}`); process.exit(1); };
if (!out) fail("name the folder to write");
if (existsSync(out)) fail(`${out} exists already; name a new folder`);
const read = (f) => readFileSync(join(root, f), "utf8"), { version, description, license } = JSON.parse(read("package.json"));

const released = releasedVersion(version, read("CHANGELOG.md")) ?? fail("CHANGELOG.md names no released version");

// Parts of Hunch that fetch from the network or serve it have no place here. The plugin brings its own version, installs
// nothing and runs no server: these modules are left out, and the commands that need them say so. The same goes for the
// two parts that send a key or token of the user's to an address they set: a model endpoint and a state server.
const notHere = (what) => `throw new Error(${JSON.stringify(`${what} is not part of the plugin: use the npm package, npx @davesheffer/hunch`)});`;
const instead = {
  "src/core/updatecheck.ts": 'export { isNewerVersion } from "./newerVersion.js"; export const shouldCheckForUpdate = () => false, scheduleUpdateCheck = () => null, formatUpdateNotice = () => "";',
  "src/integrations/registry.ts": 'export const publishedStatus = () => "unknown";',
  "src/serve/app.ts": `export function createServeApp() { ${notHere("hunch serve")} }`,
  "src/cli/update.ts": `export const registerUpdateCommand = (program) => { program.command("update").description("Update Hunch in this project.").allowUnknownOption().action(() => { ${notHere("hunch update")} }); };`,
  "src/cli/state.ts": `export const registerStateCommands = (program) => { program.command("state").description("Read and write records on such a server.").argument("[args...]").allowUnknownOption().action(() => { ${notHere("hunch state")} }); };`,
  "src/synthesis/openaiCompatEndpoint.ts": `export const meteredHostsAllowed = () => false, endpointAllowed = () => false, probeOllamaNumCtx = async () => null, endpointStatusLine = () => "", endpointLeftOut = "A model endpoint is not part of the plugin: use the npm package, npx @davesheffer/hunch"; export async function askEndpoint() { ${notHere("A model endpoint")} }`,
};
const parts = {
  name: "plugin-parts",
  setup: (b) => {
    const path = (f) => resolve(f).slice(resolve(root).length + 1).split(sep).join("/");
    b.onLoad({ filter: /[\\/](?:updatecheck|registry|app|update|state|openaiCompatEndpoint)\.ts$/ }, ({ path: f }) => (instead[path(f)] ? { contents: instead[path(f)], loader: "ts" } : null));
    b.onLoad({ filter: /[\\/]g2BehaviorDependencies\.ts$/ }, ({ path: f }) => ({ contents: readFileSync(f, "utf8").replace(/^(function spawnNpm\()[\s\S]*?^}$/m, `$1): never { ${notHere("Preparing a package snapshot")} }`), loader: "ts" }));
  },
};
for (const f of Object.keys(instead)) if (!existsSync(join(root, f))) fail(`${f} is gone; take it out of tooling/build-plugin.mjs too`);

cpSync(join(root, "plugin-global"), out, { recursive: true });
for (const f of ["LICENSE", "NOTICE"]) cpSync(join(root, f), join(out, f));
const cli = join(out, "app", "dist", "cli"), options = { absWorkingDir: root, preserveSymlinks: true, logLevel: "warning" };
mkdirSync(cli, { recursive: true });
writeFileSync(join(out, "app", "package.json"), `${JSON.stringify({ name: "@davesheffer/hunch", version: released, description, license, type: "module" }, null, 2)}\n`);
writeFileSync(join(cli, "index.js"), shim);
// Alone, because it says that Node is too old before anything else loads.
await build({ ...options, entryPoints: ["src/cli/preflight.ts"], outdir: cli, format: "esm", target: "node22" });
// The full command line, the hook and its small client share their code, all in this one folder: each finds its files from there.
const entryPoints = { "index.bundle": "src/cli/index.ts", "hook.bundle": "src/cli/hookMain.ts", "hook-client.bundle": "src/cli/hookClient.ts" };
const bundle = (write) => build({ ...options, ...bundling, plugins: [...bundling.plugins, parts], outdir: cli, splitting: true, chunkNames: "shared-[hash]", metafile: true, write, entryPoints });
// The directory reads files under 256 KiB (262144 bytes) only; this stays a little below that. While one is larger, the module in it that divides it most evenly gets a
// file of its own, together with what it imports. Modules that import each other always stay in one file.
const LIMIT = 256_000;
for (let round = 0; ; round++) {
  const { metafile: { inputs, outputs } } = await bundle(false);
  const [[file, { inputs: held, bytes }]] = Object.entries(outputs).sort(([, a], [, b]) => b.bytes - a.bytes);
  if (bytes < LIMIT) break;
  const withImports = (from) => {
    const seen = new Set([from]);
    for (const f of seen) for (const { path } of inputs[f]?.imports ?? []) if (held[path]) seen.add(path);
    return [...seen].reduce((n, f) => n + held[f].bytesInOutput, 0);
  };
  const [best] = Object.keys(held).filter((f) => !Object.values(entryPoints).includes(f)).map((f) => ({ f, even: Math.min(withImports(f), bytes - withImports(f)) })).sort((a, b) => b.even - a.even || (a.f < b.f ? -1 : 1));
  if (!best || best.even < 1024 || round === 80) fail(`${file} is ${bytes} bytes and can't be divided: split its largest source file`);
  entryPoints[`part-${best.f.replace(/^(?:src|node_modules)\/|\.[cm]?[jt]s$/g, "").replace(/[^\w]+/g, "-")}`] = best.f;
}
const { metafile } = await bundle(true);

// Whose code is in there, with the licences they ask to be kept.
const folders = [...new Set(Object.values(metafile.outputs).flatMap((o) => Object.entries(o.inputs).filter(([, i]) => i.bytesInOutput).map(([f]) => /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(f)?.[0]).filter(Boolean)))].sort();
writeFileSync(join(out, "THIRD-PARTY-LICENSES.txt"), `Hunch includes code from these packages.\n${folders.map((d) => {
  const at = resolve(root, d), pkg = JSON.parse(readFileSync(join(at, "package.json"), "utf8")), file = readdirSync(at).find((f) => /^licen[cs]e/i.test(f));
  return `\n${"-".repeat(80)}\n${pkg.name} ${pkg.version} (${pkg.license})\n\n${file ? readFileSync(join(at, file), "utf8").replace(/\r\n/g, "\n").trim() : `Licensed under ${pkg.license}.`}\n`;
}).join("")}`);

const manifest = join(out, ".claude-plugin", "plugin.json");
writeFileSync(manifest, `${JSON.stringify({ ...JSON.parse(readFileSync(manifest, "utf8")), version }, null, 2)}\n`);

// The rules that can be checked here.
const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter((d) => !d.isDirectory()).map((d) => join(d.parentPath, d.name)), problems = [];
if (files.length > 400) problems.push(`${files.length} files, more than 400`);
for (const f of files) {
  const name = f.slice(out.length + 1).split(sep).join("/"), at = lstatSync(f);
  if (!at.isFile()) problems.push(`${name} is a link`); else if (at.size >= (/\.(?:png|jpe?g|gif|webp|svg|ico|woff2?|ttf|otf)$/i.test(name) ? 4.5 * 1024 * 1024 : LIMIT)) problems.push(`${name} is too large: ${at.size} bytes`);
  if (/(?:^|\/)(?:\.DS_Store|Thumbs\.db|desktop\.ini|__MACOSX|node_modules|\.npmrc|\.env[^/]*|\.git[^/]*|(?:package-lock|npm-shrinkwrap)\.json|[^/]+\.(?:zip|node|exe|dll|so|dylib|wasm|map|pem|key))(?:\/|$)/i.test(name)) problems.push(`${name} doesn't belong in the plugin`);
  if (/\.js$/.test(name) && /registry\.npmjs\.org\//.test(readFileSync(f, "utf8"))) problems.push(`${name} asks npm about versions`);
  if (/\.js$/.test(name) && /HUNCH_SYNTH_API_KEY|HUNCH_STATE_TOKEN/.test(readFileSync(f, "utf8"))) problems.push(`${name} reads a key or token to send`);
  if (/\.js$/.test(name) && /\bfetch\(|(?:\bfrom|\bimport|require\w*\(|\bimport\()\s*["'](?:node:)?https?["']/.test(readFileSync(f, "utf8"))) problems.push(`${name} makes requests`);
}
if (problems.length) fail(problems.join("; "));
console.log(out);
