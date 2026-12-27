import { describe, expect, it } from 'vitest';
import {
  type HouseResult,
  newcomerSentence,
  resultGroups,
  resultSentences,
  stateSentences,
} from '../src/lib/house-result';

const result = (over: Partial<HouseResult> = {}): HouseResult =>
  ({
    congress: 120,
    publishedOn: '2026-12-17',
    sourceUrl: 'https://example.test/list',
    votingSeats: 435,
    winnersListed: 435,
    byParty: [
      { party: 'Democrat', seats: 175 },
      { party: 'Republican', seats: 260 },
    ],
    notInHouseNow: 112,
    ...over,
  }) as HouseResult;

const won = (party: string, alreadyInHouse = true, fullName = 'A Member') => ({
  winner: { party, alreadyInHouse, fullName },
});

describe('who won the House', () => {
  it('names the party with the most seats first, whichever party that is', () => {
    expect(resultSentences(result())).toEqual([
      'Republicans won 260 of the 435 House seats.',
      'Democrats won 175.',
    ]);
  });

  it('never reads a partial list as a result', () => {
    const partial = result({
      winnersListed: 3,
      byParty: [
        { party: 'Democrat', seats: 1 },
        { party: 'Republican', seats: 2 },
      ],
    });
    const [only, ...rest] = resultSentences(partial);
    expect(only).toBe(
      'The list on file names the winners of 3 of the 435 House seats so far: Republican 2, Democrat 1.',
    );
    expect(rest).toEqual([]);
    expect(resultGroups(partial).map((g) => [g.tone, g.count])).toEqual([
      ['democratic', 1],
      ['republican', 2],
      ['vacant', 432],
    ]);
  });

  it('keeps the chart in the documented party order, not by result', () => {
    expect(resultGroups(result()).map((g) => g.label)).toEqual(['Democrat', 'Republican']);
  });

  it('says today only until the new Congress begins', () => {
    expect(newcomerSentence(result(), false)).toBe(
      '112 of the 435 winners are not in the House today.',
    );
    expect(newcomerSentence(result(), true)).toBe(
      '112 of the 435 winners were not in the House before.',
    );
    expect(newcomerSentence(result({ notInHouseNow: 1 }), false)).toContain(
      '1 of the 435 winners is',
    );
  });
});

describe('who won one state', () => {
  it('counts the seats of the state', () => {
    expect(
      stateSentences(
        'Wisconsin',
        [won('Republican'), won('Democrat', false), won('Republican')],
        false,
      ),
    ).toEqual([
      'Republicans won 2 of Wisconsin’s 3 House seats.',
      'Democrats won 1.',
      '1 of the 3 winners is not in the House today.',
    ]);
  });

  it('names both parties at once when a state splits evenly', () => {
    expect(stateSentences('Wisconsin', [won('Republican'), won('Democrat')], false)).toEqual([
      'Democrats and Republicans each won 1 of Wisconsin’s 2 House seats.',
    ]);
  });

  it('handles a clean sweep, an only seat, a gap and no list', () => {
    expect(stateSentences('Iowa', [won('Republican'), won('Republican')], false)).toEqual([
      'Republicans won both of Iowa’s House seats.',
    ]);
    expect(stateSentences('Alaska', [won('Republican', true, 'B Name')], false)).toEqual([
      'B Name won Alaska’s only House seat.',
    ]);
    expect(stateSentences('Ohio', [won('Democrat'), { winner: null }], false)).toEqual([
      'Democrats won 1 of Ohio’s 2 House seats.',
      'The list names no winner for 1 seat.',
    ]);
    expect(stateSentences('Ohio', [won('Democrat', false), { winner: null }], false)).toEqual([
      'Democrats won 1 of Ohio’s 2 House seats.',
      'The list names no winner for 1 seat.',
      'The winner is not in the House today.',
    ]);
    expect(stateSentences('Ohio', [{ winner: null }], false)).toEqual([]);
  });
});
