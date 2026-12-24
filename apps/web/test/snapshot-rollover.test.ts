import { createDb, dispatch } from '@civic-ledger/core';
import { refreshPersonCard } from '@civic-ledger/db';
import { runMigrations } from '@civic-ledger/db/migrate';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { checkSnapshot, countTables, floorsFor } from '../../../scripts/snapshot/floors';
import { type Published, snapshotPlan } from '../../../scripts/snapshot/scope';
import { cardFigures, missedFact } from '../src/lib/vote-record';

/**
 * The changeover from the 119th to the 120th Congress, as the daily build would meet it. One
 * invented roster of 435 and 100 with vote counts near the real ones, moved from date to date by
 * faking the clock the embedded database reads. 60 House members leave on January 3.
 */
const handle = createDb({ kind: 'pglite' });
if (handle.kind !== 'pglite') throw new Error('unreachable');
const pg = handle.client;
const ctx = { db: handle.db };
const at = (day: string) =>
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${day}T10:17:00Z`) });
const nothing: Published = { votes: async () => false, bills: async () => false };
const everything: Published = { votes: async () => true, bills: async () => true };
const PROV = `'test', 'k', 1, now()`;

const rolls = (congress: number, chamber: string, from: number, to: number, first: string) =>
  pg.exec(`
    insert into rollcall (congress, chamber, number, vote_date, question, result, yea_count, nay_count,
      source_id, source_key, ingest_run_id, retrieved_at)
    select ${congress}, '${chamber}', g, '${first}'::date + g % 120, 'On Passage', 'Passed', 0, 0, ${PROV}
    from generate_series(${from}, ${to}) g;
    insert into vote_position (rollcall_id, person_id, position, source_id, source_key, ingest_run_id, retrieved_at)
    select r.id, t.person_id,
      (case when (t.person_id + r.number) % 50 = 0 then 'not_voting' else 'yea' end)::vote_position_value, ${PROV}
    from rollcall r
    join office o on o.chamber = r.chamber
    join term t on t.office_id = o.id and r.vote_date >= t.start_date and r.vote_date < t.end_date
    where r.congress = ${congress} and r.chamber = '${chamber}' and r.number between ${from} and ${to}
      -- Person 1 is the Speaker: no entry at all on one roll call in four.
      and not (t.person_id = 1 and r.number % 4 = 0);
    -- A bulk load leaves the planner without row counts, and the queries below run far slower.
    analyze;`);

/** The new Congress's terms, when the source of terms lists them. */
const seatTheNewCongress = () =>
  pg.exec(`
    insert into person (slug, full_name, first_name, last_name, source_id, source_key, ingest_run_id, retrieved_at)
    select 'new-' || g, 'New ' || g, 'New', 'Member' || g, ${PROV} from generate_series(1, 60) g;
    insert into term (person_id, office_id, party, start_date, end_date, source_id, source_key, ingest_run_id, retrieved_at)
    select case when o.id <= 375 then o.id else (select id from person where slug = 'new-' || (o.id - 375)) end,
      o.id, 'Independent', '2027-01-03', '2029-01-03', ${PROV}
    from office o where o.chamber = 'house';`);

async function build(day: string, published: Published) {
  at(day);
  await refreshPersonCard(handle.db);
  // As the real build does (scripts/snapshot/build.ts): PGlite never updates its own statistics.
  await pg.exec('analyze');
  const plan = await snapshotPlan(day, published);
  const counts = await countTables(
    (sql) => pg.query<Record<string, unknown>>(sql).then((r) => r.rows),
    plan,
  );
  // The other tables are not part of the changeover and hold nothing here.
  const floors = Object.fromEntries(
    Object.entries(floorsFor(plan)).filter(([name]) => /^(current|previous|seated)_/.test(name)),
  );
  return { plan, counts, problems: checkSnapshot(counts, floors) };
}
const card = async (slug: string) => (await dispatch('people.get', { slug }, ctx)).card;

beforeAll(async () => {
  await runMigrations(handle);
  await pg.exec(`
    insert into source (id, name, url, license, description) values ('test', 'Test', 'https://example.org', 'x', 'x');
    insert into ingest_run (source_id, adapter_version, scope, status) values ('test', 't', 'all', 'succeeded');
    insert into person (slug, full_name, first_name, last_name, source_id, source_key, ingest_run_id, retrieved_at)
    select 'old-' || g, 'Old ' || g, 'Old', 'Member' || g, ${PROV} from generate_series(1, 535) g;
    insert into office (level, chamber, state, district)
    select 'federal', 'house', 'TX', g from generate_series(1, 435) g;
    insert into office (level, chamber, state, district)
    select 'federal', 'senate', chr(65 + g / 26) || chr(65 + g % 26), null from generate_series(1, 50) g;
    insert into term (person_id, office_id, party, start_date, end_date, source_id, source_key, ingest_run_id, retrieved_at)
    select o.id, o.id, 'Independent', '2025-01-03', '2027-01-03', ${PROV} from office o where o.chamber = 'house';
    insert into term (person_id, office_id, party, start_date, end_date, source_id, source_key, ingest_run_id, retrieved_at)
    select 434 + 2 * (o.id - 435) + s, o.id, 'Independent', '2023-01-03', '2029-01-03', ${PROV}
    from office o, generate_series(0, 1) s where o.chamber = 'senate';
    insert into bill (congress, bill_type, number, title, introduced_date, url, source_id, source_key, ingest_run_id, retrieved_at)
    select 119, 'hr', g, 'x', '2025-02-01', 'https://example.org', ${PROV} from generate_series(1, 12000) g;`);
  await rolls(119, 'house', 1, 560, '2025-02-01');
  await rolls(119, 'senate', 1, 500, '2025-02-01');
}, 300_000);
afterEach(() => vi.useRealTimers());
afterAll(() => handle.close());

describe('the build on January 3, 2027', () => {
  it('reads the faked clock in the database', async () => {
    at('2027-01-03');
    const { rows } = await pg.query<{ d: string }>('select current_date::text as d');
    expect(rows[0]?.d).toBe('2027-01-03');
  });

  it('publishes with the 119th’s votes, before the source lists the new members', async () => {
    const { plan, counts, problems } = await build('2027-01-03', nothing);
    expect(problems).toEqual([]);
    expect(plan.opening).toBe(true);
    expect(counts.seated_house_rollcall).toBe(0);
    const composition = await dispatch('chamber.composition', {}, ctx);
    expect(composition).toMatchObject({ asOf: '2027-01-02', awaitingRoster: 120 });
    expect((await dispatch('states.pairs', {}, ctx)).congress).toBe(119);
  });

  it('refuses when the 119th is not there', async () => {
    const { plan, counts } = await build('2027-01-03', nothing);
    const without = { ...counts, previous_house_vote: 0, previous_house_rollcall: 0 };
    expect(checkSnapshot(without, floorsFor(plan)).join()).toContain('previous_house_rollcall: 0');
  });

  it('refuses two weeks later if the new members are still not listed', async () => {
    const { problems } = await build('2027-01-17', nothing);
    expect(problems).toEqual([expect.stringMatching(/^current_member: 100 rows/)]);
  });
});

describe('the build on January 20, 2027', () => {
  beforeAll(async () => {
    await seatTheNewCongress();
    await rolls(120, 'house', 1, 12, '2027-01-04');
    await pg.exec(`delete from vote_position v using rollcall r, person p
      where r.id = v.rollcall_id and p.id = v.person_id and r.congress = 120 and p.slug = 'new-1'`);
  }, 60_000);

  it('publishes with votes from one chamber, and still counts the 119th', async () => {
    const { problems } = await build('2027-01-20', everything);
    expect(problems).toEqual([]);
    const facets = await dispatch('explore.facets', {}, ctx);
    expect(facets.votes).toEqual({ congress: 119, seated: 120 });
    expect(facets.scopes.current).toBe(535);
    const composition = await dispatch('chamber.composition', {}, ctx);
    expect(composition).toMatchObject({ asOf: '2027-01-20', awaitingRoster: null });
    expect(await card('old-100')).toMatchObject({ votesCongress: 119, missedRateStatus: 'rated' });
  });

  it('says a new member has no votes yet, never 0%', async () => {
    await build('2027-01-20', everything);
    const now = { isCurrent: true, seated: 120 };
    const silent = await card('new-1');
    expect(silent).toMatchObject({ isCurrent: true, votesCongress: null, missedVoteRate: null });
    expect(missedFact(cardFigures(silent), now)).toMatchObject({
      value: null,
      note: 'No votes yet in the 120th Congress',
    });
    const attendance = await dispatch('votes.attendance', { slug: 'new-1' }, ctx);
    expect(attendance.congresses).toEqual([{ congress: 120, eligible: 0 }]);
    // A few votes are counted, not turned into a rate.
    expect(await card('new-2')).toMatchObject({
      votesCongress: 120,
      missedRateStatus: 'few',
      missedVoteRate: null,
    });
  });

  it('keeps the 119th record of a member who left', async () => {
    await build('2027-01-20', everything);
    const left = await card('old-400');
    expect(left).toMatchObject({ isCurrent: false, votesCongress: 119, missedRateStatus: 'rated' });
    expect(left.votesEligible).toBe(560);
    expect((await dispatch('votes.record', { slug: 'old-400' }, ctx)).votes.length).toBeGreaterThan(
      500,
    );
  });

  it('gives the Speaker no rate, and says how many roll calls carry no entry', async () => {
    await build('2027-01-20', everything);
    expect(await card('old-1')).toMatchObject({
      votesHeld: 560,
      votesEligible: 420,
      missedRateStatus: 'partial',
      missedVoteRate: null,
    });
  });
});

describe('the build on June 1, 2027', () => {
  it('refuses until the 120th has votes from both chambers and bills', async () => {
    const { problems } = await build('2027-06-01', nothing);
    expect(problems.map((p) => p.split(':')[0])).toEqual(['seated_senate_vote', 'seated_bill']);
  });

  it('counts the 120th once each chamber has 100 roll calls, and keeps the 119th', async () => {
    await rolls(120, 'house', 13, 145, '2027-01-20');
    await rolls(120, 'senate', 1, 280, '2027-01-20');
    await pg.exec(`insert into bill (congress, bill_type, number, title, introduced_date, url, source_id, source_key, ingest_run_id, retrieved_at)
      values (120, 'hr', 1, 'x', '2027-01-04', 'https://example.org', ${PROV})`);
    const { problems } = await build('2027-06-01', nothing);
    expect(problems).toEqual([]);
    expect((await dispatch('states.pairs', {}, ctx)).congress).toBe(120);
    expect(await card('new-2')).toMatchObject({ votesCongress: 120, missedRateStatus: 'rated' });
    expect(await card('old-400')).toMatchObject({ votesCongress: 119, isCurrent: false });
    const both = await dispatch('votes.attendance', { slug: 'old-100' }, ctx);
    expect(both.congresses).toEqual([
      { congress: 120, eligible: 145 },
      { congress: 119, eligible: 560 },
    ]);
  });
});
