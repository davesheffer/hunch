import { readFileSync } from "node:fs";

/** A setting from the environment, or from the file that NAME_FILE points to. */
export function setting(name, fallback) {
  const file = process.env[`${name}_FILE`];
  if (file) return readFileSync(file, "utf8").trim();
  return process.env[name] ?? fallback;
}
