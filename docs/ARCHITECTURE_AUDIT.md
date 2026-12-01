# Architecture Audit — Custom, Modular, Self-Contained Engineering Directive

Scope: upstream Hunch at v1.62.0 (`216420c`) plus the security-remediation
patches 0001–0002. Method: measured, not impressionistic — every claim below
carries the count or path it rests on. Date: 2026-12-01.

## Verdict table

| Directive point | Verdict | Evidence |
| --- | --- | --- |
| Zero telemetry / offline / portable | Aligned | No analytics or phone-home code paths; egress only to user-configured endpoints (synthesis provider, `HUNCH_SYNTH_BASE_URL`); state under a local root with atomic writes. |
| Dependency minimalism | Aligned | 12 direct runtime dependencies; 7 of them are the tree-sitter parser family (the product's parsing core). Each is load-bearing; no UI framework, no wrapper layers. |
| Custom UI, no framework compromise | Aligned / n-a | No framework UI exists. The local web UI (`src/ui/page.ts`) is hand-written HTML/JS served by the loopback server — custom by construction. |
| Headless testability | Aligned | Core engines (store, extractors, core, constitution) are plain modules exercised by a large headless test suite without the MCP or CLI surfaces; surfaces are thin registrations over shared operations (the MCP `registerTool` wrapper is a single choke point — patch 0001 builds annotations on it). |
| Layering (core must not import surfaces) | One justified exception | `src/core/footprint.ts` imports `buildServer` from `src/mcp/server.ts`. This is a measurement harness whose stated purpose is to measure "the same code paths the product serves" via an in-memory transport; the upward import is deliberate and documented in its header. Recorded, not refactored. No other core/store module imports a surface layer (verified by grep). |
| Error handling (no silent swallowing) | Fixed in patch 0003 | 332 catch sites already carry reasons or handling; 6 bare `catch {}` remained. Patch 0003 gives each an explicit reason (temp-cleanup and descriptor-close in `extractors/git.ts`, unreadable-report fallback in `mcp/taskReportTools.ts`, storage/pulse-poll fallbacks in `ui/page.ts`). |
| Exec/FFI quarantine | Gap — recorded, not fixed here | A central bounded wrapper exists (`src/core/boundedSpawn.ts`) but only 8 modules use it; 67 direct `spawn`/`execFile` call sites across 58 files import `node:child_process` directly. Migrating every site is a deliberate, per-site review (each has its own timeout/kill/output contract), not a drive-by patch. Recommended as the top follow-up: route new code through `boundedSpawn` and migrate the constitution/executor sites first. |
| Surgical modularity (no god files) | Gap — recorded, not fixed here | Largest files: `src/cli/index.ts` 8,223 lines; `src/mcp/server.ts` 4,170; `src/extractors/git.ts` 4,012; `src/extractors/landscapeDiscovery.ts` 3,918; `src/store/hunchStore.ts` 2,905 (of 102,528 total src lines in 302 files). The module *boundaries* are clean (302 small files dominate), but these five concentrate registration/executor logic. Splitting them is upstream's own roadmap work; an external patch that splits them would be unreviewable. Patch 0001 deliberately added the write-tool registry as a central table inside `server.ts` rather than scattering per-tool edits — the registry is the seam a future split would use. |
| Unified command registry | Partially aligned | MCP tools register through one wrapper (now annotation-aware, patch 0001). CLI commands register through commander in the single large `cli/index.ts`; there is no shared CLI↔MCP operation registry — each surface calls shared store/core modules directly. Recorded with the god-file item. |
| Structured diagnostics | Aligned | Deterministic state snapshots (JSON state file, JSONL event log), `--json` CLI modes, and content-hash verification give reproducible diagnostics without a UI. |

## What patch 0003 changes

- Six bare `catch {}` sites annotated with the reason the error is safe to
  ignore (see table above). No behaviour change.
- This document.

## Standing items for the maintainer (in priority order)

1. Migrate direct `child_process` call sites to `src/core/boundedSpawn.ts`
   (67 sites; constitution executors first).
2. Split `src/cli/index.ts` and `src/mcp/server.ts` along their existing
   registration seams (the patch-0001 write-tool registry is one such seam).
3. Consider a shared operation registry so CLI and MCP surfaces register from
   one table.
