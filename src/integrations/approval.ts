/** Whether the person at this computer is one of the project's approvers (src/core/approvers.ts). */
import { mayApprove, notAnApprover, whoApproves } from "../core/approvers.js";
import { readApprovers } from "../core/config.js";
import { hunchPaths } from "../core/paths.js";
import { gitUserEmail } from "../extractors/git.js";

export type Signer =
  /** `email`: the name to keep with what they sign; null when the project has no list. */
  | { may: true; email: string | null }
  /** `why`: a sentence without its full stop. `who`: who signs instead. */
  | { may: false; why: string; who: string };

/** Without a list this reads one small file and asks Git nothing. */
export function signerHere(root: string): Signer {
  const approvers = readApprovers(hunchPaths(root));
  if (!approvers) return { may: true, email: null };
  const email = gitUserEmail(root).toLowerCase();
  return mayApprove(approvers, email) ? { may: true, email } : { may: false, why: notAnApprover(approvers, email), who: approvers.list.length ? whoApproves(approvers) : "a list of approvers that can be read" };
}
