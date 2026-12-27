/** Records Hunch no longer writes but still reads: the pinned dependency snapshot and the person's
 *  choice of one regression test that an executable-behavior policy is bound to. Built by hand here,
 *  in the exact shape earlier releases left on disk. */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { canonicalHash } from "../src/constitution/canonical.js";
import { behaviorAttestationContentHash, type BehaviorAttestation } from "../src/constitution/behaviorAttestation.js";
import { dependencySnapshotTreeHash, type BehaviorDependencySnapshot } from "../src/constitution/behaviorDependencies.js";
import { shortHash } from "../src/core/ids.js";

const sha256 = (value: string): string => `sha256:${createHash("sha256").update(value).digest("hex")}`;
const sha1 = (char: string): string => `sha1:${char.repeat(40)}`;

function npmVersion(): string {
  const run = process.platform === "win32"
    ? spawnSync("npm.cmd --version", { encoding: "utf8", shell: true, windowsHide: true })
    : spawnSync("npm", ["--version"], { encoding: "utf8" });
  return run.stdout.trim();
}

/** The snapshot of a commit whose lockfile names no packages: an empty node_modules and its manifest. */
export function writeDependencySnapshot(root: string, commit: string): BehaviorDependencySnapshot {
  const show = (file: string): string => execFileSync("git", ["show", `${commit}:${file}`], { cwd: root, encoding: "utf8" });
  const packageJson = show("package.json");
  const packageLock = show("package-lock.json");
  const base = join(root, ".hunch-cache", "behavior-deps");
  const probe = join(base, "building", "node_modules");
  mkdirSync(probe, { recursive: true });
  const body = {
    input_hash: canonicalHash({ packageJson, packageLock }),
    package_json_hash: sha256(packageJson),
    sanitized_package_json_hash: sha256(packageJson),
    package_lock_hash: sha256(packageLock),
    dependency_projection_hash: canonicalHash({}),
    runtime: { node: process.version, npm: npmVersion(), platform: process.platform, arch: process.arch },
    allow_install_scripts: [] as string[],
    installed_lock_hash: sha256(""),
    native_binaries: [] as BehaviorDependencySnapshot["native_binaries"],
    node_modules_hash: dependencySnapshotTreeHash(probe),
    format_version: 2 as const,
    data_class: "private" as const,
    authority: "none" as const,
    effects: "cache_only" as const,
    writes: "cache_only" as const,
  };
  const content_hash = canonicalHash(body);
  const snapshot: BehaviorDependencySnapshot = { id: `g2deps_${shortHash(content_hash)}`, content_hash, ...body };
  const dir = join(base, snapshot.id);
  mkdirSync(join(dir, "node_modules"), { recursive: true });
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(snapshot));
  return snapshot;
}

export function behaviorAttestation(
  commit: string,
  snapshotIds: string[],
  overrides: Partial<BehaviorAttestation> = {},
): BehaviorAttestation {
  const record: BehaviorAttestation = {
    id: "",
    content_hash: "",
    candidate_id: "g2behavior_aaaaaaaaaa",
    candidate_hash: sha1("b"),
    commit,
    review_hash: sha1("d"),
    replay_id: "g2behaviorreplay_aaaaaaaaaa",
    replay_hash: sha1("c"),
    dependency_snapshot_ids: snapshotIds,
    disposition: "selected",
    actor: "human:test",
    reason: "The exact executable regression is the durable behavior.",
    supersedes: null,
    data_class: "private",
    authority: "none",
    effects: "review_only",
    created_at: "2026-07-11T20:00:00.000Z",
    ...overrides,
  };
  record.content_hash = behaviorAttestationContentHash(record);
  record.id = `g2behaviorattest_${shortHash(record.content_hash)}`;
  return record;
}

export function writeBehaviorAttestation(privateRoot: string, record: BehaviorAttestation): string {
  mkdirSync(join(privateRoot, "behavior-attestations"), { recursive: true });
  const file = join(privateRoot, "behavior-attestations", `${record.id}.json`);
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  return file;
}
