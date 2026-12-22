import { describe, expect, it } from 'vitest';
import {
  ENOUGH_VOTES,
  lastName,
  lowestAgreement,
  outOfVotes,
  possessive,
} from '../src/lib/state-finding';
import { markField } from '../src/lib/vote-marks';
import { csvCell } from '../src/lib/votes-csv';

const pair = (state: string, agreed: number, sharedVotes: number) => ({
  rate: agreed / sharedVotes,
  state,
  agreed,
  sharedVotes,
});

describe('the finding on the front page', () => {
  it('is the lowest share, not the lowest count, among pairs with enough votes', () => {
    const items = [pair('AA', 80, 100), pair('BB', 90, 900), pair('CC', 0, ENOUGH_VOTES - 1)];
    expect(lowestAgreement(items)).toMatchObject({ state: 'BB' });
    expect(lowestAgreement([pair('CC', 0, 5)])).toBeNull();
  });

  it('reads as a sentence', () => {
    expect(outOfVotes(70, 983)).toBe('70 of 983 votes');
    expect(lastName('Baldwin, Tammy')).toBe('Baldwin');
    expect(possessive('Wisconsin')).toBe('Wisconsin’s');
  });
});

it('draws one mark for every vote', () => {
  const same = Array.from({ length: 123 }, (_, i) => i % 3 === 0);
  const field = markField(same, 50);
  const count = (path: string) => path.split('M').length - 1;
  expect(count(field.same)).toBe(41);
  expect(count(field.split)).toBe(82);
});

it('keeps a vote title from running as a spreadsheet formula', () => {
  expect(csvCell('=1+1')).toBe("'=1+1");
  expect(csvCell('A "B", C')).toBe('"A ""B"", C"');
  expect(csvCell(null)).toBe('');
});
