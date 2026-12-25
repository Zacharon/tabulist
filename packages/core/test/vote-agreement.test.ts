import { person, rollcall, votePosition } from '@civic-ledger/db';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { peopleCompare } from '../src/capabilities/people';
import { congressBasis } from '../src/congress';
import { agreementOfEveryPair, type RecordedVote } from '../src/vote-agreement';
import { useSeededDb } from './helpers';

const db = useSeededDb();
let votes: RecordedVote[] = [];
let slugs: string[] = [];
let record: number | null = null;

beforeAll(async () => {
  const { db: on } = db.handle();
  // An earlier Congress for the first half of the Senate roll calls, so pairs span two.
  const senate = await on
    .select({ id: rollcall.id, congress: rollcall.congress })
    .from(rollcall)
    .where(eq(rollcall.chamber, 'senate'))
    .orderBy(rollcall.id);
  const earlier = senate.slice(0, Math.ceil(senate.length / 2)).map((r) => r.id);
  await on
    .update(rollcall)
    .set({ congress: sql`${rollcall.congress} - 1` })
    .where(inArray(rollcall.id, earlier));
  // One senator votes yea or nay only in the earlier Congress, and is present after it.
  const [senator] = await on
    .select({ id: votePosition.personId })
    .from(votePosition)
    .where(eq(votePosition.rollcallId, earlier[0] ?? 0))
    .orderBy(votePosition.personId)
    .limit(1);
  await on
    .update(votePosition)
    .set({ position: 'present' })
    .where(
      and(
        eq(votePosition.personId, senator?.id ?? 0),
        sql`${votePosition.rollcallId} <> all(array[${sql.join(earlier, sql`, `)}]::int[])`,
      ),
    );
  votes = await on
    .select({
      slug: person.slug,
      rollcallId: votePosition.rollcallId,
      congress: rollcall.congress,
      position: votePosition.position,
    })
    .from(votePosition)
    .innerJoin(person, eq(person.id, votePosition.personId))
    .innerJoin(rollcall, eq(rollcall.id, votePosition.rollcallId))
    .orderBy(votePosition.id);
  slugs = [...new Set(votes.map((v) => v.slug))];
  record = (await congressBasis(on)).record;
});

describe('agreementOfEveryPair', () => {
  it('gives what people.compare gives, in the same order', async () => {
    const { voteAgreement } = await peopleCompare.handler(db.ctx(), { slugs });
    const sharing = voteAgreement.filter((pair) => pair.sharedVotes > 0);
    expect(agreementOfEveryPair(votes, record)).toEqual(sharing.map(({ rate: _rate, ...p }) => p));

    // The seed holds every case that could differ.
    expect(new Set(votes.map((v) => v.position))).toEqual(
      new Set(['yea', 'nay', 'present', 'not_voting']),
    );
    expect(sharing.length).toBeLessThan(voteAgreement.length);
    expect(new Set(sharing.map((p) => p.congress)).size).toBe(2);
    expect(sharing.some((p) => p.agreed < p.sharedVotes)).toBe(true);
  });

  it('counts one Congress for a pair that shares votes in two', () => {
    const vote = (slug: string, rollcallId: number, congress: number, position: string) => ({
      slug,
      rollcallId,
      congress,
      position,
    });
    const two = [
      vote('b', 1, 118, 'yea'),
      vote('a', 1, 118, 'yea'),
      vote('b', 2, 119, 'yea'),
      vote('a', 2, 119, 'nay'),
      vote('b', 3, 119, 'present'),
      vote('a', 3, 119, 'present'),
      vote('c', 3, 119, 'yea'),
    ];
    const pair = { a: 'b', b: 'a', sharedVotes: 1 };
    expect(agreementOfEveryPair(two, 119)).toEqual([{ ...pair, congress: 119, agreed: 0 }]);
    expect(agreementOfEveryPair(two, 118)).toEqual([{ ...pair, congress: 118, agreed: 1 }]);
  });
});
