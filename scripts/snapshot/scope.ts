/**
 * Which Congress and election cycle a snapshot loads when the operator pins neither. The
 * calendar alone is wrong around a changeover: a Congress opens on January 3 with no votes, and
 * the election cycle that opens with it has almost no money until campaigns first report.
 */
import { Readable } from 'node:stream';
import { rollcallsUrl } from '../../packages/ingest/src/adapters/voteview';
import { headerCsvRows } from '../../packages/ingest/src/parse/csv';

export interface SnapshotScope {
  congress: number;
  cycle: number;
}

/** Quarterly reports for January to March are due April 15 and reach the FEC files after that. */
const FIRST_REPORTS = '05-01';

/** The Congress in office on an ISO date; each opens on January 3 of an odd year. */
function seatedCongress(today: string): number {
  const year = Number(today.slice(0, 4));
  const opened = today.slice(5) < '01-03' ? year - 1 : year;
  return Math.floor((opened - 1789) / 2) + 1;
}

/** Why a loaded database must not be published: its votes belong to another Congress. */
export function voteScopeProblem(latestVotes: number | null, today: string): string | null {
  const seated = seatedCongress(today);
  if (latestVotes === seated) return null;
  return `votes are from Congress ${latestVotes ?? '(none)'}, but the members in office are the ${seated}th's`;
}

/**
 * `today` is an ISO date. Null means a new Congress is seated but has no votes yet (`hasVotes` is
 * asked only in its first year): nothing should be published, because a build would pair the new
 * members with the last Congress's votes. The copy already online keeps showing the last Congress.
 */
export async function snapshotScope(
  today: string,
  hasVotes: (congress: number) => Promise<boolean>,
): Promise<SnapshotScope | null> {
  const seated = seatedCongress(today);
  const firstYear = 1787 + 2 * seated;
  if (today.startsWith(`${firstYear}-`) && !(await hasVotes(seated))) return null;
  return {
    congress: seated,
    cycle: today >= `${firstYear}-${FIRST_REPORTS}` ? firstYear + 1 : firstYear - 1,
  };
}

/**
 * True once Voteview lists a roll call from each chamber: a snapshot with only one would show the
 * other's members without votes. Throws when the file cannot be read, rather than guess.
 */
export async function hasVotesInBothChambers(
  congress: number,
  get: typeof fetch = fetch,
): Promise<boolean> {
  const url = rollcallsUrl(congress);
  const response = await get(url, { signal: AbortSignal.timeout(60_000) });
  if (response.status === 404) return false;
  if (!response.ok) throw new Error(`Voteview answered ${response.status} for ${url}`);
  const text = await response.text();
  if (!/^\uFEFF?"?congress"?,"?chamber"?,"?rollnumber"?,/.test(text)) {
    throw new Error(`Voteview answered with something that is not a roll-call file for ${url}`);
  }
  const chambers = new Set<string | undefined>();
  for await (const row of headerCsvRows(Readable.from([Buffer.from(text)]), ['rollnumber'])) {
    if (row.congress === String(congress) && row.rollnumber) chambers.add(row.chamber);
  }
  return chambers.has('House') && chambers.has('Senate');
}
