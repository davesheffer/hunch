/**
 * Which way of committing memory fits a repository, read from its own git history. People
 * work differently, so Hunch looks before it proposes and says what it saw. It only ever
 * proposes: `hunch quiet` shows the reason, and the person applies it or names another.
 * With too little to go on it proposes the style that adds no commits at all.
 */
import { execFileSync } from "node:child_process";
import { checkedOutBranch, foreignRepoEnv, isDeployBranch } from "../extractors/git.js";

export type CommitStyle = "milestones" | "next-commit";
export interface StyleAdvice { style: CommitStyle; why: string; /** Branches that look deployed although their name isn't a standard one. */ exclude: string[] }

const SAMPLE = 200;
const ENOUGH = 20;
/** Environment-like names the standard deployment list leaves out: named, never assumed. */
const ENVIRONMENT = /^(?:qa|demo|test|sandbox|preview|heroku|gh-pages|deploy(?:ment)?)$/i;

function lines(root: string, ...args: string[]): string[] {
  try {
    return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", env: foreignRepoEnv(process.env), stdio: ["ignore", "pipe", "ignore"], timeout: 20_000, maxBuffer: 32 * 1024 * 1024 }).split("\n").filter(Boolean);
  } catch { return []; }
}

/** The ref whose history shows how work lands: the remote's default branch, else main/master, else HEAD. */
function mainline(root: string): string {
  const [remote] = lines(root, "symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD");
  if (remote) return remote;
  return ["main", "master"].find((b) => lines(root, "rev-parse", "-q", "--verify", `refs/heads/${b}`).length) ?? (checkedOutBranch(root) || "HEAD");
}

export function suggestCommitStyle(root: string): StyleAdvice {
  const main = mainline(root);
  const landed = lines(root, "log", main, "--first-parent", `-${SAMPLE}`, "--format=%P%x1f%s").map((l) => l.split("\x1f") as [string, string]).filter(([, subject]) => !/^hunch\b/.test(subject));
  const exclude = [...new Set(lines(root, "for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes").map((r) => r.replace(/^refs\/(?:heads|remotes\/[^/]+)\//, "")))].filter((b) => ENVIRONMENT.test(b) && !isDeployBranch(b)).sort();
  if (landed.length < ENOUGH) return { style: "next-commit", why: "there isn't enough history to tell how you work, so Hunch adds no commits of its own", exclude };
  // A merge commit, or a squashed or rebased pull request ("Title (#12)").
  const reviewed = landed.filter(([parents, subject]) => parents.includes(" ") || /\(#\d+\)$/.test(subject)).length;
  const share = `${reviewed} of the last ${landed.length} changes on ${main}`;
  return reviewed * 2 >= landed.length
    ? { style: "milestones", why: `${share} came in through a branch, so one memory commit can close each piece of work`, exclude }
    : { style: "next-commit", why: `${landed.length - reviewed} of the last ${landed.length} changes were committed straight to ${main}, so memory rides your own commits`, exclude };
}

/** The `auto_commit` value a style stands for. */
export const styleSetting = (style: CommitStyle, exclude: readonly string[]): unknown =>
  style === "next-commit" ? "next-commit" : exclude.length ? { milestones: exclude.map((b) => `!${b}`) } : "milestones";
