import type { CapabilityOutput } from '@civic-ledger/core';
import { lastName } from './state-finding';

/** Quoted when needed; a leading formula sign is defused so a spreadsheet shows it as text. */
export function csvCell(value: string | number | null): string {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

const COLUMN = { yea: 'yes', nay: 'no' } as Record<string, string>;

export function votesCsv(
  shared: CapabilityOutput<'votes.shared'>,
  sortNames: readonly [string, string],
): string {
  const [a, b] = sortNames.map((name) => lastName(name)) as [string, string];
  const rows: (string | number | null)[][] = [
    [
      'date',
      'congress',
      'session',
      'roll_call',
      'question',
      'title',
      a === b ? shared.a.fullName : a,
      a === b ? shared.b.fullName : b,
      'same_way',
      'yes_total',
      'no_total',
      'official_url',
    ],
    ...shared.votes.map((v) => [
      v.rollcall.voteDate,
      v.rollcall.congress,
      v.rollcall.session,
      v.rollcall.clerkNumber,
      v.rollcall.question,
      v.title,
      COLUMN[v.a] ?? v.a,
      COLUMN[v.b] ?? v.b,
      v.same ? 'yes' : 'no',
      v.tally.yea,
      v.tally.nay,
      v.officialUrl,
    ]),
  ];
  return `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
