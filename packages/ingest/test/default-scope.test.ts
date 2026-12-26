import { describe, expect, it } from 'vitest';
import { defaultScope } from '../src/default-scope';

const on = (instant: string) => defaultScope(new Date(instant));

describe('the scope an ingest command uses when none is given', () => {
  it('stays on the 119th Congress until January 3, 2027 in Washington', () => {
    expect(on('2026-12-31T17:00:00Z').congress).toBe(119);
    expect(on('2027-01-01T17:00:00Z').congress).toBe(119);
    expect(on('2027-01-02T17:00:00Z').congress).toBe(119);
    // 11:59 p.m. on January 2 in Washington, already January 3 in UTC.
    expect(on('2027-01-03T04:59:00Z').congress).toBe(119);
    expect(on('2027-01-03T05:00:00Z').congress).toBe(120);
    expect(on('2028-12-31T17:00:00Z').congress).toBe(120);
  });

  it('moves to the next two-year FEC cycle on January 1 of an odd year', () => {
    expect(on('2027-01-01T04:59:00Z').cycle).toBe(2026);
    expect(on('2027-01-01T05:00:00Z').cycle).toBe(2028);
    expect(on('2028-06-01T12:00:00Z').cycle).toBe(2028);
  });
});
