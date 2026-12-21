import { describe, expect, it } from 'vitest';
import { hasVotesInBothChambers, snapshotScope } from '../../../scripts/snapshot/scope';

const never = async () => false;
const always = async () => true;

/** Which Congress and election cycle a snapshot build loads (scripts/snapshot/build.ts). */
describe('snapshot scope', () => {
  it('keeps the 119th Congress until it ends on January 3, not January 1', async () => {
    for (const day of ['2026-12-20', '2027-01-01', '2027-01-02'])
      expect(await snapshotScope(day, always), day).toEqual({ congress: 119, cycle: 2026 });
  });

  it('keeps the 119th Congress while the 120th has no votes', async () => {
    for (const day of ['2027-01-03', '2027-01-20'])
      expect(await snapshotScope(day, never), day).toEqual({ congress: 119, cycle: 2026 });
  });

  it('moves to the 120th Congress once it has votes', async () => {
    const asked: number[] = [];
    const votes = async (congress: number) => asked.push(congress) > 0;
    expect((await snapshotScope('2027-01-20', votes)).congress).toBe(120);
    expect(asked).toEqual([120]);
  });

  it('keeps the finished cycle until campaigns have reported on the new one', async () => {
    expect((await snapshotScope('2027-04-30', always)).cycle).toBe(2026);
    expect((await snapshotScope('2027-05-01', always)).cycle).toBe(2028);
    expect((await snapshotScope('2028-02-01', always)).cycle).toBe(2028);
  });
});

describe('votes in a new Congress', () => {
  const header = 'congress,chamber,rollnumber,date\n';
  const from = (status: number, body: string) =>
    (async () => new Response(body, { status })) as unknown as typeof fetch;

  it('needs a roll call from both chambers', async () => {
    const house = `${header}120,House,1,2027-01-03\n`;
    expect(await hasVotesInBothChambers(120, from(200, house))).toBe(false);
    expect(await hasVotesInBothChambers(120, from(200, `${house}120,Senate,1,2027-01-12\n`))).toBe(
      true,
    );
  });

  it('reads a file that is not there yet as no votes', async () => {
    expect(await hasVotesInBothChambers(120, from(404, 'Not Found'))).toBe(false);
  });

  it('stops the build when Voteview cannot be read, rather than guess', async () => {
    await expect(hasVotesInBothChambers(120, from(503, ''))).rejects.toThrow('503');
  });
});
