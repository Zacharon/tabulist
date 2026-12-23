/**
 * What a snapshot loads: the Congress in office and the one before it, each with the election
 * cycle that ends in it. The database starts empty, so whatever is not loaded here is not on the
 * site. The calendar alone is wrong around a changeover: a Congress opens on January 3 with no
 * votes, and its election cycle has almost no money until campaigns first report.
 */
import { Readable } from 'node:stream';
import { congressOfDate } from '../../packages/core/src/congress';
import type { IngestScope, SourceId } from '../../packages/core/src/contracts/ingest';
import { govinfoBillstatusAdapter } from '../../packages/ingest/src/adapters/govinfo-billstatus';
import { rollcallsUrl } from '../../packages/ingest/src/adapters/voteview';
import { headerCsvRows } from '../../packages/ingest/src/parse/csv';

/** Quarterly reports for January to March are due April 15 and reach the FEC files after that. */
const FIRST_REPORTS = '05-01';
/**
 * Until this day of its first year a new Congress may still lack votes in one chamber, bills of
 * some type, or both. Its votes and bills are loaded when they are published, and a load that
 * fails is rolled back and left out. From this day on they are required like everything else.
 */
const OPENING_UNTIL = '03-01';

export interface SnapshotStep {
  source: SourceId;
  scope: IngestScope;
  /** False: published without it when the source has nothing usable yet. */
  required: boolean;
}

export interface SnapshotPlan {
  seated: number;
  previous: number;
  /** The seated Congress has just opened, so the site may have none of its votes. */
  opening: boolean;
  /** In load order: what later sources join against comes first, older data before newer. */
  steps: SnapshotStep[];
}

export interface SnapshotPins {
  congress?: number | undefined;
  cycle?: number | undefined;
}

/** What the sources have for a Congress that has just opened; asked only then. */
export interface Published {
  votes(congress: number): Promise<boolean>;
  bills(congress: number): Promise<boolean>;
}

/** The two-year election cycle that ends in a Congress: 2026 for the 119th. */
const cycleOf = (congress: number) => 1788 + 2 * congress;

/** `today` is an ISO date. A pinned Congress counts as the one in office. */
export async function snapshotPlan(
  today: string,
  published: Published,
  pins: SnapshotPins = {},
): Promise<SnapshotPlan> {
  const seated = pins.congress ?? congressOfDate(today);
  const previous = seated - 1;
  const firstYear = cycleOf(previous) + 1;
  const opening = pins.congress === undefined && today < `${firstYear}-${OPENING_UNTIL}`;

  const newest =
    pins.cycle ?? (today >= `${firstYear}-${FIRST_REPORTS}` ? cycleOf(seated) : cycleOf(previous));
  const cycles = [...new Set([cycleOf(previous), newest])]
    .filter((cycle) => cycle <= newest)
    .sort((a, b) => a - b);

  const all = (source: SourceId): SnapshotStep => ({
    source,
    scope: { kind: 'all' },
    required: true,
  });
  const congresses = async (source: SourceId, has: (congress: number) => Promise<boolean>) => {
    const step = (congress: number, required: boolean): SnapshotStep => ({
      source,
      scope: { kind: 'congress', congress },
      required,
    });
    const loadSeated = !opening || (await has(seated));
    return [step(previous, true), ...(loadSeated ? [step(seated, !opening)] : [])];
  };
  return {
    seated,
    previous,
    opening,
    steps: [
      all('congress-legislators'),
      ...(await congresses('voteview', published.votes)),
      ...cycles.map((cycle) => ({
        source: 'fec-bulk' as const,
        scope: { kind: 'cycle' as const, cycle },
        required: true,
      })),
      ...(await congresses('govinfo-billstatus', published.bills)),
      all('curated'),
      all('census-boundaries'),
      all('member-photos'),
    ],
  };
}

/** True once Voteview lists a roll call. Throws when the file cannot be read, rather than guess. */
export async function votesPublished(
  congress: number,
  get: typeof fetch = fetch,
): Promise<boolean> {
  const url = rollcallsUrl(congress);
  const response = await get(url, { signal: AbortSignal.timeout(60_000) });
  if (response.status === 404) return false;
  if (!response.ok) throw new Error(`Voteview answered ${response.status} for ${url}`);
  const text = await response.text();
  const header = text.slice(0, text.indexOf('\n')).toLowerCase();
  if (!['congress', 'chamber', 'rollnumber'].every((column) => header.includes(column))) {
    throw new Error(`Voteview answered with something that is not a roll-call file for ${url}`);
  }
  for await (const row of headerCsvRows(Readable.from([Buffer.from(text)]), ['rollnumber'])) {
    if (row.congress === String(congress) && row.rollnumber) return true;
  }
  return false;
}

/** True once GovInfo has a file for every bill type; the loader needs all eight. */
export async function billsPublished(
  congress: number,
  get: typeof fetch = fetch,
): Promise<boolean> {
  const { requests } = await govinfoBillstatusAdapter.plan(
    { kind: 'congress', congress },
    { repoRoot: '' },
  );
  for (const { url } of requests) {
    if (!url) continue;
    const response = await get(url, { method: 'HEAD', signal: AbortSignal.timeout(60_000) });
    if (response.status === 404) return false;
    if (!response.ok) throw new Error(`GovInfo answered ${response.status} for ${url}`);
  }
  return true;
}
