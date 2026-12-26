#!/usr/bin/env node
// Stands in front of Claude Code for what Hunch asks of it while it learns, only to note what each call cost.
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
const input = process.argv.includes("--version") || process.stdin.isTTY ? "" : readFileSync(0);
const r = spawnSync(process.env.REAL_CLAUDE, process.argv.slice(2), { input, maxBuffer: 1 << 28 });
try { const { total_cost_usd: usd = 0, duration_ms: ms = 0 } = JSON.parse(r.stdout); appendFileSync(process.env.COST_LOG, `${JSON.stringify({ usd, ms })}\n`); } catch { /* not a priced call, such as --version */ }
process.stdout.write(r.stdout ?? "");
process.stderr.write(r.stderr ?? "");
process.exitCode = r.status ?? 1;
