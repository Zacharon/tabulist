import { formatNumber } from './format';

/** Below this many shared votes a rate says little, so pairs are kept out of any ranking. */
export const ENOUGH_VOTES = 100;

export interface Pair {
  state: string;
  sharedVotes: number;
  agreed: number;
  rate: number | null;
}

/** The home page's finding: the pair that agreed least, among those with enough votes. */
export function lowestAgreement<P extends Pair>(items: readonly P[]): P | null {
  return items.reduce<P | null>((lowest, item) => {
    if (item.rate === null || item.sharedVotes < ENOUGH_VOTES) return lowest;
    return lowest === null || item.rate < (lowest.rate ?? 1) ? item : lowest;
  }, null);
}

/** "70 of 983 votes", or "all 61 votes" and "none of 12 votes" where that is the plain way. */
export function outOfVotes(agreed: number, shared: number): string {
  if (agreed === shared) return `all ${formatNumber(shared)} votes`;
  return `${agreed === 0 ? 'none' : formatNumber(agreed)} of ${formatNumber(shared)} votes`;
}

export function lastName(sortName: string): string {
  return sortName.split(',')[0]?.trim() || sortName;
}

export function possessive(name: string): string {
  return name.endsWith('s') ? `${name}’` : `${name}’s`;
}
