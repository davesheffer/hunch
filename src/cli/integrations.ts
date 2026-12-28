import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Command } from "commander";
import { findRoot, hunchPaths, hunchPathsForDir } from "../core/paths.js";
import { readManifest, SCHEMA_VERSION } from "../core/migrate.js";
import { CAPABILITIES, HARNESSES, expectedVersion, hooksToRenew, inspectIntegrations, integrationHealthFails, formatIntegrationHealth, newerHere, newerLine, newerThanDeclaredLine, repairIntegrationPins, type Capability, type Harness } from "../integrations/health.js";
import { HUNCH_VERSION } from "../core/version.js";
import { refreshCiWorkflows } from "../integrations/ciAction.js";
import { refreshGitHooks } from "../integrations/hooks.js";
import { renewProviderHooks } from "../integrations/providers.js";
import { refreshSlashCommands, renewClaudeHooks } from "../integrations/scaffold.js";
import { publishedMcpInvocation, resolveInvocation } from "./invocation.js";
import { describeGitignoreUpgrade, describeMemoryIgnoreRule, memoryIgnoreRule, upgradeManagedGitignore } from "../integrations/gitignore.js";
import { HunchStore } from "../store/hunchStore.js";

/** An update leaves the records as they are: bringing them to a new format changes files the whole team shares. */
function olderFormatLine(root: string): string {
  try {
    const store = new HunchStore(hunchPaths(root));
    const paths = store.unified && store.privateDir ? hunchPathsForDir(store.privateDir) : hunchPaths(root);
    store.close();
    const from = existsSync(paths.hunch) ? readManifest(paths).schema_version : SCHEMA_VERSION;
    return from < SCHEMA_VERSION ? `⚠ The memory here is still in an older format (v${from}, and this Hunch writes v${SCHEMA_VERSION}). It works as it is; the update did not change it. To bring it up, once everyone on the project has Hunch ${HUNCH_VERSION}: hunch migrate` : "";
  } catch { return ""; /* doctor says what is wrong with the memory */ }
}

export function registerIntegrationCommands(program: Command, refreshGrounding: () => string[]): void {
  const integrations = program.command("integrations").description("Check how Hunch is connected to each assistant.");
  integrations.command("check")
    .description("Show, per assistant, what is connected and what was seen working.")
    .option("--harness <name>", "claude | codex | cursor | vscode | windsurf | antigravity")
    .option("--require <capabilities>", "comma-separated capabilities that must be verified")
    .option("--probe", "start the selected harness's published Hunch MCP launcher and perform a memory read (may download its pinned package)")
    .option("--json", "machine-readable report")
    .action(async (opts: { harness?: string; require?: string; probe?: boolean; json?: boolean }) => {
      if (opts.harness && !Object.hasOwn(HARNESSES, opts.harness)) throw new Error(`unknown harness: ${opts.harness}`);
      if (opts.probe && !opts.harness) throw new Error("--probe requires --harness");
      const required = opts.require === undefined ? [] : opts.require.split(",").map(c => c.trim());
      if (required.some(c => !(CAPABILITIES as readonly string[]).includes(c))) throw new Error(`--require accepts ${CAPABILITIES.join(",")}`);
      const root = findRoot();
      const report = inspectIntegrations(root, opts.harness as Harness | undefined);
      if (opts.probe) {
        // Lazy: every hook process parses this file, and the probe pulls in the MCP client.
        const { probeIntegration } = await import("../integrations/probe.js");
        await probeIntegration(root, opts.harness as Harness, report);
      }
      console.log(opts.json ? JSON.stringify(report, null, 2) : formatIntegrationHealth(report));
      if (integrationHealthFails(report, required as Capability[])) process.exitCode = 1;
    });
  integrations.command("repair-pins")
    .description("Bring everything Hunch wrote in this project to one version.")
    .action(() => {
      // Never back to an older version, whichever of the two is behind.
      const root = findRoot(), wanted = expectedVersion(root), newer = newerHere(root, wanted);
      if (newer) { console.error(`error: ${wanted === HUNCH_VERSION ? newerLine(newer) : newerThanDeclaredLine(newer, wanted)}`); process.exitCode = 1; return; }
      const files = repairIntegrationPins(root, { fastHooks: true });
      // Nothing to repair is not a failure: `hunch update` ends here in every repository.
      const setUp = files.length > 0 || inspectIntegrations(root).harnesses.length > 0;
      console.log(files.length ? `Updated ${files.length} integration file${files.length === 1 ? "" : "s"}: ${files.join(", ")}` : setUp ? "The assistant settings are up to date already." : "Hunch is not set up in this repository. To set it up, run hunch init.");
      // Each part on its own: one file that can't be written must not leave the rest behind.
      const refresh = (what: string, run: () => string[]): void => {
        try {
          const changed = run();
          if (changed.length) console.log(`Updated ${what}: ${changed.join(", ")}`);
        } catch (error) {
          console.log(`${what} not updated: ${(error as Error).message}`);
          process.exitCode = 1;
        }
      };
      refresh("CI workflow", () => refreshCiWorkflows(root, expectedVersion(root)));
      if (setUp) {
        const renewed: string[] = [];
        for (const name of hooksToRenew(root)) {
          const file = HARNESSES[name].hooks;
          // A shared file that runs the published package stays on it.
          const published = readFileSync(join(root, file), "utf8").includes("@davesheffer/hunch@");
          try { renewProviderHooks(root, name, published ? publishedMcpInvocation() : resolveInvocation().mcp); renewed.push(file); }
          catch (error) { console.log(`${file} not updated: ${(error as Error).message}`); }
        }
        if (renewed.length) console.log(`Updated hooks to what this version listens to: ${renewed.join(", ")}`);
        refresh("Claude Code's hooks", () => renewClaudeHooks(root));
        refresh("slash commands", () => refreshSlashCommands(root));
        refresh("git hooks (this clone only)", () => refreshGitHooks(root, resolveInvocation().shell));
      }
      // A folder without Hunch: nothing below has a place here.
      if (!setUp && !existsSync(hunchPaths(root).hunch)) return;
      if (files.includes(".codex/hooks.json")) {
        console.log("Codex: open /hooks to review and trust the changed commands, then start a new session.");
      }
      // `hunch update` runs this command with the NEW release, so existing repos pick up
      // managed .gitignore entries added since they were set up (no re-init needed).
      try {
        for (const line of describeGitignoreUpgrade(upgradeManagedGitignore(root))) console.log(line);
      } catch (error) {
        console.log(`.gitignore not upgraded: ${(error as Error).message}`);
      }
      // With an overlay, captures go there, so what this repository ignores loses nothing.
      try {
        const store = new HunchStore(hunchPaths(root));
        const ignored = store.privateDir ? null : memoryIgnoreRule(root);
        store.close();
        if (ignored) console.log(`⚠ ${describeMemoryIgnoreRule(ignored)}`);
      } catch { /* doctor says what is wrong with the memory */ }
      const grounding = refreshGrounding();
      if (grounding.length) console.log(`Updated Hunch instructions: ${grounding.join(", ")}`);
      const older = olderFormatLine(root);
      if (older) console.log(older);
      if (!setUp) return;
      const report = inspectIntegrations(root);
      // An update that worked needs one line; `integrations check` has the full table.
      if (integrationHealthFails(report)) {
        console.log(formatIntegrationHealth(report));
        process.exitCode = 1;
      } else console.log([`Everything here is on Hunch ${report.expectedVersion}: ${report.harnesses.map((h) => h.harness).join(", ")}.`, ...report.notes.map((n) => `NOTE ${n}`)].join("\n"));
    });
}
