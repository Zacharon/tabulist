import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createDb } from '@civic-ledger/core';
import { runMigrations } from '@civic-ledger/db/migrate';
import { seedDevData } from '@civic-ledger/db/seed';
import { describe, expect, it } from 'vitest';
import {
  checkSnapshot,
  countTables,
  SNAPSHOT_FLOORS,
  SNAPSHOT_SOURCES,
} from '../../../scripts/snapshot/floors';

const allSucceeded = SNAPSHOT_SOURCES.map((source) => ({ source, status: 'succeeded' }));
const atFloor = { ...SNAPSHOT_FLOORS };

/** The publish gate of the snapshot build (scripts/snapshot/build.ts). */
describe('snapshot publish gate', () => {
  it('passes a load where every source succeeded and every table is at its floor', () => {
    expect(checkSnapshot(atFloor, allSucceeded)).toEqual([]);
  });

  it('refuses a load with a failed or missing source', () => {
    const runs = allSucceeded
      .filter((run) => run.source !== 'member-photos')
      .map((run) => (run.source === 'fec-bulk' ? { ...run, status: 'failed' } : run));
    expect(checkSnapshot(atFloor, runs)).toEqual([
      'fec-bulk: latest run is failed',
      'member-photos: latest run is missing',
    ]);
  });

  it('refuses a roster whose terms have all ended', () => {
    // The day after a Congress ends, before the source lists the new terms.
    expect(checkSnapshot({ ...atFloor, current_member: 33 }, allSucceeded)).toEqual([
      'current_member: 33 rows, fewer than 400',
    ]);
  });

  it('refuses votes from one chamber only, or from a Congress no longer in office', async () => {
    const handle = createDb({ kind: 'pglite' });
    if (handle.kind !== 'pglite') throw new Error('unreachable');
    try {
      await runMigrations(handle);
      await seedDevData(handle.db);
      const count = (congress: number) =>
        countTables(
          (sql) => handle.client.query<Record<string, unknown>>(sql).then((r) => r.rows),
          congress,
        );
      // The seed is small, so its own counts stand in for the floors.
      const floors = { ...SNAPSHOT_FLOORS, ...(await count(119)) };
      expect(floors.current_member).toBeGreaterThan(0);
      expect(floors.house_vote).toBeGreaterThan(0);
      expect(floors.senate_vote).toBeGreaterThan(0);
      const problems = async (congress: number) =>
        checkSnapshot(await count(congress), allSucceeded, floors);
      expect(await problems(119)).toEqual([]);
      expect(await problems(120)).toEqual([
        expect.stringMatching(/^house_vote: 0 rows/),
        expect.stringMatching(/^senate_vote: 0 rows/),
      ]);
      await handle.client.exec("update rollcall set congress = 118 where chamber = 'senate'");
      expect(await problems(119)).toEqual([expect.stringMatching(/^senate_vote: 0 rows/)]);
    } finally {
      await handle.close();
    }
  });

  it('refuses a table under its floor or not counted', () => {
    const { term: _term, ...withoutTerm } = atFloor;
    const problems = checkSnapshot({ ...withoutTerm, person: 12 }, allSucceeded);
    expect(problems).toContain(`person: 12 rows, fewer than ${SNAPSHOT_FLOORS.person}`);
    expect(problems).toContain('term: not counted');
  });
});

/** The production deployment builds the snapshot and ships its archive (docs/DEPLOY_VERCEL.md). */
describe('public site wiring', () => {
  const web = join(import.meta.dirname, '..');
  it('builds the snapshot on Vercel and traces the archive and manifest into the functions', () => {
    const vercel = JSON.parse(readFileSync(join(web, 'vercel.json'), 'utf8')) as {
      buildCommand: string;
    };
    expect(vercel.buildCommand).toBe('pnpm --workspace-root run snapshot:build');
    const nextConfig = readFileSync(join(web, 'next.config.ts'), 'utf8');
    expect(nextConfig).toContain("'./bundle-db.tar.gz', './bundle-db.json'");
  });
});
