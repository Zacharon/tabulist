/**
 * What a snapshot must hold before it is published (scripts/snapshot/build.ts). A fresh
 * database has no earlier load for the ingest shrink guard to compare with, so a truncated
 * upstream file could otherwise publish a near-empty table. The floors sit well under the
 * counts of a normal load (docs/DEPLOY_VERCEL.md) and only catch a load that is obviously broken.
 */
import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { rosterDay } from '../../packages/core/src/congress';
import { formatIngestScope } from '../../packages/core/src/contracts/ingest';
import type { SnapshotPlan, SnapshotStep } from './scope';

type Floors = Readonly<Record<string, number>>;

export const SNAPSHOT_FLOORS: Floors = {
  // 12,771 people and 45,568 terms: every member of Congress since 1789.
  person: 10_000,
  term: 40_000,
  // 538 members in office. Every House term ends when a Congress does; a roster still without the
  // new terms two weeks later would show nearly nobody in office (`rosterDay`).
  current_member: 400,
  // 9,010 FEC candidates (2026 cycle; a new cycle starts much smaller).
  candidate: 100,
  // 483 Census shapes; 539 people with portraits (1,078 files, 539 after the 450x550 trim).
  district_map: 400,
  person_portrait: 400,
  // 440 House winners for the 120th Congress, from the committed curated file.
  member_elect: 400,
};

/**
 * The Congress before the one in office. It is finished, so its counts no longer move, and
 * without it departed members lose their record and the findings rest on a few votes. Voteview on
 * 2026-12-23: 1,235 House and 691 Senate roll calls in the 118th, 743 and 999 in the 119th. The
 * 119th had 405,604 positions and 20,648 bills on 2026-12-14.
 */
export const PREVIOUS_FLOORS: Floors = {
  previous_house_rollcall: 500,
  previous_senate_rollcall: 450,
  // About 430 and 100 positions to a roll call.
  previous_house_vote: 200_000,
  previous_senate_vote: 40_000,
  previous_bill: 10_000,
};

/** The Congress in office, once it is past its opening weeks: at least one roll call each. */
export const SEATED_FLOORS: Floors = {
  seated_house_vote: 300,
  seated_senate_vote: 60,
  seated_bill: 1,
};

export const floorsFor = (plan: Pick<SnapshotPlan, 'opening'>): Floors => ({
  ...SNAPSHOT_FLOORS,
  ...PREVIOUS_FLOORS,
  ...(plan.opening ? {} : SEATED_FLOORS),
});

/** The rows behind every floor. */
export async function countTables(
  query: (sql: string) => Promise<Record<string, unknown>[]>,
  { seated, previous }: Pick<SnapshotPlan, 'seated' | 'previous'>,
): Promise<Record<string, number>> {
  // The same "in office" as the site's own (packages/core/src/congress.ts).
  const day = new PgDialect().sqlToQuery(sql`${rosterDay}`).sql;
  const from: Record<string, string> = {
    ...Object.fromEntries(Object.keys(SNAPSHOT_FLOORS).map((table) => [table, table])),
    current_member: `person_card where term_start <= ${day} and (term_end is null or term_end > ${day})`,
  };
  for (const [name, congress] of Object.entries({ previous, seated })) {
    for (const chamber of ['house', 'senate']) {
      const rolls = `chamber = '${chamber}' and congress = ${congress}`;
      from[`${name}_${chamber}_rollcall`] = `rollcall where ${rolls}`;
      from[`${name}_${chamber}_vote`] =
        `vote_position where rollcall_id in (select id from rollcall where ${rolls})`;
    }
    from[`${name}_bill`] = `bill where congress = ${congress}`;
  }
  const counts: Record<string, number> = {};
  for (const [name, source] of Object.entries(from)) {
    const [row] = await query(`select count(*)::int as n from ${source}`);
    counts[name] = Number(row?.n ?? 0);
  }
  return counts;
}

export interface LatestRun {
  source: string;
  /** As stored on the run: `all`, `congress:119`, `cycle:2026`. */
  scope: string;
  status: string;
}

/** The reasons a snapshot must not be published; empty when it may. */
export function checkSnapshot(
  counts: Readonly<Record<string, number>>,
  floors: Floors,
  /** Every step the build must have loaded, with the latest run of each source and scope. */
  loaded?: { steps: readonly SnapshotStep[]; runs: readonly LatestRun[] },
): string[] {
  const problems: string[] = [];
  const status = new Map(loaded?.runs.map((run) => [`${run.source} ${run.scope}`, run.status]));
  for (const step of loaded?.steps ?? []) {
    if (!step.required) continue;
    const name = `${step.source} ${formatIngestScope(step.scope)}`;
    const latest = status.get(name);
    if (latest !== 'succeeded') problems.push(`${name}: latest run is ${latest ?? 'missing'}`);
  }
  for (const [table, floor] of Object.entries(floors)) {
    const count = counts[table];
    if (count === undefined) problems.push(`${table}: not counted`);
    else if (count < floor) problems.push(`${table}: ${count} rows, fewer than ${floor}`);
  }
  return problems;
}
