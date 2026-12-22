/**
 * What a snapshot must hold before it is published (scripts/snapshot/build.ts). A fresh
 * database has no earlier load for the ingest shrink guard to compare with, so a truncated
 * upstream file could otherwise publish a near-empty table. The floors sit well under the
 * counts of a normal load (measured 2026-12-14, docs/DEPLOY_VERCEL.md) and only catch a
 * load that is obviously broken.
 */
export const SNAPSHOT_FLOORS: Readonly<Record<string, number>> = {
  // 12,771 people and 45,568 terms: every member of Congress since 1789.
  person: 10_000,
  term: 40_000,
  // 538 members in office. Every term ends when a Congress does, so a build made before the
  // source lists the new terms would show nearly nobody in office.
  current_member: 400,
  // 1,680 roll calls and 405,604 positions late in the 119th Congress. A new congress starts
  // with none, so these only require that some votes loaded.
  rollcall: 1,
  vote_position: 100,
  // Positions of the Congress in office. New members beside the last Congress's votes, or votes
  // from one chamber only, must not be published; one roll call has about 430 and 100.
  house_vote: 300,
  senate_vote: 60,
  // 20,648 bills (119th); 9,010 FEC candidates (2026 cycle; a new cycle starts much smaller).
  bill: 1,
  candidate: 100,
  // 483 Census shapes; 539 people with portraits (1,078 files, 539 after the 450x550 trim).
  district_map: 400,
  person_portrait: 400,
  // 440 House winners for the 120th Congress, from the committed curated file.
  member_elect: 400,
};

const VOTES = 'vote_position v join rollcall r on r.id = v.rollcall_id where r.chamber =';

/** The rows behind each floor; `congress` is the one whose members are in office. */
export async function countTables(
  query: (sql: string) => Promise<Record<string, unknown>[]>,
  congress: number,
): Promise<Record<string, number>> {
  const from: Record<string, string> = {
    current_member:
      'person_card where term_start <= current_date and (term_end is null or term_end > current_date)',
    house_vote: `${VOTES} 'house' and r.congress = ${congress}`,
    senate_vote: `${VOTES} 'senate' and r.congress = ${congress}`,
  };
  const counts: Record<string, number> = {};
  for (const table of Object.keys(SNAPSHOT_FLOORS)) {
    const [row] = await query(`select count(*)::int as n from ${from[table] ?? table}`);
    counts[table] = Number(row?.n ?? 0);
  }
  return counts;
}

/** Every source `pnpm ingest all` runs; each must have succeeded in this build. */
export const SNAPSHOT_SOURCES = [
  'congress-legislators',
  'voteview',
  'fec-bulk',
  'govinfo-billstatus',
  'curated',
  'census-boundaries',
  'member-photos',
] as const;

/** The reasons a snapshot must not be published; empty when it may. */
export function checkSnapshot(
  counts: Readonly<Record<string, number>>,
  latestRuns: readonly { source: string; status: string }[],
  floors: Readonly<Record<string, number>> = SNAPSHOT_FLOORS,
  checkRuns = true,
): string[] {
  const problems: string[] = [];
  const status = new Map(latestRuns.map((run) => [run.source, run.status]));
  for (const source of checkRuns ? SNAPSHOT_SOURCES : []) {
    const latest = status.get(source);
    if (latest !== 'succeeded') problems.push(`${source}: latest run is ${latest ?? 'missing'}`);
  }
  for (const [table, floor] of Object.entries(floors)) {
    const count = counts[table];
    if (count === undefined) problems.push(`${table}: not counted`);
    else if (count < floor) problems.push(`${table}: ${count} rows, fewer than ${floor}`);
  }
  return problems;
}
