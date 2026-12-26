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

export function matchesVote(v: Vote, term: string) {
  const haystack = [
    v.description,
    v.bill?.title,
    v.bill && v.bill.billType + v.bill.number,
    v.policyArea?.name,
    v.rollcall.question,
  ]
    .join(' ')
    .toLowerCase();
  return term
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .every((word) => haystack.includes(word));
}
