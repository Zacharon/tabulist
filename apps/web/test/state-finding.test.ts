import { describe, expect, it } from 'vitest';
import {
  agreementBands,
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

describe('agreementBands', () => {
  it('keeps ten 10-point bands when fewer than 15 states are in 90–100%', () => {
    const items = [pair('AA', 85, 100), pair('BB', 95, 100), pair('CC', 100, 100)];
    const { bands, splitTop } = agreementBands(items);
    expect(splitTop).toBe(false);
    expect(bands).toHaveLength(10);
    expect(bands[8]?.label).toBe('80 to 90%');
    expect(bands[8]?.items.map((p) => p.state)).toEqual(['AA']);
    expect(bands[9]?.label).toBe('90 to 100%');
    expect(bands[9]?.items.map((p) => p.state)).toEqual(['BB', 'CC']);
  });

  it('splits 90–100% into 2-point rows when 15 or more states cluster there', () => {
    const rates = [
      0.899, 0.9, 0.91, 0.92, 0.925, 0.93, 0.94, 0.945, 0.95, 0.96, 0.965, 0.97, 0.98, 0.99, 0.995,
      1.0,
    ];
    const items = rates.map((rate, i) => ({
      state: `S${i}`,
      sharedVotes: 200,
      agreed: Math.round(rate * 200),
      rate,
    }));
    const { bands, splitTop } = agreementBands(items);
    expect(splitTop).toBe(true);
    expect(bands).toHaveLength(14);
    expect(bands.slice(8).map((b) => [b.label, b.items.length])).toEqual([
      ['80 to 90%', 1],
      ['90 to 92%', 2],
      ['92 to 94%', 3],
      ['94 to 96%', 3],
      ['96 to 98%', 3],
      ['98 to 100%', 4],
    ]);
    expect(bands.flatMap((b) => b.items)).toHaveLength(items.length);
  });
});
