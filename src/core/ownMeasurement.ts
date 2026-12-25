/** Until 2.2.0 Hunch wrote a finding into the project's memory whenever its own ranking measurement
 *  changed its verdict. It is about Hunch, not the project, and names two files of Hunch's own
 *  source. The file stays where it is; no read brings it up. */
export function isOwnMeasurement(record: unknown): boolean {
  const r = record as { title?: unknown; affected_files?: unknown; provenance?: { source?: unknown } } | null;
  return r?.provenance?.source === "task_rank_eval"
    && typeof r.title === "string" && /^Task ranking evaluation verdict changed: [\w-]+ → [\w-]+ at \d+ task records$/.test(r.title)
    && JSON.stringify(r.affected_files) === '["src/core/taskRanking.ts","src/core/taskRankingMode.ts"]';
}
