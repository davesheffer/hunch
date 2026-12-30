/**
 * A copy, inside Git's own folder, of every record made in this clone.
 *
 * A record travels in the next commit, which may be about something else. When that commit is
 * reverted, reset away or left on a deleted branch, the file goes with it although nobody meant
 * the record. The copy knows where the record was made, so the store can still tell it there
 * (`keptHere` decides), and the next commit on that branch carries the file again. Nothing is
 * written back into the checkout in between: an untracked file would show up in `git status` and
 * stand in the way of a checkout or merge that brings the same record.
 *
 * Only the public store's records are kept, per clone and shared by its worktrees; no commit,
 * clone or push can carry them. Removing a record through Hunch removes the copy. Best effort
 * throughout: a copy that can't be written never fails the capture.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { withoutCaptureLog, writeFileAtomic } from "../core/io.js";
import type { EntityKind } from "../core/types.js";
import { foreignRepoEnv } from "../extractors/git.js";
import { branchTip, headOf } from "../extractors/headfile.js";
import { goesNext, keptHere } from "../extractors/keptHere.js";
import { commonDir } from "./personalHome.js";

/** Kinds that hold what someone said or found, as against what Hunch derives by itself. */
export const KEPT_KINDS = ["decisions", "bugs", "constraints", "findings", "runbooks", "thoughts"] as const satisfies readonly EntityKind[];
const isKept = (kind: EntityKind): boolean => (KEPT_KINDS as readonly string[]).includes(kind);

export interface KeptEntry {
  /** `<kind>/<id>.json`, as the record sits under `.hunch/`. */
  path: string;
  /** Where it was made: the branch ("" with none checked out) and the commit HEAD was at. */
  branch: string;
  at: string;
  /** When, in ms. */
  made: number;
  /** The schema version `text` was written in. */
  version: number;
  text: string;
}

/** For which state of the checkout and of these branches the paths were the answer. */
interface Answer { key: string; tips: Record<string, string>; paths: string[] }

export class KeptRecords {
  private memo: { key: string; tips: Record<string, string>; here: Map<string, KeptEntry> } | null = null;

  private constructor(private readonly root: string, private readonly hunch: string, readonly dir: string) {}

  /** Null outside Git. */
  static open(root: string, hunchDir: string): KeptRecords | null {
    const common = commonDir(root);
    if (!common) return null;
    // Two set-ups in one repository (a monorepo's packages) keep apart.
    let prefix = "";
    try {
      let top = realpathSync(resolve(root));
      const from = top;
      while (!statSync(join(top, ".git"), { throwIfNoEntry: false }) && dirname(top) !== top) top = dirname(top);
      prefix = relative(top, from).replace(/\\/g, "/");
    } catch { return null; }
    return new KeptRecords(root, hunchDir, join(common, "hunch", "kept", prefix ? createHash("sha256").update(prefix).digest("hex").slice(0, 12) : "root"));
  }

  private file(path: string): string { return join(this.dir, path); }

  read(path: string): KeptEntry | null {
    try {
      const raw = JSON.parse(readFileSync(this.file(path), "utf8")) as Partial<KeptEntry>;
      return typeof raw.text === "string" && typeof raw.branch === "string" && typeof raw.at === "string"
        ? { path, branch: raw.branch, at: raw.at, made: Number(raw.made) || 0, version: Number(raw.version) || 1, text: raw.text } : null;
    } catch { return null; }
  }

  private write(e: KeptEntry): void {
    const { path, ...rest } = e;
    mkdirSync(dirname(this.file(path)), { recursive: true, mode: 0o700 });
    withoutCaptureLog(() => writeFileAtomic(this.file(path), `${JSON.stringify(rest)}\n`));
  }

  /** A record was written. `isNew`: no file held it before, so it was made here and now. */
  note(kind: EntityKind, id: string, text: string, version: number, isNew: boolean): void {
    if (!isKept(kind)) return;
    try {
      const path = `${kind}/${id}.json`;
      const had = this.read(path);
      if (!had && !isNew) return; // someone else's record, edited: Git has it
      const { branch, sha } = headOf(this.root);
      if (!had) return this.write({ path, branch, at: sha, made: Date.now(), version, text });
      // An edit made on another branch belongs to that branch until it is merged (`refresh`).
      if (had.text !== text && (had.branch === branch || isNew || !branchTip(this.root, had.branch))) this.write({ ...had, version, text });
    } catch { /* best effort */ }
  }

  /** A copy from Git's history, for a clone the record wasn't made in. */
  adopt(entry: KeptEntry): boolean {
    const had = this.read(entry.path);
    if (had && had.text !== entry.text) return false;
    try { this.write(entry); this.memo = null; return true; } catch { return false; }
  }

  forget(kind: EntityKind, id: string): boolean {
    if (!isKept(kind)) return false;
    const file = this.file(`${kind}/${id}.json`);
    try { if (!statSync(file, { throwIfNoEntry: false })) return false; rmSync(file, { force: true }); this.memo = null; return true; } catch { return false; }
  }

  forgetKind(kind: EntityKind): void {
    if (isKept(kind)) try { rmSync(join(this.dir, kind), { recursive: true, force: true }); this.memo = null; } catch { /* best effort */ }
  }

  private names(kind: string, dir: string): string[] {
    try { return readdirSync(join(dir, kind)).filter((n) => n.endsWith(".json")); } catch { return []; }
  }

  /** The kept records this checkout has no file for, and of those the ones that belong to it. */
  here(): Map<string, KeptEntry> {
    const missing: string[] = [];
    const seen: string[] = [];
    for (const kind of KEPT_KINDS) {
      const kept = this.names(kind, this.dir);
      if (!kept.length) continue;
      const present = new Set(this.names(kind, this.hunch));
      const gone = kept.filter((n) => !present.has(n)).sort();
      if (!gone.length) continue;
      seen.push(`${kind}:${statSync(join(this.dir, kind), { throwIfNoEntry: false })?.mtimeMs}`);
      missing.push(...gone.map((n) => `${kind}/${n}`));
    }
    if (!missing.length) return new Map();
    const head = headOf(this.root);
    const key = createHash("sha256").update(JSON.stringify([head, seen, missing])).digest("hex");
    const known = this.memo ?? this.answered();
    if (known?.key === key && Object.entries(known.tips).every(([branch, sha]) => branchTip(this.root, branch) === sha)) {
      this.memo = "here" in known ? known : { ...known, here: new Map(known.paths.flatMap((p) => { const e = this.read(p); return e ? [[p, e] as const] : []; })) };
      return this.memo.here;
    }
    const entries = missing.flatMap((p) => this.read(p) ?? []);
    const tips = Object.fromEntries([...new Set(entries.map((e) => e.branch).filter(Boolean))].map((b) => [b, branchTip(this.root, b)]));
    let here = new Map<string, KeptEntry>();
    try { here = keptHere(this.root, this.hunch, head, entries); } catch { /* git can't say: tell nothing */ }
    this.memo = { key, tips, here };
    try { withoutCaptureLog(() => writeFileAtomic(this.answerFile(), JSON.stringify({ key, tips, paths: [...here.keys()] } satisfies Answer))); } catch { /* asked again by the next process */ }
    return here;
  }

  /** What the last process found out, per checkout: git is asked again only once something moved. */
  private answerFile(): string {
    return join(this.dir, `here-${createHash("sha256").update(resolve(this.root)).digest("hex").slice(0, 12)}.json`);
  }

  private answered(): Answer | null {
    try {
      const a = JSON.parse(readFileSync(this.answerFile(), "utf8")) as Answer;
      return typeof a.key === "string" && Array.isArray(a.paths) && a.tips && typeof a.tips === "object" ? a : null;
    } catch { return null; }
  }

  /** Records of one kind that this checkout tells although it has no file for them. */
  records(kind: EntityKind): KeptEntry[] {
    return isKept(kind) ? [...this.here().values()].filter((e) => e.path.startsWith(`${kind}/`)) : [];
  }

  private next: { here: ReadonlyMap<string, KeptEntry>; entries: KeptEntry[] } | null = null;
  /** Of `records`, the ones the next commit on this branch brings the file of whatever it changes
   *  (next-commit only), unless Git ignores them. */
  goingNext(kind: EntityKind): KeptEntry[] {
    const here = this.here();
    if (this.next?.here !== here) {
      const head = headOf(this.root);
      let entries = head.branch ? [...here.values()].filter((e) => goesNext(this.root, head, e.path, e.text, e)) : [];
      if (entries.length) {
        const r = spawnSync("git", ["-C", this.hunch, "check-ignore", "-z", "--stdin"], { env: foreignRepoEnv(process.env), encoding: "utf8", windowsHide: true, timeout: 10_000, input: `${entries.map((e) => e.path).join("\0")}\0` });
        if (r.status !== 0 && r.status !== 1) return []; // git can't say: count files only, and ask again
        const ignored = new Set(r.stdout.split("\0"));
        entries = entries.filter((e) => !ignored.has(e.path));
      }
      this.next = { here, entries };
    }
    return this.next.entries.filter((e) => e.path.startsWith(`${kind}/`));
  }

  /** "" while nothing is missing, so the store's revision marks stay what they were. */
  stamp(kind?: EntityKind): string {
    const here = [...this.here().values()].filter((e) => !kind || e.path.startsWith(`${kind}/`));
    return here.length ? createHash("sha256").update(here.map((e) => `${e.path}\n${e.text}`).join("\n")).digest("hex").slice(0, 16) : "";
  }

  all(): KeptEntry[] {
    return KEPT_KINDS.flatMap((kind) => this.names(kind, this.dir).flatMap((n) => this.read(`${kind}/${n}`) ?? []));
  }

  /** Follow what Git brought to the branch a record was made on (a merged edit, a retirement),
   *  so an old wording never comes back. */
  refresh(version: number): void {
    const { branch } = headOf(this.root);
    for (const e of this.all()) {
      if (e.branch !== branch) continue;
      let text = "";
      try { text = readFileSync(join(this.hunch, e.path), "utf8"); } catch { continue; }
      if (text.trim() && text !== e.text) try { this.write({ ...e, version, text }); } catch { /* best effort */ }
    }
  }
}
