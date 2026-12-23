import type { Command } from "commander";
import { findRoot } from "../core/paths.js";
import { isGitRepo } from "../extractors/git.js";
import { applyQuiet, gitFootprint, type GitFootprint } from "../integrations/gitFootprint.js";
import { formatHookInstall } from "../integrations/hooks.js";
import { resolveInvocation } from "./invocation.js";
import { openTeamStore } from "./teamStore.js";

const mb = (bytes: number): string => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;

const commitsItsOwn = (f: GitFootprint): boolean => f.autoCommit.kind === "default" || f.autoCommit.kind === "branches";

/** One line for `hunch doctor`, or null when Hunch already stays out of the way. */
export function footprintAdvice(f: GitFootprint): string | null {
  const parts = [
    ...(f.autoCommit.kind === "default" ? ["Hunch makes its own commits on feature branches"] : []),
    ...(f.trackedIndex.length ? [`the derived code graph is committed (${mb(f.trackedIndexBytes)}), which conflicts on GitHub merges`] : []),
  ];
  return parts.length ? `git footprint: ${parts.join("; ")} → hunch quiet` : null;
}

export function registerQuietCommand(program: Command): void {
  program.command("quiet")
    .description("Show how much Hunch adds to this repository's git history; --apply stops its separate commits and takes the derived code graph out of git.")
    .option("--apply", "carry memory in your own next commit and gitignore the derived code graph (stages the change; you commit it)")
    .action((opts: { apply?: boolean }) => {
      const root = findRoot();
      if (!isGitRepo(root)) { console.error("✗ hunch quiet needs a git repo"); process.exitCode = 1; return; }
      const f = gitFootprint(root);
      if (!opts.apply) {
        console.log("Hunch in this repository's git history:");
        console.log(`  commits, last 30 days: ${f.hunchCommits30d} of ${f.commits30d} non-merge commits were made by Hunch`);
        console.log(`  separate commits:      ${commitsItsOwn(f) ? "yes, after yours" : f.autoCommit.kind === "next-commit" ? "no, memory rides your next commit" : "no"}`);
        console.log(`  derived code graph:    ${f.trackedIndex.length ? `committed (${mb(f.trackedIndexBytes)})` : "not committed"}`);
        if (footprintAdvice(f)) console.log("\nTo stop both: hunch quiet --apply");
        return;
      }
      const { store } = openTeamStore(root);
      try {
        const r = applyQuiet(store, root, resolveInvocation().shell);
        if (r.hook) for (const line of formatHookInstall(root, "pre-commit hook", r.hook, " (carries memory into your commits)")) console.log(line);
        if (r.nextCommit === true) console.log("  ✓ Hunch makes no commits of its own: memory rides your next commit");
        else if (r.nextCommit === false) { console.log("  ⚠ separate commits stay on: the pre-commit hook above must be added first, then re-run"); process.exitCode = 1; }
        else console.log("  · auto_commit left as your team set it in .hunch/config.json");
        if (r.indexBlocker) console.log(`  ⚠ ${r.indexBlocker}`);
        else console.log(`  ✓ derived code graph is local${r.untracked.length ? ` (${r.untracked.length} file(s) untracked, kept on disk)` : ""}`);
        console.log("\nReview and commit: git add .gitignore .hunch/config.json && git commit -m \"chore: keep hunch out of git history\"");
        console.log("Teammates: pull, then run `hunch init` once per clone (it installs the pre-commit hook).");
        if (r.untracked.length) console.log("Open branches that still change the graph conflict on it one last time; keep the deletion (git rm --cached).");
      } catch (error) {
        console.error(`✗ ${(error as Error).message}`);
        process.exitCode = 1;
      } finally { store.close(); }
    });
}
