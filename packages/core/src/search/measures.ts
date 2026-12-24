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
const joinNumbers = (text: string) =>
  text.replace(NUMBER, (_, chamber: string, kind = '', number: string) =>
    [chamber, kind.replace(/\s/g, ''), number].join(''),
  );

/** What each word of a search must find in `measureText`: a word's start, or a whole number. */
export function measureWords(typed: string): string[] {
  const all = joinNumbers(plainText(typed)).split(' ').filter(Boolean);
  const telling = all.filter((word) => !COMMON.has(word));
  return (telling.length > 0 ? telling : all).map((word) =>
    /\d/.test(word) ? ` ${word} ` : ` ${word}`,
  );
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
