import { measureText, measureWords } from '@civic-ledger/core/search';
import type { Vote } from '../components/congress/types';

export const votePath = (r: Pick<Vote['rollcall'], 'chamber' | 'number' | 'congress'>) =>
  `/congress#vote-${r.congress}-${r.chamber}-${r.number}`;
export const billPath = (b: NonNullable<Vote['bill']>) =>
  `/congress#bill-${b.congress}-${b.billType}-${b.number}`;

export function weekOf(day: string) {
  const start = new Date(day + 'T00:00:00Z');
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  const monday = start.toISOString().slice(0, 10);
  start.setUTCDate(start.getUTCDate() + 6);
  return { monday, sunday: start.toISOString().slice(0, 10) };
}

export const easternDay = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' }).format(new Date());

export function matchesVote(
  v: Pick<Vote, 'bill' | 'policyArea' | 'description'> & { rollcall: { question: string } },
  term: string,
) {
  const words = measureWords(term);
  // Clearing the filter shows every vote. Punctuation alone identifies none.
  if (words.length === 0) return term.trim() === '';
  // A citation identifies the linked bill, not an incidental reference in a motion.
  const citation = words
    .map(([joined = '']) => joined.trim())
    .find((word) => /^[hs](?:r|res|jres|conres)?\d+$/.test(word));
  if (citation && (!v.bill || citation !== v.bill.billType.toLowerCase() + v.bill.number))
    return false;
  const text = measureText({
    title: v.bill?.title ?? '',
    otherTitles: [v.description ?? '', v.rollcall.question],
    bill: v.bill,
    policyArea: v.policyArea,
  });
  return words.every((spellings) => spellings.some((word) => text.includes(word)));
}
