// `hunch worktree remove` and `hunch worktree records` (integrations/worktreeRemoval.ts).
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { findRoot } from "../core/paths.js";
import { EXIT_PERSON_REQUIRED, requirePerson } from "../core/personGate.js";
import { gitCommonDir, isGitRepo } from "../extractors/git.js";
import { WorktreeStays, forgetSaved, grouped, installFolders, planRemoval, removeWorktree, restoreSaved, savedRecords, type RemovalPlan, type SavedRecord } from "../integrations/worktreeRemoval.js";
import { fail } from "./commandShared.js";

/** The project's memory is not asked who may sign: this is about files on this person's disk. */
async function person(action: string, id: string): Promise<boolean> {
  const r = await requirePerson(action, id);
  if (r.ok) return true;
  console.error(`error: ${r.message}\nNothing was changed.`);
  process.exitCode = EXIT_PERSON_REQUIRED;
  return false;
}
/** A bare repository counts too: its worktrees are removed from there. */
const inGit = (root: string): boolean => isGitRepo(root) || !!gitCommonDir(root);
const list = (title: string, lines: readonly string[]): void => { if (lines.length) { console.log(`\n${title}`); for (const l of lines) console.log(`  ${l}`); } };

function preview(plan: RemovalPlan): void {
  console.log(`${plan.home}  (${plan.branch || "no branch"} at ${plan.at.slice(0, 8)})`);
  list("Records no commit has. Each is saved in Git's common folder first:", plan.records.filter((r) => r.state === "new").map((r) => r.path));
  list("Committed files Hunch changed since. The changed version is saved too:", plan.records.filter((r) => r.state !== "new").map((r) => `${r.path}${r.state === "deleted" ? " (deleted there)" : ""}`));
  list("Ignored files that are not Hunch's. Git deletes them for good, and nothing saves them:", grouped(plan.ignored));
  list("Goes too, and can be installed again:", installFolders(plan.installed));
}

export async function removeWorktreeCommand(path: string, opts: { dryRun?: boolean }): Promise<void> {
  const root = findRoot();
  if (!inGit(root)) return fail("`hunch worktree remove` needs a git repo");
  try {
    const plan = planRemoval(root, resolve(path));
    preview(plan);
    if (plan.refusals.length) {
      list("It stays, because:", plan.refusals);
      process.exitCode = 1;
      return;
    }
    const changed = plan.records.filter((r) => r.state !== "new").length;
    const ask = [plan.ignored.length ? `delete ${plan.ignored.length} ignored file(s) that nothing saves` : "", changed ? `take back ${changed} change(s) of Hunch's to committed files` : ""].filter(Boolean).join(" and ");
    if (opts.dryRun) { console.log(`\nDry run: nothing was changed.${ask ? ` A person has to agree to ${ask}.` : ""}`); return; }
    if (ask && !await person(`remove this worktree, ${ask}`, plan.branch || plan.at.slice(0, 8))) return;
    removeWorktree(plan);
    console.log(`\n✓ worktree removed; ${plan.branch ? `the branch ${plan.branch} is still there` : "its commit is still on a branch"}`);
    const saved = savedRecords(root).records.filter((r) => r.worktree === plan.home).length;
    if (existsSync(plan.home)) console.log(`  ⚠ Something was written to ${plan.home} in the meantime. It was left alone.`);
    if (saved) console.log(`  ${saved} record(s) saved from it. To see them or bring one back: hunch worktree records`);
  } catch (error) {
    if (!(error instanceof WorktreeStays)) throw error;
    fail(error.message);
  }
}

const line = (r: SavedRecord): string => `${r.id}  ${r.path}${r.state === "new" ? "" : ` (${r.state} there)`}  ${r.branch || "no branch"} at ${r.at.slice(0, 8)}  ${new Date(r.saved).toISOString().slice(0, 16).replace("T", " ")}`;

export async function worktreeRecordsCommand(opts: { show?: string; restore?: string[]; forget?: string[] }): Promise<void> {
  const root = findRoot();
  if (!inGit(root)) return fail("`hunch worktree records` needs a git repo");
  if ([opts.show, opts.restore, opts.forget].filter(Boolean).length > 1) return fail("--show, --restore and --forget go one at a time");
  try {
    const { records, unreadable } = savedRecords(root);
    for (const f of unreadable) console.error(`⚠ this copy can't be read, and was left alone: ${f}`);
    const ids = opts.restore ?? opts.forget ?? (opts.show ? [opts.show] : []);
    const picked = ids.map((id) => ({ id, record: records.find((r) => r.id === id) }));
    const missing = picked.filter((p) => !p.record).map((p) => p.id);
    if (missing.length) return fail(`no saved record ${missing.join(", ")}. Nothing was changed; \`hunch worktree records\` lists them.`);
    const chosen = picked.map((p) => p.record!);
    if (opts.show) { process.stdout.write(chosen[0]!.data); return; }
    if (opts.restore) {
      for (const r of chosen) {
        try { console.log(restoreSaved(root, r) === "written" ? `✓ ${r.path} is back` : `✓ ${r.path} is here already, the same`); }
        catch (error) { if (!(error instanceof WorktreeStays)) throw error; fail(error.message); }
      }
      return;
    }
    if (opts.forget) {
      for (const r of chosen) console.log(`  ${line(r)}`);
      if (!await person(`delete ${chosen.length} saved record(s) for good`, `forget-${chosen.length}`)) return;
      for (const r of chosen) forgetSaved(root, r.id);
      console.log(`✓ ${chosen.length} saved record(s) deleted`);
      return;
    }
    if (!records.length) { console.log("No records were saved from removed worktrees."); return; }
    for (const r of records) console.log(line(r));
  } catch (error) {
    if (!(error instanceof WorktreeStays)) throw error;
    fail(error.message);
  }
}
