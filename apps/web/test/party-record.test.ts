import { describe, expect, it } from 'vitest';
import { partyMembers, partySentence } from '../src/lib/party-record';

const say = (party: string, compared: number, withParty: number) => {
  const { before, count } = partySentence('Ashvale', { party, compared, withParty });
  return `${before} ${count}`;
};

describe('the sentence at the top of a member page', () => {
  it('counts votes against the party, out of the votes compared', () => {
    expect(say('Republican', 1927, 802)).toBe(
      'Ashvale voted against most Republicans on 1,125 of 1,927 votes',
    );
    expect(say('Democratic', 961, 960)).toBe(
      'Ashvale voted against most Democrats on 1 of 961 votes',
    );
  });

  it('never says "0 of N": it says they voted with their party on all of them', () => {
    expect(say('Republican', 40, 40)).toBe('Ashvale voted with most Republicans on all 40 votes');
  });

  it('names other parties without making up a plural', () => {
    expect(partyMembers('Libertarian')).toBe('members of the Libertarian party');
  });
});
