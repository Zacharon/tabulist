import { expect, it } from 'vitest';
import { billPath, matchesVote, votePath, weekOf } from '../src/lib/congress';

it('keeps Monday and Sunday together across a calendar year', () => {
  const days = { monday: '2026-12-28', sunday: '2027-01-03' };
  expect(weekOf('2026-12-28')).toEqual(days);
  expect(weekOf('2027-01-03')).toEqual(days);
  expect(weekOf('2027-01-04').monday).toEqual('2027-01-04');
});
it('keys records by Congress and chamber or type, never just number', () => {
  expect(votePath({ congress: 119, chamber: 'house', number: 2 })).toBe(
    '/congress#vote-119-house-2',
  );
  expect(billPath({ congress: 119, billType: 'hr', number: 2, title: '', url: '' })).toBe(
    '/congress#bill-119-hr-2',
  );
});

it('recognizes a full bill citation without matching prefixes or unrelated titles', () => {
  const bill = {
    congress: 119,
    billType: 'hr',
    number: 6504,
    title: 'A measure about H.R. 1',
    url: '',
  };
  const vote = { bill, rollcall: { question: 'On passage' }, description: null, policyArea: null };
  const itself = ['HR 6504', 'H.R. 6504', 'hr-6504', 'hr6504', 'H. R. 6504 measure'];
  // The title mentions H.R. 1, which only helps someone who also names this bill.
  for (const term of [...itself, 'HR 6504 measure about H.R. 1'])
    expect(matchesVote(vote, term), term).toBe(true);
  for (const term of ['HR 1', 'HR 65', 's. 6504', 'HR 1 measure'])
    expect(matchesVote(vote, term), term).toBe(false);
});

it('does not count unlinked motions that merely mention a citation', () => {
  expect(
    matchesVote(
      {
        bill: null,
        description: 'Debate about H.R. 1',
        rollcall: { question: 'On passage' },
        policyArea: null,
      },
      'HR 1',
    ),
  ).toBe(false);
});

it('keeps a cleared filter distinct from a search with only punctuation', () => {
  const vote = {
    bill: null,
    description: 'On passage',
    rollcall: { question: 'On passage' },
    policyArea: null,
  };
  expect(matchesVote(vote, '  ')).toBe(true);
  expect(matchesVote(vote, ' ? ')).toBe(false);
  expect(matchesVote(vote, 'passage?')).toBe(true);
});
