import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { shortHash } from "../core/ids.js";
import type { HunchStore } from "../store/hunchStore.js";
import { canonicalHash } from "./canonical.js";
const HASH = /^sha1:[a-f0-9]{40}$/;
const HUMAN_ACTOR = /^(human|github|git):[^\s]+$/i;

export const BehaviorAttestationSchema = z.object({
  id: z.string().regex(/^g2behaviorattest_[a-f0-9]{10}$/),
  content_hash: z.string().regex(HASH),
  candidate_id: z.string().regex(/^g2behavior_[a-f0-9]{10}$/),
  candidate_hash: z.string().regex(HASH),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  review_hash: z.string().regex(HASH),
  replay_id: z.string().regex(/^g2behaviorreplay_[a-f0-9]{10}$/),
  replay_hash: z.string().regex(HASH),
  dependency_snapshot_ids: z.array(z.string().regex(/^g2deps_[a-f0-9]{10}$/)).min(1).max(2),
  disposition: z.enum(["selected", "rejected"]),
  actor: z.string().regex(HUMAN_ACTOR, "behavior attestation requires an explicit human actor (human:, github:, or git:)"),
  reason: z.string().trim().min(1).max(4000),
  supersedes: z.string().regex(/^g2behaviorattest_[a-f0-9]{10}$/).nullable(),
  data_class: z.literal("private"),
  authority: z.literal("none"),
  effects: z.literal("review_only"),
  created_at: z.string().datetime({ offset: true }),
}).strict();

export type BehaviorAttestation = z.infer<typeof BehaviorAttestationSchema>;

export function behaviorAttestationContentHash(attestation: BehaviorAttestation): string {
  const { id: _id, content_hash: _contentHash, ...body } = attestation;
  return canonicalHash(body);
}

/** Resolve exact-behavior supersession chains without timestamp trust. */
export function currentBehaviorAttestations(records: BehaviorAttestation[]): BehaviorAttestation[] {
  const parsed = records.map((record) => BehaviorAttestationSchema.parse(record));
  const byId = new Map(parsed.map((record) => [record.id, record]));
  if (byId.size !== parsed.length) throw new Error("duplicate behavior attestation id");
  const identity = (record: BehaviorAttestation): string => `${record.candidate_id}:${record.candidate_hash}`;
  const childCount = new Map<string, number>();
  for (const record of parsed) {
    if (!record.supersedes) continue;
    const parent = byId.get(record.supersedes);
    if (!parent) throw new Error(`behavior attestation ${record.id} supersedes missing ${record.supersedes}`);
    if (identity(parent) !== identity(record) || parent.commit !== record.commit) {
      throw new Error(`behavior attestation ${record.id} supersedes a different exact candidate`);
    }
    childCount.set(parent.id, (childCount.get(parent.id) ?? 0) + 1);
    if (childCount.get(parent.id)! > 1) throw new Error(`behavior attestation ${parent.id} has a branched supersession chain`);
  }
  for (const record of parsed) {
    const visited = new Set<string>();
    let cursor: BehaviorAttestation | undefined = record;
    while (cursor?.supersedes) {
      if (visited.has(cursor.id)) throw new Error(`behavior attestation chain contains a cycle at ${cursor.id}`);
      visited.add(cursor.id);
      cursor = byId.get(cursor.supersedes);
    }
  }
  const current = parsed.filter((record) => !childCount.has(record.id));
  const targets = new Set<string>();
  for (const record of current) {
    const key = identity(record);
    if (targets.has(key)) throw new Error(`behavior candidate ${key} has multiple current attestations`);
    targets.add(key);
  }
  return current.sort((left, right) => left.candidate_id.localeCompare(right.candidate_id) || left.id.localeCompare(right.id));
}

/** A person's choice of one exact regression test, which an executable-behavior policy is bound to.
 * Hunch no longer writes these; it reads the ones a repository already has, so such a policy keeps
 * being evaluated. The names and id prefixes on disk are unchanged. */
export class BehaviorAttestationRepository {
  constructor(private readonly store: HunchStore) {}

  list(): BehaviorAttestation[] {
    const dir = this.store.privateDir ? join(this.store.privateDir, "behavior-attestations") : undefined;
    if (!dir || !existsSync(dir)) return [];
    const records = readdirSync(dir)
      .filter((name) => name.endsWith(".json"))
      .sort()
      .map((name) => {
        try {
          if (!/^g2behaviorattest_[a-f0-9]{10}\.json$/.test(name)) throw new Error("unexpected attestation filename");
          const parsed = BehaviorAttestationSchema.parse(JSON.parse(readFileSync(join(dir, name), "utf8")));
          if (parsed.content_hash !== behaviorAttestationContentHash(parsed)
            || parsed.id !== `g2behaviorattest_${shortHash(parsed.content_hash)}`) {
            throw new Error(`behavior attestation ${parsed.id} content hash mismatch`);
          }
          if (name !== `${parsed.id}.json`) throw new Error(`filename does not match attestation ${parsed.id}`);
          return parsed;
        } catch (error) {
          throw new Error(`invalid behavior-attestations/${name}: ${(error as Error).message}`);
        }
      });
    currentBehaviorAttestations(records);
    return records;
  }

  current(): BehaviorAttestation[] {
    return currentBehaviorAttestations(this.list());
  }
}
