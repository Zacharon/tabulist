import { expect, it } from 'vitest';
import { billPath, votePath, weekOf } from '../src/lib/congress';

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
