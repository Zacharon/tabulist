/** `/data/v1/members.csv`: everyone in office, one row each, for a spreadsheet. */
import { csvCell } from '../../apps/web/src/lib/votes-csv';
import type { CapabilityOutput } from '../../packages/core/src';

type Profile = CapabilityOutput<'people.get'>;

const dollars = (cents: number | null) => (cents === null ? null : (cents / 100).toFixed(2));
const COLUMNS: [name: string, value: (p: Profile, site: string) => string | number | null][] = [
  ['name', (p) => p.person.fullName],
  ['chamber', (p) => p.card.chamber],
  ['state', (p) => p.card.state],
  ['district', (p) => p.card.district],
  ['party', (p) => p.card.party],
  ['in_congress_since', (p) => p.card.serviceStart],
  ['term_ends', (p) => p.card.termEnd],
  ['votes_congress', (p) => p.card.votesCongress],
  ['votes_on_record', (p) => p.card.votesEligible],
  ['votes_missed', (p) => p.card.votesMissed],
  ['missed_vote_rate', (p) => p.card.missedVoteRate],
  ['money_cycle', (p) => p.card.moneyCycle],
  ['raised_usd', (p) => dollars(p.card.totalReceiptsCents)],
  ['pac_share', (p) => p.card.pacShare],
  ['small_donor_share', (p) => p.card.smallDollarShare],
  ['small_donor_through', (p) => p.card.smallDollarAsOf],
  ['outside_support_usd', (p) => dollars(p.card.outsideSupportCents)],
  ['outside_oppose_usd', (p) => dollars(p.card.outsideOpposeCents)],
  ['phone', (p) => p.contact?.phone ?? null],
  ['office', (p) => p.contact?.office ?? null],
  ['website', (p) => p.contact?.website ?? null],
  ['bioguide_id', (p) => p.identifiers.find((i) => i.scheme === 'bioguide')?.value ?? null],
  ['tabulist_page', (p, site) => `${site}/people/${p.person.slug}`],
];

export function membersCsv(profiles: Profile[], site: string): string {
  const lines = profiles.map((p) => COLUMNS.map(([, value]) => csvCell(value(p, site))).join(','));
  return `${[COLUMNS.map(([name]) => name).join(','), ...lines].join('\r\n')}\r\n`;
}
