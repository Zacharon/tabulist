import { refreshPersonCard } from '@civic-ledger/db';
import { sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { pickCongress, RECORD_CONGRESS_MIN_ROLLCALLS } from '../src/congress';
import { dispatch } from '../src/dispatch';
import { useSeededDb } from './helpers';

/**
 * Two Congresses side by side (DECISIONS A113, A114). The fictional seed gets a full 119th (100
 * roll calls in each chamber on top of its own) and a 120th that grows during the tests.
 */
const db = useSeededDb();
const exec = async (query: ReturnType<typeof sql>) =>
  (await db.handle().db.execute(query)).rows as Record<string, unknown>[];

const roll = (congress: number, chamber: string, from: number, n: number, first: string) =>
  exec(sql`
    insert into rollcall (congress, chamber, number, vote_date, question, result, yea_count, nay_count,
      source_id, source_key, ingest_run_id, retrieved_at)
    select ${congress}::int, ${chamber}::chamber, g, ${first}::date + (g % 90), 'On Passage', 'Passed', 0, 0,
      'dev-seed', ${`hist:${congress}:${chamber}:`} || g, (select max(id) from ingest_run), now()
    from generate_series(${from}::int, ${from + n - 1}::int) g`);

/** Everyone in office votes yea; `skip` have no entry at all, as the source does for a Speaker. */
const vote = (congress: number, chamber: string, skip: string[], from = 0) =>
  exec(sql`
    insert into vote_position (rollcall_id, person_id, position, source_id, source_key, ingest_run_id, retrieved_at)
    select r.id, c.person_id, 'yea', 'dev-seed', r.source_key || ':' || c.person_id, r.ingest_run_id, now()
    from rollcall r join person_card c on c.chamber = r.chamber and c.term_end is null
    where r.congress = ${congress} and r.chamber = ${chamber}::chamber and r.number >= ${from}
      and r.source_key like 'hist:%' and not (c.slug = any(string_to_array(${skip.join(',')}, ',')))
    on conflict do nothing`);

const card = async (slug: string) => (await dispatch('people.get', { slug }, db.ctx())).card;
let speaker = '';
let newcomer = '';
let regular = '';

beforeAll(async () => {
  const members = await exec(
    sql`select slug from person_card where chamber = 'house' and term_end is null order by slug limit 3`,
  );
  [speaker, newcomer, regular] = members.map((m) => String(m.slug)) as [string, string, string];
  // The newcomer has no vote before the 120th.
  await exec(
    sql`delete from vote_position where person_id = (select id from person where slug = ${newcomer})`,
  );
  await exec(
    sql`delete from term where person_id = (select id from person where slug = ${newcomer}) and end_date is not null`,
  );
  await exec(
    sql`update term set start_date = '2027-01-03' where person_id = (select id from person where slug = ${newcomer})`,
  );
  for (const chamber of ['house', 'senate']) {
    await roll(119, chamber, 1, 100, '2025-03-01');
    await vote(119, chamber, [newcomer]);
  }
  // The Speaker votes on 60 of these 100 and has no entry for the rest.
  await exec(sql`
    delete from vote_position v using rollcall r, person p
    where r.id = v.rollcall_id and p.id = v.person_id and p.slug = ${speaker} and r.number between 61 and 100`);
  await refreshPersonCard(db.handle().db);
}, 60_000);

describe('the Congress votes are summarised for', () => {
  it('is the latest one a member has votes in, up to the record one', () => {
    expect(pickCongress([118, 119, 120], 119)).toBe(119);
    expect(pickCongress([118], 119)).toBe(118);
    expect(pickCongress([120], 119)).toBe(120);
    expect(pickCongress([], 119)).toBeNull();
  });

  it('stays on the finished Congress while the new one has 99 roll calls in a chamber', async () => {
    await roll(120, 'house', 1, 100, '2027-01-10');
    await roll(120, 'senate', 1, RECORD_CONGRESS_MIN_ROLLCALLS - 1, '2027-01-10');
    await refreshPersonCard(db.handle().db);
    const pairs = await dispatch('states.pairs', {}, db.ctx());
    expect(pairs.congress).toBe(119);
    expect((await dispatch('explore.facets', {}, db.ctx())).votes.congress).toBe(119);
    expect((await card(regular)).votesCongress).toBe(119);
  });

  it('counts a pair in one Congress, never across two', async () => {
    await vote(120, 'senate', []);
    await refreshPersonCard(db.handle().db);
    const { items } = await dispatch('states.pairs', {}, db.ctx());
    const pair = items.find((i) => i.sharedVotes >= 100);
    const [a, b] = pair?.senators.map((s) => s.slug) ?? [];
    if (!pair || !a || !b) throw new Error('the seed has a pair of senators');
    const compared = await dispatch('people.compare', { slugs: [a, b] }, db.ctx());
    expect(compared.voteAgreement[0]).toMatchObject({
      congress: 119,
      sharedVotes: pair.sharedVotes,
      agreed: pair.agreed,
    });
    const shared = await dispatch('votes.shared', { a, b }, db.ctx());
    expect(shared).toMatchObject({ congress: 119, sharedVotes: pair.sharedVotes });
  });

  it('gives a new member counts from the new Congress and no rate, never 0%', async () => {
    expect(await card(newcomer)).toMatchObject({
      votesCongress: null,
      votesEligible: null,
      missedVoteRate: null,
      missedRateStatus: 'none',
    });
    await exec(sql`
      insert into vote_position (rollcall_id, person_id, position, source_id, source_key, ingest_run_id, retrieved_at)
      select r.id, p.id, 'yea', 'dev-seed', 'hist:new:' || r.id, r.ingest_run_id, now()
      from rollcall r, person p where r.congress = 120 and r.chamber = 'house' and p.slug = ${newcomer}
      and r.number <= 100 and r.vote_date <= '2027-01-20'`);
    await exec(
      sql`delete from rollcall r where r.congress = 120 and r.chamber = 'house' and r.vote_date > '2027-01-20'`,
    );
    await refreshPersonCard(db.handle().db);
    const early = await card(newcomer);
    expect(early).toMatchObject({
      votesCongress: 120,
      missedVoteRate: null,
      missedRateStatus: 'few',
    });
    expect(early.votesEligible).toBeGreaterThan(0);
  });

  it('moves to the new Congress at 100 roll calls in each chamber', async () => {
    await roll(120, 'house', 201, 100, '2027-02-01');
    await roll(120, 'senate', 100, 1, '2027-02-01');
    await vote(120, 'house', []);
    await vote(120, 'senate', []);
    await refreshPersonCard(db.handle().db);
    expect((await dispatch('states.pairs', {}, db.ctx())).congress).toBe(120);
    expect((await card(regular)).votesCongress).toBe(120);
    const old = await dispatch('votes.attendance', { slug: regular, congress: 119 }, db.ctx());
    expect(old.totals.eligible).toBeGreaterThanOrEqual(100);
    expect(old.congresses.map((c) => c.congress)).toEqual([120, 119]);
  });
});

describe('a missed-vote rate', () => {
  it('is withheld when the source has no entry for part of the roll calls, and says why', async () => {
    const { totals } = await dispatch(
      'votes.attendance',
      { slug: speaker, congress: 119 },
      db.ctx(),
    );
    expect(totals.missedRateStatus).toBe('partial');
    expect(totals.missedRate).toBeNull();
    expect(totals.held - totals.eligible).toBe(40);
    const usual = await dispatch('votes.attendance', { slug: regular, congress: 119 }, db.ctx());
    expect(usual.totals.missedRateStatus).toBe('rated');
    expect(usual.totals.held).toBe(usual.totals.eligible);
  });

  it('never puts a member without one at the top of the missed-vote ranking', async () => {
    // A delegate: every one of a handful of recorded votes missed.
    await exec(sql`
      delete from vote_position v using rollcall r, person p where r.id = v.rollcall_id
      and p.id = v.person_id and p.slug = ${speaker} and r.congress = 120 and r.number > 220`);
    await exec(sql`
      update vote_position v set position = 'not_voting' from person p
      where p.id = v.person_id and p.slug = ${speaker}`);
    await refreshPersonCard(db.handle().db);
    const { rows } = await dispatch(
      'explore.table',
      {
        filters: { chamber: 'house' },
        sort: [{ column: 'missedVoteRate', direction: 'desc' }],
        limit: 100,
      },
      db.ctx(),
    );
    expect(rows[0]?.missedVoteRate).not.toBeNull();
    const at = rows.findIndex((r) => r.slug === speaker);
    expect(rows[at]).toMatchObject({ missedVoteRate: null, missedRateStatus: 'partial' });
    expect(rows.slice(at).every((r) => r.missedVoteRate === null)).toBe(true);
  });
});
