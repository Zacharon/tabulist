import type { DbHandle } from '@civic-ledger/db';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { freshDb, ingestFixture, rows, testRuntime } from './helpers';

/**
 * A snapshot loads two Congresses and two cycles into one database (scripts/snapshot/scope.ts),
 * older first. The second load must leave every row of the first in place. Voteview's own case
 * is in voteview-reconcile.test.ts.
 */
let handle: DbHandle;
beforeEach(async () => {
  handle = await freshDb();
});
afterEach(() => handle.close());

const q = <T>(query: ReturnType<typeof sql>) => rows<T>(handle.db, query);
const earlierRun = async (source: string, scope: string) => {
  const [run] = await q<{ id: number }>(sql`
    insert into ingest_run (source_id, adapter_version, scope, status, counts)
    values (${source}, 'earlier', ${scope}, 'succeeded', '{}') returning id`);
  return run?.id;
};

it('keeps the 2024 cycle’s outside spending when a filer reuses its transaction ids in 2026', async () => {
  const rt = await testRuntime(handle);
  await ingestFixture(rt, 'congress-legislators');
  expect((await ingestFixture(rt, 'fec-bulk')).status).toBe('succeeded');
  // The 2026 rows stand in for a 2024 load of the same filers, then 2026 is loaded over them.
  const run = await earlierRun('fec-bulk', 'cycle:2024');
  await q(sql`update independent_expenditure set cycle = 2024, ingest_run_id = ${run}`);
  await q(sql`update ingest_run set snapshot_checksum = null where scope = 'cycle:2026'`);
  const again = await ingestFixture(rt, 'fec-bulk');
  expect(again.status, again.error ?? '').toBe('succeeded');
  expect(
    await q(
      sql`select cycle, count(*)::int as n from independent_expenditure group by 1 order by 1`,
    ),
  ).toEqual([
    { cycle: 2024, n: 8 },
    { cycle: 2026, n: 8 },
  ]);
});

it('keeps the 118th’s bills and their links when the 119th’s are loaded', async () => {
  const rt = await testRuntime(handle);
  await ingestFixture(rt, 'congress-legislators');
  await ingestFixture(rt, 'voteview');
  const source = rt.adapters['govinfo-billstatus']?.source;
  await q(sql`insert into source (id, name, url, license, description)
    values ('govinfo-billstatus', ${source?.name}, ${source?.url}, 'x', 'x')`);
  const run = await earlierRun('govinfo-billstatus', 'congress:118');
  await q(sql`
    insert into bill (congress, bill_type, number, title, url, source_id, source_key, ingest_run_id, retrieved_at)
    values (118, 'hr', 1, 'An earlier bill', 'https://example.org', 'govinfo-billstatus', '118hr1', ${run}, now())`);
  await q(sql`
    insert into bill_subject (bill_id, subject, source_id, source_key, ingest_run_id, retrieved_at)
    select id, 'Energy', 'govinfo-billstatus', '118hr1:Energy', ${run}, now() from bill where congress = 118`);
  const loaded = await ingestFixture(rt, 'govinfo-billstatus');
  expect(loaded.status, loaded.error ?? '').toBe('succeeded');
  expect(
    await q(sql`select b.congress, count(s.id)::int as subjects from bill b
      join bill_subject s on s.bill_id = b.id where b.congress = 118 group by 1`),
  ).toEqual([{ congress: 118, subjects: 1 }]);
});
