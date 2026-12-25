import { matchNames, plainText } from '@civic-ledger/core/search';
import type { Answer } from './lookup';
import { districtId, placeName } from './places';

export interface Member {
  slug: string;
  fullName: string;
  state: string | null;
  /** null for a senator. */
  district: number | null;
}

/** `/member-names.txt`: `slug<tab>name<tab>tx-29`, one line for each member in office. */
export const namesFile = (people: Member[]) =>
  people
    .map(({ slug, fullName, state, district }) =>
      [slug, fullName, state ? districtId(state, district ?? 0) : ''].join('\t').concat('\n'),
    )
    .join('');

const MOST_CHOICES = 8;

/** Who was meant by a name, looked up on this device in a file it downloads whole. */
export function answerName(file: string, typed: string): Answer {
  const people = file
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split('\t') as [slug: string, name: string, place: string]);
  const { order, close } = matchNames(
    typed,
    people.map(([, name]) => ({ text: plainText(name), isCurrent: true })),
  );
  const links = order.flatMap((at) => {
    const [slug, name, place] = people[at] ?? [];
    if (!slug || !name) return [];
    return [{ href: `/people/${slug}`, label: place ? `${name} (${placeName(place)})` : name }];
  });
  const [only] = links;
  if (only && links.length === 1 && !close) return { kind: 'go', href: only.href };
  if (only && links.length <= MOST_CHOICES)
    return {
      kind: 'choices',
      text: close ? 'Did you mean:' : 'More than one member of Congress fits that name:',
      links,
    };
  return {
    kind: 'help',
    text: only
      ? `${links.length} members of Congress fit that name. Type the first and last name.`
      : 'No one in Congress now has that name. For your own members, start with your house number, such as 2 E Main St, Madison, WI, or type your ZIP code.',
  };
}
