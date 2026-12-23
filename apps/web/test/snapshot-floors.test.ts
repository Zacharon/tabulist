import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatIngestScope } from '../../../packages/core/src/contracts/ingest';
import { checkSnapshot, floorsFor, SNAPSHOT_FLOORS } from '../../../scripts/snapshot/floors';
import { snapshotPlan } from '../../../scripts/snapshot/scope';

const nothing = { votes: async () => false, bills: async () => false };
const plan = await snapshotPlan('2026-12-23', nothing);
const floors = floorsFor(plan);
const runs = plan.steps.map((step) => ({
  source: step.source as string,
  scope: formatIngestScope(step.scope),
  status: 'succeeded',
}));
const check = (counts: Record<string, number>, latest = runs) =>
  checkSnapshot(counts, floors, { steps: plan.steps, runs: latest });

/** The publish gate of the snapshot build (scripts/snapshot/build.ts). */
describe('snapshot publish gate', () => {
  it('passes a load where every step succeeded and every table is at its floor', () => {
    expect(check({ ...floors })).toEqual([]);
  });

  it('refuses a load with a failed or missing step, one Congress at a time', () => {
    const latest = runs
      .filter((run) => run.source !== 'member-photos')
      .map((run) => (run.scope === 'congress:118' ? { ...run, status: 'failed' } : run));
    expect(check({ ...floors }, latest)).toEqual([
      'voteview congress:118: latest run is failed',
      'govinfo-billstatus congress:118: latest run is failed',
      'member-photos all: latest run is missing',
    ]);
  });

  it('refuses a snapshot without the previous Congress', () => {
    // What a build before this change would have published after the changeover.
    const lost = {
      ...floors,
      previous_house_rollcall: 0,
      previous_senate_rollcall: 0,
      previous_house_vote: 0,
      previous_senate_vote: 0,
      previous_bill: 0,
    };
    expect(check(lost)).toHaveLength(5);
  });

  it('keeps every floor for the previous Congress well under the real counts', () => {
    // Voteview, 2026-12-23: the smaller of the 118th and 119th in each chamber.
    expect(floors.previous_house_rollcall).toBeLessThan(743 * 0.75);
    expect(floors.previous_senate_rollcall).toBeLessThan(691 * 0.75);
    expect(floors.previous_house_rollcall).toBeGreaterThan(743 * 0.5);
    expect(floors.previous_senate_rollcall).toBeGreaterThan(691 * 0.5);
  });

  it('asks nothing of a Congress that has just opened, and both chambers later', async () => {
    const opening = floorsFor(await snapshotPlan('2027-01-03', nothing));
    expect(Object.keys(opening).filter((name) => name.startsWith('seated_'))).toEqual([]);
    expect(opening.previous_house_rollcall).toBe(floors.previous_house_rollcall);
    expect(check({ ...floors, seated_senate_vote: 0 })).toEqual([
      'seated_senate_vote: 0 rows, fewer than 60',
    ]);
  });

  it('refuses a roster whose terms have all ended, and a table not counted', () => {
    expect(check({ ...floors, current_member: 33 })).toEqual([
      'current_member: 33 rows, fewer than 400',
    ]);
    const { term: _term, ...withoutTerm } = floors;
    const problems = check({ ...withoutTerm, person: 12 });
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
