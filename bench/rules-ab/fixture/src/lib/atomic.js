import { renameSync, writeFileSync } from "node:fs";

export function writeText(path, text) {
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, text);
  renameSync(temp, path);
}
