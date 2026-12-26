import { config } from "./config.ts";

const LEVELS = ["debug", "info", "warn", "error"] as const;
export type Level = (typeof LEVELS)[number];

export function log(level: Level, message: string, fields: Record<string, unknown> = {}): void {
  if (LEVELS.indexOf(level) < LEVELS.indexOf(config.logLevel as Level)) return;
  process.stderr.write(`${JSON.stringify({ level, message, ...fields })}\n`);
}
