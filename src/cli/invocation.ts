/**
 * Shared CLI logic that is free of import-time side effects, so any module
 * (tests included) can import it safely, unlike src/cli/index.ts which runs the
 * program as soon as it loads. It holds how to re-invoke this CLI from a git hook
 * or `.mcp.json` (from a built dist and in dev via tsx), plus small formatting
 * helpers (`dim()`, doctor's `synthesisStatusLines()`) that need the same import
 * safety to be unit-testable.
 */
import { fileURLToPath } from "node:url";
import type { Invocation } from "../integrations/scaffold.js";
import { probeOllamaNumCtx, type ProviderResolution } from "../synthesis/provider.js";
import { carriedByPlugin, HUNCH_NPX_PACKAGE_SPEC } from "../core/version.js";

export interface ResolvedInvocation {
  /** Shell command prefix for the git hook (e.g. `node /abs/dist/cli/index.js`). */
  shell: string;
  /** Portable shell command prefix for tracked assistant hook configuration. */
  agentHookShell: string;
  /** Structured command/args for .mcp.json (subcommand appended by the writer). */
  mcp: Invocation;
  /** This very copy by its full path, for what stays outside the project's checkout. */
  own: string;
  /** True only when running from an installed/published copy (global, local,
   * or npx cache) or from the copy inside the plugin, never from a source checkout. */
  installed: boolean;
}

/** Faint (dim) ANSI styling, only on a terminal and without NO_COLOR (no-color.org). */
export function dim(s: string): string {
  if (!process.stdout.isTTY || process.env.NO_COLOR) return s;
  return `\x1b[2m${s}\x1b[0m`;
}

/** Portable invocation written into committed MCP/provider configuration.
 * Keep it independently testable so the distribution pin cannot silently
 * regress to npm's moving latest tag. */
export function publishedMcpInvocation(): Invocation {
  return { command: "npx", args: ["-y", `--package=${HUNCH_NPX_PACKAGE_SPEC}`, "hunch"] };
}

/** Render a structured invocation for the host shell. Safe tokens stay bare so
 *  PowerShell can execute the first token; paths and other unsafe tokens use
 *  JSON string quoting, which is accepted by PowerShell, cmd, and POSIX sh. */
export function shellInvocation(inv: Invocation): string {
  const token = (part: string) => /^[A-Za-z0-9_@:=+.,/-]+$/.test(part) ? part : JSON.stringify(part);
  return [inv.command, ...inv.args].map(token).join(" ");
}

/** Render doctor's synthesis status lines. Exported for testing: an earlier,
 *  untested version reported openai-compat as "no assistant CLI found". Statuses
 *  carry a `subscription` for CLI providers but openai-compat's is null, so it is
 *  special-cased explicitly. */
export function synthesisStatusLines(resolution: ProviderResolution, env: NodeJS.ProcessEnv): string[] {
  const provider = resolution.provider;
  if (resolution.source === "unavailable-initiator") {
    if (resolution.warning) return [dim(`            ↳ warning: ${resolution.warning}`)];
    return [dim(`            ↳ initiating provider ${resolution.initiator} is unavailable; using local analysis, never another account.`)];
  }
  if (resolution.source === "unknown-initiator") {
    return [dim("            ↳ initiating agent is unknown; local analysis only. The caller can pass --initiator <name>.")];
  }
  if (resolution.source === "initiator") {
    return [`            ↳ agent calls remain with ${resolution.initiator}, using that CLI's configured authentication.`];
  }
  const status = resolution.statuses.find((s) => s.name === provider.name);
  if (status?.subscription) {
    return [`            ↳ LLM synthesis uses your ${status.subscription}; provider API credentials are not used.`];
  }
  if (provider.name === "openai-compat") {
    const base = env.HUNCH_SYNTH_BASE_URL || "(unset)";
    const model = env.HUNCH_SYNTH_MODEL || "(unset)";
    const keyNote = env.HUNCH_SYNTH_API_KEY ? " (HUNCH_SYNTH_API_KEY set)" : " (no API key)";
    return [`            ↳ LLM synthesis via local/self-hosted endpoint ${base} (model: ${model})${keyNote}`];
  }
  if (resolution.source === "ambiguous") {
    const names = resolution.statuses.filter((s) => s.available && s.name !== "deterministic").map((s) => s.name);
    return [
      dim(`            ↳ ${names.join(", ")} are available; Hunch will not guess which provider to use.`),
      dim(`              choose one locally: ${names.map((n) => `hunch provider ${n}`).join("  or  ")}`),
    ];
  }
  if (resolution.source === "unavailable-preference") {
    return [dim(`            ↳ ${resolution.preference} was selected but is unavailable; using the offline heuristic.`)];
  }
  if (resolution.preference === "deterministic") {
    return [dim("            ↳ the offline heuristic was chosen, so no assistant is asked (advisory, low-confidence).")];
  }
  return [
    dim("            ↳ no assistant CLI found — synthesis uses the offline heuristic (advisory, low-confidence)."),
    dim("              install or log into Claude Code, Codex, or Cursor; then select one with `hunch provider <name>`."),
  ];
}

/** Gate + fetch the Ollama context-window advisory. Only openai-compat is
 *  relevant; kept apart from the sync status lines because it makes a
 *  best-effort network call. */
export async function maybeWarnOllamaContext(providerName: string, env: NodeJS.ProcessEnv): Promise<string | null> {
  if (providerName !== "openai-compat") return null;
  return probeOllamaNumCtx(env.HUNCH_SYNTH_BASE_URL || "", env.HUNCH_SYNTH_MODEL || "");
}

/** Classify the entry path without faking import.meta.url in tests. */
export function classifyEntry(entry: string): { isDev: boolean; installed: boolean } {
  const isDev = entry.endsWith(".ts");
  const installed = !isDev && entry.replace(/\\/g, "/").includes("/node_modules/");
  return { isDev, installed };
}

export function resolveInvocation(): ResolvedInvocation {
  // Resolve the public entry relative to THIS module's directory, not by
  // renaming the file: in the published build this code runs from
  // dist/cli/index.bundle.js, and hooks must point at dist/cli/index.js.
  const entry = fileURLToPath(new URL(`./index.${import.meta.url.endsWith(".ts") ? "ts" : "js"}`, import.meta.url));
  const { isDev, installed } = classifyEntry(entry);
  // JSON.stringify yields a double-quoted, backslash-escaped token /bin/sh
  // accepts — so install paths with spaces don't break the hook command.
  const q = (s: string) => JSON.stringify(s);
  const own = isDev ? `npx tsx ${q(entry)}` : `${q(process.execPath)} ${q(entry)}`;

  // The MCP/provider config files we write are committed and shared across a
  // team via git, so they must NOT embed this machine's absolute path or
  // OS-specific separators. Reference the exact published Hunch package
  // instead, which `npx` resolves the same on any OS and any clone without
  // floating to a newer release. The git hook lives in per-machine
  // .git/hooks (never committed), so it keeps the PATH-robust absolute-node
  // invocation below.
  if (installed || carriedByPlugin()) {
    const mcp = publishedMcpInvocation();
    return {
      // The plugin's folder is gone after its next update, so it leaves git hooks that run the published
      // package. The project's own Hunch points them at its installed copy when it first starts (cloneHooks.ts).
      shell: installed ? own : shellInvocation(mcp),
      agentHookShell: shellInvocation(mcp),
      mcp,
      own,
      installed: true,
    };
  }

  if (isDev) {
    const mcp = { command: "npx", args: ["tsx", entry] };
    return {
      shell: own,
      agentHookShell: shellInvocation(mcp),
      mcp,
      own,
      installed,
    };
  }
  // Source-checkout dist run (e.g. `node dist/cli/index.js`, npm link): inherently
  // per-machine. Use the absolute node binary (process.execPath) rather than a bare
  // `node`, so the hook works even when nvm's `node` isn't on the hook's PATH.
  const mcp = { command: process.execPath, args: [entry] };
  return {
    shell: own,
    agentHookShell: shellInvocation(mcp),
    mcp,
    own,
    installed,
  };
}

/** The command prefix for the git merge drivers. git runs a driver with the
 *  repository being merged as its cwd, so the dev-mode `npx tsx <entry>` would
 *  resolve tsx from THAT repo (or fetch it from the registry), not from Hunch's
 *  own checkout (#492). In dev mode, launch the absolute node binary against
 *  this checkout's tsx cli.mjs, the same shape selfBuildInvocation gives the
 *  git hooks (src/integrations/hooks.ts); every other invocation (published,
 *  dist, or a caller-supplied one) passes through unchanged. */
export function mergeDriverShell(invShell: string): string {
  const inv = resolveInvocation();
  if (inv.installed || !inv.shell.startsWith("npx tsx ") || invShell !== inv.shell) return invShell;
  const entry = fileURLToPath(import.meta.url).replace(/invocation\.ts$/, "index.ts");
  return devMergeDriverShell(process.execPath, fileURLToPath(import.meta.resolve("tsx/cli")), entry);
}

/** Filesystem paths, never a file URL: git expands `%`-escapes in the driver
 *  command, so a percent-encoded URL (any non-ASCII checkout path) would be
 *  corrupted. POSIX single quotes keep `$`, backticks and `"` literal under the
 *  /bin/sh git runs drivers with on every platform, and a literal `%` in a path
 *  is doubled so git expands it back to one. */
export function devMergeDriverShell(execPath: string, tsxCli: string, entry: string): string {
  const quote = (s: string) => `'${s.replace(/'/g, "'\\''")}'`.replace(/%/g, "%%");
  return [execPath, tsxCli, entry].map(quote).join(" ");
}
