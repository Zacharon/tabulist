import type { Member } from '../../components/congress/types';
import { districtsOfZip } from './lookup';
import { districtId, parsePlace, placeName, stateName } from './places';
import type { SavedDelegation } from './saved-delegation';

/** Who represents a place, worked out on this device from the members the page already holds. */

const idOf = (member: Member) => districtId(member.state, member.district ?? 0);

/** Both senators, then the House member, for `wi-3` or an at-large `wy`. */
export function delegationOf(members: readonly Member[], id: string): Member[] {
  const state = parsePlace(id)?.state;
  if (!state) return [];
  return [
    ...senatorsOf(members, state),
    ...members.filter((m) => m.chamber === 'house' && idOf(m) === id),
  ];
}

export const senatorsOf = (members: readonly Member[], state: string): Member[] =>
  members.filter((m) => m.chamber === 'senate' && m.state === state);

export type ZipAnswer =
  | { kind: 'place'; id: string }
  | { kind: 'split'; text: string; ids: string[] }
  | { kind: 'help'; text: string };

/** The five digits of a ZIP code (a ZIP+4 is cut to them), or null. */
export const readZip = (typed: string): string | null =>
  /^(\d{5})(?:-\d{4})?$/.exec(typed.trim())?.[1] ?? null;

/** `file` is `/zip-districts-by-prefix.txt`, or null when it did not load. */
export function placeOfZip(file: string | null, zip: string, congress: number): ZipAnswer {
  if (file === null)
    return {
      kind: 'help',
      text: 'The ZIP code list did not load. Try again, or choose your state and district.',
    };
  const ids = districtsOfZip(file, zip, congress);
  if (!ids)
    return {
      kind: 'help',
      text: 'House districts have changed since our ZIP code list was made. Choose your state and district instead.',
    };
  const [only, ...more] = ids;
  if (!only)
    return {
      kind: 'help',
      text: `No district is listed for ZIP code ${zip}. It may be a post office box or a new code. Choose your state and district instead.`,
    };
  if (more.length === 0) return { kind: 'place', id: only };
  return {
    kind: 'split',
    text: `ZIP code ${zip} is split between ${ids.length} House districts. Choose yours.`,
    ids,
  };
}

/** States with a member on file, by name. */
export const statesOf = (members: readonly Member[]) =>
  [...new Set(members.map((m) => m.state))]
    .map((code) => ({ code, name: stateName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name));

/**
 * The districts to offer for a state, up to the highest on file, so that a vacant seat between
 * two others can still be chosen. Empty where one member serves the whole state.
 */
export function districtsOf(members: readonly Member[], state: string): number[] {
  const highest = Math.max(
    0,
    ...members
      .filter((m) => m.chamber === 'house' && m.state === state && idOf(m).includes('-'))
      .map((m) => m.district ?? 0),
  );
  return Array.from({ length: highest }, (_, at) => at + 1);
}

export const seatName = (member: Member): string =>
  member.chamber === 'senate'
    ? `Senator, ${stateName(member.state)}`
    : `House, ${placeName(idOf(member))}`;

const NO_SENATORS = new Set(['AS', 'DC', 'GU', 'MP', 'PR', 'VI']);

/** What a choice lacks, in words, so a vacancy never looks like a complete delegation. */
export function gapsIn(selected: readonly Member[]): string[] {
  const state = selected[0]?.state;
  if (!state) return [];
  const senators = selected.filter((m) => m.chamber === 'senate').length;
  const house = selected.length - senators;
  const gaps: string[] = [];
  if (NO_SENATORS.has(state)) gaps.push(`${stateName(state)} has no senators.`);
  else if (senators < 2)
    gaps.push(
      `Only ${senators} of 2 senators for ${stateName(state)} ${senators === 1 ? 'is' : 'are'} on file.`,
    );
  if (house === 0) gaps.push('No House member is included. The seat may be vacant or not on file.');
  if (house > 1) gaps.push('More than one House member is on file for this seat.');
  return gaps;
}

export const sameMembers = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((slug) => b.includes(slug));

/** Slugs identify people, not seats. Never infer a missing district or substitute a successor. */
export function restoreDelegation(
  members: readonly Member[],
  saved: SavedDelegation,
  congress: number,
  deviceCongress: number,
): { members: Member[]; message: string } {
  if (saved.congress !== congress || deviceCongress !== congress) {
    return {
      members: [],
      message:
        'Your saved selection needs a new check. Choose your members again for this Congress.',
    };
  }
  const bySlug = new Map(members.map((m) => [m.slug, m]));
  const found = saved.slugs.flatMap((slug) => bySlug.get(slug) ?? []);
  const house = found.find((m) => m.chamber === 'house');
  if (found.length === saved.slugs.length && !house) {
    return {
      members: [],
      message:
        'Only senators were saved. Check your district again for a House member, or choose senators only.',
    };
  }
  if (
    !house ||
    !sameMembers(
      delegationOf(members, idOf(house)).map((m) => m.slug),
      saved.slugs,
    )
  ) {
    return {
      members: [],
      message:
        'The roster no longer matches your saved members. Check your state and district again.',
    };
  }
  return {
    members: found,
    message:
      'Restored from this browser. Check the seats shown. We saved the members, so we cannot tell if your district changed.',
  };
}
