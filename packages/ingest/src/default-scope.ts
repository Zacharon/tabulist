import { congressOfDate } from '@civic-ledger/core';

/**
 * What the ingest commands load or report on when no scope is given: the Congress in office and
 * the FEC's two-year cycle. The two change on different days, the cycle on January 1 and the
 * Congress on January 3. The day is Washington's, because at 7 p.m. there on January 2 it is
 * already January 3 in UTC.
 */
export function defaultScope(now = new Date()): { congress: number; cycle: number } {
  // Swedish dates are written YYYY-MM-DD.
  const today = now.toLocaleDateString('sv-SE', { timeZone: 'America/New_York' });
  const year = Number(today.slice(0, 4));
  return { congress: congressOfDate(today), cycle: year % 2 === 0 ? year : year + 1 };
}
