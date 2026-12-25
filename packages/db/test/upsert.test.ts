import { asc, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bulkUpsert, conflictUpdateSet, type DbHandle, independentExpenditure } from '../src';
import { migratedDb } from '../src/testing';

let handle: DbHandle;
beforeAll(async () => {
  handle = await migratedDb();
});
afterAll(() => handle.close());

const table = independentExpenditure;
type Row = typeof table.$inferInsert;
const key = [table.spenderFecCommitteeId, table.fecTransactionId, table.cycle];

function row(n: number, change: Partial<Row> = {}): Row {
  return {
    spenderFecCommitteeId: 'C00000001',
    fecTransactionId: `T${n}`,
    spenderCommitteeId: null,
    spenderName: 'Fictional Committee',
    candidateFecId: 'H0XX00001',
    personId: null,
    supportOppose: 'support',
    cycle: 2026,
    amountCents: n * 100,
    expenditureDate: '2026-02-28',
    purpose: null,
    sourceId: 'upsert-test',
    sourceKey: `ie:${n}`,
    ingestRunId: 1,
    retrievedAt: new Date('2026-03-01T12:34:56.789Z'),
    ...change,
  };
}

const ROWS = [
  row(3, { purpose: '' }),
  row(1, { purpose: 'quote " back\\slash \\u0041 tab\t line\n é 😀 {"a":[1]}' }),
  row(2, { amountCents: Number.MAX_SAFE_INTEGER, supportOppose: 'oppose', expenditureDate: null }),
  row(4, { amountCents: -5 }),
];

/** What `write` leaves in the table, in id order; everything it did is rolled back. */
async function stored(write: (db: Parameters<typeof bulkUpsert>[0]) => Promise<unknown>) {
  let found: unknown[] = [];
  const undo = new Error('undo');
  await handle.db
    .transaction(async (tx) => {
      // Only the row format is under test, so the rows need no source or run to point at.
      await tx.execute(sql`set local session_replication_role = replica`);
      await write(tx);
      const rows = await tx.select().from(table).orderBy(asc(table.id));
      found = rows.map(({ id: _, ...rest }) => rest);
      throw undo;
    })
    .catch((error: unknown) => {
      if (error !== undo) throw error;
    });
  return found;
}

describe('bulkUpsert', () => {
  it('stores what insert().values().onConflictDoUpdate() stores, in the same order', async () => {
    const changed = [row(1, { purpose: 'changed' }), row(5)];
    const expected = await stored(async (db) => {
      for (const batch of [ROWS, changed])
        await db
          .insert(table)
          .values(batch)
          .onConflictDoUpdate({ target: key, set: conflictUpdateSet(table) });
    });
    const actual = await stored(async (db) => {
      for (const batch of [ROWS, changed, []]) await bulkUpsert(db, table, batch, key);
    });
    expect(expected).toHaveLength(5);
    expect(actual).toEqual(expected);
  });

  it('refuses a missing column and a number JSON would turn into null', async () => {
    const { purpose: _, ...missing } = row(1);
    await expect(stored((db) => bulkUpsert(db, table, [missing], key))).rejects.toThrow(
      'a row has no purpose',
    );
    for (const amountCents of [Number.NaN, Number.POSITIVE_INFINITY])
      await expect(
        stored((db) => bulkUpsert(db, table, [row(1, { amountCents })], key)),
      ).rejects.toThrow('amount_cents is not a finite number');
  });
});
