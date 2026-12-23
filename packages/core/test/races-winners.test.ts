import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { dispatch } from '../src/dispatch';
import { congressElectedIn } from '../src/races/members-elect';
import { useSeededDb } from './helpers';

const db = useSeededDb();
const list = (input: Record<string, unknown> = {}, today = '2026-12-20') =>
  dispatch('races.list', input, { ...db.ctx(), today });

describe('House winners', () => {
  it('knows which Congress a November election fills', () => {
    expect(congressElectedIn(2024)).toBe(119);
    expect(congressElectedIn(2026)).toBe(120);
  });

  it('names the winner of a listed seat, and nobody for a seat that is not on the list', async () => {
    const byKey = new Map((await list()).items.map((i) => [i.seat.key, i]));
    expect(byKey.get('zv-1')?.winner).toEqual({
      fullName: 'Theodore Ashgrove Jr.',
      party: 'Prairie Party',
      electedOn: '2026-11-03',
      slug: null,
      alreadyInHouse: false,
    });
    expect(byKey.get('zw-3')?.winner).toMatchObject({
      slug: 'morgan-mossgrave',
      alreadyInHouse: true,
    });
    // On the ballot, but not on the list: unknown, never "no winner".
    expect(byKey.get('zv-2')?.winner).toBeNull();
    // The Clerk's list is for the House only.
    expect(byKey.get('zv-senate')?.winner).toBeNull();
  });

  it('gives the same winner on the race page', async () => {
    const ctx = { ...db.ctx(), today: '2026-12-20' };
    const race = await dispatch('races.get', { seat: 'zw-3' }, ctx);
    expect(race.winner).toEqual((await list()).items.find((i) => i.seat.key === 'zw-3')?.winner);
  });

  it('counts the whole House whatever filter is on, with how much of it is listed', async () => {
    const all = (await list()).houseResult;
    expect(all).toMatchObject({
      congress: 120,
      votingSeats: 435,
      winnersListed: 3,
      notInHouseNow: 2,
    });
    expect(all?.byParty.reduce((n, p) => n + p.seats, 0)).toBe(3);
    expect(all?.sourceUrl).toMatch(/^https:/);
    expect(all?.provenance.sourceId).toBeTruthy();
    expect((await list({ state: 'ZW' })).houseResult).toEqual(all);
  });

  it('does not turn winners into newcomers once they are sworn in', async () => {
    const before = await list();
    const after = await list({}, '2027-02-01');
    expect(after.houseResult).toEqual(before.houseResult);
  });

  it('cites the same record whatever order the database reads the rows in', async () => {
    const before = await list();
    const { db: raw } = db.handle();
    // An updated row moves to the end of the table, and with fresh statistics Postgres reads the
    // table itself instead of an index that happens to be sorted.
    await raw.execute(sql`update member_elect set state = state where state = 'ZV'`);
    await raw.execute(sql`analyze`);
    expect((await list()).houseResult).toEqual(before.houseResult);
  });

  it('leaves delegates out of the count of voting seats', async () => {
    const { db: raw } = db.handle();
    await raw.execute(sql`update member_elect set state = 'GU' where state = 'ZV'`);
    try {
      expect((await list()).houseResult).toMatchObject({ winnersListed: 2, notInHouseNow: 1 });
    } finally {
      await raw.execute(sql`update member_elect set state = 'ZV' where state = 'GU'`);
    }
  });

  it('has no result for a Congress with no list, rather than zero winners', async () => {
    const { db: raw } = db.handle();
    await raw.execute(sql`update member_elect set congress = 99`);
    try {
      const result = await list();
      expect(result.houseResult).toBeNull();
      expect(result.items.every((i) => i.winner === null)).toBe(true);
    } finally {
      await raw.execute(sql`update member_elect set congress = 120`);
    }
  });
});
