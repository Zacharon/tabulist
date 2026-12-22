import { formatNumber } from './format';

const PLURAL: Record<string, string> = {
  Republican: 'Republicans',
  Democrat: 'Democrats',
  Democratic: 'Democrats',
};

/** "Republicans", for a sentence about most of a party. */
export function partyMembers(party: string): string {
  return PLURAL[party] ?? `members of the ${party}${/party$/i.test(party) ? '' : ' party'}`;
}

/**
 * One sentence in one shape for every member, whichever way it points: the count that went
 * against the party, unless there is none. The number is split out so the page can set it apart.
 */
export function partySentence(
  name: string,
  record: { party: string; compared: number; withParty: number },
): { before: string; count: string } {
  const against = record.compared - record.withParty;
  const most = partyMembers(record.party);
  return against === 0
    ? {
        before: `${name} voted with most ${most} on`,
        count: `all ${formatNumber(record.compared)} votes`,
      }
    : {
        before: `${name} voted against most ${most} on`,
        count: `${formatNumber(against)} of ${formatNumber(record.compared)} votes`,
      };
}
