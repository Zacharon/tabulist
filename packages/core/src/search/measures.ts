/**
 * Finding a bill, resolution or nominee by its words or number. No database: the static copy
 * filters its saved list with the same words.
 */
import { plainText } from './names';

/** The source writes what an amendment does as "To strike…", and a bill's title as "A bill to…". */
export const isAmendmentPurpose = (chamber: 'house' | 'senate', description: string) =>
  chamber === 'senate' && /^(To|In the nature of) /.test(description);

/** Said of nearly every measure, so they find nothing in particular. */
const COMMON = new Set('a act an and bill for in of on resolution the to'.split(' '));

/** "H.R. 1", "hr 1" and "HR1" are one number; so are "S. J. Res. 5" and "sjres5". */
const NUMBER = /\b(h|s)\s?(r|res|j\s?res|con\s?res)?\s?(\d{1,5})\b/g;
const joinNumbers = (text: string) => text.replace(NUMBER, (number) => number.replace(/\s/g, ''));

/** Every way to space a number in a title: " hres5 ", " h res 5 ", " hres 5 "… */
const spacings = ([chamber = '', kind = '', number = '']: string[]) =>
  [...kind.replace(/^(j|con)\s?/, '$1 ').split(' '), number]
    .filter(Boolean)
    .reduce((ways, part) => ways.flatMap((way) => [way + part, `${way} ${part}`]), [` ${chamber}`])
    .map((way) => `${way} `);

/**
 * What each word of a search must find in `measureText`, in any of its spellings: a word's start,
 * or a whole number. A bill's number among other words may also be one its title mentions.
 */
export function measureWords(typed: string): string[][] {
  const text = plainText(typed);
  const numbers = new Map([...text.matchAll(NUMBER)].map((n) => [joinNumbers(n[0]), n.slice(1)]));
  const all = joinNumbers(text).split(' ').filter(Boolean);
  const telling = all.filter((word) => !COMMON.has(word));
  const words = telling.length > 0 ? telling : all;
  const onlyNumbers = words.every((word) => numbers.has(word));
  return words.map((word) => {
    if (!/\d/.test(word)) return [` ${word}`];
    const parts = onlyNumbers ? undefined : numbers.get(word);
    return parts ? spacings(parts) : [` ${word} `];
  });
}

export function measureText(measure: {
  title: string;
  otherTitles: string[];
  bill: { billType: string; number: number } | null;
  policyArea: { name: string } | null;
}): string {
  const { title, otherTitles, bill, policyArea } = measure;
  const text = plainText([title, ...otherTitles, policyArea?.name ?? ''].join(' '));
  // A bill answers to its own number, not to one its title mentions ("consideration of H.R. 1").
  return bill ? ` ${text} ${bill.billType.toLowerCase()}${bill.number} ` : ` ${joinNumbers(text)} `;
}
