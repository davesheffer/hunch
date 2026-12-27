/** Where a document or a file still follows a decision that was replaced or withdrawn. Looked for once a day in
 *  a detached process, so that nobody waits for it, and told to the assistant once. */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { HunchStore } from "../store/hunchStore.js";
import { detachedNodeArgs } from "./detachedNode.js";
import { computeDrift, type DriftKind } from "./drift.js";
import { hookSwitch } from "./hookSwitches.js";
import { writeFileAtomic } from "./io.js";
import { bareTitle } from "./standing.js";
import { topicCollisions } from "./topics.js";
import type { Decision } from "./types.js";

export interface Leftover { key: string; text: string; /** An open question too, which is counted there. */ asked?: boolean }

/** Two current decisions on one subject, by what they say: an id tells nobody which one to pick. */
export const collisionText = (topic: string, both: readonly Decision[]): string =>
  `"${topic}" has ${both.length} current decisions: ${both.map((d) => `"${bareTitle(d.title)}" (${d.id})`).join(" or ")}`;

const FOLLOWS: ReadonlySet<DriftKind> = new Set(["anchor-stale", "doc-anchor-stale", "doc-names-replaced", "doc-names-withdrawn", "doc-left-behind"]);
const DAY_MS = 20 * 3_600_000;
const CLAIM_MS = 10 * 60_000;
/** A cloud machine forgets what was told, so there only what was replaced lately is worth a word. */
const LATELY_MS = 7 * 86_400_000;
const TELL = 3;
const file = (root: string): string => join(root, ".hunch-cache", "daily-check.json");
const claim = (root: string): string => join(root, ".hunch-cache", "daily-check.claim");

interface Checked { at: number; left: Leftover[]; told: string[] }

function read(root: string): Checked {
  try {
    const c = JSON.parse(readFileSync(file(root), "utf8")) as Partial<Checked>;
    return {
      at: typeof c.at === "number" ? c.at : 0,
      left: Array.isArray(c.left) ? c.left.filter((l) => typeof l?.key === "string" && typeof l.text === "string") : [],
      told: Array.isArray(c.told) ? c.told.filter((k) => typeof k === "string") : [],
    };
  } catch { return { at: 0, left: [], told: [] }; }
}

function write(root: string, checked: Checked): void {
  mkdirSync(join(root, ".hunch-cache"), { recursive: true });
  writeFileAtomic(file(root), JSON.stringify(checked) + "\n");
}

export function findLeftovers(store: HunchStore, root: string, since = 0): Leftover[] {
  const decisions = store.told();
  const recent = new Set(decisions.filter((d) => Date.parse(d.date) >= since).map((d) => d.id));
  // A finding names both the replaced decision and the one that counts now.
  const lately = (text: string): boolean => !since || (text.match(/\bdec_\w+/g) ?? []).some((id) => recent.has(id));
  const out = computeDrift(store, root).findings.filter((f) => FOLLOWS.has(f.kind)).map((f) => `${f.id}: ${f.detail}`).filter(lately);
  const asked = new Set<string>();
  for (const [topic, both] of topicCollisions(decisions)) {
    if (!since || both.some((d) => Date.parse(d.date) >= since)) { out.push(collisionText(topic, both)); asked.add(collisionText(topic, both)); }
  }
  return [...new Set(out)].map((text) => ({ key: createHash("sha256").update(text).digest("hex").slice(0, 12), text, ...(asked.has(text) ? { asked: true } : {}) }));
}

/** The worker. */
export function runDailyCheck(store: HunchStore, root: string, now = Date.now()): void {
  try {
    const left = findLeftovers(store, root, process.env.CLAUDE_CODE_REMOTE ? now - LATELY_MS : 0);
    write(root, { at: now, left, told: read(root).told.filter((k) => left.some((l) => l.key === k)) });
  } finally { rmSync(claim(root), { force: true }); }
}

/** For the prompt hook: what the last check found and nobody heard yet. Starts today's check when
 *  there was none. Costs one small file read. */
export function leftoverNote(root: string, now = Date.now()): string {
  if (hookSwitch("daily_check", root).value !== true) return "";
  const checked = read(root);
  if (now - checked.at > DAY_MS || checked.at > now) start(root, now);
  const fresh = checked.left.filter((l) => !checked.told.includes(l.key));
  if (!fresh.length) return "";
  write(root, { ...checked, told: [...checked.told, ...fresh.map((l) => l.key)] });
  return [
    "Hunch's daily check found text or files here that still follow a decision that was replaced or withdrawn:",
    ...fresh.slice(0, TELL).map((l) => `- ${l.text}`),
    ...(fresh.length > TELL ? [`- and ${fresh.length - TELL} more (\`hunch sync\`)`] : []),
    "Do the user's request first. At the end tell them this in one sentence and offer to fix it; change nothing for it before they say yes.",
  ].join("\n");
}

function start(root: string, now: number): void {
  const entry = process.argv[1];
  if (!entry || process.env.CI) return;
  try {
    mkdirSync(join(root, ".hunch-cache"), { recursive: true });
    if (existsSync(claim(root))) {
      if (now - statSync(claim(root)).mtimeMs < CLAIM_MS) return;
      rmSync(claim(root), { force: true });
    }
    writeFileSync(claim(root), String(process.pid), { flag: "wx" });
    const child = spawn(process.execPath, detachedNodeArgs([...process.execArgv, entry, "daily-check"]), { cwd: root, detached: true, stdio: "ignore", windowsHide: true });
    child.once("error", () => rmSync(claim(root), { force: true }));
    child.unref();
  } catch { /* tomorrow */ }
}
