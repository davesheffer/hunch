import type { Command } from "commander";
import { readAutoCommitPolicy } from "../core/config.js";
import { findRoot, hunchPaths } from "../core/paths.js";
import { isGitRepo } from "../extractors/git.js";
import { applyQuiet, gitFootprint, type GitFootprint } from "../integrations/gitFootprint.js";
import { suggestCommitStyle, type CommitStyle } from "../integrations/commitStyle.js";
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
    .option("--style <style>", "with --apply: milestones (one commit when an operation is finished) or next-commit (memory rides your own commits); default: what your history suggests")
    .action((opts: { apply?: boolean; style?: string }) => {
      if (opts.style !== undefined && opts.style !== "milestones" && opts.style !== "next-commit") { console.error("✗ --style is milestones or next-commit"); process.exitCode = 1; return; }
      const root = findRoot();
      if (!isGitRepo(root)) { console.error("✗ hunch quiet needs a git repo"); process.exitCode = 1; return; }
      const f = gitFootprint(root);
      if (!opts.apply) {
        console.log("Hunch in this repository's git history:");
        console.log(`  commits, last 30 days: ${f.hunchCommits30d} of ${f.commits30d} non-merge commits were made by Hunch`);
        console.log(`  separate commits:      ${commitsItsOwn(f) ? "yes, after yours" : f.autoCommit.kind === "next-commit" ? "no, memory rides your next commit" : f.autoCommit.kind === "milestones" ? "one, when an operation is finished" : "no"}`);
        console.log(`  derived code graph:    ${f.trackedIndex.length ? `committed (${mb(f.trackedIndexBytes)})` : "not committed"}`);
        if (f.autoCommit.kind === "default") {
          const s = suggestCommitStyle(root), other = s.style === "milestones" ? "next-commit" : "milestones";
          console.log(`\nSuggested: ${s.style === "milestones" ? "one Hunch commit when an operation is finished" : "no Hunch commits, memory rides yours"}. Reason: ${s.why}.`);
          if (s.exclude.length && s.style === "milestones") console.log(`  never on: ${s.exclude.join(", ")} (looks deployed), nor the default or a deployment branch`);
          console.log(`\nUse it: hunch quiet --apply\nOr:     hunch quiet --apply --style ${other}`);
        } else if (footprintAdvice(f)) console.log("\nTo take the graph out of git: hunch quiet --apply");
        return;
      }
      const { store } = openTeamStore(root);
      try {
        const r = applyQuiet(store, root, resolveInvocation().shell, opts.style as CommitStyle | undefined);
        if (r.hook) for (const line of formatHookInstall(root, "pre-commit hook", r.hook, " (carries memory into your commits)")) console.log(line);
        if (r.nextCommit === true) console.log("  ✓ Hunch makes no commits of its own: memory rides your next commit");
        else if (r.nextCommit === false) { console.log("  ⚠ separate commits stay on: the pre-commit hook above must be added first, then re-run"); process.exitCode = 1; }
        else if (readAutoCommitPolicy(hunchPaths(root).hunch).kind === "milestones") console.log("  ✓ Hunch makes one commit when an operation is finished, never on the default or a deployment branch");
        else console.log("  · auto_commit left as your team set it in .hunch/config.json");
        if (r.indexBlocker) console.log(`  ⚠ ${r.indexBlocker}`);
        else console.log(`  ✓ derived code graph is local${r.untracked.length ? ` (${r.untracked.length} file(s) untracked, kept on disk)` : ""}`);
        console.log("\nReview and commit: git add .gitignore .hunch/config.json && git commit -m \"chore: keep hunch out of git history\"");
        console.log("Teammates only have to pull: the first assistant session in a clone adds the pre-commit hook. Without an assistant, run `hunch init` there once.");
        if (r.untracked.length) console.log("Open branches that still change the graph conflict on it one last time; keep the deletion (git rm --cached).");
      } catch (error) {
        console.error(`✗ ${(error as Error).message}`);
        process.exitCode = 1;
      } finally { store.close(); }
    });
}
