import { describe, expect, it } from 'vitest';
import { CHANGED_VOTES, changedVotesOn } from '../src/changed-votes';

describe('CHANGED_VOTES', () => {
  it('gives every change its evidence: the Congressional Record of the day it was agreed', () => {
    for (const v of CHANGED_VOTES) {
      expect(v.recordUrl).toMatch(
        new RegExp(
          `^https://www\\.govinfo\\.gov/content/pkg/CREC-${v.changedOn}/html/CREC-${v.changedOn}-pt1-Pg[SH]\\d+(-\\d+)?\\.htm$`,
        ),
      );
      expect(v.to, v.name).not.toBe(v.from);
      expect(v.bioguide).toMatch(/^[A-Z]\d{6}$/);
      expect(v.votedOn).toMatch(/^\d{4}-\d\d-\d\d$/);
      expect(v.votedOn <= v.changedOn, `${v.name} voted before the change`).toBe(true);
    }
  });

  it('lists a vote once', () => {
    const keys = CHANGED_VOTES.map(
      (v) => `${v.congress}${v.chamber}${v.session}.${v.clerkNumber}:${v.bioguide}`,
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('is found by the chamber’s own number and the day of the vote', () => {
    const vote = {
      congress: 119,
      chamber: 'senate',
      session: 1,
      clerkNumber: 26,
      voteDate: '2025-01-30',
    } as const;
    expect(changedVotesOn(vote).map((v) => v.name)).toEqual(['Alex Padilla']);
    expect(changedVotesOn({ ...vote, session: 2 })).toEqual([]);
    expect(changedVotesOn({ ...vote, chamber: 'house' })).toEqual([]);
    expect(changedVotesOn({ ...vote, clerkNumber: null })).toEqual([]);
    expect(changedVotesOn({ ...vote, voteDate: '2025-01-31' })).toEqual([]);
  });
});
