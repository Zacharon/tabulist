import type { CapabilityOutput } from '@civic-ledger/core';
import { formatNumber, formatShare, ordinal } from './format';

/** Wording for a member's vote figures. Client-safe: only types come from core. */

type Status = CapabilityOutput<'votes.attendance'>['totals']['missedRateStatus'];

export interface VoteFigures {
  congress: number | null;
  held: number | null;
  eligible: number | null;
  missed: number | null;
  status: Status;
  rate: number | null;
}

/** The figures of an Explore row or a profile's card. */
export const cardFigures = (card: {
  votesCongress: number | null;
  votesHeld: number | null;
  votesEligible: number | null;
  votesMissed: number | null;
  missedRateStatus: Status;
  missedVoteRate: number | null;
}): VoteFigures => ({
  congress: card.votesCongress,
  held: card.votesHeld,
  eligible: card.votesEligible,
  missed: card.votesMissed,
  status: card.missedRateStatus,
  rate: card.missedVoteRate,
});

export const RATE_HELP = '/methodology#explainer-missed-rate';

export const congressName = (congress: number) => `${ordinal(congress)} Congress`;

/** `2025–2026`: the two years most of a Congress falls in. It ends on January 3 of the next. */
export const congressYears = (congress: number) => `${1787 + 2 * congress}–${1788 + 2 * congress}`;

export const congressBegan = (congress: number) => `January 3, ${1787 + 2 * congress}`;

export const noVotesYet = (congress: number) => `No votes yet in the ${congressName(congress)}`;

/** Why a cell or a figure has no rate, in two or three words. */
export function noRateLabel(status: Status, isCurrent: boolean): string {
  if (status === 'few') return 'Too few votes';
  if (status === 'partial') return 'Partial record';
  return isCurrent ? 'No votes yet' : 'No data';
}

/** "Missed none of 743 roll calls", or what the record holds when a count would mislead. */
export function missedLine(
  { congress, held, eligible, missed, status }: VoteFigures,
  { isCurrent, seated }: { isCurrent: boolean; seated: number },
): string {
  if (congress === null || eligible === null || missed === null)
    return isCurrent ? noVotesYet(seated) : 'No votes on file';
  const where = `${formatNumber(eligible)} roll calls`;
  if (status === 'partial')
    return `On record for ${formatNumber(eligible)} of ${formatNumber(held)} roll calls`;
  return `Missed ${missed === 0 ? 'none' : formatNumber(missed)} of ${where}`;
}

/** The profile's "Votes missed" line: a rate, or the reason there is none. */
export function missedFact(
  figures: VoteFigures,
  who: { isCurrent: boolean; seated: number },
): { value: string | null; empty: string; note: string | null } {
  const { congress, status } = figures;
  const empty = noRateLabel(status, who.isCurrent);
  if (congress === null)
    return who.isCurrent
      ? { value: null, empty: 'None yet', note: noVotesYet(who.seated) }
      : { value: null, empty: 'No votes on file', note: null };
  if (status !== 'rated')
    return {
      value: null,
      empty,
      note: `${missedLine(figures, who)}, ${congressName(congress)}`,
    };
  return {
    value: formatShare(figures.rate),
    empty,
    note: `${formatNumber(figures.missed)} of ${formatNumber(figures.eligible)} roll calls, ${congressName(congress)}`,
  };
}

const NON_VOTING = new Set(['AS', 'DC', 'GU', 'MP', 'PR', 'VI']);

/**
 * The note shown instead of a rate when the source lists the member on only part of the roll
 * calls. It states the gap; what a gap means for delegates and for a Speaker is a House rule.
 */
export function partialRecordNote(
  figures: VoteFigures,
  member: { name: string; state: string | null; inHouse: boolean },
): string[] {
  const { congress, held, eligible } = figures;
  if (figures.status !== 'partial' || congress === null || held === null || eligible === null)
    return [];
  const chamber = member.inHouse ? 'House' : 'Senate';
  const facts = `The ${chamber} held ${formatNumber(held)} roll calls in the ${congressName(congress)} while ${member.name} served. The record lists a position on ${formatNumber(eligible)} of them.`;
  if (member.inHouse && member.state !== null && NON_VOTING.has(member.state))
    return [
      facts,
      'Delegates vote in the Committee of the Whole, but not when the full House votes. A missed-vote rate would not compare with other members, so we give none.',
    ];
  const missing = formatNumber(held - eligible);
  return [
    facts,
    `The other ${missing} carry no entry for ${member.name}, not even “not voting”. A rate from the rest alone would look better than the record supports, so we give none.${
      member.inHouse ? ' The House keeps no entry for a Speaker who does not vote.' : ''
    }`,
  ];
}
