import { describe, expect, it } from 'vitest';
import {
  congressBegan,
  congressYears,
  missedFact,
  missedLine,
  partialRecordNote,
  type VoteFigures,
} from '../src/lib/vote-record';

const figures = (over: Partial<VoteFigures>): VoteFigures => ({
  congress: 119,
  held: 743,
  eligible: 743,
  missed: 20,
  status: 'rated',
  rate: 20 / 743,
  ...over,
});
const now = { isCurrent: true, seated: 120 };

describe('vote figures in words', () => {
  it('names the Congress behind every rate', () => {
    expect(missedFact(figures({}), now)).toMatchObject({
      value: '3%',
      note: '20 of 743 roll calls, 119th Congress',
    });
    expect(congressYears(119)).toBe('2025–2026');
    expect(congressBegan(120)).toBe('January 3, 2027');
  });

  it('tells a new member’s reader there are no votes yet, never 0%', () => {
    const none = figures({
      congress: null,
      held: null,
      eligible: null,
      missed: null,
      status: 'none',
      rate: null,
    });
    expect(missedFact(none, now)).toEqual({
      value: null,
      empty: 'None yet',
      note: 'No votes yet in the 120th Congress',
    });
    expect(missedLine(none, now)).toBe('No votes yet in the 120th Congress');
    expect(missedLine(none, { ...now, isCurrent: false })).toBe('No votes on file');
  });

  it('replaces the Speaker’s 0% with what the record holds', () => {
    const speaker = figures({ eligible: 580, missed: 0, status: 'partial', rate: null });
    const fact = missedFact(speaker, now);
    expect(fact.value).toBeNull();
    expect(fact.note).toBe('On record for 580 of 743 roll calls, 119th Congress');
    const note = partialRecordNote(speaker, { name: 'Johnson', state: 'LA', inHouse: true });
    expect(note.join(' ')).toContain('The other 163 carry no entry for Johnson');
    expect(note.join(' ')).toContain('Speaker');
    const delegate = partialRecordNote(figures({ eligible: 85, status: 'partial', rate: null }), {
      name: 'Plaskett',
      state: 'VI',
      inHouse: true,
    });
    expect(delegate.join(' ')).toContain('Committee of the Whole');
    expect(delegate.join(' ')).not.toContain('Speaker');
    expect(partialRecordNote(figures({}), { name: 'X', state: 'WI', inHouse: true })).toEqual([]);
  });
});
