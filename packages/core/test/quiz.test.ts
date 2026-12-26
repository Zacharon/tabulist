import { describe, expect, it } from 'vitest';
import { quizAgreement, quizPosition, quizQuestions } from '../src/quiz';

const house = { chamber: 'house', positions: 'y'.repeat(30) } as const;
const senate = { chamber: 'senate', positions: 'n'.repeat(30) } as const;
function vote(line: number, chamber: 'house' | 'senate' = 'house') {
  return {
    line,
    rollcall: { chamber, congress: 119, number: line + 1, question: 'On passage' },
    bill: { billType: 'hr', number: line + 1, title: 'A measure' },
    description: null,
  };
}

describe('roll call quiz', () => {
  const votes = Array.from({ length: 16 }, (_, i) => vote(i, i < 10 ? 'house' : 'senate'));

  it('takes the newest five from each chamber without ranking parties or positions', () => {
    const lines = quizQuestions(votes, [house, senate]).map((row) => row.line);
    expect(lines).toEqual([0, 1, 2, 3, 4, 10, 11, 12, 13, 14]);
    expect(quizQuestions(votes, [house])).toEqual(votes.slice(0, 10));
    expect(quizQuestions(votes, [senate])).toEqual(votes.slice(10));
    expect(quizQuestions(votes, [])).toEqual([]);
  });

  it('fills spare places and never reindexes positions after filtering', () => {
    const sample = quizQuestions(votes.slice(0, 12), [house, senate]);
    expect(sample.map((q) => q.line)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 10, 11]);
    expect(
      quizAgreement(sample.slice(-2), ['nay', 'yea'], { ...senate, positions: '----------ny' }),
    ).toEqual({ agreed: 2, compared: 2 });
  });

  it('takes the latest vote per bill or named subject in each chamber, skipping gaps', () => {
    const latest = vote(1);
    const earlier = { ...vote(2), bill: latest.bill };
    const other = { ...vote(3, 'senate'), bill: latest.bill };
    const unnamed = { ...vote(4), bill: null };
    const named = { ...vote(5), bill: null, description: 'Nomination' };
    expect(quizQuestions([latest, earlier, other, unnamed, named], [house, senate])).toEqual([
      latest,
      other,
      named,
    ]);
    expect(quizQuestions([latest, earlier], [{ ...house, positions: '--y' }])).toEqual([earlier]);
  });

  it('rejects present, not voting and missing records before selecting questions', () => {
    const member = { ...house, positions: 'xp-yn' };
    expect(quizQuestions(votes, [member])).toEqual([vote(3), vote(4)]);
    expect(quizQuestions(votes, [{ ...house, positions: 'xpxp' }])).toEqual([]);
  });

  it('prefers five comparable votes for both senators over a newer partial vote', () => {
    const second = { ...senate, positions: '----------xyyyyy' };
    const sample = quizQuestions(votes, [house, senate, second]);
    expect(sample.map((q) => q.line)).toEqual([0, 1, 2, 3, 4, 11, 12, 13, 14, 15]);
  });

  it('fills Senate places with partial votes when joint records are scarce', () => {
    const second = { ...senate, positions: '----------xpyn-p' };
    const sample = quizQuestions(votes, [house, senate, second]);
    expect(sample.map((q) => q.line)).toEqual([0, 1, 2, 3, 4, 10, 11, 12, 13, 14]);
    const answers = Array<'yea'>(10).fill('yea');
    expect(quizAgreement(sample, answers, second)).toEqual({ agreed: 1, compared: 2 });
    expect(quizAgreement(sample, answers, senate)).toEqual({ agreed: 0, compared: 5 });
  });

  it('leaves room for both senators even without joint votes', () => {
    const first = { ...senate, positions: '----------yyyyyx' };
    const second = { ...senate, positions: '----------pppppn' };
    expect(quizQuestions(votes, [house, first, second]).map((q) => q.line)).toEqual([
      0, 1, 2, 3, 4, 10, 11, 12, 13, 15,
    ]);
  });

  it('excludes skips, other chambers, absent positions, present and not voting', () => {
    const member = { ...house, positions: 'ynpx-y' };
    expect(quizAgreement(votes, ['yea', 'yea', 'nay', 'nay', 'yea', 'skip'], member)).toEqual({
      agreed: 1,
      compared: 2,
    });
    expect(quizAgreement(votes, ['skip', 'skip', 'yea', 'nay'], member)).toBeNull();
    expect(quizAgreement(votes, ['yea'], senate)).toBeNull();
    expect(quizAgreement(votes, ['nay'], member)).toEqual({ agreed: 0, compared: 1 });
    expect(quizPosition(member, vote(2))).toBe('present');
    expect(quizPosition(member, vote(3))).toBe('not_voting');
    expect(quizPosition(member, vote(4))).toBeNull();
    expect(quizPosition(member, vote(9))).toBeNull();
  });
});
