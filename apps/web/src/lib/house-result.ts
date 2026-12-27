import type { CapabilityOutput } from '@civic-ledger/core';
import { formatNumber } from './format';
import { partyMembers } from './party-record';
import { type SeatGroup, seatTone } from './seat-grid';

export type HouseResult = NonNullable<CapabilityOutput<'races.list'>['houseResult']>;

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const seats = (n: number) => `${formatNumber(n)} ${n === 1 ? 'seat' : 'seats'}`;

/**
 * The result in plain sentences, the party with the most seats first because that is the
 * answer. A list that does not name every winner says so instead of reading like a total.
 */
export function resultSentences(result: HouseResult): string[] {
  const byParty = result.byParty.toSorted((a, b) => b.seats - a.seats);
  const [most, ...rest] = byParty;
  if (!most) return [];
  if (result.winnersListed < result.votingSeats) {
    const counts = byParty.map((p) => `${p.party} ${formatNumber(p.seats)}`).join(', ');
    return [
      `The list on file names the winners of ${formatNumber(result.winnersListed)} of the ${formatNumber(result.votingSeats)} House seats so far: ${counts}.`,
    ];
  }
  return [
    `${capitalized(partyMembers(most.party))} won ${formatNumber(most.seats)} of the ${formatNumber(result.votingSeats)} House seats.`,
    ...rest.map((p) => `${capitalized(partyMembers(p.party))} won ${formatNumber(p.seats)}.`),
  ];
}

/** Squares for the seat chart, in the order core gives; seats with no winner on file are hollow. */
export function resultGroups(result: HouseResult): SeatGroup[] {
  let others = 0;
  const groups: SeatGroup[] = result.byParty.map((p) => {
    const tone = seatTone(p.party, others);
    if (tone.startsWith('other')) others++;
    return { tone, label: p.party, count: p.seats };
  });
  const missing = result.votingSeats - result.winnersListed;
  if (missing > 0) groups.push({ tone: 'vacant', label: 'No winner on file', count: missing });
  return groups;
}

/**
 * "112 of the 435 winners are not in the House today." Once the new Congress has begun the
 * comparison is with the last day of the old one.
 */
export function newcomerSentence(result: HouseResult, begun: boolean): string {
  const n = result.notInHouseNow;
  const all = formatNumber(result.winnersListed);
  if (n === 0) {
    return begun
      ? `All ${all} winners were already in the House.`
      : `All ${all} winners are in the House today.`;
  }
  const verb = begun ? (n === 1 ? 'was' : 'were') : n === 1 ? 'is' : 'are';
  return `${formatNumber(n)} of the ${all} winners ${verb} not in the House ${begun ? 'before' : 'today'}.`;
}

export const newcomerLabel = (begun: boolean) =>
  begun ? 'Not in the last House' : 'Not in the House today';

/** "2 of the 5 winners are", "The winner is". */
function newcomers(added: number, winners: number, begun: boolean): string {
  const verb = added === 1 ? (begun ? 'was' : 'is') : begun ? 'were' : 'are';
  return winners === 1
    ? `The winner ${verb}`
    : `${formatNumber(added)} of the ${formatNumber(winners)} winners ${verb}`;
}

/** The same answer for one state, counted from its own seats. */
export function stateSentences(
  state: string,
  items: readonly { winner: { party: string; fullName: string; alreadyInHouse: boolean } | null }[],
  begun: boolean,
): string[] {
  const winners = items.flatMap((i) => (i.winner ? [i.winner] : []));
  const [only] = winners;
  if (!only) return [];
  const absent = begun ? 'not in the House before' : 'not in the House today';
  if (items.length === 1) {
    return [
      `${only.fullName} won ${state}’s only House seat.`,
      ...(only.alreadyInHouse ? [] : [`${newcomers(1, 1, begun)} ${absent}.`]),
    ];
  }
  const parties = new Map<string, number>();
  for (const w of winners) parties.set(w.party, (parties.get(w.party) ?? 0) + 1);
  const ranked = [...parties].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en'));
  const [[party, count] = ['', 0], ...rest] = ranked;
  const added = winners.filter((w) => !w.alreadyInHouse).length;
  const missing = items.length - winners.length;
  const [second, ...others] = rest;
  // An even split names both parties at once: neither one "won" the state.
  const tied = second && second[1] === count && others.length === 0;
  const lead = tied
    ? [
        `${capitalized(partyMembers(party))} and ${partyMembers(second[0])} each won ${formatNumber(count)} of ${state}’s ${formatNumber(items.length)} House seats.`,
      ]
    : [
        count === items.length
          ? `${capitalized(partyMembers(party))} won ${count === 2 ? 'both' : `all ${formatNumber(count)}`} of ${state}’s House seats.`
          : `${capitalized(partyMembers(party))} won ${formatNumber(count)} of ${state}’s ${formatNumber(items.length)} House seats.`,
        ...rest.map(([p, n]) => `${capitalized(partyMembers(p))} won ${formatNumber(n)}.`),
      ];
  return [
    ...lead,
    ...(missing > 0 ? [`The list names no winner for ${seats(missing)}.`] : []),
    ...(added > 0 ? [`${newcomers(added, winners.length, begun)} ${absent}.`] : []),
  ];
}

/** "9 seats, 2 won by someone not in the House today" for one state's line. */
export function stateLine(items: readonly { winner: { alreadyInHouse: boolean } | null }[]): {
  seats: string;
  added: number;
  listed: number;
} {
  const winners = items.flatMap((i) => (i.winner ? [i.winner] : []));
  return {
    seats: seats(items.length),
    added: winners.filter((w) => !w.alreadyInHouse).length,
    listed: winners.length,
  };
}
