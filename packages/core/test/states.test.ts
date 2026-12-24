import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { NON_VOTING_JURISDICTIONS } from '../src/capabilities/chamber';
import { officialRollcallUrl } from '../src/capabilities/states';
import { dispatch } from '../src/dispatch';
import { HOUSE_SEATS, SINGLE_SEAT_STATES } from '../src/races/placement';
import { expectCapabilityError, useSeededDb } from './helpers';

const db = useSeededDb();
const exec = async (query: ReturnType<typeof sql>) =>
  (await db.handle().db.execute(query)).rows as Array<Record<string, unknown>>;

/** Agreement counted by hand from raw positions, with no shared code. */
async function byHand(a: string, b: string, chamber: string) {
  const rows = await exec(sql`
    select v.rollcall_id as id, p.slug, v.position from vote_position v
    join person p on p.id = v.person_id
    join rollcall r on r.id = v.rollcall_id
    where p.slug in (${a}, ${b}) and r.chamber = ${chamber}`);
  const votes = new Map<unknown, Record<string, unknown>>();
  for (const { id, slug, position } of rows)
    votes.set(id, { ...votes.get(id), [String(slug)]: position });
  const counted = [...votes.values()].filter((v) =>
    [a, b].every((slug) => v[slug] === 'yea' || v[slug] === 'nay'),
  );
  return { shared: counted.length, agreed: counted.filter((v) => v[a] === v[b]).length };
}

describe('states.get@1', () => {
  it('lists the senators and every House member of one state, by district', async () => {
    const result = await dispatch('states.get', { state: 'ZV' }, db.ctx());
    expect(result.hasSenators).toBe(true);
    expect(result.senators).toHaveLength(2);
    expect(result.senators.every((s) => s.chamber === 'senate' && s.state === 'ZV')).toBe(true);
    const districts = result.representatives.map((r) => r.district ?? -1);
    expect(districts.length).toBeGreaterThan(1);
    expect(districts).toEqual([...districts].sort((x, y) => x - y));
    expect(result.atLarge).toBe(false);
    expect(result.houseSeats).toBe(Math.max(...districts));
  });

  it('says how to reach each member who serves, as people.get does, and no former one', async () => {
    const { senators, representatives, contacts } = await dispatch(
      'states.get',
      { state: 'ZV' },
      db.ctx(),
    );
    const slugs = [...senators, ...representatives].map((m) => m.slug);
    expect(Object.keys(contacts).sort()).toEqual([...slugs].sort());
    for (const slug of slugs) {
      const { contact } = await dispatch('people.get', { slug }, db.ctx());
      expect(contact?.phone).toMatch(/^202-555-01\d\d$/);
      expect(contact).toEqual(contacts[slug]);
    }
    const all = await dispatch('people.search', { limit: 100 }, db.ctx());
    const former = all.items.find((p) => !p.isCurrent)?.slug ?? '';
    expect((await dispatch('people.get', { slug: former }, db.ctx())).contact).toBeNull();
  });

  it('refuses a state nobody on file serves', async () => {
    await expectCapabilityError(dispatch('states.get', { state: 'QQ' }, db.ctx()), 'not_found');
  });
});

describe('HOUSE_SEATS', () => {
  it('adds up to the 435 voting seats and agrees with the single-seat list', () => {
    expect(Object.keys(HOUSE_SEATS)).toHaveLength(50);
    expect(Object.values(HOUSE_SEATS).reduce((a, b) => a + b, 0)).toBe(435);
    const single = Object.keys(HOUSE_SEATS).filter((state) => HOUSE_SEATS[state] === 1);
    const voting = [...SINGLE_SEAT_STATES].filter(
      (state) => !(NON_VOTING_JURISDICTIONS as readonly string[]).includes(state),
    );
    expect(single.sort()).toEqual(voting.sort());
  });
});

describe('votes.shared@1', () => {
  it('counts only roll calls where both voted yes or no', async () => {
    const { senators } = await dispatch('states.get', { state: 'ZV' }, db.ctx());
    const [a, b] = senators.map((s) => s.slug) as [string, string];
    // An absence and a "present" must leave the count, not become a disagreement.
    const before = await dispatch('votes.shared', { a, b, chamber: 'senate' }, db.ctx());
    expect(before.sharedVotes).toBeGreaterThan(2);
    const [first, second] = before.votes;
    const setPosition = (number: number | undefined, position: string) =>
      exec(sql`update vote_position v set position = ${position}
        from person p, rollcall r where p.id = v.person_id and r.id = v.rollcall_id
        and p.slug = ${a} and r.chamber = 'senate' and r.number = ${number ?? 0}`);
    await setPosition(first?.rollcall.number, 'not_voting');
    await setPosition(second?.rollcall.number, 'present');
    try {
      const after = await dispatch('votes.shared', { a, b, chamber: 'senate' }, db.ctx());
      expect(after.sharedVotes).toBe(before.sharedVotes - 2);
      expect({ shared: after.sharedVotes, agreed: after.agreed }).toEqual(
        await byHand(a, b, 'senate'),
      );
      expect(after.agreed).toBe(after.votes.filter((v) => v.a === v.b).length);
    } finally {
      await setPosition(first?.rollcall.number, first?.a ?? '');
      await setPosition(second?.rollcall.number, second?.a ?? '');
    }
  });

  it('lists every counted roll call oldest first, each with provenance', async () => {
    const { senators } = await dispatch('states.get', { state: 'ZW' }, db.ctx());
    const [a, b] = senators.map((s) => s.slug) as [string, string];
    const { votes, sharedVotes, rate, agreed } = await dispatch('votes.shared', { a, b }, db.ctx());
    expect(votes).toHaveLength(sharedVotes);
    expect(rate).toBeCloseTo(agreed / sharedVotes);
    const dates = votes.map((v) => v.rollcall.voteDate);
    expect(dates).toEqual([...dates].sort());
    expect(votes.every((v) => v.provenance.sourceKey.length > 0)).toBe(true);
  });

  it('says nothing was shared when the two sit in different chambers', async () => {
    const { senators, representatives } = await dispatch('states.get', { state: 'ZV' }, db.ctx());
    const pair = { a: senators[0]?.slug ?? '', b: representatives[0]?.slug ?? '' };
    expect(await dispatch('votes.shared', pair, db.ctx())).toMatchObject({
      congress: null,
      sharedVotes: 0,
      rate: null,
      votes: [],
    });
  });
});

describe('votes.record@1', () => {
  const record = (slug: string) => dispatch('votes.record', { slug }, db.ctx());
  const senators = async () =>
    (await dispatch('people.search', { chamber: 'senate', limit: 100 }, db.ctx())).items;

  it('gives the party split that votes.list gives, for every member', async () => {
    let checked = 0;
    for (const { slug } of await senators()) {
      const { votes, chamber } = await record(slug);
      const listed = await dispatch('votes.list', { slug, limit: 100 }, db.ctx());
      const byId = new Map(
        listed.items.map((i) => [`${i.rollcall.chamber}.${i.rollcall.number}`, i]),
      );
      for (const vote of votes) {
        const item = byId.get(`${chamber}.${vote.rollcall.number}`);
        const mine = item?.byParty?.find((p) => p.party === vote.party);
        if (!mine) continue;
        expect(vote.partyTally).toEqual({ yea: mine.yea, nay: mine.nay });
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('counts a vote as with the party only when it matches the larger side', async () => {
    for (const { slug } of await senators()) {
      const { votes, compared, withParty, rate } = await record(slug);
      for (const v of votes) {
        const tally = v.partyTally;
        const comparable = tally && tally.yea !== tally.nay && tally.yea + tally.nay >= 5;
        expect(v.same).toBe(
          comparable ? v.position === (tally.yea > tally.nay ? 'yea' : 'nay') : null,
        );
      }
      expect(compared).toBe(votes.filter((v) => v.same !== null).length);
      expect(withParty).toBe(votes.filter((v) => v.same === true).length);
      expect(rate).toBe(compared === 0 ? null : withParty / compared);
    }
  });

  it('leaves out absences and "present", and lists the rest oldest first', async () => {
    const slug = (await senators())[0]?.slug ?? '';
    const before = await record(slug);
    const number = before.votes[0]?.rollcall.number ?? 0;
    const set = (position: string) =>
      exec(sql`update vote_position v set position = ${position}
        from person p, rollcall r where p.id = v.person_id and r.id = v.rollcall_id
        and p.slug = ${slug} and r.chamber = 'senate' and r.number = ${number}`);
    await set('not_voting');
    try {
      const after = await record(slug);
      expect(after.votes).toHaveLength(before.votes.length - 1);
      const dates = after.votes.map((v) => v.rollcall.voteDate);
      expect(dates).toEqual([...dates].sort());
      expect(after.votes.every((v) => v.provenance.sourceKey.length > 0)).toBe(true);
    } finally {
      await set(before.votes[0]?.position ?? '');
    }
  });

  it('does not compare a vote with a party that cast fewer than five', async () => {
    const votes = [];
    for (const { slug } of await senators()) votes.push(...(await record(slug)).votes);
    const few = votes.filter((v) => v.partyTally && v.partyTally.yea + v.partyTally.nay < 5);
    expect(few.length).toBeGreaterThan(0);
    expect(few.every((v) => v.same === null)).toBe(true);
  });
});

describe('states.pairs@1', () => {
  it('gives the same numbers as votes.shared for every state', async () => {
    const pairs = await dispatch('states.pairs', {}, db.ctx());
    expect(pairs.items.length).toBeGreaterThan(2);
    const states = pairs.items.map((i) => i.state);
    expect(states).toEqual([...states].sort());
    for (const item of pairs.items) {
      const [a, b] = item.senators.map((s) => s.slug);
      if (!a || !b || item.senators.length !== 2) {
        expect(item).toMatchObject({ sharedVotes: 0, agreed: 0, rate: null });
        continue;
      }
      const direct = await dispatch(
        'votes.shared',
        { a, b, chamber: 'senate', congress: pairs.congress ?? 0 },
        db.ctx(),
      );
      expect(item, item.state).toMatchObject({
        sharedVotes: direct.sharedVotes,
        agreed: direct.agreed,
        rate: direct.rate,
      });
    }
  });
});

describe('officialRollcallUrl', () => {
  const vote = { congress: 119, session: 2, clerkNumber: 7, voteDate: '2026-01-15' };
  it('points at the page the chamber itself publishes', () => {
    expect(officialRollcallUrl({ ...vote, chamber: 'senate' })).toBe(
      'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00007.htm',
    );
    expect(officialRollcallUrl({ ...vote, chamber: 'house' })).toBe(
      'https://clerk.house.gov/Votes/20267',
    );
  });
  it('gives no link rather than a wrong one when the official number is missing', () => {
    expect(officialRollcallUrl({ ...vote, chamber: 'senate', clerkNumber: null })).toBeNull();
    expect(officialRollcallUrl({ ...vote, chamber: 'senate', session: null })).toBeNull();
  });
});
