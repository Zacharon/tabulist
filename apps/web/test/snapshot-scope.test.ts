import { describe, expect, it } from 'vitest';
import { formatIngestScope } from '../../../packages/core/src/contracts/ingest';
import {
  billsPublished,
  type Published,
  type SnapshotPlan,
  snapshotPlan,
  votesPublished,
} from '../../../scripts/snapshot/scope';

const none: Published = { votes: async () => false, bills: async () => false };
const all: Published = { votes: async () => true, bills: async () => true };
const scopes = (plan: SnapshotPlan, source: string) =>
  plan.steps.filter((s) => s.source === source).map((s) => formatIngestScope(s.scope));
const required = (plan: SnapshotPlan) =>
  plan.steps.filter((s) => s.required).map((s) => `${s.source} ${formatIngestScope(s.scope)}`);

/** Which Congresses and election cycles a snapshot build loads (scripts/snapshot/build.ts). */
describe('snapshot plan', () => {
  it('loads the Congress in office and the one before it, older first', async () => {
    for (const day of ['2026-12-23', '2027-01-01', '2027-01-02']) {
      const plan = await snapshotPlan(day, none);
      expect(plan, day).toMatchObject({ seated: 119, previous: 118, opening: false });
      expect(scopes(plan, 'voteview'), day).toEqual(['congress:118', 'congress:119']);
      expect(scopes(plan, 'govinfo-billstatus'), day).toEqual(['congress:118', 'congress:119']);
      expect(scopes(plan, 'fec-bulk'), day).toEqual(['cycle:2024', 'cycle:2026']);
      expect(plan.steps.every((s) => s.required)).toBe(true);
    }
  });

  it('builds on January 3 from the 119th alone, before the 120th has published anything', async () => {
    const plan = await snapshotPlan('2027-01-03', none);
    expect(plan).toMatchObject({ seated: 120, previous: 119, opening: true });
    expect(scopes(plan, 'voteview')).toEqual(['congress:119']);
    expect(scopes(plan, 'govinfo-billstatus')).toEqual(['congress:119']);
    expect(scopes(plan, 'fec-bulk')).toEqual(['cycle:2026']);
  });

  it('adds the 120th as soon as it is published, without depending on it', async () => {
    const plan = await snapshotPlan('2027-01-20', all);
    expect(scopes(plan, 'voteview')).toEqual(['congress:119', 'congress:120']);
    expect(required(plan)).toContain('voteview congress:119');
    expect(required(plan)).not.toContain('voteview congress:120');
    expect(required(plan)).not.toContain('govinfo-billstatus congress:120');
  });

  it('requires both Congresses and both cycles by June, without asking', async () => {
    const plan = await snapshotPlan('2027-06-01', none);
    expect(plan.opening).toBe(false);
    expect(scopes(plan, 'voteview')).toEqual(['congress:119', 'congress:120']);
    expect(scopes(plan, 'fec-bulk')).toEqual(['cycle:2026', 'cycle:2028']);
    expect(plan.steps.every((s) => s.required)).toBe(true);
  });

  it('keeps the finished cycle alone until campaigns have reported on the new one', async () => {
    expect(scopes(await snapshotPlan('2027-04-30', all), 'fec-bulk')).toEqual(['cycle:2026']);
    expect(scopes(await snapshotPlan('2027-05-01', all), 'fec-bulk')).toEqual([
      'cycle:2026',
      'cycle:2028',
    ]);
  });

  it('follows a pinned Congress and cycle', async () => {
    const plan = await snapshotPlan('2027-01-20', none, { congress: 119, cycle: 2026 });
    expect(plan).toMatchObject({ seated: 119, previous: 118, opening: false });
    expect(scopes(plan, 'fec-bulk')).toEqual(['cycle:2024', 'cycle:2026']);
  });
});

describe('what a new Congress has published', () => {
  const header = 'congress,chamber,rollnumber,date\n';
  const from = (status: number, body: string) =>
    (async () => new Response(body || null, { status })) as unknown as typeof fetch;

  it('counts one roll call from either chamber, and only real rows', async () => {
    expect(await votesPublished(120, from(200, `${header}120,"House",1,2027-01-03\n`))).toBe(true);
    expect(await votesPublished(120, from(200, header))).toBe(false);
    const text = '120,House,,"2027-01-03\n120,House,7,x"\n';
    expect(await votesPublished(120, from(200, `${header}${text}`))).toBe(false);
  });

  it('reads a file that is not there yet as nothing published', async () => {
    expect(await votesPublished(120, from(404, 'Not Found'))).toBe(false);
    expect(await billsPublished(120, from(404, ''))).toBe(false);
    expect(await billsPublished(120, from(200, ''))).toBe(true);
  });

  it('needs all eight bill files', async () => {
    const partly = (async (url: string) =>
      new Response(null, {
        status: url.includes('sconres') ? 404 : 200,
      })) as unknown as typeof fetch;
    expect(await billsPublished(120, partly)).toBe(false);
  });

  it('stops the build when a source cannot be read, rather than guess', async () => {
    await expect(votesPublished(120, from(200, '<html>Busy</html>'))).rejects.toThrow(
      'not a roll-call file',
    );
    await expect(votesPublished(120, from(503, ''))).rejects.toThrow('503');
    await expect(billsPublished(120, from(503, ''))).rejects.toThrow('503');
  });
});
