/** Which findings a commit message says it settles. Only a plain "fixes fnd_…" or a `fix:` subject
 *  that ends with the id counts: a finding wrongly called solved is worse than one told too long. */

const ID = "fnd_[0-9a-z]{6,}";
const VERB = "(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?)";
const SAID = new RegExp(`(?<![\\w-])${VERB}(?:\\s*:)?\\s+(?:(?:the\\s+)?findings?\\s+)?(${ID}(?:\\s*(?:,|&|and|,\\s*and)\\s*${ID})*)(.{0,30})`, "gi");
const SUBJECT = new RegExp(`^(?:fix(?:e[sd])?|hotfix|bugfix)(?:\\([^)]*\\))?!?:?\\s.*[([]\\s*(${ID}(?:\\s*,\\s*${ID})*)\\s*[)\\]](?:\\s*\\(#\\d+\\))?[.\\s]*$`, "i");
const NOT_YET = /(?:\b(?:not|never|without|partly|partially|part|half|todo:?|wip:?|will|would|should|must|needs?|cannot|attempts?|tr(?:y|ies|ying)|before|until|once|if|helps?|almost)|n't)(?:\s+[\w-]+){0,2}\s*$/i;
const NOT_YET_AFTER = /^\s*(?:later|next|partly|partially|in\s+part|soon|tomorrow|in\s+a\s+(?:later|follow))/i;
const HALF = /\b(?:partial(?:ly)?|partly|wip|part\s+(?:of|\d)|step\s+\d|first\s+step|attempt|try|workaround)\b/i;

export function settledBy(subject: string, body: string): string[] {
  if (/^(?:fixup|squash|amend)! |^revert\b/i.test(subject) || /^This reverts commit /m.test(body)) return [];
  const found = new Set<string>(), add = (ids: string): void => { for (const [id] of ids.matchAll(new RegExp(ID, "gi"))) found.add(id.toLowerCase()); };
  const own = SUBJECT.exec(subject);
  if (own && !HALF.test(subject)) add(own[1]!);
  for (const line of [subject, ...body.split(/\r?\n/)]) for (const m of line.matchAll(SAID)) {
    if (!NOT_YET.test(line.slice(0, m.index)) && !NOT_YET_AFTER.test(m[2]!)) add(m[1]!);
  }
  return [...found];
}

export interface Told { sha: string; at: number; subject: string; body: string }
/** The commits (newest first) that still count: no revert, and none that a later one took back.
 *  `undone`: the taken back ones, with the commit that did it. */
export function standing(commits: readonly Told[]): { stand: Told[]; undone: Map<string, string> } {
  const undone = new Map<string, string>(), gone = new Map<string, string>(), stand: Told[] = [];
  for (const c of commits) {
    const by = undone.get(c.sha) ?? gone.get(c.subject.replace(/ \(#\d+\)$/, ""));
    if (by) { undone.set(c.sha, by); gone.delete(c.subject.replace(/ \(#\d+\)$/, "")); continue; }
    const sha = /\bThis reverts commit ([0-9a-f]{40,64})\b/.exec(c.body)?.[1], quoted = /^Revert "(.*)"(?: \(#\d+\))?$/.exec(c.subject)?.[1];
    if (sha) undone.set(sha, c.sha);
    else if (quoted) gone.set(quoted.replace(/ \(#\d+\)$/, ""), c.sha);
    else stand.push({ ...c, subject: /^Reapply "(.*)"/.exec(c.subject)?.[1] ?? c.subject });
  }
  return { stand, undone };
}
