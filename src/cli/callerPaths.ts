/** Paths typed in a folder of the repository, turned into the repository's own before a command sees them. */
import { spawnSync } from "node:child_process";
import { relative } from "node:path";
import type { Command } from "commander";
import { callerPath, folderInRoot, takenAs, type CallerPath, type SaidAs } from "../core/callerPath.js";
import { askedNested } from "../core/nestedProject.js";
import { findRoot, realpathNorm, toPosixTarget } from "../core/paths.js";
import { splitGlobs } from "../core/ruleInput.js";

/** Which arguments (by position) and options of a command name a place in the repository. */
const PLACES: Record<string, Record<string, SaidAs>> = {
  why: { 0: "any" }, context: { 0: "any" }, timeline: { 0: "any" }, thoughts: { 0: "any" }, structure: { 0: "scope" },
  "derive-rules": { 0: "scope" }, "import-adr": { 0: "scope" }, new: { file: "file" }, link: { addFile: "file", removeFile: "file" },
  "record-constraint": { scope: "file" }, specs: { mark: "file" }, footprint: { target: "any" },
};

export function readPathsFromHere(command: Command): void {
  const places = PLACES[command.name()];
  if (!places || command.parent?.parent) return;
  const where = { root: findRoot(), folder: process.cwd() };
  if (!folderInRoot(where)) return;
  const found: CallerPath[] = [];
  const one = (said: string, as: SaidAs): string => { const f = callerPath(said, where, as); found.push(f); return f.path; };
  for (const [key, as] of Object.entries(places)) {
    const at = /^\d$/.test(key) ? Number(key) : -1;
    const value: unknown = at < 0 ? command.getOptionValue(key) : command.processedArgs[at];
    if (!value) continue;
    const placed = Array.isArray(value) ? value.map((v) => one(String(v), as)) : key === "scope" ? splitGlobs(String(value)).map((v) => one(v, as)).join(",") : one(String(value), as);
    if (at < 0) command.setOptionValue(key, placed); else command.processedArgs[at] = placed;
  }
  const note = takenAs(found);
  if (note) console.error(note);
}

/** What a submodule or nested repository with its own memory says about the path, after the project's own answer. */
export function askNestedToo(command: Command): void {
  if (!["why", "context", "timeline"].includes(command.name()) || command.parent?.parent || command.opts().json || process.exitCode) return;
  const said = command.processedArgs[0], found = typeof said === "string" ? askedNested(findRoot(), said) : null;
  if (!found) return;
  console.log(`\n${toPosixTarget(relative(realpathNorm(findRoot()), found.dir))} has its own memory:\n`);
  spawnSync(process.execPath, [...process.execArgv, process.argv[1]!, command.name(), found.path], { cwd: found.dir, stdio: "inherit", windowsHide: true });
}
