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

export interface AgreementBand<P extends Pair> {
  label: string;
  items: P[];
}

const TOP_SPLIT_THRESHOLD = 15;

/**
 * Group pairs into 10-point bands. When 15 or more cluster in 90–100%, split that top band
 * into 2-point rows so states spread out; every pair lands in exactly one row.
 */
export function agreementBands<P extends Pair>(
  ranked: readonly P[],
): { bands: AgreementBand<P>[]; splitTop: boolean } {
  const tenths = Array.from({ length: 10 }, (_, n) =>
    ranked.filter((p) => Math.min(9, Math.floor((p.rate ?? 0) * 10)) === n),
  );
  const top = tenths[9] ?? [];
  const splitTop = top.length >= TOP_SPLIT_THRESHOLD;
  const bands: AgreementBand<P>[] = tenths.slice(0, splitTop ? 9 : 10).map((items, n) => ({
    label: `${n * 10} to ${n * 10 + 10}%`,
    items,
  }));
  if (splitTop) {
    for (let i = 0; i < 5; i += 1) {
      const low = 90 + i * 2;
      bands.push({
        label: `${low} to ${low + 2}%`,
        items: top.filter((p) => Math.min(4, Math.floor(((p.rate ?? 0) * 100 - 90) / 2)) === i),
      });
    }
  }
  return { bands, splitTop };
}
