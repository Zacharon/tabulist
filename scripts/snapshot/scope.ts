/**
 * Which Congress and election cycle a snapshot loads when the operator pins neither. The
 * calendar alone is wrong around a changeover: a Congress opens on January 3 with no votes, and
 * the election cycle that opens with it has almost no money until campaigns first report.
 */
import { rollcallsUrl } from '../../packages/ingest/src/adapters/voteview';

export interface SnapshotScope {
  congress: number;
  cycle: number;
}

/** Quarterly reports for January to March are due April 15 and reach the FEC files after that. */
const FIRST_REPORTS = '05-01';

/** `today` is an ISO date. `hasVotes` is asked only about a Congress in its first year. */
export async function snapshotScope(
  today: string,
  hasVotes: (congress: number) => Promise<boolean>,
): Promise<SnapshotScope> {
  const year = Number(today.slice(0, 4));
  const opened = today.slice(5) < '01-03' ? year - 1 : year;
  const seated = Math.floor((opened - 1789) / 2) + 1;
  const firstYear = 1787 + 2 * seated;
  const ready = opened !== firstYear || (await hasVotes(seated));
  return {
    congress: ready ? seated : seated - 1,
    cycle: today >= `${firstYear}-${FIRST_REPORTS}` ? firstYear + 1 : firstYear - 1,
  };
}

/**
 * True once Voteview lists a roll call from each chamber: a snapshot with only one would show the
 * other's members without votes. Throws when Voteview cannot be read, rather than guess.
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
  return ['House', 'Senate'].every((chamber) => text.includes(`\n${congress},${chamber},`));
}
