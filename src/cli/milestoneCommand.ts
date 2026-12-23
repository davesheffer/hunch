import type { Command } from "commander";
import { findRoot } from "../core/paths.js";
import { commitMilestone } from "../integrations/milestone.js";
import { openTeamStore } from "./teamStore.js";

export function registerMilestoneCommand(program: Command): void {
  program.command("milestone [label]")
    .description("Commit the memory held under \"auto_commit\": \"milestones\" as one commit, or say why it waits. Never pushes.")
    .action((label: string | undefined) => {
      const root = findRoot();
      const { store } = openTeamStore(root);
      try { console.log(commitMilestone(store, root, label).line); } finally { store.close(); }
    });
}
